// PayPlug firmware for ESP32 (Arduino core), simulated in Wokwi.
//
// It holds the relay open until the server signs this box's random challenge,
// reads the motor current once per wash minute, and sends signed batches.
// It never decides about money: the server counts the minutes.
//
// The signed strings must match src/core/protocol.ts exactly.

#include <Adafruit_SSD1306.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <Wire.h>
#include <esp_random.h>
#include <mbedtls/md.h>

#include <vector>

// ---- Settings ---------------------------------------------------------------
const char *WIFI_SSID = "Wokwi-GUEST";
const char *WIFI_PASSWORD = "";
const char *SERVER_URL = "https://payplug-baloon.vercel.app";
const char *MACHINE_ID = "WASHER-01";
// Per-box key derived from master DEVICE_KEY via: npm run provision -- --machine WASHER-01
// Default below is derived from DEMO_DEVICE_KEY ("payplug-public-demo-device-key") for WASHER-01.
const char *BOX_KEY = "d5605afd72339cde4e5f23b2122c84321689da0c4e8d11b9681280cdbcb52315";

const int RELAY_PIN = 26;
const int SENSOR_PIN = 34;  // Slide pot in Wokwi, ACS712 output on real hardware

const uint32_t MINUTE_MS = 1000;  // Demo time: one wash minute per second
const uint32_t POLL_MS = 5000;
const uint32_t ACK_LIMIT_MS = 12000;  // Stop before the server's 15 s timeout
const size_t BATCH_SIZE = 4;
const size_t MAX_OUTBOX = 4;
// Hard-coded hardware safety ceiling; cannot be raised by any server unlock.
const int ABS_MAX_MA = 16000;
const int SENSOR_FULL_SCALE_MA = 16000;

// ---- State ------------------------------------------------------------------
struct QueuedBatch {
  uint32_t seq = 0;
  int samples[BATCH_SIZE];
  size_t count = 0;
  String signature;
};

struct Job {
  bool active = false;
  String sessionId;
  int minutes = 0;
  int delivered = 0;
  int runMinMa = 500;
  int overloadMa = 6000;
  uint32_t seq = 0;
  int samples[BATCH_SIZE];
  size_t sampleCount = 0;
  QueuedBatch outbox[MAX_OUTBOX];
  size_t outboxCount = 0;
  uint32_t lastAckAt = 0;
};

Job job;
String nonce;
uint32_t lastPollAt = 0;
uint32_t lastMinuteAt = 0;
WiFiClientSecure tls;
HTTPClient http;
Adafruit_SSD1306 screen(128, 64, &Wire, -1);

// ---- Helpers ----------------------------------------------------------------
String toHex(const uint8_t *bytes, size_t length) {
  static const char digits[] = "0123456789abcdef";
  String text;
  text.reserve(length * 2);
  for (size_t i = 0; i < length; i++) {
    text += digits[bytes[i] >> 4];
    text += digits[bytes[i] & 0x0f];
  }
  return text;
}

// HMAC-SHA256 as hex. Built from plain SHA-256 because newer ESP32 cores no
// longer ship mbedtls_md_hmac.
String hmacHex(const String &message) {
  const mbedtls_md_info_t *sha256 = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  const size_t blockSize = 64;
  uint8_t key[blockSize] = {0};
  size_t keyLength = strlen(BOX_KEY);
  if (keyLength > blockSize) mbedtls_md(sha256, (const uint8_t *)BOX_KEY, keyLength, key);
  else memcpy(key, BOX_KEY, keyLength);

  std::vector<uint8_t> inner(blockSize + message.length());
  uint8_t outer[blockSize + 32];
  for (size_t i = 0; i < blockSize; i++) {
    inner[i] = key[i] ^ 0x36;
    outer[i] = key[i] ^ 0x5c;
  }
  memcpy(inner.data() + blockSize, message.c_str(), message.length());
  mbedtls_md(sha256, inner.data(), inner.size(), outer + blockSize);

  uint8_t digest[32];
  mbedtls_md(sha256, outer, sizeof(outer), digest);
  return toHex(digest, sizeof(digest));
}

bool sameText(const String &a, const String &b) {
  if (a.length() != b.length()) return false;
  uint8_t difference = 0;
  for (size_t i = 0; i < a.length(); i++) difference |= a[i] ^ b[i];
  return difference == 0;
}

void renewNonce() {
  uint8_t bytes[16];
  esp_fill_random(bytes, sizeof(bytes));
  nonce = toHex(bytes, sizeof(bytes));
}

void show(const String &title, const String &detail) {
  Serial.printf("[%s] %s\n", title.c_str(), detail.c_str());
  screen.clearDisplay();
  screen.setTextColor(SSD1306_WHITE);
  screen.setTextSize(2);
  screen.setCursor(0, 0);
  screen.println(title);
  screen.setTextSize(1);
  screen.setCursor(0, 40);
  screen.println(detail);
  screen.display();
}

int readMilliamps() {
  return map(analogRead(SENSOR_PIN), 0, 4095, 0, SENSOR_FULL_SCALE_MA);
}

// Sends JSON and parses the reply. Returns the HTTP status, or <= 0 if offline.
int postJson(const char *path, const JsonDocument &body, JsonDocument &reply) {
  String payload;
  serializeJson(body, payload);
  http.begin(tls, String(SERVER_URL) + path);
  http.addHeader("Content-Type", "application/json");
  int status = http.POST(payload);
  if (status == 200) deserializeJson(reply, http.getString());
  http.end();
  return status;
}

// ---- Protocol ---------------------------------------------------------------
void stopJob(const String &reason) {
  digitalWrite(RELAY_PIN, LOW);
  job = Job();
  renewNonce();
  show("LOCKED", reason);
}

void startJob(JsonObject unlock) {
  String sessionId = unlock["sessionId"].as<String>();
  int minutes = unlock["minutes"];
  uint32_t fromSeq = unlock["fromSeq"];
  int runMinMa = unlock["runMinMa"];
  int overloadMa = unlock["overloadMa"];
  String message = String("unlock|") + MACHINE_ID + "|" + nonce + "|" + sessionId + "|" +
                   minutes + "|" + fromSeq + "|" + runMinMa + "|" + overloadMa;
  if (!sameText(hmacHex(message), unlock["signature"].as<String>())) {
    show("REJECTED", "Bad unlock signature");
    return;
  }
  renewNonce();
  job = Job();
  job.active = true;
  job.sessionId = sessionId;
  job.minutes = minutes;
  job.runMinMa = runMinMa;
  job.overloadMa = overloadMa < ABS_MAX_MA ? overloadMa : ABS_MAX_MA;
  job.seq = fromSeq;
  job.lastAckAt = millis();
  lastMinuteAt = millis();
  digitalWrite(RELAY_PIN, HIGH);
  show("RUNNING", String(minutes) + " min paid");
}

void askForUnlock() {
  JsonDocument body, reply;
  body["machineId"] = MACHINE_ID;
  body["nonce"] = nonce;
  body["signature"] = hmacHex(String("poll|") + MACHINE_ID + "|" + nonce);
  int status = postJson("/api/poll", body, reply);
  if (status != 200) {
    Serial.printf("Poll failed: %d\n", status);
    return;
  }
  JsonObject unlock = reply["unlock"];
  if (!unlock.isNull()) startJob(unlock);
}

// Seals the current samples into a signed, numbered batch in the outbox.
void sealBatch() {
  if (job.sampleCount == 0 || job.outboxCount >= MAX_OUTBOX) return;
  QueuedBatch &batch = job.outbox[job.outboxCount++];
  batch.seq = job.seq++;
  batch.count = job.sampleCount;
  String joined;
  for (size_t i = 0; i < batch.count; i++) {
    batch.samples[i] = job.samples[i];
    if (i > 0) joined += ",";
    joined += batch.samples[i];
  }
  batch.signature =
      hmacHex(String("report|") + MACHINE_ID + "|" + job.sessionId + "|" + batch.seq + "|" + joined);
  job.sampleCount = 0;
}

// Sends queued batches strictly in order; keeps them on temporary network drops.
void flushOutbox() {
  while (job.active && job.outboxCount > 0) {
    QueuedBatch &head = job.outbox[0];
    JsonDocument body, reply;
    JsonArray samples = body["samples"].to<JsonArray>();
    for (size_t i = 0; i < head.count; i++) samples.add(head.samples[i]);
    body["machineId"] = MACHINE_ID;
    body["sessionId"] = job.sessionId;
    body["seq"] = head.seq;
    body["signature"] = head.signature;

    int status = postJson("/api/report", body, reply);
    if (status == 200) {
      job.lastAckAt = millis();
      for (size_t i = 1; i < job.outboxCount; i++) job.outbox[i - 1] = job.outbox[i];
      job.outboxCount--;
      if (!reply["run"].as<bool>()) stopJob("Wash settled");
    } else if (status == 400 || status == 401 || status == 403 || status == 409) {
      stopJob("Refused by server");
      return;
    } else {
      return;  // Keep queued batches and retry on the next tick
    }
  }
}

// ---- One wash minute --------------------------------------------------------
void runMinute() {
  if (job.sampleCount < BATCH_SIZE) {
    int milliamps = readMilliamps();
    bool overload = milliamps >= job.overloadMa || milliamps >= ABS_MAX_MA;
    if (overload) digitalWrite(RELAY_PIN, LOW);  // Cut first, report second
    if (milliamps >= job.runMinMa && !overload) job.delivered++;
    job.samples[job.sampleCount++] = milliamps;
    show(overload ? "OVERLOAD" : "RUNNING",
         String(job.minutes - job.delivered) + " min left, " + milliamps + " mA");
    bool finished = job.delivered >= job.minutes;
    if (finished) digitalWrite(RELAY_PIN, LOW);
    if (overload || finished || job.sampleCount >= BATCH_SIZE) sealBatch();
  }
  if (job.outboxCount > 0) flushOutbox();
  if (job.active && millis() - job.lastAckAt > ACK_LIMIT_MS) stopJob("Server unreachable");
}

// ---- Arduino entry points ---------------------------------------------------
void setup() {
  Serial.begin(115200);
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, LOW);
  screen.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  show("PayPlug", "Joining Wi-Fi");
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD, 6);
  while (WiFi.status() != WL_CONNECTED) delay(100);
  // Certificates aren't checked in this prototype. Unlocks and reports are
  // authenticated by their own HMAC signatures instead (see SECURITY.md).
  tls.setInsecure();
  http.setReuse(true);
  http.setTimeout(8000);
  renewNonce();
  show("LOCKED", String("Pay for ") + MACHINE_ID);
}

void loop() {
  uint32_t now = millis();
  if (job.active && now - lastMinuteAt >= MINUTE_MS) {
    lastMinuteAt = now;
    runMinute();
  } else if (!job.active && now - lastPollAt >= POLL_MS) {
    lastPollAt = now;
    askForUnlock();
  }
  delay(10);
}

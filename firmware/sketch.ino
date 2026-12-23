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
// Root CA bundle for payplug-baloon.vercel.app (Google Trust Services GTS Root R1/R4
// and Let's Encrypt ISRG Root X1 for renewals). To refresh, inspect the live chain with:
//   openssl s_client -showcerts -servername payplug-baloon.vercel.app -connect payplug-baloon.vercel.app:443
const char *ROOT_CA_BUNDLE = R"EOF(
-----BEGIN CERTIFICATE-----
MIIFVzCCAz+gAwIBAgINAgPlk28xsBNJiGuiFzANBgkqhkiG9w0BAQwFADBHMQswCQYDVQQG
EwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIGA1UEAxMLR1RT
IFJvb3QgUjEwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAwMDAwWjBHMQswCQYDVQQGEwJV
UzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIGA1UEAxMLR1RTIFJv
b3QgUjEwggIiMA0GCSqGSIb3DQEBAQUAA4ICDwAwggIKAoICAQC2EQKLHuOhd5s73L+UPreV
p0A8of2C+X0yBoJx9vaMf/vo27xqLpeXo4xL+Sv2sfnOhB2x+cWX3u+58qPpvBKJXqeqUqv4
IyfLpLGcY9vXmX7wCl7raKb0xlpHDU0QM+NOsROjyBhsS+z8CZDfnWQpJSMHobTSPS5g4M/S
CYe7zUjwTcLCeoiKu7rPWRnWr4+wB7CeMfGCwcDfLqZtbBkOtdh+JhpFAz2weaSUKK0Pfybl
qAj+lug8aJRT7oM6iCsVlgmy4HqMLnXWnOunVmSPlk9orj2XwoSPwLxAwAtcvfaHszVsrBhQ
f4TgTM2S0yDpM7xSma8ytSmzJSq0SPly4cpk9+aCEI3oncKKiPo4Zor8Y/kB+Xj9e1x3+naH
+uzfsQ55lVe0vSbv1gHR6xYKu44LtcXFilWr06zqkUspzBmkMiVOKvFlRNACzqrOSbTqn3yD
sEB750Orp2yjj32JgfpMpf/VjsPOS+C12LOORc92wO1AK/1TD7Cn1TsNsYqiA94xrcx36m97
PtbfkSIS5r762DL8EGMUUXLeXdYWk70paDPvOmbsB4om3xPXV2V4J95eSRQAogB/mqghtqmx
lbCluQ0WEdrHbEg8QOB+DVrNVjzRlwW5y0vtOUucxD/SVRNuJLDWcfr0wbrM7Rv1/oFB2ACY
PTrIrnqYNxgFlQIDAQABo0IwQDAOBgNVHQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB/zAd
BgNVHQ4EFgQU5K8rJnEaK0gnhS9SZizv8IkTcT4wDQYJKoZIhvcNAQEMBQADggIBAJ+qQibb
C5u+/x6Wki4+omVKapi6Ist9wTrYggoGxval3sBOh2Z5ofmmWJyq+bXmYOfg6LEeQkEzCzc9
zolwFcq1JKjPa7XSQCGYzyI0zzvFIoTgxQ6KfF2I5DUkzps+GlQebtuyh6f88/qBVRRiClmp
IgUxPoLW7ttXNLwzldMXG+gnoot7TiYaelpkttGsN/H9oPM47HLwEXWdyzRSjeZ2axfG34ar
J45JK3VmgRAhpuo+9K4l/3wV3s6MJT/KYnAK9y8JZgfIPxz88NtFMN9iiMG1D53Dn0reWVlH
xYciNuaCp+0KueIHoI17eko8cdLiA6EfMgfdG+RCzgwARWGAtQsgWSl4vflVy2PFPEz0tv/b
al8xa5meLMFrUKTX5hgUvYU/Z6tGn6D/Qqc6f1zLXbBwHSs09dR2CQzreExZBfMzQsNhFRAb
d03OIozUhfJFfbdT6u9AWpQKXCBfTkBdYiJ23//OYb2MI3jSNwLgjt7RETeJ9r/tSQdirpLs
QBqvFAnZ0E6yove+7u7Y/9waLd64NnHi/Hm3lCXRSHNboTXns5lndcEZOitHTtNCjv0xyBZm
2tIMPNuzjsmhDYAPexZ3FL//2wmUspO8IFgV6dtxQ/PeEMMA3KgqlbbC1j+Qa3bbbP6MvPJw
NQzcmRk13NfIRmPVNnGuV/u3gm3c
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIICCTCCAY6gAwIBAgINAgPlwGjvYxqccpBQUjAKBggqhkjOPQQDAzBHMQswCQYDVQQGEwJV
UzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIGA1UEAxMLR1RTIFJv
b3QgUjQwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAwMDAwWjBHMQswCQYDVQQGEwJVUzEi
MCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIGA1UEAxMLR1RTIFJvb3Qg
UjQwdjAQBgcqhkjOPQIBBgUrgQQAIgNiAATzdHOnaItgrkO4NcWBMHtLSZ37wWHO5t5GvWvV
YRg1rkDdc/eJkTBa6zzuhXyiQHY7qca4R9gq55KRanPpsXI5nymfopjTX15YhmUPoYRlBtHc
i8nHc8iMai/lxKvRHYqjQjBAMA4GA1UdDwEB/wQEAwIBhjAPBgNVHRMBAf8EBTADAQH/MB0G
A1UdDgQWBBSATNbrdP9JNqPV2Py1PsVq8JQdjDAKBggqhkjOPQQDAwNpADBmAjEA6ED/g94D
9J+uHXqnLrmvT/aDHQ4thQEd0dlq7A/Cr8deVl5c1RxYIigL9zC2L7F8AjEA8GE8p/SgguMh
1YQdc4acLa/KNJvxn7kjNuK8YAOdgLOaVsjh4rsUecrNIdSUtUlD
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAwTzELMAkG
A1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2VhcmNoIEdyb3VwMRUw
EwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4WhcNMzUwNjA0MTEwNDM4WjBP
MQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJuZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3Jv
dXAxFTATBgNVBAMTDElTUkcgUm9vdCBYMTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoC
ggIBAK3oJHP0FDfzm54rVygch77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj
/RQSa78f0uoxmyF+0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7i
S4+3mX6UA5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sW
T8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyHB5T0Y3Hs
LuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UCB5iPNgiV5+I3lg02
dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUvKBds0pjBqAlkd25HN7rOrFle
aJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWnOlFuhjuefXKnEgV4We0+UXgVCwOPjdAv
BbI+e0ocS3MFEvzG6uBQE3xDk3SzynTnjh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymC
zLq9gwQbooMDQaHWBfEbwrbwqHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC
1CLQJ13hef4Y53CIrU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIB
BjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkq
hkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZLubhzEFnT
IZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ3BebYhtF8GaV0nxv
wuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KKNFtY2PwByVS5uCbMiogziUwt
hDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5ORAzI4JMPJ+GslWYHb4phowim57iaztX
OoJwTdwJx4nLCgdNbOhdjsnvzqvHu7UrTkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIu
vtd7u+Nxe5AW0wdeRlN8NwdCjNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1N
bdWhscdCb+ZAJzVcoyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4k
qKOJ2qxq4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPA
mRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57demyPxgcY
xn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=
-----END CERTIFICATE-----
)EOF";

const char *BOX_KEY = "d5605afd72339cde4e5f23b2122c84321689da0c4e8d11b9681280cdbcb52315";

// Build switch: 1 = Wokwi DC slide potentiometer, 0 = real 50 Hz AC RMS sampling
// (ACS712-20A + 10k/20k divider). Note: the AC RMS path has never run on physical hardware.
#define USE_WOKWI_SLIDER 1

const int RELAY_PIN = 26;
const int SENSOR_PIN = 34;  // Slide pot in Wokwi, ACS712 output via 10k/20k divider on hardware

const uint32_t MINUTE_MS = 1000;  // Demo time: one wash minute per second
const uint32_t POLL_MS = 5000;
// Stop before the server's 90 s silence limit. For real 60 s minutes (1 batch = 4 min),
// scale server heartbeatMs to >= 2 batches (e.g. 600000 ms / 10 min) and ACK_LIMIT_MS below it (480000 ms / 8 min).
const uint32_t ACK_LIMIT_MS = 75000;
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
  int idle = 0;
  int totalIdle = 0;
  int runMinMa = 500;
  int overloadMa = 6000;
  int idleLimitMin = 12;
  int maxTotalIdleMin = 16;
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
#if USE_WOKWI_SLIDER
  return map(analogRead(SENSOR_PIN), 0, 4095, 0, SENSOR_FULL_SCALE_MA);
#else
  // Sample 5 whole 50 Hz mains cycles (100 ms): 200 samples at 500 us intervals.
  // Matches src/core/rms.ts (ACS712-20A: 100 mV/A behind 10k/20k = 2/3 divider).
  // Untested on physical hardware.
  const int SAMPLES = 200;
  const float ADC_VREF = 3.3f;
  const float DIVIDER_RATIO = 20.0f / 30.0f;
  const float SENSITIVITY_V_PER_A = 0.1f;
  float volts[SAMPLES];
  float mean = 0.0f;
  for (int i = 0; i < SAMPLES; i++) {
    uint32_t t0 = micros();
    volts[i] = (analogRead(SENSOR_PIN) / 4095.0f) * ADC_VREF;
    mean += volts[i];
    while (micros() - t0 < 500) {}
  }
  mean /= SAMPLES;
  float sumSq = 0.0f;
  for (int i = 0; i < SAMPLES; i++) {
    float ac = volts[i] - mean;
    sumSq += ac * ac;
  }
  float sensorVrms = sqrtf(sumSq / SAMPLES) / DIVIDER_RATIO;
  return (int)lroundf((sensorVrms / SENSITIVITY_V_PER_A) * 1000.0f);
#endif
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
  int idleLimitMin = unlock["idleLimitMin"];
  int maxTotalIdleMin = unlock["maxTotalIdleMin"];
  String message = String("unlock|") + MACHINE_ID + "|" + nonce + "|" + sessionId + "|" +
                   minutes + "|" + fromSeq + "|" + runMinMa + "|" + overloadMa + "|" +
                   idleLimitMin + "|" + maxTotalIdleMin;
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
  job.idleLimitMin = idleLimitMin > 0 ? idleLimitMin : 12;
  job.maxTotalIdleMin = maxTotalIdleMin > 0 ? maxTotalIdleMin : 16;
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
    if (milliamps >= job.runMinMa && !overload) {
      job.delivered += job.idle + 1;
      job.idle = 0;
    } else if (!overload) {
      job.idle++;
      job.totalIdle++;
    }
    job.samples[job.sampleCount++] = milliamps;
    int left = job.minutes - job.delivered;
    show(overload ? "OVERLOAD" : "RUNNING",
         String(left > 0 ? left : 0) + " min left, " + milliamps + " mA");
    bool pauseEnded = (milliamps < job.runMinMa && !overload) &&
                      (job.idle >= job.idleLimitMin || job.totalIdle >= job.maxTotalIdleMin);
    bool finished = (job.delivered + job.idle) >= job.minutes || pauseEnded;
    if (finished) digitalWrite(RELAY_PIN, LOW);
    if (overload || finished || job.sampleCount >= BATCH_SIZE) sealBatch();
  }
  if (job.outboxCount > 0) flushOutbox();
  if (job.active && millis() - job.lastAckAt > ACK_LIMIT_MS) stopJob("Server unreachable");
}

// ---- Arduino entry points ---------------------------------------------------
void setup() {
  digitalWrite(RELAY_PIN, LOW);
  pinMode(RELAY_PIN, OUTPUT);
  Serial.begin(115200);
  screen.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  show("PayPlug", "Joining Wi-Fi");
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD, 6);
  while (WiFi.status() != WL_CONNECTED) delay(100);
  tls.setCACert(ROOT_CA_BUNDLE);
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

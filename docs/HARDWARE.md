# Hardware, Cost and Scale

> **Status (22 Dec 2026):** No physical PayPlug box has been assembled or wired to mains yet. The firmware (`firmware/sketch.ino`) has been verified in the Wokwi ESP32 simulator against `https://payplug-baloon.vercel.app` (₹20 paid, unlocked, 16 of 40 minutes counted at 1,955 mA, sensor slider moved to 0, settled as `machine-stopped` and box locked). Everything below is the engineering design and verified retail bill of materials for building physical units.

## Wiring table (matches `firmware/sketch.ino`)

| Component                | Pin                      | Connects to                                                      | Notes                                                              |
| ------------------------ | ------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------ |
| ESP32 DevKit (30-pin)    | `GPIO 26` (`RELAY_PIN`)  | 5V relay module `IN`                                             | Active HIGH; drives the 230 V AC contactor coil on real washers    |
| ESP32 DevKit             | `GPIO 34` (`SENSOR_PIN`) | ACS712 `OUT` via 10 kΩ / 20 kΩ divider                           | Input-only ADC1 pin; divider scales 0–5 V sensor output to 0–3.3 V |
| ESP32 DevKit             | `GPIO 21` / `GPIO 22`    | SSD1306 OLED `SDA` / `SCL`                                       | Optional status display, I2C address `0x3C`                        |
| HLK-PM01 (5V 3W supply)  | `+V0` / `-V0`            | ESP32 `5V` (`VIN`), relay `VCC`, ACS712 `VCC` / common `GND`     | Supplies up to 600 mA at 5 V DC                                    |
| ESP32 DevKit             | `3V3` / `GND`            | SSD1306 OLED `VCC` / `GND`                                       | Onboard 3.3 V regulator                                            |
| Mains 230 V AC (Live)    | `L`                      | 1 A slow-blow fuse → HLK-PM01 `AC-L`                             | Separate fuse protects the low-voltage power supply                |
| Mains 230 V AC (Live)    | `L`                      | Contactor `L1` → `T1` → ACS712 `IP+` / `IP-` → Washer socket `L` | Current sensor is wired in series with the switched washer Live    |
| Mains 230 V AC (Neutral) | `N`                      | HLK-PM01 `AC-N` and Contactor `L2` → `T2` → Washer socket `N`    | 2-pole contactor isolates both Live and Neutral when locked        |
| Mains 230 V AC (Earth)   | `PE`                     | Washer socket `PE` directly                                      | Never switch or interrupt Protective Earth                         |

## Bill of materials (Indian retail prices, checked 22 Dec 2026)

Every price below was read directly from the linked Indian retail product page on **22 Dec 2026**.

### Bench / low-voltage prototype (comparable to Round 1 deck)

| Part                                             | Price (INR) | Source (checked 22 Dec 2026)                                                                                                                    |
| ------------------------------------------------ | ----------: | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| ESP32 30-Pin CP2102 DevKit                       |        ₹375 | [Quartz Components](https://quartzcomponents.com/products/esp32-30-pin-development-board-with-wi-fi-and-bluetooth)                              |
| 1-Channel 5V 10A Relay Module                    |         ₹38 | [Quartz Components](https://quartzcomponents.com/products/single-channel-relay-module-made-in-india)                                            |
| ACS712 20A Current Sensor Module                 |         ₹88 | [Quartz Components](https://quartzcomponents.com/products/acs712-20a-current-sensor-module)                                                     |
| Hi-Link HLK-PM01 5V 3W AC-DC Supply              |        ₹225 | [Quartz Components](https://quartzcomponents.com/products/hlk-pm01-5v-3w-switch-power-supply-module-hi-link-hilink-0-6a)                        |
| Plastic Enclosure (88 × 115 × 68 mm)             |        ₹143 | [Quartz Components](https://quartzcomponents.com/products/plastic-enclosure-88-115-68-mm-for-adapters-led-drivers-general-purpose-housing-copy) |
| 15A Panel-Mount Barrier Terminal Block           |         ₹43 | [Quartz Components](https://quartzcomponents.com/products/panel-mount-barrier-terminal-block-2-row-12-way)                                      |
| 5 × 20 mm Fuse Holder (HLK-PM01 primary)         |         ₹14 | [Quartz Components](https://quartzcomponents.com/products/fuse-holder-5x20mm)                                                                   |
| **Core bench total (7 items)**                   |    **₹926** |                                                                                                                                                 |
| Optional: 0.96" I2C SSD1306 OLED (used in Wokwi) |        ₹144 | [Quartz Components](https://quartzcomponents.com/products/oled-display-0-96-inch-i2c-interface-4-pin-blue-ssd1306)                              |
| **Bench total with OLED**                        |  **₹1,070** |                                                                                                                                                 |

### Production washer upgrade (for a real 230 V AC hostel washing machine)

| Upgrade                                                                                   | Price (INR) | Source (checked 22 Dec 2026)                                                                                                              |
| ----------------------------------------------------------------------------------------- | ----------: | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 25A 2-Pole 2NO 220/230 V AC Modular Contactor (Chint NCH8-25/20, fail-safe normally open) |        ₹827 | [Moglix](https://www.moglix.com/chint-nch8-25-20-25a-2p-2no-220-230v-modular-contactor-256235/mp/msnm9xyvjw2mkj)                          |
| IP65 Waterproof Enclosure (upgrade over ₹143 indoor box; +₹315 delta)                     |        ₹458 | [Quartz Components](https://quartzcomponents.com/products/plastic-enclosure-90x90x60-mm-for-adapters-led-drivers-general-purpose-housing) |
| **Honest single-unit retail total (production, no OLED)**                                 |  **₹2,068** | Core (₹926) − ₹143 box + ₹458 IP65 box + ₹827 contactor                                                                                   |
| **Honest single-unit retail total (production, with OLED)**                               |  **₹2,212** | Plus ₹144 OLED (excluding shipping, wiring, MOV/snubber, and a larger DIN-rail IP65 box if needed)                                        |

### Honest comparison with the Round 1 ₹750 figure

The Round 1 deck (`docs/round1/PayPlug_Baloon_R1.pdf`, slide 8) estimated **₹750** per box. That number is **too low for single-unit retail**:

- Even for the 7-item bench build (the Round 1 deck's 5 line items with the enclosure, terminal block, and fuse holder priced separately), current retail prices total **₹926** (₹176 above ₹750) because the HLK-PM01 retails at ₹225 rather than ₹120 and the enclosure + terminal block + fuse holder total ₹200 rather than ₹110.
- For a **real washing machine**, adding the required 25 A 2NO contactor (₹827) and IP65 housing brings a single retail unit to **₹2,068–₹2,212**.
- Reaching ~₹750–₹1,000 per unit requires batch manufacturing (100+ units) with a bare ESP32-WROOM-32 module on a custom PCB instead of off-the-shelf breakout modules.

## Relay and current-sensor ratings vs a real washing machine

A typical Indian 6–8 kg hostel washing machine draws:

- **Wash / agitate:** 300–500 W → **1.5–2.5 A RMS** at 230 V AC (matching `METER.runMinMilliamps = 500 mA`).
- **Motor start / spin inrush (inductive AC-3 / AC-7b load):** 3× to 6× running current → **8–15 A peak** for 0.3–1.5 s.
- **Built-in water heater (front-load hot wash):** 1,800–2,200 W → **8–10 A continuous** on top of motor load.

What this means for each part:

- **5V 10A Songle relay module (needs a contactor):** Its 10 A rating is for **resistive (AC-1)** loads only. Switching an inductive washing-machine motor directly causes contact arcing and welding, and generic breakout PCBs rarely maintain safe 230 V AC creepage distances. Use the 5 V relay only for low-voltage demos, small resistive loads (< 3 A), or **to switch the 230 V AC coil (~20 mA) of a 25 A modular contactor**. **Any real washing machine needs a contactor.**
- **ACS712-20A current sensor:** Rated to ±20 A continuous with 100 mV/A sensitivity and 2.1 kV RMS internal IC isolation. It handles a 6–8 kg washer's 2 A run and 15 A starting surge without saturating. However, cheap breakout boards have thin copper traces; for production, use a custom 2 oz copper PCB with milled isolation slots or a **non-invasive split-core current transformer (e.g. SCT-013-030)** so mains conductors stay off the logic PCB entirely.

## Mains-safety notes

- **Upstream protection:** Every hostel washer circuit must have a 16 A MCB and a 30 mA RCCB/ELCB upstream of the PayPlug box.
- **Primary fusing and surge protection:** Put a 1 A slow-blow glass fuse and a 10D471K MOV varistor on the AC input to the HLK-PM01.
- **Creepage and clearance:** Keep ≥ 6.4 mm between 230 V AC mains and 5 V / 3.3 V SELV circuitry.
- **Fail-safe open:** Always use a **Normally Open (NO)** contactor so a power cut, firmware crash, or blown supply leaves the washer disconnected.
- **Wet environment:** Laundry rooms are damp; use an IP65 double-insulated enclosure with strain-relief cable glands and never switch Protective Earth (`PE`).

## Running 1,000 machines: what changes (with arithmetic)

The prototype works for a handful of machines on Vercel + Upstash. At **1,000 machines**, three things must change:

### 1. Polling load → switch from HTTP polling to persistent MQTT/WebSockets

- **Prototype HTTP polling (`POLL_MS = 2 s`):**
  - 1,000 idle machines × 1 poll / 2 s = **500 req/s** = **43.2 million requests/day** (**1.30 billion/month**).
  - That exceeds serverless free/Pro quotas and costs far more than the margin on ₹20 washes.
- **Slowing HTTP polling to 10 s:**
  - 1,000 / 10 s = **100 req/s** = **8.64 million requests/day** (~259 million/month) — still wasteful for serverless functions.
- **Production fleet (MQTT over TLS on a single broker):**
  - 1,000 persistent TLS connections hold ~30–40 MB RAM on one Mosquitto/EMQX node (1 vCPU, 1 GB RAM).
  - Keepalive every 60 s = `1,000 / 60 = 16.7` tiny keepalive packets/s (< 5 KB/s).
  - Active reports (1 batch every 4 real wash minutes = 240 s): even if **all 1,000 machines** run at once, `1,000 / 240 = 4.17 reports/s`. At a realistic 25% peak concurrency, **1.04 reports/s**.
  - Bandwidth at 6 washes/machine/day (6,000 washes/day × 10 reports × ~250 B): **15 MB/day** (~0.45 GB/month).

### 2. Per-device keys and real TLS verification

- The prototype shares one `DEVICE_KEY` across all machines and calls `tls.setInsecure()` in `firmware/sketch.ino`.
- At 1,000 machines, one compromised unit would let an attacker forge reports for the other 999.
- Production gives each `machineId` its own 256-bit random HMAC key provisioned into encrypted ESP32 NVS at factory flashing, stored encrypted at rest server-side, with per-device revocation and root-CA certificate pinning enabled in `WiFiClientSecure`.

### 3. Storage: append-only SQL ledger instead of full-list Redis reads

- The live deployment (`https://payplug-baloon.vercel.app`, `bom1` Mumbai region) uses Upstash Redis free tier (**500,000 commands/month**, Mumbai) via `KV_REST_API_*`.
- **Upstash command budget (current code):**
  - **Idle box poll (`POST /api/poll`, every 5 s):** 4–5 Redis commands (3 lock commands + `GET machine:<id>`, plus `GET session:<id>` if a previous settled session id is stored). One idle box polls 12×/min ≈ 48–60 commands/min.
  - **Open idle browser tab (`GET /api/machine?id=`, every 5 s when visible, 0 when hidden):** 1–2 commands per poll (12–24 commands/min visible; **0 commands/min** when tab is hidden).
  - **One full 40-minute wash (10 report batches + order + confirm + unlock + settle):** ~89 device/server commands (`createOrder` 2, `confirmPayment` 9, `pollDevice` 6, 10× `reportReadings` 60, `settle` ledger + health 12) + ~32 active-wash browser polls (every 500 ms) ≈ **121 commands/wash** → ~4,100 washes/month within the 500,000-command free tier if boxes aren't left polling idle 24/7.
- At 1,000 machines × 6 washes/day = **6,000 ledger entries/day** = **2.19 million entries/year**. At ~500 bytes/entry, that is **~1.1 GB/year**. Reading the whole list on audit fails at scale.
- Production moves sessions and the ledger to **PostgreSQL** with an indexed `ledger(seq BIGSERIAL PRIMARY KEY, session_id UNIQUE, prev_hash, hash, ...)` table, keeps Redis only for short-lived machine locks, and anchors daily tip hashes to immutable storage (e.g. S3 Object Lock).

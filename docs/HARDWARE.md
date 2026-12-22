# Hardware, Cost and Scale

> **Status (23 Dec 2026):** No physical PayPlug box has been assembled or wired to mains yet. The firmware (`firmware/sketch.ino`) was retested on 23 Dec 2026 in the Wokwi ESP32 simulator against `https://payplug-baloon.vercel.app` with TLS root-CA verification ON (Wash 1: 20 of 40 minutes, slider to 0, settled `machine-stopped` with ₹10.00 refunded; Wash 2: normal load, then max current triggered `OVERLOAD`, relay cut at 11 of 40 minutes, and server settled with ₹14.50 refunded). Everything below is the engineering design and verified retail bill of materials for building physical units.

## Wiring table (matches `firmware/sketch.ino`)

| Component                | Pin                      | Connects to                                                      | Notes                                                              |
| ------------------------ | ------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------ |
| ESP32 DevKit (30-pin)    | `GPIO 26` (`RELAY_PIN`)  | 5V relay module `IN` + 10 kΩ pull-down to `GND`                  | Active-HIGH relay; pull-down keeps relay OFF while ESP32 boots     |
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

| Part                                                                    | Price (INR) | Source (checked 22 Dec 2026)                                                                                                                    |
| ----------------------------------------------------------------------- | ----------: | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| ESP32 30-Pin CP2102 DevKit                                              |        ₹375 | [Quartz Components](https://quartzcomponents.com/products/esp32-30-pin-development-board-with-wi-fi-and-bluetooth)                              |
| 1-Channel 5V 10A Relay Module                                           |         ₹38 | [Quartz Components](https://quartzcomponents.com/products/single-channel-relay-module-made-in-india)                                            |
| ACS712 20A Current Sensor Module                                        |         ₹88 | [Quartz Components](https://quartzcomponents.com/products/acs712-20a-current-sensor-module)                                                     |
| Hi-Link HLK-PM01 5V 3W AC-DC Supply                                     |        ₹225 | [Quartz Components](https://quartzcomponents.com/products/hlk-pm01-5v-3w-switch-power-supply-module-hi-link-hilink-0-6a)                        |
| Plastic Enclosure (88 × 115 × 68 mm)                                    |        ₹143 | [Quartz Components](https://quartzcomponents.com/products/plastic-enclosure-88-115-68-mm-for-adapters-led-drivers-general-purpose-housing-copy) |
| 15A Panel-Mount Barrier Terminal Block                                  |         ₹43 | [Quartz Components](https://quartzcomponents.com/products/panel-mount-barrier-terminal-block-2-row-12-way)                                      |
| 5 × 20 mm Fuse Holder (HLK-PM01 primary)                                |         ₹14 | [Quartz Components](https://quartzcomponents.com/products/fuse-holder-5x20mm)                                                                   |
| 10 kΩ 1/4 W Resistors (Pack of 10; GPIO 26 pull-down + GPIO 34 divider) |          ₹8 | [Quartz Components](https://quartzcomponents.com/products/10k-ohm-1-4-watt-resistor-with-1-tolerance-pack-of-10)                                |
| **Core bench total (8 items)**                                          |    **₹934** |                                                                                                                                                 |
| Optional: 0.96" I2C SSD1306 OLED (used in Wokwi)                        |        ₹144 | [Quartz Components](https://quartzcomponents.com/products/oled-display-0-96-inch-i2c-interface-4-pin-blue-ssd1306)                              |
| **Bench total with OLED**                                               |  **₹1,078** |                                                                                                                                                 |

### Production washer upgrade (for a real 230 V AC hostel washing machine)

| Upgrade                                                                                                                                                       |         Price (INR) | Source (checked 22 Dec 2026)                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------: | ---------------------------------------------------------------------------------------------------------------- |
| 25A 2-Pole 2NO 220/230 V AC Modular Contactor (Chint NCH8-25/20, fail-safe normally open)                                                                     |                ₹827 | [Moglix](https://www.moglix.com/chint-nch8-25-20-25a-2p-2no-220-230v-modular-contactor-256235/mp/msnm9xyvjw2mkj) |
| Larger IP65 DIN-rail distribution enclosure (approx. 200 × 150 × 100 mm; needed to fit contactor + ESP32 + HLK-PM01 + terminal block with ≥ 6.4 mm clearance) | Price not confirmed | A 90 × 90 × 60 mm box (₹458) is physically too small; larger IP65 DIN box not priced here                        |
| **Honest single-unit retail subtotal (production, excluding larger IP65 DIN box, no OLED)**                                                                   |          **₹1,618** | Core (₹934) − ₹143 small box + ₹827 contactor (+ larger IP65 DIN box, shipping, MOV/snubber)                     |
| **Honest single-unit retail subtotal (production, excluding larger IP65 DIN box, with OLED)**                                                                 |          **₹1,762** | Plus ₹144 OLED; adding a ~₹500–₹800 IP65 DIN enclosure (assumption) puts total around **₹2,260–₹2,560**          |

### Honest comparison with the Round 1 ₹750 figure

The Round 1 deck (`docs/round1/PayPlug_Baloon_R1.pdf`, slide 8) estimated **₹750** per box. That number is **too low for single-unit retail**:

- Even for the 8-item bench build (the Round 1 deck's 5 line items with the enclosure, terminal block, fuse holder, and 10 kΩ resistors priced separately), current retail prices total **₹934** (₹184 above ₹750) because the HLK-PM01 retails at ₹225 rather than ₹120 and the enclosure + terminal block + fuse holder + resistors total ₹208 rather than ₹110.
- For a **real washing machine**, adding the required 25 A 2NO contactor (₹827) brings the priced parts to **₹1,618–₹1,762**, plus a larger IP65 DIN-rail enclosure (price not confirmed; ~₹500–₹800 assumption).
- Reaching ~₹750–₹1,000 per unit requires batch manufacturing (100+ units) with a bare ESP32-WROOM-32 module on a custom PCB instead of off-the-shelf breakout modules.

## Money per wash (unit economics, assumptions labelled)

| Item                                               |            Amount (on a ₹20.00 wash) | Basis / source                                                                                                                                                                                                                                                                                |
| -------------------------------------------------- | -----------------------------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Resident pays                                      |                               ₹20.00 | Demo wash price (`src/config.ts`)                                                                                                                                                                                                                                                             |
| Razorpay standard platform fee (2%)                |                               −₹0.40 | [Razorpay Pricing](https://razorpay.com/pricing/) (2% standard domestic fee; bank UPI MDR is 0%, gateway platform fee applies unless on a custom plan)                                                                                                                                        |
| GST on gateway fee (18% of ₹0.40)                  |                               −₹0.07 | Assumption: standard 18% Indian GST on financial/gateway service fees (non-refundable on normal refunds)                                                                                                                                                                                      |
| Normal refund fee (`speed: 'normal'`)              |                                ₹0.00 | [Razorpay Pricing](https://razorpay.com/pricing/) & [Refunds](https://razorpay.com/docs/payments/refunds/) (5–7 working days to source VPA; original ₹0.47 fee not reversed. Instant Refunds cost ₹7.99 up to ₹1,000 — more than a ₹4 refund — so PayPlug sends `speed: 'normal'` by default) |
| **Owner net on a full 40-min wash**                |                           **₹19.53** | ₹20.00 − ₹0.47                                                                                                                                                                                                                                                                                |
| **Owner net if stopped at min 32 (₹4 refund)**     |                           **₹15.53** | ₹16.00 kept − ₹0.47 original fee                                                                                                                                                                                                                                                              |
| **Estimated payback for a ~₹2,400 production box** | **~1 month gross / ~2–3 months net** | Assumption: 6 washes/day × 30 days = 180 washes/mo (~₹3,515 gross; ~₹1,000–₹1,500 net after electricity/water/maintenance)                                                                                                                                                                    |

## Relay and current-sensor ratings vs a real washing machine

A typical Indian 6–8 kg hostel washing machine draws:

- **Wash / agitate:** 300–500 W → **1.5–2.5 A RMS** at 230 V AC (matching `METER.runMinMilliamps = 500 mA`).
- **Motor start / spin inrush (inductive AC-3 / AC-7b load):** 3× to 6× running current → **8–15 A peak** for 0.3–1.5 s.
- **Built-in water heater (front-load hot wash):** 1,800–2,200 W → **8–10 A continuous** on top of motor load.

What this means for each part:

- **5V 10A Songle relay module (needs a contactor):** Its 10 A rating is for **resistive (AC-1)** loads only. Switching an inductive washing-machine motor directly causes contact arcing and welding, and generic breakout PCBs rarely maintain safe 230 V AC creepage distances. Use the 5 V relay only for low-voltage demos, small resistive loads (< 3 A), or **to switch the 230 V AC coil (~20 mA) of a 25 A modular contactor**. **Any real washing machine needs a contactor.**
- **ACS712-20A current sensor:** Rated to ±20 A continuous with 100 mV/A sensitivity and **2.1 kV RMS** internal IC isolation (Allegro ACS712 datasheet, UL 60950-1). It handles a 6–8 kg washer's 2 A run and 15 A starting surge without saturating. However, it requires wiring in series with the live conductor and cheap breakout boards have thin copper traces.
- **Clamp current transformer option (no cut in the live wire):** A non-invasive split-core CT (such as an SCT-013-030, 30 A / 1 V) clips around the insulated live wire so mains conductors never enter the logic PCB. Its trade-off is **low-current resolution**: at 0.5 A (washer threshold) a 30 A/1 V CT outputs ~16.7 mV RMS (~6.7 mV RMS at a charger's 0.2 A), which sits near the noise floor of the ESP32's 12-bit ADC without a lower-range CT (5–10 A), an op-amp gain stage, or an external ADC.

## Mains-safety notes

- **Upstream protection:** Every hostel washer circuit must have a 16 A MCB and a 30 mA RCCB/ELCB upstream of the PayPlug box.
- **Primary fusing and surge protection:** Put a 1 A slow-blow glass fuse and a 10D471K MOV varistor on the AC input to the HLK-PM01.
- **Creepage and clearance:** Keep ≥ 6.4 mm between 230 V AC mains and 5 V / 3.3 V SELV circuitry.
- **Fail-safe open and boot glitch prevention:** Always use a **Normally Open (NO)** contactor so a power cut, firmware crash, or blown supply leaves the washer disconnected. Because ESP32 GPIOs float during boot before `setup()` runs, wire a 10 kΩ pull-down resistor from `GPIO 26` to `GND` (for an active-HIGH relay) and write `digitalWrite(RELAY_PIN, LOW)` before `pinMode(RELAY_PIN, OUTPUT)` as the first lines of `setup()`; if your relay module is active-LOW, use a 10 kΩ pull-up to 3.3 V (or 5 V) and write `HIGH` before `pinMode(OUTPUT)` instead.
- **Wet environment:** Laundry rooms are damp; use an IP65 double-insulated enclosure with strain-relief cable glands and never switch Protective Earth (`PE`).

## Limits software cannot solve (physical abuse and installation)

- **What current sensing catches:** An unplugged machine (0 A), a stalled/jammed motor (> 6 A on a washer), or a heavy resistive swap like a 1.5–2 kW electric kettle / immersion rod (~6.5–9 A on 230 V AC, tripped by the 6 A washer overload limit).
- **What current sensing does NOT catch:** A moderate resistive load inside the washer's normal 0.5–6 A window (for example, a 600 W heater drawing ~2.6 A), someone unplugging another resident's machine out of malice, or a user/owner physically bypassing the box to plug straight into the wall socket.
- **What a real installation requires:** Hard-wiring the machine directly into a locked, tamper-evident IP65 DIN-rail enclosure (no exposed socket between the box and the washer), installation by a licensed electrician, BIS/ISI-approved contactor/MCB/30 mA RCCB, and calibrated AC RMS firmware tested on the actual machine model.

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

### 2. Per-device keys and TLS verification

- The code already derives a unique key per machine (`HMAC-SHA256(DEVICE_KEY, machineId)` via `npm run provision -- --machine <id>`) and `firmware/sketch.ino` pins the root CA bundle (`GTS Root R1`, `GTS Root R4`, `ISRG Root X1`) instead of calling `setInsecure()`.
- At 1,000 machines, production adds ESP32 NVS flash encryption at factory provisioning, per-device key revocation/rotation in the database (without rotating the master key), and OTA updates for root CA bundle refreshes.

### 3. Storage: append-only SQL ledger instead of full-list Redis reads

- The live deployment (`https://payplug-baloon.vercel.app`, `bom1` Mumbai region) uses Upstash Redis free tier (**500,000 commands/month**, Mumbai) via `KV_REST_API_*`.
- **Upstash command budget (current code):**
  - **Idle box poll (`POST /api/poll`, every 5 s):** 4–5 Redis commands (3 lock commands + `GET machine:<id>`, plus `GET session:<id>` if a previous settled session id is stored). One idle box polls 12×/min ≈ 48–60 commands/min.
  - **Open idle browser tab (`GET /api/machine?id=`, every 5 s when visible, 0 when hidden):** 1–2 commands per poll (12–24 commands/min visible; **0 commands/min** when tab is hidden).
  - **One full 40-minute wash (10 report batches + order + confirm + unlock + settle):** ~89 device/server commands (`createOrder` 2, `confirmPayment` 9, `pollDevice` 6, 10× `reportReadings` 60, `settle` ledger + health 12) + ~32 active-wash browser polls (every 500 ms) ≈ **121 commands/wash** → ~4,100 washes/month within the 500,000-command free tier if boxes aren't left polling idle 24/7.
- At 1,000 machines × 6 washes/day = **6,000 ledger entries/day** = **2.19 million entries/year**. At ~500 bytes/entry, that is **~1.1 GB/year**. Reading the whole list on audit fails at scale.
- Production moves sessions and the ledger to **PostgreSQL** with an indexed `ledger(seq BIGSERIAL PRIMARY KEY, session_id UNIQUE, prev_hash, hash, ...)` table, keeps Redis only for short-lived machine locks, and anchors daily tip hashes to immutable storage (e.g. S3 Object Lock).

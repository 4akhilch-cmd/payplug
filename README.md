# PayPlug

**Pay for the wash, not the button press.**

PayPlug is a retrofit box that puts UPI on any shared machine, such as a hostel washer, dryer, or two-wheeler charger. It measures current while the machine runs. If a cycle stops early, the server automatically refunds the undelivered minutes.

Normal Razorpay UPI refunds take 5–7 working days to reach the source VPA ([Razorpay Refunds](https://razorpay.com/docs/payments/refunds/)). Refunds below ₹1 cannot be sent because Razorpay's minimum refund is ₹1.

- **Live demo:** https://payplug-baloon.vercel.app (no login; press "Watch a wash get cut short")
- **Demo video:** VIDEO_URL
- **ESP32 simulation:** https://wokwi.com/projects/484127084479303681 (Wokwi may queue the build for up to a minute. Keep its tab visible: hidden tabs run slowly.)
- **Real-washer replay:** replayed 602 minutes of recorded current from a real Delhi washing machine (iAWE 2013) through our exact metering code — 21 of 24 stretches counted right through (max 4-min quiet gap) and 3 ended early on 13–20 min quiet gaps; see [docs/EVIDENCE.md](docs/EVIDENCE.md) or run `npm run replay -- --file tests/fixtures/iawe-washer-minutes.csv`.

### Three-minute path for a judge

1. **In-page guided demo (~25 s):** Open `https://payplug-baloon.vercel.app` and press **Watch a wash get cut short**. You will see a ₹20 / 40-min wash unplug at minute 32 and settle with a **₹4.00 refund** and a ledger receipt (`Ledger #1 · …`).
2. **Separate box process on a dryer (~90 s):** Run `npm run device -- --server https://payplug-baloon.vercel.app --machine DRYER-01 --pull-at 15`, then open `https://payplug-baloon.vercel.app/?machine=DRYER-01` (or scan its QR code) and press **Pay ₹30.00 by UPI**. The separate Node process verifies the signed unlock, reports ~4.2 A drying current, unplugs at minute 15 of 30, and settles a **₹15.00 refund**.
3. **Tamper check (~15 s):** Back on the home page, scroll to **The owner's ledger** and press **Secretly edit the first refund**. Entry 1's refund drops by ₹1.00 and the red banner flags **Tampering found at entry 1**.

![PayPlug running a wash](docs/screenshot.png)

Built for Baloon National Hackathon 2.0, theme "Smartify the Physical World".

## The problem

A normal UPI switch turns the power on once it is paid. Whether the machine then runs, jams or loses power is the resident's problem. Getting ₹20 back means finding the owner and arguing about it.

## What PayPlug does

A resident pays ₹20 for a 40-minute wash. Someone pulls the plug after 32 minutes:

|                | Ordinary UPI switch | PayPlug                   |
| -------------- | ------------------- | ------------------------- |
| Owner keeps    | ₹20.00              | ₹16.00                    |
| Resident gets  | ₹0.00               | ₹4.00, sent automatically |
| Proof of usage | None                | 32 signed current samples |

It handles these cases, and you can trigger each one in the demo:

| What goes wrong           | What PayPlug does                                                                                                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Machine is unplugged      | Waits out allowed soak/fill pauses (12 min washer, 3 min dryer, 10 min charger); if it does not resume, refunds the undelivered share                                                  |
| Motor jams                | The box cuts the relay itself (hard 16 A ceiling + per-machine limit), then the server refunds the rest                                                                                |
| Power cut                 | Server settles on the last proven batch after 90 s silence (box cuts relay at 75 s); power outages under ~80 s (including ESP32 reboot) can resume, though unsent RAM batches are lost |
| Two people pay            | The second payment is refunded in full                                                                                                                                                 |
| Forged or replayed unlock | The box rejects it, because it doesn't fit its current challenge or per-box key                                                                                                        |
| Owner edits an old refund | The ledger check names the edited entry; `GET /api/receipt?id=` catches a full rewrite against any saved receipt                                                                       |

## How this compares

| Existing approach                                                                                                                                                                    | What it does (from published pages)                                                                                                | What PayPlug adds                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Static UPI QR ([Open Charge Alliance, "OCPP & UPI mobile payments", Nov 2025](https://openchargealliance.org/ocpp-info-whitepapers/ocpp-upi-mobile-payments/))                       | Prepaid static QR cannot automatically refund if a session fails or is only partly used; a provider API is needed for refunds      | Uses a provider API + automatic pro-rata refund from measured load                                                  |
| Coin-laundry apps ([GE Launderday FAQ](https://www.geappliances.com/launderday-faqs))                                                                                                | On a faulty cycle, the resident must open cycle history and submit a manual refund request or ask the onsite manager               | Detects early stops automatically from socket current and initiates the pro-rata refund without a manual ticket     |
| Smart EV charger platforms ([Bolt.Earth refund policy](https://bolt.earth/charging-session-refund-policy))                                                                           | Refunds eligible EV charging sessions based on final energy use or session issues on networked chargers                            | Brings socket-level proof and refunds to ordinary machines that have no electronics or OCPP controller of their own |
| DIY ESP32 + UPI relay projects ([Hackaday 205657](https://hackaday.io/project/205657-esp32-upi-qr-payment-system), [GitHub `noriutsugi/Swirl`](https://github.com/noriutsugi/Swirl)) | Switches a relay or dispenser on after UPI payment verification; we found no mention of delivery sensing or refunds on their pages | Adds signed current metering, soak-aware stop detection, pro-rata refunds, and a hash-chained ledger                |

## How it works

```mermaid
sequenceDiagram
  participant R as Resident's phone
  participant S as PayPlug server
  participant P as Payment gateway
  participant D as PayPlug box (ESP32)
  R->>S: Order a wash
  S->>P: Create order (₹20)
  R->>P: Pay by UPI
  R->>S: Signed payment result
  D->>S: Poll with a random challenge
  S-->>D: Unlock signed for that challenge
  Note over D: Relay on
  loop Every 4 wash minutes
    D->>S: Signed current readings
    S-->>D: Keep running, or stop
  end
  S->>P: Refund the undelivered share, once
  S->>S: Add the settlement to the hash-chained ledger
```

The box never decides about money. It sends raw readings, and the server counts a minute only when the current is inside the running range.

**Refund rule & limits:** the owner keeps `floor(paid × delivered ÷ bought)` and the resident gets the rest. Refunds under ₹1 can't be sent, because Razorpay's minimum is ₹1, so the owner keeps those. Because PayPlug meters minutes rather than machine programmes, a normal wash that finishes before the paid minutes receives a partial refund today — owners should set each machine's configured minutes to match its real programme length (see [docs/SETUP.md](docs/SETUP.md)).

## What is real and what is simulated

| Part                                      | Status                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Metering, signatures, refund rule, ledger | Real code, the same in the page and on the server                                                                                                                                                                                                                                                                                                                                                                                                   |
| Washer on the demo page                   | Simulated in the browser                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ESP32                                     | Real firmware, retested 23 Dec 2026 in the Wokwi simulator against `https://payplug-baloon.vercel.app` with TLS root-CA verification ON: Wash 1 ran 20 of 40 min, slider moved to 0, settled `machine-stopped` with ₹10.00 refunded; Wash 2 ran under normal load, then slider moved to maximum — box showed `OVERLOAD`, cut the relay at 11 of 40 min, and server settled with ₹14.50 refunded. Still a simulator; no physical board has been used |
| Current sensor                            | Wokwi has no ACS712, so a slide potentiometer stands in for it (`#define USE_WOKWI_SLIDER 1`). A 50 Hz AC RMS sampling path is written in `firmware/sketch.ino` and tested against sine waves in `src/core/rms.ts`, but has never run on physical hardware                                                                                                                                                                                          |
| Time                                      | Compressed: one wash minute is 0.4 s on the page and 1 s in Wokwi                                                                                                                                                                                                                                                                                                                                                                                   |
| Storage on the live demo                  | Persistent Upstash Redis (free tier, Mumbai, `KV_REST_API_*`); `/api/health` shows `persistent: true`. Local keyless runs fall back to in-memory storage                                                                                                                                                                                                                                                                                            |
| Payments on the demo page                 | Simulated by a sandbox gateway. No money moves                                                                                                                                                                                                                                                                                                                                                                                                      |
| Razorpay                                  | Orders, checkout, webhook and refunds are written and tested against a fake server. They have not been run with real test keys yet                                                                                                                                                                                                                                                                                                                  |

**Changed since Round 1:** the deck proposed MQTT. The box now polls over HTTPS instead, so there is no broker to run and every message goes through the same signature checks. The offline Bluetooth unlock from the deck is not built.

**Previously developed parts:** the project started from my own web-app template (build config, lint rules, CI, rate limiter). Everything specific to PayPlug was written for this hackathon.

## Run it

You need Node.js 22 or newer.

```bash
git clone https://github.com/4akhilch-cmd/payplug
cd payplug
npm install
npm run dev
```

Open http://localhost:5173. No keys are needed.

### Run a separate device process

To run the PayPlug box as its own Node process talking to the real `/api/poll` and `/api/report` endpoints over HTTP:

```bash
npm run dev
npm run device -- --server http://localhost:5173 --machine WASHER-01
```

Open `http://localhost:5173/?machine=WASHER-01` and pay. While the device runs, press `p` to pull the plug, `j` to jam, `c` to cut or restore power, `r` to repair, or `q` to quit. Add `--pull-at 32` for a scripted unplug at minute 32.

### Run the ESP32

1. Open the Wokwi link above, or create an ESP32 project on [wokwi.com](https://wokwi.com) and copy in the three files from `firmware/`.
2. Set `SERVER_URL` in `sketch.ino` to your deployment. Wokwi can't reach `localhost`.
3. Start the simulation and wait for `LOCKED` on the display.
4. Open `/?machine=WASHER-01` on your deployment and pay.
5. Drag the slider to the bottom to stop the motor, or to the top to jam it.

### Connect real services (optional)

Copy `.env.example` to `.env.local`, or set the same names in Vercel.

| Variable                                                                                         | Effect                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`                                                         | Uses Razorpay test mode. Live keys are refused                                                                                                                                          |
| `RAZORPAY_WEBHOOK_SECRET`                                                                        | Accepts `payment.captured` at `/api/webhook`                                                                                                                                            |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL`, `KV_REST_API_TOKEN`) | Keeps washes across restarts. Without either pair, storage is in memory                                                                                                                 |
| `DEVICE_KEY`                                                                                     | Master secret used to derive each box's key (`HMAC-SHA256(DEVICE_KEY, machineId)`). Run `npm run provision -- --machine WASHER-01` to print a box's `BOX_KEY` for `firmware/sketch.ino` |

## Tests

```bash
npm run check
```

This runs lint, a duplicate-code check, type checks, unit tests, a build, and browser tests with accessibility checks on desktop and mobile. One test runs 60 random washes and checks that the refunds sent match the ledger exactly.

## Code map

| Path              | Contents                                                       |
| ----------------- | -------------------------------------------------------------- |
| `src/core/`       | The rules: settlement, wash states, signed messages, ledger    |
| `src/service/`    | Payments, device calls and settlement, independent of provider |
| `src/lib/`        | Razorpay, Upstash, sandbox, HTTP                               |
| `src/device/`     | Simulated washer and demo controller                           |
| `api/[action].ts` | All endpoints, as one Vercel function                          |
| `firmware/`       | ESP32 sketch and Wokwi circuit                                 |

More detail: [real-washer evidence](docs/EVIDENCE.md), [design decisions](docs/DECISIONS.md), [hardware, cost & scale](docs/HARDWARE.md), [Razorpay test-mode setup](docs/SETUP.md), [security](SECURITY.md), [Round 1 deck](docs/round1/PayPlug_Baloon_R1.pdf).

## Credits

React, Vite, zod, uqr (MIT), Vitest, Testing Library, Playwright, axe-core, ESLint and Archivo (SIL Open Font License). Firmware uses the Arduino core for ESP32, Adafruit SSD1306, Adafruit GFX and ArduinoJson. Simulation by Wokwi.

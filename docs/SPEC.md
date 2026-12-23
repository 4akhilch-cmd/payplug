# Spec

## Theme

"Smartify the Physical World: Building Connected, Automated & Payment-Enabled Systems."

## Round 2 requirement → evidence

| Requirement                       | Where                                        |
| --------------------------------- | -------------------------------------------- |
| At least one working core feature | Pay, unlock, measure, refund: live demo      |
| Complete source code              | This repository                              |
| Demo video                        | Link in the README                           |
| Hosted link                       | Link in the README                           |
| Documentation and setup           | README, this folder, SECURITY.md             |
| Hardware simulation disclosed     | README, "What is real and what is simulated" |
| Earlier components disclosed      | README, "Previously developed parts"         |
| Open-source attribution           | README, "Credits"                            |

## API

| Route                        | Input                                               | Output                                                |
| ---------------------------- | --------------------------------------------------- | ----------------------------------------------------- |
| `POST /api/orders`           | `machineId`                                         | Order for the checkout                                |
| `POST /api/simulate-payment` | `orderId`                                           | Signed proof; sandbox only                            |
| `POST /api/confirm`          | `orderId, paymentId, signature`                     | The wash                                              |
| `POST /api/webhook`          | Razorpay `payment.captured` (rejects short amounts) | `ok`                                                  |
| `POST /api/poll`             | `machineId, nonce, signature`                       | Signed unlock or `null` (starts wash on first pickup) |
| `POST /api/report`           | `machineId, sessionId, seq, samples, signature`     | `run`, `deliveredMinutes`                             |
| `GET /api/session?id=`       |                                                     | The wash                                              |
| `GET /api/machine?id=`       |                                                     | Active wash on machine or null                        |
| `GET /api/ledger`            |                                                     | Entries and first broken index                        |
| `GET /api/receipt?id=`       | optional `&hash=<64hex>`                            | Whether ledger still holds that exact receipt entry   |
| `GET /api/health-report?id=` | `Authorization: Bearer <OWNER_TOKEN>`               | Per-machine stats and deterministic warnings          |
| `GET /api/health`            |                                                     | Which services are on                                 |

## Signed text

HMAC-SHA256 as lower-case hex, signed with the box's per-machine key `HMAC-SHA256(DEVICE_KEY, machineId)` (print via `npm run provision -- --machine <id>`).

- Poll: `poll|machineId|nonce`
- Unlock: `unlock|machineId|nonce|sessionId|minutes|fromSeq|runMinMa|overloadMa|idleLimitMin|maxTotalIdleMin`
- Report: `report|machineId|sessionId|seq|sample,sample,…`

## Silence timeouts and scaling

- Connected demo / Wokwi (`MINUTE_MS = 1000`): server `heartbeatMs = 90 s`, box `ACK_LIMIT_MS = 75 s` (always lower than `heartbeatMs`), `pickupMs = 120 s`. In-page demo uses `demoHeartbeatMs = 4 s`.
- Real 60-second hardware (`MINUTE_MS = 60_000`, 1 batch every 4 minutes): `heartbeatMs` must cover at least two batches (`>= 480 s`, recommended `600 s` / 10 min) and `ACK_LIMIT_MS` must stay lower (recommended `480 s` / 8 min).

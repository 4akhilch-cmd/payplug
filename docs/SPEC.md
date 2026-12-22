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
- Unlock: `unlock|machineId|nonce|sessionId|minutes|fromSeq|runMinMa|overloadMa`
- Report: `report|machineId|sessionId|seq|sample,sample,…`

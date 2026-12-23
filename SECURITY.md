# Security

## What is protected

| Threat                                  | Defence                                                                                        |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Free wash with a made-up unlock         | Unlocks carry an HMAC-SHA256 signature made with the box's per-machine derived key             |
| Cross-machine impersonation             | Each box holds only `HMAC-SHA256(DEVICE_KEY, machineId)`, never the master key                 |
| Unauthorized poll / state griefing      | `POST /api/poll` requires an HMAC-SHA256 signature from the machine's own derived key          |
| Free wash by replaying an old unlock    | The signature covers a random challenge the box uses once                                      |
| Fake or reordered usage reports         | Each batch is signed, strictly sequenced (`seq === lastSeq + 1`), and wall-clock capped        |
| Tampered unlock safety limits           | `runMinMa` and `overloadMa` are inside the signed unlock; firmware clamps to 16 A max          |
| Transport security (firmware)           | ESP32 verifies TLS against pinned root CAs (GTS Root R1/R4 + ISRG Root X1), no `setInsecure()` |
| Owner analytics leak                    | `GET /api/health-report?id=` requires `OWNER_TOKEN` (constant-time compare)                    |
| Fake payment                            | Checkout and webhook signatures are verified on the server, over the raw webhook body          |
| Changed or short payment                | The server sets the price; underpaid webhooks are refused with 400                             |
| Free wash at pickup timeout             | Handing out an unlock transitions the wash to running with a fresh heartbeat timestamp         |
| Lost refund on busy-machine retry       | Retrying payment confirmation on an unsettled ended wash retries settlement idempotently       |
| Double refund                           | Per-machine lock, one settlement per wash, and an idempotency key on the Razorpay refund       |
| Edited history                          | Each ledger entry's hash covers the entry before it                                            |
| Oversized, malformed or excessive calls | 16 KB body cap, strict schemas, and a per-address rate limit                                   |
| Script injection                        | Content Security Policy without inline scripts; React escapes all text                         |

Keys are read only on the server. `/api/health` shows which services are on, never their values. Live Razorpay keys are refused at startup.

## Known limits of this prototype

- The default master `DEVICE_KEY` is public so the keyless demo works. Set a private `DEVICE_KEY` in production and provision each box with `npm run provision -- --machine <id>`.
- The firmware pins the root CA bundle (`GTS Root R1`, `GTS Root R4`, `ISRG Root X1`) in `firmware/sketch.ino`. If the hosting provider switches to a different root CA, refresh `ROOT_CA_BUNDLE` using `openssl s_client -showcerts -servername payplug-baloon.vercel.app -connect payplug-baloon.vercel.app:443`.
- Someone with physical access can bypass the relay, or run another load through the box. The current range narrows this but doesn't remove it.
- **Wi-Fi or power cut during the silence window:** the box enforces `ACK_LIMIT_MS = 75 s` strictly below the server's `heartbeatMs = 90 s` (and `480 s` < `600 s` on real 60-second hardware). If a resident cuts Wi-Fi to try to get free runtime, the box cuts the relay at 75 s and the server settles at 90 s on proven batches only — capping unbilled runtime to one unacknowledged window, never unbounded. If an owner cuts Wi-Fi or power, the server settles at 90 s and refunds all unproven minutes, so the owner cannot keep money for undelivered time.
- The ledger shows edits to part of the history, and `GET /api/receipt?id=` catches a full ledger rewrite (even with recalculated valid hashes) whenever a resident checks a receipt hash they were already handed. This only helps for receipts already handed out; rewriting washes whose receipts no one kept still requires an external checkpoint anchor.
- The ledger and wash endpoints have no login. They hold no personal data, only machine ids, amounts and payment ids.
- The rate limit is kept in memory per server instance.

## Reporting

Please open a GitHub issue marked **security**, without exploit details.

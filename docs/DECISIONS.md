# Design decisions

- **The server counts the minutes, not the box.** The box sends raw current readings, so a bug or edit in the firmware can't add up a total of its own.
- **The box polls over HTTPS; no MQTT.** Round 1 proposed MQTT. Polling needs no broker, passes through hostel firewalls, and a machine that starts two seconds later is fine.
- **Challenge and response instead of expiring tokens.** The ESP32 has no reliable clock after a power cut. A random challenge needs none.
- **The same service code runs in the page and on the server.** Only storage and the payment gateway differ, so the public demo exercises the real rules without keys or a login.
- **Silence ends a wash.** If reports stop for 15 seconds, the next read settles on what was proven. The box stops itself after 12 seconds without an answer, so it can't keep running unpaid.
- **Offline buffering with sequence and wall-clock limits.** While offline, the box seals signed, numbered batches and flushes them strictly in order on reconnect. The server accepts late batches only for an unsettled wash, strictly in sequence (`seq === lastSeq + 1`; duplicates are no-ops, skips return 409), and never more minutes than elapsed wall-clock time allows (`MIN_SAMPLE_MS`, defaulting to 100 ms for compressed demo runs).
- **Settling can be retried.** The ended state is saved before the refund. If the gateway is down, the next read tries again with the same idempotency key.
- **Rounding favours the resident,** except below ₹1, which Razorpay can't refund.
- **One Vercel function for all endpoints.** Without Upstash, separate functions would each have their own memory.

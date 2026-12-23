# Razorpay Test-Mode Setup

PayPlug runs in sandbox mode by default so judges can try it without keys. To test against real Razorpay test-mode APIs (no real money moves), follow these steps.

## 1. Create Razorpay test keys

1. Sign in to the [Razorpay Dashboard](https://dashboard.razorpay.com/) and switch to **Test Mode**.
2. Go to **Account & Settings → API Keys → Generate Test Key**.
3. Copy the **Key ID** (must start with `rzp_test_`; PayPlug refuses `rzp_live_` keys) and **Key Secret**.

## 2. Verify keys from the command line

Set the two variables in your shell (never commit them):

```powershell
$env:RAZORPAY_KEY_ID = "rzp_test_..."
$env:RAZORPAY_KEY_SECRET = "..."
npm run razorpay:check
```

This creates one ₹20 test order, reads it back, and prints `PASS` or `FAIL` without printing your secret.

## 3. Configure the webhook (for Vercel or a public URL)

1. In the Razorpay Dashboard (Test Mode), go to **Account & Settings → Webhooks → Add New Webhook**.
2. Set **Webhook URL** to `https://payplug-baloon.vercel.app/api/webhook` (or your own deployment's `/api/webhook`).
3. Set a strong **Secret** and save the same value as `RAZORPAY_WEBHOOK_SECRET` in Vercel (or `.env.local`).
4. Subscribe to **Active Events**: `payment.captured`, `refund.processed`, and `refund.failed`.

## 4. Set environment variables in Vercel (or `.env.local`)

Set these in Vercel Project Settings → Environment Variables (or copy `.env.example` to `.env.local` for local runs):

- `RAZORPAY_KEY_ID` (`rzp_test_...`)
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`
- `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` + `KV_REST_API_TOKEN`)

Redeploy after adding variables. Confirm `/api/health` returns `"gateway": "razorpay"`.

## 5. Run a real test checkout and pro-rata refund

1. Start a device process against your deployment (or open the Wokwi simulation):
   ```bash
   npm run device -- --server https://payplug-baloon.vercel.app --machine WASHER-01 --pull-at 32
   ```
2. Open `https://payplug-baloon.vercel.app/?machine=WASHER-01` and press **Pay ₹20.00 by UPI**.
3. Razorpay Checkout opens in Test Mode. Complete a test UPI payment (for example, `success@razorpay`).
4. The server verifies the Razorpay signature (and accepts `payment.captured` at `/api/webhook`), unlocks the box, counts 32 of 40 minutes, and sends a ₹4.00 refund using `X-Refund-Idempotency: refund-<sessionId>`.
5. Optionally verify idempotent double-refunds against that test payment ID:
   ```bash
   npm run razorpay:check -- --payment pay_test_xxx --refund-paise 400
   ```
   This sends the same ₹4.00 refund request twice with the same `X-Refund-Idempotency` header and confirms only one refund exists in Razorpay.

## 6. Match each machine's configured minutes and timeouts to real hardware

PayPlug meters active minutes, not wash programmes. If a machine's normal wash finishes in 30 minutes while `minutes` is set to 40, the resident will receive a partial refund for the 10 unused minutes. Before putting a machine into service, time its normal cycle and set `minutes` (and `pricePaise`) for that machine in `src/core/machines.ts` to match its real programme length.

When moving from compressed demo time (`MINUTE_MS = 1000`) to real 60-second minutes (`MINUTE_MS = 60000`, one 4-minute batch every 240 s), update two timeouts so the server covers at least two batches and the box always cuts power first:

- Server `TIMEOUT.heartbeatMs` (`src/config.ts`): **`600_000` ms (10 minutes)**
- Firmware `ACK_LIMIT_MS` (`firmware/sketch.ino`) and `TIMEOUT.deviceAckLimitMs`: **`480_000` ms (8 minutes)**

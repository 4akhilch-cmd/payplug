/**
 * @module lib/razorpay-check
 * Self-check for Razorpay test keys: creates a ₹20 test order, reads it back,
 * and optionally verifies idempotent double-refunds on a test payment.
 */
import { z } from 'zod';
import { API, MONEY, WASH } from '../config';
import type { FetchLike } from './fetch-like';

const DEFAULT_BASE_URL = 'https://api.razorpay.com/v1';
const DEFAULT_REFUND_PAISE = 400;

const orderSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int(),
  currency: z.string().min(1),
});

const refundSchema = z.object({ id: z.string().min(1) });
const refundListSchema = z.object({
  items: z.array(z.object({ id: z.string().min(1), amount: z.number().int() })),
});

/** Inputs for {@link runRazorpayCheck}. */
export interface RazorpayCheckOptions {
  readonly keyId?: string;
  readonly keySecret?: string;
  readonly paymentId?: string;
  readonly refundPaise?: number;
  readonly baseUrl?: string;
  readonly fetchFn: FetchLike;
}

/** Result printed by `npm run razorpay:check`. Never contains `keySecret`. */
export interface RazorpayCheckResult {
  readonly ok: boolean;
  readonly orderId?: string;
  readonly refundId?: string;
  readonly refundCount?: number;
  readonly summary: string;
}

/** Parsed CLI flags for `scripts/razorpay-check.ts`. */
export interface RazorpayCheckCliArgs {
  readonly paymentId?: string;
  readonly refundPaise?: number;
}

/** Parses optional `--payment <id>` and `--refund-paise <n>` CLI flags. */
export function parseRazorpayCheckArgs(argv: readonly string[]): RazorpayCheckCliArgs {
  const payIdx = argv.indexOf('--payment');
  const paymentId = payIdx >= 0 ? argv[payIdx + 1] : undefined;
  const refIdx = argv.indexOf('--refund-paise');
  const rawRefund = refIdx >= 0 ? argv[refIdx + 1] : undefined;
  const parsed = rawRefund === undefined ? undefined : Number.parseInt(rawRefund, 10);
  const refundPaise = parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined;
  return {
    ...(paymentId ? { paymentId } : {}),
    ...(refundPaise === undefined ? {} : { refundPaise }),
  };
}

interface HttpClient {
  readonly call: (
    path: string,
    init?: { method?: string; body?: unknown; headers?: Readonly<Record<string, string>> },
  ) => Promise<unknown>;
}

function makeClient(baseUrl: string, authorization: string, fetchFn: FetchLike): HttpClient {
  return {
    async call(path, init = {}) {
      const headers: Record<string, string> = {
        Authorization: authorization,
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...init.headers,
      };
      const response = await fetchFn(`${baseUrl}${path}`, {
        method: init.method ?? 'GET',
        headers,
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: AbortSignal.timeout(API.upstreamTimeoutMs),
      });
      if (!response.ok) throw new Error(`Razorpay HTTP ${String(response.status)}`);
      return (await response.json()) as unknown;
    },
  };
}

async function verifyOrderRoundTrip(client: HttpClient): Promise<string> {
  const created = orderSchema.parse(
    await client.call('/orders', {
      method: 'POST',
      body: { amount: WASH.pricePaise, currency: 'INR', receipt: 'payplug-check' },
    }),
  );
  const fetched = orderSchema.parse(await client.call(`/orders/${encodeURIComponent(created.id)}`));
  if (
    fetched.id !== created.id ||
    fetched.amount !== WASH.pricePaise ||
    fetched.currency !== 'INR'
  ) {
    throw new Error('Read-back order did not match created ₹20 INR order.');
  }
  return created.id;
}

async function verifyIdempotentRefund(
  client: HttpClient,
  orderId: string,
  paymentId: string,
  refundPaise: number,
): Promise<RazorpayCheckResult> {
  if (refundPaise < MONEY.minRefundPaise) {
    return { ok: false, orderId, summary: 'FAIL: refund amount must be at least 100 paise.' };
  }
  const idempotencyKey = `payplug-check-${paymentId}-${String(refundPaise)}`;
  const path = `/payments/${encodeURIComponent(paymentId)}/refund`;
  const req = {
    method: 'POST',
    body: { amount: refundPaise, speed: 'normal' },
    headers: { 'X-Refund-Idempotency': idempotencyKey },
  };
  const first = refundSchema.parse(await client.call(path, req));
  const second = refundSchema.parse(await client.call(path, req));
  const list = refundListSchema.parse(
    await client.call(`/payments/${encodeURIComponent(paymentId)}/refunds`),
  );
  const matching = list.items.filter((item) => item.amount === refundPaise);
  if (first.id !== second.id || matching.length !== 1) {
    return {
      ok: false,
      orderId,
      refundId: first.id,
      refundCount: matching.length,
      summary: `FAIL: expected 1 idempotent refund for ${paymentId}, saw ${String(matching.length)}.`,
    };
  }
  return {
    ok: true,
    orderId,
    refundId: first.id,
    refundCount: 1,
    summary: `PASS: order ${orderId} verified; duplicate refund on ${paymentId} returned single refund ${first.id}.`,
  };
}

/** Runs the Razorpay test-mode verification against `options.fetchFn`. */
export async function runRazorpayCheck(
  options: RazorpayCheckOptions,
): Promise<RazorpayCheckResult> {
  const { keyId, keySecret, paymentId, fetchFn } = options;
  if (!keyId || !keySecret) {
    return { ok: false, summary: 'FAIL: set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.' };
  }
  if (!keyId.startsWith('rzp_test_')) {
    return { ok: false, summary: 'FAIL: RAZORPAY_KEY_ID must start with rzp_test_.' };
  }
  const credentials = btoa(`${keyId}:${keySecret}`);
  const authorization = `Basic ${credentials}`;
  const client = makeClient(options.baseUrl ?? DEFAULT_BASE_URL, authorization, fetchFn);
  try {
    const orderId = await verifyOrderRoundTrip(client);
    if (!paymentId) {
      return { ok: true, orderId, summary: `PASS: created and read back ₹20 order ${orderId}.` };
    }
    const amount = options.refundPaise ?? DEFAULT_REFUND_PAISE;
    return await verifyIdempotentRefund(client, orderId, paymentId, amount);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return { ok: false, summary: `FAIL: ${message}` };
  }
}

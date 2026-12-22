/**
 * @module lib/razorpay-gateway
 * Razorpay orders, signature checks and refunds over its REST API.
 */
import { z } from 'zod';
import { API } from '../config';
import { verifyHmac } from '../core/crypto';
import type { WebhookEvent } from '../service/payments';
import type { PaymentGateway } from '../service/ports';
import type { FetchLike } from './fetch-like';

const RAZORPAY_API = 'https://api.razorpay.com/v1';
const PAYMENT_CAPTURED = 'payment.captured' as const;

const createdSchema = z.object({ id: z.string().min(1) });

const capturedEventSchema = z.object({
  event: z.literal(PAYMENT_CAPTURED),
  payload: z.object({
    payment: z.object({
      entity: z.object({
        id: z.string().min(1),
        order_id: z.string().min(1),
        amount: z.int().positive().optional(),
      }),
    }),
  }),
});

const refundEventSchema = z.object({
  event: z.union([z.literal('refund.processed'), z.literal('refund.failed')]),
  payload: z.object({
    refund: z.object({
      entity: z.object({ id: z.string().min(1) }),
    }),
  }),
});

/** Keys from the Razorpay dashboard. */
export interface RazorpayOptions {
  readonly keyId: string;
  readonly keySecret: string;
  readonly webhookSecret: string | null;
  readonly fetchFn: FetchLike;
}

/** Reads a webhook body; returns `null` for events PayPlug doesn't use. */
export function parseWebhookEvent(rawBody: string): WebhookEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return null;
  }
  const captured = capturedEventSchema.safeParse(parsed);
  if (captured.success) {
    const { id, order_id: orderId, amount } = captured.data.payload.payment.entity;
    return amount === undefined
      ? { kind: PAYMENT_CAPTURED, orderId, paymentId: id }
      : { kind: PAYMENT_CAPTURED, orderId, paymentId: id, amountPaise: amount };
  }
  const refund = refundEventSchema.safeParse(parsed);
  if (refund.success) {
    return { kind: refund.data.event, refundId: refund.data.payload.refund.entity.id };
  }
  return null;
}

/** Builds the Razorpay gateway. */
export function createRazorpayGateway(options: RazorpayOptions): PaymentGateway {
  const { keyId, keySecret, webhookSecret, fetchFn } = options;
  const credentials = btoa(`${keyId}:${keySecret}`);
  const authorization = `Basic ${credentials}`;
  const create = async (
    path: string,
    body: unknown,
    headers: Readonly<Record<string, string>> = {},
  ): Promise<string> => {
    const response = await fetchFn(`${RAZORPAY_API}${path}`, {
      method: 'POST',
      headers: { Authorization: authorization, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(API.upstreamTimeoutMs),
    });
    if (!response.ok) throw new Error(`Razorpay HTTP ${String(response.status)}`);
    return createdSchema.parse(await response.json()).id;
  };
  return {
    name: 'razorpay',
    publicKeyId: keyId,
    createOrder: (amount, receipt) => create('/orders', { amount, currency: 'INR', receipt }),
    verifyPayment: ({ orderId, paymentId, signature }) =>
      verifyHmac(keySecret, `${orderId}|${paymentId}`, signature),
    verifyWebhook: (rawBody, signature) =>
      webhookSecret === null
        ? Promise.resolve(false)
        : verifyHmac(webhookSecret, rawBody, signature),
    refund: ({ paymentId, amountPaise, idempotencyKey }) =>
      create(
        `/payments/${encodeURIComponent(paymentId)}/refund`,
        { amount: amountPaise, speed: 'normal' },
        { 'X-Refund-Idempotency': idempotencyKey },
      ),
  };
}

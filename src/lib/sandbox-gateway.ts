/**
 * @module lib/sandbox-gateway
 * Pretend payment provider: no real money, but the same signatures and the same
 * once-only refunds as the real one, so the rest of the system can't tell.
 */
import { hmacHex, verifyHmac } from '../core/crypto';
import type { PaymentGateway } from '../service/ports';

const SANDBOX_SECRET = 'payplug-sandbox-gateway';

/** Builds the sandbox gateway. */
export function createSandboxGateway(newId: () => string): PaymentGateway {
  const refunds = new Map<string, string>();
  return {
    name: 'sandbox',
    publicKeyId: null,
    createOrder: () => Promise.resolve(`order_SBX${newId()}`),
    simulatePayment: async (orderId) => {
      const paymentId = `pay_SBX${newId()}`;
      const signature = await hmacHex(SANDBOX_SECRET, `${orderId}|${paymentId}`);
      return { orderId, paymentId, signature };
    },
    verifyPayment: ({ orderId, paymentId, signature }) =>
      verifyHmac(SANDBOX_SECRET, `${orderId}|${paymentId}`, signature),
    verifyWebhook: () => Promise.resolve(false),
    refund: ({ idempotencyKey }) => {
      const refundId = refunds.get(idempotencyKey) ?? `rfnd_SBX${newId()}`;
      refunds.set(idempotencyKey, refundId);
      return Promise.resolve(refundId);
    },
  };
}

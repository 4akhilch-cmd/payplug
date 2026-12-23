/**
 * @module service/payments
 * Order creation and payment confirmation. A payment counts only after its
 * signature is verified, whether it arrives by checkout or by webhook.
 */
import { STORAGE } from '../config';
import { getMachineProfile } from '../core/machines';
import {
  createSession,
  endSession,
  markPaid,
  type RefundStatus,
  type Session,
} from '../core/session';
import { ServiceError, type GatewayName, type PaymentProof, type ServiceDeps } from './ports';
import {
  claimMachine,
  findActive,
  loadSession,
  saveAndSettle,
  saveSession,
  withMachine,
} from './sessions';

/** What the browser needs to open the checkout. */
export interface OrderView {
  readonly sessionId: string;
  readonly orderId: string;
  readonly amountPaise: number;
  readonly gateway: GatewayName;
  readonly keyId: string | null;
}

/** Creates an order for one cycle at the machine's own server-side price. */
export async function createOrder(deps: ServiceDeps, machineId: string): Promise<OrderView> {
  const machine = getMachineProfile(machineId);
  const id = deps.newId();
  const orderId = await deps.gateway.createOrder(machine.pricePaise, id);
  const session = createSession({
    id,
    machineId,
    orderId,
    gateway: deps.gateway.name,
    paidPaise: machine.pricePaise,
    boughtMinutes: machine.minutes,
    createdAt: deps.now(),
  });
  await saveSession(deps, session);
  await deps.store.set(`order:${orderId}`, id, STORAGE.sessionTtlSeconds);
  return {
    sessionId: id,
    orderId,
    amountPaise: machine.pricePaise,
    gateway: deps.gateway.name,
    keyId: deps.gateway.publicKeyId,
  };
}

/** Attaches a verified payment to its wash. Repeats retry failed settlements or change nothing. */
async function recordPayment(
  deps: ServiceDeps,
  orderId: string,
  paymentId: string,
  amountPaise?: number,
): Promise<Session> {
  const id = await deps.store.get(`order:${orderId}`);
  if (id === null) throw new ServiceError(404, 'Order not found.');
  const { machineId } = await loadSession(deps, id);
  return withMachine(deps, machineId, async () => {
    const session = await loadSession(deps, id);
    if (amountPaise !== undefined && amountPaise < session.paidPaise) {
      throw new ServiceError(400, 'Payment amount is less than the wash price.');
    }
    if (session.status === 'ended') return saveAndSettle(deps, session);
    if (session.status !== 'created') return session;
    const paid = markPaid(session, paymentId, deps.now());
    if ((await findActive(deps, machineId)) !== null) {
      return saveAndSettle(deps, endSession(paid, 'machine-busy'));
    }
    await saveSession(deps, paid);
    await claimMachine(deps, paid);
    return paid;
  });
}

/** Confirms a payment from the checkout's signed response. */
export async function confirmPayment(deps: ServiceDeps, proof: PaymentProof): Promise<Session> {
  if (!(await deps.gateway.verifyPayment(proof))) {
    throw new ServiceError(401, 'Payment signature is not valid.');
  }
  return recordPayment(deps, proof.orderId, proof.paymentId);
}

/** Pays an order in the sandbox. Refused when a real gateway is configured. */
export async function simulatePayment(deps: ServiceDeps, orderId: string): Promise<PaymentProof> {
  if (!deps.gateway.simulatePayment) {
    throw new ServiceError(404, 'Simulated payments are off.');
  }
  return deps.gateway.simulatePayment(orderId);
}

/** Webhook events PayPlug acts on, already checked for shape. */
export type WebhookEvent =
  | {
      readonly kind: 'payment.captured';
      readonly orderId: string;
      readonly paymentId: string;
      readonly amountPaise?: number;
    }
  | { readonly kind: 'refund.processed' | 'refund.failed'; readonly refundId: string };

function refundStatusKey(refundId: string): string {
  return `refund:status:${refundId}`;
}

function nextRefundStatus(
  current: RefundStatus | null | undefined,
  incoming: RefundStatus,
): RefundStatus {
  if (current === 'processed') return 'processed';
  return incoming;
}

async function recordRefundStatus(
  deps: ServiceDeps,
  refundId: string,
  status: RefundStatus,
): Promise<void> {
  const prev = (await deps.store.get(refundStatusKey(refundId))) as RefundStatus | null;
  const resolved = nextRefundStatus(prev, status);
  await deps.store.set(refundStatusKey(refundId), resolved, STORAGE.sessionTtlSeconds);
  const id = await deps.store.get(`refund:${refundId}`);
  if (id === null) return;
  try {
    const { machineId } = await loadSession(deps, id);
    await withMachine(deps, machineId, async () => {
      const session = await loadSession(deps, id);
      const finalStatus = nextRefundStatus(session.refundStatus, resolved);
      if (finalStatus !== session.refundStatus) {
        await saveSession(deps, { ...session, refundStatus: finalStatus });
      }
    });
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404) return;
    throw error;
  }
}

/** Handles a webhook; the caller passes the raw body so the signature can be checked. */
export async function handleWebhook(
  deps: ServiceDeps,
  rawBody: string,
  options: {
    readonly signature: string;
    readonly parse: (body: string) => WebhookEvent | null;
  },
): Promise<void> {
  if (!(await deps.gateway.verifyWebhook(rawBody, options.signature))) {
    throw new ServiceError(401, 'Webhook signature is not valid.');
  }
  const event = options.parse(rawBody);
  if (!event) return;
  if (event.kind === 'payment.captured') {
    await recordPayment(deps, event.orderId, event.paymentId, event.amountPaise);
    return;
  }
  await recordRefundStatus(
    deps,
    event.refundId,
    event.kind === 'refund.processed' ? 'processed' : 'failed',
  );
}

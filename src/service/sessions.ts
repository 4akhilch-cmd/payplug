/**
 * @module service/sessions
 * Loads, saves and settles washes. Settlement is a retryable sequence: refund
 * (idempotent at the gateway), ledger (once per wash), then mark as settled.
 */
import { STORAGE } from '../config';
import { toLedgerRecord } from '../core/ledger';
import { applySilence, isActive, type EndReason, type Session } from '../core/session';
import { settle } from '../core/settlement';
import { recordMachineHealth } from './health';
import { appendToLedger } from './ledger';
import { withLock } from './lock';
import { ServiceError, type ServiceDeps } from './ports';

/** Storage key that names the wash currently using a machine. */
function machineKey(machineId: string): string {
  return `machine:${machineId}`;
}

/** Runs `work` with exclusive access to one machine. */
export function withMachine<T>(
  deps: ServiceDeps,
  machineId: string,
  work: () => Promise<T>,
): Promise<T> {
  return withLock(deps.store, machineKey(machineId), work);
}

/** Saves a wash. */
export async function saveSession(deps: ServiceDeps, session: Session): Promise<void> {
  await deps.store.set(`session:${session.id}`, JSON.stringify(session), STORAGE.sessionTtlSeconds);
}

/** Loads a wash or refuses with 404. */
export async function loadSession(deps: ServiceDeps, id: string): Promise<Session> {
  const raw = await deps.store.get(`session:${id}`);
  if (raw === null) throw new ServiceError(404, 'Wash not found.');
  return JSON.parse(raw) as Session;
}

/** Makes a wash the current one on its machine. */
export async function claimMachine(deps: ServiceDeps, session: Session): Promise<void> {
  await deps.store.set(machineKey(session.machineId), session.id, STORAGE.sessionTtlSeconds);
}

/** Refunds the undelivered share. Returns the gateway's refund id, if any. */
async function sendRefund(
  deps: ServiceDeps,
  session: Session,
  amountPaise: number,
): Promise<string | null> {
  if (amountPaise === 0 || session.paymentId === null) return null;
  return deps.gateway.refund({
    paymentId: session.paymentId,
    amountPaise,
    idempotencyKey: `refund-${session.id}`,
  });
}

function initialRefundStatus(refundId: string | null, gateway: string): Session['refundStatus'] {
  if (refundId === null) return null;
  return gateway === 'razorpay' ? 'pending' : 'processed';
}

/** Settles a wash that has ended. */
async function settleSession(
  deps: ServiceDeps,
  session: Session,
  endReason: EndReason,
): Promise<Session> {
  const settlement = settle(session);
  const refundId = await sendRefund(deps, session, settlement.refundPaise);
  let earlyStatus: Session['refundStatus'] = null;
  if (refundId !== null) {
    await deps.store.set(`refund:${refundId}`, session.id, STORAGE.sessionTtlSeconds);
    earlyStatus = (await deps.store.get(`refund:status:${refundId}`)) as Session['refundStatus'];
  }
  const refundStatus = earlyStatus ?? initialRefundStatus(refundId, deps.gateway.name);
  const receipt = await appendToLedger(
    deps.store,
    toLedgerRecord(session, endReason, {
      refundPaise: settlement.refundPaise,
      settledAt: deps.now(),
    }),
  );
  await recordMachineHealth(deps.store, session, endReason, settlement.refundPaise);
  return {
    ...session,
    status: 'settled',
    settlement,
    refundId,
    refundStatus,
    ledgerIndex: receipt.index,
    ledgerHash: receipt.hash,
  };
}

/**
 * Saves a wash and settles it if it has ended. The ended state is saved first,
 * so if the gateway is down the next read tries the refund again.
 */
export async function saveAndSettle(deps: ServiceDeps, session: Session): Promise<Session> {
  await saveSession(deps, session);
  if (session.status !== 'ended' || session.endReason === null) return session;
  const settled = await settleSession(deps, session, session.endReason);
  await saveSession(deps, settled);
  return settled;
}

/** True when a read should also change the wash. */
function needsWork(deps: ServiceDeps, session: Session): boolean {
  return applySilence(session, deps.now(), deps.silence).status === 'ended';
}

/** Moves a wash forward if its device went silent. Caller holds the machine lock. */
export async function refreshLocked(deps: ServiceDeps, id: string): Promise<Session> {
  const session = await loadSession(deps, id);
  if (!needsWork(deps, session)) return session;
  return saveAndSettle(deps, applySilence(session, deps.now(), deps.silence));
}

/** Reads a wash, first settling it if its device has gone silent. */
export async function getSession(deps: ServiceDeps, id: string): Promise<Session> {
  const session = await loadSession(deps, id);
  if (!needsWork(deps, session)) return session;
  return withMachine(deps, session.machineId, () => refreshLocked(deps, id));
}

async function activeOrNull(load: () => Promise<Session>): Promise<Session | null> {
  try {
    const session = await load();
    return isActive(session) ? session : null;
  } catch (error) {
    if (error instanceof ServiceError && error.status === 404) return null;
    throw error;
  }
}

/** The wash that may use the machine right now. Caller holds the machine lock. */
export async function findActive(deps: ServiceDeps, machineId: string): Promise<Session | null> {
  const id = await deps.store.get(machineKey(machineId));
  if (id === null) return null;
  return activeOrNull(() => refreshLocked(deps, id));
}

/** Returns the wash currently active on a machine, or `null` when idle. */
export async function getMachineSession(
  deps: ServiceDeps,
  machineId: string,
): Promise<Session | null> {
  const id = await deps.store.get(machineKey(machineId));
  if (id === null) return null;
  return activeOrNull(() => getSession(deps, id));
}

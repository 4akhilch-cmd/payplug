/**
 * @module core/session
 * The life of one paid wash as pure state changes. No clock, storage or
 * network here: the service layer supplies those.
 */
import { METER, TWIN } from '../config';
import type { MeterLimits } from './machines';
import type { Settlement } from './settlement';

/** Why a wash ended. */
export type EndReason =
  'completed' | 'machine-stopped' | 'overload' | 'device-lost' | 'never-started' | 'machine-busy';

/** Where a wash is in its life. */
export type SessionStatus = 'created' | 'paid' | 'running' | 'ended' | 'settled';

/** Lifecycle state of a gateway refund. */
export type RefundStatus = 'pending' | 'processed' | 'failed';

/** One paid wash. */
export interface Session {
  readonly id: string;
  readonly machineId: string;
  readonly orderId: string;
  readonly paymentId: string | null;
  readonly gateway?: 'razorpay' | 'sandbox';
  readonly status: SessionStatus;
  readonly paidPaise: number;
  readonly boughtMinutes: number;
  readonly deliveredMinutes: number;
  readonly idleMinutes: number;
  readonly totalIdleMinutes?: number;
  readonly lastSeq: number;
  readonly samples: readonly number[];
  readonly createdAt: number;
  /** Timestamp of first device unlock; used to bound reported wash minutes. */
  readonly unlockedAt?: number | null;
  /** Last time payment or the device moved this session forward. */
  readonly lastSeenAt: number;
  readonly endReason: EndReason | null;
  readonly settlement: Settlement | null;
  readonly refundId: string | null;
  readonly refundStatus?: RefundStatus | null;
  readonly ledgerIndex?: number | null;
  readonly ledgerHash?: string | null;
}

/** What is known when an order is created. */
export type NewSession = Pick<
  Session,
  'id' | 'machineId' | 'orderId' | 'paidPaise' | 'boughtMinutes' | 'createdAt' | 'gateway'
>;

/** How long to wait for a silent device, plus the minimum wall-clock pace per sample. */
export interface SilenceLimits {
  readonly heartbeatMs: number;
  readonly pickupMs: number;
  readonly minSampleMs?: number;
}

/** Starts a session that is waiting for payment. */
export function createSession(input: NewSession): Session {
  return {
    ...input,
    paymentId: null,
    status: 'created',
    deliveredMinutes: 0,
    idleMinutes: 0,
    totalIdleMinutes: 0,
    lastSeq: 0,
    samples: [],
    lastSeenAt: input.createdAt,
    endReason: null,
    settlement: null,
    refundId: null,
    refundStatus: null,
  };
}

/** Records the payment; the machine may now be unlocked. */
export function markPaid(session: Session, paymentId: string, now: number): Session {
  return { ...session, status: 'paid', paymentId, lastSeenAt: now };
}

/** Ends the wash; settlement follows. */
export function endSession(session: Session, endReason: EndReason): Session {
  return { ...session, status: 'ended', endReason };
}

/** True while the machine may still be running for this session. */
export function isActive(session: Session): boolean {
  return session.status === 'paid' || session.status === 'running';
}

/** Applies one current reading (one cycle minute). */
function applySample(session: Session, milliamps: number, limits: MeterLimits): Session {
  const next = { ...session, samples: [...session.samples, milliamps] };
  const overload = Math.min(limits.overloadMilliamps, METER.absoluteMaxMilliamps);
  if (milliamps >= overload) return endSession(next, 'overload');
  if (milliamps < limits.runMinMilliamps) return applyIdleMinute(next, limits);
  const delivered = Math.min(next.boughtMinutes, next.deliveredMinutes + next.idleMinutes + 1);
  const running = { ...next, deliveredMinutes: delivered, idleMinutes: 0 };
  return delivered >= running.boughtMinutes ? endSession(running, 'completed') : running;
}

/** Counts a quiet minute; waits out soak/fill pauses up to single and total limits without charging unresumed minutes. */
function applyIdleMinute(session: Session, limits: MeterLimits): Session {
  const idleMinutes = session.idleMinutes + 1;
  const totalIdleMinutes = (session.totalIdleMinutes ?? 0) + 1;
  const idle = { ...session, idleMinutes, totalIdleMinutes };
  const hitLimit =
    idleMinutes >= limits.idleLimitMinutes || totalIdleMinutes >= limits.maxTotalIdleMinutes;
  const hitCycleEnd = idle.deliveredMinutes + idleMinutes >= idle.boughtMinutes;
  if (!hitLimit && !hitCycleEnd) return idle;
  return endSession(idle, idle.deliveredMinutes > 0 ? 'machine-stopped' : 'never-started');
}

/**
 * Applies a verified batch of readings. A batch the server already has
 * (`seq` not newer) changes nothing, so a device can safely resend.
 */
export function applyReadings(
  session: Session,
  batch: { readonly seq: number; readonly samples: readonly number[] },
  now: number,
  limits: MeterLimits = METER,
): Session {
  if (!isActive(session) || batch.seq <= session.lastSeq) return session;
  const start: Session = { ...session, status: 'running', lastSeq: batch.seq, lastSeenAt: now };
  return batch.samples.reduce(
    (state, sample) => (isActive(state) ? applySample(state, sample, limits) : state),
    start,
  );
}

/** True when a report claims more wash minutes than wall-clock time since unlock allows. */
export function exceedsElapsedTime(
  session: Session,
  addedSamples: number,
  now: number,
  minSampleMs = 0,
): boolean {
  if (minSampleMs <= 0) return false;
  const origin = session.unlockedAt ?? session.lastSeenAt;
  const elapsed = Math.max(0, now - origin);
  const maxAllowed = Math.floor(elapsed / minSampleMs) + TWIN.batchSize;
  return session.samples.length + addedSamples > maxAllowed;
}

/** Ends a session whose device has gone silent for too long. */
export function applySilence(session: Session, now: number, limits: SilenceLimits): Session {
  const silentMs = now - session.lastSeenAt;
  if (session.status === 'paid' && silentMs > limits.pickupMs) {
    return endSession(session, 'never-started');
  }
  if (session.status === 'running' && silentMs > limits.heartbeatMs) {
    return endSession(session, 'device-lost');
  }
  return session;
}

/**
 * @module device/twin-job
 * Pure job-state transitions and HTTP error classification for {@link WasherTwin}.
 */
import { METER, TWIN } from '../config';
import type { DeviceReport, Unlock } from '../core/protocol';

/** The active wash job held in the box's RAM. */
export interface TwinJob {
  readonly unlock: Unlock;
  readonly seq: number;
  readonly delivered: number;
  readonly idle: number;
  readonly totalIdle: number;
  readonly unsent: readonly number[];
  readonly outbox: readonly DeviceReport[];
  readonly lastAckAt: number;
  readonly failures: number;
  readonly retryAtTick: number;
}

const PERMANENT_HTTP = /^HTTP (400|401|403|409)\b/;

/** True when the server permanently rejected a report (so retrying would never help). */
export function isPermanentRejection(error: unknown): boolean {
  if (error instanceof Error && PERMANENT_HTTP.test(error.message)) return true;
  const status = (error as { status?: unknown } | null)?.status;
  return status === 400 || status === 401 || status === 403 || status === 409;
}

function isPauseEnded(job: TwinJob, isRunning: boolean, isOverload: boolean): boolean {
  if (isRunning || isOverload) return false;
  return job.idle >= job.unlock.idleLimitMin || job.totalIdle >= job.unlock.maxTotalIdleMin;
}

/** Advances one wash minute and decides whether to cut the relay or seal a batch now. */
export function advanceTwinJob(
  job: TwinJob,
  milliamps: number,
): { readonly next: TwinJob; readonly isOverload: boolean; readonly seal: boolean } {
  const overloadLimit = Math.min(job.unlock.overloadMa, METER.absoluteMaxMilliamps);
  const isOverload = milliamps >= overloadLimit;
  const isRunning = milliamps >= job.unlock.runMinMa && !isOverload;
  const delivered = isRunning ? job.delivered + job.idle + 1 : job.delivered;
  const idle = isRunning ? 0 : job.idle + 1;
  const totalIdle = isRunning ? job.totalIdle : job.totalIdle + 1;
  const next: TwinJob = { ...job, delivered, idle, totalIdle, unsent: [...job.unsent, milliamps] };
  const cycleDone = next.delivered + next.idle >= job.unlock.minutes;
  const seal =
    isOverload ||
    cycleDone ||
    isPauseEnded(next, isRunning, isOverload) ||
    next.unsent.length >= TWIN.batchSize;
  return { next, isOverload, seal };
}

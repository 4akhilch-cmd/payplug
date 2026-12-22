/**
 * @module core/health
 * Pure deterministic machine health summary and drift/cut-short warnings
 * computed solely from stored current readings and settlement outcomes.
 */
import { HEALTH } from '../config';
import type { MeterLimits } from './machines';
import type { EndReason } from './session';

/** Per-wash metrics stored for machine health (contains no resident data). */
export interface HealthWash {
  readonly sessionId?: string;
  readonly boughtMinutes: number;
  readonly deliveredMinutes: number;
  readonly paidPaise: number;
  readonly refundPaise: number;
  readonly endReason: EndReason;
  readonly avgRunningMa: number | null;
}

/** Aggregated health report for one machine. */
export interface MachineHealthReport {
  readonly machineId: string;
  readonly washes: number;
  readonly deliveredMinutes: number;
  readonly refundedMinutes: number;
  readonly revenueKeptPaise: number;
  readonly refundsByCause: Readonly<Partial<Record<EndReason, number>>>;
  readonly baselineRunningMa: number | null;
  readonly recentRunningMa: number | null;
  readonly warnings: readonly string[];
}

const CUT_SHORT_REASONS = new Set<EndReason>(['overload', 'machine-stopped', 'device-lost']);

/** Average current (mA) across samples inside the running range, or `null` if none. */
export function averageRunningMa(samples: readonly number[], limits: MeterLimits): number | null {
  const running = samples.filter(
    (ma) => ma >= limits.runMinMilliamps && ma < limits.overloadMilliamps,
  );
  if (running.length === 0) return null;
  return Math.round(running.reduce((sum, ma) => sum + ma, 0) / running.length);
}

function mean(values: readonly number[]): number {
  return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
}

function collectWarnings(
  washes: readonly HealthWash[],
  baselineMa: number | null,
  recentMa: number | null,
): string[] {
  const warnings: string[] = [];
  if (baselineMa !== null && recentMa !== null && baselineMa > 0) {
    const drift = Math.round((Math.abs(recentMa - baselineMa) / baselineMa) * 100);
    if (drift >= HEALTH.driftPercent) {
      warnings.push(`Running current drifted ${String(drift)}% from earlier washes.`);
    }
  }
  const tail = washes.slice(-HEALTH.cutShortWindow);
  const cutShorts = tail.filter((w) => CUT_SHORT_REASONS.has(w.endReason)).length;
  if (cutShorts >= HEALTH.cutShortMin) {
    warnings.push(
      `Cut short repeatedly (${String(cutShorts)} of last ${String(tail.length)} washes).`,
    );
  }
  return warnings;
}

/** Builds a machine's health report from its historical settled washes. */
export function buildHealthReport(
  machineId: string,
  washes: readonly HealthWash[],
): MachineHealthReport {
  let deliveredMinutes = 0;
  let refundedMinutes = 0;
  let revenueKeptPaise = 0;
  const refundsByCause: Partial<Record<EndReason, number>> = {};
  const machineWashes: HealthWash[] = [];
  for (const w of washes) {
    if (w.refundPaise > 0) {
      refundsByCause[w.endReason] = (refundsByCause[w.endReason] ?? 0) + w.refundPaise;
    }
    if (w.endReason === 'machine-busy') continue;
    machineWashes.push(w);
    deliveredMinutes += w.deliveredMinutes;
    refundedMinutes += Math.max(0, w.boughtMinutes - w.deliveredMinutes);
    revenueKeptPaise += w.paidPaise - w.refundPaise;
  }
  const withCurrent = machineWashes
    .map((w) => w.avgRunningMa)
    .filter((v): v is number => v !== null);
  const hasDriftData = withCurrent.length >= HEALTH.minDriftWashes;
  const recentRunningMa = hasDriftData ? mean(withCurrent.slice(-HEALTH.recentWindow)) : null;
  const baselineRunningMa = hasDriftData ? mean(withCurrent.slice(0, -HEALTH.recentWindow)) : null;
  return {
    machineId,
    washes: machineWashes.length,
    deliveredMinutes,
    refundedMinutes,
    revenueKeptPaise,
    refundsByCause,
    baselineRunningMa,
    recentRunningMa,
    warnings: collectWarnings(machineWashes, baselineRunningMa, recentRunningMa),
  };
}

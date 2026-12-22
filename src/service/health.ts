/**
 * @module service/health
 * Persists per-machine wash telemetry and builds owner health reports.
 */
import {
  averageRunningMa,
  buildHealthReport,
  type HealthWash,
  type MachineHealthReport,
} from '../core/health';
import { getMachineProfile } from '../core/machines';
import type { EndReason, Session } from '../core/session';
import type { Store } from './ports';

function healthKey(machineId: string): string {
  return `health:${machineId}`;
}

/** Appends one settled wash's non-personal metrics to its machine's health log. */
export async function recordMachineHealth(
  store: Store,
  session: Session,
  endReason: EndReason,
  refundPaise: number,
): Promise<void> {
  const seen = `health:seen:${session.id}`;
  if ((await store.get(seen)) !== null) return;
  const limits = getMachineProfile(session.machineId);
  const row: HealthWash = {
    boughtMinutes: session.boughtMinutes,
    deliveredMinutes: session.deliveredMinutes,
    paidPaise: session.paidPaise,
    refundPaise,
    endReason,
    avgRunningMa: averageRunningMa(session.samples, limits),
  };
  await store.append(healthKey(session.machineId), JSON.stringify(row));
  await store.set(seen, '1');
}

/** Loads and computes the health report for one machine. */
export async function getMachineHealth(
  store: Store,
  machineId: string,
): Promise<MachineHealthReport> {
  const rows = await store.list(healthKey(machineId));
  const washes = rows.map((raw) => JSON.parse(raw) as HealthWash);
  return buildHealthReport(machineId, washes);
}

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

function seenHealthKey(sessionId: string): string {
  return `health:seen:${sessionId}`;
}

/** Appends one settled wash's non-personal metrics; repairs an interrupted append via `last`. */
export async function recordMachineHealth(
  store: Store,
  session: Session,
  endReason: EndReason,
  refundPaise: number,
): Promise<void> {
  const key = healthKey(session.machineId);
  const lastRaw = await store.last(key);
  if (lastRaw !== null) {
    const last = JSON.parse(lastRaw) as HealthWash;
    if (last.sessionId) await store.set(seenHealthKey(last.sessionId), '1');
    if (last.sessionId === session.id) return;
  }
  if ((await store.get(seenHealthKey(session.id))) !== null) return;
  const limits = getMachineProfile(session.machineId);
  const row: HealthWash = {
    sessionId: session.id,
    boughtMinutes: session.boughtMinutes,
    deliveredMinutes: session.deliveredMinutes,
    paidPaise: session.paidPaise,
    refundPaise,
    endReason,
    avgRunningMa: averageRunningMa(session.samples, limits),
  };
  await store.append(key, JSON.stringify(row));
  await store.set(seenHealthKey(session.id), '1');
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

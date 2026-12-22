/**
 * @module service/devices
 * The two calls a PayPlug box makes: ask for an unlock and report current.
 */
import { getMachineProfile } from '../core/machines';
import { applyReadings, exceedsElapsedTime, isActive } from '../core/session';
import {
  deriveBoxKey,
  signUnlock,
  verifyReport,
  type Challenge,
  type DeviceReport,
  type Unlock,
} from '../core/protocol';
import { ServiceError, type ServiceDeps } from './ports';
import {
  findActive,
  loadSession,
  refreshLocked,
  saveAndSettle,
  saveSession,
  withMachine,
} from './sessions';

/** Answer to a device asking whether it may run. */
export interface PollReply {
  readonly unlock: Unlock | null;
}

/** Answer to a current report: whether to keep the relay on. */
export interface ReportReply {
  readonly run: boolean;
  readonly deliveredMinutes: number;
}

/** Signs an unlock for the paid wash on this machine, if there is one. */
export async function pollDevice(deps: ServiceDeps, challenge: Challenge): Promise<PollReply> {
  const session = await withMachine(deps, challenge.machineId, async () => {
    const active = await findActive(deps, challenge.machineId);
    if (active?.status !== 'paid') return active;
    const now = deps.now();
    const started = {
      ...active,
      status: 'running' as const,
      unlockedAt: active.unlockedAt ?? now,
      lastSeenAt: now,
    };
    await saveSession(deps, started);
    return started;
  });
  if (session === null) return { unlock: null };
  const machine = getMachineProfile(challenge.machineId);
  const boxKey = await deriveBoxKey(deps.deviceKey, challenge.machineId);
  const unlock = await signUnlock(boxKey, challenge, {
    sessionId: session.id,
    minutes: session.boughtMinutes - session.deliveredMinutes,
    fromSeq: session.lastSeq + 1,
    runMinMa: machine.runMinMilliamps,
    overloadMa: machine.overloadMilliamps,
  });
  return { unlock };
}

/** Counts a signed batch of readings and settles the wash if it is over. */
export async function reportReadings(
  deps: ServiceDeps,
  report: DeviceReport,
): Promise<ReportReply> {
  const boxKey = await deriveBoxKey(deps.deviceKey, report.machineId);
  if (!(await verifyReport(boxKey, report))) {
    throw new ServiceError(401, 'Report signature is not valid.');
  }
  return withMachine(deps, report.machineId, async () => {
    const { machineId } = await loadSession(deps, report.sessionId);
    if (machineId !== report.machineId) throw new ServiceError(403, 'Wrong machine.');
    const current = await refreshLocked(deps, report.sessionId);
    if (isActive(current) && report.seq > current.lastSeq + 1) {
      throw new ServiceError(409, 'Out-of-sequence report.');
    }
    if (
      isActive(current) &&
      report.seq === current.lastSeq + 1 &&
      exceedsElapsedTime(current, report.samples.length, deps.now(), deps.silence.minSampleMs)
    ) {
      throw new ServiceError(400, 'Readings exceed elapsed time.');
    }
    const machine = getMachineProfile(report.machineId);
    const updated = applyReadings(current, report, deps.now(), machine);
    const saved = updated === current ? current : await saveAndSettle(deps, updated);
    return { run: isActive(saved), deliveredMinutes: saved.deliveredMinutes };
  });
}

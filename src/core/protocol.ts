/**
 * @module core/protocol
 * Messages between the server and a PayPlug device, and exactly which bytes
 * each side signs. `firmware/sketch.ino` implements the same strings.
 */
import { hmacHex, verifyHmac } from './crypto';

/** Permission to run, bound to one device challenge so it can't be replayed. */
export interface Unlock {
  readonly sessionId: string;
  readonly minutes: number;
  /** First report number the server will accept (above 1 after a power blip). */
  readonly fromSeq: number;
  /** Minimum current (mA) that counts as running for this machine. */
  readonly runMinMa: number;
  /** Overload current (mA) at which the box must cut the relay. */
  readonly overloadMa: number;
  /** Consecutive idle minutes allowed before stopping. */
  readonly idleLimitMin: number;
  /** Total idle minutes allowed across the whole cycle before stopping. */
  readonly maxTotalIdleMin: number;
  readonly signature: string;
}

/** Which device an unlock is for and the random challenge it sent. */
export interface Challenge {
  readonly machineId: string;
  readonly nonce: string;
}

/** A signed poll request proving the box holds its per-machine key. */
export interface SignedPoll extends Challenge {
  readonly signature: string;
}

/** A batch of current readings, one per wash minute, in milliamps. */
export interface DeviceReport {
  readonly machineId: string;
  readonly sessionId: string;
  readonly seq: number;
  readonly samples: readonly number[];
  readonly signature: string;
}

/** The exact text signed for an unlock. */
function unlockText(challenge: Challenge, unlock: Omit<Unlock, 'signature'>): string {
  return [
    'unlock',
    challenge.machineId,
    challenge.nonce,
    unlock.sessionId,
    unlock.minutes,
    unlock.fromSeq,
    unlock.runMinMa,
    unlock.overloadMa,
    unlock.idleLimitMin,
    unlock.maxTotalIdleMin,
  ].join('|');
}

/** The exact text signed for a poll request. */
function pollText(challenge: Challenge): string {
  return ['poll', challenge.machineId, challenge.nonce].join('|');
}

/** The exact text signed for a report. */
function reportText(report: Omit<DeviceReport, 'signature'>): string {
  return ['report', report.machineId, report.sessionId, report.seq, report.samples.join(',')].join(
    '|',
  );
}

/** Derives a machine's unique box key from the server master key. */
export function deriveBoxKey(masterKey: string, machineId: string): Promise<string> {
  return hmacHex(masterKey, machineId);
}

/** Signs a poll challenge with the box's per-machine key. */
export async function signPoll(key: string, challenge: Challenge): Promise<SignedPoll> {
  return { ...challenge, signature: await hmacHex(key, pollText(challenge)) };
}

/** True when the poll was signed by the box holding `key`. */
export function verifyPoll(key: string, poll: SignedPoll): Promise<boolean> {
  return verifyHmac(key, pollText(poll), poll.signature);
}

/** Signs an unlock for one device challenge. */
export async function signUnlock(
  key: string,
  challenge: Challenge,
  unlock: Omit<Unlock, 'signature'>,
): Promise<Unlock> {
  return { ...unlock, signature: await hmacHex(key, unlockText(challenge, unlock)) };
}

/** True when the unlock was signed for this device and this challenge. */
export function verifyUnlock(key: string, challenge: Challenge, unlock: Unlock): Promise<boolean> {
  return verifyHmac(key, unlockText(challenge, unlock), unlock.signature);
}

/** Signs a batch of readings. */
export async function signReport(
  key: string,
  report: Omit<DeviceReport, 'signature'>,
): Promise<DeviceReport> {
  return { ...report, signature: await hmacHex(key, reportText(report)) };
}

/** True when the readings came from the device that holds `key`. */
export function verifyReport(key: string, report: DeviceReport): Promise<boolean> {
  return verifyHmac(key, reportText(report), report.signature);
}

/**
 * @module core/ledger
 * Append-only settlement log. Each entry's hash covers the previous hash, so
 * changing any old row breaks every row after it.
 */
import { sha256Hex } from './crypto';
import type { EndReason, Session } from './session';

/** The facts recorded for one settled wash. */
export interface LedgerRecord {
  readonly sessionId: string;
  readonly machineId: string;
  readonly boughtMinutes: number;
  readonly deliveredMinutes: number;
  readonly paidPaise: number;
  readonly refundPaise: number;
  readonly endReason: EndReason;
  readonly settledAt: number;
}

/** A record chained to the one before it. */
export interface LedgerEntry {
  readonly record: LedgerRecord;
  readonly previousHash: string;
  readonly hash: string;
}

/** Hash that the first entry points back to. */
export const GENESIS_HASH = '0'.repeat(64);

/** Hash of a record chained to the previous entry. */
function hashRecord(previousHash: string, record: LedgerRecord): Promise<string> {
  const fields = [
    previousHash,
    record.sessionId,
    record.machineId,
    record.boughtMinutes,
    record.deliveredMinutes,
    record.paidPaise,
    record.refundPaise,
    record.endReason,
    record.settledAt,
  ];
  return sha256Hex(fields.join('|'));
}

/** Builds the ledger record for a session that has ended. */
export function toLedgerRecord(
  session: Session,
  endReason: EndReason,
  outcome: { readonly refundPaise: number; readonly settledAt: number },
): LedgerRecord {
  return {
    sessionId: session.id,
    machineId: session.machineId,
    boughtMinutes: session.boughtMinutes,
    deliveredMinutes: session.deliveredMinutes,
    paidPaise: session.paidPaise,
    endReason,
    ...outcome,
  };
}

/** Chains a record onto the current end of the ledger. */
export async function chainRecord(
  previous: LedgerEntry | undefined,
  record: LedgerRecord,
): Promise<LedgerEntry> {
  const previousHash = previous?.hash ?? GENESIS_HASH;
  return { record, previousHash, hash: await hashRecord(previousHash, record) };
}

/** Index of the first broken entry, or `null` when the whole chain is intact. */
export async function findBrokenEntry(entries: readonly LedgerEntry[]): Promise<number | null> {
  let expectedPrevious = GENESIS_HASH;
  for (const [index, entry] of entries.entries()) {
    const hash = await hashRecord(expectedPrevious, entry.record);
    if (entry.previousHash !== expectedPrevious || entry.hash !== hash) return index;
    expectedPrevious = entry.hash;
  }
  return null;
}

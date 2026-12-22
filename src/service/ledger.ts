/**
 * @module service/ledger
 * Stores settlements in the tamper-evident ledger, checks the chain, and
 * verifies individual resident receipts against the ledger.
 */
import { chainRecord, findBrokenEntry, type LedgerEntry, type LedgerRecord } from '../core/ledger';
import { withLock } from './lock';
import type { Store } from './ports';

/** Storage key of the ledger list. */
export const LEDGER_KEY = 'ledger';

function seenKey(sessionId: string): string {
  return `ledger:seen:${sessionId}`;
}

/** Position and hash of a settled wash in the ledger. */
export interface LedgerReceipt {
  readonly index: number;
  readonly hash: string;
}

/** The whole ledger and the result of checking its hashes. */
export interface LedgerView {
  readonly entries: readonly LedgerEntry[];
  readonly brokenAt: number | null;
}

/** Result of checking one resident receipt against the current ledger. */
export interface ReceiptCheck {
  readonly sessionId: string;
  readonly valid: boolean;
  readonly ledgerIndex: number | null;
  readonly expectedHash: string | null;
  readonly actualHash: string | null;
}

/** Reads every entry, oldest first. */
async function readEntries(store: Store): Promise<LedgerEntry[]> {
  const rows = await store.list(LEDGER_KEY);
  return rows.map((row) => JSON.parse(row) as LedgerEntry);
}

async function repairLastSeen(store: Store, previous: LedgerEntry): Promise<LedgerReceipt> {
  const existing = await store.get(seenKey(previous.record.sessionId));
  if (existing !== null) return JSON.parse(existing) as LedgerReceipt;
  const len = (await store.list(LEDGER_KEY)).length;
  const repaired: LedgerReceipt = { index: len - 1, hash: previous.hash };
  await store.set(seenKey(previous.record.sessionId), JSON.stringify(repaired));
  return repaired;
}

/** Adds a settlement once and returns its ledger position and hash. */
export async function appendToLedger(store: Store, record: LedgerRecord): Promise<LedgerReceipt> {
  return withLock(store, LEDGER_KEY, async () => {
    const lastRaw = await store.last(LEDGER_KEY);
    const previous = lastRaw === null ? undefined : (JSON.parse(lastRaw) as LedgerEntry);
    if (previous !== undefined) {
      const prevReceipt = await repairLastSeen(store, previous);
      if (previous.record.sessionId === record.sessionId) return prevReceipt;
    }
    const existing = await store.get(seenKey(record.sessionId));
    if (existing !== null) return JSON.parse(existing) as LedgerReceipt;
    const entry = await chainRecord(previous, record);
    const length = await store.append(LEDGER_KEY, JSON.stringify(entry));
    const receipt: LedgerReceipt = { index: length - 1, hash: entry.hash };
    await store.set(seenKey(record.sessionId), JSON.stringify(receipt));
    return receipt;
  });
}

/** Reads the ledger and verifies it. */
export async function getLedger(store: Store): Promise<LedgerView> {
  const entries = await readEntries(store);
  return { entries, brokenAt: await findBrokenEntry(entries) };
}

/** Checks whether the ledger still holds the exact entry for a settled receipt. */
export async function verifyLedgerReceipt(
  store: Store,
  input: {
    readonly sessionId: string;
    readonly index: number | null;
    readonly hash: string | null;
  },
): Promise<ReceiptCheck> {
  const { entries, brokenAt } = await getLedger(store);
  const foundIndex =
    input.index ?? entries.findIndex((item) => item.record.sessionId === input.sessionId);
  const ledgerIndex = foundIndex >= 0 ? foundIndex : null;
  const entry = ledgerIndex === null ? undefined : entries[ledgerIndex];
  const actualHash = entry?.hash ?? null;
  const valid =
    brokenAt === null &&
    entry?.record.sessionId === input.sessionId &&
    input.hash !== null &&
    actualHash === input.hash;
  return {
    sessionId: input.sessionId,
    valid,
    ledgerIndex,
    expectedHash: input.hash,
    actualHash,
  };
}

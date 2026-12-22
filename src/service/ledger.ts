/**
 * @module service/ledger
 * Stores settlements in the tamper-evident ledger and checks the chain.
 */
import { chainRecord, findBrokenEntry, type LedgerEntry, type LedgerRecord } from '../core/ledger';
import { withLock } from './lock';
import type { Store } from './ports';

/** Storage key of the ledger list. */
export const LEDGER_KEY = 'ledger';

/** The whole ledger and the result of checking its hashes. */
export interface LedgerView {
  readonly entries: readonly LedgerEntry[];
  readonly brokenAt: number | null;
}

/** Reads every entry, oldest first. */
async function readEntries(store: Store): Promise<LedgerEntry[]> {
  const rows = await store.list(LEDGER_KEY);
  return rows.map((row) => JSON.parse(row) as LedgerEntry);
}

/** Adds a settlement once; a retry for the same wash adds nothing. */
export async function appendToLedger(store: Store, record: LedgerRecord): Promise<void> {
  await withLock(store, LEDGER_KEY, async () => {
    const entries = await readEntries(store);
    if (entries.some((entry) => entry.record.sessionId === record.sessionId)) return;
    const entry = await chainRecord(entries.at(-1), record);
    await store.append(LEDGER_KEY, JSON.stringify(entry));
  });
}

/** Reads the ledger and verifies it. */
export async function getLedger(store: Store): Promise<LedgerView> {
  const entries = await readEntries(store);
  return { entries, brokenAt: await findBrokenEntry(entries) };
}

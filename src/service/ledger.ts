/**
 * @module service/ledger
 * Stores settlements in the tamper-evident ledger and checks the chain.
 */
import { chainRecord, findBrokenEntry, type LedgerEntry, type LedgerRecord } from '../core/ledger';
import { withLock } from './lock';
import type { Store } from './ports';

/** Storage key of the ledger list. */
export const LEDGER_KEY = 'ledger';
const LEDGER_TIP_KEY = 'ledger:tip';

function seenKey(sessionId: string): string {
  return `ledger:seen:${sessionId}`;
}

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

/** Reads the latest ledger entry in O(1) when the tip key is present. */
async function readTip(store: Store): Promise<LedgerEntry | undefined> {
  const tip = await store.get(LEDGER_TIP_KEY);
  if (tip !== null) return JSON.parse(tip) as LedgerEntry;
  return (await readEntries(store)).at(-1);
}

/** Adds a settlement once; a retry for the same wash adds nothing. */
export async function appendToLedger(store: Store, record: LedgerRecord): Promise<void> {
  await withLock(store, LEDGER_KEY, async () => {
    if ((await store.get(seenKey(record.sessionId))) !== null) return;
    const previous = await readTip(store);
    const entry = await chainRecord(previous, record);
    await store.append(LEDGER_KEY, JSON.stringify(entry));
    await store.set(LEDGER_TIP_KEY, JSON.stringify(entry));
    await store.set(seenKey(record.sessionId), '1');
  });
}

/** Reads the ledger and verifies it. */
export async function getLedger(store: Store): Promise<LedgerView> {
  const entries = await readEntries(store);
  return { entries, brokenAt: await findBrokenEntry(entries) };
}

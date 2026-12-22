/**
 * @module service/ledger
 * Stores settlements in the tamper-evident ledger and checks the chain.
 */
import { chainRecord, findBrokenEntry, type LedgerEntry, type LedgerRecord } from '../core/ledger';
import { withLock } from './lock';
import type { Store } from './ports';

/** Storage key of the ledger list. */
export const LEDGER_KEY = 'ledger';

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

/** Adds a settlement once; repairs an interrupted append before chaining from the real last item. */
export async function appendToLedger(store: Store, record: LedgerRecord): Promise<void> {
  await withLock(store, LEDGER_KEY, async () => {
    const lastRaw = await store.last(LEDGER_KEY);
    const previous = lastRaw === null ? undefined : (JSON.parse(lastRaw) as LedgerEntry);
    if (previous !== undefined) {
      await store.set(seenKey(previous.record.sessionId), '1');
      if (previous.record.sessionId === record.sessionId) return;
    }
    if ((await store.get(seenKey(record.sessionId))) !== null) return;
    const entry = await chainRecord(previous, record);
    await store.append(LEDGER_KEY, JSON.stringify(entry));
    await store.set(seenKey(record.sessionId), '1');
  });
}

/** Reads the ledger and verifies it. */
export async function getLedger(store: Store): Promise<LedgerView> {
  const entries = await readEntries(store);
  return { entries, brokenAt: await findBrokenEntry(entries) };
}

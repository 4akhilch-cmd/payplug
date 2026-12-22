/**
 * @module components/Ledger
 * The owner's view: every settlement, and whether anyone edited history.
 */
import type { ReactElement } from 'react';
import type { LedgerEntry } from '../core/ledger';
import { formatRupees } from '../core/settlement';
import type { LedgerView } from '../service/ledger';
import { END_REASON_TEXT } from './end-reasons';

const SHORT_HASH = 10;

/** Props for {@link Ledger}. */
export interface LedgerProps {
  readonly ledger: LedgerView;
  readonly onTamper: (() => void) | null;
}

/** One settled wash. */
function LedgerRow({ entry }: { readonly entry: LedgerEntry }): ReactElement {
  const { boughtMinutes, deliveredMinutes, endReason, paidPaise, refundPaise } = entry.record;
  return (
    <tr>
      <td>{END_REASON_TEXT[endReason]}</td>
      <td>
        {deliveredMinutes}/{boughtMinutes} min
      </td>
      <td>{formatRupees(paidPaise - refundPaise)}</td>
      <td>{formatRupees(refundPaise)}</td>
      <td>
        <code>{entry.hash.slice(0, SHORT_HASH)}</code>
      </td>
    </tr>
  );
}

/** Result of checking the hash chain. */
function LedgerVerdict({ ledger }: { readonly ledger: LedgerView }): ReactElement {
  if (ledger.brokenAt !== null) {
    return (
      <p role="status" className="verdict verdict-broken">
        Tampering found at entry {ledger.brokenAt + 1}. Its hash no longer matches.
      </p>
    );
  }
  return (
    <p role="status" className="verdict">
      {ledger.entries.length === 0 ? 'No washes settled yet.' : 'Every entry checks out.'}
    </p>
  );
}

/** Renders the ledger and its verdict. */
export function Ledger({ ledger, onTamper }: LedgerProps): ReactElement {
  const hasRefund = ledger.entries.some((entry) => entry.record.refundPaise > 0);
  return (
    <section className="ledger" id="ledger" aria-labelledby="ledger-title">
      <h2 id="ledger-title">The owner&apos;s ledger</h2>
      <p>Each entry is locked to the one before it, so nobody can quietly edit an old refund.</p>
      <LedgerVerdict ledger={ledger} />
      {ledger.entries.length > 0 && (
        <div className="table-scroll" role="region" aria-label="Settled washes" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">What happened</th>
                <th scope="col">Delivered</th>
                <th scope="col">Owner keeps</th>
                <th scope="col">Refunded</th>
                <th scope="col">Hash</th>
              </tr>
            </thead>
            <tbody>
              {ledger.entries.map((entry) => (
                <LedgerRow key={entry.record.sessionId} entry={entry} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {onTamper && hasRefund && ledger.brokenAt === null && (
        <button type="button" onClick={onTamper}>
          Secretly edit the first refund
        </button>
      )}
    </section>
  );
}

/**
 * @module components/Receipt
 * What the resident sees once the wash is settled.
 */
import type { ReactElement } from 'react';
import { getMachineProfile } from '../core/machines';
import type { Session } from '../core/session';
import { formatRupees, type Settlement } from '../core/settlement';
import { END_REASON_TEXT } from './end-reasons';

/** Props for {@link Receipt}. */
export interface ReceiptProps {
  readonly session: Session;
  readonly settlement: Settlement;
}

const SHORT_HASH = 10;

function ReceiptIds({ session }: { readonly session: Session }): ReactElement {
  const { refundId, ledgerIndex, ledgerHash } = session;
  const hasLedger = ledgerIndex !== undefined && ledgerIndex !== null && Boolean(ledgerHash);
  return (
    <>
      {refundId && <p className="receipt-id">Refund {refundId}</p>}
      {hasLedger && ledgerHash && (
        <p className="receipt-id">
          Ledger #{ledgerIndex + 1} · {ledgerHash.slice(0, SHORT_HASH)}
        </p>
      )}
    </>
  );
}

/** Shows what was paid, delivered and refunded. */
export function Receipt({ session, settlement }: ReceiptProps): ReactElement {
  const { boughtMinutes, deliveredMinutes, endReason, machineId, paidPaise } = session;
  const isWasher = getMachineProfile(machineId).kind === 'washer';
  return (
    <div className="receipt">
      <p className="receipt-reason">{endReason && END_REASON_TEXT[endReason]}</p>
      <p className="receipt-refund">
        <strong>{formatRupees(settlement.refundPaise)}</strong> back to you
      </p>
      <dl>
        <div>
          <dt>Paid</dt>
          <dd>{formatRupees(paidPaise)}</dd>
        </div>
        <div>
          <dt>{isWasher ? 'Wash delivered' : 'Time delivered'}</dt>
          <dd>
            {deliveredMinutes} of {boughtMinutes} min
          </dd>
        </div>
        <div>
          <dt>You pay</dt>
          <dd>{formatRupees(settlement.keptPaise)}</dd>
        </div>
        <div className="receipt-compare">
          <dt>Refund from an ordinary UPI switch</dt>
          <dd>{formatRupees(0)}</dd>
        </div>
      </dl>
      <ReceiptIds session={session} />
    </div>
  );
}

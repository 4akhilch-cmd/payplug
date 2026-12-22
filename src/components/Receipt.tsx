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

function refundWaitNote(session: Session, refundPaise: number): string | null {
  if (refundPaise === 0) return null;
  if (session.gateway !== 'razorpay') return 'Simulated refund — no money moves.';
  if (session.refundStatus === 'processed') return 'Refund processed to your UPI account.';
  return 'Refund started. Banks usually take 5-7 working days.';
}

function RefundHeadline({
  session,
  refundPaise,
}: {
  readonly session: Session;
  readonly refundPaise: number;
}): ReactElement {
  if (session.refundStatus === 'failed') {
    return (
      <>
        <p className="receipt-refund">
          <strong>{formatRupees(refundPaise)}</strong> refund failed
        </p>
        <p className="receipt-id" role="alert">
          Refund failed. Show refund ID {session.refundId ?? session.id} to the owner.
        </p>
      </>
    );
  }
  const waitNote = refundWaitNote(session, refundPaise);
  return (
    <>
      <p className="receipt-refund">
        <strong>{formatRupees(refundPaise)}</strong> back to you
      </p>
      {waitNote && <p className="receipt-id">{waitNote}</p>}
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
      <RefundHeadline session={session} refundPaise={settlement.refundPaise} />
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

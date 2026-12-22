/**
 * @module components/Phone
 * The resident's screen: pay, watch the minutes, get the receipt.
 */
import type { ReactElement } from 'react';
import { getMachineProfile } from '../core/machines';
import { isActive, type Session } from '../core/session';
import { formatRupees } from '../core/settlement';
import { Receipt } from './Receipt';

/** Props for {@link Phone}. */
export interface PhoneProps {
  readonly machineId: string;
  readonly session: Session | null;
  readonly isPaying: boolean;
  readonly isReconnecting?: boolean;
  readonly error: string | null;
  readonly onPay: () => void;
}

/** Minutes left while the machine runs. */
function Progress({ session }: { readonly session: Session }): ReactElement {
  const { boughtMinutes, deliveredMinutes, machineId, status } = session;
  const machine = getMachineProfile(machineId);
  return (
    <div className="progress">
      <p role="status">
        {status === 'paid' ? 'Paid. Unlocking the machine…' : machine.runningLabel}
      </p>
      <p className="progress-count">
        <strong>{boughtMinutes - deliveredMinutes}</strong> min left
      </p>
      <progress aria-label="Time delivered" max={boughtMinutes} value={deliveredMinutes} />
      <p>You pay only for minutes the machine really runs.</p>
    </div>
  );
}

/** Heading, progress or receipt, depending on the wash. */
function PhoneBody({
  machineId,
  session,
}: {
  readonly machineId: string;
  readonly session: Session | null;
}): ReactElement {
  if (session?.settlement) return <Receipt session={session} settlement={session.settlement} />;
  if (session) return <Progress session={session} />;
  const machine = getMachineProfile(machineId);
  return (
    <div className="offer">
      <p className="offer-price">{formatRupees(machine.pricePaise)}</p>
      <p>
        {machine.minutes} minute {machine.cycleLabel}. If it stops early, the rest comes back by
        itself.
      </p>
    </div>
  );
}

/** Renders the resident's phone. */
export function Phone(props: PhoneProps): ReactElement {
  const { machineId, session, isPaying, isReconnecting = false, error, onPay } = props;
  const machine = getMachineProfile(machineId);
  const isBusy = isPaying || (session !== null && session.status !== 'settled');
  return (
    <section className="phone" aria-label="Resident's phone">
      <h2>{machineId}</h2>
      <PhoneBody machineId={machineId} session={session} />
      {isReconnecting && <p role="status">Reconnecting to server…</p>}
      {error && <p role="alert">{error}</p>}
      <button type="button" className="pay" disabled={isBusy} onClick={onPay}>
        {session && isActive(session)
          ? 'Machine in use'
          : `Pay ${formatRupees(machine.pricePaise)} by UPI`}
      </button>
    </section>
  );
}

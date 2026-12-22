/**
 * @module components/BreakIt
 * Buttons that let a visitor sabotage the wash.
 */
import type { ReactElement } from 'react';
import type { Demo } from '../device/demo';
import type { TwinState } from '../device/twin';

/** Props for {@link BreakIt}. */
export interface BreakItProps {
  readonly demo: Demo;
  readonly twin: TwinState;
}

/** One sabotage button. */
interface Trick {
  readonly label: string;
  readonly isAvailable: boolean;
  readonly run: () => Promise<void>;
}

/** Things that go wrong in a real laundry room. */
function listTricks({ demo, twin }: BreakItProps): Trick[] {
  const { hasPower, isJammed, isPluggedIn, isRelayOn } = twin;
  const isHealthy = isRelayOn && isPluggedIn && !isJammed;
  return [
    { label: 'Pull the plug', isAvailable: isHealthy, run: () => demo.act('unplug') },
    { label: 'Jam the motor', isAvailable: isHealthy, run: () => demo.act('jam') },
    hasPower
      ? { label: 'Cut the power', isAvailable: isRelayOn, run: () => demo.act('cutPower') }
      : { label: 'Restore power', isAvailable: true, run: () => demo.act('restorePower') },
    { label: 'Pay twice', isAvailable: isRelayOn, run: () => demo.payWhileBusy() },
    {
      label: 'Hack a free wash',
      isAvailable: hasPower && !isRelayOn,
      run: () => demo.act('attack'),
    },
  ];
}

/** Renders one button per trick. */
export function BreakIt(props: BreakItProps): ReactElement {
  return (
    <div className="break-it" role="group" aria-label="Break the wash">
      {listTricks(props).map(({ label, isAvailable, run }) => (
        <button key={label} type="button" disabled={!isAvailable} onClick={() => void run()}>
          {label}
        </button>
      ))}
    </div>
  );
}

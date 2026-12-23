/**
 * @module components/BreakIt
 * Buttons that let a visitor sabotage the wash.
 */
import type { ReactElement } from 'react';
import { getMachineProfile, type MachineKind } from '../core/machines';
import type { Demo } from '../device/demo';
import type { TwinState } from '../device/twin';

/** Props for {@link BreakIt}. */
export interface BreakItProps {
  readonly demo: Demo;
  readonly twin: TwinState;
  readonly machineId?: string;
}

const BREAK_COPY: Record<
  MachineKind,
  { readonly jam: string; readonly hack: string; readonly hint: string }
> = {
  washer: { jam: 'Jam the motor', hack: 'Hack a free wash', hint: 'Start a wash first.' },
  dryer: { jam: 'Overload dryer', hack: 'Hack a free cycle', hint: 'Start a cycle first.' },
  'ev-charger': {
    jam: 'Overload charger',
    hack: 'Hack a free charge',
    hint: 'Start a charge first.',
  },
};

/** One sabotage button. */
interface Trick {
  readonly label: string;
  readonly isAvailable: boolean;
  readonly run: () => Promise<void>;
}

/** Things that go wrong in a real laundry room. */
function listTricks({ demo, twin, machineId = 'WASHER-01' }: BreakItProps): Trick[] {
  const { hasPower, isJammed, isPluggedIn, isRelayOn } = twin;
  const isHealthy = isRelayOn && isPluggedIn && !isJammed;
  const copy = BREAK_COPY[getMachineProfile(machineId).kind];
  return [
    { label: 'Pull the plug', isAvailable: isHealthy, run: () => demo.act('unplug') },
    { label: copy.jam, isAvailable: isHealthy, run: () => demo.act('jam') },
    hasPower
      ? { label: 'Cut the power', isAvailable: isRelayOn, run: () => demo.act('cutPower') }
      : { label: 'Restore power', isAvailable: true, run: () => demo.act('restorePower') },
    { label: 'Pay twice', isAvailable: isRelayOn, run: () => demo.payWhileBusy() },
    {
      label: copy.hack,
      isAvailable: hasPower && !isRelayOn,
      run: () => demo.act('attack'),
    },
  ];
}

/** Renders the "Break it" heading, disabled hint, and sabotage buttons. */
export function BreakIt(props: BreakItProps): ReactElement {
  const { twin, machineId = 'WASHER-01' } = props;
  const needsWash = !twin.isRelayOn && twin.hasPower;
  const copy = BREAK_COPY[getMachineProfile(machineId).kind];
  return (
    <div className="break-it-box">
      <div className="break-it-head">
        <h3>Break it</h3>
        {needsWash && (
          <p id="break-it-hint" className="break-it-hint">
            {copy.hint}
          </p>
        )}
      </div>
      <div
        className="break-it"
        role="group"
        aria-label="Break the wash"
        aria-describedby={needsWash ? 'break-it-hint' : undefined}
      >
        {listTricks(props).map(({ label, isAvailable, run }) => (
          <button key={label} type="button" disabled={!isAvailable} onClick={() => void run()}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

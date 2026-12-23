/**
 * @module components/Washer
 * The shared machine standing in the room, wired through its PayPlug box to the wall socket.
 */
import type { ReactElement } from 'react';
import { MachineBody } from './MachineBodies';
import type { MachineView } from './machine-view';

/** Lead from the machine to the box, or hanging loose once unplugged. */
function MachineLead({ view }: { readonly view: MachineView }): ReactElement {
  const startX = view.kind === 'ev-charger' ? 310 : 380;
  if (view.isPluggedIn) {
    return <path className="cable" d={`M${String(startX)} 460H456a14 14 0 0 0 14-14V320`} />;
  }
  return (
    <>
      <path className="cable cable-out" d={`M${String(startX)} 460H430q34 0 34 24v6`} />
      <rect className="plug-out" x="446" y="488" width="36" height="30" rx="6" />
      <path className="plug-pins" d="M456 518v12M472 518v12" />
    </>
  );
}

/** Wall socket and the yellow box in front of it. */
function PayPlugBox({ isRelayOn }: { readonly isRelayOn: boolean }): ReactElement {
  return (
    <>
      <rect className="socket" x="426" y="52" width="88" height="88" rx="12" />
      <circle className="socket-hole" cx="452" cy="102" r="6" />
      <circle className="socket-hole" cx="488" cy="102" r="6" />
      <circle className="socket-hole" cx="470" cy="76" r="7" />
      <path className="cable" d="M470 102V196" />
      <rect className="box-shadow" x="418" y="196" width="112" height="134" rx="14" />
      <rect className="box" x="414" y="188" width="112" height="134" rx="14" />
      <text className="box-name" x="470" y="222">
        PayPlug
      </text>
      <circle className={isRelayOn ? 'lamp lamp-on' : 'lamp'} cx="470" cy="270" r="20" />
    </>
  );
}

/** Draws the machine and its PayPlug box, with a one-line status. */
export function Washer({ view }: { readonly view: MachineView }): ReactElement {
  return (
    <figure className="washer">
      <figcaption className={view.isFaulty ? 'machine-state state-bad' : 'machine-state'}>
        {view.label}
      </figcaption>
      <svg viewBox="20 30 520 510" role="img" aria-label={`${view.noun}: ${view.label}`}>
        <MachineLead view={view} />
        <MachineBody view={view} />
        <PayPlugBox isRelayOn={view.isRelayOn} />
      </svg>
    </figure>
  );
}

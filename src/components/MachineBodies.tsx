/**
 * @module components/MachineBodies
 * Drawings of the front-loading washer or dryer, and of the two-wheeler charger.
 * The window fills with the minutes that were proven; what is owed back shows in yellow.
 */
import type { ReactElement } from 'react';
import type { MachineView } from './machine-view';

const DOOR = { x: 210, y: 325, glass: 106 } as const;

function padMinutes(minutes: number): string {
  return `${String(minutes).padStart(2, '0')} min`;
}

/** Small screen on the machine: minutes left. */
function Display({
  view,
  x,
  y,
}: {
  readonly view: MachineView;
  readonly x: number;
  readonly y: number;
}) {
  return (
    <>
      <rect className="m-display" x={x} y={y} width="124" height="48" rx="6" />
      <text className="m-digits" x={x + 62} y={y + 34}>
        {padMinutes(view.minutesLeft)}
      </text>
    </>
  );
}

/** Level inside a window: proven minutes from the bottom, refund on top once settled. */
function Level({
  view,
  top,
  height,
}: {
  readonly view: MachineView;
  readonly top: number;
  readonly height: number;
}): ReactElement {
  const surface = top + height * (1 - view.deliveredShare);
  const wave = `M0 ${String(surface)}q26 -9 52 0t52 0 52 0 52 0 52 0 52 0 52 0 52 0 52 0 52 0V${String(top + height + 20)}H0Z`;
  return (
    <>
      {view.isSettled && view.deliveredShare < 1 && (
        <rect className="m-owed" x="0" y={top} width="420" height={surface - top + 10} />
      )}
      {view.deliveredShare > 0 && (
        <path
          className={`m-level m-level-${view.kind}${view.isTurning ? ' m-level-moving' : ''}`}
          d={wave}
        />
      )}
    </>
  );
}

function Laundry({ isTurning }: { readonly isTurning: boolean }): ReactElement {
  return (
    <g className={isTurning ? 'drum drum-turning' : 'drum'}>
      <path className="cloth-a" d="M150 372c8-34 40-30 56-18s38 2 48 18 4 44-24 48-88 0-80-48Z" />
      <path className="cloth-b" d="M226 350c18-20 52-14 54 8s-14 46-36 44-34-34-18-52Z" />
      <path className="cloth-c" d="M140 340c14-16 40-12 42 6s-8 34-26 34-28-26-16-40Z" />
    </g>
  );
}

function FrontLoader({ view }: { readonly view: MachineView }): ReactElement {
  return (
    <>
      <rect className="m-foot" x="66" y="516" width="44" height="22" rx="4" />
      <rect className="m-foot" x="310" y="516" width="44" height="22" rx="4" />
      <rect className="m-body" x="40" y="46" width="340" height="476" rx="20" />
      <path className="m-shade" d="M340 46h20a20 20 0 0 1 20 20v436a20 20 0 0 1-20 20h-20Z" />
      <path className="m-panel" d="M60 46h300a20 20 0 0 1 20 20v76H40V66a20 20 0 0 1 20-20Z" />
      <rect className="m-drawer" x="58" y="68" width="100" height="48" rx="6" />
      <rect className="m-grip" x="86" y="102" width="44" height="5" rx="2.5" />
      <Display view={view} x={172} y={68} />
      <circle className="m-knob" cx="340" cy="92" r="24" />
      <path className="m-mark" d="M340 74v14" />
      <circle className="m-ring" cx={DOOR.x} cy={DOOR.y} r="142" />
      <circle className="m-seal" cx={DOOR.x} cy={DOOR.y} r="120" />
      <clipPath id="door-glass">
        <circle cx={DOOR.x} cy={DOOR.y} r={DOOR.glass} />
      </clipPath>
      <g clipPath="url(#door-glass)">
        <circle className="m-inside" cx={DOOR.x} cy={DOOR.y} r={DOOR.glass} />
        <Laundry isTurning={view.isTurning} />
        <Level view={view} top={DOOR.y - DOOR.glass} height={DOOR.glass * 2} />
      </g>
      <path className="m-glare" d="M134 300a80 80 0 0 1 50-56" />
      <rect className="m-handle" x="336" y="296" width="18" height="58" rx="9" />
    </>
  );
}

function ChargerPost({ view }: { readonly view: MachineView }): ReactElement {
  return (
    <>
      <rect className="m-foot" x="90" y="516" width="240" height="22" rx="4" />
      <rect className="m-body" x="110" y="46" width="200" height="476" rx="26" />
      <path className="m-shade" d="M276 46h8a26 26 0 0 1 26 26v424a26 26 0 0 1-26 26h-8Z" />
      <Display view={view} x={148} y={78} />
      <rect className="m-ring" x="140" y="160" width="140" height="250" rx="18" />
      <clipPath id="door-glass">
        <rect x="152" y="172" width="116" height="226" rx="10" />
      </clipPath>
      <g clipPath="url(#door-glass)">
        <rect className="m-inside" x="152" y="172" width="116" height="226" />
        <Level view={view} top={172} height={226} />
      </g>
      <path className="m-bolt" d="M220 224l-38 66h26l-10 56 42-72h-28Z" />
      <path className="m-lead" d="M110 440C40 440 30 330 62 290" />
      <rect className="m-gun" x="44" y="238" width="38" height="60" rx="10" />
    </>
  );
}

/** Picks the drawing for this kind of machine. */
export function MachineBody({ view }: { readonly view: MachineView }): ReactElement {
  return view.kind === 'ev-charger' ? <ChargerPost view={view} /> : <FrontLoader view={view} />;
}

/**
 * @module components/Washer
 * Drawing of the shared machine (washer, dryer, or two-wheeler charger) and its PayPlug box.
 */
import type { ReactElement } from 'react';
import { getMachineProfile, type MachineKind } from '../core/machines';
import type { TwinState } from '../device/twin';

const KIND_COPY: Record<
  MachineKind,
  {
    readonly noun: string;
    readonly running: string;
    readonly jammed: string;
    readonly unplugged: string;
  }
> = {
  washer: {
    noun: 'Washing machine',
    running: 'Motor running',
    jammed: 'Motor jammed',
    unplugged: 'Machine unplugged',
  },
  dryer: {
    noun: 'Dryer',
    running: 'Dryer running',
    jammed: 'Dryer overloaded',
    unplugged: 'Dryer unplugged',
  },
  'ev-charger': {
    noun: 'Two-wheeler charger',
    running: 'Charging',
    jammed: 'Charger overloaded',
    unplugged: 'Charger unplugged',
  },
};

/** One-line description of the machine, also read by screen readers. */
function describe(twin: TwinState, kind: MachineKind): string {
  const copy = KIND_COPY[kind];
  if (!twin.hasPower) return 'Power cut';
  if (!twin.isPluggedIn) return copy.unplugged;
  if (twin.isJammed) return copy.jammed;
  return twin.isRelayOn ? copy.running : 'Locked until paid';
}

function ChargerBody({ isTurning }: { readonly isTurning: boolean }): ReactElement {
  return (
    <>
      <rect className="washer-body" x="34" y="28" width="162" height="234" rx="12" />
      <rect className="washer-panel" x="54" y="52" width="122" height="44" rx="6" />
      <circle className="washer-rim" cx="115" cy="166" r="46" />
      <circle className={isTurning ? 'lamp lamp-on' : 'washer-glass'} cx="115" cy="166" r="24" />
      <rect className="washer-knob" x="103" y="156" width="8" height="20" rx="2" />
      <rect className="washer-knob" x="119" y="156" width="8" height="20" rx="2" />
      <rect className="washer-knob" x="90" y="228" width="50" height="12" rx="4" />
    </>
  );
}

function MachineBody({
  kind,
  isTurning,
}: {
  readonly kind: MachineKind;
  readonly isTurning: boolean;
}): ReactElement {
  if (kind === 'ev-charger') return <ChargerBody isTurning={isTurning} />;
  return (
    <>
      <rect className="washer-body" x="20" y="10" width="190" height="270" rx="10" />
      <rect className="washer-panel" x="20" y="10" width="190" height="44" rx="10" />
      <circle className="washer-knob" cx="50" cy="32" r="10" />
      {kind === 'dryer' && (
        <>
          <rect className="washer-knob" x="110" y="24" width="82" height="6" rx="2" />
          <rect className="washer-knob" x="110" y="36" width="82" height="6" rx="2" />
        </>
      )}
      <circle className="washer-rim" cx="115" cy="165" r="72" />
      <circle className="washer-glass" cx="115" cy="165" r="56" />
      <g className={isTurning ? 'drum drum-turning' : 'drum'}>
        <circle cx="98" cy="146" r="17" />
        <circle cx="136" cy="152" r="13" />
        <circle cx="124" cy="186" r="19" />
        <circle cx="88" cy="184" r="11" />
      </g>
    </>
  );
}

/** Draws the machine (washer, dryer, or charger) and its PayPlug box. */
export function Washer({
  twin,
  machineId = 'WASHER-01',
}: {
  readonly twin: TwinState;
  readonly machineId?: string;
}): ReactElement {
  const kind = getMachineProfile(machineId).kind;
  const label = describe(twin, kind);
  const isTurning = twin.isRelayOn && twin.isPluggedIn && !twin.isJammed;
  return (
    <figure className="washer">
      <svg viewBox="0 0 320 300" role="img" aria-label={`${KIND_COPY[kind].noun}: ${label}`}>
        <MachineBody kind={kind} isTurning={isTurning} />
        <path
          className={twin.isPluggedIn ? 'cable' : 'cable cable-out'}
          d={twin.isPluggedIn ? 'M210 240 H252 V190' : 'M210 240 H236 V278 H262'}
        />
        <rect className="box" x="226" y="96" width="80" height="94" rx="6" />
        <text className="box-name" x="266" y="122">
          PayPlug
        </text>
        <circle className={twin.isRelayOn ? 'lamp lamp-on' : 'lamp'} cx="266" cy="152" r="14" />
        <path className="cable" d="M266 96 V30 H312" />
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

/**
 * @module components/Washer
 * Drawing of the washing machine and its PayPlug box.
 */
import type { ReactElement } from 'react';
import type { TwinState } from '../device/twin';

/** One-line description of the machine, also read by screen readers. */
function describe(twin: TwinState): string {
  if (!twin.hasPower) return 'Power cut';
  if (!twin.isPluggedIn) return 'Machine unplugged';
  if (twin.isJammed) return 'Motor jammed';
  return twin.isRelayOn ? 'Motor running' : 'Locked until paid';
}

/** Draws the washer; the drum turns only while the motor draws current. */
export function Washer({ twin }: { readonly twin: TwinState }): ReactElement {
  const label = describe(twin);
  const isTurning = twin.isRelayOn && twin.isPluggedIn && !twin.isJammed;
  return (
    <figure className="washer">
      <svg viewBox="0 0 320 300" role="img" aria-label={`Washing machine: ${label}`}>
        <rect className="washer-body" x="20" y="10" width="190" height="270" rx="10" />
        <rect className="washer-panel" x="20" y="10" width="190" height="44" rx="10" />
        <circle className="washer-knob" cx="50" cy="32" r="10" />
        <circle className="washer-rim" cx="115" cy="165" r="72" />
        <circle className="washer-glass" cx="115" cy="165" r="56" />
        <g className={isTurning ? 'drum drum-turning' : 'drum'}>
          <circle cx="98" cy="146" r="17" />
          <circle cx="136" cy="152" r="13" />
          <circle cx="124" cy="186" r="19" />
          <circle cx="88" cy="184" r="11" />
        </g>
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

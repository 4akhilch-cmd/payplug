/**
 * @module components/HeroCompare
 * Side-by-side comparison of an ordinary UPI switch vs PayPlug when a wash
 * is unplugged at minute 32 of 40. Every rupee amount comes from `settle()`.
 */
import type { ReactElement } from 'react';
import { TWIN, WASH } from '../config';
import { formatRupees, settle } from '../core/settlement';

const BAR_WIDTH = 400;
const BAR_HEIGHT = 24;

interface CompareRowProps {
  readonly name: string;
  readonly backText: string;
  readonly subText: string;
  readonly ariaLabel: string;
  readonly usedRatio: number;
  readonly variant: 'ordinary' | 'payplug';
}

function CompareRow(props: CompareRowProps): ReactElement {
  const { name, backText, subText, ariaLabel, usedRatio, variant } = props;
  const usedWidth = Math.round(BAR_WIDTH * usedRatio);
  const restWidth = BAR_WIDTH - usedWidth;
  return (
    <div className="compare-row">
      <div className="compare-head">
        <span>{name}</span>
        <strong className={variant === 'payplug' ? 'compare-back' : undefined}>{backText}</strong>
      </div>
      <svg
        className="compare-bar"
        viewBox={`0 0 ${String(BAR_WIDTH)} ${String(BAR_HEIGHT)}`}
        role="img"
        aria-label={ariaLabel}
      >
        <rect
          className={variant === 'payplug' ? 'compare-used-pp' : 'compare-used-std'}
          x={0}
          y={0}
          width={usedWidth}
          height={BAR_HEIGHT}
        />
        <rect
          className={variant === 'payplug' ? 'compare-rest-pp' : 'compare-rest-std'}
          x={usedWidth}
          y={0}
          width={restWidth}
          height={BAR_HEIGHT}
        />
      </svg>
      <p className="compare-sub">{subText}</p>
    </div>
  );
}

/** Shows the 32-of-40 unplug outcome for an ordinary UPI switch vs PayPlug. */
export function HeroCompare(): ReactElement {
  const delivered = TWIN.guidedPlugPullMinute;
  const bought = WASH.minutes;
  const lost = bought - delivered;
  const split = settle({
    paidPaise: WASH.pricePaise,
    boughtMinutes: bought,
    deliveredMinutes: delivered,
  });
  const usedRatio = delivered / bought;
  return (
    <aside className="hero-compare" aria-label="Ordinary UPI switch compared with PayPlug">
      <p className="compare-title">
        Same {formatRupees(WASH.pricePaise)} wash, unplugged at minute {delivered} of {bought}
      </p>
      <CompareRow
        name="Ordinary UPI switch"
        backText={`${formatRupees(0)} back`}
        subText={`${String(delivered)} min used · ${String(lost)} min lost`}
        ariaLabel={`Ordinary UPI switch: ${String(delivered)} minutes used, ${String(lost)} minutes lost, ${formatRupees(0)} back`}
        usedRatio={usedRatio}
        variant="ordinary"
      />
      <CompareRow
        name="PayPlug"
        backText={`${formatRupees(split.refundPaise)} back`}
        subText={`${String(delivered)} min used · ${String(lost)} min returned (${formatRupees(split.keptPaise)} kept)`}
        ariaLabel={`PayPlug: ${String(delivered)} minutes used, ${String(lost)} minutes returned, ${formatRupees(split.refundPaise)} back`}
        usedRatio={usedRatio}
        variant="payplug"
      />
    </aside>
  );
}

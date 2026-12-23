/**
 * @module components/CurrentChart
 * Motor current per cycle minute: shows delivered minutes, paused minutes,
 * and once settled, the hatched undelivered refund block.
 */
import type { ReactElement } from 'react';
import { getMachineProfile, type MachineKind, type MachineProfile } from '../core/machines';
import type { Session } from '../core/session';
import { formatRupees, settle } from '../core/settlement';

const WIDTH = 480;
const HEIGHT = 104;
const MIN_BAR = 2;

const CHART_COPY: Record<MachineKind, { readonly title: string; readonly threshold: string }> = {
  washer: {
    title: 'Motor current',
    threshold: "Dashed line: below this the motor isn't turning.",
  },
  dryer: {
    title: 'Dryer current',
    threshold: "Dashed line: below this the dryer isn't heating.",
  },
  'ev-charger': {
    title: 'Charging current',
    threshold: "Dashed line: below this the charger isn't drawing power.",
  },
};

/** Props for {@link CurrentChart}. */
export interface CurrentChartProps {
  readonly samples: readonly number[];
  /** What the sensor reads right now. */
  readonly milliamps: number;
  readonly machineId: string;
  readonly session: Session | null;
}

interface ChartModel {
  readonly machine: MachineProfile;
  readonly bought: number;
  readonly delivered: number;
  readonly keptPaise: number;
  readonly refundPaise: number;
  readonly isSettled: boolean;
  readonly isPaused: boolean;
  readonly visible: readonly number[];
  readonly milliamps: number;
  readonly hasSession: boolean;
}

function minuteWord(count: number): string {
  return count === 1 ? 'minute' : 'minutes';
}

function barClass(milliamps: number, machine: MachineProfile, isPaused: boolean): string {
  if (milliamps >= machine.overloadMilliamps) return 'bar bar-overload';
  if (milliamps >= machine.runMinMilliamps) return 'bar';
  return isPaused ? 'bar bar-paused' : 'bar bar-idle';
}

function barHeight(milliamps: number, scaleMa: number): number {
  return Math.max(MIN_BAR, Math.min(1, milliamps / scaleMa) * HEIGHT);
}

function isChartPaused(
  session: Session | null,
  visibleCount: number,
  milliamps: number,
  runMin: number,
): boolean {
  if (session === null || session.status === 'settled') return false;
  if (session.idleMinutes > 0) return true;
  return visibleCount > 0 && milliamps < runMin;
}

function readTotals(session: Session | null, machine: MachineProfile) {
  const bought = session ? session.boughtMinutes : machine.minutes;
  const paidPaise = session ? session.paidPaise : machine.pricePaise;
  const delivered = session ? session.deliveredMinutes : 0;
  const isSettled = session?.status === 'settled' && session.settlement !== null;
  const split =
    session?.settlement ??
    settle({ paidPaise, boughtMinutes: bought, deliveredMinutes: delivered });
  return { bought, delivered, isSettled, split };
}

function buildChartModel(props: CurrentChartProps): ChartModel {
  const { samples, milliamps, machineId, session } = props;
  const machine = getMachineProfile(machineId);
  const { bought, delivered, isSettled, split } = readTotals(session, machine);
  const visible = isSettled ? samples.slice(0, delivered) : samples.slice(0, bought);
  const isPaused = isChartPaused(session, visible.length, milliamps, machine.runMinMilliamps);
  return {
    machine,
    bought,
    delivered,
    keptPaise: split.keptPaise,
    refundPaise: split.refundPaise,
    isSettled,
    isPaused,
    visible,
    milliamps,
    hasSession: session !== null,
  };
}

function chartSummary(model: ChartModel): string {
  const { bought, delivered, keptPaise, refundPaise, isSettled, hasSession, milliamps } = model;
  if (isSettled) {
    const undelivered = Math.max(0, bought - delivered);
    return `${String(delivered)} of ${String(bought)} ${minuteWord(bought)} delivered (${formatRupees(keptPaise)}); ${String(undelivered)} undelivered (${formatRupees(refundPaise)} back)`;
  }
  if (hasSession) {
    return `${String(delivered)} of ${String(bought)} ${minuteWord(bought)} delivered (${formatRupees(keptPaise)} used), current ${(milliamps / 1000).toFixed(2)} A`;
  }
  return `0 of ${String(bought)} ${minuteWord(bought)} used`;
}

function ChartFooter({ model }: { readonly model: ChartModel }): ReactElement {
  const { isSettled, isPaused, hasSession, delivered, bought, keptPaise, refundPaise, machine } =
    model;
  const thresholdNote = CHART_COPY[machine.kind].threshold;
  if (isSettled) {
    return (
      <div className="chart-money">
        <span className="chart-money-used">
          {formatRupees(keptPaise)} for {delivered} {minuteWord(delivered)}
        </span>
        {bought > delivered && (
          <span className="chart-money-refund">{formatRupees(refundPaise)} back</span>
        )}
      </div>
    );
  }
  if (isPaused) {
    return (
      <p className="chart-paused">
        Paused. Not charged unless it restarts. ({formatRupees(keptPaise)} used)
      </p>
    );
  }
  if (hasSession) {
    return (
      <p className="chart-note">
        {formatRupees(keptPaise)} used · {thresholdNote}
      </p>
    );
  }
  return <p className="chart-note">{thresholdNote}</p>;
}

function HatchDefs(): ReactElement {
  return (
    <defs>
      <pattern
        id="refund-hatch"
        width="8"
        height="8"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <rect width="8" height="8" className="hatch-bg" />
        <line x1="0" y1="0" x2="0" y2="8" className="hatch-line" />
      </pattern>
    </defs>
  );
}

function ChartSvg({ model }: { readonly model: ChartModel }): ReactElement {
  const { machine, bought, delivered, isSettled, isPaused, visible } = model;
  const scaleMa = Math.max(3000, machine.runMinMilliamps * 2);
  const slotWidth = WIDTH / bought;
  const threshold = HEIGHT - Math.min(0.9, machine.runMinMilliamps / scaleMa) * HEIGHT;
  const refundStartX = delivered * slotWidth;
  const refundWidth = Math.max(0, WIDTH - refundStartX);
  return (
    <svg
      viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
      role="img"
      aria-label={chartSummary(model)}
    >
      <HatchDefs />
      {isSettled && refundWidth > 0 && (
        <rect className="refund-block" x={refundStartX} y={0} width={refundWidth} height={HEIGHT} />
      )}
      {visible.map((reading, minute) => (
        <rect
          key={`minute-${String(minute)}`}
          className={barClass(reading, machine, isPaused && minute >= delivered)}
          x={minute * slotWidth + 1}
          y={HEIGHT - barHeight(reading, scaleMa)}
          width={Math.max(1, slotWidth - 2)}
          height={barHeight(reading, scaleMa)}
        />
      ))}
      <line className="threshold" x1="0" x2={WIDTH} y1={threshold} y2={threshold} />
    </svg>
  );
}

/** Draws one bar per bought minute, with paused bars and a hatched refund block once settled. */
export function CurrentChart(props: CurrentChartProps): ReactElement {
  const model = buildChartModel(props);
  return (
    <figure className="chart">
      <figcaption>
        <span>{CHART_COPY[model.machine.kind].title}</span>
        <strong>{(model.milliamps / 1000).toFixed(2)} A</strong>
      </figcaption>
      <ChartSvg model={model} />
      <ChartFooter model={model} />
    </figure>
  );
}

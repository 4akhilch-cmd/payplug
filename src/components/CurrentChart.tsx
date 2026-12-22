/**
 * @module components/CurrentChart
 * Motor current per wash minute: the evidence a refund is based on.
 */
import type { ReactElement } from 'react';
import { METER, WASH } from '../config';

const WIDTH = 480;
const HEIGHT = 140;
const SCALE_MILLIAMPS = 3000;
const SLOTS = WASH.minutes + METER.idleLimitMinutes;
const SLOT_WIDTH = WIDTH / SLOTS;
const MIN_BAR = 2;

/** Colour class for one reading. */
function barClass(milliamps: number): string {
  if (milliamps >= METER.overloadMilliamps) return 'bar bar-overload';
  return milliamps >= METER.runMinMilliamps ? 'bar' : 'bar bar-idle';
}

/** Height of one bar, clipped to the chart. */
function barHeight(milliamps: number): number {
  return Math.max(MIN_BAR, Math.min(1, milliamps / SCALE_MILLIAMPS) * HEIGHT);
}

/** Props for {@link CurrentChart}. */
export interface CurrentChartProps {
  readonly samples: readonly number[];
  /** What the sensor reads right now. */
  readonly milliamps: number;
}

/** Draws one bar per minute with the "motor is running" threshold. */
export function CurrentChart({ samples, milliamps }: CurrentChartProps): ReactElement {
  const threshold = HEIGHT - (METER.runMinMilliamps / SCALE_MILLIAMPS) * HEIGHT;
  return (
    <figure className="chart">
      <figcaption>
        <span>Motor current</span>
        <strong>{(milliamps / 1000).toFixed(2)} A</strong>
      </figcaption>
      <svg
        viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
        role="img"
        aria-label={`${String(samples.length)} current readings, one per wash minute`}
      >
        {samples.map((reading, minute) => (
          <rect
            key={`minute-${String(minute)}`}
            className={barClass(reading)}
            x={minute * SLOT_WIDTH + 1}
            y={HEIGHT - barHeight(reading)}
            width={SLOT_WIDTH - 2}
            height={barHeight(reading)}
          />
        ))}
        <line className="threshold" x1="0" x2={WIDTH} y1={threshold} y2={threshold} />
      </svg>
      <p className="chart-note">Dashed line: below this the motor isn&apos;t turning.</p>
    </figure>
  );
}

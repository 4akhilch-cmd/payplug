/**
 * @module components/WasherEvidence
 * Replays the 2013 iAWE Delhi washing-machine power trace through PayPlug's
 * real metering code (`replayCsv` -> `applyReadings`) and draws all 24 stretches.
 */
import type { ReactElement } from 'react';
import { getMachineProfile } from '../core/machines';
import iaweCsv from '../data/iawe-washer-minutes.csv?raw';
import { replayCsv, type CycleReplay } from '../lib/replay';

const SVG_WIDTH = 560;
const ROW_HEIGHT = 7;
const ROW_GAP = 3;
const ROW_STEP = ROW_HEIGHT + ROW_GAP;
const PAD = 4;

const PROFILE = getMachineProfile('WASHER-01');
const SUMMARY = replayCsv(iaweCsv, { machineId: PROFILE.id });

function computeHeadline(): string {
  const passed = SUMMARY.cyclesRead - SUMMARY.cyclesWronglyCut;
  const cutGaps = SUMMARY.cycles.filter((c) => c.wronglyCut).map((c) => c.longestPauseMinutes);
  const minGap = Math.min(...cutGaps);
  const maxGap = Math.max(...cutGaps);
  return `${String(passed)} of ${String(SUMMARY.cyclesRead)} stretches counted right through, ${String(SUMMARY.cyclesWronglyCut)} ended early after quiet gaps of ${String(minGap)} to ${String(maxGap)} minutes.`;
}

function StretchRow({
  cycle,
  index,
  cellWidth,
}: {
  readonly cycle: CycleReplay;
  readonly index: number;
  readonly cellWidth: number;
}): ReactElement {
  const y = PAD + index * ROW_STEP;
  const rowWidth = Math.max(cellWidth, cycle.samples.length * cellWidth);
  return (
    <g>
      {cycle.samples.map((ma, minute) => (
        <rect
          key={`${cycle.startIso}-${String(minute)}`}
          className={ma >= PROFILE.runMinMilliamps ? 'ev-run' : 'ev-quiet'}
          x={PAD + minute * cellWidth}
          y={y}
          width={Math.max(1, cellWidth - 0.8)}
          height={ROW_HEIGHT}
        />
      ))}
      {cycle.wronglyCut && (
        <rect
          className="ev-cut"
          x={PAD - 1}
          y={y - 1}
          width={rowWidth + 2}
          height={ROW_HEIGHT + 2}
        />
      )}
    </g>
  );
}

/** Renders the 24 real-washer stretches computed live through `src/core/session.ts`. */
export function WasherEvidence(): ReactElement {
  const maxLen = Math.max(1, ...SUMMARY.cycles.map((c) => c.lengthMinutes));
  const cellWidth = (SVG_WIDTH - PAD * 2) / maxLen;
  const svgHeight = PAD * 2 + SUMMARY.cycles.length * ROW_STEP;
  const headline = computeHeadline();
  return (
    <section className="evidence" aria-labelledby="evidence-heading">
      <h2 id="evidence-heading">Tested on a real washing machine&apos;s power data</h2>
      <p>{headline}</p>
      <figure className="evidence-figure">
        <svg
          viewBox={`0 0 ${String(SVG_WIDTH)} ${String(svgHeight)}`}
          role="img"
          aria-label={`${headline} Yellow shows motor running, dark shows quiet minutes, red outline marks the ${String(SUMMARY.cyclesWronglyCut)} stretches ended early.`}
        >
          {SUMMARY.cycles.map((cycle, index) => (
            <StretchRow key={cycle.startIso} cycle={cycle} index={index} cellWidth={cellWidth} />
          ))}
        </svg>
      </figure>
      <p className="evidence-source">
        One Delhi home, 2013, iAWE dataset (CC BY 4.0, DOI{' '}
        <a href="https://doi.org/10.5281/zenodo.24361973">10.5281/zenodo.24361973</a>). This tests
        our counting rules, not our sensor or box.
      </p>
    </section>
  );
}

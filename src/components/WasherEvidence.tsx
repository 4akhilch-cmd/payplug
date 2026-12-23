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
const MAX_LEN = Math.max(1, ...SUMMARY.cycles.map((c) => c.lengthMinutes));
const CELL_W = (SVG_WIDTH - PAD * 2) / MAX_LEN;

function computeHeadline(): string {
  const passed = SUMMARY.cyclesRead - SUMMARY.cyclesWronglyCut;
  const cutGaps = SUMMARY.cycles.filter((c) => c.wronglyCut).map((c) => c.longestPauseMinutes);
  const minGap = Math.min(...cutGaps);
  const maxGap = Math.max(...cutGaps);
  return `${String(passed)} of ${String(SUMMARY.cyclesRead)} stretches counted right through, ${String(SUMMARY.cyclesWronglyCut)} ended early after quiet gaps of ${String(minGap)} to ${String(maxGap)} minutes.`;
}

function buildStretchPaths(cycles: readonly CycleReplay[]): {
  readonly runPath: string;
  readonly quietPath: string;
} {
  const runParts: string[] = [];
  const quietParts: string[] = [];
  const w = Math.max(1, CELL_W - 0.8).toFixed(2);
  cycles.forEach((cycle, index) => {
    const y = PAD + index * ROW_STEP;
    cycle.samples.forEach((ma, minute) => {
      const x = (PAD + minute * CELL_W).toFixed(2);
      const seg = `M${x} ${String(y)}h${w}v${String(ROW_HEIGHT)}h-${w}Z`;
      if (ma >= PROFILE.runMinMilliamps) runParts.push(seg);
      else quietParts.push(seg);
    });
  });
  return { runPath: runParts.join(''), quietPath: quietParts.join('') };
}

const HEADLINE = computeHeadline();
const { runPath: RUN_PATH, quietPath: QUIET_PATH } = buildStretchPaths(SUMMARY.cycles);

/** Renders the 24 real-washer stretches computed live through `src/core/session.ts`. */
export function WasherEvidence(): ReactElement {
  const svgHeight = PAD * 2 + SUMMARY.cycles.length * ROW_STEP;
  return (
    <section className="evidence" aria-labelledby="evidence-heading">
      <h2 id="evidence-heading">Tested on a real washing machine&apos;s power data</h2>
      <p>{HEADLINE}</p>
      <figure className="evidence-figure">
        <svg
          viewBox={`0 0 ${String(SVG_WIDTH)} ${String(svgHeight)}`}
          role="img"
          aria-label={`${HEADLINE} Yellow shows motor running, dark shows quiet minutes, red outline marks the ${String(SUMMARY.cyclesWronglyCut)} stretches ended early.`}
        >
          <path className="ev-quiet" d={QUIET_PATH} />
          <path className="ev-run" d={RUN_PATH} />
          {SUMMARY.cycles.map((cycle, index) =>
            cycle.wronglyCut ? (
              <rect
                key={cycle.startIso}
                className="ev-cut"
                x={PAD - 1}
                y={PAD + index * ROW_STEP - 1}
                width={Math.max(CELL_W, cycle.samples.length * CELL_W) + 2}
                height={ROW_HEIGHT + 2}
              />
            ) : null,
          )}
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

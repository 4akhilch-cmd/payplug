/**
 * @module lib/replay
 * Replays recorded `timestamp,watts` or `timestamp,amps` CSV traces through
 * the exact same `src/core/session.ts` metering and `src/core/settlement.ts`
 * refund rules (no copied rules).
 */
import { WOKWI_MACHINE } from '../config';
import { getMachineProfile, type MachineProfile } from '../core/machines';
import { applyReadings, createSession, markPaid, type Session } from '../core/session';
import { formatRupees, settle } from '../core/settlement';

const DEFAULT_VOLTAGE = 230;
const MINUTE_MS = 60_000;
const MIN_CYCLE_GAP_MINUTES = 30;
const PULL_FRACTIONS = [0.25, 0.5, 0.75] as const;

type InputUnit = 'watts' | 'amps';

interface RawSample {
  readonly tsMs: number;
  readonly value: number;
}

interface RawCycle {
  readonly startMs: number;
  readonly samples: readonly number[];
}

/** Options for {@link replayCsv}. */
export interface ReplayOptions {
  readonly machineId: string;
  readonly voltage?: number;
  readonly powerFactor?: number;
}

/** Parsed CLI flags for `scripts/replay.ts`. */
export interface ReplayCliArgs extends ReplayOptions {
  readonly file?: string;
}

/** Replay summary for one detected machine cycle. */
export interface CycleReplay {
  readonly startIso: string;
  readonly lengthMinutes: number;
  readonly longestPauseMinutes: number;
  readonly minutesCounted: number;
  readonly endReason: Session['endReason'];
  readonly wronglyCut: boolean;
  readonly samples: readonly number[];
  readonly refundAt25Paise: number;
  readonly refundAt50Paise: number;
  readonly refundAt75Paise: number;
}

/** Aggregate replay output for a whole CSV file. */
export interface ReplaySummary {
  readonly machineId: string;
  readonly voltage: number;
  readonly powerFactorNote: string;
  readonly cyclesRead: number;
  readonly cyclesWronglyCut: number;
  readonly longestPauseSeen: number;
  readonly cycles: readonly CycleReplay[];
}

function readFlag(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

function parsePositive(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Parses `--file`, `--machine`, `--voltage`, and `--pf` CLI flags. */
export function parseReplayArgs(argv: readonly string[]): ReplayCliArgs {
  const file = readFlag(argv, '--file');
  const machineId = readFlag(argv, '--machine') ?? WOKWI_MACHINE;
  const voltage = parsePositive(readFlag(argv, '--voltage')) ?? DEFAULT_VOLTAGE;
  const powerFactor = parsePositive(readFlag(argv, '--pf'));
  return {
    ...(file ? { file } : {}),
    machineId,
    voltage,
    ...(powerFactor === undefined ? {} : { powerFactor }),
  };
}

function parseTimestampMs(raw: string): number {
  const asNum = Number(raw);
  if (Number.isFinite(asNum)) return asNum < 1e12 ? asNum * 1000 : asNum;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid timestamp: ${raw}`);
  return parsed;
}

function parseRow(line: string): RawSample | null {
  const [rawTs, rawVal] = line.split(',');
  const value = Number.parseFloat(rawVal ?? '');
  if (!rawTs || !Number.isFinite(value)) return null;
  return { tsMs: parseTimestampMs(rawTs.trim()), value };
}

function parseCsvRows(csv: string): {
  readonly unit: InputUnit;
  readonly rows: readonly RawSample[];
} {
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const first = lines[0] ?? '';
  const valueHeader = first.split(',')[1] ?? '';
  const unit: InputUnit = /amp/i.test(valueHeader) ? 'amps' : 'watts';
  const dataLines = /(time|watt|amp)/i.test(first) ? lines.slice(1) : lines;
  const rows = dataLines.map(parseRow).filter((row): row is RawSample => row !== null);
  rows.sort((a, b) => a.tsMs - b.tsMs);
  return { unit, rows };
}

function bucketToMinuteRms(
  rows: readonly RawSample[],
  unit: InputUnit,
  voltage: number,
  pf: number,
): { readonly originMs: number; readonly milliamps: readonly number[] } {
  const first = rows[0];
  if (!first) return { originMs: 0, milliamps: [] };
  const buckets = new Map<number, number[]>();
  let maxBucket = 0;
  for (const row of rows) {
    const idx = Math.floor((row.tsMs - first.tsMs) / MINUTE_MS);
    if (idx > maxBucket) maxBucket = idx;
    const amps = unit === 'amps' ? Math.abs(row.value) : Math.abs(row.value) / (voltage * pf);
    const list = buckets.get(idx) ?? [];
    list.push(amps * 1000);
    buckets.set(idx, list);
  }
  const milliamps: number[] = [];
  for (let i = 0; i <= maxBucket; i += 1) {
    const vals = buckets.get(i);
    if (!vals || vals.length === 0) milliamps.push(0);
    else {
      const meanSq = vals.reduce((sum, v) => sum + v * v, 0) / vals.length;
      milliamps.push(Math.round(Math.sqrt(meanSq)));
    }
  }
  return { originMs: first.tsMs, milliamps };
}

function makeCycle(
  originMs: number,
  milliamps: readonly number[],
  startIdx: number,
  endIdx: number,
): RawCycle {
  return {
    startMs: originMs + startIdx * MINUTE_MS,
    samples: milliamps.slice(startIdx, endIdx + 1),
  };
}

function splitCycles(
  originMs: number,
  milliamps: readonly number[],
  profile: MachineProfile,
): readonly RawCycle[] {
  const gapLimit = Math.max(profile.idleLimitMinutes * 2, MIN_CYCLE_GAP_MINUTES);
  const cycles: RawCycle[] = [];
  let startIdx: number | null = null;
  let lastActive = -1;
  for (let i = 0; i < milliamps.length; i += 1) {
    const active = (milliamps[i] ?? 0) >= profile.runMinMilliamps;
    if (active) {
      startIdx ??= i;
      lastActive = i;
    } else if (startIdx !== null && i - lastActive >= gapLimit) {
      cycles.push(makeCycle(originMs, milliamps, startIdx, lastActive));
      startIdx = null;
    }
  }
  if (startIdx !== null) cycles.push(makeCycle(originMs, milliamps, startIdx, lastActive));
  return cycles;
}

function longestQuietPause(samples: readonly number[], runMinMa: number): number {
  let current = 0;
  let longest = 0;
  for (const ma of samples) {
    current = ma < runMinMa ? current + 1 : 0;
    if (current > longest) longest = current;
  }
  return longest;
}

function runThroughSession(profile: MachineProfile, samples: readonly number[]): Session {
  const created = createSession({
    id: 'replay',
    machineId: profile.id,
    orderId: 'replay',
    paidPaise: profile.pricePaise,
    boughtMinutes: profile.minutes,
    createdAt: 0,
  });
  return applyReadings(markPaid(created, 'replay', 0), { seq: 1, samples }, 0, profile);
}

function refundIfPulledAt(
  profile: MachineProfile,
  samples: readonly number[],
  fraction: number,
): number {
  const cut = Math.max(1, Math.floor(Math.min(samples.length, profile.minutes) * fraction));
  const pulled = [
    ...samples.slice(0, cut),
    ...Array.from({ length: profile.idleLimitMinutes }, () => 0),
  ];
  return settle(runThroughSession(profile, pulled)).refundPaise;
}

function evaluateCycle(cycle: RawCycle, profile: MachineProfile): CycleReplay {
  const result = runThroughSession(profile, cycle.samples);
  const stoppedEarly =
    result.endReason === 'machine-stopped' || result.endReason === 'never-started';
  const hasLaterActive = cycle.samples
    .slice(result.samples.length)
    .some((ma) => ma >= profile.runMinMilliamps);
  const refunds = PULL_FRACTIONS.map((f) => refundIfPulledAt(profile, cycle.samples, f));
  return {
    startIso: new Date(cycle.startMs).toISOString(),
    lengthMinutes: cycle.samples.length,
    longestPauseMinutes: longestQuietPause(cycle.samples, profile.runMinMilliamps),
    minutesCounted: result.deliveredMinutes,
    endReason: result.endReason,
    wronglyCut: stoppedEarly && hasLaterActive,
    samples: cycle.samples,
    refundAt25Paise: refunds[0] ?? 0,
    refundAt50Paise: refunds[1] ?? 0,
    refundAt75Paise: refunds[2] ?? 0,
  };
}

/** Replays a CSV trace through PayPlug's real metering and settlement rules. */
export function replayCsv(csv: string, options: ReplayOptions): ReplaySummary {
  const profile = getMachineProfile(options.machineId);
  const voltage = options.voltage ?? DEFAULT_VOLTAGE;
  const pf = options.powerFactor ?? 1;
  const powerFactorNote =
    options.powerFactor === undefined
      ? `Voltage: ${String(voltage)} V (watts-to-amps ignores power factor; pass --pf to adjust)`
      : `Voltage: ${String(voltage)} V, power factor: ${String(pf)}`;
  const { unit, rows } = parseCsvRows(csv);
  const { originMs, milliamps } = bucketToMinuteRms(rows, unit, voltage, pf);
  const rawCycles = splitCycles(originMs, milliamps, profile);
  const cycles = rawCycles.map((cycle) => evaluateCycle(cycle, profile));
  return {
    machineId: profile.id,
    voltage,
    powerFactorNote,
    cyclesRead: cycles.length,
    cyclesWronglyCut: cycles.filter((c) => c.wronglyCut).length,
    longestPauseSeen: cycles.reduce((max, c) => Math.max(max, c.longestPauseMinutes), 0),
    cycles,
  };
}

/** Formats a {@link ReplaySummary} as plain text for the terminal. */
export function formatReplayReport(summary: ReplaySummary): string {
  const lines = [`Machine: ${summary.machineId} | ${summary.powerFactorNote}`];
  summary.cycles.forEach((c, idx) => {
    lines.push(
      `#${String(idx + 1)} ${c.startIso} | len=${String(c.lengthMinutes)}m | maxPause=${String(c.longestPauseMinutes)}m | counted=${String(c.minutesCounted)}m | wronglyCut=${c.wronglyCut ? 'YES' : 'no'} | pull@25/50/75=${formatRupees(c.refundAt25Paise)}/${formatRupees(c.refundAt50Paise)}/${formatRupees(c.refundAt75Paise)}`,
    );
  });
  lines.push(
    `Totals — Cycles read: ${String(summary.cyclesRead)} | Cycles wrongly cut: ${String(summary.cyclesWronglyCut)} | Longest pause seen: ${String(summary.longestPauseSeen)} min`,
  );
  return lines.join('\n');
}

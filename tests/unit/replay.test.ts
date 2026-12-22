import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getMachineProfile } from '../../src/core/machines';
import { applyReadings, createSession, markPaid } from '../../src/core/session';
import { formatReplayReport, parseReplayArgs, replayCsv } from '../../src/lib/replay';

function syntheticWattsCsv(
  minutesWatts: readonly number[],
  startIso = '2026-12-23T08:00:00Z',
): string {
  const start = Date.parse(startIso);
  const rows = ['timestamp,watts'];
  minutesWatts.forEach((watts, index) => {
    rows.push(`${new Date(start + index * 60_000).toISOString()},${String(watts)}`);
  });
  return rows.join('\n');
}

describe('replay (synthetic traces)', () => {
  it('matches applyReadings exactly on a synthetic washer cycle with a valid soak pause', () => {
    // Synthetic 40-min washer trace: 15 min running (~460 W = 2 A @ 230 V), 8 min soak (0 W), 17 min running
    const watts = [
      ...Array.from({ length: 15 }, () => 460),
      ...Array.from({ length: 8 }, () => 0),
      ...Array.from({ length: 17 }, () => 460),
    ];
    const csv = syntheticWattsCsv(watts);
    const result = replayCsv(csv, { machineId: 'WASHER-01' });

    expect(result.voltage).toBe(230);
    expect(result.powerFactorNote).toContain('ignores power factor');
    expect(result.cycles).toHaveLength(1);
    const cycle = result.cycles[0]!;
    expect(cycle.wronglyCut).toBe(false);
    expect(cycle.longestPauseMinutes).toBe(8);
    expect(cycle.minutesCounted).toBe(40);

    // Confirm exact agreement with applyReadings
    const profile = getMachineProfile('WASHER-01');
    const direct = applyReadings(
      markPaid(
        createSession({
          id: 'check',
          machineId: profile.id,
          orderId: 'o',
          paidPaise: profile.pricePaise,
          boughtMinutes: profile.minutes,
          createdAt: 0,
        }),
        'p',
        0,
      ),
      { seq: 1, samples: watts.map((w) => Math.round((w / 230) * 1000)) },
      0,
      profile,
    );
    expect(cycle.minutesCounted).toBe(direct.deliveredMinutes);
    expect(cycle.refundAt25Paise).toBe(1500);
    expect(cycle.refundAt50Paise).toBe(1250);
    expect(cycle.refundAt75Paise).toBe(500);
  });

  it('flags a cycle wrongly cut when a synthetic soak pause exceeds the idle limit', () => {
    // Synthetic trace with a 14-minute quiet pause inside a wash (exceeds 12-min washer limit)
    const watts = [
      ...Array.from({ length: 10 }, () => 460),
      ...Array.from({ length: 14 }, () => 0),
      ...Array.from({ length: 16 }, () => 460),
    ];
    const result = replayCsv(syntheticWattsCsv(watts), { machineId: 'WASHER-01' });
    expect(result.cyclesRead).toBe(1);
    expect(result.cyclesWronglyCut).toBe(1);
    expect(result.longestPauseSeen).toBe(14);
    expect(result.cycles[0]?.wronglyCut).toBe(true);
    expect(result.cycles[0]?.minutesCounted).toBe(10);
  });

  it('splits a long synthetic amps CSV into multiple cycles and aggregates RMS per minute', () => {
    const start = Date.parse('2026-12-23T09:00:00Z');
    const lines = ['timestamp,amps'];
    // Cycle 1: 4 min at 2 A (2 samples/min), then 35 min idle gap, then Cycle 2: 6 min at 2 A
    for (let m = 0; m < 4; m += 1) {
      lines.push(`${new Date(start + m * 60_000).toISOString()},2.0`);
      lines.push(`${new Date(start + m * 60_000 + 30_000).toISOString()},2.0`);
    }
    for (let m = 4; m < 39; m += 1) {
      lines.push(`${new Date(start + m * 60_000).toISOString()},0`);
    }
    for (let m = 39; m < 45; m += 1) {
      lines.push(`${new Date(start + m * 60_000).toISOString()},2.0`);
    }
    const result = replayCsv(lines.join('\n'), { machineId: 'WASHER-01', powerFactor: 0.85 });
    expect(result.cyclesRead).toBe(2);
    expect(result.cyclesWronglyCut).toBe(0);
    expect(result.powerFactorNote).toContain('0.85');
    const report = formatReplayReport(result);
    expect(report).toContain('Cycles read: 2');
    expect(report).toContain('Cycles wrongly cut: 0');
  });

  it('parses CLI flags, epoch timestamps, sparse minute gaps, and handles empty or bad traces', () => {
    expect(
      parseReplayArgs([
        '--file',
        'trace.csv',
        '--machine',
        'DRYER-01',
        '--voltage',
        '240',
        '--pf',
        '0.9',
      ]),
    ).toEqual({ file: 'trace.csv', machineId: 'DRYER-01', voltage: 240, powerFactor: 0.9 });
    expect(parseReplayArgs(['--voltage', 'bad', '--pf', '-1'])).toEqual({
      machineId: 'WASHER-01',
      voltage: 230,
    });
    const empty = replayCsv('timestamp,watts\n', { machineId: 'WASHER-01' });
    expect(empty.cyclesRead).toBe(0);

    // Headerless epoch seconds with a missing minute gap in the middle
    const sparse = ['1700000000,460', '1700000180,460', 'badline'].join('\n');
    const sparseRes = replayCsv(sparse, { machineId: 'WASHER-01' });
    expect(sparseRes.cyclesRead).toBe(1);
    expect(sparseRes.cycles[0]?.longestPauseMinutes).toBe(2);

    // Epoch milliseconds
    const msCsv = 'timestamp,watts\n1700000000000,460\n1700000060000,460';
    expect(replayCsv(msCsv, { machineId: 'WASHER-01' }).cyclesRead).toBe(1);

    // Invalid timestamp throws
    expect(() => replayCsv('timestamp,watts\nnot-a-date,460', { machineId: 'WASHER-01' })).toThrow(
      'Invalid timestamp',
    );
  });

  it('replays the iAWE Delhi washing-machine fixture and reproduces 24 stretches with 3 ended early', () => {
    const csv = readFileSync(resolve('tests/fixtures/iawe-washer-minutes.csv'), 'utf8');
    const result = replayCsv(csv, { machineId: 'WASHER-01' });
    expect(result.cyclesRead).toBe(24);
    expect(result.cyclesWronglyCut).toBe(3);
    expect(result.longestPauseSeen).toBe(20);
  });
});

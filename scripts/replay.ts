/**
 * @file Replays a recorded power CSV (`timestamp,watts` or `timestamp,amps`)
 * through PayPlug's real metering and settlement rules.
 * Usage: npm run replay -- --file trace.csv --machine WASHER-01 [--voltage 230] [--pf 0.85]
 */
import { readFileSync } from 'node:fs';
import { formatReplayReport, parseReplayArgs, replayCsv } from '../src/lib/replay';

function main(): void {
  const args = parseReplayArgs(process.argv.slice(2));
  if (!args.file) {
    process.stderr.write(
      'Usage: npm run replay -- --file <csv> [--machine WASHER-01] [--voltage 230] [--pf 1]\n',
    );
    process.exitCode = 1;
    return;
  }
  const csv = readFileSync(args.file, 'utf8');
  const summary = replayCsv(csv, args);
  process.stdout.write(`${formatReplayReport(summary)}\n`);
}

main();

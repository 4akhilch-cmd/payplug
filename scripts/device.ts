/**
 * @file Standalone PayPlug box CLI.
 * Run with: npm run device -- --server http://localhost:5173 --machine WASHER-01
 */
import { createDeviceRunner, handleDeviceKey, parseDeviceArgs } from '../src/device/runner';

const args = parseDeviceArgs(process.argv.slice(2), process.env['DEVICE_KEY']);
const runner = createDeviceRunner({
  args,
  fetchFn: (input, init) => fetch(input, init),
  write: (line) => {
    process.stdout.write(`${line}\n`);
  },
});

const stop = runner.start();

function quit(): void {
  stop();
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  process.stdin.pause();
  process.exit(0);
}

if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.resume();
  process.stdin.on('data', (chunk: string) => {
    for (const ch of chunk) handleDeviceKey(ch, runner.twin, quit);
  });
}

process.on('SIGINT', quit);
process.on('SIGTERM', quit);

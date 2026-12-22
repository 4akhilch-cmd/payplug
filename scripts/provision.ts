/**
 * @file Prints the per-machine box key derived from the master DEVICE_KEY.
 * Run with: npm run provision -- --machine WASHER-01
 */
import { DEMO_DEVICE_KEY, WOKWI_MACHINE } from '../src/config';
import { deriveBoxKey } from '../src/core/protocol';

const argv = process.argv.slice(2);
const idx = argv.indexOf('--machine');
const machineId = idx >= 0 && argv[idx + 1] ? argv[idx + 1] : WOKWI_MACHINE;
const masterKey = process.env['DEVICE_KEY'] || DEMO_DEVICE_KEY;

void deriveBoxKey(masterKey, machineId).then((boxKey) => {
  process.stdout.write(`${boxKey}\n`);
});

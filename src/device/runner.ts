/**
 * @module device/runner
 * Runs a {@link WasherTwin} as a standalone Node process talking to the real
 * `/api/poll` and `/api/report` endpoints over HTTP.
 */
import { DEMO_DEVICE_KEY, DEVICE_CLI, TWIN, WOKWI_MACHINE } from '../config';
import { deriveBoxKey } from '../core/protocol';
import { createApiBackend } from '../lib/api-client';
import type { FetchLike } from '../lib/fetch-like';
import { newId } from '../lib/server-deps';
import { WasherTwin } from './twin';

/** Parsed options for the standalone device process. */
export interface DeviceArgs {
  readonly server: string;
  readonly machine: string;
  readonly deviceKey: string;
  readonly tickMs: number;
  readonly pullAt: number | null;
}

/** Dependencies for {@link createDeviceRunner}. */
export interface DeviceRunnerOptions {
  readonly args: DeviceArgs;
  readonly fetchFn: FetchLike;
  readonly write: (line: string) => void;
  readonly random?: () => number;
}

/** A standalone PayPlug box process controller. */
export interface DeviceRunner {
  readonly twin: WasherTwin;
  readonly step: () => Promise<void>;
  readonly start: () => () => void;
}

function readFlag(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

function parseIntOr(raw: string | undefined, min: number): number | null {
  if (raw === undefined) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : null;
}

/** Parses CLI flags (`--server`, `--machine`, `--key`, `--tick-ms`, `--pull-at`). */
export function parseDeviceArgs(argv: readonly string[], envKey?: string): DeviceArgs {
  const fallbackKey = envKey && envKey.length > 0 ? envKey : DEMO_DEVICE_KEY;
  return {
    server: readFlag(argv, '--server') ?? DEVICE_CLI.defaultServer,
    machine: readFlag(argv, '--machine') ?? WOKWI_MACHINE,
    deviceKey: readFlag(argv, '--key') ?? fallbackKey,
    tickMs: parseIntOr(readFlag(argv, '--tick-ms'), 1) ?? TWIN.tickMs,
    pullAt: parseIntOr(readFlag(argv, '--pull-at'), 0),
  };
}

/** Applies one interactive key press to the running washer. */
export function handleDeviceKey(key: string, twin: WasherTwin, onQuit: () => void): void {
  switch (key.toLowerCase()) {
    case 'p':
      twin.unplug();
      return;
    case 'j':
      twin.jam();
      return;
    case 'c':
      if (twin.state.hasPower) twin.cutPower();
      else twin.restorePower();
      return;
    case 'r':
      twin.repair();
      return;
    case 'q':
    case '\u0003':
      onQuit();
  }
}

function createStepper(
  twin: WasherTwin,
  args: DeviceArgs,
  write: (line: string) => void,
): () => Promise<void> {
  const tag = `[${args.machine}]`;
  let busy = false;
  let pulled = false;

  const maybePull = (): void => {
    if (!twin.state.isRelayOn) return;
    if (twin.state.trace.length === 0) pulled = false;
    if (args.pullAt !== null && !pulled && twin.state.trace.length >= args.pullAt) {
      pulled = true;
      twin.unplug();
    }
  };

  return async (): Promise<void> => {
    if (busy) return;
    busy = true;
    try {
      maybePull();
      const before = twin.state.trace.length;
      await twin.tick();
      const after = twin.state.trace.length;
      if (after > before) write(`${tag} min ${String(after)} | ${String(twin.state.milliamps)} mA`);
    } catch (error) {
      write(`${tag} error: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      busy = false;
    }
  };
}

/** Creates a standalone PayPlug box speaking HTTP to `/api/poll` and `/api/report`. */
export function createDeviceRunner(options: DeviceRunnerOptions): DeviceRunner {
  const { args, fetchFn, write } = options;
  const tag = `[${args.machine}]`;
  const twin = new WasherTwin({
    machineId: args.machine,
    deviceKey: () => deriveBoxKey(args.deviceKey, args.machine),
    link: createApiBackend(fetchFn, args.server),
    newNonce: newId,
    random: options.random ?? Math.random,
    onEvent: (event) => {
      write(`${tag} ${event.text}`);
    },
  });
  const step = createStepper(twin, args, write);
  const start = (): (() => void) => {
    write(`${tag} polling ${args.server} (keys: p=unplug j=jam c=power r=repair q=quit)`);
    const timer = setInterval(() => {
      void step();
    }, args.tickMs);
    return () => {
      clearInterval(timer);
    };
  };
  return { twin, step, start };
}

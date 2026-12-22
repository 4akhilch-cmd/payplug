/**
 * @module device/create-demo
 * Wires up the two ways to run PayPlug: everything in the browser, or against
 * the real server with a separate ESP32.
 */
import { DEMO_DEVICE_KEY, TIMEOUT } from '../config';
import type { LedgerEntry } from '../core/ledger';
import { createApiBackend } from '../lib/api-client';
import type { FetchLike } from '../lib/fetch-like';
import { MemoryStore } from '../lib/memory-store';
import { createSandboxGateway } from '../lib/sandbox-gateway';
import { newId } from '../lib/server-deps';
import { createBackend } from '../service/backend';
import { LEDGER_KEY } from '../service/ledger';
import { Demo } from './demo';
import { WasherTwin } from './twin';

/** A demo plus the "edit the ledger" trick only the browser version allows. */
export interface DemoSetup {
  readonly demo: Demo;
  readonly machineId: string;
  /** Rewrites a settled refund behind the ledger's back. */
  readonly tamper: (() => Promise<void>) | null;
}

/** Server, payment sandbox and washer, all inside this page. */
export function createBrowserDemo(now: () => number = Date.now): DemoSetup {
  const store = new MemoryStore(now);
  const machineId = 'WASHER-03';
  const backend = createBackend({
    store,
    gateway: createSandboxGateway(newId),
    now,
    newId,
    deviceKey: DEMO_DEVICE_KEY,
    silence: { heartbeatMs: TIMEOUT.demoHeartbeatMs, pickupMs: TIMEOUT.pickupMs },
  });
  const demo = new Demo({
    backend,
    machineId,
    createTwin: (onEvent) =>
      new WasherTwin({
        machineId,
        deviceKey: DEMO_DEVICE_KEY,
        link: backend,
        newNonce: newId,
        random: Math.random,
        onEvent,
      }),
  });
  const tamper = async (): Promise<void> => {
    const [first] = await store.list(LEDGER_KEY);
    if (first === undefined) return;
    const entry = JSON.parse(first) as LedgerEntry;
    const record = { ...entry.record, refundPaise: entry.record.refundPaise + 1 };
    store.replaceListItem(LEDGER_KEY, 0, JSON.stringify({ ...entry, record }));
    await demo.refreshLedger();
  };
  return { demo, machineId, tamper };
}

/** Screens only; the washer is a separate device that talks to the same server. */
export function createConnectedDemo(machineId: string, fetchFn: FetchLike): DemoSetup {
  return {
    demo: new Demo({ backend: createApiBackend(fetchFn), machineId }),
    machineId,
    tamper: null,
  };
}

/** Chooses the mode from the page address: `?machine=WASHER-01` is connected. */
export function createDemoFromQuery(search: string, fetchFn: FetchLike): DemoSetup {
  const machineId = new URLSearchParams(search).get('machine');
  return machineId ? createConnectedDemo(machineId, fetchFn) : createBrowserDemo();
}

/**
 * @module device/create-demo
 * Wires up the two ways to run PayPlug: everything in the browser, or against
 * the real server with a separate ESP32.
 */
import { DEMO_DEVICE_KEY, TIMEOUT, TWIN } from '../config';
import type { LedgerEntry } from '../core/ledger';
import { deriveBoxKey } from '../core/protocol';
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

/** Lowers the first non-zero refund by up to ₹1.00 behind the ledger's back. */
async function tamperFirstRefund(store: MemoryStore): Promise<void> {
  const rows = await store.list(LEDGER_KEY);
  for (const [index, raw] of rows.entries()) {
    const entry = JSON.parse(raw) as LedgerEntry;
    if (entry.record.refundPaise <= 0) continue;
    const cut = Math.min(TWIN.tamperPaise, entry.record.refundPaise);
    const record = { ...entry.record, refundPaise: entry.record.refundPaise - cut };
    store.replaceListItem(LEDGER_KEY, index, JSON.stringify({ ...entry, record }));
    return;
  }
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
        deviceKey: () => deriveBoxKey(DEMO_DEVICE_KEY, machineId),
        link: backend,
        newNonce: newId,
        random: Math.random,
        onEvent,
      }),
  });
  const tamper = async (): Promise<void> => {
    await tamperFirstRefund(store);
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

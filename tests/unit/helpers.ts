import { DEMO_DEVICE_KEY, WASH } from '../../src/config';
import { deriveBoxKey, signPoll, signReport } from '../../src/core/protocol';
import type { Session } from '../../src/core/session';
import { MemoryStore } from '../../src/lib/memory-store';
import { createSandboxGateway } from '../../src/lib/sandbox-gateway';
import { createBackend, type Backend } from '../../src/service/backend';
import type { PollReply } from '../../src/service/devices';
import type { PaymentGateway, RefundRequest, ServiceDeps } from '../../src/service/ports';

export const MACHINE = 'WASHER-01';
export const RUNNING = 2000 as number;
export const IDLE = 0 as number;
export const JAM = 9000 as number;

export interface World {
  readonly backend: Backend;
  readonly deps: ServiceDeps;
  readonly store: MemoryStore;
  readonly refunds: RefundRequest[];
  readonly advance: (ms: number) => void;
  readonly failRefunds: (fail: boolean) => void;
  /** Creates and pays an order. */
  readonly pay: () => Promise<Session>;
  /** Sends a signed poll as the machine's box. */
  readonly poll: (machineId: string, nonce: string) => Promise<PollReply>;
  /** Sends signed readings as the device. */
  readonly report: (session: Session, seq: number, samples: number[]) => Promise<boolean>;
}

/** A server in memory with a clock and a refund log the test controls. */
export function createWorld(): World {
  let now = 1_000_000;
  let ids = 0;
  let isFailing = false;
  const refunds: RefundRequest[] = [];
  const newId = (): string => `id${String((ids += 1)).padStart(6, '0')}`;
  const sandbox = createSandboxGateway(newId);
  const gateway: PaymentGateway = {
    ...sandbox,
    refund: (request) => {
      if (isFailing) return Promise.reject(new Error('gateway down'));
      refunds.push(request);
      return sandbox.refund(request);
    },
  };
  const store = new MemoryStore(() => now);
  const deps: ServiceDeps = {
    store,
    gateway,
    now: () => now,
    newId,
    deviceKey: DEMO_DEVICE_KEY,
    silence: { heartbeatMs: 15_000, pickupMs: 60_000 },
  };
  const backend = createBackend(deps);
  return {
    backend,
    deps,
    store,
    refunds,
    advance: (ms) => {
      now += ms;
    },
    failRefunds: (fail) => {
      isFailing = fail;
    },
    pay: async () => {
      const order = await backend.createOrder(MACHINE);
      return backend.confirmPayment(await backend.simulatePayment(order.orderId));
    },
    poll: async (machineId, nonce) => {
      const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, machineId);
      return backend.poll(await signPoll(boxKey, { machineId, nonce }));
    },
    report: async (session, seq, samples) => {
      const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, session.machineId);
      const body = { machineId: session.machineId, sessionId: session.id, seq, samples };
      return (await backend.report(await signReport(boxKey, body))).run;
    },
  };
}

/** `count` equal readings. */
export function minutes(count: number, milliamps: number): number[] {
  return Array.from({ length: count }, () => milliamps);
}

export const FULL_WASH = minutes(WASH.minutes, RUNNING);

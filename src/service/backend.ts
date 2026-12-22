/**
 * @module service/backend
 * One interface for "the PayPlug server". The browser demo runs it in memory;
 * the connected mode reaches the same functions through `/api`.
 */
import type { Challenge, DeviceReport } from '../core/protocol';
import type { Session } from '../core/session';
import { pollDevice, reportReadings, type PollReply, type ReportReply } from './devices';
import { getLedger, type LedgerView } from './ledger';
import { confirmPayment, createOrder, simulatePayment, type OrderView } from './payments';
import type { PaymentProof, ServiceDeps } from './ports';
import { getMachineSession, getSession } from './sessions';

/** Status returned by `/api/health`. */
export interface HealthView {
  readonly ok: boolean;
  readonly gateway: string;
  readonly persistent: boolean;
}

/** The calls a device makes. */
export interface DeviceLink {
  poll(challenge: Challenge): Promise<PollReply>;
  report(report: DeviceReport): Promise<ReportReply>;
}

/** The calls the resident and owner screens make. */
export interface Backend extends DeviceLink {
  createOrder(machineId: string): Promise<OrderView>;
  simulatePayment(orderId: string): Promise<PaymentProof>;
  confirmPayment(proof: PaymentProof): Promise<Session>;
  getSession(id: string): Promise<Session>;
  getMachineSession(machineId: string): Promise<Session | null>;
  getLedger(): Promise<LedgerView>;
  getHealth(): Promise<HealthView>;
}

/** Runs the server logic in this process. */
export function createBackend(deps: ServiceDeps): Backend {
  return {
    createOrder: (machineId) => createOrder(deps, machineId),
    simulatePayment: (orderId) => simulatePayment(deps, orderId),
    confirmPayment: (proof) => confirmPayment(deps, proof),
    getSession: (id) => getSession(deps, id),
    getMachineSession: (machineId) => getMachineSession(deps, machineId),
    getLedger: () => getLedger(deps.store),
    getHealth: () => Promise.resolve({ ok: true, gateway: deps.gateway.name, persistent: false }),
    poll: (challenge) => pollDevice(deps, challenge),
    report: (report) => reportReadings(deps, report),
  };
}

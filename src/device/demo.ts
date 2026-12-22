/**
 * @module device/demo
 * Drives one machine for the screens: takes payments, advances the simulated
 * washer when there is one, and keeps a snapshot React can render.
 */
import { TWIN } from '../config';
import { isActive, type Session } from '../core/session';
import { formatRupees } from '../core/settlement';
import { collectPayment } from '../lib/checkout';
import type { Backend } from '../service/backend';
import type { LedgerView } from '../service/ledger';
import type { TwinEvent, TwinState, WasherTwin } from './twin';

const MAX_EVENTS = 8;

/** A log line with a stable key. */
export interface LoggedEvent extends TwinEvent {
  readonly id: number;
}

/** Everything the screens show. */
export interface DemoSnapshot {
  readonly session: Session | null;
  readonly twin: TwinState | null;
  readonly events: readonly LoggedEvent[];
  readonly ledger: LedgerView;
  readonly isPaying: boolean;
  readonly isReconnecting: boolean;
  readonly isPersistent: boolean | null;
  readonly error: string | null;
}

/** Things a visitor can do to the simulated washer. */
export type TwinAction = 'unplug' | 'jam' | 'cutPower' | 'restorePower' | 'attack';

/** What a demo runs on. */
export interface DemoOptions {
  readonly backend: Backend;
  readonly machineId: string;
  /** Builds the simulated washer; omitted when a separate device is connected. */
  readonly createTwin?: (onEvent: (event: TwinEvent) => void) => WasherTwin;
}

/** Controls one machine and publishes snapshots. */
export class Demo {
  readonly twin: WasherTwin | null;
  private snapshot: DemoSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly backend: Backend;
  private readonly machineId: string;
  private isStepping = false;
  private isGuided = false;
  private eventCount = 0;

  /** @param options See {@link DemoOptions}. */
  constructor(options: DemoOptions) {
    this.backend = options.backend;
    this.machineId = options.machineId;
    this.twin =
      options.createTwin?.((event) => {
        this.log(event);
      }) ?? null;
    this.snapshot = {
      session: null,
      twin: this.twin?.state ?? null,
      events: [],
      ledger: { entries: [], brokenAt: null },
      isPaying: false,
      isReconnecting: false,
      isPersistent: null,
      error: null,
    };
  }

  /** Subscribes to changes; returns the unsubscribe function. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Latest snapshot; the same object until something changes. */
  readonly getSnapshot = (): DemoSnapshot => this.snapshot;

  /** Pays for a wash. A guided run also pulls the plug near the end. */
  async pay(isGuided = false): Promise<void> {
    if (this.snapshot.isPaying) return;
    this.publish({ isPaying: true, error: null });
    this.twin?.repair();
    this.isGuided = isGuided;
    await this.attempt(async () => {
      const session = await this.payOnce();
      this.publish({ session });
      this.log({ tone: 'good', text: `${formatRupees(session.paidPaise)} payment verified.` });
    });
    this.publish({ isPaying: false });
  }

  /** A second resident pays while the machine is taken. */
  async payWhileBusy(): Promise<void> {
    await this.attempt(async () => {
      const { settlement } = await this.payOnce();
      const refund = formatRupees(settlement?.refundPaise ?? 0);
      this.log({ tone: 'good', text: `Someone else paid while it was busy: ${refund} sent back.` });
      await this.refreshLedger();
    });
  }

  /** Advances everything by one tick. Overlapping calls are skipped. */
  async step(): Promise<void> {
    if (this.isStepping) return;
    this.isStepping = true;
    await this.attempt(async () => {
      this.pullPlugIfGuided();
      await this.twin?.tick();
      await this.refreshSession();
    });
    this.sync();
    this.isStepping = false;
  }

  /** Runs an action on the simulated washer and shows the result at once. */
  async act(action: TwinAction): Promise<void> {
    await this.twin?.[action]();
    this.sync();
  }

  /** Re-reads and re-verifies the ledger. */
  async refreshLedger(): Promise<void> {
    this.publish({ ledger: await this.backend.getLedger() });
  }

  /** Reads server storage persistence status from `/api/health`. */
  async refreshHealth(): Promise<void> {
    this.publish({ isPersistent: (await this.backend.getHealth()).persistent });
  }

  private async payOnce(): Promise<Session> {
    const order = await this.backend.createOrder(this.machineId);
    return this.backend.confirmPayment(await collectPayment(this.backend, order));
  }

  private pullPlugIfGuided(): void {
    const minute = this.twin?.state.trace.length ?? 0;
    if (!this.isGuided || minute < TWIN.guidedPlugPullMinute) return;
    this.isGuided = false;
    this.twin?.unplug();
  }

  private async refreshSession(): Promise<void> {
    const known = this.snapshot.session;
    if (!known || known.status === 'settled') {
      if (this.twin !== null) return;
      const active = await this.backend.getMachineSession(this.machineId);
      if (active && active.id !== known?.id) this.publish({ session: active });
      return;
    }
    try {
      const session = await this.backend.getSession(known.id);
      this.publish({ session, isReconnecting: false });
      if (isActive(session)) return;
      this.logSettlement(session);
      await this.refreshLedger();
    } catch {
      this.publish({ isReconnecting: true });
    }
  }

  private logSettlement(session: Session): void {
    if (!session.settlement) return;
    const { keptPaise, refundPaise } = session.settlement;
    this.log({
      tone: 'good',
      text: `Settled: owner keeps ${formatRupees(keptPaise)}, resident gets ${formatRupees(refundPaise)} back.`,
    });
  }

  private async attempt(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.publish({ error: error instanceof Error ? error.message : 'Something went wrong.' });
    }
  }

  private log(event: TwinEvent): void {
    this.eventCount += 1;
    const entry = { ...event, id: this.eventCount };
    this.publish({ events: [entry, ...this.snapshot.events].slice(0, MAX_EVENTS) });
  }

  private sync(): void {
    const twin = this.twin?.state ?? null;
    if (twin !== this.snapshot.twin) this.publish({ twin });
  }

  private publish(change: Partial<DemoSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => {
      listener();
    });
  }
}

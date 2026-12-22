/**
 * @module device/twin
 * A washing machine with a PayPlug box, simulated in the browser. It speaks the
 * same signed protocol as the ESP32 firmware and decides nothing about money.
 */
import { METER, TIMEOUT, TWIN } from '../config';
import {
  signPoll,
  signReport,
  verifyUnlock,
  type DeviceReport,
  type Unlock,
} from '../core/protocol';
import type { DeviceLink } from '../service/backend';

/** What the simulated machine looks like right now. */
export interface TwinState {
  readonly hasPower: boolean;
  readonly isPluggedIn: boolean;
  readonly isJammed: boolean;
  readonly isRelayOn: boolean;
  readonly milliamps: number;
  /** Readings since the relay last closed. */
  readonly trace: readonly number[];
}

/** One line in the activity log. */
export interface TwinEvent {
  readonly tone: 'info' | 'good' | 'bad';
  readonly text: string;
}

/** What the twin needs from outside. */
export interface TwinOptions {
  readonly machineId: string;
  /** The box's own HMAC key (or an async resolver for keyless demo mode). */
  readonly deviceKey: string | (() => Promise<string>);
  readonly link: DeviceLink;
  readonly newNonce: () => string;
  readonly random: () => number;
  readonly onEvent: (event: TwinEvent) => void;
  readonly now?: () => number;
  readonly ackLimitMs?: number;
}

/** The job the box is running. */
interface Job {
  readonly unlock: Unlock;
  readonly seq: number;
  readonly delivered: number;
  readonly idle: number;
  readonly unsent: readonly number[];
  readonly outbox: readonly DeviceReport[];
  readonly lastAckAt: number;
  readonly failures: number;
  readonly retryAtTick: number;
}

const PERMANENT_HTTP = /^HTTP (400|401|403|409)\b/;

function isPermanentRejection(error: unknown): boolean {
  if (error instanceof Error && PERMANENT_HTTP.test(error.message)) return true;
  const status = (error as { status?: unknown } | null)?.status;
  return status === 400 || status === 401 || status === 403 || status === 409;
}

const HEALTHY: TwinState = {
  hasPower: true,
  isPluggedIn: true,
  isJammed: false,
  isRelayOn: false,
  milliamps: 0,
  trace: [],
};

/** Simulated washer plus PayPlug box. Call {@link WasherTwin.tick} once per wash minute. */
export class WasherTwin {
  private current = HEALTHY;
  private job: Job | null = null;
  private lastUnlock: Unlock | null = null;
  private nonce: string;
  private ticks = 0;
  private readonly options: TwinOptions;

  /** @param options See {@link TwinOptions}. */
  constructor(options: TwinOptions) {
    this.options = options;
    this.nonce = options.newNonce();
  }

  /** Latest picture of the machine. */
  get state(): TwinState {
    return this.current;
  }

  /** Advances the machine by one wash minute. */
  async tick(): Promise<void> {
    if (!this.current.hasPower) return;
    this.ticks += 1;
    if (this.job) await this.runMinute(this.job);
    else if (this.ticks % TWIN.pollEveryTicks === 0) await this.askForUnlock();
  }

  /** Someone pulls the washer's plug out of the PayPlug box. */
  unplug(): void {
    this.update({ isPluggedIn: false });
    this.log('bad', 'Machine unplugged. The box still has power and sees the current drop.');
  }

  /** The motor seizes and draws far too much current. */
  jam(): void {
    this.update({ isJammed: true });
    this.log('bad', 'Motor jammed. Current is shooting up.');
  }

  /** Mains power goes: machine and box both die, and the box forgets its job. */
  cutPower(): void {
    this.job = null;
    this.update({ hasPower: false, isRelayOn: false, milliamps: 0 });
    this.log('bad', 'Power cut. The box is offline.');
  }

  /** Mains power returns; the box boots with a new challenge. */
  restorePower(): void {
    this.nonce = this.options.newNonce();
    this.update({ hasPower: true });
    this.log('info', 'Power is back. The box asks the server where it left off.');
  }

  /** Puts the machine back in working order. */
  repair(): void {
    this.job = null;
    this.nonce = this.options.newNonce();
    this.current = HEALTHY;
  }

  /** An attacker sends the box a made-up unlock, then replays a real old one. */
  async attack(): Promise<void> {
    const forged: Unlock = {
      sessionId: 'free-wash',
      minutes: 40,
      fromSeq: 1,
      runMinMa: METER.runMinMilliamps,
      overloadMa: METER.overloadMilliamps,
      signature: 'f'.repeat(64),
    };
    await this.receiveHostile(forged, 'Forged unlock');
    if (this.lastUnlock) await this.receiveHostile(this.lastUnlock, 'Replayed old unlock');
  }

  /** Checks a hostile unlock exactly like a genuine one. */
  private async receiveHostile(unlock: Unlock, name: string): Promise<void> {
    const isAccepted = await this.accept(unlock);
    if (!isAccepted)
      this.log('good', `${name} rejected: the signature doesn't fit this challenge.`);
  }

  /** Starts a job if the unlock was signed for the current challenge. */
  private async accept(unlock: Unlock): Promise<boolean> {
    const { machineId, newNonce } = this.options;
    const key = await this.boxKey();
    if (!(await verifyUnlock(key, { machineId, nonce: this.nonce }, unlock))) return false;
    this.nonce = newNonce();
    this.lastUnlock = unlock;
    this.job = {
      unlock,
      seq: unlock.fromSeq,
      delivered: 0,
      idle: 0,
      unsent: [],
      outbox: [],
      lastAckAt: this.now(),
      failures: 0,
      retryAtTick: 0,
    };
    this.update({ isRelayOn: true, trace: [] });
    this.log('good', `Unlock signature checked. Relay on for ${String(unlock.minutes)} min.`);
    return true;
  }

  private async askForUnlock(): Promise<void> {
    const { link, machineId } = this.options;
    const poll = await signPoll(await this.boxKey(), { machineId, nonce: this.nonce });
    const { unlock } = await link.poll(poll);
    if (unlock) await this.accept(unlock);
  }

  /** Reads the current sensor for one minute, seals signed batches, and flushes in order. */
  private async runMinute(job: Job): Promise<void> {
    const milliamps = this.readCurrent();
    this.update({ milliamps, trace: [...this.current.trace, milliamps] });
    const overloadLimit = Math.min(job.unlock.overloadMa, METER.absoluteMaxMilliamps);
    const isOverload = milliamps >= overloadLimit;
    const isRunning = milliamps >= job.unlock.runMinMa && !isOverload;
    const delivered = isRunning ? job.delivered + job.idle + 1 : job.delivered;
    const idle = isRunning ? 0 : job.idle + 1;
    let next: Job = { ...job, delivered, idle, unsent: [...job.unsent, milliamps] };
    if (isOverload) this.stop('bad', 'Overload: the box cut the relay by itself.');
    const seal =
      isOverload ||
      next.delivered + next.idle >= job.unlock.minutes ||
      next.unsent.length >= TWIN.batchSize;
    if (seal) next = await this.sealBatch(next);
    this.job = next;
    if (next.outbox.length > 0 && this.ticks >= next.retryAtTick) await this.flush(next);
  }

  private async sealBatch(job: Job): Promise<Job> {
    const { machineId } = this.options;
    const report = await signReport(await this.boxKey(), {
      machineId,
      sessionId: job.unlock.sessionId,
      seq: job.seq,
      samples: job.unsent,
    });
    return { ...job, seq: job.seq + 1, unsent: [], outbox: [...job.outbox, report] };
  }

  private boxKey(): Promise<string> {
    const { deviceKey } = this.options;
    return typeof deviceKey === 'string' ? Promise.resolve(deviceKey) : deviceKey();
  }

  /** Sends queued signed batches strictly in order, retrying with backoff on temporary errors. */
  private async flush(startJob: Job): Promise<void> {
    let current = startJob;
    while (current.outbox.length > 0) {
      const [head, ...rest] = current.outbox;
      if (!head) return;
      try {
        const { run } = await this.options.link.report(head);
        if (this.job !== current) return;
        current = { ...current, outbox: rest, lastAckAt: this.now(), failures: 0, retryAtTick: 0 };
        this.job = run ? current : null;
        if (!run) {
          this.stop('info', 'Wash over. Relay off.');
          return;
        }
      } catch (error) {
        this.onSendFailure(current, error);
        return;
      }
    }
  }

  private onSendFailure(job: Job, error: unknown): void {
    if (this.job !== job) return;
    if (isPermanentRejection(error)) {
      this.job = null;
      this.stop('bad', 'Report rejected by server. Relay off.');
      return;
    }
    const ackLimit = this.options.ackLimitMs ?? TIMEOUT.deviceAckLimitMs;
    if (this.now() - job.lastAckAt >= ackLimit) {
      this.job = null;
      this.stop('bad', 'Server unreachable. Relay off.');
      return;
    }
    const failures = job.failures + 1;
    const delay = Math.min(2 ** (failures - 1), TWIN.maxBackoffTicks);
    this.job = { ...job, failures, retryAtTick: this.ticks + delay };
    this.log('info', 'Reconnecting to server…');
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private stop(tone: TwinEvent['tone'], text: string): void {
    if (!this.current.isRelayOn) return;
    this.update({ isRelayOn: false, milliamps: 0 });
    this.log(tone, text);
  }

  /** Simulated ACS712 reading in milliamps, scaled to the machine's running range. */
  private readCurrent(): number {
    if (!this.current.isPluggedIn) return 0;
    const overload = this.job?.unlock.overloadMa ?? METER.overloadMilliamps;
    if (this.current.isJammed) return Math.max(TWIN.jamMilliamps, overload + 1000);
    const minRun = this.job?.unlock.runMinMa ?? METER.runMinMilliamps;
    const base = Math.max(TWIN.baseMilliamps, minRun + 1200);
    const wave = Math.sin(this.current.trace.length / 2) * TWIN.swingMilliamps;
    return Math.round(base + wave + this.options.random() * TWIN.noiseMilliamps);
  }

  private update(change: Partial<TwinState>): void {
    this.current = { ...this.current, ...change };
  }

  private log(tone: TwinEvent['tone'], text: string): void {
    this.options.onEvent({ tone, text });
  }
}

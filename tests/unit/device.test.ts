import { describe, expect, it } from 'vitest';
import {
  createBrowserDemo,
  createDemoFromQuery,
  type DemoSetup,
} from '../../src/device/create-demo';
import type { DemoSnapshot } from '../../src/device/demo';

interface Rig extends DemoSetup {
  readonly run: (ticks: number) => Promise<DemoSnapshot>;
  readonly wait: (ms: number) => void;
  readonly texts: () => string;
}

/** The browser demo with a clock that moves 400 ms per tick. */
function createRig(): Rig {
  let now = 0;
  const setup = createBrowserDemo(() => now);
  return {
    ...setup,
    run: async (ticks) => {
      for (let tick = 0; tick < ticks; tick += 1) {
        now += 400;
        await setup.demo.step();
      }
      return setup.demo.getSnapshot();
    },
    wait: (ms) => {
      now += ms;
    },
    texts: () =>
      setup.demo
        .getSnapshot()
        .events.map(({ text }) => text)
        .join('\n'),
  };
}

describe('simulated washer', () => {
  it('stays locked until paid, then delivers the whole wash', async () => {
    const { demo, run } = createRig();
    expect((await run(6)).twin?.isRelayOn).toBe(false);
    await demo.pay();
    expect((await run(2)).twin?.isRelayOn).toBe(true);
    const { session, twin } = await run(45);
    expect(twin).toMatchObject({ isRelayOn: false, milliamps: 0 });
    expect(session).toMatchObject({
      status: 'settled',
      endReason: 'completed',
      deliveredMinutes: 40,
    });
  });

  it('guided run pulls the plug at minute 32 and refunds ₹4.00', async () => {
    const { demo, run, texts } = createRig();
    await demo.pay(true);
    const { session } = await run(50);
    expect(session).toMatchObject({
      endReason: 'machine-stopped',
      deliveredMinutes: 32,
      settlement: { refundPaise: 400 },
    });
    expect(texts()).toContain('resident gets ₹4.00 back');
  });

  it('cuts the relay itself on a jam', async () => {
    const { demo, run, texts } = createRig();
    await demo.pay();
    await run(12);
    await demo.act('jam');
    const { session, twin } = await run(1);
    expect(twin?.isRelayOn).toBe(false);
    expect(session?.endReason).toBe('overload');
    expect(texts()).toContain('cut the relay by itself');
  });

  it('refunds after a power cut, or resumes if power returns in time', async () => {
    const lost = createRig();
    await lost.demo.pay();
    await lost.run(22);
    await lost.demo.act('cutPower');
    expect((await lost.run(12)).session?.endReason).toBe('device-lost');

    const back = createRig();
    await back.demo.pay();
    await back.run(22);
    await back.demo.act('cutPower');
    await back.demo.act('restorePower');
    const { session } = await back.run(40);
    expect(session).toMatchObject({ endReason: 'completed', deliveredMinutes: 40 });
  });

  it('rejects forged and replayed unlocks', async () => {
    const { demo, run, texts } = createRig();
    await demo.act('attack');
    expect(texts()).toContain('Forged unlock rejected');
    expect(texts()).not.toContain('Replayed');
    await demo.pay();
    await run(50);
    await demo.act('attack');
    expect(texts()).toContain('Replayed old unlock rejected');
    expect(demo.getSnapshot().twin?.isRelayOn).toBe(false);
  });
});

describe('demo controls', () => {
  it('sends a second payer their money back without touching the first wash', async () => {
    const { demo, run, texts } = createRig();
    await demo.pay();
    await run(8);
    await demo.payWhileBusy();
    expect(texts()).toContain('₹20.00 sent back');
    expect(demo.getSnapshot().session?.status).toBe('running');
    expect(demo.getSnapshot().ledger.entries).toHaveLength(1);
  });

  it('ignores a double tap on pay and overlapping steps', async () => {
    const { demo } = createRig();
    await Promise.all([demo.pay(), demo.pay()]);
    await Promise.all([demo.step(), demo.step()]);
    expect(demo.getSnapshot().events).toHaveLength(1);
  });

  it('shows a tampered ledger by lowering the first non-zero refund', async () => {
    const { demo, run, tamper } = createRig();
    await tamper?.();
    expect(demo.getSnapshot().ledger.entries).toHaveLength(0);
    await demo.pay(true);
    await run(50);
    await tamper?.();
    const { ledger } = demo.getSnapshot();
    expect(ledger.brokenAt).toBe(0);
    expect(ledger.entries[0]?.record.refundPaise).toBe(300);
  });

  it('skips entries with no refund and names the entry actually edited', async () => {
    const { demo, run, tamper } = createRig();
    await demo.pay();
    await run(45);
    await tamper?.();
    expect(demo.getSnapshot().ledger.brokenAt).toBeNull();
    await demo.pay(true);
    await run(50);
    await tamper?.();
    const { ledger } = demo.getSnapshot();
    expect(ledger.brokenAt).toBe(1);
    expect(ledger.entries[1]?.record.refundPaise).toBe(300);
  });

  it('never produces a negative owner amount when tampering a full refund', async () => {
    const { demo, run, tamper } = createRig();
    await demo.pay();
    await run(2);
    await demo.act('jam');
    await run(1);
    expect(demo.getSnapshot().ledger.entries[0]?.record.refundPaise).toBe(2000);
    await tamper?.();
    const entry = demo.getSnapshot().ledger.entries[0]!;
    expect(demo.getSnapshot().ledger.brokenAt).toBe(0);
    expect(entry.record.refundPaise).toBe(1900);
    expect(entry.record.paidPaise - entry.record.refundPaise).toBe(100);
  });

  it('uses the server for ?machine= and shows its errors', async () => {
    const setup = createDemoFromQuery('?machine=WASHER-01', () =>
      Promise.resolve(new Response('', { status: 503 })),
    );
    expect(setup).toMatchObject({ machineId: 'WASHER-01', tamper: null });
    expect(setup.demo.twin).toBeNull();
    await setup.demo.act('jam');
    await setup.demo.pay(true);
    await setup.demo.step();
    expect(setup.demo.getSnapshot()).toMatchObject({ error: 'HTTP 503', isPaying: false });
    expect(createDemoFromQuery('', fetch).demo.twin).not.toBeNull();
  });

  it('keeps unsent readings across temporary 404/503 errors, retries, and stops after ack limit', async () => {
    let now = 0;
    let failCount = 2;
    const events: string[] = [];
    const worldSetup = createBrowserDemo(() => now);
    const { demo } = worldSetup;
    await demo.pay();
    const paid = demo.getSnapshot().session!;
    const realLink = demo.twin!;
    expect(realLink).toBeDefined();
    expect(paid.status).toBe('paid');

    // Direct twin test with flaky link
    const { WasherTwin } = await import('../../src/device/twin');
    const { signUnlock } = await import('../../src/core/protocol');
    const { DEMO_DEVICE_KEY } = await import('../../src/config');
    const receivedSeqs: number[] = [];
    let delivered = 0;
    const twin = new WasherTwin({
      machineId: 'WASHER-01',
      deviceKey: DEMO_DEVICE_KEY,
      now: () => now,
      ackLimitMs: 12_000,
      newNonce: () => 'nonce-1',
      random: () => 0.5,
      onEvent: (e) => {
        events.push(e.text);
      },
      link: {
        poll: async (challenge) => ({
          unlock: await signUnlock(DEMO_DEVICE_KEY, challenge, {
            sessionId: 'sess-1',
            minutes: 40,
            fromSeq: 1,
            runMinMa: 500,
            overloadMa: 6000,
            idleLimitMin: 12,
            maxTotalIdleMin: 16,
          }),
        }),
        report: (report) => {
          if (failCount > 0) {
            failCount -= 1;
            return Promise.reject(new Error('HTTP 404'));
          }
          receivedSeqs.push(report.seq);
          delivered += report.samples.length;
          return Promise.resolve({ run: true, deliveredMinutes: delivered });
        },
      },
    });
    // Poll unlocks on tick 2
    await twin.tick();
    await twin.tick();
    expect(twin.state.isRelayOn).toBe(true);
    // Run 8 ticks while first 2 reports fail with 404, then recover
    for (let i = 0; i < 8; i += 1) {
      now += 1000;
      await twin.tick();
    }
    expect(events.some((t) => t.toLowerCase().includes('reconnecting'))).toBe(true);
    expect(receivedSeqs).toEqual([1, 2]);
    expect(delivered).toBe(8);

    // Permanent outage exceeds ackLimitMs -> relay turns off safely
    failCount = 100;
    for (let i = 0; i < 15; i += 1) {
      now += 2000;
      await twin.tick();
    }
    expect(twin.state.isRelayOn).toBe(false);
  });

  it('stops immediately without retrying when server rejects a report with 400 or 409', async () => {
    const { WasherTwin } = await import('../../src/device/twin');
    const { signUnlock } = await import('../../src/core/protocol');
    const { DEMO_DEVICE_KEY } = await import('../../src/config');
    for (const status of [400, 409]) {
      let reportCalls = 0;
      let unlocked = false;
      const twin = new WasherTwin({
        machineId: 'WASHER-01',
        deviceKey: DEMO_DEVICE_KEY,
        newNonce: () => 'n1',
        random: () => 0.5,
        onEvent: () => undefined,
        link: {
          poll: async (challenge) => {
            if (unlocked) return { unlock: null };
            unlocked = true;
            return {
              unlock: await signUnlock(DEMO_DEVICE_KEY, challenge, {
                sessionId: 'sess-rej',
                minutes: 40,
                fromSeq: 1,
                runMinMa: 500,
                overloadMa: 6000,
                idleLimitMin: 12,
                maxTotalIdleMin: 16,
              }),
            };
          },
          report: () => {
            reportCalls += 1;
            return Promise.reject(new Error(`HTTP ${String(status)}`));
          },
        },
      });
      await twin.tick();
      await twin.tick();
      expect(twin.state.isRelayOn).toBe(true);
      for (let i = 0; i < 8; i += 1) await twin.tick();
      expect(twin.state.isRelayOn).toBe(false);
      expect(reportCalls).toBe(1);
    }
  });

  it('copes with a failure that is not an Error', async () => {
    const setup = createDemoFromQuery('?machine=W-01', () =>
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      Promise.reject('offline'),
    );
    await setup.demo.pay();
    expect(setup.demo.getSnapshot().error).toBe('Something went wrong.');
  });
});

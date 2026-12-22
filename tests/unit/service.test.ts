import { describe, expect, it, vi } from 'vitest';
import { DEMO_DEVICE_KEY, STORAGE, TIMEOUT } from '../../src/config';
import { buildHealthReport } from '../../src/core/health';
import { listMachineProfiles } from '../../src/core/machines';
import { deriveBoxKey, signPoll, signReport, verifyUnlock } from '../../src/core/protocol';
import { createSandboxGateway } from '../../src/lib/sandbox-gateway';
import { createBackend } from '../../src/service/backend';
import { getMachineHealth, recordMachineHealth } from '../../src/service/health';
import { appendToLedger, getLedger } from '../../src/service/ledger';
import { withLock } from '../../src/service/lock';
import type { Store } from '../../src/service/ports';
import { createWorld, FULL_WASH, IDLE, JAM, MACHINE, minutes, RUNNING } from './helpers';

describe('a paid wash', () => {
  it('unlocks for the device challenge, runs, and keeps everything when complete', async () => {
    const world = createWorld();
    const session = await world.pay();
    const challenge = { machineId: MACHINE, nonce: 'nonce-1' };
    const { unlock } = await world.poll(MACHINE, 'nonce-1');
    expect(unlock).toMatchObject({ sessionId: session.id, minutes: 40, fromSeq: 1 });
    const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
    expect(boxKey).toBe('d5605afd72339cde4e5f23b2122c84321689da0c4e8d11b9681280cdbcb52315');
    expect(await verifyUnlock(boxKey, challenge, unlock!)).toBe(true);

    expect(await world.report(session, 1, FULL_WASH)).toBe(false);
    const settled = await world.backend.getSession(session.id);
    expect(settled).toMatchObject({
      status: 'settled',
      settlement: { keptPaise: 2000, refundPaise: 0 },
      refundId: null,
    });
    expect(world.refunds).toEqual([]);
    expect((await world.poll(MACHINE, 'nonce-1')).unlock).toBeNull();
  });

  it('refunds ₹4.00 when the plug is pulled after 32 of 40 minutes', async () => {
    const world = createWorld();
    const session = await world.pay();
    expect(await world.report(session, 1, minutes(32, RUNNING))).toBe(true);
    expect(await world.report(session, 2, minutes(8, IDLE))).toBe(false);
    expect(world.refunds).toEqual([
      { paymentId: session.paymentId, amountPaise: 400, idempotencyKey: `refund-${session.id}` },
    ]);
    const { entries, brokenAt } = await world.backend.getLedger();
    expect(entries.map(({ record }) => record)).toMatchObject([
      { refundPaise: 400, endReason: 'machine-stopped', deliveredMinutes: 32 },
    ]);
    expect(brokenAt).toBeNull();
  });

  it('settles from the last proven minute when the device goes silent', async () => {
    const world = createWorld();
    const session = await world.pay();
    await world.report(session, 1, minutes(20, RUNNING));
    world.advance(15_000);
    expect((await world.backend.getSession(session.id)).status).toBe('running');
    world.advance(1);
    expect(await world.backend.getSession(session.id)).toMatchObject({
      endReason: 'device-lost',
      settlement: { refundPaise: 1000 },
    });
  });

  it('refunds everything when no device ever picks the wash up', async () => {
    const world = createWorld();
    const session = await world.pay();
    world.advance(60_001);
    expect((await world.poll(MACHINE, 'n')).unlock).toBeNull();
    expect(await world.backend.getSession(session.id)).toMatchObject({
      endReason: 'never-started',
      settlement: { refundPaise: 2000 },
    });
  });

  it('resumes after a short power cut with only the remaining minutes', async () => {
    const world = createWorld();
    const session = await world.pay();
    await world.report(session, 1, minutes(10, RUNNING));
    const { unlock } = await world.poll(MACHINE, 'after-reboot');
    expect(unlock).toMatchObject({ minutes: 30, fromSeq: 2 });
  });
});

describe('money safety', () => {
  it('refunds a second payer in full while the machine is busy', async () => {
    const world = createWorld();
    const first = await world.pay();
    const second = await world.pay();
    expect(second).toMatchObject({
      endReason: 'machine-busy',
      settlement: { refundPaise: 2000 },
    });
    expect((await world.backend.getSession(first.id)).status).toBe('paid');
  });

  it('settles once when reports, reads and a repeated confirmation race', async () => {
    const world = createWorld();
    const session = await world.pay();
    await Promise.all([
      world.report(session, 1, [RUNNING, JAM]),
      world.report(session, 1, [RUNNING, JAM]),
      world.backend.getSession(session.id),
    ]);
    expect(world.refunds).toHaveLength(1);
    expect((await world.backend.getLedger()).entries).toHaveLength(1);
  });

  it('confirms the same payment twice without restarting the wash', async () => {
    const world = createWorld();
    const { orderId } = await world.backend.createOrder(MACHINE);
    const proof = await world.backend.simulatePayment(orderId);
    const first = await world.backend.confirmPayment(proof);
    await world.report(first, 1, FULL_WASH);
    expect((await world.backend.confirmPayment(proof)).status).toBe('settled');
  });

  it('retries the refund later when the gateway is down', async () => {
    const world = createWorld();
    const session = await world.pay();
    world.failRefunds(true);
    await expect(world.report(session, 1, [JAM])).rejects.toThrow('gateway down');
    await expect(world.backend.getSession(session.id)).rejects.toThrow('gateway down');
    world.failRefunds(false);
    expect((await world.backend.getSession(session.id)).status).toBe('settled');
    expect(world.refunds).toHaveLength(1);
    expect((await world.backend.getLedger()).entries).toHaveLength(1);
  });

  it('retries a failed machine-busy refund when payment confirmation is retried', async () => {
    const world = createWorld();
    await world.pay();
    const { orderId } = await world.backend.createOrder(MACHINE);
    const proof = await world.backend.simulatePayment(orderId);
    world.failRefunds(true);
    await expect(world.backend.confirmPayment(proof)).rejects.toThrow('gateway down');
    world.failRefunds(false);
    const retried = await world.backend.confirmPayment(proof);
    expect(retried).toMatchObject({
      status: 'settled',
      endReason: 'machine-busy',
      settlement: { refundPaise: 2000 },
    });
    expect(world.refunds).toHaveLength(1);
  });

  it('does not refund an unlocked wash as never-started right after pickupMs', async () => {
    const world = createWorld();
    const session = await world.pay();
    world.advance(59_000);
    const { unlock } = await world.poll(MACHINE, 'late-pickup');
    expect(unlock).not.toBeNull();
    world.advance(2_000);
    const afterPickup = await world.backend.getSession(session.id);
    expect(afterPickup.status).toBe('running');
    expect(world.refunds).toEqual([]);
  });

  it('keeps money exact over many random cycles across all machine kinds', async () => {
    const world = createWorld();
    const profiles = listMachineProfiles();
    expect(profiles.map((p) => p.kind)).toEqual(['washer', 'dryer', 'ev-charger']);
    let seed = 7;
    const random = (): number => {
      seed = (seed * 16_807) % 2_147_483_647;
      return seed / 2_147_483_647;
    };
    for (let cycle = 0; cycle < 60; cycle += 1) {
      const profile = profiles[cycle % profiles.length]!;
      const order = await world.backend.createOrder(profile.id);
      expect(order.amountPaise).toBe(profile.pricePaise);
      const session = await world.backend.confirmPayment(
        await world.backend.simulatePayment(order.orderId),
      );
      const { unlock } = await world.poll(profile.id, `n${String(cycle)}`);
      expect(unlock).toMatchObject({
        minutes: profile.minutes,
        runMinMa: profile.runMinMilliamps,
        overloadMa: profile.overloadMilliamps,
      });
      const runMa = profile.runMinMilliamps + 500;
      const jamMa = profile.overloadMilliamps + 500;
      let isRunning = true;
      for (let seq = 1; isRunning; seq += 1) {
        const samples = minutes(4, 0).map(() => (random() < 0.7 ? runMa : IDLE));
        if (random() < 0.05) samples.push(jamMa);
        isRunning = await world.report(session, seq, samples);
      }
    }
    const { entries, brokenAt } = await world.backend.getLedger();
    const refunded = entries.reduce((sum, { record }) => sum + record.refundPaise, 0);
    expect(entries).toHaveLength(60);
    expect(brokenAt).toBeNull();
    expect(world.refunds.reduce((sum, refund) => sum + refund.amountPaise, 0)).toBe(refunded);
  }, 30_000);

  it('stays consistent across two server instances sharing one store without reading the whole ledger per append', async () => {
    const world = createWorld();
    let seqId = 100;
    const sharedGateway = createSandboxGateway(() => `g${String(++seqId)}`);
    let now = 1_000;
    const makeInstance = () =>
      createBackend({
        store: world.store,
        gateway: sharedGateway,
        now: () => now,
        newId: () => `inst${String(++seqId)}`,
        deviceKey: DEMO_DEVICE_KEY,
        silence: TIMEOUT,
      });
    const instA = makeInstance();
    const instB = makeInstance();
    const listSpy = vi.spyOn(world.store, 'list');

    for (let i = 0; i < 3; i += 1) {
      const order = await instA.createOrder(MACHINE);
      const proof = await instB.simulatePayment(order.orderId);
      const paid = await instA.confirmPayment(proof);
      const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
      const { unlock } = await instB.poll(
        await signPoll(boxKey, { machineId: MACHINE, nonce: `n${String(i)}` }),
      );
      expect(unlock?.sessionId).toBe(paid.id);
      const r1 = await signReport(boxKey, {
        machineId: MACHINE,
        sessionId: paid.id,
        seq: 1,
        samples: minutes(20, RUNNING),
      });
      const r2 = await signReport(boxKey, {
        machineId: MACHINE,
        sessionId: paid.id,
        seq: 2,
        samples: minutes(12, IDLE),
      });
      now += 3_000;
      await Promise.all([instA.report(r1), instB.getSession(paid.id)]);
      now += 1_000;
      await Promise.all([instB.report(r2), instA.report(r2)]);
      const settled = await instA.getSession(paid.id);
      expect(settled).toMatchObject({
        status: 'settled',
        deliveredMinutes: 20,
        settlement: { refundPaise: 1000 },
      });
    }
    const listCallsDuringAppends = listSpy.mock.calls.length;
    expect(listCallsDuringAppends).toBeLessThanOrEqual(1);
    const ledger = await instB.getLedger();
    expect(ledger.entries).toHaveLength(3);
    expect(ledger.brokenAt).toBeNull();
  });

  it('enforces strict report sequence, wall-clock rate cap, and rejects late batches after settlement', async () => {
    let now = 10_000;
    const world = createWorld();
    const timed = createBackend({
      store: world.store,
      gateway: createSandboxGateway(() => 'g1'),
      now: () => now,
      newId: () => 'timed001',
      deviceKey: DEMO_DEVICE_KEY,
      silence: { heartbeatMs: 15_000, pickupMs: 60_000, minSampleMs: 400 },
    });
    const order = await timed.createOrder(MACHINE);
    const paid = await timed.confirmPayment(await timed.simulatePayment(order.orderId));
    const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
    await timed.poll(await signPoll(boxKey, { machineId: MACHINE, nonce: 'n1' }));
    // Reordered batch (seq 2 before seq 1) -> 409
    const seq2 = await signReport(boxKey, {
      machineId: MACHINE,
      sessionId: paid.id,
      seq: 2,
      samples: minutes(4, RUNNING),
    });
    await expect(timed.report(seq2)).rejects.toMatchObject({ status: 409 });

    // Minutes claimed faster than wall-clock time allows (20 samples in 1000ms at 400ms/min) -> 400
    now += 1000;
    const tooFast = await signReport(boxKey, {
      machineId: MACHINE,
      sessionId: paid.id,
      seq: 1,
      samples: minutes(20, RUNNING),
    });
    await expect(timed.report(tooFast)).rejects.toMatchObject({ status: 400 });

    // Valid seq 1 after enough time + duplicate seq 1 is idempotent
    now += 2000;
    const seq1 = await signReport(boxKey, {
      machineId: MACHINE,
      sessionId: paid.id,
      seq: 1,
      samples: minutes(4, RUNNING),
    });
    expect(await timed.report(seq1)).toEqual({ run: true, deliveredMinutes: 4 });
    expect(await timed.report(seq1)).toEqual({ run: true, deliveredMinutes: 4 });

    // Gap then recovery: seq 2 arrives after 10s (within heartbeatMs) -> accepted
    now += 10_000;
    expect(await timed.report(seq2)).toEqual({ run: true, deliveredMinutes: 8 });

    // Silence settles the wash; reconnect after settlement returns run:false and changes nothing
    now += 20_000;
    const seq3 = await signReport(boxKey, {
      machineId: MACHINE,
      sessionId: paid.id,
      seq: 3,
      samples: minutes(4, RUNNING),
    });
    expect(await timed.report(seq3)).toEqual({ run: false, deliveredMinutes: 8 });
    expect((await timed.getSession(paid.id)).status).toBe('settled');
  });

  it('recovers ledger and health logs without duplicates when store fails after append', async () => {
    const world = createWorld();
    let failNextSeenSet = false;
    const flakyStore: Store = {
      get: (k) => world.store.get(k),
      set: (k, v, ttl) => {
        if (failNextSeenSet && k.includes(':seen:')) {
          failNextSeenSet = false;
          return Promise.reject(new Error('crash after append'));
        }
        return world.store.set(k, v, ttl);
      },
      setIfAbsent: (k, v, ttl) => world.store.setIfAbsent(k, v, ttl),
      remove: (k) => world.store.remove(k),
      append: (k, v) => world.store.append(k, v),
      list: (k) => world.store.list(k),
      last: (k) => world.store.last(k),
    };
    const rec1 = {
      sessionId: 's1',
      machineId: MACHINE,
      boughtMinutes: 40,
      deliveredMinutes: 30,
      paidPaise: 2000,
      refundPaise: 500,
      endReason: 'machine-stopped' as const,
      settledAt: 1,
    };
    const rec2 = { ...rec1, sessionId: 's2', settledAt: 2 };
    failNextSeenSet = true;
    await expect(appendToLedger(flakyStore, rec1)).rejects.toThrow('crash after append');
    await appendToLedger(flakyStore, rec2);
    await appendToLedger(flakyStore, rec1);
    const ledger = await getLedger(flakyStore);
    expect(ledger.entries.map((e) => e.record.sessionId)).toEqual(['s1', 's2']);
    expect(ledger.brokenAt).toBeNull();

    const s1 = await world.pay();
    const s2 = { ...s1, id: 's2-health' };
    failNextSeenSet = true;
    await expect(recordMachineHealth(flakyStore, s1, 'completed', 0)).rejects.toThrow(
      'crash after append',
    );
    await recordMachineHealth(flakyStore, s2, 'completed', 0);
    await recordMachineHealth(flakyStore, s1, 'completed', 0);
    expect((await getMachineHealth(flakyStore, MACHINE)).washes).toBe(2);
  });

  it('excludes machine-busy refunds from machine wash counts and warnings but keeps refundsByCause', () => {
    const report = buildHealthReport(MACHINE, [
      {
        boughtMinutes: 40,
        deliveredMinutes: 40,
        paidPaise: 2000,
        refundPaise: 0,
        endReason: 'completed',
        avgRunningMa: 1900,
      },
      {
        boughtMinutes: 40,
        deliveredMinutes: 0,
        paidPaise: 2000,
        refundPaise: 2000,
        endReason: 'machine-busy',
        avgRunningMa: null,
      },
      {
        boughtMinutes: 40,
        deliveredMinutes: 0,
        paidPaise: 2000,
        refundPaise: 2000,
        endReason: 'machine-busy',
        avgRunningMa: null,
      },
      {
        boughtMinutes: 40,
        deliveredMinutes: 0,
        paidPaise: 2000,
        refundPaise: 2000,
        endReason: 'machine-busy',
        avgRunningMa: null,
      },
    ]);
    expect(report.washes).toBe(1);
    expect(report.deliveredMinutes).toBe(40);
    expect(report.refundedMinutes).toBe(0);
    expect(report.revenueKeptPaise).toBe(2000);
    expect(report.refundsByCause['machine-busy']).toBe(6000);
    expect(report.warnings).toEqual([]);
  });

  it('counts wall-clock elapsed time from first unlock, not order creation', async () => {
    let now = 10_000;
    const world = createWorld();
    const timed = createBackend({
      store: world.store,
      gateway: createSandboxGateway(() => 'g2'),
      now: () => now,
      newId: () => 'wait0001',
      deviceKey: DEMO_DEVICE_KEY,
      silence: { heartbeatMs: 15_000, pickupMs: 60_000, minSampleMs: 400 },
    });
    const order = await timed.createOrder(MACHINE);
    // Resident waits 30 seconds before paying and unlocking
    now += 30_000;
    const paid = await timed.confirmPayment(await timed.simulatePayment(order.orderId));
    const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
    await timed.poll(await signPoll(boxKey, { machineId: MACHINE, nonce: 'n-wait' }));
    // 1 second after unlock, claiming 20 minutes must be rejected (cannot claim pre-unlock wait)
    now += 1000;
    const tooFast = await signReport(boxKey, {
      machineId: MACHINE,
      sessionId: paid.id,
      seq: 1,
      samples: minutes(20, RUNNING),
    });
    await expect(timed.report(tooFast)).rejects.toMatchObject({ status: 400 });
  });
});

describe('refusals', () => {
  it('refuses forged payments, unknown orders and unknown washes', async () => {
    const world = createWorld();
    const { orderId } = await world.backend.createOrder(MACHINE);
    const proof = await world.backend.simulatePayment(orderId);
    await expect(
      world.backend.confirmPayment({ ...proof, signature: 'f'.repeat(64) }),
    ).rejects.toMatchObject({ status: 401 });
    const stray = await world.backend.simulatePayment('order_unknown');
    await expect(world.backend.confirmPayment(stray)).rejects.toMatchObject({ status: 404 });
    await expect(world.backend.getSession('nope')).rejects.toMatchObject({ status: 404 });
  });

  it('prevents a box with WASHER-01 key from polling or reporting as WASHER-02', async () => {
    const world = createWorld();
    const order = await world.backend.createOrder('WASHER-02');
    const session = await world.backend.confirmPayment(
      await world.backend.simulatePayment(order.orderId),
    );
    const washer1Key = await deriveBoxKey(DEMO_DEVICE_KEY, 'WASHER-01');
    const washer2Key = await deriveBoxKey(DEMO_DEVICE_KEY, 'WASHER-02');
    const challenge = { machineId: 'WASHER-02', nonce: 'cross-machine' };
    await expect(world.backend.poll(await signPoll(washer1Key, challenge))).rejects.toMatchObject({
      status: 401,
    });
    const { unlock } = await world.backend.poll(await signPoll(washer2Key, challenge));
    expect(unlock).not.toBeNull();
    expect(await verifyUnlock(washer1Key, challenge, unlock!)).toBe(false);
    expect(await verifyUnlock(washer2Key, challenge, unlock!)).toBe(true);

    const forgedReport = await signReport(washer1Key, {
      machineId: 'WASHER-02',
      sessionId: session.id,
      seq: 1,
      samples: [RUNNING],
    });
    await expect(world.backend.report(forgedReport)).rejects.toMatchObject({ status: 401 });

    const validReport = await signReport(washer2Key, {
      machineId: 'WASHER-02',
      sessionId: session.id,
      seq: 1,
      samples: [RUNNING],
    });
    expect(await world.backend.report(validReport)).toEqual({ run: true, deliveredMinutes: 1 });
  });

  it('refuses reports with a bad signature or for another machine', async () => {
    const world = createWorld();
    const session = await world.pay();
    const report = { machineId: MACHINE, sessionId: session.id, seq: 1, samples: [RUNNING] };
    await expect(world.backend.report({ ...report, signature: 'bad' })).rejects.toMatchObject({
      status: 401,
    });
    const washer2Key = await deriveBoxKey(DEMO_DEVICE_KEY, 'WASHER-02');
    const elsewhere = await signReport(washer2Key, { ...report, machineId: 'WASHER-02' });
    await expect(world.backend.report(elsewhere)).rejects.toMatchObject({ status: 403 });
  });

  it('gives up when a lock never frees, and leaves it alone if it changed hands', async () => {
    const { store } = createWorld();
    await store.setIfAbsent('lock:x', 'someone', STORAGE.lockTtlSeconds);
    await expect(withLock(store, 'x', () => Promise.resolve(1))).rejects.toMatchObject({
      status: 503,
    });
    await withLock(store, 'y', () => store.set('lock:y', 'someone else'));
    expect(await store.get('lock:y')).toBe('someone else');
  });
});

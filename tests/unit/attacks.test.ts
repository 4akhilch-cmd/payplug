import { describe, expect, it } from 'vitest';
import { createApi } from '../../api/[action]';
import { DEMO_DEVICE_KEY, METER } from '../../src/config';
import { chainRecord, findBrokenEntry, type LedgerEntry } from '../../src/core/ledger';
import {
  deriveBoxKey,
  signPoll,
  signReport,
  signUnlock,
  verifyUnlock,
} from '../../src/core/protocol';
import { createApiBackend } from '../../src/lib/api-client';
import type { FetchLike } from '../../src/lib/fetch-like';
import { LEDGER_KEY, verifyLedgerReceipt } from '../../src/service/ledger';
import { createWorld, IDLE, MACHINE, minutes, RUNNING } from './helpers';

const noFetch: FetchLike = () => Promise.reject(new Error('no network'));

describe('adversarial attacks: hostile resident', () => {
  it('blocks unpaid orders from unlocking or running', async () => {
    const world = createWorld();
    const order = await world.backend.createOrder(MACHINE);
    expect((await world.poll(MACHINE, 'n1')).unlock).toBeNull();
    const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
    const report = await signReport(boxKey, {
      machineId: MACHINE,
      sessionId: order.sessionId,
      seq: 1,
      samples: [RUNNING],
    });
    expect(await world.backend.report(report)).toEqual({ run: false, deliveredMinutes: 0 });
  });

  it('blocks strangers from polling a paid machine to force it into running state', async () => {
    const world = createWorld();
    const session = await world.pay();
    const forgedPoll = {
      machineId: MACHINE,
      nonce: 'stranger-nonce',
      signature: 'f'.repeat(64),
    };
    await expect(world.backend.poll(forgedPoll)).rejects.toMatchObject({ status: 401 });
    const otherKey = await deriveBoxKey(DEMO_DEVICE_KEY, 'WASHER-02');
    await expect(
      world.backend.poll(await signPoll(otherKey, { machineId: MACHINE, nonce: 'wrong-key' })),
    ).rejects.toMatchObject({ status: 401 });
    expect((await world.backend.getSession(session.id)).status).toBe('paid');
  });

  it('blocks cross-machine price arbitrage (pay ₹15 charger, try to run ₹30 dryer)', async () => {
    const world = createWorld();
    const order = await world.backend.createOrder('CHARGER-01');
    expect(order.amountPaise).toBe(1500);
    const session = await world.backend.confirmPayment(
      await world.backend.simulatePayment(order.orderId),
    );
    const chargerKey = await deriveBoxKey(DEMO_DEVICE_KEY, 'CHARGER-01');
    const dryerKey = await deriveBoxKey(DEMO_DEVICE_KEY, 'DRYER-01');
    const reportWithChargerKey = await signReport(chargerKey, {
      machineId: 'DRYER-01',
      sessionId: session.id,
      seq: 1,
      samples: [4000],
    });
    await expect(world.backend.report(reportWithChargerKey)).rejects.toMatchObject({ status: 401 });
    const reportWithDryerKey = await signReport(dryerKey, {
      machineId: 'DRYER-01',
      sessionId: session.id,
      seq: 1,
      samples: [4000],
    });
    await expect(world.backend.report(reportWithDryerKey)).rejects.toMatchObject({ status: 403 });
  });

  it('blocks residents from reading owner health reports without OWNER_TOKEN', async () => {
    const api = createApi({ OWNER_TOKEN: 'secret-owner-token' }, noFetch);
    const res = await api(new Request(`http://test/api/health-report?id=${MACHINE}`));
    expect(res.status).toBe(401);
  });
});

describe('adversarial attacks: hostile owner', () => {
  it('detects a deleted or lowered refund entry in the ledger', async () => {
    const world = createWorld();
    for (let i = 0; i < 3; i += 1) {
      const s = await world.pay();
      await world.report(s, 1, [...minutes(20, RUNNING), ...minutes(12, IDLE)]);
    }
    const rows = (await world.store.list(LEDGER_KEY)).map((r) => JSON.parse(r) as LedgerEntry);
    expect(await findBrokenEntry(rows)).toBeNull();
    // Owner deletes middle refunded entry
    expect(await findBrokenEntry([rows[0]!, rows[2]!])).toBe(1);
    // Owner lowers first refund by ₹1.00
    const tampered = {
      ...rows[0]!,
      record: { ...rows[0]!.record, refundPaise: rows[0]!.record.refundPaise - 100 },
    };
    expect(await findBrokenEntry([tampered, rows[1]!, rows[2]!])).toBe(0);
  });

  it('catches a full ledger rewrite with recalculated valid hashes via an earlier resident receipt', async () => {
    const world = createWorld();
    const s1 = await world.pay();
    await world.report(s1, 1, [...minutes(20, RUNNING), ...minutes(12, IDLE)]);
    const settled1 = await world.backend.getSession(s1.id);
    expect(settled1.ledgerIndex).toBe(0);
    expect(settled1.ledgerHash).toMatch(/^[0-9a-f]{64}$/);

    // Before rewrite, resident receipt checks out
    const before = await verifyLedgerReceipt(world.store, {
      sessionId: settled1.id,
      index: settled1.ledgerIndex ?? null,
      hash: settled1.ledgerHash ?? null,
    });
    expect(before.valid).toBe(true);

    // Hostile owner rewrites the ENTIRE ledger with a fresh, internally valid hash chain!
    const orig = JSON.parse((await world.store.list(LEDGER_KEY))[0]!) as LedgerEntry;
    const rewritten = await chainRecord(undefined, { ...orig.record, refundPaise: 0 });
    world.store.replaceListItem(LEDGER_KEY, 0, JSON.stringify(rewritten));
    expect((await world.backend.getLedger()).brokenAt).toBeNull();

    // Earlier resident receipt catches the full rewrite!
    const after = await verifyLedgerReceipt(world.store, {
      sessionId: settled1.id,
      index: settled1.ledgerIndex ?? null,
      hash: settled1.ledgerHash ?? null,
    });
    expect(after.valid).toBe(false);
    expect(after.actualHash).toBe(rewritten.hash);
  });

  it('clamps an unlock overload limit to the hard-coded absolute maximum current', async () => {
    const world = createWorld();
    const s = await world.pay();
    const run = await world.report(s, 1, [METER.absoluteMaxMilliamps]);
    expect(run).toBe(false);
    expect((await world.backend.getSession(s.id)).endReason).toBe('overload');
  });
});

describe('adversarial attacks: hostile network', () => {
  it('rejects tampered unlock limits, replayed batches, and out-of-order batches', async () => {
    const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
    const challenge = { machineId: MACHINE, nonce: 'net-nonce-1' };
    const signed = await signUnlock(boxKey, challenge, {
      sessionId: 's1',
      minutes: 40,
      fromSeq: 1,
      runMinMa: 500,
      overloadMa: 6000,
      idleLimitMin: 12,
      maxTotalIdleMin: 16,
    });
    // MITM tampers with overloadMa in transit
    expect(await verifyUnlock(boxKey, challenge, { ...signed, overloadMa: 50_000 })).toBe(false);

    const api = createApi({ MIN_SAMPLE_MS: '0' }, noFetch);
    const backend = createApiBackend((p, i) => api(new Request(`http://test${p}`, i)));
    const order = await backend.createOrder(MACHINE);
    const paid = await backend.confirmPayment(await backend.simulatePayment(order.orderId));

    // MITM delivers seq 2 before seq 1 -> 409
    const seq2 = await signReport(boxKey, {
      machineId: MACHINE,
      sessionId: paid.id,
      seq: 2,
      samples: minutes(4, RUNNING),
    });
    await expect(backend.report(seq2)).rejects.toThrow('HTTP 409');

    // MITM replays seq 1 twice -> minutes counted once
    const seq1 = await signReport(boxKey, {
      machineId: MACHINE,
      sessionId: paid.id,
      seq: 1,
      samples: minutes(4, RUNNING),
    });
    expect(await backend.report(seq1)).toEqual({ run: true, deliveredMinutes: 4 });
    expect(await backend.report(seq1)).toEqual({ run: true, deliveredMinutes: 4 });
  });

  it('verifies a saved resident receipt even after the 7-day session record is gone', async () => {
    const world = createWorld();
    const paid = await world.pay();
    const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
    await world.backend.report(
      await signReport(boxKey, {
        machineId: MACHINE,
        sessionId: paid.id,
        seq: 1,
        samples: minutes(40, RUNNING),
      }),
    );
    const settled = await world.backend.getSession(paid.id);
    await world.store.remove(`session:${paid.id}`);
    const check = await verifyLedgerReceipt(world.store, {
      sessionId: paid.id,
      index: null,
      hash: settled.ledgerHash ?? null,
    });
    expect(check).toMatchObject({ valid: true, ledgerIndex: 0, actualHash: settled.ledgerHash });

    const api = createApi({}, noFetch);
    const missingNoHash = await api(new Request('http://localhost/api/receipt?id=missing'));
    expect(missingNoHash.status).toBe(404);
    const missingWithHash = await api(
      new Request(`http://localhost/api/receipt?id=missing&hash=${'a'.repeat(64)}`),
    );
    expect(missingWithHash.status).toBe(200);
    expect(await missingWithHash.json()).toMatchObject({ valid: false, ledgerIndex: null });
  });

  it('does not brick a machine if its session key expires before the machine pointer', async () => {
    const world = createWorld();
    await world.store.set(`machine:${MACHINE}`, 'evicted-session-id');
    expect(await world.backend.getMachineSession(MACHINE)).toBeNull();
    expect((await world.poll(MACHINE, 'n-after-evict')).unlock).toBeNull();
  });

  it('bounds free power and refunds unproven minutes if Wi-Fi or power is cut during the 90 s window', async () => {
    let now = 10_000;
    const world = createWorld();
    const { TIMEOUT } = await import('../../src/config');
    const { applySilence } = await import('../../src/core/session');
    const { WasherTwin } = await import('../../src/device/twin');
    const paid = await world.pay();
    const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
    const poll = await world.poll(MACHINE, 'n-wifi');
    expect(poll.unlock).not.toBeNull();
    // Deliver 8 minutes, then cut Wi-Fi so reports fail
    await world.backend.report(
      await signReport(boxKey, {
        machineId: MACHINE,
        sessionId: paid.id,
        seq: 1,
        samples: minutes(8, RUNNING),
      }),
    );
    const running = await world.backend.getSession(paid.id);
    // Box cuts relay at deviceAckLimitMs (75 s), strictly before server settles at heartbeatMs (90 s)
    let failReports = false;
    const twin = new WasherTwin({
      machineId: MACHINE,
      deviceKey: boxKey,
      link: {
        poll: () => Promise.resolve({ unlock: poll.unlock }),
        report: () =>
          failReports
            ? Promise.reject(new Error('network down'))
            : Promise.resolve({ run: true, deliveredMinutes: 8 }),
      },
      newNonce: () => 'n-wifi',
      random: () => 0.5,
      onEvent: () => {
        return;
      },
      now: () => now,
      ackLimitMs: TIMEOUT.deviceAckLimitMs,
    });
    await twin.tick();
    await twin.tick();
    expect(twin.state.isRelayOn).toBe(true);
    failReports = true;
    now += TIMEOUT.deviceAckLimitMs;
    for (let i = 0; i < 4; i += 1) await twin.tick();
    expect(twin.state.isRelayOn).toBe(false);
    // Server settles after heartbeatMs (90 s) on only the 8 proven minutes
    const ended = applySilence(running, running.lastSeenAt + TIMEOUT.heartbeatMs + 1, TIMEOUT);
    expect(ended).toMatchObject({
      status: 'ended',
      endReason: 'device-lost',
      deliveredMinutes: 8,
    });
  });
});

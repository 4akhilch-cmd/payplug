import { describe, expect, it } from 'vitest';
import { createApi } from '../../api/[action]';
import { DEMO_DEVICE_KEY, METER } from '../../src/config';
import { findBrokenEntry, type LedgerEntry } from '../../src/core/ledger';
import {
  deriveBoxKey,
  signPoll,
  signReport,
  signUnlock,
  verifyUnlock,
} from '../../src/core/protocol';
import { createApiBackend } from '../../src/lib/api-client';
import type { FetchLike } from '../../src/lib/fetch-like';
import { LEDGER_KEY } from '../../src/service/ledger';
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
      await world.report(s, 1, [...minutes(20, RUNNING), ...minutes(5, IDLE)]);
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
});

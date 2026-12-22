import { describe, expect, it } from 'vitest';
import { constantTimeEqual, hmacHex, sha256Hex } from '../../src/core/crypto';
import {
  chainRecord,
  findBrokenEntry,
  type LedgerEntry,
  type LedgerRecord,
} from '../../src/core/ledger';
import {
  signPoll,
  signReport,
  signUnlock,
  verifyPoll,
  verifyReport,
  verifyUnlock,
} from '../../src/core/protocol';
import { applyReadings, createSession, markPaid, type Session } from '../../src/core/session';
import { formatRupees, settle } from '../../src/core/settlement';
import { IDLE, JAM, minutes, RUNNING } from './helpers';

const KEY = 'device-key';
const challenge = { machineId: 'WASHER-01', nonce: 'nonce-1' };

function paidSession(): Session {
  const session = createSession({
    id: 's1',
    machineId: 'WASHER-01',
    orderId: 'o1',
    paidPaise: 2000,
    boughtMinutes: 40,
    createdAt: 0,
  });
  return markPaid(session, 'p1', 0);
}

describe('crypto', () => {
  it('matches published SHA-256 and HMAC test vectors', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(await hmacHex('key', 'The quick brown fox jumps over the lazy dog')).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
  });

  it('compares strings of any length', () => {
    expect(constantTimeEqual('ab', 'ab')).toBe(true);
    expect(constantTimeEqual('ab', 'ac')).toBe(false);
    expect(constantTimeEqual('ab', 'abc')).toBe(false);
  });
});

describe('protocol', () => {
  const unlock = { sessionId: 's1', minutes: 40, fromSeq: 1, runMinMa: 500, overloadMa: 6000 };

  it('signs exactly the strings the firmware builds', async () => {
    const poll = await signPoll(KEY, challenge);
    expect(poll.signature).toBe(await hmacHex(KEY, 'poll|WASHER-01|nonce-1'));
    expect(await verifyPoll(KEY, poll)).toBe(true);
    expect(await verifyPoll('other', poll)).toBe(false);
    const signed = await signUnlock(KEY, challenge, unlock);
    expect(signed.signature).toBe(await hmacHex(KEY, 'unlock|WASHER-01|nonce-1|s1|40|1|500|6000'));
    const report = await signReport(KEY, {
      machineId: 'WASHER-01',
      sessionId: 's1',
      seq: 3,
      samples: [10, 20],
    });
    expect(report.signature).toBe(await hmacHex(KEY, 'report|WASHER-01|s1|3|10,20'));
  });

  it('rejects an unlock for another challenge, more minutes or another key', async () => {
    const signed = await signUnlock(KEY, challenge, unlock);
    expect(await verifyUnlock(KEY, challenge, signed)).toBe(true);
    expect(await verifyUnlock(KEY, { ...challenge, nonce: 'nonce-2' }, signed)).toBe(false);
    expect(await verifyUnlock(KEY, challenge, { ...signed, minutes: 400 })).toBe(false);
    expect(await verifyUnlock('other', challenge, signed)).toBe(false);
  });

  it('rejects a report whose readings were changed', async () => {
    const body = { machineId: 'WASHER-01', sessionId: 's1', seq: 1, samples: [0] };
    const report = await signReport(KEY, body);
    expect(await verifyReport(KEY, report)).toBe(true);
    expect(await verifyReport(KEY, { ...report, samples: [2000] })).toBe(false);
  });
});

describe('settlement', () => {
  it.each([
    [40, 0],
    [32, 400],
    [20, 1000],
    [0, 2000],
    [39, 0], // 50 paise is under the gateway's minimum refund
    [38, 100],
  ])('after %i of 40 minutes refunds %i paise', (deliveredMinutes, refundPaise) => {
    const split = settle({ paidPaise: 2000, boughtMinutes: 40, deliveredMinutes });
    expect(split).toEqual({ refundPaise, keptPaise: 2000 - refundPaise });
  });

  it('never creates or loses money, for any price and delivery', () => {
    for (let paidPaise = 100; paidPaise <= 5000; paidPaise += 37) {
      for (let deliveredMinutes = -2; deliveredMinutes <= 47; deliveredMinutes += 1) {
        const split = settle({ paidPaise, boughtMinutes: 45, deliveredMinutes });
        expect(split.keptPaise + split.refundPaise).toBe(paidPaise);
        expect(split.refundPaise).toBeGreaterThanOrEqual(0);
        expect(split.keptPaise).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(split.refundPaise)).toBe(true);
      }
    }
  });

  it('formats paise as rupees', () => {
    expect(formatRupees(400)).toBe('₹4.00');
  });
});

describe('session', () => {
  const read = (session: Session, seq: number, samples: number[]): Session =>
    applyReadings(session, { seq, samples }, 5);

  it('completes after the bought minutes and ignores later readings', () => {
    const done = read(paidSession(), 1, minutes(45, RUNNING));
    expect(done).toMatchObject({ status: 'ended', endReason: 'completed', deliveredMinutes: 40 });
    expect(read(done, 2, [RUNNING])).toBe(done);
  });

  it('ignores a repeated batch', () => {
    const once = read(paidSession(), 1, [RUNNING, RUNNING]);
    expect(read(once, 1, [RUNNING, RUNNING])).toBe(once);
  });

  it('forgives a short pause but stops after five idle minutes', () => {
    const paused = read(paidSession(), 1, [RUNNING, ...minutes(4, IDLE), RUNNING]);
    expect(paused).toMatchObject({ status: 'running', idleMinutes: 0, deliveredMinutes: 2 });
    const stopped = read(paused, 2, minutes(5, IDLE));
    expect(stopped).toMatchObject({ endReason: 'machine-stopped', deliveredMinutes: 2 });
  });

  it('tells a machine that never ran from one that stopped', () => {
    expect(read(paidSession(), 1, minutes(5, IDLE)).endReason).toBe('never-started');
  });

  it('ends at once on overload and does not charge for that minute', () => {
    const jammed = read(paidSession(), 1, [RUNNING, JAM, RUNNING]);
    expect(jammed).toMatchObject({ endReason: 'overload', deliveredMinutes: 1 });
  });
});

describe('ledger', () => {
  const record = (sessionId: string): LedgerRecord => ({
    sessionId,
    machineId: 'WASHER-01',
    boughtMinutes: 40,
    deliveredMinutes: 32,
    paidPaise: 2000,
    refundPaise: 400,
    endReason: 'machine-stopped',
    settledAt: 1,
  });

  it('finds the exact entry that was edited, removed or reordered', async () => {
    const entries: LedgerEntry[] = [];
    for (const id of ['a', 'b', 'c']) {
      entries.push(await chainRecord(entries.at(-1), record(id)));
    }
    expect(await findBrokenEntry([])).toBeNull();
    expect(await findBrokenEntry(entries)).toBeNull();
    const [a, b, c] = entries as [LedgerEntry, LedgerEntry, LedgerEntry];
    const edited = { ...b, record: { ...b.record, refundPaise: 0 } };
    expect(await findBrokenEntry([a, edited, c])).toBe(1);
    expect(await findBrokenEntry([a, c])).toBe(1);
    expect(await findBrokenEntry([b, a, c])).toBe(0);
  });
});

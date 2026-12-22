import { describe, expect, it } from 'vitest';
import type { FetchLike } from '../../src/lib/fetch-like';
import { parseRazorpayCheckArgs, runRazorpayCheck } from '../../src/lib/razorpay-check';

function jsonReply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function fakeRazorpayServer(duplicateRefund = false): {
  readonly fetchFn: FetchLike;
  readonly refundHeaders: string[];
} {
  const orders = new Map<string, { id: string; amount: number; currency: string }>();
  const refundsByKey = new Map<string, { id: string; amount: number }>();
  const allRefunds: { id: string; amount: number }[] = [];
  const refundHeaders: string[] = [];

  const fetchFn: FetchLike = (url, init) => {
    const method = init?.method ?? 'GET';
    const rawBody = typeof init?.body === 'string' ? init.body : '{}';
    if (method === 'POST' && url.endsWith('/orders')) {
      const body = JSON.parse(rawBody) as { amount: number; currency: string };
      const order = { id: 'order_test_1', amount: body.amount, currency: body.currency };
      orders.set(order.id, order);
      return Promise.resolve(jsonReply(order));
    }
    if (method === 'GET' && url.includes('/orders/')) {
      const id = url.split('/orders/')[1] ?? '';
      const order = orders.get(id);
      return Promise.resolve(order ? jsonReply(order) : jsonReply({ error: 'missing' }, 404));
    }
    if (method === 'POST' && url.endsWith('/refund')) {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const idem = headers['X-Refund-Idempotency'] ?? '';
      refundHeaders.push(idem);
      const body = JSON.parse(rawBody) as { amount: number };
      const existing = refundsByKey.get(idem);
      if (existing && !duplicateRefund) return Promise.resolve(jsonReply(existing));
      const created = { id: `rfnd_${String(allRefunds.length + 1)}`, amount: body.amount };
      refundsByKey.set(idem, created);
      allRefunds.push(created);
      return Promise.resolve(jsonReply(created));
    }
    if (method === 'GET' && url.endsWith('/refunds')) {
      return Promise.resolve(jsonReply({ items: allRefunds }));
    }
    return Promise.resolve(jsonReply({ error: 'unexpected' }, 404));
  };
  return { fetchFn, refundHeaders };
}

describe('razorpay-check', () => {
  it('refuses live keys and missing credentials without leaking secrets', async () => {
    const secret = 'super-secret-value-123';
    const { fetchFn } = fakeRazorpayServer();
    const live = await runRazorpayCheck({
      keyId: 'rzp_live_abc',
      keySecret: secret,
      fetchFn,
    });
    expect(live.ok).toBe(false);
    expect(live.summary).toContain('rzp_test_');
    expect(live.summary).not.toContain(secret);

    const missing = await runRazorpayCheck({ keyId: '', keySecret: '', fetchFn });
    expect(missing.ok).toBe(false);
  });

  it('creates a ₹20 test order and reads it back', async () => {
    const { fetchFn } = fakeRazorpayServer();
    const result = await runRazorpayCheck({
      keyId: 'rzp_test_123',
      keySecret: 'secret_abc',
      fetchFn,
    });
    expect(result).toMatchObject({ ok: true, orderId: 'order_test_1' });
    expect(result.summary).toContain('PASS');
    expect(result.summary).not.toContain('secret_abc');
  });

  it('refunds a test payment twice with the same idempotency key and confirms one refund', async () => {
    const { fetchFn, refundHeaders } = fakeRazorpayServer();
    const result = await runRazorpayCheck({
      keyId: 'rzp_test_123',
      keySecret: 'secret_abc',
      paymentId: 'pay_test_99',
      refundPaise: 400,
      fetchFn,
    });
    expect(result).toMatchObject({ ok: true, orderId: 'order_test_1', refundCount: 1 });
    expect(refundHeaders).toHaveLength(2);
    expect(refundHeaders[0]).toBe(refundHeaders[1]);
  });

  it('fails if the server creates two refunds for the same idempotency key', async () => {
    const { fetchFn } = fakeRazorpayServer(true);
    const result = await runRazorpayCheck({
      keyId: 'rzp_test_123',
      keySecret: 'secret_abc',
      paymentId: 'pay_test_99',
      refundPaise: 400,
      fetchFn,
    });
    expect(result.ok).toBe(false);
    expect(result.summary).toContain('FAIL');
  });

  it('fails cleanly when Razorpay returns an HTTP error, mismatched order, or tiny refund', async () => {
    const failingFetch: FetchLike = () => Promise.resolve(jsonReply({ error: 'bad' }, 401));
    const result = await runRazorpayCheck({
      keyId: 'rzp_test_123',
      keySecret: 'secret_abc',
      fetchFn: failingFetch,
    });
    expect(result.ok).toBe(false);
    expect(result.summary).not.toContain('secret_abc');

    const { fetchFn } = fakeRazorpayServer();
    const tiny = await runRazorpayCheck({
      keyId: 'rzp_test_123',
      keySecret: 'secret_abc',
      paymentId: 'pay_test_99',
      refundPaise: 50,
      fetchFn,
    });
    expect(tiny.ok).toBe(false);
    expect(tiny.summary).toContain('100 paise');

    const defaulted = await runRazorpayCheck({
      keyId: 'rzp_test_123',
      keySecret: 'secret_abc',
      paymentId: 'pay_test_100',
      fetchFn,
    });
    expect(defaulted).toMatchObject({ ok: true, refundCount: 1 });

    const badReadBack: FetchLike = (_url, init) => {
      if (init?.method === 'POST')
        return Promise.resolve(jsonReply({ id: 'o1', amount: 2000, currency: 'INR' }));
      return Promise.resolve(jsonReply({ id: 'o1', amount: 9999, currency: 'INR' }));
    };
    const mismatch = await runRazorpayCheck({
      keyId: 'rzp_test_123',
      keySecret: 'secret_abc',
      fetchFn: badReadBack,
    });
    expect(mismatch.ok).toBe(false);
  });

  it('parses CLI flags for payment and refund amount', () => {
    expect(parseRazorpayCheckArgs([])).toEqual({});
    expect(parseRazorpayCheckArgs(['--refund-paise', 'nope'])).toEqual({});
    expect(parseRazorpayCheckArgs(['--payment', 'pay_1', '--refund-paise', '400'])).toEqual({
      paymentId: 'pay_1',
      refundPaise: 400,
    });
  });
});

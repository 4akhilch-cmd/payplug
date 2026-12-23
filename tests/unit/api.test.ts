import { describe, expect, it, vi } from 'vitest';
import { createApi } from '../../api/[action]';
import { DEMO_DEVICE_KEY } from '../../src/config';
import { hmacHex } from '../../src/core/crypto';
import { deriveBoxKey, signPoll, signReport } from '../../src/core/protocol';
import { createApiBackend } from '../../src/lib/api-client';
import type { FetchLike } from '../../src/lib/fetch-like';
import { createRouter, get, type WebHandler } from '../../src/lib/http';
import { SlidingWindowRateLimiter } from '../../src/lib/ratelimit';
import { sessionQuerySchema } from '../../src/lib/schemas';
import { createServerDeps } from '../../src/lib/server-deps';
import { createUpstashStore } from '../../src/lib/upstash-store';
import { FULL_WASH, JAM, MACHINE, minutes } from './helpers';

const noFetch: FetchLike = () => Promise.reject(new Error('no network'));
const RAZORPAY = {
  RAZORPAY_KEY_ID: 'rzp_test_abc',
  RAZORPAY_KEY_SECRET: 'secret',
  RAZORPAY_WEBHOOK_SECRET: 'hook',
};

/** Lets the browser client call the API handler directly. */
function direct(api: WebHandler): FetchLike {
  return (path, init) => api(new Request(`http://test${path}`, init));
}

function postTo(path: string, body: string, headers: Record<string, string> = {}): Request {
  return new Request(`http://test/api/${path}`, { method: 'POST', body, headers });
}

describe('API in sandbox mode', () => {
  it('runs a whole wash over HTTP', async () => {
    const api = createApi({ MIN_SAMPLE_MS: '0' }, noFetch);
    const backend = createApiBackend(direct(api));
    expect(await backend.getMachineSession(MACHINE)).toBeNull();
    const order = await backend.createOrder(MACHINE);
    expect(order).toMatchObject({ gateway: 'sandbox', amountPaise: 2000 });
    const session = await backend.confirmPayment(await backend.simulatePayment(order.orderId));
    expect((await backend.getMachineSession(MACHINE))?.id).toBe(session.id);
    const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
    const { unlock } = await backend.poll(
      await signPoll(boxKey, { machineId: MACHINE, nonce: 'nonce-1' }),
    );
    expect(unlock?.sessionId).toBe(session.id);
    const report = await signReport(boxKey, {
      machineId: MACHINE,
      sessionId: session.id,
      seq: 1,
      samples: FULL_WASH,
    });
    expect(await backend.report(report)).toEqual({ run: false, deliveredMinutes: 40 });
    expect((await backend.getSession(session.id)).status).toBe('settled');
    const receiptRes = await api(new Request(`http://test/api/receipt?id=${session.id}`));
    expect(receiptRes.status).toBe(200);
    expect(await receiptRes.json()).toMatchObject({
      sessionId: session.id,
      valid: true,
      ledgerIndex: 0,
    });
    expect(await backend.getMachineSession(MACHINE)).toBeNull();
    expect((await backend.getLedger()).entries).toHaveLength(1);
    await expect(backend.getSession('missing')).rejects.toThrow('HTTP 404');
  });

  it('guards /api/health-report with OWNER_TOKEN and reports drift and repeated early stops', async () => {
    const api = createApi({ MIN_SAMPLE_MS: '0', OWNER_TOKEN: 'owner-secret' }, noFetch);
    const backend = createApiBackend(direct(api));
    expect((await api(new Request(`http://test/api/health-report?id=${MACHINE}`))).status).toBe(
      401,
    );
    expect(
      (
        await api(
          new Request(`http://test/api/health-report?id=${MACHINE}`, {
            headers: { 'x-owner-token': 'wrong' },
          }),
        )
      ).status,
    ).toBe(401);

    const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
    const runs = [
      minutes(40, 1800),
      [...minutes(20, 2600), ...minutes(12, 0)],
      [...minutes(18, 2700), JAM],
      [...minutes(16, 2800), ...minutes(12, 0)],
    ];
    for (const samples of runs) {
      const order = await backend.createOrder(MACHINE);
      const session = await backend.confirmPayment(await backend.simulatePayment(order.orderId));
      await backend.report(
        await signReport(boxKey, { machineId: MACHINE, sessionId: session.id, seq: 1, samples }),
      );
    }

    const res = await api(
      new Request(`http://test/api/health-report?id=${MACHINE}`, {
        headers: { authorization: 'Bearer owner-secret' },
      }),
    );
    expect(res.status).toBe(200);
    const report = (await res.json()) as {
      washes: number;
      deliveredMinutes: number;
      refundedMinutes: number;
      warnings: string[];
      refundsByCause: Record<string, number>;
    };
    expect(report.washes).toBe(4);
    expect(report.deliveredMinutes).toBe(94);
    expect(report.refundedMinutes).toBe(66);
    expect(report.refundsByCause['overload']).toBeGreaterThan(0);
    expect(report.refundsByCause['machine-stopped']).toBeGreaterThan(0);
    expect(report.warnings.some((w) => w.includes('drifted'))).toBe(true);
    expect(report.warnings.some((w) => w.includes('Cut short repeatedly'))).toBe(true);
  });

  it('rejects readings claimed faster than wall-clock time allows', async () => {
    const backend = createApiBackend(direct(createApi({}, noFetch)));
    const order = await backend.createOrder(MACHINE);
    const session = await backend.confirmPayment(await backend.simulatePayment(order.orderId));
    const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
    const report = await signReport(boxKey, {
      machineId: MACHINE,
      sessionId: session.id,
      seq: 1,
      samples: FULL_WASH,
    });
    await expect(backend.report(report)).rejects.toThrow('HTTP 400');
  });

  it('reports what it runs on without revealing keys', async () => {
    const api = createApi({}, noFetch);
    const answer = await api(new Request('http://test/api/health'));
    expect(await answer.json()).toEqual({ ok: true, gateway: 'sandbox', persistent: false });
    expect(await createApiBackend(direct(api)).getHealth()).toEqual({
      ok: true,
      gateway: 'sandbox',
      persistent: false,
    });
  });

  it('refuses bad requests with the right status', async () => {
    const api = createApi({}, noFetch);
    const status = async (request: Request): Promise<number> => (await api(request)).status;
    expect(await status(postTo('nothing', '{}'))).toBe(404);
    expect(await status(postTo('constructor', '{}'))).toBe(404);
    expect(await status(new Request('http://test/api/orders'))).toBe(405);
    expect(await status(postTo('orders', '{oops'))).toBe(400);
    expect(await status(postTo('orders', '{"machineId":"W-01","price":1}'))).toBe(400);
    expect(await status(postTo('orders', 'x'.repeat(17_000)))).toBe(413);
    expect(await status(postTo('orders', '{}', { 'content-length': '99999' }))).toBe(413);
    expect(await status(postTo('webhook', '{}'))).toBe(401);
  });

  it('hides unexpected errors', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const api = createRouter({
      session: get(sessionQuerySchema, () => Promise.reject(new Error('secret detail'))),
    });
    const answer = await api(new Request('http://test/api/session?id=abcd'));
    expect(answer.status).toBe(500);
    expect(await answer.text()).not.toContain('secret');
    expect(log).toHaveBeenCalledOnce();
  });
});

describe('rate limiting', () => {
  it('answers 429 per client and recovers after the window', async () => {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter({
      maxRequests: 1,
      windowMs: 1000,
      now: () => now,
    });
    const api = createRouter({}, limiter);
    const from = (headers: Record<string, string>): Promise<Response> =>
      api(new Request('http://test/api/x', { headers }));
    expect((await from({ 'x-forwarded-for': '1.1.1.1, 9.9.9.9' })).status).toBe(404);
    const blocked = await from({ 'x-forwarded-for': '1.1.1.1' });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('1');
    expect((await from({ 'x-real-ip': '2.2.2.2' })).status).toBe(404);
    now = 1001;
    expect((await from({ 'x-forwarded-for': '1.1.1.1' })).status).toBe(404);
  });

  it('forgets the oldest clients instead of growing without limit', () => {
    let now = 0;
    const limiter = new SlidingWindowRateLimiter({
      maxTrackedIps: 2,
      maxRequests: 1,
      now: () => now,
    });
    ['a', 'b', 'c'].forEach((ip) => limiter.check(ip));
    expect(limiter.check('a').allowed).toBe(true);
    now = 120_000;
    limiter.check('d');
    expect(limiter.check('c').allowed).toBe(true);
    limiter.clear();
    expect(limiter.check('c').allowed).toBe(true);
  });
});

describe('Razorpay', () => {
  const fakeRazorpay = (): { fetchFn: FetchLike; calls: [string, RequestInit | undefined][] } => {
    const calls: [string, RequestInit | undefined][] = [];
    let count = 0;
    return {
      calls,
      fetchFn: (url, init) => {
        calls.push([url, init]);
        count += 1;
        return Promise.resolve(Response.json({ id: `rzp_${String(count)}` }));
      },
    };
  };

  it('takes a payment by webhook once and refunds with an idempotency key', async () => {
    const { calls, fetchFn } = fakeRazorpay();
    const api = createApi(RAZORPAY, fetchFn);
    const backend = createApiBackend(direct(api));
    const order = await backend.createOrder(MACHINE);
    expect(order).toMatchObject({ orderId: 'rzp_1', keyId: 'rzp_test_abc', gateway: 'razorpay' });
    await expect(backend.simulatePayment(order.orderId)).rejects.toThrow('HTTP 404');

    const event = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_1', order_id: 'rzp_1' } } },
    });
    const headers = { 'x-razorpay-signature': await hmacHex('hook', event) };
    for (let delivery = 0; delivery < 2; delivery += 1) {
      expect((await api(postTo('webhook', event, headers))).status).toBe(200);
    }
    const other = '{"event":"order.paid"}';
    const signed = { 'x-razorpay-signature': await hmacHex('hook', other) };
    expect((await api(postTo('webhook', other, signed))).status).toBe(200);
    expect((await api(postTo('webhook', other, headers))).status).toBe(401);

    const underpaid = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_low', order_id: 'rzp_1', amount: 100 } } },
    });
    const underpaidSig = { 'x-razorpay-signature': await hmacHex('hook', underpaid) };
    expect((await api(postTo('webhook', underpaid, underpaidSig))).status).toBe(400);

    const badJson = '{not-json';
    const badJsonSig = { 'x-razorpay-signature': await hmacHex('hook', badJson) };
    expect((await api(postTo('webhook', badJson, badJsonSig))).status).toBe(200);

    const boxKey = await deriveBoxKey(DEMO_DEVICE_KEY, MACHINE);
    const report = await signReport(boxKey, {
      machineId: MACHINE,
      sessionId: order.sessionId,
      seq: 1,
      samples: [JAM],
    });
    await backend.report(report);
    expect(calls).toHaveLength(2);
    const [url, init] = calls[1]!;
    expect(url).toBe('https://api.razorpay.com/v1/payments/pay_1/refund');
    expect(init?.body).toBe('{"amount":2000,"speed":"normal"}');
    expect(init?.headers).toMatchObject({
      'X-Refund-Idempotency': `refund-${order.sessionId}`,
      Authorization: `Basic ${btoa('rzp_test_abc:secret')}`,
    });

    // Real Razorpay refund starts pending, then transitions via refund.processed / refund.failed webhooks
    expect((await backend.getSession(order.sessionId)).refundStatus).toBe('pending');
    const processed = JSON.stringify({
      event: 'refund.processed',
      payload: { refund: { entity: { id: 'rzp_2' } } },
    });
    expect(
      (
        await api(
          postTo('webhook', processed, {
            'x-razorpay-signature': await hmacHex('hook', processed),
          }),
        )
      ).status,
    ).toBe(200);
    expect((await backend.getSession(order.sessionId)).refundStatus).toBe('processed');

    const failed = JSON.stringify({
      event: 'refund.failed',
      payload: { refund: { entity: { id: 'rzp_2' } } },
    });
    expect(
      (
        await api(
          postTo('webhook', failed, { 'x-razorpay-signature': await hmacHex('hook', failed) }),
        )
      ).status,
    ).toBe(200);
    // Final state monotonicity: late refund.failed must not overwrite processed
    expect((await backend.getSession(order.sessionId)).refundStatus).toBe('processed');

    // Early webhook arriving before settle finishes is remembered and applied on settle
    const earlyFail = JSON.stringify({
      event: 'refund.failed',
      payload: { refund: { entity: { id: 'rzp_4' } } },
    });
    expect(
      (
        await api(
          postTo('webhook', earlyFail, {
            'x-razorpay-signature': await hmacHex('hook', earlyFail),
          }),
        )
      ).status,
    ).toBe(200);
    const order2 = await backend.createOrder(MACHINE);
    const cap2 = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_2', order_id: 'rzp_3' } } },
    });
    expect(
      (await api(postTo('webhook', cap2, { 'x-razorpay-signature': await hmacHex('hook', cap2) })))
        .status,
    ).toBe(200);
    await backend.report(
      await signReport(boxKey, {
        machineId: MACHINE,
        sessionId: order2.sessionId,
        seq: 1,
        samples: [JAM],
      }),
    );
    expect((await backend.getSession(order2.sessionId)).refundStatus).toBe('failed');

    // Expired/missing wash for a known refund id still returns HTTP 200
    const unknownRefund = JSON.stringify({
      event: 'refund.processed',
      payload: { refund: { entity: { id: 'rfnd_unknown' } } },
    });
    expect(
      (
        await api(
          postTo('webhook', unknownRefund, {
            'x-razorpay-signature': await hmacHex('hook', unknownRefund),
          }),
        )
      ).status,
    ).toBe(200);
  });

  it('checks checkout signatures with the key secret', async () => {
    const { gateway } = createServerDeps(RAZORPAY, noFetch);
    const signature = await hmacHex('secret', 'o|p');
    expect(await gateway.verifyPayment({ orderId: 'o', paymentId: 'p', signature })).toBe(true);
    expect(await gateway.verifyPayment({ orderId: 'o', paymentId: 'q', signature })).toBe(false);
  });

  it('refuses live keys, webhooks without a secret and gateway errors', async () => {
    expect(() => createServerDeps({ ...RAZORPAY, RAZORPAY_KEY_ID: 'rzp_live_x' }, noFetch)).toThrow(
      'test keys',
    );
    const { gateway } = createServerDeps(
      { RAZORPAY_KEY_ID: 'rzp_test_a', RAZORPAY_KEY_SECRET: 'b' },
      () => Promise.resolve(new Response('', { status: 500 })),
    );
    expect(await gateway.verifyWebhook('{}', 'x')).toBe(false);
    await expect(gateway.createOrder(100, 'r')).rejects.toThrow('Razorpay HTTP 500');
  });
});

describe('Upstash store', () => {
  it('sends the right Redis commands and reads the results', async () => {
    const commands: unknown[] = [];
    const results = ['v', 'OK', 'OK', 'OK', null, 1, 1, ['a'], 'a'];
    const store = createUpstashStore({
      url: 'https://redis.test',
      token: 't',
      fetchFn: (_url, init) => {
        commands.push(JSON.parse(init?.body as string));
        return Promise.resolve(Response.json({ result: results.shift() }));
      },
    });
    expect(await store.get('k')).toBe('v');
    await store.set('k', 'v');
    await store.set('k', 'v', 5);
    expect(await store.setIfAbsent('k', 'v', 5)).toBe(true);
    expect(await store.setIfAbsent('k', 'v', 5)).toBe(false);
    await store.remove('k');
    await store.append('l', 'a');
    expect(await store.list('l')).toEqual(['a']);
    expect(await store.last('l')).toBe('a');
    expect(commands).toEqual([
      ['GET', 'k'],
      ['SET', 'k', 'v'],
      ['SET', 'k', 'v', 'EX', 5],
      ['SET', 'k', 'v', 'NX', 'EX', 5],
      ['SET', 'k', 'v', 'NX', 'EX', 5],
      ['DEL', 'k'],
      ['RPUSH', 'l', 'a'],
      ['LRANGE', 'l', 0, -1],
      ['LINDEX', 'l', -1],
    ]);
  });

  it('is used when configured (Upstash or KV aliases) and reports failures', async () => {
    const env = { UPSTASH_REDIS_REST_URL: 'https://redis.test', UPSTASH_REDIS_REST_TOKEN: 't' };
    const { store } = createServerDeps(env, () =>
      Promise.resolve(new Response('', { status: 401 })),
    );
    await expect(store.get('k')).rejects.toThrow('Upstash HTTP 401');

    const kvEnv = { KV_REST_API_URL: 'https://kv.test', KV_REST_API_TOKEN: 'kv_tok' };
    const health = await createApi(kvEnv, noFetch)(new Request('http://test/api/health'));
    expect(await health.json()).toEqual({ ok: true, gateway: 'sandbox', persistent: true });
  });
});

import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { TtlLruCache } from '../../src/lib/cache';
import {
  API_SECURITY_HEADERS,
  BodyTooLargeError,
  createGetHandler,
  createPostHandler,
  readRawBody,
  type ApiRequest,
  type ApiResponse,
} from '../../src/lib/http';
import { SlidingWindowRateLimiter } from '../../src/lib/ratelimit';

interface RecordedResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

function makeMockRes(): { res: ApiResponse; read: () => RecordedResponse } {
  const headers: Record<string, string> = {};
  let raw = '';
  const res: ApiResponse = {
    statusCode: 200,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    end(chunk) {
      raw = chunk ?? '';
    },
  };
  return {
    res,
    read: () => ({
      status: res.statusCode,
      headers,
      body: raw ? (JSON.parse(raw) as unknown) : null,
    }),
  };
}

function streamReq(chunks: (string | Uint8Array)[], method = 'POST'): ApiRequest {
  return {
    method,
    headers: { 'x-forwarded-for': '192.0.2.1' },
    [Symbol.asyncIterator]: () => {
      let i = 0;
      return {
        next: () =>
          Promise.resolve(
            i < chunks.length
              ? { value: chunks[i++]!, done: false }
              : { value: undefined, done: true },
          ),
      };
    },
  };
}

describe('lib/http readRawBody', () => {
  it('reads string, Buffer, object, stream, and empty bodies while enforcing byte cap', async () => {
    expect(await readRawBody({ headers: {}, body: '{"a":1}' }, 100)).toBe('{"a":1}');
    expect(await readRawBody({ headers: {}, body: Buffer.from('{"b":2}') }, 100)).toBe('{"b":2}');
    expect(await readRawBody({ headers: {}, body: { c: 3 } }, 100)).toBe('{"c":3}');
    expect(await readRawBody({ headers: {} }, 100)).toBe('');

    const fromStream = await readRawBody(
      streamReq(['{"x":', new TextEncoder().encode('"ok"}')]),
      100,
    );
    expect(fromStream).toBe('{"x":"ok"}');

    await expect(readRawBody({ headers: {}, body: 'x'.repeat(20) }, 10)).rejects.toThrow(
      BodyTooLargeError,
    );
    await expect(readRawBody(streamReq(['x'.repeat(8), 'y'.repeat(8)]), 10)).rejects.toThrow(
      BodyTooLargeError,
    );
  });
});

describe('lib/http createPostHandler and createGetHandler', () => {
  const schema = z.strictObject({ text: z.string().min(1) });

  it('handles 405, 429, 413, 400 JSON, 400 schema, caching, fallback, and safe 500', async () => {
    const fn = vi.fn(async (input: { text: string }) =>
      Promise.resolve({ source: 'ai' as const, echo: input.text }),
    );
    const handler = createPostHandler({
      namespace: 'test',
      schema,
      handler: fn,
      cache: new TtlLruCache<{ source: 'ai'; echo: string }>(),
      rateLimiter: new SlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      maxBodyBytes: 64,
    });

    // 405
    const r405 = makeMockRes();
    await handler({ method: 'GET', headers: {} }, r405.res);
    expect(r405.read().status).toBe(405);
    expect(r405.read().headers['allow']).toBe('POST');

    // 413
    const r413 = makeMockRes();
    await handler(
      { method: 'POST', headers: {}, body: JSON.stringify({ text: 'a'.repeat(100) }) },
      r413.res,
    );
    expect(r413.read().status).toBe(413);

    // 400 malformed JSON
    const r400Json = makeMockRes();
    await handler({ method: 'POST', headers: {}, body: '{bad' }, r400Json.res);
    expect(r400Json.read().status).toBe(400);

    // 400 schema violation (extra field rejected by .strict())
    const r400Schema = makeMockRes();
    await handler(
      { method: 'POST', headers: {}, body: JSON.stringify({ text: 'ok', extra: 1 }) },
      r400Schema.res,
    );
    expect(r400Schema.read().status).toBe(400);

    // 200 success + cache hit on second identical call
    const r200a = makeMockRes();
    await handler({ method: 'POST', headers: {}, body: { text: 'hello' } }, r200a.res);
    expect(r200a.read().status).toBe(200);
    expect(r200a.read().body).toEqual({ source: 'ai', echo: 'hello' });
    for (const [k, v] of Object.entries(API_SECURITY_HEADERS)) {
      expect(r200a.read().headers[k.toLowerCase()]).toBe(v);
    }

    const r200b = makeMockRes();
    await handler({ method: 'POST', headers: {}, body: { text: 'hello' } }, r200b.res);
    expect(r200b.read().body).toEqual({ source: 'ai', echo: 'hello' });
    expect(fn).toHaveBeenCalledTimes(1);

    // Fallback responses are not cached
    const fbFn = vi.fn(async () => Promise.resolve({ source: 'fallback' as const, echo: 'fb' }));
    const fbHandler = createPostHandler({ namespace: 'fb', schema, handler: fbFn });
    await fbHandler({ method: 'POST', headers: {}, body: { text: 'hi' } }, makeMockRes().res);
    await fbHandler({ method: 'POST', headers: {}, body: { text: 'hi' } }, makeMockRes().res);
    expect(fbFn).toHaveBeenCalledTimes(2);

    // Safe 500 leaks no stack or internal message
    const broken = createPostHandler({
      namespace: 'err',
      schema,
      handler: () => Promise.reject(new Error('SECRET_INTERNAL_STACK')),
    });
    const r500 = makeMockRes();
    await broken({ method: 'POST', headers: {}, body: { text: 'boom' } }, r500.res);
    expect(r500.read().status).toBe(500);
    expect(JSON.stringify(r500.read().body)).not.toContain('SECRET_INTERNAL_STACK');

    // Non-BodyTooLarge stream error -> safe 500
    const badStream: ApiRequest = {
      method: 'POST',
      headers: {},
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.reject(new Error('stream broke')),
      }),
    };
    const rStream500 = makeMockRes();
    await handler(badStream, rStream500.res);
    expect(rStream500.read().status).toBe(500);

    // 429 rate limit
    const tight = createPostHandler({
      namespace: 'tight',
      schema,
      handler: fn,
      rateLimiter: new SlidingWindowRateLimiter({ maxRequests: 1, windowMs: 60_000 }),
    });
    await tight({ method: 'POST', headers: {}, body: { text: '1' } }, makeMockRes().res);
    const r429 = makeMockRes();
    await tight({ method: 'POST', headers: {}, body: { text: '2' } }, r429.res);
    expect(r429.read().status).toBe(429);
    expect(Number(r429.read().headers['retry-after'])).toBeGreaterThanOrEqual(1);
  });

  it('handles GET handlers with 405, 429, 200 and safe 500', async () => {
    const okHandler = createGetHandler({
      handler: () => ({ ok: true }),
      rateLimiter: new SlidingWindowRateLimiter({ maxRequests: 1, windowMs: 60_000 }),
    });

    const r405 = makeMockRes();
    await okHandler({ method: 'POST', headers: {} }, r405.res);
    expect(r405.read().status).toBe(405);
    expect(r405.read().headers['allow']).toBe('GET');

    const r200 = makeMockRes();
    await okHandler({ method: 'GET', headers: {} }, r200.res);
    expect(r200.read().status).toBe(200);
    expect(r200.read().body).toEqual({ ok: true });

    const r429 = makeMockRes();
    await okHandler({ method: 'GET', headers: {} }, r429.res);
    expect(r429.read().status).toBe(429);

    const errHandler = createGetHandler({
      handler: () => {
        throw new Error('SECRET_GET_ERROR');
      },
    });
    const r500 = makeMockRes();
    await errHandler({ method: 'GET', headers: {} }, r500.res);
    expect(r500.read().status).toBe(500);
    expect(JSON.stringify(r500.read().body)).not.toContain('SECRET_GET_ERROR');
  });
});

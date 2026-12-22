import { describe, expect, it, vi } from 'vitest';
import { createAskHandler, type AskHandlerDeps } from '../../api/ask';
import { createHealthHandler, type HealthResponse } from '../../api/health';
import { fallbackAnswer } from '../../src/core/fallback';
import type { GeminiClient } from '../../src/lib/gemini';
import type { ApiHandler, ApiResponse } from '../../src/lib/http';
import { SlidingWindowRateLimiter } from '../../src/lib/ratelimit';
import type { AskResponse } from '../../src/lib/schemas';

async function invoke(
  handler: ApiHandler,
  method: 'GET' | 'POST',
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  let raw = '';
  const res: ApiResponse = {
    statusCode: 200,
    setHeader: () => undefined,
    end(chunk) {
      raw = chunk ?? '';
    },
  };
  await handler({ method, headers: {}, body }, res);
  return { status: res.statusCode, body: JSON.parse(raw) as unknown };
}

function fakeClient(generateJson: GeminiClient['generateJson']): GeminiClient {
  return {
    model: 'm',
    embedModel: 'e',
    generateJson,
    generateGroundedSearch: vi.fn(),
    embedTexts: vi.fn(),
  };
}

function askWith(getClient: AskHandlerDeps['getClient']): ApiHandler {
  return createAskHandler({ getClient, rateLimiter: new SlidingWindowRateLimiter() });
}

describe('core/fallback', () => {
  it('counts words with correct plural', () => {
    expect(fallbackAnswer('hi')).toContain('1 word;');
    expect(fallbackAnswer(' a  b ')).toContain('2 words');
  });
});

describe('api/health', () => {
  it('never exposes the key', async () => {
    const handler = createHealthHandler({ env: { GEMINI_API_KEY: 'secret-key' } });
    const res = await invoke(handler, 'GET');
    expect(res.status).toBe(200);
    expect((res.body as HealthResponse).aiConfigured).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('secret-key');
  });
});

describe('api/ask', () => {
  it('returns the sanitised AI answer', async () => {
    const gen = vi.fn().mockResolvedValue({ answer: '<b>Hello</b> there' });
    const res = await invoke(
      askWith(() => fakeClient(gen)),
      'POST',
      { question: 'Hi?' },
    );
    expect(res.status).toBe(200);
    expect(res.body as AskResponse).toEqual({ source: 'ai', answer: 'Hello there' });
  });

  it('falls back with no key, on errors and on empty output', async () => {
    const noKey = await invoke(
      askWith(() => null),
      'POST',
      { question: 'Hi?' },
    );
    expect((noKey.body as AskResponse).source).toBe('fallback');
    const boom = fakeClient(vi.fn().mockRejectedValue(new Error('boom')));
    const err = await invoke(
      askWith(() => boom),
      'POST',
      { question: 'Hi?' },
    );
    expect((err.body as AskResponse).source).toBe('fallback');
    const empty = fakeClient(vi.fn().mockResolvedValue({ answer: '<i></i>' }));
    const blank = await invoke(
      askWith(() => empty),
      'POST',
      { question: 'Hi?' },
    );
    expect((blank.body as AskResponse).source).toBe('fallback');
  });

  it('rejects bad input with 400', async () => {
    const res = await invoke(
      askWith(() => null),
      'POST',
      { question: '', extra: 1 },
    );
    expect(res.status).toBe(400);
  });
});

describe('api defaults and cache', () => {
  it('ask works with default deps (no key -> fallback) and serves repeats from cache', async () => {
    const { TtlLruCache } = await import('../../src/lib/cache');
    const gen = vi.fn().mockResolvedValue({ answer: 'Cached' });
    const handler = createAskHandler({
      getClient: () => fakeClient(gen),
      cache: new TtlLruCache<AskResponse>(),
      rateLimiter: new SlidingWindowRateLimiter(),
    });
    await invoke(handler, 'POST', { question: 'Same?' });
    await invoke(handler, 'POST', { question: 'Same?' });
    expect(gen).toHaveBeenCalledTimes(1);
    const prev = process.env['GEMINI_API_KEY'];
    delete process.env['GEMINI_API_KEY'];
    const res = await invoke(createAskHandler(), 'POST', { question: 'Hi?' });
    expect((res.body as AskResponse).source).toBe('fallback');
    if (prev !== undefined) process.env['GEMINI_API_KEY'] = prev;
  });

  it('health works with default deps', async () => {
    const res = await invoke(createHealthHandler(), 'GET');
    expect(res.status).toBe(200);
  });
});

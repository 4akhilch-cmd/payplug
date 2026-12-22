import type * as GenAIModule from '@google/genai';
import { Type } from '@google/genai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const mockGenerateContent = vi.fn();
const mockEmbedContent = vi.fn();
const mockConstructorCalls: unknown[] = [];

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof GenAIModule>();
  class MockGoogleGenAI {
    readonly models = {
      generateContent: mockGenerateContent,
      embedContent: mockEmbedContent,
    };
    constructor(opts: unknown) {
      mockConstructorCalls.push(opts);
    }
  }
  return { ...actual, GoogleGenAI: MockGoogleGenAI };
});

import {
  classifyFallbackReason,
  cosineSimilarity,
  createGeminiClient,
  extractGroundingSources,
  getGeminiConfig,
  logAiFallback,
  normaliseCosine,
} from '../../src/lib/gemini';

describe('lib/gemini configuration, fallback classification and vector maths', () => {
  it('reads env variables with defaults and detects missing/blank keys', () => {
    expect(getGeminiConfig({})).toEqual({
      apiKey: null,
      model: 'gemini-flash-lite-latest',
      fallbackModel: 'gemini-flash-lite-latest',
      embedModel: 'gemini-embedding-001',
      aiConfigured: false,
    });
    expect(getGeminiConfig({ GEMINI_API_KEY: '   ' }).aiConfigured).toBe(false);
    expect(
      getGeminiConfig({
        GEMINI_API_KEY: 'test-key',
        GEMINI_MODEL: 'gemini-custom',
        GEMINI_FALLBACK_MODEL: 'gemini-lite-custom',
        GEMINI_EMBED_MODEL: 'embed-custom',
      }),
    ).toEqual({
      apiKey: 'test-key',
      model: 'gemini-custom',
      fallbackModel: 'gemini-lite-custom',
      embedModel: 'embed-custom',
      aiConfigured: true,
    });
    expect(createGeminiClient({ env: {} })).toBeNull();
  });

  it('classifies every failure kind into safe fallback reasons and logs only structured metadata', () => {
    const schemaErr = z.strictObject({ a: z.string() }).safeParse({ a: 1 });
    expect(schemaErr.success).toBe(false);
    if (!schemaErr.success) {
      expect(classifyFallbackReason(schemaErr.error)).toBe('schema');
    }
    expect(classifyFallbackReason(new SyntaxError('Unexpected token'))).toBe('parse');
    expect(classifyFallbackReason({ status: 503, message: 'secret prompt leak' })).toBe('http_503');
    expect(classifyFallbackReason({ status: 429 })).toBe('http_429');
    expect(classifyFallbackReason(new Error('Gemini request timed out'))).toBe('timeout');
    expect(classifyFallbackReason(new Error('network reset'))).toBe('unknown');
    expect(classifyFallbackReason('weird')).toBe('unknown');

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      logAiFallback('explain', 'parse');
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        JSON.stringify({ event: 'ai_fallback', endpoint: 'explain', reason: 'parse' }),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('computes cosine similarity and normalised [0, 1] scores cleanly', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 6);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 6);
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1, 6);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
    expect(cosineSimilarity([1, 2], [1])).toBe(0);

    expect(normaliseCosine(1)).toBe(1);
    expect(normaliseCosine(0)).toBe(0.5);
    expect(normaliseCosine(-1)).toBe(0);
  });

  it('extracts deduplicated verified https grounding sources', () => {
    const scriptUrl = ['java', 'script:alert(1)'].join('');
    const response = {
      candidates: [
        {
          groundingMetadata: {
            groundingChunks: [
              { web: { uri: 'https://summerofcode.withgoogle.com/', title: '<b>GSoC</b>' } },
              { web: { uri: 'https://summerofcode.withgoogle.com/', title: 'Duplicate' } },
              { web: { uri: 'http://insecure.example.com/', title: 'Insecure' } },
              { web: { uri: scriptUrl, title: 'XSS' } },
              { web: { uri: 'https://sih.gov.in/', title: '<i></i>' } },
              { web: {} },
            ],
          },
        },
      ],
    };

    expect(extractGroundingSources(response)).toEqual([
      { title: 'GSoC', uri: 'https://summerofcode.withgoogle.com/' },
      { title: 'sih.gov.in', uri: 'https://sih.gov.in/' },
    ]);
    expect(extractGroundingSources({})).toEqual([]);
  });
});

describe('lib/gemini client calls (mocked @google/genai)', () => {
  const sampleZod = z.strictObject({ answer: z.string().min(1) });
  const sampleSchema = {
    type: Type.OBJECT,
    required: ['answer'],
    properties: { answer: { type: Type.STRING } },
  };

  beforeEach(() => {
    mockGenerateContent.mockReset();
    mockEmbedContent.mockReset();
    mockConstructorCalls.length = 0;
  });

  it('pins apiVersion v1beta, generates validated JSON and retries once on 429/503', async () => {
    const client = createGeminiClient({
      env: { GEMINI_API_KEY: 'fake-key' },
      timeoutMs: 500,
      retryDelayMs: 5,
    })!;

    expect(mockConstructorCalls[0]).toEqual({ apiKey: 'fake-key', apiVersion: 'v1beta' });

    mockGenerateContent
      .mockRejectedValueOnce({ status: 429, message: 'Too Many Requests' })
      .mockResolvedValueOnce({ text: JSON.stringify({ answer: 'ok' }) });

    const out = await client.generateJson('hello', sampleSchema, sampleZod);
    expect(out).toEqual({ answer: 'ok' });
    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    const firstCallArgs = mockGenerateContent.mock.calls[0]?.[0] as {
      model: string;
      config: { responseMimeType: string; responseSchema: unknown; abortSignal: AbortSignal };
    };
    expect(firstCallArgs.model).toBe('gemini-flash-lite-latest');
    expect(firstCallArgs.config.responseMimeType).toBe('application/json');
    expect(firstCallArgs.config.responseSchema).toBe(sampleSchema);
    expect(firstCallArgs.config.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it('retries once on invalid JSON or Zod schema failure within timeout budget', async () => {
    const client = createGeminiClient({
      env: { GEMINI_API_KEY: 'fake-key' },
      timeoutMs: 500,
      retryDelayMs: 0,
    })!;

    // Invalid JSON once -> valid JSON on retry -> succeeds
    mockGenerateContent
      .mockResolvedValueOnce({ text: '{broken json' })
      .mockResolvedValueOnce({ text: JSON.stringify({ answer: 'recovered-json' }) });
    expect(await client.generateJson('p', sampleSchema, sampleZod)).toEqual({
      answer: 'recovered-json',
    });
    expect(mockGenerateContent).toHaveBeenCalledTimes(2);

    // Schema mismatch once -> valid JSON on retry -> succeeds
    mockGenerateContent
      .mockResolvedValueOnce({ text: JSON.stringify({ wrong: 1 }) })
      .mockResolvedValueOnce({ text: JSON.stringify({ answer: 'recovered-schema' }) });
    expect(await client.generateJson('p', sampleSchema, sampleZod)).toEqual({
      answer: 'recovered-schema',
    });
    expect(mockGenerateContent).toHaveBeenCalledTimes(4);

    // Invalid JSON twice -> rejects with SyntaxError ('parse')
    mockGenerateContent
      .mockResolvedValueOnce({ text: '{bad-1' })
      .mockResolvedValueOnce({ text: '{bad-2' });
    await expect(client.generateJson('p', sampleSchema, sampleZod)).rejects.toThrow(SyntaxError);
    expect(mockGenerateContent).toHaveBeenCalledTimes(6);

    // Schema failure twice -> rejects with ZodError ('schema')
    mockGenerateContent
      .mockResolvedValueOnce({ text: JSON.stringify({ wrong: 1 }) })
      .mockResolvedValueOnce({ text: JSON.stringify({ wrong: 2 }) });
    await expect(client.generateJson('p', sampleSchema, sampleZod)).rejects.toThrow(z.ZodError);
    expect(mockGenerateContent).toHaveBeenCalledTimes(8);
  });

  it('falls back once to GEMINI_FALLBACK_MODEL when primary model stays overloaded (503/429)', async () => {
    const client = createGeminiClient({
      env: {
        GEMINI_API_KEY: 'fake-key',
        GEMINI_MODEL: 'gemini-flash-latest',
        GEMINI_FALLBACK_MODEL: 'gemini-flash-lite-latest',
      },
      timeoutMs: 500,
      retryDelayMs: 0,
    })!;

    mockGenerateContent
      .mockRejectedValueOnce({ status: 503, message: 'UNAVAILABLE' })
      .mockRejectedValueOnce(new Error('503 UNAVAILABLE'))
      .mockResolvedValueOnce({ text: JSON.stringify({ answer: 'from-lite' }) });

    const out = await client.generateJson('hello', sampleSchema, sampleZod);
    expect(out).toEqual({ answer: 'from-lite' });
    expect(mockGenerateContent).toHaveBeenCalledTimes(3);
    expect((mockGenerateContent.mock.calls[0]?.[0] as { model: string }).model).toBe(
      'gemini-flash-latest',
    );
    expect((mockGenerateContent.mock.calls[1]?.[0] as { model: string }).model).toBe(
      'gemini-flash-latest',
    );
    expect((mockGenerateContent.mock.calls[2]?.[0] as { model: string }).model).toBe(
      'gemini-flash-lite-latest',
    );

    // Also verifies grounded search fallback on persistent 429
    mockGenerateContent
      .mockRejectedValueOnce({ status: 429 })
      .mockRejectedValueOnce({ status: 429 })
      .mockResolvedValueOnce({ text: 'Live fallback search result' });

    const grounded = await client.generateGroundedSearch('Find internships');
    expect(grounded.text).toBe('Live fallback search result');
    expect((mockGenerateContent.mock.calls[5]?.[0] as { model: string }).model).toBe(
      'gemini-flash-lite-latest',
    );
  });

  it('rejects on empty twice, non-retryable error, overload exhaustion, and timeout budget', async () => {
    const client = createGeminiClient({
      env: { GEMINI_API_KEY: 'fake-key' },
      timeoutMs: 40,
      retryDelayMs: 0,
    })!;

    mockGenerateContent.mockResolvedValueOnce({ text: '' }).mockResolvedValueOnce({ text: '' });
    await expect(client.generateJson('p', sampleSchema, sampleZod)).rejects.toThrow(/Empty/);

    // Non-retryable 400 error and plain Error should not retry
    mockGenerateContent.mockRejectedValueOnce({ status: 400, message: 'Bad Request' });
    await expect(client.generateJson('p', sampleSchema, sampleZod)).rejects.toMatchObject({
      status: 400,
    });
    mockGenerateContent.mockRejectedValueOnce(new Error('plain network error'));
    await expect(client.generateJson('p', sampleSchema, sampleZod)).rejects.toThrow(
      /plain network/,
    );
    expect(mockGenerateContent).toHaveBeenCalledTimes(4);

    // 503 retries once and surfaces second failure when fallbackModel === model
    mockGenerateContent
      .mockRejectedValueOnce({ status: 503 })
      .mockRejectedValueOnce({ status: 503 });
    await expect(client.generateJson('p', sampleSchema, sampleZod)).rejects.toMatchObject({
      status: 503,
    });

    // Timeout aborts cleanly
    mockGenerateContent.mockImplementationOnce(() => new Promise(() => undefined));
    await expect(client.generateJson('p', sampleSchema, sampleZod)).rejects.toThrow(/timed out/);

    // First call returns invalid JSON after consuming full timeout budget -> no second call
    mockGenerateContent.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({ text: '{bad' });
          }, 50);
        }),
    );
    const tightClient = createGeminiClient({
      env: { GEMINI_API_KEY: 'fake-key' },
      timeoutMs: 30,
      retryDelayMs: 0,
    })!;
    await expect(tightClient.generateJson('p', sampleSchema, sampleZod)).rejects.toThrow(
      /timed out/,
    );

    // Default options client
    const defaultClient = createGeminiClient({ env: { GEMINI_API_KEY: 'fake-key' } })!;
    mockGenerateContent.mockResolvedValueOnce({ text: JSON.stringify({ answer: 'default' }) });
    expect(await defaultClient.generateJson('p', sampleSchema, sampleZod, 'Custom sys')).toEqual({
      answer: 'default',
    });
  });

  it('runs Google Search grounded calls and embeddings', async () => {
    const client = createGeminiClient({
      env: { GEMINI_API_KEY: 'fake-key' },
      timeoutMs: 500,
      retryDelayMs: 0,
    })!;

    mockGenerateContent.mockResolvedValueOnce({
      text: 'GSoC is open in March.',
      candidates: [
        {
          groundingMetadata: {
            groundingChunks: [
              {
                web: {
                  uri: 'https://summerofcode.withgoogle.com/',
                  title: 'Google Summer of Code',
                },
              },
            ],
          },
        },
      ],
    });
    const grounded = await client.generateGroundedSearch('Find hackathons');
    expect(grounded.text).toBe('GSoC is open in March.');
    expect(grounded.sources).toEqual([
      { title: 'Google Summer of Code', uri: 'https://summerofcode.withgoogle.com/' },
    ]);
    const groundedArgs = mockGenerateContent.mock.calls[0]?.[0] as {
      config: { tools: unknown[] };
    };
    expect(groundedArgs.config.tools).toEqual([{ googleSearch: {} }]);

    // Grounded with missing text/metadata
    mockGenerateContent.mockResolvedValueOnce({});
    expect(await client.generateGroundedSearch('empty')).toEqual({ text: '', sources: [] });

    // Embeddings
    expect(await client.embedTexts([])).toEqual([]);
    mockEmbedContent.mockResolvedValueOnce({
      embeddings: [{ values: [0.1, 0.2] }, { values: [0.3, 0.4] }],
    });
    expect(await client.embedTexts(['a', 'b'])).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);

    // Incomplete or missing embeddings fail
    mockEmbedContent.mockResolvedValueOnce({ embeddings: [{ values: [] }] });
    await expect(client.embedTexts(['a'])).rejects.toThrow(/Incomplete/);
    mockEmbedContent.mockResolvedValueOnce({});
    await expect(client.embedTexts(['a'])).rejects.toThrow(/Incomplete/);
  });
});

describe('lib/gemini edge branches', () => {
  it('ignores out-of-range status codes and falls back to the hostname title', () => {
    expect(classifyFallbackReason({ status: 42 })).toBe('unknown');
    expect(classifyFallbackReason({ status: 'x' })).toBe('unknown');
    const response = {
      candidates: [
        { groundingMetadata: { groundingChunks: [{ web: { uri: 'https://example.org/a' } }] } },
      ],
    };
    expect(extractGroundingSources(response)).toEqual([
      { title: 'example.org', uri: 'https://example.org/a' },
    ]);
  });
});

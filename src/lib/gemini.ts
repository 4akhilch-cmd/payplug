/**
 * @module lib/gemini
 * Server-side Gemini client built on `@google/genai` (SPEC sections 2, 3 and 5).
 * Pins `apiVersion: 'v1beta'`, reads `GEMINI_API_KEY`, `GEMINI_MODEL`,
 * `GEMINI_FALLBACK_MODEL` and `GEMINI_EMBED_MODEL` from `process.env`, enforces
 * a 10 s total budget, retries once on 429/503 (falling back once to the
 * fallback model on overload), retries once on invalid JSON / Zod schema output
 * within the same timeout budget, and provides safe structured fallback logging.
 */
import {
  GoogleGenAI,
  type GenerateContentResponse,
  type GroundingChunk,
  type Schema,
} from '@google/genai';
import { ZodError, type z } from 'zod';
import { API } from '../config';
import { SYSTEM_INSTRUCTION } from './prompts';
import { callWithRetry, isRetryableError, remainingBudget, withTimeout } from './retry';
import { isSafeHttpsUrl, sanitiseModelText } from './sanitise';

export { cosineSimilarity, normaliseCosine } from './similarity';

/** Resolved Gemini environment configuration (never exposes the raw key externally). */
export interface GeminiEnvConfig {
  readonly apiKey: string | null;
  readonly model: string;
  readonly fallbackModel: string;
  readonly embedModel: string;
  readonly aiConfigured: boolean;
}

/** One verified web source extracted from Google Search `groundingMetadata`. */
export interface GroundedSource {
  readonly title: string;
  readonly uri: string;
}

/** Result of a Google Search grounded call. */
export interface GroundedSearchResult {
  readonly text: string;
  readonly sources: readonly GroundedSource[];
}

/** Safe, non-sensitive fallback reason emitted in structured server logs. */
export type FallbackReason =
  'no_key' | 'timeout' | `http_${number}` | 'parse' | 'schema' | 'unknown';

/** Typed Gemini client interface used by all API handlers. */
export interface GeminiClient {
  readonly model: string;
  readonly embedModel: string;
  generateJson<T>(
    prompt: string,
    responseSchema: Schema,
    zodSchema: z.ZodType<T>,
    systemInstruction?: string,
  ): Promise<T>;
  generateGroundedSearch(prompt: string, systemInstruction?: string): Promise<GroundedSearchResult>;
  embedTexts(texts: readonly string[]): Promise<number[][]>;
}

/** Optional overrides for {@link createGeminiClient} (mainly for tests). */
export interface GeminiClientOptions {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs?: number;
  readonly retryDelayMs?: number;
}

type EnvMap = Readonly<Record<string, string | undefined>>;

/** Trimmed value of an env var, or `fallback` when it is unset or blank. */
function envOr(env: EnvMap, key: string, fallback: string): string {
  const value = env[key]?.trim() ?? '';
  return value.length > 0 ? value : fallback;
}

/** Reads Gemini settings from environment variables with spec defaults. */
export function getGeminiConfig(env: EnvMap = process.env): GeminiEnvConfig {
  const apiKey = envOr(env, 'GEMINI_API_KEY', '');
  return {
    apiKey: apiKey.length > 0 ? apiKey : null,
    model: envOr(env, 'GEMINI_MODEL', API.defaultModel),
    fallbackModel: envOr(env, 'GEMINI_FALLBACK_MODEL', API.defaultFallbackModel),
    embedModel: envOr(env, 'GEMINI_EMBED_MODEL', API.defaultEmbedModel),
    aiConfigured: apiKey.length > 0,
  };
}

/** A valid HTTP status (100-599) carried on an error object, or `null`. */
function httpStatusOf(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('status' in error)) return null;
  const { status } = error;
  const valid = typeof status === 'number' && Number.isInteger(status);
  return valid && status >= 100 && status <= 599 ? status : null;
}

/** Classifies an AI failure into a safe, non-sensitive fallback reason tag. */
export function classifyFallbackReason(error: unknown): FallbackReason {
  if (error instanceof ZodError) return 'schema';
  if (error instanceof SyntaxError) return 'parse';
  const status = httpStatusOf(error);
  if (status !== null) return `http_${String(status)}` as `http_${number}`;
  if (error instanceof Error && /timed out/i.test(error.message)) return 'timeout';
  return 'unknown';
}

/** Emits one structured JSON warning on every fallback (never logs secrets, prompts or output). */
export function logAiFallback(endpoint: string, reason: FallbackReason): void {
  console.warn(JSON.stringify({ event: 'ai_fallback', endpoint, reason }));
}

/** Converts one grounding chunk to a safe source, or `null` if its URL is not safe HTTPS. */
function toGroundedSource(chunk: GroundingChunk): GroundedSource | null {
  const uri = chunk.web?.uri?.trim();
  if (!uri || !isSafeHttpsUrl(uri)) return null;
  const title = sanitiseModelText(chunk.web?.title?.trim() ?? '', API.maxLabelChars);
  return { title: title.length > 0 ? title : new URL(uri).hostname, uri };
}

/** Extracts deduplicated, verified HTTPS web sources from `groundingMetadata`. */
export function extractGroundingSources(
  response: Pick<GenerateContentResponse, 'candidates'>,
): GroundedSource[] {
  const chunks: readonly GroundingChunk[] =
    response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const byUri = new Map<string, GroundedSource>();
  for (const chunk of chunks) {
    const source = toGroundedSource(chunk);
    if (source && !byUri.has(source.uri)) byUri.set(source.uri, source);
  }
  return [...byUri.values()];
}

interface SdkCallContext {
  readonly ai: GoogleGenAI;
  readonly model: string;
  readonly fallbackModel: string;
  readonly embedModel: string;
  readonly timeoutMs: number;
  readonly retryDelayMs: number;
}

/** True when model output failed JSON parsing or Zod schema validation. */
function isInvalidOutputError(error: unknown): boolean {
  return error instanceof SyntaxError || error instanceof ZodError;
}

/** Runs a generate call within `deadline`, falling back once to `fallbackModel` on 429/503. */
async function callGenerateWithFallback<T>(
  ctx: SdkCallContext,
  deadline: number,
  makeCall: (model: string, abortSignal: AbortSignal) => Promise<T>,
): Promise<T> {
  try {
    return await callWithRetry((signal) => makeCall(ctx.model, signal), deadline, ctx.retryDelayMs);
  } catch (error: unknown) {
    if (!isRetryableError(error) || ctx.fallbackModel === ctx.model) throw error;
    return withTimeout((signal) => makeCall(ctx.fallbackModel, signal), remainingBudget(deadline));
  }
}

/** Everything one schema-constrained JSON request needs. */
interface JsonCallSpec<T> {
  readonly prompt: string;
  readonly responseSchema: Schema;
  readonly zodSchema: z.ZodType<T>;
  readonly systemInstruction: string;
}

/** Executes one JSON generation attempt, parsing and validating strictly with Zod. */
async function attemptJsonCall<T>(
  ctx: SdkCallContext,
  spec: JsonCallSpec<T>,
  deadline: number,
): Promise<T> {
  const { prompt, responseSchema, zodSchema, systemInstruction } = spec;
  const response = await callGenerateWithFallback(ctx, deadline, (model, abortSignal) =>
    ctx.ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema,
        temperature: API.temperature,
        abortSignal,
      },
    }),
  );
  const rawText = response.text?.trim();
  if (!rawText) throw new SyntaxError('Empty Gemini JSON response');
  const parsed: unknown = JSON.parse(rawText);
  return zodSchema.parse(parsed);
}

/** Runs schema-constrained JSON generation with one retry on parse/schema failure within budget. */
async function runJsonCall<T>(ctx: SdkCallContext, spec: JsonCallSpec<T>): Promise<T> {
  const deadline = Date.now() + ctx.timeoutMs;
  try {
    return await attemptJsonCall(ctx, spec, deadline);
  } catch (error: unknown) {
    if (!isInvalidOutputError(error)) throw error;
    return attemptJsonCall(ctx, spec, deadline);
  }
}

/** Runs a Google Search grounded call and extracts text plus verified HTTPS sources. */
async function runGroundedCall(
  ctx: SdkCallContext,
  prompt: string,
  systemInstruction: string,
): Promise<GroundedSearchResult> {
  const deadline = Date.now() + ctx.timeoutMs;
  const response = await callGenerateWithFallback(ctx, deadline, (model, abortSignal) =>
    ctx.ai.models.generateContent({
      model,
      contents: prompt,
      config: { systemInstruction, tools: [{ googleSearch: {} }], abortSignal },
    }),
  );
  return {
    text: response.text?.trim() ?? '',
    sources: extractGroundingSources(response),
  };
}

/** Embeds a list of texts and validates that every vector is present and non-empty. */
async function runEmbedCall(ctx: SdkCallContext, texts: readonly string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const deadline = Date.now() + ctx.timeoutMs;
  const response = await callWithRetry(
    (abortSignal) =>
      ctx.ai.models.embedContent({
        model: ctx.embedModel,
        contents: [...texts],
        config: { abortSignal },
      }),
    deadline,
    ctx.retryDelayMs,
  );
  const vectors = response.embeddings?.map((item) => item.values ?? []) ?? [];
  if (vectors.length !== texts.length || vectors.some((v) => v.length === 0)) {
    throw new Error('Incomplete Gemini embedding response');
  }
  return vectors;
}

/** Creates a typed Gemini client pinned to `v1beta`, or returns `null` when key is unset. */
export function createGeminiClient(options: GeminiClientOptions = {}): GeminiClient | null {
  const config = getGeminiConfig(options.env);
  if (config.apiKey === null) return null;
  const ctx: SdkCallContext = {
    ai: new GoogleGenAI({ apiKey: config.apiKey, apiVersion: API.geminiApiVersion }),
    model: config.model,
    fallbackModel: config.fallbackModel,
    embedModel: config.embedModel,
    timeoutMs: options.timeoutMs ?? API.geminiTimeoutMs,
    retryDelayMs: options.retryDelayMs ?? API.retryDelayMs,
  };
  return {
    model: config.model,
    embedModel: config.embedModel,
    generateJson: (prompt, responseSchema, zodSchema, systemInstruction = SYSTEM_INSTRUCTION) =>
      runJsonCall(ctx, { prompt, responseSchema, zodSchema, systemInstruction }),
    generateGroundedSearch: (prompt, systemInstruction = SYSTEM_INSTRUCTION) =>
      runGroundedCall(ctx, prompt, systemInstruction),
    embedTexts: (texts) => runEmbedCall(ctx, texts),
  };
}

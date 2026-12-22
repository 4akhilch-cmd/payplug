/**
 * @module api/ask
 * POST `/api/ask` — example AI endpoint. Validates input with zod, calls
 * Gemini with a JSON schema, sanitises the output and falls back to
 * deterministic logic on any failure. Copy this file for new endpoints.
 */
import { API } from '../src/config';
import { fallbackAnswer } from '../src/core/fallback';
import type { TtlLruCache } from '../src/lib/cache';
import {
  classifyFallbackReason,
  createGeminiClient,
  logAiFallback,
  type GeminiClient,
} from '../src/lib/gemini';
import { createPostHandler, type ApiHandler } from '../src/lib/http';
import { buildUserPrompt } from '../src/lib/prompts';
import type { SlidingWindowRateLimiter } from '../src/lib/ratelimit';
import { sanitiseModelText } from '../src/lib/sanitise';
import {
  ASK_GEMINI_SCHEMA,
  AskModelOutputSchema,
  AskRequestSchema,
  type AskRequest,
  type AskResponse,
} from '../src/lib/schemas';

/** Injectable dependencies for testing `/api/ask`. */
export interface AskHandlerDeps {
  readonly getClient?: () => GeminiClient | null;
  readonly cache?: TtlLruCache<AskResponse>;
  readonly rateLimiter?: SlidingWindowRateLimiter;
}

/** Builds the deterministic fallback response. */
function fallback(input: AskRequest, reason: Parameters<typeof logAiFallback>[1]): AskResponse {
  logAiFallback('ask', reason);
  return { source: 'fallback', answer: fallbackAnswer(input.question) };
}

/** Executes one `/api/ask` call with deterministic fallback. */
async function executeAsk(input: AskRequest, client: GeminiClient | null): Promise<AskResponse> {
  if (!client) return fallback(input, 'no_key');
  try {
    const prompt = buildUserPrompt('Answer the question in two short sentences.', input.question);
    const out = await client.generateJson(prompt, ASK_GEMINI_SCHEMA, AskModelOutputSchema);
    const answer = sanitiseModelText(out.answer, API.maxAnswerChars);
    return answer.length > 0 ? { source: 'ai', answer } : fallback(input, 'schema');
  } catch (error: unknown) {
    return fallback(input, classifyFallbackReason(error));
  }
}

/** Creates the `/api/ask` HTTP handler. */
export function createAskHandler(deps: AskHandlerDeps = {}): ApiHandler {
  const getClient = deps.getClient ?? (() => createGeminiClient());
  return createPostHandler<AskRequest, AskResponse>({
    namespace: 'ask',
    schema: AskRequestSchema,
    ...(deps.cache ? { cache: deps.cache } : {}),
    ...(deps.rateLimiter ? { rateLimiter: deps.rateLimiter } : {}),
    handler: (input) => executeAsk(input, getClient()),
  });
}

export default createAskHandler();

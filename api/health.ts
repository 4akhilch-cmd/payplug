/**
 * @module api/health
 * GET `/api/health` — reports whether Gemini is configured and which model
 * names are active. Never exposes `GEMINI_API_KEY`.
 */
import { getGeminiConfig } from '../src/lib/gemini';
import { createGetHandler, type ApiHandler } from '../src/lib/http';
import type { SlidingWindowRateLimiter } from '../src/lib/ratelimit';

/** Response payload for `/api/health`. */
export interface HealthResponse {
  readonly ok: true;
  readonly aiConfigured: boolean;
  readonly model: string;
  readonly embedModel: string;
}

/** Injectable dependencies for testing `/api/health`. */
export interface HealthHandlerDeps {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly rateLimiter?: SlidingWindowRateLimiter;
}

/** Creates the `/api/health` HTTP handler. */
export function createHealthHandler(deps: HealthHandlerDeps = {}): ApiHandler {
  return createGetHandler<HealthResponse>({
    ...(deps.rateLimiter ? { rateLimiter: deps.rateLimiter } : {}),
    handler: () => {
      const config = getGeminiConfig(deps.env ?? process.env);
      return {
        ok: true,
        aiConfigured: config.aiConfigured,
        model: config.model,
        embedModel: config.embedModel,
      };
    },
  });
}

export default createHealthHandler();

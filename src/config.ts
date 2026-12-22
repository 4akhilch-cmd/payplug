/**
 * @module config
 * Every tunable constant lives here, so no other file has magic numbers.
 */

/** Server-side API, Gemini, cache, rate-limit and sanitisation constants. */
export const API = {
  geminiApiVersion: 'v1beta',
  defaultModel: 'gemini-flash-lite-latest',
  defaultFallbackModel: 'gemini-flash-lite-latest',
  defaultEmbedModel: 'gemini-embedding-001',
  maxBodyBytes: 16 * 1024,
  rateLimitMaxRequests: 20,
  rateLimitWindowMs: 60_000,
  rateLimitMaxIps: 1000,
  geminiTimeoutMs: 10_000,
  retryDelayMs: 250,
  retryableStatuses: [429, 503],
  cacheTtlMs: 3_600_000,
  cacheMaxEntries: 200,
  maxUserInputChars: 500,
  maxLabelChars: 120,
  maxAnswerChars: 600,
  temperature: 0.4,
} as const;

/** App identity shown in the UI. Rename per hackathon. */
export const APP = {
  name: 'PayPlug',
  tagline: 'Pay for the outcome, not the button press',
} as const;

/**
 * @module lib/api-client
 * Browser-side client for the serverless API. The only place the UI talks to
 * the network, so components and hooks stay easy to test.
 */
import type { AskResponse } from './schemas';

/** Minimal `fetch` signature, injectable in tests. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Thrown when the API answers with a non-2xx status. */
export class ApiError extends Error {
  /** HTTP status returned by the API. */
  readonly status: number;

  /** @param status HTTP status returned by the API. */
  constructor(status: number) {
    super(`HTTP ${String(status)}`);
    this.name = 'ApiError';
    this.status = status;
  }
}

/**
 * Posts a question to `/api/ask` and returns the parsed answer.
 * @param question The user's question (validated again on the server).
 * @param fetchFn Fetch implementation; defaults to the browser's `fetch`.
 * @returns The answer and whether it came from the AI or the fallback.
 */
export async function askQuestion(
  question: string,
  fetchFn: FetchLike = (input, init) => fetch(input, init),
): Promise<AskResponse> {
  const res = await fetchFn('/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  if (!res.ok) throw new ApiError(res.status);
  return (await res.json()) as AskResponse;
}

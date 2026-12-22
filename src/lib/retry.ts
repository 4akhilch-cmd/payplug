/**
 * @module lib/retry
 * Deadline, timeout and single-retry helpers for network calls to Gemini.
 * Kept apart from the client so each piece stays small and testable.
 */
import { API } from '../config';

/** True when an error carries a retryable overload status (429 or 503 UNAVAILABLE). */
export function isRetryableError(error: unknown): boolean {
  const retryable: readonly number[] = API.retryableStatuses;
  if (typeof error === 'object' && error !== null && 'status' in error) {
    if (typeof error.status === 'number' && retryable.includes(error.status)) return true;
  }
  return error instanceof Error && /\b(429|503|UNAVAILABLE)\b/i.test(error.message);
}

/** Waits `ms` milliseconds. */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Returns remaining milliseconds before `deadline`, throwing on expiry. */
export function remainingBudget(deadline: number): number {
  const left = deadline - Date.now();
  if (left <= 0) throw new Error('Gemini request timed out');
  return left;
}

/** Runs an async SDK call with an AbortController and a hard timeout race. */
export async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('Gemini request timed out'));
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation(controller.signal), timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Runs `operation` within `deadline` with at most one retry on 429/503 responses. */
export async function callWithRetry<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  deadline: number,
  retryDelayMs: number,
): Promise<T> {
  try {
    return await withTimeout(operation, remainingBudget(deadline));
  } catch (error: unknown) {
    if (!isRetryableError(error)) throw error;
    const waitMs = Math.min(retryDelayMs, Math.max(0, deadline - Date.now()));
    if (waitMs > 0) await delay(waitMs);
    return withTimeout(operation, remainingBudget(deadline));
  }
}

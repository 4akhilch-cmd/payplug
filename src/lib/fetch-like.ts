/**
 * @module lib/fetch-like
 * The part of `fetch` this app uses, so tests can pass a fake.
 */

/** Minimal `fetch` signature. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

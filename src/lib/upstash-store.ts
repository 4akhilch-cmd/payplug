/**
 * @module lib/upstash-store
 * {@link Store} on Upstash Redis through its REST API.
 */
import { API } from '../config';
import type { Store } from '../service/ports';
import type { FetchLike } from './fetch-like';

/** Connection details from the Upstash console. */
export interface UpstashOptions {
  readonly url: string;
  readonly token: string;
  readonly fetchFn: FetchLike;
}

/** Builds a store that sends one Redis command per call. */
export function createUpstashStore({ url, token, fetchFn }: UpstashOptions): Store {
  const run = async (...command: (string | number)[]): Promise<unknown> => {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(API.upstreamTimeoutMs),
    });
    if (!response.ok) throw new Error(`Upstash HTTP ${String(response.status)}`);
    return ((await response.json()) as { result: unknown }).result;
  };
  return {
    get: async (key) => (await run('GET', key)) as string | null,
    set: async (key, value, ttlSeconds) => {
      await (ttlSeconds === undefined
        ? run('SET', key, value)
        : run('SET', key, value, 'EX', ttlSeconds));
    },
    setIfAbsent: async (key, value, ttlSeconds) =>
      (await run('SET', key, value, 'NX', 'EX', ttlSeconds)) === 'OK',
    remove: async (key) => {
      await run('DEL', key);
    },
    append: async (key, value) => {
      await run('RPUSH', key, value);
    },
    list: async (key) => (await run('LRANGE', key, 0, -1)) as string[],
    last: async (key) => (await run('LINDEX', key, -1)) as string | null,
  };
}

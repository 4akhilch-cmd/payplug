/**
 * @module lib/cache
 * In-memory TTL + LRU cache keyed by deterministic SHA-256 hashes of inputs
 * (SPEC section 5: 1 hour TTL, 200 entries).
 */
import { createHash } from 'node:crypto';
import { API } from '../config';

/** Configuration options for {@link TtlLruCache}. */
export interface TtlLruCacheOptions {
  readonly ttlMs?: number;
  readonly maxEntries?: number;
  readonly now?: () => number;
}

interface CacheEntry<V> {
  readonly value: V;
  readonly expiresAt: number;
}

/** Orders strings by UTF-16 code units: locale-independent, so hashes are stable everywhere. */
function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** Recursively canonicalises values so object key order never affects cache hashes. */
function canonicalise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalise);
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort(compareCodeUnits)) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) sorted[key] = canonicalise(entry);
    }
    return sorted;
  }
  return value;
}

/** Produces a deterministic SHA-256 hex cache key for a namespace and payload. */
export function hashCacheKey(namespace: string, payload: unknown): string {
  const serialised = JSON.stringify(canonicalise(payload));
  return createHash('sha256').update(`${namespace}:${serialised}`).digest('hex');
}

/** Bounded LRU cache with per-entry TTL expiration. */
export class TtlLruCache<V> {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private readonly entries = new Map<string, CacheEntry<V>>();

  /** Creates a new TTL + LRU cache. */
  constructor(options: TtlLruCacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? API.cacheTtlMs;
    this.maxEntries = Math.max(1, options.maxEntries ?? API.cacheMaxEntries);
    this.now = options.now ?? (() => Date.now());
  }

  /** Number of entries currently stored (including not-yet-evicted expired ones). */
  get size(): number {
    return this.entries.size;
  }

  /** Retrieves a live entry and promotes it to most-recently-used. */
  get(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  /** Stores a value with a fresh TTL, evicting the least-recently-used entry if full. */
  set(key: string, value: V): void {
    const now = this.now();
    if (this.entries.has(key)) this.entries.delete(key);
    this.evictIfFull(now);
    this.entries.set(key, { value, expiresAt: now + this.ttlMs });
  }

  /** Removes all cached entries. */
  clear(): void {
    this.entries.clear();
  }

  /** Drops expired entries first, then the oldest LRU entry if still at capacity. */
  private evictIfFull(now: number): void {
    if (this.entries.size < this.maxEntries) return;
    for (const [k, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(k);
    }
    while (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
  }
}

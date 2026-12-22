/**
 * @module lib/memory-store
 * In-memory {@link Store} for the browser demo, tests and keyless local runs.
 */
import type { Store } from '../service/ports';

interface Entry {
  readonly value: string;
  readonly expiresAt: number;
}

/** Keeps everything in this process; nothing survives a reload. */
export class MemoryStore implements Store {
  private readonly values = new Map<string, Entry>();
  private readonly lists = new Map<string, string[]>();
  private readonly now: () => number;

  /** @param now Clock, replaceable in tests. */
  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** Reads a value that has not expired. */
  get(key: string): Promise<string | null> {
    const entry = this.values.get(key);
    const isLive = entry !== undefined && entry.expiresAt > this.now();
    return Promise.resolve(isLive ? entry.value : null);
  }

  /** Writes a value. */
  set(key: string, value: string, ttlSeconds = Infinity): Promise<void> {
    this.values.set(key, { value, expiresAt: this.now() + ttlSeconds * 1000 });
    return Promise.resolve();
  }

  /** Writes a value only when the key is free. */
  setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    const entry = this.values.get(key);
    if (entry !== undefined && entry.expiresAt > this.now()) return Promise.resolve(false);
    void this.set(key, value, ttlSeconds);
    return Promise.resolve(true);
  }

  /** Deletes a value. */
  remove(key: string): Promise<void> {
    this.values.delete(key);
    return Promise.resolve();
  }

  /** Adds to the end of a list and returns its new length. */
  append(key: string, value: string): Promise<number> {
    const next = [...(this.lists.get(key) ?? []), value];
    this.lists.set(key, next);
    return Promise.resolve(next.length);
  }

  /** Reads a whole list. */
  list(key: string): Promise<string[]> {
    return Promise.resolve(this.lists.get(key) ?? []);
  }

  /** Reads the last item of a list, or `null` when empty. */
  last(key: string): Promise<string | null> {
    return Promise.resolve(this.lists.get(key)?.at(-1) ?? null);
  }

  /** Overwrites one list item, so the demo can show what tampering looks like. */
  replaceListItem(key: string, index: number, value: string): void {
    this.lists.set(key, this.lists.get(key)?.with(index, value) ?? []);
  }
}

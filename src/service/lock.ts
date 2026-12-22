/**
 * @module service/lock
 * Short-lived lock, so a webhook, a device report and a page refresh that
 * arrive together can't settle the same wash twice.
 */
import { STORAGE } from '../config';
import { ServiceError, type Store } from './ports';

/** Waits for the given time. */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Takes the lock or gives up after a few seconds. */
async function acquire(store: Store, key: string, owner: string): Promise<void> {
  for (let attempt = 0; attempt < STORAGE.lockAttempts; attempt += 1) {
    if (await store.setIfAbsent(key, owner, STORAGE.lockTtlSeconds)) return;
    await pause(STORAGE.lockRetryMs);
  }
  throw new ServiceError(503, 'Busy. Please try again.');
}

/** Runs `work` while holding the named lock. */
export async function withLock<T>(store: Store, name: string, work: () => Promise<T>): Promise<T> {
  const key = `lock:${name}`;
  const owner = crypto.randomUUID();
  await acquire(store, key, owner);
  try {
    return await work();
  } finally {
    if ((await store.get(key)) === owner) await store.remove(key);
  }
}

/**
 * @module hooks/useDemo
 * Ticks a {@link Demo} while the page is open and re-renders on changes.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { IDLE_POLL_MS, SESSION_POLL_MS, TWIN } from '../config';
import { isActive } from '../core/session';
import type { Demo, DemoSnapshot } from '../device/demo';

function pollInterval(demo: Demo, activeWash: boolean): number {
  if (demo.twin) return TWIN.tickMs;
  return activeWash ? SESSION_POLL_MS : IDLE_POLL_MS;
}

/** Runs the demo and returns its latest snapshot. */
export function useDemo(demo: Demo): DemoSnapshot {
  const snapshot = useSyncExternalStore(demo.subscribe, demo.getSnapshot);
  const activeWash = snapshot.session !== null && isActive(snapshot.session);

  useEffect(() => {
    if (demo.twin) return;
    void demo.refreshLedger().catch(() => undefined);
    void demo.refreshHealth().catch(() => undefined);
    if (!document.hidden) void demo.step();
  }, [demo]);

  useEffect(() => {
    const tick = (): void => {
      if (!demo.twin && document.hidden) return;
      void demo.step();
    };
    const timer = setInterval(tick, pollInterval(demo, activeWash));
    const onVisible = (): void => {
      if (!document.hidden && !demo.twin) void demo.step();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [demo, activeWash]);

  return snapshot;
}

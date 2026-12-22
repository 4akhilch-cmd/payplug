/**
 * @module hooks/useDemo
 * Ticks a {@link Demo} while the page is open and re-renders on changes.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { SESSION_POLL_MS, TWIN } from '../config';
import type { Demo, DemoSnapshot } from '../device/demo';

/** Runs the demo and returns its latest snapshot. */
export function useDemo(demo: Demo): DemoSnapshot {
  useEffect(() => {
    const interval = demo.twin ? TWIN.tickMs : SESSION_POLL_MS;
    const timer = setInterval(() => {
      void demo.step();
    }, interval);
    if (!demo.twin) {
      void demo.refreshLedger().catch(() => undefined);
      void demo.refreshHealth().catch(() => undefined);
    }
    return () => {
      clearInterval(timer);
    };
  }, [demo]);
  return useSyncExternalStore(demo.subscribe, demo.getSnapshot);
}

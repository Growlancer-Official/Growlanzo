import { useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { activityForPath, type TimeActivityKey } from '../lib/growlanzoTime';

const TICK_MS = 1000;
const FLUSH_EVERY_MS = 30_000;
const IDLE_AFTER_MS = 90_000;

const USER_EVENTS: Array<keyof WindowEventMap> = [
  'pointerdown',
  'keydown',
  'mousemove',
  'scroll',
  'touchstart',
];

/**
 * Counts active time spent inside the Growlanzo dashboard and writes it to
 * `platform_time_logs` through the `log_time_invested` RPC.
 *
 * Rules (honest by design):
 *   • Only runs while the tab is visible.
 *   • Only counts while the user interacted in the last 90 seconds.
 *   • Flushes every 30 seconds (or when the tab is hidden / unmounts).
 *   • Describes the page honestly through the shared activity map.
 *
 * Mounted in BOTH dashboard layouts so client and freelancer time use the
 * same table and the same activity keys.
 */
export function useTrackGrowlanzoTime(userId: string | undefined, pathname: string) {
  const pendingRef = useRef<Record<TimeActivityKey, number>>({
    work: 0,
    delivery: 0,
    learning: 0,
    money: 0,
    support: 0,
    other: 0,
  });
  const activityRef = useRef<TimeActivityKey>(activityForPath(pathname));
  const lastInteractionRef = useRef<number>(Date.now());
  const tickingRef = useRef<boolean>(false);

  // Latest activity for this route.
  useEffect(() => {
    activityRef.current = activityForPath(pathname);
  }, [pathname]);

  // Interaction markers — lets the tracker stop counting idle time.
  useEffect(() => {
    const onActivity = () => {
      lastInteractionRef.current = Date.now();
    };
    USER_EVENTS.forEach((evt) => window.addEventListener(evt, onActivity, { passive: true }));
    return () => {
      USER_EVENTS.forEach((evt) => window.removeEventListener(evt, onActivity));
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    tickingRef.current = true;

    const flush = () => {
      const pending = pendingRef.current;
      const entries = (Object.keys(pending) as TimeActivityKey[])
        .map((key) => [key, pending[key]] as const)
        .filter(([, seconds]) => seconds >= 5);
      if (entries.length === 0) return;
      entries.forEach(([key]) => {
        pending[key] = 0;
      });
      for (const [activity, seconds] of entries) {
        void (supabase.rpc as unknown as (
          fn: string,
          args: Record<string, unknown>
        ) => Promise<{ error: unknown }>)('log_time_invested', {
          p_activity: activity,
          p_seconds: Math.min(seconds, 300),
        }).catch(() => {
          // Time tracking must never break the dashboard.
        });
      }
    };

    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastInteractionRef.current > IDLE_AFTER_MS) return;
      pendingRef.current[activityRef.current] += 1;
    };

    const tickTimer = window.setInterval(tick, TICK_MS);
    const flushTimer = window.setInterval(flush, FLUSH_EVERY_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      tickingRef.current = false;
      window.clearInterval(tickTimer);
      window.clearInterval(flushTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, [userId]);
}

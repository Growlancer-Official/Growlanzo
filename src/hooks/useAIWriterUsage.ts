import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { dbFunctions, supabase, uniqueChannelName } from '../lib/supabase';

export interface AIWriterMeter {
  isPro: boolean;
  used: number;
  limit: number;
  /** Allowance reset: both plans reset on the 1st of the month. */
  period?: 'day' | 'month';
}

/**
 * Live AI-writing meter for the signed-in account (client OR freelancer).
 *
 * The database owns the counter: get_ai_writer_usage() reads the same
 * rate_limits row ai-writer increments, so the number on screen is the number
 * the server will enforce. The RPC returns snake_case (is_pro); both spellings
 * are accepted so a Pro account never renders as free.
 *
 * Basic = 10 AI writings per MONTH for both roles; Pro = 1,000 per MONTH.
 * There is no daily or weekly reset on either plan. The value refreshes on mount, when the tab becomes
 * visible again, when the subscription changes (a trial starting raises the
 * cap in real time) and after every generation.
 */
export function useAIWriterUsage() {
  const { user } = useAuth();
  const [usage, setUsage] = useState<AIWriterMeter | null>(null);

  const refresh = useCallback(async () => {
    if (!user?.id) {
      setUsage(null);
      return;
    }
    try {
      const { data, error } = await dbFunctions.getAIWriterUsage();
      if (error || !data) return;
      const row = data as {
        is_pro?: boolean;
        isPro?: boolean;
        used?: number;
        limit?: number;
        period?: 'day' | 'month';
      };
      const isPro = row.is_pro === true || row.isPro === true;
      setUsage({
        isPro,
        used: Number(row.used) || 0,
        limit: Number(row.limit) || (isPro ? 1000 : 10),
        period: row.period === 'day' || row.period === 'month' ? row.period : 'month',
      });
    } catch {
      // Keep the last known value on a transient network error.
    }
  }, [user?.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!user?.id) return;
    const sync = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);

    const channel = supabase
      .channel(uniqueChannelName('ai-writer-usage', user.id))
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'subscriptions', filter: `user_id=eq.${user.id}` },
        () => void refresh()
      )
      .subscribe();

    return () => {
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
      void supabase.removeChannel(channel);
    };
  }, [user?.id, refresh]);

  return { usage, setUsage, refresh };
}

export default useAIWriterUsage;

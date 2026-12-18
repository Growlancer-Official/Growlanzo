-- ============================================================================
-- Time Invested on Growlanzo — shared, private activity-time ledger
-- ----------------------------------------------------------------------------
-- Records ONLY time a signed-in user actively spends inside the dashboard
-- (tab visible, recent interaction). Both roles use the same table and the
-- same activity keys so the client and freelancer see the same picture:
-- how much time they invested, where it went, and what they gained.
--
-- Writes go through the SECURITY DEFINER RPC below so the server owns the
-- user id and clamps every flush. A single flush is capped at 5 minutes; the
-- client flushes every 30 seconds, so a capped row means a stuck client, not
-- honest time. Rows are visible to their owner only.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.platform_time_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  activity text NOT NULL DEFAULT 'other',
  seconds integer NOT NULL DEFAULT 0 CHECK (seconds >= 0),
  logged_on date NOT NULL DEFAULT ((now() AT TIME ZONE 'UTC')::date),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_time_logs_activity_check
    CHECK (activity IN ('work', 'delivery', 'learning', 'money', 'support', 'other')),
  CONSTRAINT platform_time_logs_user_activity_day_key
    UNIQUE (user_id, activity, logged_on)
);

CREATE INDEX IF NOT EXISTS idx_platform_time_logs_user_day
  ON public.platform_time_logs (user_id, logged_on DESC);

ALTER TABLE public.platform_time_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read their own time investment" ON public.platform_time_logs;
CREATE POLICY "Users read their own time investment"
  ON public.platform_time_logs FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.platform_time_logs FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.platform_time_logs TO authenticated;

DROP POLICY IF EXISTS "Users delete their own time investment" ON public.platform_time_logs;
CREATE POLICY "Users delete their own time investment"
  ON public.platform_time_logs FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
GRANT DELETE ON TABLE public.platform_time_logs TO authenticated;

CREATE OR REPLACE FUNCTION public.log_time_invested(p_activity text, p_seconds integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_activity text;
  v_seconds integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_activity := CASE
    WHEN p_activity IN ('work', 'delivery', 'learning', 'money', 'support', 'other')
      THEN p_activity
    ELSE 'other'
  END;

  v_seconds := COALESCE(p_seconds, 0);
  IF v_seconds <= 0 THEN
    RETURN;
  END IF;
  -- A single flush may never claim more than five minutes. The client sends
  -- one flush every 30 seconds, so honest sessions stay far below this.
  IF v_seconds > 300 THEN
    v_seconds := 300;
  END IF;

  INSERT INTO public.platform_time_logs (user_id, activity, seconds, logged_on)
  VALUES (v_uid, v_activity, v_seconds, (now() AT TIME ZONE 'UTC')::date)
  ON CONFLICT (user_id, activity, logged_on)
  DO UPDATE SET
    seconds = public.platform_time_logs.seconds + EXCLUDED.seconds,
    updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.log_time_invested(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_time_invested(text, integer) TO authenticated;

-- Live updates on the Time Invested page.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'platform_time_logs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.platform_time_logs;
  END IF;
END $$;

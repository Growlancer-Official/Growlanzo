-- ═════════════════════════════════════════════════════════════════════════════
-- Zoho Mail polling: dedup table + pg_cron schedule (every 2 minutes)
--
-- Free-plan alternative to Zoho outgoing webhooks. The support-email-poll edge
-- function polls the Zoho Mail REST API, processes new emails into tickets,
-- and the pg_cron job below drives it every 2 minutes.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1. Dedup table for processed Zoho message IDs ────────────────────────────
CREATE TABLE IF NOT EXISTS public.support_email_processed (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id text NOT NULL UNIQUE,
  processed_at timestamptz NOT NULL DEFAULT now(),
  ticket_ref text,
  from_email text,
  action text NOT NULL DEFAULT 'processed'
);

ALTER TABLE public.support_email_processed ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role manages processed emails" ON public.support_email_processed;
CREATE POLICY "Service role manages processed emails"
  ON public.support_email_processed FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_support_email_processed_message
  ON public.support_email_processed(message_id);
CREATE INDEX IF NOT EXISTS idx_support_email_processed_at
  ON public.support_email_processed(processed_at DESC);

-- ─── 2. pg_cron schedule: poll every 2 minutes ───────────────────────────────
DO $$
DECLARE
  v_jobname text := 'growlancer-support-email-poll';
  v_secret text;
BEGIN
  -- The polling function accepts CRON_SECRET (env), SUPPORT_INBOUND_SECRET (env),
  -- or cron_settings.cron_secret (DB). The pg_cron job passes cron_settings.cron_secret.
  -- If it is not set, skip scheduling — the user can still trigger manually via
  -- ?secret=<SUPPORT_INBOUND_SECRET> or set cron_settings.cron_secret first.
  SELECT value INTO v_secret FROM public.cron_settings WHERE key = 'cron_secret';
  IF v_secret IS NULL OR v_secret = '' THEN
    RAISE NOTICE 'cron_settings.cron_secret missing — skipping support-email-poll schedule. Set cron_settings.cron_secret = SUPPORT_INBOUND_SECRET value to enable automatic polling.';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = v_jobname) THEN
    BEGIN
      PERFORM cron.unschedule(v_jobname);
    EXCEPTION WHEN OTHERS THEN
      DELETE FROM cron.job WHERE jobname = v_jobname;
    END;
  END IF;

  PERFORM cron.schedule(
    v_jobname,
    '*/2 * * * *',
    format(
      $job$SELECT net.http_post(
        url := 'https://zttwsjehcgaicziqyxpq.supabase.co/functions/v1/support-email-poll',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer %s'),
        body := '{}'::jsonb
      )$job$,
      v_secret
    )
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'support email poll cron not scheduled: %', SQLERRM;
END
$$;

NOTIFY pgrst, 'reload schema';

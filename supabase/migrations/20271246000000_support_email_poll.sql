-- ═══════════════════════════════════════════════════════════════════════════
-- support-email-poll (revived): dedup ledger + pg_cron schedule (every 2 min)
--
-- Zoho Mail's Free plan has no inbox forwarding, IMAP or outgoing webhooks, so
-- the support inbox is read through the Zoho Mail REST API. support-email-poll
-- lists recent Inbox messages and posts each unseen email to
-- support-email-inbound (same ack / AI reply / owner alert path as webhooks).
--
-- The poller was retired in 20271224000000 and is restored here after the AI
-- call inside support-email-inbound was fixed to use the service key. The cron
-- job is scheduled only when cron_settings.cron_secret exists; the poller also
-- answers 502 with zoho_error until ZOHO_REFRESH_TOKEN is valid.
--
-- Idempotent: IF NOT EXISTS, guarded policy/index, unschedule-then-schedule.
-- ═══════════════════════════════════════════════════════════════════════════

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

DO $$
DECLARE
  v_jobname text := 'growlanzo-support-email-poll';
  v_secret text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE NOTICE 'pg_cron is not enabled — skipping support-email-poll schedule';
    RETURN;
  END IF;

  SELECT value INTO v_secret FROM public.cron_settings WHERE key = 'cron_secret';
  IF v_secret IS NULL OR v_secret = '' THEN
    RAISE NOTICE 'cron_settings.cron_secret missing — support-email-poll schedule skipped';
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

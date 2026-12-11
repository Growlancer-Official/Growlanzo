-- Retire the Zoho Mail poller. Support is in-app: AI Support reads the problem,
-- checks the real page and resolves it in the chat; the saved ticket is the only
-- fallback. Inbound mailbox polling added a second, slower path that users had
-- to leave the app for, plus a refresh token that expired and silently stopped
-- working. This migration removes the schedule and the dedupe table so nothing
-- keeps calling a function that no longer exists in the repo.
--
-- Idempotent: safe on a project where the job or the table was never created.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    BEGIN
      PERFORM cron.unschedule('growlancer-support-email-poll');
      RAISE NOTICE 'retire_zoho_mail_support: unscheduled growlancer-support-email-poll';
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'retire_zoho_mail_support: poll job already absent (%)', SQLERRM;
    END;
  END IF;
END
$$;

-- Dedupe ledger for polled mail. It only ever held Zoho message ids and has no
-- reader once the poller is gone.
DROP TABLE IF EXISTS public.support_email_processed;

COMMENT ON TABLE public.support_tickets IS
  'Support is in-app first: AI Support resolves the issue in the chat, and a saved ticket is the fallback for a member the AI could not fix. Inbound mailbox polling was retired on 2026-12-11.';

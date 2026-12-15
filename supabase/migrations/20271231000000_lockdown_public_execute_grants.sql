-- ═══════════════════════════════════════════════════════════════════════════
-- 20271231000000_lockdown_public_execute_grants.sql
--
-- FINDING (live pentest, 2026-12-15):
--   Several SECURITY DEFINER functions stayed executable by PUBLIC (the default
--   PostgreSQL function grant). Earlier migrations ran
--     REVOKE ALL ON FUNCTION ... FROM anon, authenticated;
--   but did NOT revoke from PUBLIC. PUBLIC EXECUTE is inherited by anon, so:
--     • queue_lifecycle_email  → anon could enqueue lifecycle emails for any
--       auth user with attacker-chosen event/payload (email spam/phishing).
--     • process_email_outbox   → anon could trigger the outbox dispatcher.
--     • verify_credential_by_token → anon could call the RPC that returns the
--       full internship_application PII row (certificate module deferred).
--     • check_otp_login_rate_limit → anon could write arbitrary rate_limits
--       rows and burn a victim's OTP budget (caller-controlled p_max).
--     • referral_invites_this_month → anon could read a user's referral count.
--
-- FIX: revoke from PUBLIC + anon (+ authenticated where no client calls it)
-- and keep only the server-side roles that need it. Also assert the effective
-- privileges with has_function_privilege (the earlier migrations only grepped
-- their own text and missed the live PUBLIC grant).
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Lifecycle email queue helper: triggers + service role only ───────────
REVOKE ALL ON FUNCTION public.queue_lifecycle_email(TEXT, UUID, JSONB, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_lifecycle_email(TEXT, UUID, JSONB, TEXT)
  TO service_role;

-- ── 2. Outbox dispatcher: pg_cron (postgres) + service role only ────────────
REVOKE ALL ON FUNCTION public.process_email_outbox(INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_email_outbox(INTEGER)
  TO service_role;

-- ── 3. Deferred credential verification RPC (returns applicant PII) ─────────
REVOKE ALL ON FUNCTION public.verify_credential_by_token(TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_credential_by_token(TEXT)
  TO service_role;

-- ── 4. OTP login rate-limit helper: server-side callers only ────────────────
-- No client code calls this RPC; the p_max argument is caller-controlled, so
-- leaving it anon-callable lets an attacker consume another account's budget.
REVOKE ALL ON FUNCTION public.check_otp_login_rate_limit(TEXT, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_otp_login_rate_limit(TEXT, INTEGER)
  TO service_role;

-- ── 5. Monthly referral counter: signed-in callers + service role only ──────
REVOKE ALL ON FUNCTION public.referral_invites_this_month(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.referral_invites_this_month(UUID)
  TO authenticated, service_role;

-- ── 6. Assertions: effective privileges, not just migration text ────────────
DO $assert$
BEGIN
  IF has_function_privilege('anon', 'public.queue_lifecycle_email(text, uuid, jsonb, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute queue_lifecycle_email';
  END IF;
  IF has_function_privilege('authenticated', 'public.queue_lifecycle_email(text, uuid, jsonb, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not execute queue_lifecycle_email';
  END IF;
  IF has_function_privilege('anon', 'public.process_email_outbox(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute process_email_outbox';
  END IF;
  IF has_function_privilege('authenticated', 'public.process_email_outbox(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not execute process_email_outbox';
  END IF;
  IF has_function_privilege('anon', 'public.verify_credential_by_token(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute verify_credential_by_token';
  END IF;
  IF has_function_privilege('authenticated', 'public.verify_credential_by_token(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not execute verify_credential_by_token';
  END IF;
  IF has_function_privilege('anon', 'public.check_otp_login_rate_limit(text, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute check_otp_login_rate_limit';
  END IF;
  IF has_function_privilege('authenticated', 'public.check_otp_login_rate_limit(text, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not execute check_otp_login_rate_limit';
  END IF;
  IF has_function_privilege('anon', 'public.referral_invites_this_month(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute referral_invites_this_month';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.queue_lifecycle_email(text, uuid, jsonb, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role lost queue_lifecycle_email';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.process_email_outbox(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role lost process_email_outbox';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.verify_credential_by_token(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role lost verify_credential_by_token';
  END IF;

  RAISE NOTICE 'public execute grants locked down (outbox, credential token, OTP helper, referral count)';
END
$assert$;

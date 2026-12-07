-- ═══════════════════════════════════════════════════════════════════════════
-- Resolve drift alerts whose finding is gone — never blanket-close an alert.
--
-- Why: check_security_drift() inserts a security_alerts row when a detector
-- finds something, but nothing ever closes the row when the finding is fixed.
-- Three critical/high rows from 2026-11-18/20 were still open on production
-- while the detectors themselves returned zero rows:
--
--   • anon_reachable_money_rpc      — set_platform_review_fields()
--   • self_writable_trust_column    — platform_reviews.rating
--   • null_unsafe_auth_guard        — create_contract_with_escrow
--
-- The first two were closed in 20270402000000 (grants revoked, rating locked
-- by the BEFORE trigger and registered as a documented exception). The third
-- was hardened in 20270119000016 and the later authoritative redefinition in
-- 20270406000000 keeps `IF auth.uid() IS NULL THEN RAISE EXCEPTION
-- 'Unauthorized'` plus `SET search_path = public`.
--
-- Left open, those rows are worse than noise: the security-alert-notify cron
-- reads the latest unresolved alerts, so a real new finding gets buried under
-- three permanent ones. This migration closes them only after proving, inside
-- the same transaction, that each underlying condition is clear. If any guard
-- has regressed the migration raises and the alerts STAY open — that is the
-- point. Rows are marked resolved (never deleted), so the history remains.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

DO $resolve_stale_alerts$
DECLARE
  v_resolved integer := 0;
  v_remaining integer;
BEGIN
  -- ── Pre-conditions: prove every finding is actually gone ─────────────────
  IF EXISTS (SELECT 1 FROM public.anon_reachable_money_rpc()) THEN
    RAISE EXCEPTION
      'Refusing to resolve alerts: anon_reachable_money_rpc() still reports a finding';
  END IF;

  IF EXISTS (SELECT 1 FROM public.self_writable_trust_columns()) THEN
    RAISE EXCEPTION
      'Refusing to resolve alerts: self_writable_trust_columns() still reports a finding';
  END IF;

  -- create_contract_with_escrow must stay NULL-safe AND unreachable for anon.
  IF NOT EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname = 'create_contract_with_escrow'
       AND p.prosrc LIKE '%auth.uid() IS NULL%'
  ) THEN
    RAISE EXCEPTION
      'Refusing to resolve alerts: create_contract_with_escrow lost its NULL-safe auth guard';
  END IF;

  IF to_regprocedure('public.create_contract_with_escrow(uuid,uuid,uuid,numeric,uuid)') IS NOT NULL
     AND has_function_privilege(
           'anon',
           to_regprocedure('public.create_contract_with_escrow(uuid,uuid,uuid,numeric,uuid)'),
           'EXECUTE'
         ) THEN
    RAISE EXCEPTION
      'Refusing to resolve alerts: create_contract_with_escrow is EXECUTE-granted to anon';
  END IF;

  -- ── Close exactly the three verified findings, matched by category + detail
  --    so an unrelated alert of the same category stays open. ───────────────
  UPDATE public.security_alerts
     SET is_resolved = true,
         resolved_at = now()
   WHERE is_resolved = false
     AND (
       (category = 'anon_reachable_money_rpc'
        AND detail LIKE '%set_platform_review_fields%')
       OR
       (category = 'self_writable_trust_column'
        AND detail LIKE '%platform_reviews.rating%')
       OR
       (category = 'null_unsafe_auth_guard'
        AND detail LIKE '%create_contract_with_escrow%')
     );

  GET DIAGNOSTICS v_resolved = ROW_COUNT;

  -- ── Post-condition: no open row may remain for THESE three findings, so a
  --    duplicate stale row of the same finding cannot survive either. Other
  --    alerts in the same category (different function/column) stay open on
  --    purpose — this migration only clears what it proved. ──────────────────
  SELECT count(*) INTO v_remaining
    FROM public.security_alerts
   WHERE is_resolved = false
     AND (
       (category = 'anon_reachable_money_rpc'
        AND detail LIKE '%set_platform_review_fields%')
       OR
       (category = 'self_writable_trust_column'
        AND detail LIKE '%platform_reviews.rating%')
       OR
       (category = 'null_unsafe_auth_guard'
        AND detail LIKE '%create_contract_with_escrow%')
     );

  IF v_remaining > 0 THEN
    RAISE EXCEPTION
      'Still % open alert(s) for the verified findings — refusing to commit', v_remaining;
  END IF;

  RAISE NOTICE 'Resolved % stale security alert(s); 0 remain open in the verified categories', v_resolved;
END
$resolve_stale_alerts$;

COMMIT;

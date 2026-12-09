-- ═══════════════════════════════════════════════════════════════════════════
-- auto_release_contract — use the canonical service-role detector (2026-12-12)
--
-- `20271212000000` rewrote this RPC with the old guard
-- (`current_setting('request.jwt.claim.role') = 'service_role'`), which the
-- drift monitor flags as a stale JWT-claim check — that setting is not set on
-- current Supabase runtimes, so the guard could silently stop matching.
--
-- This migration keeps the fixed 24 h window from `20271212000000` and swaps
-- only the guard for `public.is_service_role_context()`, the reviewed helper
-- from `20270119000018` (probing both idioms, NULL-safe, anon cannot execute).
-- ═══════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.auto_release_contract(p_contract_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  c_window_hours CONSTANT NUMERIC := 24;
  v_contract RECORD;
  v_delivered_at TIMESTAMPTZ;
  v_elapsed_h NUMERIC;
  v_released BOOLEAN;
BEGIN
  -- Canonical, NULL-safe service-role detection (NOT the stale JWT claim).
  IF NOT public.is_service_role_context() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: service role required');
  END IF;

  SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contract not found');
  END IF;

  IF v_contract.status = 'disputed' OR v_contract.frozen_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contract is disputed or frozen');
  END IF;

  v_delivered_at := v_contract.delivered_at;
  IF v_delivered_at IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contract has not been delivered yet');
  END IF;

  v_elapsed_h := EXTRACT(EPOCH FROM (NOW() - v_delivered_at)) / 3600;
  IF v_elapsed_h < c_window_hours THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Grace period not elapsed: %.1f / %s h', v_elapsed_h, c_window_hours)
    );
  END IF;

  SELECT public.release_escrow(p_contract_id, NULL) INTO v_released;
  IF NOT v_released THEN
    RETURN jsonb_build_object('success', false, 'error', 'Escrow release failed');
  END IF;

  RETURN jsonb_build_object('success', true, 'message', 'Contract auto-released after the fixed 24 h review window');
END $$;

REVOKE ALL ON FUNCTION public.auto_release_contract(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_release_contract(UUID) TO service_role;

-- Assertions — the migration must leave no stale claim guard and keep 24 h.
DO $assert$
DECLARE
  v_def TEXT;
BEGIN
  SELECT pg_get_functiondef('public.auto_release_contract(uuid)'::regprocedure) INTO v_def;
  IF v_def NOT LIKE '%is_service_role_context%' THEN
    RAISE EXCEPTION 'auto_release_contract does not use is_service_role_context()';
  END IF;
  IF v_def LIKE '%request.jwt.claim.role%' THEN
    RAISE EXCEPTION 'auto_release_contract still reads the stale JWT claim';
  END IF;
  IF v_def NOT LIKE '%c_window_hours CONSTANT NUMERIC := 24%' THEN
    RAISE EXCEPTION 'auto_release_contract lost the fixed 24 h window';
  END IF;
END $assert$;

DO $monitor$
DECLARE
  v_n INT;
BEGIN
  IF to_regprocedure('public.stale_jwt_claim_check()') IS NOT NULL THEN
    SELECT count(*) INTO v_n FROM public.stale_jwt_claim_check();
    IF v_n <> 0 THEN
      RAISE EXCEPTION 'stale JWT-claim guards still present: % function(s)', v_n;
    END IF;
  END IF;
END $monitor$;

-- ═══════════════════════════════════════════════════════════════════════════
-- Re-align create_contract_with_escrow, then resolve the alerts it left open.
--
-- Why: check_security_drift() inserts a security_alerts row when a detector
-- finds something, but nothing ever closes the row when the finding is fixed,
-- so three critical/high rows from 2026-11-18/20 were still open on production:
--
--   • anon_reachable_money_rpc      — set_platform_review_fields()
--   • self_writable_trust_column    — platform_reviews.rating
--   • null_unsafe_auth_guard        — create_contract_with_escrow
--
-- The first two were genuinely fixed in 20270402000000 (grants revoked, rating
-- locked by the BEFORE trigger and registered as a documented exception). The
-- third was NOT: the first push of this migration proved the live
-- `create_contract_with_escrow` body no longer contains the NULL-safe guard, so
-- the old `IF p_client_id <> auth.uid()` shape is what production actually
-- carries. The repo has the hardened definition (20270119000016 patch, then the
-- authoritative rewrite in 20270406000000) and its migration version is
-- recorded, but the remote body drifted — the same recorded-but-not-applied
-- pattern the 20271121 reconciliation stub documents.
--
-- The reconciliation stubs say the fix is a NEW migration version that
-- re-states the authoritative definition, which is exactly what this file does
-- before resolving anything. Then it re-proves every condition in the same
-- transaction; if a guard is still broken the migration raises and the alerts
-- STAY open. Rows are marked resolved (never deleted), so history remains.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

-- ─── 1. Re-state the authoritative definition (copy of 20270406000000) ─────
-- ACLs survive CREATE OR REPLACE, so the anon revoke from the live project and
-- the authenticated/service_role grants stay as they are. This is a body
-- re-align, not a grant change.
CREATE OR REPLACE FUNCTION public.create_contract_with_escrow(
  p_project_id uuid,
  p_freelancer_id uuid,
  p_proposal_id uuid,
  p_amount numeric,
  p_client_id uuid
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contract_id uuid;
  v_platform_fee numeric;
  v_freelancer_amount numeric;
  v_proposal record;
  v_authoritative_amount numeric;
BEGIN
  -- NULL-safe: an anonymous caller has no auth.uid(), and NULL <> uuid is
  -- NULL (falsy), so a bare inequality never rejects them.
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_client_id <> auth.uid() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  -- Idempotency: if a contract already exists for this proposal, return it.
  SELECT id INTO v_contract_id
  FROM contracts
  WHERE proposal_id = p_proposal_id
  LIMIT 1;
  IF FOUND THEN
    UPDATE proposals
    SET status = 'hired', updated_at = now()
    WHERE id = p_proposal_id AND status <> 'hired';
    RETURN v_contract_id;
  END IF;

  SELECT * INTO v_proposal
  FROM proposals
  WHERE id = p_proposal_id AND project_id = p_project_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Proposal not found for this project';
  END IF;
  IF v_proposal.freelancer_id <> p_freelancer_id THEN
    RAISE EXCEPTION 'Proposal does not belong to this freelancer';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM projects WHERE id = p_project_id AND client_id = p_client_id
  ) THEN
    RAISE EXCEPTION 'Project does not belong to this client';
  END IF;

  v_authoritative_amount := ROUND(v_proposal.proposed_rate::numeric, 2);
  IF v_authoritative_amount IS NULL OR v_authoritative_amount <= 0 OR v_authoritative_amount > 100000 THEN
    RAISE EXCEPTION 'Invalid contract amount';
  END IF;

  IF p_amount IS NOT NULL AND ROUND(p_amount::numeric, 2) <> v_authoritative_amount THEN
    RAISE EXCEPTION 'Contract amount does not match the proposal amount';
  END IF;

  -- 5% is withheld from the freelancer at release. Store the net so the
  -- contract row never overstates what the freelancer will receive.
  v_platform_fee := ROUND(v_authoritative_amount * 0.05, 2);
  v_freelancer_amount := v_authoritative_amount - v_platform_fee;

  INSERT INTO contracts (
    project_id, proposal_id, freelancer_id, client_id,
    amount, platform_fee, freelancer_amount, status, escrow_funded
  ) VALUES (
    p_project_id, p_proposal_id, p_freelancer_id, p_client_id,
    v_authoritative_amount, v_platform_fee, v_freelancer_amount, 'pending', false
  )
  RETURNING id INTO v_contract_id;

  INSERT INTO escrow (contract_id, client_id, freelancer_id, amount, status)
  VALUES (v_contract_id, p_client_id, p_freelancer_id, v_authoritative_amount, 'pending');

  UPDATE proposals
  SET status = 'hired', updated_at = now()
  WHERE id = p_proposal_id;
  UPDATE proposals
  SET status = 'rejected', updated_at = now()
  WHERE project_id = p_project_id AND status = 'pending' AND id <> p_proposal_id;

  RETURN v_contract_id;
END;
$$;

-- ─── 2. Prove every finding is gone, then close only those alerts ──────────
DO $resolve_stale_alerts$
DECLARE
  v_resolved integer := 0;
  v_remaining integer;
BEGIN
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

  RAISE NOTICE 'Resolved % stale security alert(s); 0 remain open for the verified findings', v_resolved;
END
$resolve_stale_alerts$;

COMMIT;

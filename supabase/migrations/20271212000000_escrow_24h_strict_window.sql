-- ═══════════════════════════════════════════════════════════════════════════
-- ESCROW REVIEW WINDOW — FIXED 24 HOURS, STRICT AUTO-RELEASE (2026-12-12)
--
-- Policy change (founder): the client review window drops from 72 hours to a
-- fixed 24 hours. The client can approve early, but can NOT extend the window.
-- After 24 hours from delivery the escrow releases automatically to the
-- freelancer — no manual step, no extension, no exception.
--
-- Why this shape:
--   1. The window is a CONSTANT in SQL (24), not a stored preference. Any
--      stored value (legacy 72, old overrides, scripted 1h) is ignored by the
--      release RPCs, so the money rule cannot be changed by data drift.
--   2. set_auto_release_hours still exists (old clients call it) but now only
--      accepts 24 and returns an explicit refusal for anything else — a silent
--      success would let the UI claim an extension that does not exist.
--   3. A BEFORE INSERT/UPDATE trigger pins contracts.auto_release_hours = 24,
--      so neither the dashboard nor a service-role script can park a contract
--      on a longer window.
--   4. The cron drops from hourly to every 5 minutes, so "strictly after 24h"
--      means release within 5 minutes of the deadline (was up to 60).
--   5. Both parties see the same deadline: delivered_at + 24h, read from rows
--      they already may SELECT. No new read surface.
--
-- Timer base is unchanged: delivered_at is stamped at delivery only. How long
-- the work took never matters. Dispute / freeze still blocks auto-release.
-- ═══════════════════════════════════════════════════════════════════════════

-- ────────────────────────────────────────────────────────────────────────────
-- 0) Column default + backfill of legacy windows
-- ────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.contracts
  ALTER COLUMN auto_release_hours SET DEFAULT 24;

UPDATE public.contracts
SET auto_release_hours = 24
WHERE auto_release_hours IS DISTINCT FROM 24;

-- Milestone-level legacy values (72 was written into each delivered milestone).
UPDATE public.contracts
SET milestones = (
  SELECT jsonb_agg(
    CASE
      WHEN jsonb_typeof(elem) = 'object' AND elem ? 'auto_release_hours'
        THEN jsonb_set(elem, '{auto_release_hours}', '24'::jsonb)
      ELSE elem
    END
    ORDER BY ord
  )
  FROM jsonb_array_elements(milestones) WITH ORDINALITY AS t(elem, ord)
)
WHERE jsonb_typeof(milestones) = 'array'
  AND jsonb_array_length(milestones) > 0
  AND milestones::text LIKE '%auto_release_hours%';

-- ────────────────────────────────────────────────────────────────────────────
-- 1) Pin contracts.auto_release_hours = 24 on every write
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pin_auto_release_24h()
RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.auto_release_hours := 24;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pin_auto_release_24h ON public.contracts;
CREATE TRIGGER pin_auto_release_24h
  BEFORE INSERT OR UPDATE ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.pin_auto_release_24h();

-- ────────────────────────────────────────────────────────────────────────────
-- 2) mark_milestone_status — delivery stamps delivered_at + fixed 24h window
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.mark_milestone_status(
  p_contract_id UUID,
  p_milestone_index INT,
  p_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_contract RECORD;
  v_milestones JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthenticated');
  END IF;

  SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contract not found');
  END IF;

  IF v_contract.client_id <> auth.uid() AND v_contract.freelancer_id <> auth.uid() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: not a party to this contract');
  END IF;

  IF v_contract.status = 'disputed' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Milestone actions are frozen while this contract is in dispute');
  END IF;

  IF p_status NOT IN ('pending', 'in_progress', 'completed', 'delivered') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid milestone status');
  END IF;

  IF v_contract.milestones IS NULL OR jsonb_typeof(v_contract.milestones) <> 'array' THEN
    RETURN jsonb_build_object('success', false, 'error', 'No milestones on this contract');
  END IF;

  IF p_milestone_index < 0 OR p_milestone_index >= jsonb_array_length(v_contract.milestones) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Milestone index out of range');
  END IF;

  v_milestones := jsonb_set(v_contract.milestones, ARRAY[p_milestone_index::TEXT, 'status'], to_jsonb(p_status));

  -- Delivery starts the timer. The window is always 24 hours.
  IF p_status = 'delivered' THEN
    v_milestones := jsonb_set(v_milestones, ARRAY[p_milestone_index::TEXT, 'delivered_at'], to_jsonb(now()));
    v_milestones := jsonb_set(v_milestones, ARRAY[p_milestone_index::TEXT, 'auto_release_hours'], to_jsonb(24));
  END IF;

  UPDATE public.contracts SET milestones = v_milestones, updated_at = NOW() WHERE id = p_contract_id;

  RETURN jsonb_build_object(
    'success', true,
    'milestones', v_milestones,
    'auto_release_hours', 24
  );
END $$;

REVOKE ALL ON FUNCTION public.mark_milestone_status(UUID, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_milestone_status(UUID, INT, TEXT) TO authenticated;

-- ────────────────────────────────────────────────────────────────────────────
-- 3) mark_contract_delivered — same fixed 24h window for full contracts
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.mark_contract_delivered(p_contract_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_contract RECORD;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthenticated');
  END IF;

  SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contract not found');
  END IF;

  IF v_contract.freelancer_id IS DISTINCT FROM auth.uid() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: only the freelancer can mark delivery');
  END IF;

  IF v_contract.status IN ('completed', 'cancelled') THEN
    RETURN jsonb_build_object('success', false, 'error', 'This contract is already closed');
  END IF;
  IF v_contract.status = 'disputed' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Milestone actions are frozen while this contract is in dispute');
  END IF;
  IF v_contract.frozen_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'This contract is frozen pending review');
  END IF;
  IF NOT v_contract.escrow_funded THEN
    RETURN jsonb_build_object('success', false, 'error', 'Escrow is not funded yet — fund the escrow before delivering');
  END IF;

  IF v_contract.milestones IS NOT NULL AND jsonb_typeof(v_contract.milestones) = 'array'
     AND jsonb_array_length(v_contract.milestones) > 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Use per-milestone delivery for milestone contracts');
  END IF;

  -- Idempotent: re-delivery refreshes the timer (new files = new review window).
  UPDATE public.contracts
  SET delivered_at = NOW(),
      auto_release_hours = 24,
      updated_at = NOW()
  WHERE id = p_contract_id;

  PERFORM public._refund_notify(v_contract.client_id, 'milestone',
    'Work delivered — 24 hours to review',
    'The freelancer has delivered the full project. The escrow releases automatically 24 hours after delivery. Approve sooner from the workspace if the work is correct.',
    '/client/workspace?contract=' || p_contract_id::TEXT,
    jsonb_build_object('contract_id', p_contract_id));

  RETURN jsonb_build_object(
    'success', true,
    'delivered_at', now(),
    'auto_release_hours', 24,
    'release_at', now() + INTERVAL '24 hours'
  );
END $$;

REVOKE ALL ON FUNCTION public.mark_contract_delivered(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_contract_delivered(UUID) TO authenticated;

-- ────────────────────────────────────────────────────────────────────────────
-- 4) set_auto_release_hours — fixed window. 24 is a no-op; anything else is a
--    hard refusal with a reason the UI can show verbatim.
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_auto_release_hours(
  p_contract_id UUID,
  p_hours INT
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_contract RECORD;
  v_milestones JSONB;
  v_idx INT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthenticated');
  END IF;

  SELECT * INTO v_contract FROM public.contracts WHERE id = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contract not found');
  END IF;

  IF v_contract.client_id <> auth.uid() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized: only the client can set the auto-release window');
  END IF;

  IF p_hours IS DISTINCT FROM 24 THEN
    RETURN jsonb_build_object(
      'success', false,
      'fixed_hours', 24,
      'error', 'The escrow review window is fixed at 24 hours and cannot be extended'
    );
  END IF;

  -- Normalise any legacy milestone value back to 24 (idempotent).
  IF v_contract.milestones IS NOT NULL AND jsonb_typeof(v_contract.milestones) = 'array'
     AND jsonb_array_length(v_contract.milestones) > 0 THEN
    v_milestones := v_contract.milestones;
    FOR v_idx IN 0 .. jsonb_array_length(v_milestones) - 1 LOOP
      v_milestones := jsonb_set(v_milestones, ARRAY[v_idx::TEXT, 'auto_release_hours'], to_jsonb(24));
    END LOOP;
    UPDATE public.contracts
    SET milestones = v_milestones, auto_release_hours = 24, updated_at = NOW()
    WHERE id = p_contract_id;
    RETURN jsonb_build_object('success', true, 'auto_release_hours', 24, 'milestones', v_milestones);
  END IF;

  UPDATE public.contracts
  SET auto_release_hours = 24, updated_at = NOW()
  WHERE id = p_contract_id;

  RETURN jsonb_build_object('success', true, 'auto_release_hours', 24);
END $$;

REVOKE ALL ON FUNCTION public.set_auto_release_hours(UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_auto_release_hours(UUID, INT) TO authenticated;

-- ────────────────────────────────────────────────────────────────────────────
-- 5) auto_release_milestone — window is the constant 24, stored value ignored
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.auto_release_milestone(
  p_contract_id UUID,
  p_milestone_index INT
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  c_window_hours CONSTANT NUMERIC := 24;
  v_contract RECORD;
  v_milestones JSONB;
  v_milestone JSONB;
  v_delivered_at TIMESTAMPTZ;
  v_elapsed_h NUMERIC;
  v_all_released BOOLEAN;
  v_release_result BOOLEAN;
BEGIN
  SELECT * INTO v_contract
  FROM public.contracts
  WHERE id = p_contract_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contract not found');
  END IF;

  IF v_contract.status = 'disputed' OR v_contract.frozen_at IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contract is disputed or frozen');
  END IF;

  v_milestones := COALESCE(v_contract.milestones, '[]'::jsonb);
  IF p_milestone_index < 0 OR p_milestone_index >= jsonb_array_length(v_milestones) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Milestone index out of range');
  END IF;

  v_milestone := v_milestones -> p_milestone_index;

  IF v_milestone->>'status' <> 'delivered' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Milestone is not in delivered state');
  END IF;

  v_delivered_at := (v_milestone->>'delivered_at')::TIMESTAMPTZ;
  IF v_delivered_at IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Milestone has no delivered_at timestamp');
  END IF;

  v_elapsed_h := EXTRACT(EPOCH FROM (NOW() - v_delivered_at)) / 3600;
  IF v_elapsed_h < c_window_hours THEN
    RETURN jsonb_build_object(
      'success', false, 'error',
      format('Grace period not elapsed: %.1f / %s h', v_elapsed_h, c_window_hours)
    );
  END IF;

  v_milestones := jsonb_set(
    v_milestones,
    ARRAY[p_milestone_index::TEXT, 'status'],
    '"released"'::jsonb
  );

  SELECT bool_and((elem->>'status') IN ('released', 'paid', 'completed'))
  INTO v_all_released
  FROM jsonb_array_elements(v_milestones) AS elem;

  UPDATE public.contracts
  SET milestones = v_milestones, updated_at = NOW()
  WHERE id = p_contract_id;

  IF v_all_released THEN
    IF EXISTS (SELECT 1 FROM public.escrow WHERE contract_id = p_contract_id AND status = 'funded' FOR UPDATE) THEN
      BEGIN
        SELECT public.release_escrow(p_contract_id, v_contract.client_id) INTO v_release_result;
      EXCEPTION
        WHEN OTHERS THEN
          RETURN jsonb_build_object(
            'success', true, 'all_released', true, 'escrow_released', false,
            'message', 'All milestones auto-released but escrow release failed: ' || SQLERRM
          );
      END;
      RETURN jsonb_build_object(
        'success', true, 'all_released', true, 'escrow_released', v_release_result,
        'message', 'All milestones auto-released; escrow fully released'
      );
    ELSE
      RETURN jsonb_build_object(
        'success', true, 'all_released', true, 'escrow_released', false,
        'message', 'All milestones auto-released but escrow is not funded yet'
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'success', true, 'all_released', false,
    'message', format('Milestone %s auto-released after 24 h', p_milestone_index)
  );
END $$;

REVOKE ALL ON FUNCTION public.auto_release_milestone(UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_release_milestone(UUID, INT) TO service_role;

-- ────────────────────────────────────────────────────────────────────────────
-- 6) auto_release_contract — same constant 24
-- ────────────────────────────────────────────────────────────────────────────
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
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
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

-- ────────────────────────────────────────────────────────────────────────────
-- 7) Cron: every 5 minutes (was hourly at :05) so the release lands within
--    5 minutes of the 24-hour deadline.
-- ────────────────────────────────────────────────────────────────────────────
DO $cron$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'growlancer-milestone-auto-release') THEN
    PERFORM cron.schedule('growlancer-milestone-auto-release', '*/5 * * * *',
      $job$SELECT public.process_milestone_auto_release();$job$);
  ELSE
    PERFORM cron.alter_job(
      (SELECT jobid FROM cron.job WHERE jobname = 'growlancer-milestone-auto-release'),
      schedule := '*/5 * * * *'
    );
  END IF;
END $cron$;

-- ────────────────────────────────────────────────────────────────────────────
-- 8) Assertions — fail the migration if the fixed window is not in force
-- ────────────────────────────────────────────────────────────────────────────
DO $assert$
DECLARE
  v_def TEXT;
  v_sched TEXT;
BEGIN
  SELECT pg_get_functiondef('public.auto_release_milestone(uuid,integer)'::regprocedure) INTO v_def;
  IF v_def NOT LIKE '%c_window_hours CONSTANT NUMERIC := 24%' THEN
    RAISE EXCEPTION 'auto_release_milestone does not enforce the fixed 24 h window';
  END IF;

  SELECT pg_get_functiondef('public.auto_release_contract(uuid)'::regprocedure) INTO v_def;
  IF v_def NOT LIKE '%c_window_hours CONSTANT NUMERIC := 24%' THEN
    RAISE EXCEPTION 'auto_release_contract does not enforce the fixed 24 h window';
  END IF;

  SELECT pg_get_functiondef('public.set_auto_release_hours(uuid,integer)'::regprocedure) INTO v_def;
  IF v_def NOT LIKE '%cannot be extended%' THEN
    RAISE EXCEPTION 'set_auto_release_hours still allows a custom window';
  END IF;

  SELECT schedule INTO v_sched FROM cron.job WHERE jobname = 'growlancer-milestone-auto-release';
  IF v_sched IS DISTINCT FROM '*/5 * * * *' THEN
    RAISE EXCEPTION 'milestone auto-release cron is not running every 5 minutes (got %)', v_sched;
  END IF;
END $assert$;

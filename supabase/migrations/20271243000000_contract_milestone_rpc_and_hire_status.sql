-- Fix the browser workflow gaps found in the live end-to-end pass:
--
-- 1. `contracts` has no UPDATE policy for clients/freelancers, so the 30/40/30
--    milestone template and manual milestone edits in the workspace silently
--    updated 0 rows (PostgREST still returned 204). Milestones now change only
--    through a security-definer RPC that validates the caller is a party to
--    the contract.
-- 2. Hiring kept the project `open`, so it stayed in the public feed and a
--    second freelancer could be hired. Hiring now requires an open project and
--    moves it to `in_progress` (private) immediately.
-- 3. Releasing escrow marks the contract `completed`, but the project stayed
--    `in_progress`, so the completed public proof page never appeared. A
--    trigger now mirrors contract completion to the project.

-- ─── 1. Milestone mutations (party-checked, atomic) ─────────────────────────

CREATE OR REPLACE FUNCTION public.mutate_contract_milestones(
  p_contract_id uuid,
  p_action text,
  p_index integer DEFAULT NULL,
  p_milestone jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_contract public.contracts%ROWTYPE;
  v_milestones jsonb;
  v_len integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_contract
  FROM public.contracts
  WHERE id = p_contract_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contract not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_uid <> v_contract.client_id AND v_uid <> v_contract.freelancer_id THEN
    RAISE EXCEPTION 'Not a contract participant' USING ERRCODE = '42501';
  END IF;

  v_milestones := CASE
    WHEN jsonb_typeof(v_contract.milestones) = 'array' THEN v_contract.milestones
    ELSE '[]'::jsonb
  END;
  v_len := jsonb_array_length(v_milestones);

  IF p_action = 'add' THEN
    IF p_milestone IS NULL OR jsonb_typeof(p_milestone) <> 'object' THEN
      RAISE EXCEPTION 'Milestone must be a JSON object';
    END IF;
    IF v_len >= 50 THEN
      RAISE EXCEPTION 'A contract can have at most 50 milestones';
    END IF;
    v_milestones := v_milestones || jsonb_build_array(
      p_milestone || jsonb_build_object('status', COALESCE(p_milestone->>'status', 'pending'))
    );
  ELSIF p_action = 'update' THEN
    IF p_index IS NULL OR p_index < 0 OR p_index >= v_len THEN
      RAISE EXCEPTION 'Milestone index out of bounds';
    END IF;
    IF p_milestone IS NULL OR jsonb_typeof(p_milestone) <> 'object' THEN
      RAISE EXCEPTION 'Updates must be a JSON object';
    END IF;
    v_milestones := jsonb_set(
      v_milestones,
      ARRAY[p_index::text],
      (v_milestones->p_index) || p_milestone,
      false
    );
  ELSIF p_action = 'remove' THEN
    IF p_index IS NULL OR p_index < 0 OR p_index >= v_len THEN
      RAISE EXCEPTION 'Milestone index out of bounds';
    END IF;
    v_milestones := v_milestones - p_index;
  ELSE
    RAISE EXCEPTION 'Unsupported milestone action: %', p_action;
  END IF;

  UPDATE public.contracts
  SET milestones = v_milestones,
      updated_at = NOW()
  WHERE id = p_contract_id;

  RETURN v_milestones;
END;
$$;

REVOKE ALL ON FUNCTION public.mutate_contract_milestones(uuid, text, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mutate_contract_milestones(uuid, text, integer, jsonb) TO authenticated, service_role;

-- ─── 2. Hiring must move the project out of the public feed ─────────────────

CREATE OR REPLACE FUNCTION public.create_contract_with_escrow(
  p_project_id uuid,
  p_freelancer_id uuid,
  p_proposal_id uuid,
  p_amount numeric,
  p_client_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contract_id uuid;
  v_platform_fee numeric;
  v_freelancer_amount numeric;
  v_proposal record;
  v_project record;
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

  SELECT * INTO v_project
  FROM projects
  WHERE id = p_project_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found';
  END IF;
  IF v_project.client_id <> p_client_id THEN
    RAISE EXCEPTION 'Project does not belong to this client';
  END IF;
  IF v_project.status <> 'open' THEN
    RAISE EXCEPTION 'This project is no longer open for hiring';
  END IF;

  -- One live contract per project: the project leaves the public feed as soon
  -- as a freelancer is hired, so nobody else can be hired on the same project.
  IF EXISTS (
    SELECT 1 FROM contracts
    WHERE project_id = p_project_id AND status IN ('pending', 'active')
  ) THEN
    RAISE EXCEPTION 'This project already has an active or pending contract';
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

  -- The ongoing project is now private (client, contract party, applicants).
  UPDATE projects
  SET status = 'in_progress', updated_at = now()
  WHERE id = p_project_id;

  RETURN v_contract_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_contract_with_escrow(uuid, uuid, uuid, numeric, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_contract_with_escrow(uuid, uuid, uuid, numeric, uuid) TO authenticated, service_role;

-- ─── 3. Contract completion makes the project completed (public proof) ──────

CREATE OR REPLACE FUNCTION public.sync_project_status_on_contract_complete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
    UPDATE public.projects
    SET status = 'completed', updated_at = now()
    WHERE id = NEW.project_id
      AND status NOT IN ('completed', 'cancelled');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_projects_sync_on_contract_complete ON public.contracts;
CREATE TRIGGER trg_projects_sync_on_contract_complete
AFTER UPDATE OF status ON public.contracts
FOR EACH ROW
EXECUTE FUNCTION public.sync_project_status_on_contract_complete();

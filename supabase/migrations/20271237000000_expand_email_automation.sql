-- Expand lifecycle email automation to every client <-> freelancer activity.
--
-- The database is the source of truth: each trigger below queues a row in
-- email_outbox, and pg_cron dispatches it to the email-outbox worker, which
-- sends the branded template and mirrors an in-app notification. The admin
-- only watches these in /admin/emails.
--
-- Newly automated (both sides where relevant):
--   project_created     → client (project published receipt)
--   proposal_submitted  → freelancer (proposal sent receipt)
--   project_invitation  → invited freelancer
--   escrow_funded       → freelancer (start work)
--   project_started     → client (escrow funded receipt)
--   milestone_update    → client (milestone submitted / released)
--   review_request      → both parties when the project completes
--   project_completed   → freelancer AND client

-- ── Fix get_email_log_stats for service-role callers ───────────────────────
-- auth.uid() is null for a service-role call, so the old guard raised
-- "not authenticated" and broke the admin Emails page. Admin access is checked
-- in the email-admin edge function (profiles_private.is_admin) before this RPC
-- is ever reached; service_role is trusted explicitly here.
CREATE OR REPLACE FUNCTION public.get_email_log_stats(
  p_since timestamptz DEFAULT (now() - interval '30 days')
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_admin boolean;
  v_result   jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(is_admin, false) INTO v_is_admin
    FROM public.profiles_private
    WHERE id = auth.uid();

    IF NOT COALESCE(v_is_admin, false) THEN
      RAISE EXCEPTION 'admin only' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT jsonb_build_object(
    'total',      count(*),
    'queued',     count(*) FILTER (WHERE status = 'queued'),
    'processing', count(*) FILTER (WHERE status = 'processing'),
    'sent',       count(*) FILTER (WHERE status = 'sent'),
    'delivered',  count(*) FILTER (WHERE status = 'delivered'),
    'deferred',   count(*) FILTER (WHERE status = 'deferred'),
    'bounced',    count(*) FILTER (WHERE status IN ('bounced', 'blocked')),
    'failed',     count(*) FILTER (WHERE status = 'failed'),
    'since',      p_since
  ) INTO v_result
  FROM public.email_logs
  WHERE created_at >= p_since;

  RETURN v_result;
END;
$$;

-- ── Project published → confirm to the client ───────────────────────────────
CREATE OR REPLACE FUNCTION public.trg_email_project_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.client_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM public.queue_lifecycle_email(
    'project_created',
    NEW.client_id,
    jsonb_build_object(
      'project_id', NEW.id,
      'project_title', NEW.title,
      'budget', COALESCE(NEW.budget_min, NEW.budget_max),
      'status', COALESCE(NEW.status, 'open')
    ),
    'project_created:' || NEW.id::text
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_project_created ON public.projects;
CREATE TRIGGER trg_email_project_created
  AFTER INSERT ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_project_created();

-- ── Proposal sent → receipt to the freelancer ──────────────────────────────
-- (existing trigger tells the client; this one confirms to the freelancer)
CREATE OR REPLACE FUNCTION public.trg_email_proposal_submitted()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_project RECORD;
BEGIN
  IF NEW.freelancer_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT id, title INTO v_project
  FROM public.projects WHERE id = NEW.project_id;

  PERFORM public.queue_lifecycle_email(
    'proposal_submitted',
    NEW.freelancer_id,
    jsonb_build_object(
      'proposal_id', NEW.id,
      'project_id', NEW.project_id,
      'project_title', v_project.title,
      'bid_amount', NEW.proposed_rate
    ),
    'proposal_submitted:' || NEW.id::text
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_proposal_submitted ON public.proposals;
CREATE TRIGGER trg_email_proposal_submitted
  AFTER INSERT ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_proposal_submitted();

-- ── Project invitation → invited freelancer ────────────────────────────────
CREATE OR REPLACE FUNCTION public.trg_email_invite_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_project RECORD;
BEGIN
  IF NEW.freelancer_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT id, title, client_id, budget_min, budget_max INTO v_project
  FROM public.projects WHERE id = NEW.project_id;

  PERFORM public.queue_lifecycle_email(
    'project_invitation',
    NEW.freelancer_id,
    jsonb_build_object(
      'invite_id', NEW.id,
      'project_id', NEW.project_id,
      'project_title', v_project.title,
      'client_id', COALESCE(v_project.client_id, NEW.client_id),
      'budget', COALESCE(v_project.budget_min, v_project.budget_max)
    ),
    'project_invitation:' || NEW.id::text
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_invite_created ON public.invites;
CREATE TRIGGER trg_email_invite_created
  AFTER INSERT ON public.invites
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_invite_created();

-- ── Escrow funded → freelancer can start + client gets confirmation ────────
CREATE OR REPLACE FUNCTION public.trg_email_escrow_funded()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_title TEXT;
BEGIN
  IF NOT COALESCE(NEW.escrow_funded, false) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND COALESCE(OLD.escrow_funded, false) THEN
    RETURN NEW;
  END IF;

  SELECT title INTO v_title FROM public.projects WHERE id = NEW.project_id;

  IF NEW.freelancer_id IS NOT NULL THEN
    PERFORM public.queue_lifecycle_email(
      'escrow_funded',
      NEW.freelancer_id,
      jsonb_build_object(
        'contract_id', NEW.id,
        'project_id', NEW.project_id,
        'project_title', v_title,
        'amount', NEW.amount
      ),
      'escrow_funded:' || NEW.id::text || ':freelancer'
    );
  END IF;

  IF NEW.client_id IS NOT NULL THEN
    PERFORM public.queue_lifecycle_email(
      'project_started',
      NEW.client_id,
      jsonb_build_object(
        'contract_id', NEW.id,
        'project_id', NEW.project_id,
        'project_title', v_title,
        'amount', NEW.amount
      ),
      'project_started:' || NEW.id::text || ':client'
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_escrow_funded ON public.contracts;
CREATE TRIGGER trg_email_escrow_funded
  AFTER INSERT OR UPDATE OF escrow_funded ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_escrow_funded();

-- ── Milestone submitted / released → tell the client ───────────────────────
CREATE OR REPLACE FUNCTION public.trg_email_milestone_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contract RECORD;
  v_project_title TEXT;
  v_status TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF NEW.status NOT IN ('submitted', 'released', 'approved') THEN
    RETURN NEW;
  END IF;

  SELECT c.client_id, c.project_id INTO v_contract
  FROM public.contracts c WHERE c.id = NEW.contract_id;
  IF v_contract.client_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT title INTO v_project_title FROM public.projects WHERE id = NEW.project_id;
  v_status := CASE WHEN NEW.status = 'released' THEN 'released' ELSE NEW.status END;

  PERFORM public.queue_lifecycle_email(
    'milestone_update',
    v_contract.client_id,
    jsonb_build_object(
      'milestone_id', NEW.id,
      'contract_id', NEW.contract_id,
      'project_id', NEW.project_id,
      'project_title', v_project_title,
      'milestone_title', NEW.title,
      'status', v_status,
      'amount', NEW.amount
    ),
    'milestone_update:' || NEW.id::text || ':client:' || v_status
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_milestone_events ON public.milestones;
CREATE TRIGGER trg_email_milestone_events
  AFTER INSERT OR UPDATE OF status ON public.milestones
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_milestone_events();

-- ── Project completed → both sides get completion + review request ─────────
CREATE OR REPLACE FUNCTION public.trg_email_project_completed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contract RECORD;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status OR NEW.status <> 'completed' THEN
    RETURN NEW;
  END IF;

  FOR v_contract IN
    SELECT c.freelancer_id, c.client_id, c.amount, c.id
    FROM public.contracts c
    WHERE c.project_id = NEW.id
  LOOP
    IF v_contract.freelancer_id IS NOT NULL THEN
      PERFORM public.queue_lifecycle_email(
        'project_completed',
        v_contract.freelancer_id,
        jsonb_build_object(
          'project_id', NEW.id,
          'project_title', NEW.title,
          'contract_id', v_contract.id,
          'amount', v_contract.amount
        ),
        'project_completed:' || NEW.id::text || ':' || v_contract.freelancer_id::text
      );
      PERFORM public.queue_lifecycle_email(
        'review_request',
        v_contract.freelancer_id,
        jsonb_build_object(
          'project_id', NEW.id,
          'project_title', NEW.title,
          'contract_id', v_contract.id
        ),
        'review_request:' || NEW.id::text || ':' || v_contract.freelancer_id::text
      );
    END IF;

    IF v_contract.client_id IS NOT NULL THEN
      PERFORM public.queue_lifecycle_email(
        'project_completed',
        v_contract.client_id,
        jsonb_build_object(
          'project_id', NEW.id,
          'project_title', NEW.title,
          'contract_id', v_contract.id,
          'amount', v_contract.amount
        ),
        'project_completed:' || NEW.id::text || ':' || v_contract.client_id::text
      );
      PERFORM public.queue_lifecycle_email(
        'review_request',
        v_contract.client_id,
        jsonb_build_object(
          'project_id', NEW.id,
          'project_title', NEW.title,
          'contract_id', v_contract.id
        ),
        'review_request:' || NEW.id::text || ':' || v_contract.client_id::text
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_project_completed ON public.projects;
CREATE TRIGGER trg_email_project_completed
  AFTER UPDATE OF status ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_project_completed();

-- Keep the public/anon surface closed for every new trigger function.
REVOKE ALL ON FUNCTION public.trg_email_project_created() FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_email_proposal_submitted() FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_email_invite_created() FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_email_escrow_funded() FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_email_milestone_events() FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_email_project_completed() FROM anon, authenticated;

-- Lifecycle email automation
--
-- Until now the lifecycle emails (proposal received, accepted, review, dispute,
-- project completed) were sent only when the browser happened to call an edge
-- function at the right moment. If the tab closed, the request failed, or the
-- action came from the API, the other side never heard about it.
--
-- This migration makes the database the source of truth:
--   * a trigger writes a durable row into public.email_outbox
--   * pg_cron dispatches pending rows to the email-outbox function once a minute
--   * the function resolves the recipient, renders the shared template and
--     writes the audit row in email_logs
--
-- The same idempotency keys as the existing app calls are used, and the worker
-- also checks email_logs before sending, so a user who was already emailed by
-- the app never gets a duplicate.

CREATE TABLE IF NOT EXISTS public.email_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event TEXT NOT NULL,
  recipient_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'dispatched', 'sent', 'failed', 'skipped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  dispatched_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_email_outbox_pending
  ON public.email_outbox (created_at)
  WHERE status IN ('pending', 'dispatched');

ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;
-- No policies: only SECURITY DEFINER functions and the service role reach it.
REVOKE ALL ON public.email_outbox FROM anon, authenticated;

-- ── Queue helper ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.queue_lifecycle_email(
  p_event TEXT,
  p_recipient UUID,
  p_payload JSONB,
  p_key TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF p_recipient IS NULL OR p_key IS NULL OR p_key = '' THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.email_outbox (event, recipient_id, payload, idempotency_key)
  VALUES (p_event, p_recipient, COALESCE(p_payload, '{}'::jsonb), p_key)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.queue_lifecycle_email(TEXT, UUID, JSONB, TEXT) FROM anon, authenticated;

-- ── Triggers ────────────────────────────────────────────────────────────────

-- A freelancer applied: tell the client.
CREATE OR REPLACE FUNCTION public.trg_email_proposal_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_project RECORD;
BEGIN
  SELECT id, client_id, title INTO v_project
  FROM public.projects WHERE id = NEW.project_id;

  IF v_project.client_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM public.queue_lifecycle_email(
    'proposal_received',
    v_project.client_id,
    jsonb_build_object(
      'proposal_id', NEW.id,
      'project_id', NEW.project_id,
      'project_title', v_project.title,
      'freelancer_id', NEW.freelancer_id,
      'bid_amount', NEW.proposed_rate
    ),
    'proposal_received:' || NEW.id::text
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_proposal_created ON public.proposals;
CREATE TRIGGER trg_email_proposal_created
  AFTER INSERT ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_proposal_created();

-- The client accepted or rejected: tell the freelancer, once.
CREATE OR REPLACE FUNCTION public.trg_email_proposal_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_project RECORD;
  v_event TEXT;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF NEW.status NOT IN ('accepted', 'rejected') THEN
    RETURN NEW;
  END IF;

  SELECT id, client_id, title INTO v_project
  FROM public.projects WHERE id = NEW.project_id;

  v_event := CASE WHEN NEW.status = 'accepted' THEN 'proposal_accepted' ELSE 'proposal_rejected' END;

  PERFORM public.queue_lifecycle_email(
    v_event,
    NEW.freelancer_id,
    jsonb_build_object(
      'proposal_id', NEW.id,
      'project_id', NEW.project_id,
      'project_title', v_project.title,
      'client_id', v_project.client_id
    ),
    v_event || ':' || NEW.id::text
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_proposal_status ON public.proposals;
CREATE TRIGGER trg_email_proposal_status
  AFTER UPDATE OF status ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_proposal_status();

-- A review landed: tell the person who was reviewed.
CREATE OR REPLACE FUNCTION public.trg_email_review_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.reviewee_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM public.queue_lifecycle_email(
    'review_received',
    NEW.reviewee_id,
    jsonb_build_object(
      'review_id', NEW.id,
      'contract_id', NEW.contract_id,
      'rating', NEW.rating
    ),
    'review_received:' || NEW.id::text
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_review_created ON public.reviews;
CREATE TRIGGER trg_email_review_created
  AFTER INSERT ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_review_created();

-- A dispute opened or resolved: tell both parties, not only the caller.
CREATE OR REPLACE FUNCTION public.trg_email_dispute_changed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_event := 'dispute_opened';
  ELSIF NEW.status IS NOT DISTINCT FROM OLD.status
        OR NEW.status NOT IN ('resolved_refunded', 'resolved_released') THEN
    RETURN NEW;
  ELSE
    v_event := 'dispute_resolved';
  END IF;

  IF NEW.client_id IS NOT NULL THEN
    PERFORM public.queue_lifecycle_email(
      v_event,
      NEW.client_id,
      jsonb_build_object(
        'dispute_id', NEW.id,
        'contract_id', NEW.contract_id,
        'role', 'client',
        'reason', NEW.reason,
        'resolution', NEW.decision,
        'outcome', NEW.status
      ),
      v_event || ':' || NEW.id::text || ':client'
    );
  END IF;

  IF NEW.freelancer_id IS NOT NULL THEN
    PERFORM public.queue_lifecycle_email(
      v_event,
      NEW.freelancer_id,
      jsonb_build_object(
        'dispute_id', NEW.id,
        'contract_id', NEW.contract_id,
        'role', 'freelancer',
        'reason', NEW.reason,
        'resolution', NEW.decision,
        'outcome', NEW.status
      ),
      v_event || ':' || NEW.id::text || ':freelancer'
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_dispute_changed ON public.disputes;
CREATE TRIGGER trg_email_dispute_changed
  AFTER INSERT OR UPDATE OF status ON public.disputes
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_dispute_changed();

-- A milestone was released: the freelancer gets the money note even if the
-- client closed the tab right after clicking release.
CREATE OR REPLACE FUNCTION public.trg_email_milestone_released()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_project RECORD;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status OR NEW.status NOT IN ('released', 'approved') THEN
    RETURN NEW;
  END IF;
  SELECT p.title, c.freelancer_id INTO v_project
  FROM public.projects p
  JOIN public.contracts c ON c.id = NEW.contract_id
  WHERE p.id = NEW.project_id;

  IF v_project.freelancer_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM public.queue_lifecycle_email(
    'milestone_released',
    v_project.freelancer_id,
    jsonb_build_object(
      'milestone_id', NEW.id,
      'contract_id', NEW.contract_id,
      'project_id', NEW.project_id,
      'project_title', v_project.title,
      'milestone_title', NEW.title,
      'amount', NEW.amount
    ),
    'milestone_released:' || NEW.id::text
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_milestone_released ON public.milestones;
CREATE TRIGGER trg_email_milestone_released
  AFTER UPDATE OF status ON public.milestones
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_milestone_released();

-- The project closed: the hired freelancer gets the completion note.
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
    SELECT c.freelancer_id, c.amount, c.id
    FROM public.contracts c
    WHERE c.project_id = NEW.id AND c.freelancer_id IS NOT NULL
  LOOP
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
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_project_completed ON public.projects;
CREATE TRIGGER trg_email_project_completed
  AFTER UPDATE OF status ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.trg_email_project_completed();

-- ── Dispatcher (called by pg_cron every minute) ─────────────────────────────
CREATE OR REPLACE FUNCTION public.process_email_outbox(p_limit INTEGER DEFAULT 25)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
  v_secret TEXT;
  v_sent INTEGER := 0;
BEGIN
  SELECT value INTO v_secret FROM public.cron_settings WHERE key = 'cron_secret';
  IF v_secret IS NULL OR v_secret = '' THEN
    RETURN 0;
  END IF;

  -- Re-queue rows the worker never acknowledged, but give up after 3 tries.
  UPDATE public.email_outbox
  SET status = CASE WHEN attempts >= 3 THEN 'failed' ELSE 'pending' END,
      last_error = CASE WHEN attempts >= 3 THEN 'Worker did not acknowledge the dispatch' ELSE last_error END
  WHERE status = 'dispatched'
    AND dispatched_at < now() - INTERVAL '5 minutes';

  FOR v_row IN
    SELECT id FROM public.email_outbox
    WHERE status = 'pending'
    ORDER BY created_at
    LIMIT GREATEST(COALESCE(p_limit, 25), 1)
    FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM net.http_post(
      url := 'https://zttwsjehcgaicziqyxpq.supabase.co/functions/v1/email-outbox',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || v_secret
      ),
      body := jsonb_build_object('outbox_id', v_row.id)
    );

    UPDATE public.email_outbox
    SET status = 'dispatched', attempts = attempts + 1, dispatched_at = now()
    WHERE id = v_row.id;

    v_sent := v_sent + 1;
  END LOOP;

  RETURN v_sent;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'process_email_outbox failed: %', SQLERRM;
  RETURN v_sent;
END;
$$;

REVOKE ALL ON FUNCTION public.process_email_outbox(INTEGER) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_email_outbox(INTEGER) TO service_role;

-- ── Schedule ────────────────────────────────────────────────────────────────
DO $$
BEGIN
  PERFORM cron.unschedule('email-lifecycle-outbox');
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;

SELECT cron.schedule(
  'email-lifecycle-outbox',
  '* * * * *',
  $$SELECT public.process_email_outbox(25);$$
);

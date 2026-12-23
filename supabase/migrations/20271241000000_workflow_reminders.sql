-- ============================================================================
-- WORKFLOW REMINDERS (in-app notification + email outbox)
-- ----------------------------------------------------------------------------
-- Runs every 15 minutes and sends one reminder per event:
--   1. Escrow not funded 24h after contract creation → remind the client.
--   2. Milestone past its due date → remind the freelancer.
--   3. Delivered milestone with the 24-hour review window closing in 2 hours
--      → remind the client to review before auto-release.
--
-- Reminders are idempotent: workflow_reminders.reminder_key is unique, so a
-- reminder is never sent twice for the same contract, milestone or due date.
-- Email uses the existing milestone_update template through email_outbox.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.workflow_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reminder_key TEXT NOT NULL UNIQUE,
  contract_id UUID,
  user_id UUID,
  kind TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workflow_reminders_contract
  ON public.workflow_reminders (contract_id);

ALTER TABLE public.workflow_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workflow_reminders FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.send_workflow_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contract RECORD;
  v_ms JSONB;
  v_item JSONB;
  v_idx INTEGER;
  v_key TEXT;
  v_inserted UUID;
  v_count INTEGER := 0;
  v_status TEXT;
  v_due TIMESTAMPTZ;
  v_delivered TIMESTAMPTZ;
  v_title TEXT;
  v_milestone TEXT;
BEGIN
  -- 1) Escrow not funded 24 hours after the contract was created.
  FOR v_contract IN
    SELECT c.id, c.client_id, c.amount,
           p.id AS project_id, p.title AS project_title
    FROM public.contracts c
    JOIN public.projects p ON p.id = c.project_id
    WHERE c.status = 'pending'
      AND COALESCE(c.escrow_funded, false) = false
      AND c.created_at < now() - interval '24 hours'
  LOOP
    v_key := 'fund_escrow:' || v_contract.id::text;
    v_inserted := NULL;
    INSERT INTO public.workflow_reminders (reminder_key, contract_id, user_id, kind)
    VALUES (v_key, v_contract.id, v_contract.client_id, 'fund_escrow')
    ON CONFLICT (reminder_key) DO NOTHING
    RETURNING id INTO v_inserted;

    IF v_inserted IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
      VALUES (
        v_contract.client_id,
        'reminder',
        'Fund escrow to start work',
        'The contract for "' || COALESCE(v_contract.project_title, 'your project') ||
          '" is waiting for escrow funding. Your freelancer can start once escrow is funded.',
        '/client/workspace/' || v_contract.id::text,
        jsonb_build_object('reminder', 'fund_escrow', 'contract_id', v_contract.id)
      );

      PERFORM public.queue_lifecycle_email(
        'milestone_update',
        v_contract.client_id,
        jsonb_build_object(
          'project_id', v_contract.project_id,
          'project_title', v_contract.project_title,
          'contract_id', v_contract.id,
          'milestone_title', 'Escrow funding',
          'status', 'Reminder: escrow is not funded yet',
          'amount', v_contract.amount
        ),
        v_key
      );
      v_count := v_count + 1;
    END IF;
  END LOOP;

  -- 2) Milestone past due + 3) review window closing soon.
  FOR v_contract IN
    SELECT c.id, c.client_id, c.freelancer_id, c.milestones,
           p.id AS project_id, p.title AS project_title
    FROM public.contracts c
    JOIN public.projects p ON p.id = c.project_id
    WHERE COALESCE(c.escrow_funded, false) = true
      AND c.status IN ('pending', 'active', 'in_progress')
      AND jsonb_typeof(COALESCE(c.milestones, '[]'::jsonb)) = 'array'
  LOOP
    v_ms := COALESCE(v_contract.milestones, '[]'::jsonb);
    FOR v_idx IN 0 .. GREATEST(jsonb_array_length(v_ms) - 1, -1) LOOP
      v_item := v_ms -> v_idx;
      v_status := COALESCE(v_item->>'status', 'pending');
      v_title := COALESCE(NULLIF(v_item->>'title', ''), 'Milestone ' || (v_idx + 1)::text);
      v_milestone := v_title;

      -- 2) Past-due milestone → remind the freelancer once per due date.
      IF v_status IN ('pending', 'in_progress')
         AND COALESCE(v_item->>'due_date', '') ~ '^\d{4}-\d{2}-\d{2}' THEN
        v_due := NULL;
        BEGIN
          v_due := (v_item->>'due_date')::timestamptz;
        EXCEPTION WHEN OTHERS THEN
          v_due := NULL;
        END;

        IF v_due IS NOT NULL AND v_due < now() THEN
          v_key := 'milestone_due:' || v_contract.id::text || ':' || v_idx::text ||
                   ':' || to_char(v_due, 'YYYY-MM-DD');
          v_inserted := NULL;
          INSERT INTO public.workflow_reminders (reminder_key, contract_id, user_id, kind)
          VALUES (v_key, v_contract.id, v_contract.freelancer_id, 'milestone_due')
          ON CONFLICT (reminder_key) DO NOTHING
          RETURNING id INTO v_inserted;

          IF v_inserted IS NOT NULL THEN
            INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
            VALUES (
              v_contract.freelancer_id,
              'reminder',
              'Milestone is past its due date',
              'Milestone "' || v_milestone || '" for "' || COALESCE(v_contract.project_title, 'your project') ||
                '" is past its due date. Deliver it or update the client.',
              '/dashboard/workspace?contract=' || v_contract.id::text,
              jsonb_build_object('reminder', 'milestone_due', 'contract_id', v_contract.id, 'milestone_index', v_idx)
            );

            PERFORM public.queue_lifecycle_email(
              'milestone_update',
              v_contract.freelancer_id,
              jsonb_build_object(
                'project_id', v_contract.project_id,
                'project_title', v_contract.project_title,
                'contract_id', v_contract.id,
                'milestone_title', v_milestone,
                'status', 'Reminder: past its due date',
                'amount', v_item->'amount'
              ),
              v_key
            );
            v_count := v_count + 1;
          END IF;
        END IF;
      END IF;

      -- 3) Delivered milestone: review window closes within the next 2 hours.
      IF v_status = 'delivered'
         AND COALESCE(v_item->>'delivered_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN
        v_delivered := NULL;
        BEGIN
          v_delivered := (v_item->>'delivered_at')::timestamptz;
        EXCEPTION WHEN OTHERS THEN
          v_delivered := NULL;
        END;

        IF v_delivered IS NOT NULL
           AND v_delivered + interval '24 hours' > now()
           AND v_delivered + interval '24 hours' <= now() + interval '2 hours' THEN
          v_key := 'review_window:' || v_contract.id::text || ':' || v_idx::text;
          v_inserted := NULL;
          INSERT INTO public.workflow_reminders (reminder_key, contract_id, user_id, kind)
          VALUES (v_key, v_contract.id, v_contract.client_id, 'review_window')
          ON CONFLICT (reminder_key) DO NOTHING
          RETURNING id INTO v_inserted;

          IF v_inserted IS NOT NULL THEN
            INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
            VALUES (
              v_contract.client_id,
              'reminder',
              'Review window ends soon',
              'Approve or review "' || v_milestone || '" for "' || COALESCE(v_contract.project_title, 'your project') ||
                '" before the 24-hour window closes, or escrow releases automatically.',
              '/client/workspace/' || v_contract.id::text,
              jsonb_build_object('reminder', 'review_window', 'contract_id', v_contract.id, 'milestone_index', v_idx)
            );

            PERFORM public.queue_lifecycle_email(
              'milestone_update',
              v_contract.client_id,
              jsonb_build_object(
                'project_id', v_contract.project_id,
                'project_title', v_contract.project_title,
                'contract_id', v_contract.id,
                'milestone_title', v_milestone,
                'status', 'Reminder: review window ends in under 2 hours',
                'amount', v_item->'amount'
              ),
              v_key
            );
            v_count := v_count + 1;
          END IF;
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.send_workflow_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_workflow_reminders() TO service_role;

DO $$
BEGIN
  PERFORM cron.unschedule('growlanzo-workflow-reminders');
EXCEPTION WHEN OTHERS THEN
  NULL;
END
$$;

SELECT cron.schedule(
  'growlanzo-workflow-reminders',
  '*/15 * * * *',
  $$SELECT public.send_workflow_reminders();$$
);

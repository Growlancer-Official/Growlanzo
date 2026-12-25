-- ═══════════════════════════════════════════════════════════════════════════
-- Prebuilt email tickets (website "Email support" link)
--
-- When a signed-in member clicks "Email support", the website creates a draft
-- ticket and opens their mail app with the ticket ID in the subject. The draft
-- has no SLA clocks and sends no notifications: nothing has been reported yet.
-- When support-email-inbound receives the email for that ticket ID, it clears
-- email_draft, starts the 1-hour / 24-hour clocks, records the message and the
-- AI desk replies. The acknowledgement alert goes out from the AI desk then.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE functions, existing
-- trigger names are kept.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS email_draft boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.support_tickets.email_draft IS
  'True while this is a prebuilt draft waiting for the user email from the website mail link. No SLA clocks run and no notifications fire until the email arrives.';

CREATE OR REPLACE FUNCTION public.support_ticket_enrich()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $$
DECLARE
  v_created timestamptz := COALESCE(NEW.created_at, now());
BEGIN
  IF NEW.ticket_ref IS NULL OR btrim(NEW.ticket_ref) = '' THEN
    NEW.ticket_ref := 'GRW-' || to_char(v_created, 'YYMM') || '-' ||
                      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  END IF;

  IF COALESCE(NEW.email_draft, false) THEN
    -- Draft: the member has only opened the mail app. Clocks start on email.
    NEW.ack_due_at := NULL;
    NEW.resolution_due_at := NULL;
  ELSE
    NEW.ack_due_at := COALESCE(NEW.ack_due_at, v_created + interval '1 hour');
    NEW.resolution_due_at := COALESCE(NEW.resolution_due_at, v_created + interval '24 hours');
  END IF;

  IF NEW.contact_email IS NULL OR btrim(NEW.contact_email) = '' THEN
    NEW.contact_email := NULLIF(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', '');
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.support_ticket_after_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $$
DECLARE
  v_link text;
BEGIN
  IF COALESCE(NEW.email_draft, false) THEN
    INSERT INTO public.support_ticket_events (ticket_id, actor_id, actor_role, action, to_status, detail)
    VALUES (NEW.id, NEW.user_id, 'user', 'email_draft', NEW.status,
            jsonb_build_object('ticket_ref', NEW.ticket_ref, 'channel', 'email', 'source', 'website_mailto'));
    RETURN NEW;
  END IF;

  SELECT CASE WHEN p.role = 'client' THEN '/client/support-tickets' ELSE '/dashboard/support-tickets' END
    INTO v_link FROM public.profiles p WHERE p.id = NEW.user_id;

  INSERT INTO public.support_ticket_events (ticket_id, actor_id, actor_role, action, to_status, detail)
  VALUES (NEW.id, NEW.user_id, 'user', 'created', NEW.status,
          jsonb_build_object('ticket_ref', NEW.ticket_ref, 'category', NEW.category, 'priority', NEW.priority));

  PERFORM public.support_notify(
    NEW.user_id,
    'Support request received — ' || NEW.ticket_ref,
    'We aim to acknowledge within 1 hour and resolve within 24 hours. Track and reply in your ticket.',
    COALESCE(v_link, '/dashboard/support-tickets')
  );

  PERFORM public.support_notify_admins(
    'New support ticket ' || NEW.ticket_ref,
    NEW.subject,
    '/admin/support-tickets'
  );

  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';

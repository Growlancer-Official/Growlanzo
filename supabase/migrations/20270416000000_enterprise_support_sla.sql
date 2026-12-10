-- ═════════════════════════════════════════════════════════════════════════════
-- Enterprise support centre: SLA tracking, ticket IDs, audit trail, attachments
-- and a 7-state workflow. Builds on 20260712000000 (tables), 20270119000007
-- (admin RLS) and 20270208000000 (AI sender type). Nothing is dropped that the
-- AI responder or the user pages still need; 'pending' is migrated, not lost.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── 1. Statuses ────────────────────────────────────────────────────────────
-- Old: open | pending | resolved | closed. New: 7 explicit support states.
ALTER TABLE public.support_tickets DROP CONSTRAINT IF EXISTS support_tickets_status_check;
UPDATE public.support_tickets SET status = 'in_progress' WHERE status = 'pending';
ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_status_check
  CHECK (status IN ('open', 'acknowledged', 'in_progress', 'awaiting_user', 'escalated', 'resolved', 'closed'));

-- ─── 2. Categories ──────────────────────────────────────────────────────────
-- Keep the old values so historical rows stay valid; add the public help
-- categories the support centre offers.
ALTER TABLE public.support_tickets DROP CONSTRAINT IF EXISTS support_tickets_category_check;
ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_category_check
  CHECK (category IN (
    'general', 'technical', 'account', 'payments', 'project', 'kyc',
    'referral', 'security', 'billing', 'dispute', 'feature_request', 'other'
  ));

-- ─── 3. SLA + workflow columns ──────────────────────────────────────────────
ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS ticket_ref text,
  ADD COLUMN IF NOT EXISTS contact_email text,
  ADD COLUMN IF NOT EXISTS ack_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolution_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz,
  ADD COLUMN IF NOT EXISTS first_response_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_support_reply_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_user_reply_at timestamptz,
  ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_at timestamptz,
  ADD COLUMN IF NOT EXISTS escalated_at timestamptz,
  ADD COLUMN IF NOT EXISTS escalation_reason text,
  ADD COLUMN IF NOT EXISTS resolution_note text,
  ADD COLUMN IF NOT EXISTS resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS user_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;

-- Backfill human ticket IDs and SLA clocks for existing rows.
UPDATE public.support_tickets
   SET ticket_ref = 'GRW-' || to_char(created_at, 'YYMM') || '-' ||
                    upper(substr(replace(id::text, '-', ''), 1, 6))
 WHERE ticket_ref IS NULL;
UPDATE public.support_tickets
   SET ack_due_at = COALESCE(ack_due_at, created_at + interval '1 hour'),
       resolution_due_at = COALESCE(resolution_due_at, created_at + interval '24 hours');

CREATE UNIQUE INDEX IF NOT EXISTS idx_support_tickets_ref ON public.support_tickets(ticket_ref);
CREATE INDEX IF NOT EXISTS idx_support_tickets_ack_due
  ON public.support_tickets(ack_due_at) WHERE acknowledged_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_support_tickets_resolution_due
  ON public.support_tickets(resolution_due_at)
  WHERE status NOT IN ('resolved', 'closed');
CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned_to ON public.support_tickets(assigned_to);

-- ─── 4. Audit trail + attachments ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.support_ticket_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role text NOT NULL DEFAULT 'system' CHECK (actor_role IN ('user', 'support', 'admin', 'ai', 'system')),
  action text NOT NULL,
  from_status text,
  to_status text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_ticket_events_ticket
  ON public.support_ticket_events(ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ticket_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  message_id uuid REFERENCES public.ticket_messages(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  file_size integer NOT NULL CHECK (file_size > 0 AND file_size <= 10485760),
  mime_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ticket_attachments_ticket ON public.ticket_attachments(ticket_id);

ALTER TABLE public.support_ticket_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_attachments ENABLE ROW LEVEL SECURITY;

-- ─── 5. Admin helper (single source of truth) ───────────────────────────────
CREATE OR REPLACE FUNCTION public.is_support_admin(p_user uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT COALESCE((
    SELECT pp.is_admin FROM public.profiles_private pp WHERE pp.id = p_user
  ), false);
$$;
REVOKE ALL ON FUNCTION public.is_support_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_support_admin(uuid) TO authenticated, service_role;

-- Internal notes must never reach the ticket owner. The original policy exposed
-- every message on the owner's ticket, including is_internal = true.
DROP POLICY IF EXISTS "Users view ticket messages" ON public.ticket_messages;
CREATE POLICY "Users view ticket messages"
  ON public.ticket_messages FOR SELECT
  USING (
    is_internal = false
    AND EXISTS (
      SELECT 1 FROM public.support_tickets st
       WHERE st.id = ticket_messages.ticket_id
         AND st.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Admins view support events" ON public.support_ticket_events;
CREATE POLICY "Admins view support events"
  ON public.support_ticket_events FOR SELECT
  USING (public.is_support_admin());

DROP POLICY IF EXISTS "Users view own ticket events" ON public.support_ticket_events;
CREATE POLICY "Users view own ticket events"
  ON public.support_ticket_events FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.support_tickets st
     WHERE st.id = support_ticket_events.ticket_id
       AND st.user_id = auth.uid()
  ));

DROP POLICY IF EXISTS "Users view own ticket attachments" ON public.ticket_attachments;
CREATE POLICY "Users view own ticket attachments"
  ON public.ticket_attachments FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.support_tickets st
     WHERE st.id = ticket_attachments.ticket_id
       AND st.user_id = auth.uid()
  ));

DROP POLICY IF EXISTS "Users add own ticket attachments" ON public.ticket_attachments;
CREATE POLICY "Users add own ticket attachments"
  ON public.ticket_attachments FOR INSERT
  WITH CHECK (
    uploaded_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.support_tickets st
       WHERE st.id = ticket_attachments.ticket_id
         AND st.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Admins manage ticket attachments" ON public.ticket_attachments;
CREATE POLICY "Admins manage ticket attachments"
  ON public.ticket_attachments FOR ALL
  USING (public.is_support_admin())
  WITH CHECK (public.is_support_admin());

-- ─── 6. Private attachment bucket ───────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'support-attachments',
  'support-attachments',
  false,
  10485760,
  ARRAY[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'application/pdf', 'text/plain', 'text/csv',
    'application/zip', 'application/json',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760;

DROP POLICY IF EXISTS "Support attachment owners can read" ON storage.objects;
CREATE POLICY "Support attachment owners can read" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'support-attachments'
  AND EXISTS (
    SELECT 1 FROM public.support_tickets st
     WHERE st.id::text = (storage.foldername(name))[1]
       AND (st.user_id = auth.uid() OR public.is_support_admin())
  )
);

DROP POLICY IF EXISTS "Support attachment owners can upload" ON storage.objects;
CREATE POLICY "Support attachment owners can upload" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'support-attachments'
  AND EXISTS (
    SELECT 1 FROM public.support_tickets st
     WHERE st.id::text = (storage.foldername(name))[1]
       AND st.user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "Support attachment owners can delete" ON storage.objects;
CREATE POLICY "Support attachment owners can delete" ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'support-attachments'
  AND EXISTS (
    SELECT 1 FROM public.support_tickets st
     WHERE st.id::text = (storage.foldername(name))[1]
       AND (st.user_id = auth.uid() OR public.is_support_admin())
  )
);

-- ─── 7. Ticket enrichment (ticket_ref, clocks, contact email) ───────────────
CREATE OR REPLACE FUNCTION public.support_ticket_enrich()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_created timestamptz := COALESCE(NEW.created_at, now());
BEGIN
  IF NEW.ticket_ref IS NULL OR btrim(NEW.ticket_ref) = '' THEN
    NEW.ticket_ref := 'GRW-' || to_char(v_created, 'YYMM') || '-' ||
                      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  END IF;

  NEW.ack_due_at := COALESCE(NEW.ack_due_at, v_created + interval '1 hour');
  NEW.resolution_due_at := COALESCE(NEW.resolution_due_at, v_created + interval '24 hours');

  IF NEW.contact_email IS NULL OR btrim(NEW.contact_email) = '' THEN
    NEW.contact_email := NULLIF(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', '');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_ticket_enrich ON public.support_tickets;
CREATE TRIGGER trg_support_ticket_enrich
  BEFORE INSERT ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.support_ticket_enrich();

-- ─── 8. Owner/admin field guard + verified-resolution rule ──────────────────
CREATE OR REPLACE FUNCTION public.support_ticket_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_admin boolean := public.is_support_admin();
BEGIN
  -- service_role / cron: no end-user guard.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF v_admin THEN
    -- An admin may not declare an issue resolved without the user's
    -- confirmation or a written verified-resolution note.
    IF NEW.status = 'resolved' AND coalesce(OLD.user_confirmed, false) = false
       AND length(btrim(coalesce(NEW.resolution_note, ''))) < 10 THEN
      RAISE EXCEPTION 'Add a resolution note (at least 10 characters) before resolving, or wait for the user to confirm.';
    END IF;
    -- Any admin action on an unacknowledged ticket stops the 1-hour clock.
    IF NEW.acknowledged_at IS NULL AND OLD.acknowledged_at IS NULL
       AND NEW.status IN ('acknowledged', 'in_progress', 'awaiting_user', 'resolved', 'closed') THEN
      NEW.acknowledged_at := now();
    END IF;
    IF NEW.status = 'resolved' THEN
      NEW.resolved_at := COALESCE(NEW.resolved_at, now());
      NEW.resolved_by := COALESCE(NEW.resolved_by, auth.uid());
    END IF;
    IF NEW.status = 'closed' THEN
      NEW.closed_at := COALESCE(NEW.closed_at, now());
    END IF;
    RETURN NEW;
  END IF;

  -- Ticket owner: only their own ticket, and only the fields a user may move.
  IF OLD.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only update your own support tickets';
  END IF;

  NEW.priority := OLD.priority;
  NEW.assigned_to := OLD.assigned_to;
  NEW.assigned_at := OLD.assigned_at;
  NEW.resolution_due_at := OLD.resolution_due_at;
  NEW.ack_due_at := OLD.ack_due_at;
  NEW.acknowledged_at := OLD.acknowledged_at;
  NEW.first_response_at := OLD.first_response_at;
  NEW.escalated_at := OLD.escalated_at;
  NEW.escalation_reason := OLD.escalation_reason;
  NEW.resolution_note := OLD.resolution_note;
  NEW.resolved_by := OLD.resolved_by;
  NEW.ticket_ref := OLD.ticket_ref;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status NOT IN ('resolved', 'closed', 'open') THEN
      RAISE EXCEPTION 'You can only confirm resolution, close, or reopen your ticket';
    END IF;
    IF NEW.status = 'resolved' THEN
      NEW.user_confirmed := true;
      NEW.resolved_at := now();
    ELSIF NEW.status = 'open' THEN
      NEW.resolved_at := NULL;
      NEW.closed_at := NULL;
      NEW.user_confirmed := false;
      -- Reopening restarts the resolution clock: a new 24-hour target.
      NEW.resolution_due_at := now() + interval '24 hours';
    ELSIF NEW.status = 'closed' THEN
      NEW.closed_at := now();
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_ticket_guard ON public.support_tickets;
CREATE TRIGGER trg_support_ticket_guard
  BEFORE UPDATE ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.support_ticket_guard();

-- ─── 9. Events + notifications ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.support_notify(
  p_user uuid,
  p_title text,
  p_message text,
  p_link text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF p_user IS NULL THEN RETURN; END IF;
  INSERT INTO public.notifications (user_id, type, title, message, link)
  VALUES (p_user, 'ticket', p_title, p_message, p_link);
END;
$$;

CREATE OR REPLACE FUNCTION public.support_notify_admins(p_title text, p_message text, p_link text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, type, title, message, link)
  SELECT pp.id, 'ticket', p_title, p_message, p_link
    FROM public.profiles_private pp
   WHERE pp.is_admin = true;
END;
$$;

CREATE OR REPLACE FUNCTION public.support_ticket_after_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_link text;
BEGIN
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

DROP TRIGGER IF EXISTS trg_support_ticket_after_insert ON public.support_tickets;
CREATE TRIGGER trg_support_ticket_after_insert
  AFTER INSERT ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.support_ticket_after_insert();

CREATE OR REPLACE FUNCTION public.support_ticket_status_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_link text;
  v_title text;
  v_message text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT CASE WHEN p.role = 'client' THEN '/client/support-tickets' ELSE '/dashboard/support-tickets' END
    INTO v_link FROM public.profiles p WHERE p.id = NEW.user_id;

  INSERT INTO public.support_ticket_events (ticket_id, actor_id, actor_role, action, from_status, to_status, detail)
  VALUES (
    NEW.id,
    auth.uid(),
    CASE
      WHEN auth.uid() IS NULL THEN 'system'
      WHEN NEW.user_id = auth.uid() THEN 'user'
      WHEN public.is_support_admin() THEN 'admin'
      ELSE 'support'
    END,
    CASE
      WHEN NEW.status = 'resolved' THEN 'resolved'
      WHEN NEW.status = 'closed' THEN 'closed'
      WHEN NEW.status = 'escalated' THEN 'escalated'
      WHEN NEW.status = 'awaiting_user' THEN 'information_requested'
      WHEN NEW.status = 'acknowledged' THEN 'acknowledged'
      WHEN NEW.status = 'open' THEN 'reopened'
      ELSE 'status_changed'
    END,
    OLD.status,
    NEW.status,
    jsonb_build_object('ticket_ref', NEW.ticket_ref)
  );

  -- in_progress is announced by the reply notification, not twice.
  IF NEW.status = 'acknowledged' THEN
    v_title := 'Support acknowledged ' || NEW.ticket_ref;
    v_message := 'Our team has your request. Target resolution: within 24 hours.';
  ELSIF NEW.status = 'awaiting_user' THEN
    v_title := 'We need more information — ' || NEW.ticket_ref;
    v_message := 'Support asked a question in your ticket. Reply there to keep the clock moving.';
  ELSIF NEW.status = 'escalated' THEN
    v_title := 'Your request was escalated — ' || NEW.ticket_ref;
    v_message := COALESCE(NEW.escalation_reason, 'This needs a closer look. We will update you with a revised time.');
  ELSIF NEW.status = 'resolved' THEN
    v_title := 'Ticket resolved — ' || NEW.ticket_ref;
    v_message := 'If this is not fixed, reopen the ticket and we continue there.';
  ELSIF NEW.status = 'closed' THEN
    v_title := 'Ticket closed — ' || NEW.ticket_ref;
    v_message := 'You can reopen it any time from Support Tickets.';
  ELSIF NEW.status = 'open' THEN
    v_title := 'Ticket reopened — ' || NEW.ticket_ref;
    v_message := 'A new 24-hour resolution target applies.';
  ELSE
    RETURN NEW;
  END IF;

  PERFORM public.support_notify(NEW.user_id, v_title, v_message, COALESCE(v_link, '/dashboard/support-tickets'));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_ticket_status_sync ON public.support_tickets;
CREATE TRIGGER trg_support_ticket_status_sync
  AFTER UPDATE OF status ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.support_ticket_status_sync();

CREATE OR REPLACE FUNCTION public.support_message_after_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_ticket public.support_tickets%ROWTYPE;
  v_link text;
  v_role text;
BEGIN
  SELECT * INTO v_ticket FROM public.support_tickets WHERE id = NEW.ticket_id;
  IF v_ticket.id IS NULL THEN RETURN NEW; END IF;

  IF NEW.sender_type = 'user' THEN
    UPDATE public.support_tickets
       SET last_user_reply_at = now(),
           status = CASE WHEN status IN ('awaiting_user', 'escalated') THEN 'in_progress' ELSE status END,
           updated_at = now()
     WHERE id = NEW.ticket_id;
    RETURN NEW;
  END IF;

  -- Staff or AI reply: stop both SLA clocks and move the ticket forward.
  UPDATE public.support_tickets
     SET acknowledged_at = COALESCE(acknowledged_at, now()),
         first_response_at = COALESCE(first_response_at, now()),
         last_support_reply_at = now(),
         status = CASE WHEN status IN ('open', 'acknowledged', 'awaiting_user') THEN 'in_progress' ELSE status END,
         updated_at = now()
   WHERE id = NEW.ticket_id;

  IF NEW.sender_type <> 'user' AND NEW.is_internal = false THEN
    SELECT p.role INTO v_role FROM public.profiles p WHERE p.id = v_ticket.user_id;
    v_link := CASE WHEN v_role = 'client' THEN '/client/support-tickets' ELSE '/dashboard/support-tickets' END;
    PERFORM public.support_notify(
      v_ticket.user_id,
      'New reply on ' || v_ticket.ticket_ref,
      left(NEW.message, 160),
      v_link
    );
  END IF;

  INSERT INTO public.support_ticket_events (ticket_id, actor_id, actor_role, action, detail)
  VALUES (
    NEW.ticket_id,
    NEW.user_id,
    CASE WHEN NEW.sender_type = 'assistant' THEN 'ai' WHEN public.is_support_admin() THEN 'admin' ELSE 'support' END,
    'message',
    jsonb_build_object('sender_type', NEW.sender_type, 'internal', NEW.is_internal)
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_message_after_insert ON public.ticket_messages;
CREATE TRIGGER trg_support_message_after_insert
  AFTER INSERT ON public.ticket_messages
  FOR EACH ROW EXECUTE FUNCTION public.support_message_after_insert();

-- ─── 10. AI reply: 'in_progress' replaces the old 'pending' ─────────────────
CREATE OR REPLACE FUNCTION public.append_ai_support_message(
  p_ticket_id uuid,
  p_owner_id uuid,
  p_message text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $append_ai_support_message$
DECLARE
  v_message public.ticket_messages%ROWTYPE;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING ERRCODE = '42501';
  END IF;

  IF p_message IS NULL OR length(btrim(p_message)) = 0 OR length(p_message) > 12000 THEN
    RAISE EXCEPTION 'invalid AI support message' USING ERRCODE = '22023';
  END IF;

  UPDATE public.support_tickets
     SET status = 'in_progress',
         acknowledged_at = COALESCE(acknowledged_at, now()),
         first_response_at = COALESCE(first_response_at, now()),
         updated_at = now()
   WHERE id = p_ticket_id
     AND user_id = p_owner_id
     AND status NOT IN ('resolved', 'closed');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ticket unavailable' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.ticket_messages(ticket_id, user_id, message, is_internal, sender_type)
  VALUES (p_ticket_id, p_owner_id, p_message, false, 'assistant')
  RETURNING * INTO v_message;

  RETURN to_jsonb(v_message);
END;
$append_ai_support_message$;

REVOKE ALL ON FUNCTION public.append_ai_support_message(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.append_ai_support_message(uuid, uuid, text) TO service_role;

-- ─── 11. Admin RPC: status, priority, assignment, escalation, revision ──────
CREATE OR REPLACE FUNCTION public.admin_update_support_ticket(
  p_ticket_id uuid,
  p_status text DEFAULT NULL,
  p_priority text DEFAULT NULL,
  p_assign_to uuid DEFAULT NULL,
  p_escalate boolean DEFAULT false,
  p_reason text DEFAULT NULL,
  p_resolution_note text DEFAULT NULL,
  p_revised_due timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_ticket public.support_tickets%ROWTYPE;
  v_link text;
BEGIN
  IF NOT (public.is_support_admin() OR coalesce(auth.role(), '') = 'service_role') THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ticket FROM public.support_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF v_ticket.id IS NULL THEN
    RAISE EXCEPTION 'Ticket not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_status IS NOT NULL AND p_status NOT IN
     ('open','acknowledged','in_progress','awaiting_user','escalated','resolved','closed') THEN
    RAISE EXCEPTION 'Invalid ticket status: %', p_status USING ERRCODE = '22023';
  END IF;
  IF p_priority IS NOT NULL AND p_priority NOT IN ('low','normal','high','urgent') THEN
    RAISE EXCEPTION 'Invalid ticket priority: %', p_priority USING ERRCODE = '22023';
  END IF;

  UPDATE public.support_tickets
     SET status = COALESCE(p_status, status),
         priority = COALESCE(p_priority, priority),
         assigned_to = COALESCE(p_assign_to, assigned_to),
         assigned_at = CASE WHEN p_assign_to IS NOT NULL THEN now() ELSE assigned_at END,
         resolution_note = COALESCE(NULLIF(btrim(p_resolution_note), ''), resolution_note),
         escalated_at = CASE WHEN p_escalate THEN now() ELSE escalated_at END,
         escalation_reason = COALESCE(NULLIF(btrim(p_reason), ''), escalation_reason),
         resolution_due_at = COALESCE(p_revised_due, resolution_due_at),
         updated_at = now()
   WHERE id = p_ticket_id;

  IF p_assign_to IS NOT NULL THEN
    INSERT INTO public.support_ticket_events (ticket_id, actor_id, actor_role, action, detail)
    VALUES (p_ticket_id, auth.uid(), 'admin', 'assigned', jsonb_build_object('assigned_to', p_assign_to));
  END IF;

  IF p_escalate OR p_revised_due IS NOT NULL THEN
    INSERT INTO public.support_ticket_events (ticket_id, actor_id, actor_role, action, detail)
    VALUES (p_ticket_id, auth.uid(), 'admin', 'escalated',
            jsonb_build_object('reason', p_reason, 'revised_due', p_revised_due));

    IF v_ticket.user_id IS NOT NULL THEN
      SELECT CASE WHEN p.role = 'client' THEN '/client/support-tickets' ELSE '/dashboard/support-tickets' END
        INTO v_link FROM public.profiles p WHERE p.id = v_ticket.user_id;
      PERFORM public.support_notify(
        v_ticket.user_id,
        'Update on ' || v_ticket.ticket_ref,
        COALESCE(NULLIF(btrim(p_reason), ''),
                 'This needs more investigation. We will update you again before the revised target.') ||
        CASE WHEN p_revised_due IS NOT NULL
             THEN ' Revised target: ' || to_char(p_revised_due AT TIME ZONE 'UTC', 'DD Mon YYYY HH24:MI') || ' UTC.'
             ELSE '' END,
        COALESCE(v_link, '/dashboard/support-tickets')
      );
    END IF;
  END IF;

  SELECT * INTO v_ticket FROM public.support_tickets WHERE id = p_ticket_id;
  RETURN to_jsonb(v_ticket);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_support_ticket(uuid, text, text, uuid, boolean, text, text, timestamptz)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_support_ticket(uuid, text, text, uuid, boolean, text, text, timestamptz)
  TO authenticated, service_role;

-- ─── 12. SLA scan (acknowledgement + resolution targets) ────────────────────
CREATE OR REPLACE FUNCTION public.support_sla_scan()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_ack_breached integer := 0;
  v_res_breached integer := 0;
  v_at_risk integer := 0;
  v_row record;
  v_link text;
BEGIN
  -- 1) Acknowledgement target (1 hour) missed.
  FOR v_row IN
    SELECT * FROM public.support_tickets
     WHERE acknowledged_at IS NULL
       AND first_response_at IS NULL
       AND status NOT IN ('resolved', 'closed')
       AND ack_due_at < now()
  LOOP
    UPDATE public.support_tickets
       SET status = 'escalated',
           escalated_at = now(),
           escalation_reason = 'Acknowledgement target missed. Our team is on it and will update you with a revised time.',
           updated_at = now()
     WHERE id = v_row.id;

    INSERT INTO public.support_ticket_events (ticket_id, actor_role, action, detail)
    VALUES (v_row.id, 'system', 'sla_ack_breach',
            jsonb_build_object('ack_due_at', v_row.ack_due_at));

    PERFORM public.support_notify_admins(
      'SLA breach: acknowledgement — ' || v_row.ticket_ref,
      v_row.subject,
      '/admin/support-tickets'
    );
    v_ack_breached := v_ack_breached + 1;
  END LOOP;

  -- 2) Resolution target (24 hours) missed.
  FOR v_row IN
    SELECT * FROM public.support_tickets
     WHERE status NOT IN ('resolved', 'closed', 'escalated')
       AND resolution_due_at < now()
  LOOP
    UPDATE public.support_tickets
       SET status = 'escalated',
           escalated_at = now(),
           escalation_reason = 'Resolution target missed. We need more investigation and will send a revised time.',
           updated_at = now()
     WHERE id = v_row.id;

    INSERT INTO public.support_ticket_events (ticket_id, actor_role, action, detail)
    VALUES (v_row.id, 'system', 'sla_resolution_breach',
            jsonb_build_object('resolution_due_at', v_row.resolution_due_at));

    SELECT CASE WHEN p.role = 'client' THEN '/client/support-tickets' ELSE '/dashboard/support-tickets' END
      INTO v_link FROM public.profiles p WHERE p.id = v_row.user_id;

    PERFORM public.support_notify(
      v_row.user_id,
      'More time needed — ' || v_row.ticket_ref,
      'Your request passed the 24-hour target. Our team is investigating and will send a revised resolution time.',
      COALESCE(v_link, '/dashboard/support-tickets')
    );
    PERFORM public.support_notify_admins(
      'SLA breach: resolution — ' || v_row.ticket_ref,
      v_row.subject,
      '/admin/support-tickets'
    );
    v_res_breached := v_res_breached + 1;
  END LOOP;

  -- 3) At risk: resolution target inside 2 hours, alert admins once per ticket.
  FOR v_row IN
    SELECT * FROM public.support_tickets st
     WHERE st.status NOT IN ('resolved', 'closed', 'escalated')
       AND st.resolution_due_at BETWEEN now() AND now() + interval '2 hours'
       AND NOT EXISTS (
         SELECT 1 FROM public.support_ticket_events e
          WHERE e.ticket_id = st.id AND e.action = 'sla_at_risk'
       )
  LOOP
    INSERT INTO public.support_ticket_events (ticket_id, actor_role, action, detail)
    VALUES (v_row.id, 'system', 'sla_at_risk',
            jsonb_build_object('resolution_due_at', v_row.resolution_due_at));
    PERFORM public.support_notify_admins(
      'SLA at risk — ' || v_row.ticket_ref,
      'Resolution target is due within 2 hours: ' || v_row.subject,
      '/admin/support-tickets'
    );
    v_at_risk := v_at_risk + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'acknowledgement_breaches', v_ack_breached,
    'resolution_breaches', v_res_breached,
    'at_risk', v_at_risk,
    'scanned_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.support_sla_scan() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.support_sla_scan() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'growlanzo-support-sla-scan',
      '*/10 * * * *',
      'SELECT public.support_sla_scan();'
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'support SLA cron not scheduled: %', SQLERRM;
END
$$;

-- ─── 13. Privilege lockdown ─────────────────────────────────────────────────
-- Helper and trigger functions must never be callable from the API. Without
-- this, any signed-in user could push notifications to another account.
REVOKE ALL ON FUNCTION public.support_notify(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.support_notify_admins(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.support_ticket_enrich() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.support_ticket_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.support_ticket_after_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.support_ticket_status_sync() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.support_message_after_insert() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.support_notify(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.support_notify_admins(text, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';

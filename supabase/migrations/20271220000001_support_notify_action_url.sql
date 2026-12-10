-- ═════════════════════════════════════════════════════════════════════════════
-- Fix: the live notifications table stores the link in `action_url` (the
-- original `link` column was replaced by 20260525110000_notification_
-- enhancements). support_notify() was written against `link`, so the
-- AFTER INSERT trigger on support_tickets raised 42703 and every ticket
-- creation failed. The live E2E caught it; 20271220000000 had already been
-- applied, so the correction is its own migration.
-- ═════════════════════════════════════════════════════════════════════════════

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
  INSERT INTO public.notifications (user_id, type, title, message, action_url)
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
  INSERT INTO public.notifications (user_id, type, title, message, action_url)
  SELECT pp.id, 'ticket', p_title, p_message, p_link
    FROM public.profiles_private pp
   WHERE pp.is_admin = true;
END;
$$;

REVOKE ALL ON FUNCTION public.support_notify(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.support_notify_admins(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.support_notify(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.support_notify_admins(text, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';

-- ─────────────────────────────────────────────────────────────────────────────
-- FIX: the verification mirror cleared `app.bypass_privilege_check` instead of
-- restoring it.
--
-- `trg_sync_public_verification_status` armed the bypass flag to write the
-- public mirror and then unconditionally set it back to false. Any caller that
-- had armed the flag for a MULTI-ROW admin write (or a migration self-test)
-- therefore lost it after the first row, and the second protected-column write
-- failed with "Cannot self-modify verification_status column" — found by the
-- deploy of 20271128000009.
--
-- The trigger now saves the incoming value and restores exactly that, so it can
-- neither leak a bypass nor consume one it did not set.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.sync_public_verification_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_next TEXT := CASE WHEN NEW.verification_status = 'verified' THEN 'verified' ELSE 'unverified' END;
  v_prev TEXT := COALESCE(current_setting('app.bypass_privilege_check', true), '');
BEGIN
  IF NEW.verification_status IS NOT DISTINCT FROM OLD.verification_status THEN
    RETURN NEW;
  END IF;

  PERFORM set_config('app.bypass_privilege_check', 'true', true);

  UPDATE public.freelancer_profiles
     SET verification_status = v_next
   WHERE user_id = NEW.id
     AND verification_status IS DISTINCT FROM v_next;

  -- Restore the caller's flag ('' means it was never set).
  PERFORM set_config(
    'app.bypass_privilege_check',
    CASE WHEN v_prev = '' THEN 'false' ELSE v_prev END,
    true
  );

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_public_verification_status() FROM PUBLIC, anon, authenticated;

-- Assertion: a verified profile always has a verified public mirror, and an
-- unverified one never claims verified.
DO $assert$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.freelancer_profiles fp
      JOIN public.profiles p ON p.id = fp.user_id
     WHERE (p.verification_status = 'verified') <> (fp.verification_status = 'verified')
  ) THEN
    RAISE EXCEPTION 'verification mirror is out of step with profiles';
  END IF;
END
$assert$;

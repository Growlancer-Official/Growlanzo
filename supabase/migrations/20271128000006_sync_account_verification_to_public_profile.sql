-- ─────────────────────────────────────────────────────────────────────────────
-- Account verification must be visible on the PUBLIC profile surfaces.
--
-- `profiles.verification_status` is deliberately NOT granted to `anon` (see
-- profilesAnonColumnGuard), so every public badge reads
-- `freelancer_profiles.verification_status`. Admin review writes only
-- `profiles` (AdminIdentityVerificationPage → admin-data), and nothing synced
-- that column onto `freelancer_profiles`, so an account could be verified in
-- the dashboard while every visitor still saw no badge.
--
-- This trigger keeps the public mirror in step in BOTH directions:
--   verified   → freelancer_profiles.verification_status = 'verified'
--   reset      → freelancer_profiles.verification_status = 'unverified'
-- It only mirrors a value the server already decided (the column is protected
-- by `protect_profiles_privilege_columns`), so it cannot be used to escalate.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Mirror function ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.sync_public_verification_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_next TEXT := CASE WHEN NEW.verification_status = 'verified' THEN 'verified' ELSE 'unverified' END;
BEGIN
  IF NEW.verification_status IS NOT DISTINCT FROM OLD.verification_status THEN
    RETURN NEW;
  END IF;

  -- `freelancer_profiles.verification_status` is protected against self-writes;
  -- this transaction-local flag lets the mirror through without weakening the
  -- guard for anyone else. Reset immediately so it cannot leak to later work.
  PERFORM set_config('app.bypass_privilege_check', 'true', true);

  UPDATE public.freelancer_profiles
     SET verification_status = v_next
   WHERE user_id = NEW.id
     AND verification_status IS DISTINCT FROM v_next;

  PERFORM set_config('app.bypass_privilege_check', 'false', true);
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_public_verification_status() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_public_verification_status ON public.profiles;
CREATE TRIGGER trg_sync_public_verification_status
  AFTER UPDATE OF verification_status ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_public_verification_status();

-- 2. Backfill the accounts already verified before this trigger existed ───────
DO $backfill$
DECLARE
  v_fixed INT := 0;
BEGIN
  PERFORM set_config('app.bypass_privilege_check', 'true', true);

  WITH updated AS (
    UPDATE public.freelancer_profiles fp
       SET verification_status = CASE WHEN p.verification_status = 'verified' THEN 'verified' ELSE 'unverified' END
      FROM public.profiles p
     WHERE p.id = fp.user_id
       AND fp.verification_status IS DISTINCT FROM
           CASE WHEN p.verification_status = 'verified' THEN 'verified' ELSE 'unverified' END
    RETURNING fp.user_id
  )
  SELECT count(*) INTO v_fixed FROM updated;

  PERFORM set_config('app.bypass_privilege_check', 'false', true);
  RAISE NOTICE 'verification backfill: % freelancer_profiles row(s) aligned', v_fixed;
END
$backfill$;

-- 3. Assertions ──────────────────────────────────────────────────────────────
DO $assert$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
     WHERE tgname = 'trg_sync_public_verification_status'
       AND tgenabled <> 'D'
  ) THEN
    RAISE EXCEPTION 'verification sync trigger is missing';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.freelancer_profiles fp
      JOIN public.profiles p ON p.id = fp.user_id
     WHERE p.verification_status = 'verified'
       AND fp.verification_status IS DISTINCT FROM 'verified'
  ) THEN
    RAISE EXCEPTION 'a verified account is still not verified on its public profile';
  END IF;
END
$assert$;

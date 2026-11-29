-- ─────────────────────────────────────────────────────────────────────────────
-- Migration-time self-test for trg_sync_public_verification_status.
--
-- The trigger exists to make admin verification visible to anonymous visitors.
-- A "trigger exists" assertion is not proof it fires, so this exercises the real
-- path once: flip a real unverified freelancer to verified through the SAME
-- protected columns an admin write touches, read the public mirror, flip it back,
-- and assert both directions. Everything is reverted, and the row chosen is an
-- unverified account, so no account ends the migration in a different state.
-- ─────────────────────────────────────────────────────────────────────────────

DO $selftest$
DECLARE
  v_user   UUID;
  v_mirror TEXT;
BEGIN
  SELECT fp.user_id INTO v_user
    FROM public.freelancer_profiles fp
    JOIN public.profiles p ON p.id = fp.user_id
   WHERE p.verification_status <> 'verified'
     AND fp.verification_status <> 'verified'
   ORDER BY fp.created_at NULLS LAST
   LIMIT 1;

  IF v_user IS NULL THEN
    RAISE NOTICE 'verification sync self-test skipped: no unverified freelancer available';
    RETURN;
  END IF;

  -- Same transaction-local bypass the admin proxy uses.
  PERFORM set_config('app.bypass_privilege_check', 'true', true);

  UPDATE public.profiles SET verification_status = 'verified' WHERE id = v_user;

  SELECT verification_status INTO v_mirror
    FROM public.freelancer_profiles WHERE user_id = v_user;

  IF v_mirror IS DISTINCT FROM 'verified' THEN
    RAISE EXCEPTION 'verification sync self-test failed: public mirror is % after verify', v_mirror;
  END IF;

  -- The sync trigger restores a caller's bypass flag to its previous value,
  -- which is 'false' here because this block set it, so re-arm it for the
  -- revert just as an operator would before a second admin write.
  PERFORM set_config('app.bypass_privilege_check', 'true', true);
  UPDATE public.profiles SET verification_status = 'unverified' WHERE id = v_user;

  SELECT verification_status INTO v_mirror
    FROM public.freelancer_profiles WHERE user_id = v_user;

  IF v_mirror IS DISTINCT FROM 'unverified' THEN
    RAISE EXCEPTION 'verification sync self-test failed: public mirror is % after revert', v_mirror;
  END IF;

  PERFORM set_config('app.bypass_privilege_check', 'false', true);
  RAISE NOTICE 'verification sync self-test passed for %', v_user;
END
$selftest$;

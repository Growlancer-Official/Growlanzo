-- ═══════════════════════════════════════════════════════════════════════════
-- 20271206040000_admin_first_owner_signup.sql
--
-- First-run owner signup on /admin, without needing a pre-minted setup link.
--
-- The admin page now offers a Sign up section. An owner account can be created
-- in exactly two ways, both decided server-side:
--   1. with a one-time setup token (admin_claim_owner_setup, existing path), or
--   2. while NO owner exists at all (admin_claim_first_owner, this file).
--
-- Why this is safe enough to expose as a normal signup form:
--   • The gate is the same single-owner invariant: the advisory lock plus the
--     is_super_admin existence check mean the second claim can never succeed.
--   • The function is service-role only; the edge function calls it after it
--     has already confirmed that no owner exists.
--   • The window closes permanently the moment the first owner is created.
--   • A failed claim deletes the just-created auth account (edge function).
--
-- Security notes (AGENTS §3): SECURITY DEFINER, pinned search_path, EXECUTE
-- revoked from PUBLIC/anon/authenticated, bypass flag required for the
-- privilege columns, assertions at the bottom.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── Claim the first owner (service role only) ─────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_claim_first_owner(
  p_user_id uuid,
  p_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_email text;
BEGIN
  IF NOT public.is_service_role_context() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the service role can complete owner setup');
  END IF;

  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'user id is required');
  END IF;

  -- Same lock as admin_claim_owner_setup: one winner, one owner.
  PERFORM pg_advisory_xact_lock(hashtext('growlanzo-owner-bootstrap'));

  IF EXISTS (SELECT 1 FROM public.profiles_private WHERE is_super_admin) THEN
    RETURN jsonb_build_object('success', false, 'error', 'An owner already exists');
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = p_user_id;
  IF v_email IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'That auth account does not exist');
  END IF;

  PERFORM set_config('app.bypass_privilege_check', 'true', true);

  UPDATE public.profiles
     SET name = COALESCE(NULLIF(trim(p_name), ''), name),
         role = 'admin',
         updated_at = now()
   WHERE id = p_user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'That account has no profile row');
  END IF;

  INSERT INTO public.profiles_private (
    id, email, is_admin, is_super_admin, admin_created_at, updated_at
  )
  VALUES (p_user_id, v_email, true, true, now(), now())
  ON CONFLICT (id) DO UPDATE
     SET email = EXCLUDED.email,
         is_admin = true,
         is_super_admin = true,
         admin_created_at = COALESCE(public.profiles_private.admin_created_at, now()),
         updated_at = now();

  RETURN jsonb_build_object('success', true, 'user_id', p_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_claim_first_owner(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_claim_first_owner(uuid, text) TO service_role;

-- ─── Assertions ────────────────────────────────────────────────────────────
DO $assert$
DECLARE
  v_def text;
BEGIN
  IF to_regprocedure('public.admin_claim_first_owner(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'admin_claim_first_owner is missing';
  END IF;

  IF has_function_privilege('anon', 'public.admin_claim_first_owner(uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not be able to claim the owner account';
  END IF;

  IF has_function_privilege('authenticated', 'public.admin_claim_first_owner(uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not be able to claim the owner account';
  END IF;

  v_def := pg_get_functiondef('public.admin_claim_first_owner(uuid, text)'::regprocedure);
  IF v_def NOT LIKE '%pg_advisory_xact_lock%' OR v_def NOT LIKE '%is_super_admin%' THEN
    RAISE EXCEPTION 'admin_claim_first_owner lost its single-owner guard';
  END IF;

  RAISE NOTICE 'first-owner signup installed; only the service role can claim it';
END
$assert$;

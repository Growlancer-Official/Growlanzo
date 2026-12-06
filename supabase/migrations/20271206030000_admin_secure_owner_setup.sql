-- ═══════════════════════════════════════════════════════════════════════════
-- 20271206030000_admin_secure_owner_setup.sql
--
-- Secure, fully server-side admin bootstrapping with email + password.
--
-- What this migration adds:
--   1. A single-owner invariant (partial unique index) so no code path can ever
--      create a second platform owner.
--   2. admin_setup_tokens — one-time, hashed, expiring setup links. Only the
--      service role can read/write them; there is no client policy at all.
--   3. admin_issue_setup_token(ttl) — service-role-only issuer used by the
--      operator. Returns the raw token exactly once; only its SHA-256 hash is
--      stored.
--   4. admin_check_setup_token(token) — service-role-only validation used by the
--      admin-bootstrap edge function BEFORE it creates an auth user.
--   5. admin_claim_owner_setup(token, user_id, name) — atomic, advisory-locked
--      claim. It re-validates the token, refuses when an owner already exists,
--      grants is_admin + is_super_admin, and burns the token in the same
--      transaction.
--   6. admin_reset_all_admins() — service-role-only, for rotating out every
--      existing admin credential (accounts survive; admin access does not).
--   7. Drops the deprecated public.admin_credentials table (legacy email +
--      password_hash pairs that no code path uses any more).
--
-- Why a setup link instead of a public "create owner" form: for the few minutes
-- between resetting the old admins and the founder creating the new account,
-- an unauthenticated creation endpoint would let anyone claim the console.
-- The setup link is single-use, expires, and is only ever minted server-side
-- with the service-role key. No email verification code is involved.
--
-- Security notes (AGENTS §3):
--   • Every mutation is SECURITY DEFINER with search_path pinned; EXECUTE is
--     revoked from PUBLIC/anon/authenticated (service_role only).
--   • Token lookups use the SHA-256 hash; the raw token is never stored.
--   • is_admin/is_super_admin writes set the existing bypass flag because the
--     profile guard trigger blocks browser writes to the privilege columns.
-- ═══════════════════════════════════════════════════════════════════════════

-- Deterministic hashing/RNG location (Supabase installs pgcrypto here).
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ─── 1. Exactly one owner ──────────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS profiles_private_single_super_admin
  ON public.profiles_private (is_super_admin)
  WHERE is_super_admin;

-- ─── 2. One-time setup tokens ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.admin_setup_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  used_by uuid
);

COMMENT ON TABLE public.admin_setup_tokens IS
  'One-time owner setup links. Stores only the SHA-256 hash of the token; the raw token is returned once by admin_issue_setup_token() and is never persisted. Service-role only, no client policies.';

ALTER TABLE public.admin_setup_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_setup_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_setup_tokens TO service_role;

-- ─── 3. Issue a setup token (operator only) ────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_issue_setup_token(p_ttl_minutes integer DEFAULT 1440)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_token text;
BEGIN
  IF NOT public.is_service_role_context() THEN
    RAISE EXCEPTION 'Only the service role can issue an owner setup token';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles_private WHERE is_super_admin) THEN
    RAISE EXCEPTION 'An owner already exists — use the admin console to manage admins';
  END IF;

  -- Housekeeping: expired or already-used links are useless.
  DELETE FROM public.admin_setup_tokens
   WHERE used_at IS NOT NULL OR expires_at < now();

  v_token := encode(gen_random_bytes(32), 'hex');

  INSERT INTO public.admin_setup_tokens (token_hash, expires_at)
  VALUES (
    encode(digest(v_token, 'sha256'), 'hex'),
    now() + make_interval(mins => GREATEST(COALESCE(p_ttl_minutes, 1440), 5))
  );

  RETURN v_token;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_issue_setup_token(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_issue_setup_token(integer) TO service_role;

-- ─── 4. Validate a setup token (service role only) ─────────────────────────
CREATE OR REPLACE FUNCTION public.admin_check_setup_token(p_token text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT public.is_service_role_context()
     AND EXISTS (
       SELECT 1
         FROM public.admin_setup_tokens
        WHERE token_hash = encode(digest(COALESCE(p_token, ''), 'sha256'), 'hex')
          AND used_at IS NULL
          AND expires_at > now()
     );
$$;

REVOKE ALL ON FUNCTION public.admin_check_setup_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_check_setup_token(text) TO service_role;

-- ─── 5. Claim the owner account (atomic) ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_claim_owner_setup(
  p_token text,
  p_user_id uuid,
  p_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_token_id uuid;
  v_email text;
BEGIN
  IF NOT public.is_service_role_context() THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the service role can complete owner setup');
  END IF;

  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'user id is required');
  END IF;

  -- Serialise concurrent claims: one winner, one owner.
  PERFORM pg_advisory_xact_lock(hashtext('growlanzo-owner-bootstrap'));

  IF EXISTS (SELECT 1 FROM public.profiles_private WHERE is_super_admin) THEN
    RETURN jsonb_build_object('success', false, 'error', 'An owner already exists');
  END IF;

  SELECT id INTO v_token_id
    FROM public.admin_setup_tokens
   WHERE token_hash = encode(digest(COALESCE(p_token, ''), 'sha256'), 'hex')
     AND used_at IS NULL
     AND expires_at > now()
   FOR UPDATE;

  IF v_token_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'This setup link is invalid or has expired');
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

  UPDATE public.admin_setup_tokens
     SET used_at = now(),
         used_by = p_user_id
   WHERE id = v_token_id;

  RETURN jsonb_build_object('success', true, 'user_id', p_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_claim_owner_setup(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_claim_owner_setup(text, uuid, text) TO service_role;

-- ─── 6. Remove admin access from every existing admin (credential rotation) ─
CREATE OR REPLACE FUNCTION public.admin_reset_all_admins()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_demoted integer := 0;
BEGIN
  IF NOT public.is_service_role_context() THEN
    RAISE EXCEPTION 'Only the service role can reset admin access';
  END IF;

  PERFORM set_config('app.bypass_privilege_check', 'true', true);

  WITH demoted AS (
    UPDATE public.profiles_private
       SET is_admin = false,
           is_super_admin = false,
           admin_created_by = NULL,
           admin_created_at = NULL,
           admin_previous_role = NULL,
           updated_at = now()
     WHERE is_admin = true
     RETURNING id
  )
  UPDATE public.profiles p
     SET role = 'freelancer',
         updated_at = now()
    FROM demoted d
   WHERE p.id = d.id
     AND p.role = 'admin';

  GET DIAGNOSTICS v_demoted = ROW_COUNT;

  RETURN jsonb_build_object('success', true, 'demoted', v_demoted);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reset_all_admins() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reset_all_admins() TO service_role;

-- ─── 7. Retire the legacy credential table ─────────────────────────────────
-- Deprecated since 20260904000000_admin_auth_rebuild.sql: Supabase Auth is the
-- only identity source. The old email/password_hash pairs have no reader and
-- are exactly the kind of credential store an attacker would want.
DROP TABLE IF EXISTS public.admin_credentials CASCADE;

-- ─── 8. Assertions ────────────────────────────────────────────────────────
DO $assert$
DECLARE
  v_def text;
BEGIN
  IF to_regclass('public.admin_credentials') IS NOT NULL THEN
    RAISE EXCEPTION 'admin_credentials still exists';
  END IF;

  IF to_regclass('public.admin_setup_tokens') IS NULL THEN
    RAISE EXCEPTION 'admin_setup_tokens is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = 'public'
       AND tablename = 'profiles_private'
       AND indexname = 'profiles_private_single_super_admin'
  ) THEN
    RAISE EXCEPTION 'single-owner index is missing';
  END IF;

  IF has_function_privilege('authenticated', 'public.admin_claim_owner_setup(text, uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not be able to claim the owner account';
  END IF;

  IF has_function_privilege('anon', 'public.admin_issue_setup_token(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not be able to issue setup tokens';
  END IF;

  v_def := pg_get_functiondef('public.admin_claim_owner_setup(text, uuid, text)'::regprocedure);
  IF v_def NOT LIKE '%pg_advisory_xact_lock%' OR v_def NOT LIKE '%is_super_admin%' THEN
    RAISE EXCEPTION 'admin_claim_owner_setup lost its atomic owner guard';
  END IF;

  v_def := pg_get_functiondef('public.admin_reset_all_admins()'::regprocedure);
  IF v_def NOT LIKE '%is_service_role_context%' THEN
    RAISE EXCEPTION 'admin_reset_all_admins lost its service-role gate';
  END IF;

  RAISE NOTICE 'secure owner setup installed; legacy admin credentials removed';
END
$assert$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 20271205000000_super_admin_and_admin_team.sql
--
-- Owner tier for the admin console.
--
-- Problem: every admin in this schema is equal. Anyone holding the admin flag
-- (or the legacy admin-signup secret) can grant admin to anyone else, so the
-- founder's access is not actually the top of the hierarchy and there is no way
-- to add a limited-but-full-powered teammate without handing out admin-granting
-- power too.
--
-- What this migration adds:
--   1. profiles_private.is_super_admin — the owner tier. Exactly the founder
--      account holds it; it is never granted through any client-reachable path.
--   2. Admin creation metadata (admin_created_by / admin_created_at /
--      admin_previous_role) so revoking a sub-admin restores the account's
--      previous role instead of guessing.
--   3. public.is_super_admin() — RLS-safe check for the current caller.
--   4. public.admin_grant_sub_admin(uuid, uuid) — the only writer of the admin
--      flag for team-created accounts. Callable by service_role (the admin-team
--      edge function) or the owner; a sub-admin caller is refused.
--   5. public.admin_revoke_sub_admin(uuid) — restores the previous role. Refuses
--      the owner account and self-revocation.
--   6. public.admin_team_list() — owner-only roster (id, email, name, role,
--      owner flag, created/added/last-sign-in). Reads auth.users, hence the
--      SECURITY DEFINER + owner-only gate.
--   7. public.admin_team_events + Realtime publication — one immutable signal
--      row per team change so every open admin console refreshes live without
--      broadcasting the profiles table to every client.
--
-- Security notes (AGENTS §3):
--   • All mutations are SECURITY DEFINER with search_path pinned; EXECUTE is
--     revoked from PUBLIC/anon.
--   • The guard trigger is extended so a browser can never set is_super_admin
--     (defense in depth behind the column-level ACL, which never granted the
--     new columns in the first place).
--   • is_admin remains the single gate the rest of the platform reads; the
--     owner tier only adds team management on top of it.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── 1. Columns ────────────────────────────────────────────────────────────
ALTER TABLE public.profiles_private
  ADD COLUMN IF NOT EXISTS is_super_admin boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS admin_created_by uuid,
  ADD COLUMN IF NOT EXISTS admin_created_at timestamptz,
  ADD COLUMN IF NOT EXISTS admin_previous_role text;

COMMENT ON COLUMN public.profiles_private.is_super_admin IS
  'Owner tier: may create and revoke admin accounts. Never client-writable; only the founder account holds it.';
COMMENT ON COLUMN public.profiles_private.admin_previous_role IS
  'Role the account held before an owner made it a sub-admin; restored on revoke.';

-- ─── 2. Owner check (RLS-safe, no row leakage) ─────────────────────────────
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT is_admin AND is_super_admin
       FROM public.profiles_private
      WHERE id = auth.uid()),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, service_role;

-- ─── 3. Extend the privilege trigger (browser cannot set the owner tier) ───
CREATE OR REPLACE FUNCTION public.protect_profiles_private_privilege_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF public.should_bypass_privilege_check() THEN
    RETURN NEW;
  END IF;

  -- service_role is the admin console's path (admin-data suspends/reactivates
  -- through it) and the path every edge function uses. Two independent checks
  -- because request.jwt.claims survives SECURITY DEFINER while the `role` GUC
  -- only tracks SET ROLE.
  IF COALESCE(auth.jwt() ->> 'role', '') = 'service_role'
     OR COALESCE(current_setting('role', true), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.is_admin, false) THEN
      RAISE EXCEPTION 'Cannot self-grant admin';
    END IF;
    IF COALESCE(NEW.is_super_admin, false) THEN
      RAISE EXCEPTION 'Cannot self-grant owner access';
    END IF;
    IF NEW.suspended_at IS NOT NULL
       OR NEW.suspend_reason IS NOT NULL
       OR NEW.suspended_by IS NOT NULL
       OR NEW.banned_at IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot self-modify suspension state';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
    RAISE EXCEPTION 'Cannot self-modify is_admin column';
  END IF;

  IF NEW.is_super_admin IS DISTINCT FROM OLD.is_super_admin THEN
    RAISE EXCEPTION 'Cannot self-modify is_super_admin column';
  END IF;

  IF NEW.admin_created_by IS DISTINCT FROM OLD.admin_created_by
     OR NEW.admin_created_at IS DISTINCT FROM OLD.admin_created_at
     OR NEW.admin_previous_role IS DISTINCT FROM OLD.admin_previous_role THEN
    RAISE EXCEPTION 'Cannot self-modify admin membership columns';
  END IF;

  IF NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
     OR NEW.suspend_reason IS DISTINCT FROM OLD.suspend_reason
     OR NEW.suspended_by IS DISTINCT FROM OLD.suspended_by
     OR NEW.banned_at IS DISTINCT FROM OLD.banned_at THEN
    RAISE EXCEPTION 'Cannot self-modify suspension state';
  END IF;

  RETURN NEW;
END;
$function$;

-- ─── 4. Grant a sub-admin ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_grant_sub_admin(
  p_user_id uuid,
  p_created_by uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_previous_role text;
BEGIN
  IF NOT (public.is_service_role_context() OR public.is_super_admin()) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the platform owner can add admins');
  END IF;

  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'user id is required');
  END IF;

  SELECT role INTO v_previous_role FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'That account has no profile row');
  END IF;

  PERFORM set_config('app.bypass_privilege_check', 'true', true);

  UPDATE public.profiles
     SET role = 'admin', updated_at = now()
   WHERE id = p_user_id;

  INSERT INTO public.profiles_private (
    id, is_admin, is_super_admin, admin_created_by, admin_created_at, admin_previous_role
  )
  VALUES (
    p_user_id, true, false,
    COALESCE(p_created_by, auth.uid()), now(),
    COALESCE(NULLIF(v_previous_role, 'admin'), 'freelancer')
  )
  ON CONFLICT (id) DO UPDATE
     SET is_admin = true,
         is_super_admin = false,
         admin_created_by = COALESCE(public.profiles_private.admin_created_by, EXCLUDED.admin_created_by),
         admin_created_at = COALESCE(public.profiles_private.admin_created_at, EXCLUDED.admin_created_at),
         admin_previous_role = COALESCE(public.profiles_private.admin_previous_role, EXCLUDED.admin_previous_role),
         updated_at = now();

  RETURN jsonb_build_object('success', true, 'message', 'Admin access granted');
END;
$$;

REVOKE ALL ON FUNCTION public.admin_grant_sub_admin(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_grant_sub_admin(uuid, uuid) TO service_role;

-- ─── 5. Revoke a sub-admin (owner account is untouchable) ─────────────────
CREATE OR REPLACE FUNCTION public.admin_revoke_sub_admin(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_previous_role text;
  v_is_super boolean;
BEGIN
  IF NOT (public.is_service_role_context() OR public.is_super_admin()) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the platform owner can remove admins');
  END IF;

  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'user id is required');
  END IF;

  IF p_user_id = auth.uid() THEN
    RETURN jsonb_build_object('success', false, 'error', 'You cannot revoke your own owner access');
  END IF;

  SELECT COALESCE(is_super_admin, false), admin_previous_role
    INTO v_is_super, v_previous_role
    FROM public.profiles_private
   WHERE id = p_user_id AND is_admin = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'That account is not an admin');
  END IF;

  IF v_is_super THEN
    RETURN jsonb_build_object('success', false, 'error', 'The owner account cannot be revoked');
  END IF;

  PERFORM set_config('app.bypass_privilege_check', 'true', true);

  UPDATE public.profiles
     SET role = COALESCE(NULLIF(v_previous_role, 'admin'), 'freelancer'),
         updated_at = now()
   WHERE id = p_user_id;

  UPDATE public.profiles_private
     SET is_admin = false,
         is_super_admin = false,
         admin_created_by = NULL,
         admin_created_at = NULL,
         admin_previous_role = NULL,
         updated_at = now()
   WHERE id = p_user_id;

  RETURN jsonb_build_object('success', true, 'message', 'Admin access revoked');
END;
$$;

REVOKE ALL ON FUNCTION public.admin_revoke_sub_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revoke_sub_admin(uuid) TO service_role;

-- ─── 6. Owner-only roster ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_team_list()
RETURNS TABLE (
  id uuid,
  email text,
  name text,
  role text,
  is_super_admin boolean,
  created_at timestamptz,
  added_at timestamptz,
  last_sign_in_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT p.id,
         COALESCE(pp.email, u.email) AS email,
         p.name,
         p.role,
         COALESCE(pp.is_super_admin, false) AS is_super_admin,
         u.created_at,
         COALESCE(pp.admin_created_at, u.created_at) AS added_at,
         u.last_sign_in_at
    FROM public.profiles p
    JOIN public.profiles_private pp ON pp.id = p.id
    LEFT JOIN auth.users u ON u.id = p.id
   WHERE pp.is_admin = true
     AND public.is_super_admin() = true
   ORDER BY COALESCE(pp.is_super_admin, false) DESC,
            COALESCE(pp.admin_created_at, u.created_at) ASC NULLS LAST;
$$;

REVOKE ALL ON FUNCTION public.admin_team_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_team_list() TO authenticated, service_role;

-- ─── 7. Realtime signal table ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.admin_team_events (
  id bigserial PRIMARY KEY,
  action text NOT NULL CHECK (action IN ('created', 'revoked')),
  admin_id uuid NOT NULL,
  email text,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.admin_team_events IS
  'Append-only signal row written by the admin-team edge function on every owner-driven admin change; the admin console subscribes to it so the roster updates live without publishing the profiles table.';

ALTER TABLE public.admin_team_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read admin team events" ON public.admin_team_events;
CREATE POLICY "Admins read admin team events"
  ON public.admin_team_events
  FOR SELECT
  TO authenticated
  USING (public.is_user_admin());

REVOKE ALL ON public.admin_team_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_team_events TO authenticated;
GRANT SELECT, INSERT ON public.admin_team_events TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.admin_team_events_id_seq TO service_role;

-- Realtime: idempotent add (ALTER PUBLICATION is DDL, so execute conditionally).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'admin_team_events'
     ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_team_events';
  END IF;
END;
$$;

-- ─── 8. Seed the owner account ────────────────────────────────────────────
-- The founder account is identified by its verified auth email. Single-admin
-- installs (the current production database) fall back to "the only admin".
--
-- This migration is its own privileged writer: the trigger installed above
-- blocks browser/authenticated writes to is_super_admin, so the seed must set
-- the same bypass flag every server-side writer in this codebase uses.
SELECT set_config('app.bypass_privilege_check', 'true', true);

UPDATE public.profiles_private pp
   SET is_super_admin = true, updated_at = now()
  FROM auth.users u
 WHERE u.id = pp.id
   AND lower(u.email) = lower('admin@growlancer.com')
   AND pp.is_admin = true
   AND pp.is_super_admin = false;

DO $$
DECLARE
  v_super integer;
BEGIN
  SELECT count(*) INTO v_super FROM public.profiles_private WHERE is_super_admin;

  IF v_super = 0 THEN
    UPDATE public.profiles_private
       SET is_super_admin = true, updated_at = now()
     WHERE is_admin = true
       AND (SELECT count(*) FROM public.profiles_private WHERE is_admin = true) = 1;
    SELECT count(*) INTO v_super FROM public.profiles_private WHERE is_super_admin;
  END IF;

  IF v_super = 0 THEN
    RAISE EXCEPTION 'No owner account could be identified — set profiles_private.is_super_admin = true for the founder account, then re-run this migration';
  END IF;

  RAISE NOTICE 'Owner accounts: % (expected 1)', v_super;
END;
$$;

-- ─── 9. Assertions ────────────────────────────────────────────────────────
DO $assert$
DECLARE
  v_def text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'profiles_private'
       AND column_name = 'is_super_admin'
  ) THEN
    RAISE EXCEPTION 'profiles_private.is_super_admin is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'admin_grant_sub_admin'
  ) THEN
    RAISE EXCEPTION 'admin_grant_sub_admin is missing';
  END IF;

  v_def := pg_get_functiondef('public.admin_grant_sub_admin(uuid, uuid)'::regprocedure);
  IF v_def NOT LIKE '%is_super_admin()%' THEN
    RAISE EXCEPTION 'admin_grant_sub_admin lost its owner-only gate';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.is_super_admin()', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated cannot execute is_super_admin() — the console cannot read its own tier';
  END IF;

  IF has_table_privilege('authenticated', 'public.admin_team_events', 'INSERT') THEN
    RAISE EXCEPTION 'authenticated must not be able to write team events';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles_private WHERE is_super_admin) THEN
    RAISE EXCEPTION 'no owner account is flagged';
  END IF;

  RAISE NOTICE 'owner tier + admin team RPCs installed';
END
$assert$;

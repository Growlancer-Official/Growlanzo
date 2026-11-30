-- One-off auth data cleanup: unlink the stray GitHub identity that was linked
-- to the owner account on 2026-11-29, keeping LinkedIn sign-in intact.
--
-- Why this is a migration and not an API call (measured 2026-11-30 on the live
-- project): GoTrue v2.199.0 exposes no admin unlink-identity route
-- (`DELETE /auth/v1/admin/users/{id}/identities/{identity_id}` → `404 page not
-- found`), and the user-facing route `/auth/v1/user/identities/{id}` is gated by
-- `requireManualLinkingEnabled`, which answers
-- `404 manual_linking_disabled` on this project. The service-role key therefore
-- cannot remove an identity; the DB — applied through `supabase db push` in
-- Backend Deploy — is the only path that does not require a dashboard toggle or
-- a personal access token.
--
-- This mirrors what GoTrue's own DeleteIdentity does, in one transaction:
--   1. delete the `auth.identities` row,
--   2. drop `github` from `auth.users.raw_app_meta_data.providers`
--      (GoTrue's UpdateAppMetaDataProviders),
--   3. revoke every session for the account, so no refresh token minted by a
--      GitHub sign-in survives the unlink.
--
-- Safety: fully guarded. It only acts when that exact identity id exists on
-- that exact account and at least one other identity remains; otherwise it is a
-- no-op (or raises instead of leaving the account unusable). Idempotent, so
-- replaying it on any other environment does nothing.

DO $$
DECLARE
  v_user_id     uuid := '2c3794e2-6bb9-482b-90ec-121225943454';
  v_identity_id uuid := 'a0b16990-3713-4d4b-acd2-2e33dc325db3';
  v_provider    text;
  v_remaining   integer;
  v_providers   jsonb;
BEGIN
  SELECT provider
    INTO v_provider
    FROM auth.identities
   WHERE id = v_identity_id
     AND user_id = v_user_id;

  IF v_provider IS NULL THEN
    RAISE NOTICE 'unlink-github: identity % not linked to %, nothing to do', v_identity_id, v_user_id;
    RETURN;
  END IF;

  IF v_provider <> 'github' THEN
    RAISE EXCEPTION 'unlink-github: identity % is provider %, expected github — aborting', v_identity_id, v_provider;
  END IF;

  SELECT count(*)
    INTO v_remaining
    FROM auth.identities
   WHERE user_id = v_user_id
     AND id <> v_identity_id;

  IF v_remaining < 1 THEN
    RAISE EXCEPTION 'unlink-github: account % would be left with zero identities — aborting', v_user_id;
  END IF;

  DELETE FROM auth.identities
   WHERE id = v_identity_id
     AND user_id = v_user_id;

  -- The lateral join is deliberate: a bare subquery has no FROM, so
  -- `raw_app_meta_data` would be an out-of-scope column reference and the whole
  -- migration aborts with SQLSTATE 42703 (measured on run 46389590828).
  SELECT coalesce(jsonb_agg(p), '[]'::jsonb)
    INTO v_providers
    FROM auth.users u
    CROSS JOIN LATERAL jsonb_array_elements_text(
      coalesce(u.raw_app_meta_data -> 'providers', '[]'::jsonb)
    ) AS p
   WHERE u.id = v_user_id
     AND p <> 'github';

  UPDATE auth.users
     SET raw_app_meta_data = jsonb_set(
           coalesce(raw_app_meta_data, '{}'::jsonb),
           '{providers}',
           v_providers,
           true
         ),
         updated_at = now()
   WHERE id = v_user_id;

  -- Refresh tokens first, then sessions: a deleted session must not leave a
  -- usable refresh token behind on older GoTrue foreign-key layouts.
  DELETE FROM auth.refresh_tokens
   WHERE session_id IN (SELECT id FROM auth.sessions WHERE user_id = v_user_id);

  DELETE FROM auth.sessions WHERE user_id = v_user_id;

  -- Post-condition assertions: the unlink really happened, the account still
  -- has a usable identity, and github is no longer advertised.
  IF EXISTS (
    SELECT 1 FROM auth.identities
     WHERE user_id = v_user_id AND provider = 'github'
  ) THEN
    RAISE EXCEPTION 'unlink-github: github identity still present after delete';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM auth.identities
     WHERE user_id = v_user_id AND provider = 'linkedin_oidc'
  ) THEN
    RAISE EXCEPTION 'unlink-github: linkedin_oidc identity missing for %', v_user_id;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM auth.users u,
           jsonb_array_elements_text(
             coalesce(u.raw_app_meta_data -> 'providers', '[]'::jsonb)
           ) AS p
     WHERE u.id = v_user_id
       AND p = 'github'
  ) THEN
    RAISE EXCEPTION 'unlink-github: raw_app_meta_data still advertises github';
  END IF;

  RAISE NOTICE 'unlink-github: identity % removed from %; linkedin_oidc kept; sessions revoked', v_identity_id, v_user_id;
END
$$;

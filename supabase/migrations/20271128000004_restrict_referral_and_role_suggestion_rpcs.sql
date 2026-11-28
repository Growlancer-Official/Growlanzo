-- 20271128000004_restrict_referral_and_role_suggestion_rpcs.sql
--
-- Two SECURITY DEFINER helpers were executable by any signed-in user even
-- though they act on data the caller does not own. Found by the 150-user scale
-- run (--phase=security):
--
-- 1. referral_coins_earned_this_month(p_user_id) returned another user's
--    monthly referral earnings to any authenticated caller. It only reads, but
--    it is not the caller's data, so it must be self-or-service-role only.
--    (referral_remaining_monthly_cap calls it, so it inherits the same guard;
--    the referral page still works because it only ever asks for the caller.)
--
-- 2. refresh_role_suggestions(p_role_id) recomputed and wrote
--    team_project_roles.suggested_freelancers for ANY role id, including roles
--    belonging to another client's team project. It is called internally by the
--    freelancer-profile / team-role triggers, which run as the function owner,
--    so revoking the browser grant keeps those paths working while closing the
--    direct cross-tenant write.

BEGIN;

CREATE OR REPLACE FUNCTION public.referral_coins_earned_this_month(p_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_total integer;
BEGIN
  IF auth.uid() IS NOT NULL
     AND auth.uid() IS DISTINCT FROM p_user_id
     AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'referral earnings are only readable by their owner'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(SUM(l.amount), 0)::integer INTO v_total
    FROM public.grow_coin_ledger l
   WHERE l.user_id = p_user_id
     AND l.amount > 0
     AND l.created_at >= date_trunc('month', now())
     AND (
       l.reason = 'referral_bonus'
       OR l.reason = 'referee_referral_bonus' AND COALESCE(l.metadata->>'role', 'referrer') = 'referrer'
       OR l.reason = 'kyc_bonus' AND COALESCE(l.metadata->>'role', 'referrer') = 'referrer'
       OR l.reason = 'referral_project_reward' AND COALESCE(l.metadata->>'role', 'referrer') = 'referrer'
     );

  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.referral_coins_earned_this_month(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.referral_coins_earned_this_month(uuid) TO authenticated, service_role;

-- Role suggestions are derived data written by triggers; browsers have no
-- reason to write them for anyone.
REVOKE ALL ON FUNCTION public.refresh_role_suggestions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_role_suggestions(uuid) TO service_role;

-- Fail-closed guards: refuse the deploy if a grant crept back.
DO $guards$
DECLARE
  v_open text;
BEGIN
  SELECT string_agg(p.proname, ', ') INTO v_open
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'refresh_role_suggestions'
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE');
  IF v_open IS NOT NULL THEN
    RAISE EXCEPTION 'refresh_role_suggestions is still executable by authenticated';
  END IF;
END;
$guards$;

NOTIFY pgrst, 'reload schema';

COMMIT;

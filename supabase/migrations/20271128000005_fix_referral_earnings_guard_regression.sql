-- 20271128000005_fix_referral_earnings_guard_regression.sql
--
-- 20271128000004 put an auth.uid() = p_user_id guard INSIDE
-- referral_coins_earned_this_month(). That function is also called from other
-- SECURITY DEFINER RPCs on the caller's behalf — process_referral() reads the
-- REFERRER's monthly earnings while the referee is signed in — so every
-- referral claim started failing with 42501 ("referral earnings are only
-- readable by their owner"). Caught immediately by the scale suite's coins
-- phase.
--
-- The correct fix is the privilege, not a runtime guard: keep the function
-- executable only by service_role. Internal callers (process_referral,
-- award_referral_*, referral_remaining_monthly_cap) are SECURITY DEFINER and
-- therefore still execute it as the owner, while a browser can no longer read
-- another user's earnings.

BEGIN;

CREATE OR REPLACE FUNCTION public.referral_coins_earned_this_month(p_user_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT COALESCE(SUM(l.amount), 0)::integer
    FROM public.grow_coin_ledger l
   WHERE l.user_id = p_user_id
     AND l.amount > 0
     AND l.created_at >= date_trunc('month', now())
     AND (
       l.reason = 'referral_bonus'
       OR l.reason = 'referee_referral_bonus' AND COALESCE(l.metadata->>'role', 'referrer') = 'referrer'
       OR l.reason = 'kyc_bonus' AND COALESCE(l.metadata->>'role', 'referrer') = 'referrer'
       OR l.reason = 'referral_project_reward' AND COALESCE(l.metadata->>'role', 'referrer') = 'referrer'
     )
$$;

REVOKE ALL ON FUNCTION public.referral_coins_earned_this_month(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.referral_coins_earned_this_month(uuid) TO service_role;

-- referral_remaining_monthly_cap stays browser-callable (the referral page asks
-- for the caller's own remaining cap) and still works: it is SECURITY DEFINER,
-- so its internal call to referral_coins_earned_this_month runs as the owner.
REVOKE ALL ON FUNCTION public.referral_remaining_monthly_cap(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.referral_remaining_monthly_cap(uuid) TO authenticated, service_role;

-- Fail-closed guards.
DO $guards$
DECLARE
  v_leak text;
BEGIN
  SELECT string_agg(p.proname, ', ') INTO v_leak
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'referral_coins_earned_this_month'
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE');
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION 'referral_coins_earned_this_month is still executable by authenticated';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.referral_remaining_monthly_cap(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'referral_remaining_monthly_cap must stay callable by the referral page';
  END IF;
END;
$guards$;

NOTIFY pgrst, 'reload schema';

COMMIT;

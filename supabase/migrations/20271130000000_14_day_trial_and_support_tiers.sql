-- ─────────────────────────────────────────────────────────────────────────────
-- 14-DAY FREE TRIAL (both roles, no card) + HONEST SUPPORT TIERS
--
-- Founder decision (2026-11-30):
--   • Every new account — freelancer AND client — gets 14 days of Premium free,
--     with no credit card and no payment method on file. The trial expires by
--     itself and the account falls back to the free plan; the user can cancel
--     at any moment (cancel_at_period_end on their own row).
--   • Free users get BASIC support: in-app AI assistant, Help Center, email and
--     ordinary support tickets. Premium gets PRIORITY support: tickets are
--     escalated in the queue and ride the priority AI lane.
--
-- What this migration changes:
--   1. `trial_days = 14` on the two buyable plans (one per role) + truthful
--      feature copy that names the trial and the support tier.
--   2. The old rule "free freelancers may not open a ticket at all" is removed
--      (20270305/20270306). It contradicted the new basic-support promise and
--      made the free plan look supportless. In its place the SERVER decides the
--      tier: a Pro insert is escalated to 'high'; a non-Pro insert can never
--      self-claim 'high'/'urgent' (it is clamped to 'normal'), so "priority"
--      stays a real difference instead of a label anyone can pick.
--   3. `my_support_tier()` gives the UI the same server-derived truth (tier,
--      first-response target) instead of guessing from a client flag.
--
-- Money safety: no money table, no price change (₹199 stays the only price),
-- no new grant on any table; the only new function is read-only and derives
-- identity from auth.uid().
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- ─── 1. 14-day trial on both buyable plans ───────────────────────────────────
UPDATE public.subscription_plans
   SET trial_days = 14,
       description = '14-day free trial, no card required. Everything paid is included: unlimited AI assistant, AI writing at 100 generations per day, advanced analytics, priority support and the PRO badge.',
       features = jsonb_build_array(
         '14-day free trial — no card required',
         'Unlimited AI assistant messages',
         'AI writing — 100 generations per day (Free: 5 per day)',
         'Advanced analytics — earnings trends, proposal funnel, ratings, top categories',
         'Priority support — tickets escalated and a faster AI lane',
         'PRO badge on your profile and proposals',
         'Cancel anytime — no lock-in'
       ),
       updated_at = now()
 WHERE id = 'premium_monthly';

UPDATE public.subscription_plans
   SET trial_days = 14,
       description = '14-day free trial, no card required. Everything paid for clients in one plan: unlimited AI assistant, AI project writing, advanced hiring analytics, priority support, the PRO badge and custom project posting included.',
       features = jsonb_build_array(
         '14-day free trial — no card required',
         'Unlimited AI assistant messages',
         'AI writing for project posts — 100 generations per day (Free: 5 per day)',
         'Advanced hiring analytics — spend trends, proposal funnel, top categories',
         'Custom project posting included — no 100-coin credit needed',
         'Priority support — tickets escalated and a faster AI lane',
         'PRO badge on your account',
         'Cancel anytime — no lock-in'
       ),
       updated_at = now()
 WHERE id = 'client_premium_monthly';

-- ─── 2. Support tiers: basic for everyone, priority for Premium ─────────────
-- Remove the old "free freelancers cannot open a ticket" gate. Basic support is
-- now part of the free plan for both roles, as promised on Pricing/support.
DROP TRIGGER IF EXISTS trg_enforce_freelancer_support_tier ON public.support_tickets;
DROP FUNCTION IF EXISTS public.enforce_freelancer_support_tier();

-- Fold the old Pro-escalation trigger into one authoritative tier function so
-- there is a single place that decides a ticket's priority.
DROP TRIGGER IF EXISTS trg_escalate_pro_support_ticket ON public.support_tickets;
DROP FUNCTION IF EXISTS public.escalate_pro_support_ticket();

CREATE OR REPLACE FUNCTION public.apply_support_tier()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_role   text;
  v_pro    boolean;
BEGIN
  -- Service role / cron / admin tooling: no end-user identity to tier.
  IF v_caller IS NULL THEN
    RETURN NEW;
  END IF;

  -- A ticket always belongs to its own author.
  IF NEW.user_id IS DISTINCT FROM v_caller THEN
    RAISE EXCEPTION 'You can only open a support ticket for your own account';
  END IF;

  -- Identity/role come from the database, never from the request payload.
  SELECT p.role INTO v_role FROM public.profiles p WHERE p.id = v_caller;
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Your profile could not be found, so your support tier could not be verified. Please reload and try again, or email support.';
  END IF;
  IF v_role IN ('freelancer', 'client') AND NEW.user_role IS DISTINCT FROM v_role THEN
    NEW.user_role := v_role;
  END IF;

  v_pro := public.user_has_active_pro(v_caller);

  IF v_pro THEN
    -- Premium: small/normal requests are escalated for them in the queue. Their
    -- own 'urgent' choice is never downgraded.
    IF NEW.priority IS NULL OR NEW.priority IN ('low', 'normal') THEN
      NEW.priority := 'high';
    END IF;
  ELSE
    -- Basic: everyone is served, but the queue is not jumped by a label. A
    -- free ticket can be low/normal only; genuinely urgent cases go to email.
    IF NEW.priority IS NULL OR NEW.priority IN ('high', 'urgent') THEN
      NEW.priority := 'normal';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_support_tier() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_support_tier() TO service_role;

CREATE TRIGGER trg_apply_support_tier
  BEFORE INSERT ON public.support_tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.apply_support_tier();

-- ─── 3. Read-only tier for the UI (same truth the trigger enforces) ─────────
CREATE OR REPLACE FUNCTION public.my_support_tier()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_pro boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'tier', 'none', 'plan', 'none', 'first_response_hours', NULL,
      'can_choose_urgent', false, 'escalated', false
    );
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  v_pro := public.user_has_active_pro(v_uid);

  RETURN jsonb_build_object(
    'tier', CASE WHEN v_pro THEN 'priority' ELSE 'basic' END,
    'plan', CASE WHEN v_pro THEN 'premium' ELSE 'free' END,
    'role', v_role,
    -- Honest targets, not an SLA guarantee: Premium first response within
    -- 12 business hours, basic within 2 business days.
    'first_response_hours', CASE WHEN v_pro THEN 12 ELSE 48 END,
    'can_choose_urgent', v_pro,
    'escalated', v_pro
  );
END;
$$;

REVOKE ALL ON FUNCTION public.my_support_tier() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_support_tier() TO authenticated, service_role;

-- ─── 4. Fail closed: a guard that silently did not install is worse ─────────
DO $trial_support_assert$
DECLARE
  v_src text;
BEGIN
  IF (SELECT count(*) FROM public.subscription_plans
       WHERE price > 0 AND is_active) <> 2 THEN
    RAISE EXCEPTION 'expected exactly two buyable paid plans (one per role), found %',
      (SELECT count(*) FROM public.subscription_plans WHERE price > 0 AND is_active);
  END IF;

  IF (SELECT count(*) FROM public.subscription_plans
       WHERE id IN ('premium_monthly', 'client_premium_monthly')) <> 2 THEN
    RAISE EXCEPTION 'both role plans must exist before the trial update';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.subscription_plans
     WHERE id IN ('premium_monthly', 'client_premium_monthly')
       AND (trial_days <> 14 OR is_active IS NOT TRUE)
  ) THEN
    RAISE EXCEPTION 'both role plans must be active with a 14-day trial';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
     WHERE tgname = 'trg_apply_support_tier' AND NOT tgisinternal AND tgenabled <> 'D'
  ) THEN
    RAISE EXCEPTION 'support tier trigger is missing or disabled';
  END IF;

  IF to_regprocedure('public.enforce_freelancer_support_tier()') IS NOT NULL THEN
    RAISE EXCEPTION 'the old ticket-blocking gate still exists';
  END IF;

  SELECT prosrc INTO v_src
    FROM pg_proc
   WHERE proname = 'apply_support_tier' AND pronamespace = 'public'::regnamespace;
  IF v_src IS NULL
     OR position('user_has_active_pro' IN v_src) = 0
     OR position('FROM public.profiles' IN v_src) = 0 THEN
    RAISE EXCEPTION 'support tier guard does not derive identity and entitlement from the database';
  END IF;

  IF to_regprocedure('public.my_support_tier()') IS NULL THEN
    RAISE EXCEPTION 'my_support_tier() was not created';
  END IF;
END
$trial_support_assert$;

COMMIT;

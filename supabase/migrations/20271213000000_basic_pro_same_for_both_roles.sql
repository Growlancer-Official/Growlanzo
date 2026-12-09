-- ─────────────────────────────────────────────────────────────────────────────
-- ONE TIER LOGIC FOR BOTH ROLES.
--
-- Basic means the same thing for a client and a freelancer:
--   Basic = 10 AI assistant messages/month, 5 AI writings/day, matching,
--           escrow, standard support.
-- Pro means the same thing for both (₹199/month, optional, 14-day no-card trial):
--   Pro = unlimited AI assistant messages, 100 AI writings/day, advanced
--         analytics, priority support, PRO badge.
--
-- Nothing here changes a price. It only makes the plan rows say the same thing
-- for both roles and removes the old "client AI is free for life" copy from the
-- database. The edge functions enforce the same allowance for both roles
-- (ai-assistant uses consume_ai_message for everyone; ai-writer gives Basic 5/day
-- and Pro 100/day to every account).
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- 1. Basic rows: same features for both roles ────────────────────────────────
UPDATE public.subscription_plans
SET features = jsonb_build_array(
      '10 AI assistant messages per month',
      'AI-powered matching',
      '5 AI writings per day',
      'Standard support',
      'Escrow protection and 5% flat commission'
    ),
    ai_messages_limit = 10,
    ai_priority = false,
    updated_at = now()
WHERE id IN ('free', 'client_free');

-- 2. Pro rows: same features for both roles, worded for what the role does ───
UPDATE public.subscription_plans
SET features = jsonb_build_array(
      '14-day free trial — no card required',
      'Unlimited AI assistant messages',
      '100 AI writings per day (Basic: 5 per day)',
      'Advanced analytics — trends, funnels, top categories and ratings',
      'Priority support — tickets escalated and a faster AI lane',
      'PRO badge on your account',
      'Cancel anytime — no lock-in'
    ),
    ai_messages_limit = 1000,
    ai_priority = true,
    trial_days = 14,
    updated_at = now()
WHERE id = 'premium_monthly';

UPDATE public.subscription_plans
SET features = jsonb_build_array(
      '14-day free trial — no card required',
      'Unlimited AI assistant messages',
      '100 AI writings per day (Basic: 5 per day)',
      'Advanced hiring analytics — spend trends, proposal funnel, top categories',
      'Custom project posting included — no 100-coin credit needed',
      'Priority support — tickets escalated and a faster AI lane',
      'PRO badge on your account',
      'Cancel anytime — no lock-in'
    ),
    ai_messages_limit = 1000,
    ai_priority = true,
    trial_days = 14,
    updated_at = now()
WHERE id = 'client_premium_monthly';

-- 3. No plan row may promise free-forever AI any more ────────────────────────
UPDATE public.subscription_plans
SET features = (
  SELECT jsonb_agg(
           CASE
             WHEN lower(f) LIKE '%free for life%' OR lower(f) LIKE '%free forever%'
               OR lower(f) LIKE '%lifetime%'
             THEN 'AI tools are included in Pro'
             ELSE f
           END
         )
  FROM jsonb_array_elements_text(features) AS t(f)
)
WHERE features::text ~* 'free for life|free forever|lifetime';

-- 4. Assertions — the deploy fails if the tiers drift apart ──────────────────
DO $$
DECLARE
  v_basic integer;
  v_pro   integer;
  v_bad   integer;
BEGIN
  SELECT ai_messages_limit INTO v_basic FROM public.subscription_plans WHERE id = 'free';
  IF v_basic IS DISTINCT FROM 10 THEN
    RAISE EXCEPTION 'freelancer Basic must allow 10 AI messages/month (got %)', v_basic;
  END IF;
  SELECT ai_messages_limit INTO v_basic FROM public.subscription_plans WHERE id = 'client_free';
  IF v_basic IS DISTINCT FROM 10 THEN
    RAISE EXCEPTION 'client Basic must allow 10 AI messages/month (got %)', v_basic;
  END IF;

  SELECT count(DISTINCT (price, interval, trial_days, ai_messages_limit, ai_priority))
    INTO v_pro
    FROM public.subscription_plans
   WHERE id IN ('premium_monthly', 'client_premium_monthly');
  IF v_pro <> 1 THEN
    RAISE EXCEPTION 'the two Pro rows disagree on price/limits/trial (distinct shapes = %)', v_pro;
  END IF;

  SELECT count(*) INTO v_bad
    FROM public.subscription_plans
   WHERE features::text ~* 'free for life|free forever|lifetime';
  IF v_bad > 0 THEN
    RAISE EXCEPTION '% plan row(s) still promise free-forever AI', v_bad;
  END IF;

  SELECT count(*) INTO v_bad
    FROM public.subscription_plans
   WHERE price > 0 AND is_active;
  IF v_bad <> 2 THEN
    RAISE EXCEPTION 'expected exactly 2 active paid plans (one per role), found %', v_bad;
  END IF;
END $$;

COMMIT;

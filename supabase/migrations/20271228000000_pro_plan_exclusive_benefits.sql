-- ─────────────────────────────────────────────────────────────────────────────
-- PRO MUST NOT REPEAT THE FREE PLAN.
--
-- Found live: the paid rows were fine, but the client Free row still said
-- "Client AI tools are free for life", and the plan copy listed the same
-- platform basics on both sides. A buyer could not see what ₹199 actually buys.
--
-- Rule enforced here, for BOTH roles:
--   • Basic = 10 AI assistant messages/month, 5 AI writings/day, simple
--     dashboard, standard support queue.
--   • Pro   = ONLY what Basic does not have: unlimited AI messages,
--     100 AI writings/day, advanced analytics, priority support, PRO badge
--     (+ custom project posting included for clients).
--   • No paid feature string may be identical to a free feature string.
--
-- Pricing, commission, escrow, matching and ranking do not change. Those are
-- the same for every account and are never sold as a Pro benefit.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- 1. Free rows: plain description of what Basic includes. No "free for life"
--    promise anywhere (client AI is not free for life; it is 10 messages/month).
UPDATE public.subscription_plans
SET description = 'Basic for every account: 10 AI assistant messages a month, 5 AI writings a day, matching, the simple dashboard and basic support. Pro adds the extra capacity.',
    features = jsonb_build_array(
      '10 AI assistant messages per month',
      'AI writing — 5 generations per day',
      'AI-powered matching',
      'Personalized AI assistant',
      'Simple analytics dashboard',
      'Basic support — standard queue'
    ),
    updated_at = now()
WHERE id IN ('free', 'client_free');

-- 2. Paid rows: each line names the gap against Basic, so the value is visible.
UPDATE public.subscription_plans
SET features = jsonb_build_array(
      '14-day free trial — no card required',
      'Unlimited AI assistant messages (Basic: 10 per month)',
      'AI writing — 100 generations per day (Basic: 5)',
      'Advanced analytics — earnings trends, proposal funnel, ratings (Basic: simple dashboard)',
      'Priority support — priority queue and faster AI lane (Basic: standard queue)',
      'PRO badge on your account (Basic: none)'
    ),
    description = '14-day free trial, no card required. Only what Basic does not have: unlimited AI assistant messages, AI writing at 100 generations a day, advanced analytics, priority support and the PRO badge.',
    updated_at = now()
WHERE id = 'premium_monthly';

UPDATE public.subscription_plans
SET features = jsonb_build_array(
      '14-day free trial — no card required',
      'Unlimited AI assistant messages (Basic: 10 per month)',
      'AI writing — 100 generations per day (Basic: 5)',
      'Advanced hiring analytics — spend trends, proposal funnel, ratings (Basic: simple dashboard)',
      'Custom project posting included — 0 coins (Basic: 100 Grow Coins)',
      'Priority support — priority queue and faster AI lane (Basic: standard queue)',
      'PRO badge on your account (Basic: none)'
    ),
    description = '14-day free trial, no card required. Only what Basic does not have: unlimited AI assistant messages, AI project writing at 100 generations a day, advanced hiring analytics, custom project posting included, priority support and the PRO badge.',
    updated_at = now()
WHERE id = 'client_premium_monthly';

-- 3. Assertions — the deploy fails if Free and Pro drift back together.
DO $$
DECLARE
  v_bad integer;
  v_txt text;
BEGIN
  -- No free-forever promise may survive anywhere.
  SELECT count(*) INTO v_bad
    FROM public.subscription_plans
   WHERE description ILIKE '%free for life%' OR features::text ILIKE '%free for life%'
      OR description ILIKE '%free forever%' OR features::text ILIKE '%free forever%';
  IF v_bad > 0 THEN
    RAISE EXCEPTION '% plan row(s) still promise free-forever AI', v_bad;
  END IF;

  -- No paid feature may be an exact copy of a free feature.
  SELECT count(*) INTO v_bad
    FROM public.subscription_plans paid
    CROSS JOIN public.subscription_plans basic
    CROSS JOIN LATERAL jsonb_array_elements_text(paid.features) AS pfeat(pf)
    CROSS JOIN LATERAL jsonb_array_elements_text(basic.features) AS bfeat(bf)
   WHERE paid.id IN ('premium_monthly', 'client_premium_monthly')
     AND basic.id IN ('free', 'client_free')
     AND lower(trim(pf)) = lower(trim(bf));
  IF v_bad > 0 THEN
    RAISE EXCEPTION '% paid feature(s) are identical to a free feature', v_bad;
  END IF;

  -- Both paid rows must state the five real gaps.
  FOREACH v_txt IN ARRAY ARRAY['premium_monthly', 'client_premium_monthly'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.subscription_plans
       WHERE id = v_txt
         AND features::text ILIKE '%Unlimited AI assistant messages%'
         AND features::text ILIKE '%100 generations per day%'
         AND features::text ILIKE '%Advanced%analytics%'
         AND features::text ILIKE '%Priority support%'
         AND features::text ILIKE '%PRO badge%'
    ) THEN
      RAISE EXCEPTION 'paid row % is missing an exclusive benefit', v_txt;
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.subscription_plans
       WHERE id = v_txt AND price <> 199
    ) THEN
      RAISE EXCEPTION 'paid row % must stay at ₹199', v_txt;
    END IF;
  END LOOP;

  -- Basic is identical for both roles and capped at 10 messages.
  SELECT count(DISTINCT ai_messages_limit) INTO v_bad
    FROM public.subscription_plans WHERE id IN ('free', 'client_free');
  IF v_bad <> 1 THEN
    RAISE EXCEPTION 'free rows disagree on the AI message limit';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.subscription_plans
     WHERE id IN ('free', 'client_free') AND ai_messages_limit <> 10
  ) THEN
    RAISE EXCEPTION 'Basic must allow 10 AI messages/month for both roles';
  END IF;
END $$;

COMMIT;

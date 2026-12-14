-- ─────────────────────────────────────────────────────────────────────────────
-- FREE HAS NO DAILY OR WEEKLY CAP.
--
-- Founder decision (2026-12-14): every Basic allowance resets monthly for BOTH
-- roles. The AI writer was still 5/day, so a free client or freelancer could
-- not plan a week's work. Basic is now 10 AI writings per CALENDAR MONTH (UTC)
-- and the meter reads that same monthly bucket. Pro stays 100 per DAY.
--
-- The counter still lives in rate_limits with the exact window start as the
-- unique key: month start for Basic, UTC day start for Pro.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- 1. The read-only meter must use the same window and limit as the function.
CREATE OR REPLACE FUNCTION public.get_ai_writer_usage()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_used integer := 0;
  v_limit integer := 10;
  v_is_pro boolean := false;
  v_role text := NULL;
  v_window timestamptz;
  v_period text := 'month';
BEGIN
  IF v_user IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT role, COALESCE(is_pro, false) INTO v_role, v_is_pro
  FROM public.profiles
  WHERE id = v_user;

  -- Basic: calendar month (no daily/weekly reset). Pro: UTC day.
  IF v_is_pro THEN
    v_window := date_trunc('day', now());
    v_limit  := 100;
    v_period := 'day';
  ELSE
    v_window := date_trunc('month', now());
    v_limit  := 10;
    v_period := 'month';
  END IF;

  -- Exact bucket: never sums old daily rows into the monthly allowance.
  SELECT COALESCE(count, 0) INTO v_used
  FROM public.rate_limits
  WHERE identifier = v_user::text
    AND route = 'ai-writer'
    AND window_start = v_window;

  RETURN jsonb_build_object(
    'used', v_used,
    'limit', v_limit,
    'remaining', GREATEST(0, v_limit - v_used),
    'is_pro', v_is_pro,
    'role', v_role,
    'period', v_period
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_ai_writer_usage() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_ai_writer_usage() TO authenticated;

-- 2. Plan rows tell the same truth (copy + meter cannot drift).
UPDATE public.subscription_plans
SET features = jsonb_build_array(
      '10 AI assistant messages per month',
      'AI writing — 10 AI writings per month',
      'AI-powered matching',
      'Personalized AI assistant',
      'Simple analytics dashboard',
      'Basic support — standard queue'
    ),
    description = 'Basic for every account: 10 AI assistant messages a month, 10 AI writings a month, matching, the simple dashboard and basic support. Pro adds the extra capacity.',
    updated_at = now()
WHERE id IN ('free', 'client_free');

UPDATE public.subscription_plans
SET features = jsonb_build_array(
      '14-day free trial — no card required',
      'Unlimited AI assistant messages (Basic: 10 per month)',
      'AI writing — 100 generations per day (Basic: 10 per month)',
      'Advanced analytics — earnings trends, proposal funnel, ratings (Basic: simple dashboard)',
      'Priority support — priority queue and faster AI lane (Basic: standard queue)',
      'PRO badge on your account (Basic: none)'
    ),
    updated_at = now()
WHERE id = 'premium_monthly';

UPDATE public.subscription_plans
SET features = jsonb_build_array(
      '14-day free trial — no card required',
      'Unlimited AI assistant messages (Basic: 10 per month)',
      'AI writing — 100 generations per day (Basic: 10 per month)',
      'Advanced hiring analytics — spend trends, proposal funnel, ratings (Basic: simple dashboard)',
      'Custom project posting included — 0 coins (Basic: 100 Grow Coins)',
      'Priority support — priority queue and faster AI lane (Basic: standard queue)',
      'PRO badge on your account (Basic: none)'
    ),
    updated_at = now()
WHERE id = 'client_premium_monthly';

-- 3. Assertions — the deploy fails if a daily/weekly Basic cap returns.
DO $$
DECLARE
  v_bad integer;
BEGIN
  -- No Basic row may promise or imply a daily/weekly allowance.
  SELECT count(*) INTO v_bad
    FROM public.subscription_plans
   WHERE id IN ('free', 'client_free')
     AND (
       features::text ~* 'per day|/day|daily|per week|weekly'
       OR description ~* 'per day|/day|daily|per week|weekly'
     );
  IF v_bad > 0 THEN
    RAISE EXCEPTION '% Basic plan row(s) still show a daily/weekly allowance', v_bad;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.subscription_plans
     WHERE id IN ('free', 'client_free')
       AND features::text ILIKE '%10 AI writings per month%'
  ) THEN
    RAISE EXCEPTION 'Basic must state 10 AI writings per month for both roles';
  END IF;

  -- The meter function must use the monthly bucket for Basic.
  -- pg_get_functiondef renders the literal as 'month'::text, so match loosely.
  IF pg_get_functiondef('public.get_ai_writer_usage()'::regprocedure)
       NOT LIKE '%date_trunc%month%' THEN
    RAISE EXCEPTION 'get_ai_writer_usage() must use a monthly window for Basic';
  END IF;

  -- Pro is still 100 per day.
  SELECT count(*) INTO v_bad
    FROM public.subscription_plans
   WHERE id IN ('premium_monthly', 'client_premium_monthly')
     AND features::text ILIKE '%100 generations per day%';
  IF v_bad <> 2 THEN
    RAISE EXCEPTION 'both paid rows must keep 100 AI writings per day';
  END IF;
END $$;

COMMIT;

-- ─────────────────────────────────────────────────────────────────────────────
-- EVERY ALLOWANCE IS MONTHLY — INCLUDING PRO.
--
-- Founder decision (2026-12-14): monthly is the safest and simplest unit in
-- every place. A calendar-month bucket is easy to explain, hard to farm and
-- cheap to police, and it keeps the value honest:
--
--   Basic:  10 AI assistant messages / month +  10 AI writings / month
--   Pro:  1,000 AI assistant messages / month + 1,000 AI writings / month
--
-- "Unlimited" is gone. Unlimited assistant messages were a blank cheque for a
-- scripted account: no spend ceiling, no abuse signal, no way to spot a bot
-- that talks all day. 1,000 messages a month is ~33 a day — well above normal
-- human use — and it is a real, stateable number.
--
-- One unit (month) and two numbers (10 free, 1,000 Pro) mean the meter, the
-- edge functions and the plan copy can never disagree about the reset day.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- ─── 1. Assistant quota: enforce 1,000/month for Pro instead of unlimited ──
CREATE OR REPLACE FUNCTION public.consume_ai_message(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_free_limit  constant integer := 10;
  v_pro_limit   constant integer := 1000;
  v_limit       integer;
  v_is_pro      boolean;
  v_used        integer;
  v_month_start timestamptz;
  v_reset_at    timestamptz;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'is_pro', false, 'is_priority', false,
                              'used', 0, 'limit', v_free_limit, 'unlimited', false,
                              'resets_at', NULL);
  END IF;

  -- Serialise concurrent sends for one user (released at commit).
  PERFORM pg_advisory_xact_lock(hashtext('ai_quota:' || p_user_id::text));

  v_month_start := date_trunc('month', now());
  v_reset_at    := v_month_start + interval '1 month';
  v_is_pro      := public.user_has_active_pro(p_user_id);
  v_limit       := CASE WHEN v_is_pro THEN v_pro_limit ELSE v_free_limit END;

  SELECT COALESCE(SUM(COALESCE(usage_count, 1)), 0)::integer
    INTO v_used
    FROM public.usage_logs
   WHERE user_id = p_user_id
     AND feature_type = 'ai_assistant'
     AND created_at >= v_month_start;

  IF v_used >= v_limit THEN
    RETURN jsonb_build_object('allowed', false, 'is_pro', v_is_pro, 'is_priority', v_is_pro,
                              'used', v_used, 'limit', v_limit, 'unlimited', false,
                              'resets_at', v_reset_at);
  END IF;

  INSERT INTO public.usage_logs (user_id, feature_type, usage_count, metadata)
  VALUES (p_user_id, 'ai_assistant', 1,
          jsonb_build_object('route', 'ai-assistant', 'recorded_at', now()));

  RETURN jsonb_build_object('allowed', true, 'is_pro', v_is_pro, 'is_priority', v_is_pro,
                            'used', v_used + 1, 'limit', v_limit, 'unlimited', false,
                            'resets_at', v_reset_at);
END;
$$;

-- Only the edge function (service role) may consume quota.
REVOKE ALL ON FUNCTION public.consume_ai_message(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_message(uuid) TO service_role;

-- ─── 2. Read-only meter must report the same monthly numbers ────────────────
CREATE OR REPLACE FUNCTION public.ai_support_entitlement()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_free   constant integer := 10;
  v_pro    constant integer := 1000;
  v_limit  integer;
  v_is_pro boolean;
  v_used   integer;
  v_reset  timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('is_pro', false, 'is_priority', false,
                              'used', 0, 'limit', v_free, 'unlimited', false,
                              'resets_at', NULL);
  END IF;

  v_reset  := date_trunc('month', now()) + interval '1 month';
  v_is_pro := public.user_has_active_pro(v_uid);
  v_limit  := CASE WHEN v_is_pro THEN v_pro ELSE v_free END;

  SELECT COALESCE(SUM(COALESCE(usage_count, 1)), 0)::integer
    INTO v_used
    FROM public.usage_logs
   WHERE user_id = v_uid
     AND feature_type = 'ai_assistant'
     AND created_at >= date_trunc('month', now());

  RETURN jsonb_build_object('is_pro', v_is_pro, 'is_priority', v_is_pro,
                            'used', v_used, 'limit', v_limit, 'unlimited', false,
                            'resets_at', v_reset);
END;
$$;

REVOKE ALL ON FUNCTION public.ai_support_entitlement() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_support_entitlement() TO authenticated, service_role;

-- ─── 3. Writer meter: one monthly bucket for both plans ────────────────────
CREATE OR REPLACE FUNCTION public.get_ai_writer_usage()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user   uuid := auth.uid();
  v_used   integer := 0;
  v_limit  integer := 10;
  v_is_pro boolean := false;
  v_role   text := NULL;
  v_window timestamptz := date_trunc('month', now());
  v_period text := 'month';
BEGIN
  IF v_user IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT role, COALESCE(is_pro, false) INTO v_role, v_is_pro
  FROM public.profiles
  WHERE id = v_user;

  IF v_is_pro THEN
    v_limit := 1000;
  END IF;

  -- Exact bucket: a month start for EVERY account, never a daily row.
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

-- ─── 4. Plan rows tell the same monthly truth ──────────────────────────────
UPDATE public.subscription_plans
SET features = jsonb_build_array(
      '14-day free trial — no card required',
      '1,000 AI assistant messages per month (Basic: 10 per month)',
      'AI writing — 1,000 generations per month (Basic: 10 per month)',
      'Advanced analytics — earnings trends, proposal funnel, ratings (Basic: simple dashboard)',
      'Priority support — priority queue and faster AI lane (Basic: standard queue)',
      'PRO badge on your account (Basic: none)'
    ),
    description = '14-day free trial, no card required. Only what Basic does not have: 1,000 AI assistant messages a month, 1,000 AI writings a month, advanced analytics, priority support and the PRO badge. Every allowance resets monthly.',
    ai_messages_limit = 1000,
    updated_at = now()
WHERE id = 'premium_monthly';

UPDATE public.subscription_plans
SET features = jsonb_build_array(
      '14-day free trial — no card required',
      '1,000 AI assistant messages per month (Basic: 10 per month)',
      'AI writing — 1,000 generations per month (Basic: 10 per month)',
      'Advanced hiring analytics — spend trends, proposal funnel, ratings (Basic: simple dashboard)',
      'Custom project posting included — 0 coins (Basic: 100 Grow Coins)',
      'Priority support — priority queue and faster AI lane (Basic: standard queue)',
      'PRO badge on your account (Basic: none)'
    ),
    description = '14-day free trial, no card required. Only what Basic does not have: 1,000 AI assistant messages a month, 1,000 AI writings a month, advanced hiring analytics, custom project posting, priority support and the PRO badge. Every allowance resets monthly.',
    ai_messages_limit = 1000,
    updated_at = now()
WHERE id = 'client_premium_monthly';

-- ─── 5. Assertions — the deploy fails if a daily cap or "unlimited" returns ─
DO $$
DECLARE
  v_bad integer;
BEGIN
  -- Basic still states its monthly numbers and never a daily one.
  SELECT count(*) INTO v_bad
    FROM public.subscription_plans
   WHERE id IN ('free', 'client_free')
     AND (
       features::text ~* 'per day|/day|daily|per week|weekly|unlimited'
       OR description ~* 'per day|/day|daily|per week|weekly|unlimited'
     );
  IF v_bad > 0 THEN
    RAISE EXCEPTION '% Basic plan row(s) still show a daily or unlimited claim', v_bad;
  END IF;

  -- Every active paid row must state the real monthly caps, and no daily one.
  SELECT count(*) INTO v_bad
    FROM public.subscription_plans
   WHERE id IN ('premium_monthly', 'client_premium_monthly')
     AND features::text ILIKE '%1,000 AI assistant messages per month%'
     AND features::text ILIKE '%1,000 generations per month%'
     AND features::text NOT ILIKE '%unlimited%'
     AND features::text !~* 'per day|/day|daily|per week|weekly';
  IF v_bad <> 2 THEN
    RAISE EXCEPTION 'both paid rows must state 1,000 AI messages and 1,000 writings per month (no daily caps)';
  END IF;

  IF pg_get_functiondef('public.consume_ai_message(uuid)'::regprocedure)
       NOT LIKE '%1000%' THEN
    RAISE EXCEPTION 'consume_ai_message() must cap Pro at 1,000 messages per month';
  END IF;

  IF pg_get_functiondef('public.get_ai_writer_usage()'::regprocedure)
       NOT LIKE '%1000%' THEN
    RAISE EXCEPTION 'get_ai_writer_usage() must report the 1,000/month Pro cap';
  END IF;
END $$;

COMMIT;

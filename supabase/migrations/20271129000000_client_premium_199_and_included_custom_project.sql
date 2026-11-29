-- ─────────────────────────────────────────────────────────────────────────────
-- CLIENT PREMIUM — one plan, ₹199/month, paid with 199 Grow Coins, exactly like
-- the freelancer plan.
--
-- What changes:
--   1. `client_premium_monthly` becomes a real, purchasable client plan at ₹199
--      (it was retired by 20270301000000's "one paid plan" sweep, which was
--      written when clients had no paid plan at all). There is still exactly ONE
--      price in the product: ₹199. Each role has its own plan row so features
--      can be worded for what that role actually uses.
--   2. `redeem_grow_coins_for_premium()` becomes role-aware: a freelancer gets
--      `premium_monthly`, a client gets `client_premium_monthly`. Cost is the
--      plan price in coins (₹1 = 1 coin) — 199 coins, with NO extra charge.
--      Previously the RPC refused clients outright.
--   3. The custom-project credit (100 coins) is INCLUDED for a Premium client:
--      `redeem_grow_coins_for_custom_project()` returns a credit for 0 coins and
--      never touches the ledger. The reward row records `coins = 0` plus
--      `metadata.included_with_premium = true`, so the audit trail still shows
--      where the posting came from. The CHECK on `coins` is relaxed to >= 0 for
--      exactly that case.
--
-- Money safety: no new client-writable table, no new grant; every write stays
-- inside the existing SECURITY DEFINER functions with `auth.uid()` as the only
-- identity source, ledger idempotency preserved, and no client-supplied price.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- 1. A zero-coin credit is legal (Premium inclusion), a negative one never is.
ALTER TABLE public.custom_project_rewards
  DROP CONSTRAINT IF EXISTS custom_project_rewards_coins_check;
ALTER TABLE public.custom_project_rewards
  ADD CONSTRAINT custom_project_rewards_coins_check CHECK (coins >= 0);

-- 2. The client plan row ─────────────────────────────────────────────────────
INSERT INTO public.subscription_plans (
  id, name, description, price, interval, role, features,
  is_active, ai_messages_limit, ai_priority, trial_days, currency, updated_at
) VALUES (
  'client_premium_monthly',
  'Client Premium',
  'Everything paid for clients in one plan: unlimited AI assistant, AI project writing, advanced hiring analytics, the Premium badge and custom project posting included.',
  199,
  'month',
  'client',
  jsonb_build_array(
    'Unlimited AI assistant messages',
    'AI writing for project posts — 100 generations per day (Free: 5 per day)',
    'Advanced analytics — spend and hiring trends, proposal funnel, top categories',
    'Custom project posting included — no 100-coin credit needed',
    'Premium badge on your account',
    'Cancel anytime — no lock-in'
  ),
  true,
  1000,
  true,
  0,
  'INR',
  now()
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price = EXCLUDED.price,
  interval = EXCLUDED.interval,
  role = EXCLUDED.role,
  features = EXCLUDED.features,
  is_active = EXCLUDED.is_active,
  ai_messages_limit = EXCLUDED.ai_messages_limit,
  ai_priority = EXCLUDED.ai_priority,
  trial_days = EXCLUDED.trial_days,
  currency = EXCLUDED.currency,
  updated_at = now();

-- 3. Role-aware coin redemption ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.redeem_grow_coins_for_premium(p_idempotency_key uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_plan public.subscription_plans%ROWTYPE;
  v_plan_id text;
  v_home text;
  v_cost integer;
  v_balance integer;
  v_reserved integer;
  v_existing public.grow_coin_ledger%ROWTYPE;
  v_sub_id uuid;
  v_end timestamptz;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized');
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_user_id;
  IF v_role IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Profile not found');
  END IF;

  -- Both roles have one plan each; there is no costlier tier for anybody.
  v_plan_id := CASE WHEN v_role = 'client' THEN 'client_premium_monthly' ELSE 'premium_monthly' END;
  v_home := CASE WHEN v_role = 'client' THEN '/client/premium' ELSE '/pro' END;

  SELECT * INTO v_plan
    FROM public.subscription_plans
   WHERE id = v_plan_id AND is_active = true;

  IF NOT FOUND OR COALESCE(v_plan.price, 0) <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Premium plan is not available');
  END IF;

  -- 1 coin = ₹1, so a month costs the plan price in coins (199).
  v_cost := CEIL(v_plan.price)::integer;

  PERFORM 1 FROM public.profiles WHERE id = v_user_id FOR UPDATE;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
      FROM public.grow_coin_ledger
     WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key
     LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'success', true, 'already_processed', true, 'coins', ABS(v_existing.amount)
      );
    END IF;
  END IF;

  -- Already paying for Premium? Refuse rather than stack months silently.
  IF EXISTS (
    SELECT 1 FROM public.subscriptions s
     WHERE s.user_id = v_user_id
       AND s.status IN ('active', 'trial')
       AND COALESCE(s.subscription_end_date, s.expiry_date) > now()
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'You already have an active Premium subscription');
  END IF;

  SELECT COALESCE(SUM(amount), 0)::integer INTO v_balance
    FROM public.grow_coin_ledger WHERE user_id = v_user_id;
  v_reserved := public.grow_coin_reserved_amount(v_user_id);

  IF v_balance - v_reserved < v_cost THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Insufficient Grow Coins',
      'required', v_cost,
      'available', GREATEST(v_balance - v_reserved, 0)
    );
  END IF;

  INSERT INTO public.grow_coin_ledger (
    user_id, amount, reason, reference_id, idempotency_key, metadata
  ) VALUES (
    v_user_id, -v_cost, 'redemption_premium', NULL, p_idempotency_key,
    jsonb_build_object('plan_id', v_plan.id, 'coins_per_inr', 1, 'role', v_role)
  );

  PERFORM set_config('app.subscription_internal_write', 'internal', true);
  PERFORM set_config('app.bypass_privilege_check', 'true', true);

  UPDATE public.subscriptions
     SET status = 'cancelled', cancel_at_period_end = true, updated_at = now()
   WHERE user_id = v_user_id AND status IN ('active', 'trial');

  v_end := now() + interval '1 month';

  INSERT INTO public.subscriptions (
    user_id, plan_id, plan, status, payment_provider,
    subscription_start_date, subscription_end_date, expiry_date,
    cancel_at_period_end, updated_at
  ) VALUES (
    v_user_id, v_plan.id, 'pro', 'active', 'grow_coins',
    now(), v_end, v_end, false, now()
  )
  ON CONFLICT (user_id, plan_id) DO UPDATE SET
    status = 'active',
    plan = 'pro',
    payment_provider = 'grow_coins',
    subscription_start_date = now(),
    subscription_end_date = v_end,
    expiry_date = v_end,
    cancel_at_period_end = false,
    updated_at = now()
  RETURNING id INTO v_sub_id;

  UPDATE public.profiles SET is_pro = true WHERE id = v_user_id;

  INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
  VALUES (
    v_user_id, 'system', 'Premium unlocked with Grow Coins',
    'Your Grow Coins paid for one month of Premium. It is active until ' ||
      to_char(v_end, 'DD Mon YYYY') || '.',
    v_home,
    jsonb_build_object('coins', v_cost, 'subscription_id', v_sub_id, 'plan_id', v_plan.id)
  );

  RETURN jsonb_build_object(
    'success', true,
    'coins', v_cost,
    'plan_id', v_plan.id,
    'subscription_id', v_sub_id,
    'expires_at', v_end
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.redeem_grow_coins_for_premium(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_grow_coins_for_premium(uuid) TO authenticated;

-- 4. Custom project credit is included for a Premium client ─────────────────
CREATE OR REPLACE FUNCTION public.redeem_grow_coins_for_custom_project(p_idempotency_key uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_cost integer := 100;
  v_premium boolean := false;
  v_balance integer;
  v_reserved integer;
  v_existing public.grow_coin_ledger%ROWTYPE;
  v_existing_reward public.custom_project_rewards%ROWTYPE;
  v_reward_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unauthorized');
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_user_id;
  IF v_role IS DISTINCT FROM 'client' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'The custom project reward is for client accounts only.'
    );
  END IF;

  PERFORM 1 FROM public.profiles WHERE id = v_user_id FOR UPDATE;

  IF p_idempotency_key IS NOT NULL THEN
    -- Premium-included credits have no ledger row, so look at the credit itself.
    SELECT * INTO v_existing_reward
      FROM public.custom_project_rewards
     WHERE user_id = v_user_id AND idempotency_key = p_idempotency_key
     LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'success', true, 'already_processed', true,
        'coins', v_existing_reward.coins, 'reward_id', v_existing_reward.id
      );
    END IF;

    SELECT * INTO v_existing
      FROM public.grow_coin_ledger
     WHERE user_id = v_user_id
       AND idempotency_key = p_idempotency_key
       AND reason = 'redemption_custom_project'
     LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'success', true, 'already_processed', true, 'coins', ABS(v_existing.amount)
      );
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.custom_project_rewards
     WHERE user_id = v_user_id AND status = 'unused'
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'You already have an unused custom project reward. Post that project first.'
    );
  END IF;

  -- Premium clients post custom projects with no coin charge at all.
  SELECT EXISTS (
    SELECT 1
      FROM public.subscriptions s
     WHERE s.user_id = v_user_id
       AND s.status IN ('active', 'trial')
       AND COALESCE(s.subscription_end_date, s.expiry_date) > now()
  ) INTO v_premium;

  IF NOT v_premium THEN
    SELECT COALESCE(SUM(amount), 0)::integer INTO v_balance
      FROM public.grow_coin_ledger WHERE user_id = v_user_id;
    v_reserved := public.grow_coin_reserved_amount(v_user_id);

    IF v_balance - v_reserved < v_cost THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Insufficient Grow Coins',
        'required', v_cost,
        'available', GREATEST(v_balance - v_reserved, 0)
      );
    END IF;

    INSERT INTO public.grow_coin_ledger (
      user_id, amount, reason, reference_id, idempotency_key, metadata
    ) VALUES (
      v_user_id, -v_cost, 'redemption_custom_project', NULL, p_idempotency_key,
      jsonb_build_object('coins_per_inr', 1, 'reward', 'custom_project')
    );
  END IF;

  INSERT INTO public.custom_project_rewards (user_id, coins, idempotency_key, metadata)
  VALUES (
    v_user_id,
    CASE WHEN v_premium THEN 0 ELSE v_cost END,
    p_idempotency_key,
    jsonb_build_object('included_with_premium', v_premium)
  )
  RETURNING id INTO v_reward_id;

  INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
  VALUES (
    v_user_id, 'system',
    CASE WHEN v_premium THEN 'Custom project included with Premium' ELSE 'Custom project reward unlocked' END,
    CASE WHEN v_premium
      THEN 'Your Premium plan includes custom project posting. Post your project from the referrals page — no coins were charged.'
      ELSE '100 Grow Coins were redeemed for one custom project posting. Post your project from the referrals page.'
    END,
    '/client/referrals',
    jsonb_build_object('coins', CASE WHEN v_premium THEN 0 ELSE v_cost END, 'reward_id', v_reward_id, 'event', 'custom_project_reward', 'included_with_premium', v_premium)
  );

  RETURN jsonb_build_object(
    'success', true,
    'coins', CASE WHEN v_premium THEN 0 ELSE v_cost END,
    'reward_id', v_reward_id,
    'included_with_premium', v_premium,
    'balance', (SELECT COALESCE(SUM(amount), 0)::integer FROM public.grow_coin_ledger WHERE user_id = v_user_id)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.redeem_grow_coins_for_custom_project(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_grow_coins_for_custom_project(uuid) TO authenticated;

-- Assertions (inside the same transaction, so a failure leaves nothing behind)
-- ─────────────────────────────────────────────────────────────────────────────
DO $assert$
DECLARE
  v_client RECORD;
BEGIN
  SELECT * INTO v_client FROM public.subscription_plans WHERE id = 'client_premium_monthly';
  IF NOT FOUND OR v_client.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'client_premium_monthly is missing or inactive';
  END IF;
  IF v_client.price <> 199 OR v_client.role <> 'client' THEN
    RAISE EXCEPTION 'client plan is not ₹199/month for clients (price %, role %)', v_client.price, v_client.role;
  END IF;

  IF (SELECT count(*) FROM public.subscription_plans WHERE price > 0 AND is_active) <> 2 THEN
    RAISE EXCEPTION 'expected exactly two active paid plans (one per role), found %',
      (SELECT count(*) FROM public.subscription_plans WHERE price > 0 AND is_active);
  END IF;

  -- Retired rows keep their historical prices on purpose; only PLANS A USER CAN
  -- STILL BUY have to obey the single ₹199 price.
  IF EXISTS (SELECT 1 FROM public.subscription_plans WHERE price > 0 AND is_active AND price <> 199) THEN
    RAISE EXCEPTION 'an active paid plan is priced other than ₹199';
  END IF;

  PERFORM 1 FROM public.custom_project_rewards WHERE coins < 0;
  IF FOUND THEN
    RAISE EXCEPTION 'a custom project credit has negative coins';
  END IF;
END
$assert$;

COMMIT;

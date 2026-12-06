-- Contest economics: one flat 5% everywhere, borne by the freelancer side.
--
-- Before this migration contests were the one surface where the client paid the
-- 5% on top of the prize pool and the winner kept 100% of the advertised prize.
-- That made contest fees the only place in the product where the "you keep 95%"
-- promise did not hold, and it priced the same 5% twice in two different ways
-- depending on whether the work arrived as a contract or as a contest entry.
--
-- From here on:
--   * the client funds exactly the prize pool (no fee on top),
--   * each winner is paid 95% of their advertised prize,
--   * the 5% withheld is written to platform_revenue as released commission, so
--     the admin commission balance and finance reporting see contest revenue the
--     same way they see contract commission.
--
-- Both functions are SECURITY DEFINER and were previously production-only, so
-- this file is the repo copy of record (drift closed).

-- ───────────────────────────────────────────────────────────────────────────
-- 1. Funding: charge the prize pool only.
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fund_contest_prize_from_wallet(p_contest_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'auth'
AS $function$
DECLARE
  v_uid      uuid := auth.uid();
  v_contest  RECORD;
  v_pool     NUMERIC := 0;
  v_total    NUMERIC := 0;
  v_balance  NUMERIC := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT * INTO v_contest
  FROM public.contests WHERE id = p_contest_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contest not found');
  END IF;
  IF v_contest.client_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Unauthorized: You do not own this contest';
  END IF;
  IF v_contest.prize_funded THEN
    RETURN jsonb_build_object('success', false, 'error', 'Prize is already funded');
  END IF;

  -- Prize pool = 1st + 2nd + 3rd (server-side, never trust the client).
  -- The platform's 5% is withheld from the winner's payout at award time, so the
  -- client is debited the pool only.
  v_pool := ROUND((COALESCE(v_contest.prize_amount,0) + COALESCE(v_contest.second_prize,0) + COALESCE(v_contest.third_prize,0)) * 100) / 100;
  IF v_pool <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid prize pool');
  END IF;
  v_total := v_pool;

  -- Atomic wallet debit
  INSERT INTO public.wallets (user_id, currency)
  VALUES (v_uid, 'INR')
  ON CONFLICT (user_id) DO NOTHING;

  UPDATE public.wallets
  SET balance = balance - v_total, updated_at = NOW()
  WHERE user_id = v_uid AND balance >= v_total
  RETURNING balance INTO v_balance;

  IF NOT FOUND THEN
    SELECT balance INTO v_balance FROM public.wallets WHERE user_id = v_uid;
    RETURN jsonb_build_object('success', false, 'error', 'Insufficient wallet balance', 'balance', v_balance, 'required', v_total);
  END IF;

  -- Mark prize funded + escrowed
  UPDATE public.contests
  SET prize_funded = true, escrow_amount = v_pool, prize_funded_at = NOW(), updated_at = NOW()
  WHERE id = p_contest_id;

  -- Ledger: escrowed prize pool (single debit, no separate fee transaction)
  INSERT INTO public.transactions (user_id, type, amount, currency, status, description, source, metadata)
  VALUES (v_uid, 'debit', v_pool, 'INR', 'completed', 'Contest prize escrowed', 'escrow',
          jsonb_build_object('contest_id', p_contest_id, 'method', 'wallet', 'platform_fee', 0));

  BEGIN
    INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
    VALUES (v_uid, 'contest', 'Contest prize funded',
            'Your contest prize of ₹' || v_pool || ' is now escrowed. The contest is live for submissions. Winners receive 95% — our flat 5% is deducted from each prize.',
            '/client/contests', jsonb_build_object('contest_id', p_contest_id));
  EXCEPTION WHEN OTHERS THEN NULL; END;

  RETURN jsonb_build_object('success', true, 'balance', v_balance, 'amount', v_pool, 'platform_fee', 0);
END;
$function$;

-- ───────────────────────────────────────────────────────────────────────────
-- 2. Award: pay 95% to each winner, record the withheld 5% as commission.
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.award_contest_prizes(p_contest_id uuid, p_first_submission_id uuid, p_second_submission_id uuid DEFAULT NULL::uuid, p_third_submission_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'auth'
AS $function$
DECLARE
  v_uid          uuid := auth.uid();
  v_contest      RECORD;
  v_pool         NUMERIC;
  v_paid         NUMERIC := 0;
  v_gross_paid   NUMERIC := 0;
  v_fee_paid     NUMERIC := 0;
  v_sub          RECORD;
  v_place        INT := 0;
  v_gross        NUMERIC := 0;
  v_fee          NUMERIC := 0;
  v_amount       NUMERIC := 0;
  v_winner_id    uuid := NULL;
  v_codes        jsonb := '[]'::jsonb;
  v_code         text;
  v_recipient    text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT * INTO v_contest FROM public.contests WHERE id = p_contest_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contest not found');
  END IF;
  IF v_contest.client_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Unauthorized: You do not own this contest';
  END IF;
  IF NOT v_contest.prize_funded THEN
    RETURN jsonb_build_object('success', false, 'error', 'Prize is not funded yet');
  END IF;
  IF v_contest.prize_released THEN
    RETURN jsonb_build_object('success', false, 'error', 'Prizes already released');
  END IF;
  IF v_contest.status NOT IN ('judging', 'active') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contest must be in judging or active state');
  END IF;

  v_pool := COALESCE(v_contest.escrow_amount, 0);

  -- 1st place
  IF p_first_submission_id IS NOT NULL THEN
    SELECT * INTO v_sub FROM public.contest_submissions WHERE id = p_first_submission_id AND contest_id = p_contest_id FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'error', '1st place submission not found for this contest');
    END IF;
    v_place := 1;
    v_gross := ROUND((COALESCE(v_contest.prize_amount,0)) * 100) / 100;
    v_fee := ROUND(v_gross * 0.05 * 100) / 100;
    v_amount := ROUND((v_gross - v_fee) * 100) / 100;
    UPDATE public.contest_submissions SET status = 'winner', rank = 1, prize_amount = v_amount, updated_at = NOW()
      WHERE id = v_sub.id;
    v_paid := v_paid + v_amount;
    v_gross_paid := v_gross_paid + v_gross;
    v_fee_paid := v_fee_paid + v_fee;
    v_winner_id := v_sub.freelancer_id;

    UPDATE public.wallets SET balance = balance + v_amount, updated_at = NOW() WHERE user_id = v_sub.freelancer_id;
    IF NOT FOUND THEN
      INSERT INTO public.wallets (user_id, balance, currency) VALUES (v_sub.freelancer_id, v_amount, 'INR');
    END IF;
    INSERT INTO public.transactions (user_id, type, amount, currency, status, description, source, metadata)
    VALUES (v_sub.freelancer_id, 'credit', v_amount, 'INR', 'completed', 'Contest 1st prize (95% after 5% platform fee)', 'escrow',
            jsonb_build_object('contest_id', p_contest_id, 'place', 1, 'gross_amount', v_gross, 'platform_fee', v_fee));
    IF v_fee > 0 THEN
      INSERT INTO public.platform_revenue (client_id, freelancer_id, gross_amount, platform_fee, freelancer_amount, status, source, released_at)
      VALUES (v_contest.client_id, v_sub.freelancer_id, v_gross, v_fee, v_amount, 'released', 'service', NOW());
    END IF;
    BEGIN
      INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
      VALUES (v_sub.freelancer_id, 'contest', 'You won the contest! 🏆',
              'Congratulations! You won 1st place in "' || v_contest.title || '" and ₹' || v_amount || ' has been added to your wallet (₹' || v_gross || ' prize less the flat 5% platform fee).',
              '/dashboard/wallet', jsonb_build_object('contest_id', p_contest_id, 'place', 1));
    EXCEPTION WHEN OTHERS THEN NULL; END;

    -- 🏆 Auto-issue achievement certificate
    v_code := 'GRW-CONTEST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    SELECT COALESCE(p.name, 'Contest Winner') INTO v_recipient FROM public.profiles p WHERE p.id = v_sub.freelancer_id;
    BEGIN
      INSERT INTO public.skill_certifications
        (user_id, skill, level, score, max_score, verification_code, issued_by, issued_at,
         certificate_type, status, metadata, recipient_name, recipient_email, certificate_url)
      VALUES
        (v_sub.freelancer_id, v_contest.title, 'expert', 100, 100, v_code, NULL, NOW(),
         'achievement', 'active',
         jsonb_build_object('contest_id', p_contest_id, 'submission_id', v_sub.id, 'place', 1, 'prize', v_amount, 'gross_prize', v_gross, 'platform_fee', v_fee, 'contest_title', v_contest.title),
         v_recipient, '', 'https://growlancer.vercel.app/verify-certificate/' || v_code);
      v_codes := v_codes || jsonb_build_object('submission_id', v_sub.id, 'place', 1, 'code', v_code);
    EXCEPTION WHEN OTHERS THEN NULL; END;
  END IF;

  -- 2nd place
  IF p_second_submission_id IS NOT NULL THEN
    SELECT * INTO v_sub FROM public.contest_submissions WHERE id = p_second_submission_id AND contest_id = p_contest_id FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'error', '2nd place submission not found for this contest');
    END IF;
    v_gross := ROUND((COALESCE(v_contest.second_prize,0)) * 100) / 100;
    IF v_gross > 0 THEN
      v_fee := ROUND(v_gross * 0.05 * 100) / 100;
      v_amount := ROUND((v_gross - v_fee) * 100) / 100;
      UPDATE public.contest_submissions SET status = 'winner', rank = 2, prize_amount = v_amount, updated_at = NOW()
        WHERE id = v_sub.id;
      v_paid := v_paid + v_amount;
      v_gross_paid := v_gross_paid + v_gross;
      v_fee_paid := v_fee_paid + v_fee;
      UPDATE public.wallets SET balance = balance + v_amount, updated_at = NOW() WHERE user_id = v_sub.freelancer_id;
      IF NOT FOUND THEN
        INSERT INTO public.wallets (user_id, balance, currency) VALUES (v_sub.freelancer_id, v_amount, 'INR');
      END IF;
      INSERT INTO public.transactions (user_id, type, amount, currency, status, description, source, metadata)
      VALUES (v_sub.freelancer_id, 'credit', v_amount, 'INR', 'completed', 'Contest 2nd prize (95% after 5% platform fee)', 'escrow',
              jsonb_build_object('contest_id', p_contest_id, 'place', 2, 'gross_amount', v_gross, 'platform_fee', v_fee));
      IF v_fee > 0 THEN
        INSERT INTO public.platform_revenue (client_id, freelancer_id, gross_amount, platform_fee, freelancer_amount, status, source, released_at)
        VALUES (v_contest.client_id, v_sub.freelancer_id, v_gross, v_fee, v_amount, 'released', 'service', NOW());
      END IF;
      BEGIN
        INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
        VALUES (v_sub.freelancer_id, 'contest', 'You placed 2nd! 🥈',
                'You won 2nd place in "' || v_contest.title || '" and ₹' || v_amount || ' has been added to your wallet (₹' || v_gross || ' prize less the flat 5% platform fee).',
                '/dashboard/wallet', jsonb_build_object('contest_id', p_contest_id, 'place', 2));
      EXCEPTION WHEN OTHERS THEN NULL; END;

      -- 🥈 Auto-issue achievement certificate
      v_code := 'GRW-CONTEST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      SELECT COALESCE(p.name, 'Contest Winner') INTO v_recipient FROM public.profiles p WHERE p.id = v_sub.freelancer_id;
      BEGIN
        INSERT INTO public.skill_certifications
          (user_id, skill, level, score, max_score, verification_code, issued_by, issued_at,
           certificate_type, status, metadata, recipient_name, recipient_email, certificate_url)
        VALUES
          (v_sub.freelancer_id, v_contest.title, 'advanced', 100, 100, v_code, NULL, NOW(),
           'achievement', 'active',
           jsonb_build_object('contest_id', p_contest_id, 'submission_id', v_sub.id, 'place', 2, 'prize', v_amount, 'gross_prize', v_gross, 'platform_fee', v_fee, 'contest_title', v_contest.title),
           v_recipient, '', 'https://growlancer.vercel.app/verify-certificate/' || v_code);
        v_codes := v_codes || jsonb_build_object('submission_id', v_sub.id, 'place', 2, 'code', v_code);
      EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
  END IF;

  -- 3rd place
  IF p_third_submission_id IS NOT NULL THEN
    SELECT * INTO v_sub FROM public.contest_submissions WHERE id = p_third_submission_id AND contest_id = p_contest_id FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'error', '3rd place submission not found for this contest');
    END IF;
    v_gross := ROUND((COALESCE(v_contest.third_prize,0)) * 100) / 100;
    IF v_gross > 0 THEN
      v_fee := ROUND(v_gross * 0.05 * 100) / 100;
      v_amount := ROUND((v_gross - v_fee) * 100) / 100;
      UPDATE public.contest_submissions SET status = 'winner', rank = 3, prize_amount = v_amount, updated_at = NOW()
        WHERE id = v_sub.id;
      v_paid := v_paid + v_amount;
      v_gross_paid := v_gross_paid + v_gross;
      v_fee_paid := v_fee_paid + v_fee;
      UPDATE public.wallets SET balance = balance + v_amount, updated_at = NOW() WHERE user_id = v_sub.freelancer_id;
      IF NOT FOUND THEN
        INSERT INTO public.wallets (user_id, balance, currency) VALUES (v_sub.freelancer_id, v_amount, 'INR');
      END IF;
      INSERT INTO public.transactions (user_id, type, amount, currency, status, description, source, metadata)
      VALUES (v_sub.freelancer_id, 'credit', v_amount, 'INR', 'completed', 'Contest 3rd prize (95% after 5% platform fee)', 'escrow',
              jsonb_build_object('contest_id', p_contest_id, 'place', 3, 'gross_amount', v_gross, 'platform_fee', v_fee));
      IF v_fee > 0 THEN
        INSERT INTO public.platform_revenue (client_id, freelancer_id, gross_amount, platform_fee, freelancer_amount, status, source, released_at)
        VALUES (v_contest.client_id, v_sub.freelancer_id, v_gross, v_fee, v_amount, 'released', 'service', NOW());
      END IF;
      BEGIN
        INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
        VALUES (v_sub.freelancer_id, 'contest', 'You placed 3rd! 🥉',
                'You won 3rd place in "' || v_contest.title || '" and ₹' || v_amount || ' has been added to your wallet (₹' || v_gross || ' prize less the flat 5% platform fee).',
                '/dashboard/wallet', jsonb_build_object('contest_id', p_contest_id, 'place', 3));
      EXCEPTION WHEN OTHERS THEN NULL; END;

      -- 🥉 Auto-issue achievement certificate
      v_code := 'GRW-CONTEST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      SELECT COALESCE(p.name, 'Contest Winner') INTO v_recipient FROM public.profiles p WHERE p.id = v_sub.freelancer_id;
      BEGIN
        INSERT INTO public.skill_certifications
          (user_id, skill, level, score, max_score, verification_code, issued_by, issued_at,
           certificate_type, status, metadata, recipient_name, recipient_email, certificate_url)
        VALUES
          (v_sub.freelancer_id, v_contest.title, 'intermediate', 100, 100, v_code, NULL, NOW(),
           'achievement', 'active',
           jsonb_build_object('contest_id', p_contest_id, 'submission_id', v_sub.id, 'place', 3, 'prize', v_amount, 'gross_prize', v_gross, 'platform_fee', v_fee, 'contest_title', v_contest.title),
           v_recipient, '', 'https://growlancer.vercel.app/verify-certificate/' || v_code);
        v_codes := v_codes || jsonb_build_object('submission_id', v_sub.id, 'place', 3, 'code', v_code);
      EXCEPTION WHEN OTHERS THEN NULL; END;
    END IF;
  END IF;

  -- Mark contest completed (winner_id = 1st place freelancer)
  UPDATE public.contests
  SET winner_id = v_winner_id, status = 'completed', prize_released = true,
      prize_released_at = NOW(), updated_at = NOW()
  WHERE id = p_contest_id;

  -- Non-winners → rejected (only if they were submitted entries)
  UPDATE public.contest_submissions
  SET status = 'rejected', updated_at = NOW()
  WHERE contest_id = p_contest_id
    AND status = 'submitted';

  BEGIN
    INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
    VALUES (v_contest.client_id, 'contest', 'Winners announced 🏆',
            'Prizes for "' || v_contest.title || '" have been released (₹' || v_paid || ' paid to winners). Winners received their achievement certificates automatically.',
            '/client/contests', jsonb_build_object('contest_id', p_contest_id));
  EXCEPTION WHEN OTHERS THEN NULL; END;

  RETURN jsonb_build_object('success', true, 'paid', v_paid, 'pool', v_pool,
                            'gross_paid', v_gross_paid, 'platform_fee', v_fee_paid,
                            'winner_id', v_winner_id, 'certificates', v_codes);
END;
$function$;

-- ───────────────────────────────────────────────────────────────────────────
-- 3. Privileges: same posture as every other money RPC (no anon, no PUBLIC).
-- ───────────────────────────────────────────────────────────────────────────
DO $acl$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN ('fund_contest_prize_from_wallet', 'award_contest_prizes')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
  END LOOP;
END
$acl$;

COMMENT ON FUNCTION public.fund_contest_prize_from_wallet(uuid) IS
  'Escrows the prize pool from the client wallet. No fee on top: the flat 5% is withheld from winners at award time.';
COMMENT ON FUNCTION public.award_contest_prizes(uuid, uuid, uuid, uuid) IS
  'Pays each winner 95% of their prize and records the withheld 5% in platform_revenue.';

-- ============================================================================
-- Contest money is server-owned.
--
-- WHAT WAS BROKEN (proved on production 2026-12-06)
-- ------------------------------------------------
-- The `contests` UPDATE policy let a client PATCH any column of their own row,
-- including `prize_amount`, `prize_funded` and `escrow_amount`. A throwaway
-- user created a ₹100 contest, then PATCHed `prize_amount = 1000000,
-- prize_funded = true, escrow_amount = 1` and PostgREST answered 200.
-- `award_contest_prizes` pays 95% of `prize_amount`, so that row would have
-- minted ~₹9,50,000 out of a ₹1 escrow.
--
-- Two more holes of the same shape:
--   * DELETE — deleting a funded contest cascades its submissions and destroys
--     the escrowed prize with no refund path at all.
--   * `contest_submissions` — a freelancer could UPDATE their own row's
--     `status`, `rank` and `prize_amount` through the same permissive policy.
--
-- WHAT THIS FILE CHANGES
-- ----------------------
-- 1. `guard_contest_money_columns` — BEFORE UPDATE/INSERT/DELETE trigger on
--    `contests`. Client sessions (anon/authenticated) may never touch funding,
--    payout or escrow columns, may never edit the prize pool after funding,
--    may never mark a contest completed, and may never cancel a funded contest
--    (cancel now goes through the refund RPC). SECURITY DEFINER RPCs and
--    service_role run with a different `current_user`, so the platform paths
--    are unaffected. The trigger is deliberately SECURITY INVOKER: a definer
--    trigger would see its own owner in `current_user` and the guard would
--    never run.
-- 2. `guard_contest_submission_columns` — same rule for entries: status, rank
--    and prize are set only by the award RPC, never by the entrant or client.
-- 3. `award_contest_prizes` — requires a 1st place, rejects the same entry in
--    two places, refuses to pay more than the escrow, and refunds any escrow
--    that no place claimed (2nd/3rd left empty) back to the client wallet.
--    Previously that money simply stayed in limbo.
-- 4. `cancel_funded_contest` — the only funded exit: refunds the whole escrow
--    to the client, rejects the open entries and cancels the contest.
-- 5. `site_origin()` — one DB-side origin for generated links. Contest
--    certificates were written with `https://growlancer.vercel.app/...`, which
--    now 404s on production (the custom domain serves the app). It reads the
--    `app.site_url` database setting when the domain moves again.
-- 6. Backfill the legacy certificate URLs and close the last public bucket.
-- ============================================================================

-- ───────────────────────────────────────────────────────────────────────────
-- 0. Site origin helper (one place for generated links).
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.site_origin()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $function$
  SELECT rtrim(
           COALESCE(
             NULLIF(current_setting('app.site_url', true), ''),
             'https://www.growlanzo.com'
           ),
           '/'
         );
$function$;

REVOKE ALL ON FUNCTION public.site_origin() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.site_origin() TO service_role;

-- ───────────────────────────────────────────────────────────────────────────
-- 1. Contests: client sessions cannot move money.
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.guard_contest_money_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $function$
BEGIN
  -- Platform RPCs and service_role tooling run as another role; only real
  -- user sessions (PostgREST `anon` / `authenticated`) are restricted.
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF COALESCE(OLD.escrow_amount, 0) > 0 THEN
      RAISE EXCEPTION 'A funded contest cannot be deleted — cancel it so the prize is refunded'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Never let a client create an already-funded or already-paid contest.
    IF COALESCE(NEW.prize_funded, false)
       OR COALESCE(NEW.prize_released, false)
       OR COALESCE(NEW.escrow_amount, 0) <> 0
       OR NEW.winner_id IS NOT NULL
       OR NEW.prize_funded_at IS NOT NULL
       OR NEW.prize_released_at IS NOT NULL
       OR NEW.prize_refunded_at IS NOT NULL THEN
      RAISE EXCEPTION 'Contest funding fields are managed by the platform'
        USING ERRCODE = '42501';
    END IF;
    IF COALESCE(NEW.prize_amount, 0) < 0
       OR COALESCE(NEW.second_prize, 0) < 0
       OR COALESCE(NEW.third_prize, 0) < 0 THEN
      RAISE EXCEPTION 'Prize amounts cannot be negative' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF NEW.escrow_amount     IS DISTINCT FROM OLD.escrow_amount
     OR NEW.prize_funded      IS DISTINCT FROM OLD.prize_funded
     OR NEW.prize_funded_at   IS DISTINCT FROM OLD.prize_funded_at
     OR NEW.prize_released    IS DISTINCT FROM OLD.prize_released
     OR NEW.prize_released_at IS DISTINCT FROM OLD.prize_released_at
     OR NEW.prize_refunded_at IS DISTINCT FROM OLD.prize_refunded_at
     OR NEW.winner_id         IS DISTINCT FROM OLD.winner_id
     OR NEW.client_id         IS DISTINCT FROM OLD.client_id THEN
    RAISE EXCEPTION 'Contest funding and payout fields are managed by the platform'
      USING ERRCODE = '42501';
  END IF;

  -- The advertised prize pool is frozen the moment it is escrowed.
  IF COALESCE(OLD.prize_funded, false) AND (
       NEW.prize_amount IS DISTINCT FROM OLD.prize_amount
       OR NEW.second_prize IS DISTINCT FROM OLD.second_prize
       OR NEW.third_prize IS DISTINCT FROM OLD.third_prize
     ) THEN
    RAISE EXCEPTION 'The prize pool cannot change after it is funded'
      USING ERRCODE = '42501';
  END IF;

  IF COALESCE(NEW.prize_amount, 0) < 0
     OR COALESCE(NEW.second_prize, 0) < 0
     OR COALESCE(NEW.third_prize, 0) < 0 THEN
    RAISE EXCEPTION 'Prize amounts cannot be negative' USING ERRCODE = '22023';
  END IF;

  -- Completion and refund are RPC-only outcomes.
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'completed' OR OLD.status = 'completed' THEN
      RAISE EXCEPTION 'Contest completion is set by the platform when prizes are awarded'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.status = 'cancelled' AND COALESCE(OLD.escrow_amount, 0) > 0 THEN
      RAISE EXCEPTION 'Use cancel_funded_contest so the escrowed prize is refunded'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_contest_money_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_contest_money_update ON public.contests;
CREATE TRIGGER trg_guard_contest_money_update
BEFORE UPDATE ON public.contests
FOR EACH ROW
EXECUTE FUNCTION public.guard_contest_money_columns();

DROP TRIGGER IF EXISTS trg_guard_contest_money_insert ON public.contests;
CREATE TRIGGER trg_guard_contest_money_insert
BEFORE INSERT ON public.contests
FOR EACH ROW
EXECUTE FUNCTION public.guard_contest_money_columns();

DROP TRIGGER IF EXISTS trg_guard_contest_money_delete ON public.contests;
CREATE TRIGGER trg_guard_contest_money_delete
BEFORE DELETE ON public.contests
FOR EACH ROW
EXECUTE FUNCTION public.guard_contest_money_columns();

-- Audit trail for the refunded-escrow state introduced below.
ALTER TABLE public.contests
  ADD COLUMN IF NOT EXISTS prize_refunded_at TIMESTAMPTZ;

COMMENT ON COLUMN public.contests.prize_refunded_at IS
  'When the escrowed prize was returned to the client (cancelled or unawarded places). Set only by RPCs.';

-- ───────────────────────────────────────────────────────────────────────────
-- 2. Entries: status/rank/prize are award-RPC-only.
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.guard_contest_submission_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $function$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'submitted'
       OR NEW.rank IS NOT NULL
       OR COALESCE(NEW.prize_amount, 0) <> 0 THEN
      RAISE EXCEPTION 'Entry result fields are managed by the platform'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.status          IS DISTINCT FROM OLD.status
       OR NEW.rank            IS DISTINCT FROM OLD.rank
       OR NEW.prize_amount    IS DISTINCT FROM OLD.prize_amount
       OR NEW.contest_id      IS DISTINCT FROM OLD.contest_id
       OR NEW.freelancer_id   IS DISTINCT FROM OLD.freelancer_id THEN
      RAISE EXCEPTION 'Entry result fields are managed by the platform'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_contest_submission_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_contest_submission_columns ON public.contest_submissions;
CREATE TRIGGER trg_guard_contest_submission_columns
BEFORE INSERT OR UPDATE ON public.contest_submissions
FOR EACH ROW
EXECUTE FUNCTION public.guard_contest_submission_columns();

-- ───────────────────────────────────────────────────────────────────────────
-- 3. Award: escrow-backed, requires 1st place, refunds what no place claimed.
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.award_contest_prizes(
  p_contest_id uuid,
  p_first_submission_id uuid,
  p_second_submission_id uuid DEFAULT NULL::uuid,
  p_third_submission_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog', 'auth'
AS $function$
DECLARE
  v_uid          uuid := auth.uid();
  v_contest      RECORD;
  v_escrow       NUMERIC := 0;
  v_gross_total  NUMERIC := 0;
  v_gross_paid   NUMERIC := 0;
  v_fee_paid     NUMERIC := 0;
  v_paid         NUMERIC := 0;
  v_leftover     NUMERIC := 0;
  v_sub          RECORD;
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

  -- A contest must have a winner: awarding nothing would strand the escrow.
  IF p_first_submission_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'A 1st place winner is required');
  END IF;
  IF p_second_submission_id IS NOT NULL
     AND (p_second_submission_id = p_first_submission_id
          OR p_second_submission_id = p_third_submission_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'The same entry cannot win two places');
  END IF;
  IF p_third_submission_id IS NOT NULL
     AND p_third_submission_id = p_first_submission_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'The same entry cannot win two places');
  END IF;

  v_escrow := ROUND(COALESCE(v_contest.escrow_amount, 0) * 100) / 100;
  IF v_escrow <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'No escrowed prize to release');
  END IF;

  -- Pay from the escrow, never from the advertised numbers alone. Any legacy
  -- row whose prizes exceed its escrow is refused instead of minting money.
  v_gross_total := COALESCE(v_contest.prize_amount, 0)
                 + CASE WHEN p_second_submission_id IS NOT NULL THEN COALESCE(v_contest.second_prize, 0) ELSE 0 END
                 + CASE WHEN p_third_submission_id IS NOT NULL THEN COALESCE(v_contest.third_prize, 0) ELSE 0 END;
  v_gross_total := ROUND(v_gross_total * 100) / 100;

  IF v_gross_total > v_escrow + 0.01 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Escrowed prize does not cover the advertised prizes',
      'escrow', v_escrow,
      'advertised', v_gross_total
    );
  END IF;

  -- 1st place (required)
  SELECT * INTO v_sub FROM public.contest_submissions
   WHERE id = p_first_submission_id AND contest_id = p_contest_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', '1st place submission not found for this contest');
  END IF;

  v_gross := ROUND((COALESCE(v_contest.prize_amount, 0)) * 100) / 100;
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
       v_recipient, '', public.site_origin() || '/verify-certificate/' || v_code);
    v_codes := v_codes || jsonb_build_object('submission_id', v_sub.id, 'place', 1, 'code', v_code);
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- 2nd place (optional, only if configured and selected)
  IF p_second_submission_id IS NOT NULL AND COALESCE(v_contest.second_prize, 0) > 0 THEN
    SELECT * INTO v_sub FROM public.contest_submissions
     WHERE id = p_second_submission_id AND contest_id = p_contest_id FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'error', '2nd place submission not found for this contest');
    END IF;
    v_gross := ROUND((COALESCE(v_contest.second_prize, 0)) * 100) / 100;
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
         v_recipient, '', public.site_origin() || '/verify-certificate/' || v_code);
      v_codes := v_codes || jsonb_build_object('submission_id', v_sub.id, 'place', 2, 'code', v_code);
    EXCEPTION WHEN OTHERS THEN NULL; END;
  END IF;

  -- 3rd place (optional, only if configured and selected)
  IF p_third_submission_id IS NOT NULL AND COALESCE(v_contest.third_prize, 0) > 0 THEN
    SELECT * INTO v_sub FROM public.contest_submissions
     WHERE id = p_third_submission_id AND contest_id = p_contest_id FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'error', '3rd place submission not found for this contest');
    END IF;
    v_gross := ROUND((COALESCE(v_contest.third_prize, 0)) * 100) / 100;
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
         v_recipient, '', public.site_origin() || '/verify-certificate/' || v_code);
      v_codes := v_codes || jsonb_build_object('submission_id', v_sub.id, 'place', 3, 'code', v_code);
    EXCEPTION WHEN OTHERS THEN NULL; END;
  END IF;

  -- Whatever no place claimed (an empty 2nd/3rd) goes back to the client.
  v_leftover := ROUND((v_escrow - v_gross_total) * 100) / 100;
  IF v_leftover > 0 THEN
    INSERT INTO public.wallets (user_id, currency)
    VALUES (v_contest.client_id, 'INR')
    ON CONFLICT (user_id) DO NOTHING;
    UPDATE public.wallets SET balance = balance + v_leftover, updated_at = NOW()
      WHERE user_id = v_contest.client_id;
    INSERT INTO public.transactions (user_id, type, amount, currency, status, description, source, metadata)
    VALUES (v_contest.client_id, 'credit', v_leftover, 'INR', 'completed',
            'Contest prize refund (unawarded places)', 'escrow',
            jsonb_build_object('contest_id', p_contest_id, 'reason', 'unawarded_places', 'escrow', v_escrow, 'paid_gross', v_gross_total));
    BEGIN
      INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
      VALUES (v_contest.client_id, 'contest', 'Unclaimed prize refunded',
              '₹' || v_leftover || ' of the escrowed prize for "' || v_contest.title || '" was returned to your wallet because no entry was awarded for every place.',
              '/client/contests', jsonb_build_object('contest_id', p_contest_id, 'refund', v_leftover));
    EXCEPTION WHEN OTHERS THEN NULL; END;
  END IF;

  UPDATE public.contests
  SET winner_id = v_winner_id, status = 'completed', prize_released = true,
      prize_released_at = NOW(), escrow_amount = 0, updated_at = NOW()
  WHERE id = p_contest_id;

  -- Non-winners → rejected (only entries still waiting on a result)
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

  RETURN jsonb_build_object('success', true, 'paid', v_paid, 'escrow', v_escrow,
                            'gross_paid', v_gross_paid, 'platform_fee', v_fee_paid,
                            'refunded', v_leftover, 'winner_id', v_winner_id,
                            'certificates', v_codes);
END;
$function$;

-- ───────────────────────────────────────────────────────────────────────────
-- 4. The only funded exit: cancel and refund the whole escrow.
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.cancel_funded_contest(p_contest_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog', 'auth'
AS $function$
DECLARE
  v_uid      uuid := auth.uid();
  v_contest  RECORD;
  v_refund   NUMERIC := 0;
  v_rejected INT := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;

  SELECT * INTO v_contest FROM public.contests WHERE id = p_contest_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Contest not found');
  END IF;
  IF v_contest.client_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Unauthorized: You do not own this contest';
  END IF;
  IF v_contest.status = 'completed' OR v_contest.prize_released THEN
    RETURN jsonb_build_object('success', false, 'error', 'Prizes were already released');
  END IF;

  v_refund := ROUND(COALESCE(v_contest.escrow_amount, 0) * 100) / 100;

  IF v_refund > 0 THEN
    INSERT INTO public.wallets (user_id, currency)
    VALUES (v_uid, 'INR')
    ON CONFLICT (user_id) DO NOTHING;
    UPDATE public.wallets SET balance = balance + v_refund, updated_at = NOW()
      WHERE user_id = v_uid;
    INSERT INTO public.transactions (user_id, type, amount, currency, status, description, source, metadata)
    VALUES (v_uid, 'credit', v_refund, 'INR', 'completed',
            'Contest cancelled — prize refunded', 'escrow',
            jsonb_build_object('contest_id', p_contest_id, 'reason', 'contest_cancelled'));
  END IF;

  WITH rejected AS (
    UPDATE public.contest_submissions
       SET status = 'rejected', updated_at = NOW()
     WHERE contest_id = p_contest_id AND status IN ('submitted', 'shortlisted')
     RETURNING freelancer_id
  )
  SELECT count(*) INTO v_rejected FROM rejected;

  UPDATE public.contests
     SET status = 'cancelled', prize_funded = false, prize_released = false,
         prize_refunded_at = NOW(), escrow_amount = 0, updated_at = NOW()
   WHERE id = p_contest_id;

  BEGIN
    INSERT INTO public.notifications (user_id, type, title, message, action_url, metadata)
    VALUES (v_uid, 'contest', 'Contest cancelled',
            'Your contest "' || v_contest.title || '" was cancelled and ₹' || v_refund || ' was returned to your wallet.' || CASE WHEN v_rejected > 0 THEN ' ' || v_rejected || ' open entr' || CASE WHEN v_rejected = 1 THEN 'y was' ELSE 'ies were' END || ' closed.' ELSE '' END,
            '/client/contests', jsonb_build_object('contest_id', p_contest_id, 'refund', v_refund));
  EXCEPTION WHEN OTHERS THEN NULL; END;

  RETURN jsonb_build_object('success', true, 'refunded', v_refund, 'entries_closed', v_rejected);
END;
$function$;

-- ───────────────────────────────────────────────────────────────────────────
-- 5. Privileges: same posture as every other money RPC.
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
       AND p.proname IN ('award_contest_prizes', 'cancel_funded_contest')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
  END LOOP;
END
$acl$;

COMMENT ON FUNCTION public.award_contest_prizes(uuid, uuid, uuid, uuid) IS
  'Pays each winner 95% of their prize out of the escrow, records the withheld 5%, and refunds escrow no place claimed.';
COMMENT ON FUNCTION public.cancel_funded_contest(uuid) IS
  'Cancels a funded contest: refunds the whole escrow to the client and closes open entries.';

-- ───────────────────────────────────────────────────────────────────────────
-- 6. Data repair: legacy certificate links + the last public bucket.
-- ───────────────────────────────────────────────────────────────────────────
UPDATE public.skill_certifications
   SET certificate_url = public.site_origin() || '/verify-certificate/' || verification_code
 WHERE verification_code IS NOT NULL
   AND certificate_url ~ '^https://growlancer\.vercel\.app/verify-certificate/';

-- Certificate PDFs are private documents. The admin uploader now stores the
-- storage path and renders/sends a short-lived signed URL (see admin-data).
UPDATE storage.buckets SET public = false WHERE id = 'certificate_documents';

-- 20271128000002_kyc_bonus_per_referral_not_per_lifetime.sql
--
-- BUG: a referrer could only ever earn ONE KYC referral reward.
--
-- `uq_grow_coin_kyc_bonus_per_user` (20270129000000) was written for the old
-- rule where KYC was a personal one-shot milestone:
--     CREATE UNIQUE INDEX uq_grow_coin_kyc_bonus_per_user
--       ON public.grow_coin_ledger (user_id)
--       WHERE reason = 'kyc_bonus';
--
-- 20270303000000 replaced that rule: an approved KYC now pays 5 coins to the
-- referrer AND 5 to the referred user, once per referral relationship. But the
-- stale per-USER index stayed, so every referrer `INSERT ... ON CONFLICT DO
-- NOTHING` after their first KYC referral conflicted and was silently dropped.
-- With 30 verified referrals a referrer was paid 5 coins instead of 150, and
-- the missing coins also kept them under the 199/100 monthly cap, which in turn
-- meant the cap review flag never fired.
--
-- Fix: drop the per-user index and enforce idempotency per referral row instead
-- (reference_id is the referral id for both sides of the reward), matching the
-- pattern already used by `uq_grow_coin_bonus_per_referral`.

DROP INDEX IF EXISTS public.uq_grow_coin_kyc_bonus_per_user;

CREATE UNIQUE INDEX IF NOT EXISTS uq_grow_coin_kyc_bonus_per_referral
  ON public.grow_coin_ledger (user_id, reference_id)
  WHERE reason = 'kyc_bonus' AND reference_id IS NOT NULL;

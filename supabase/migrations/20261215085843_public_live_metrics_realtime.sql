-- ═══════════════════════════════════════════════════════════════════════════
-- 20271230000000_public_live_metrics_realtime.sql
--
-- About page must show the live escrow total (even when it is ₹0) and live
-- satisfaction to anonymous visitors, updating in real time.
--
-- get_public_platform_metrics() already returns the honest aggregates, but
-- Supabase Realtime postgres_changes respects RLS: escrow rows are visible
-- only to the contract parties, so anon visitors never receive escrow events.
-- profiles and reviews are not in the supabase_realtime publication either.
--
-- Fix: one public, aggregate-only single-row table (`platform_live_metrics`)
-- refreshed by statement triggers on escrow, reviews and profiles, published
-- to Realtime and readable by anon. It holds no user or payment rows — only
-- the same aggregate numbers the public RPC already exposes.
--
-- Idempotent: IF NOT EXISTS, CREATE OR REPLACE, guarded DROP POLICY/TRIGGER,
-- guarded ALTER PUBLICATION and an upsert seed.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.platform_live_metrics (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  total_escrow_inr NUMERIC NOT NULL DEFAULT 0,
  total_reviews BIGINT NOT NULL DEFAULT 0,
  avg_satisfaction_percent NUMERIC,
  countries BIGINT NOT NULL DEFAULT 0,
  member_count BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.platform_live_metrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read platform live metrics" ON public.platform_live_metrics;
CREATE POLICY "Public can read platform live metrics"
  ON public.platform_live_metrics
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Read-only for the public; only SECURITY DEFINER triggers write this row.
REVOKE ALL ON TABLE public.platform_live_metrics FROM anon, authenticated;
GRANT SELECT ON TABLE public.platform_live_metrics TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.refresh_platform_live_metrics()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_total_escrow NUMERIC;
  v_total_reviews BIGINT;
  v_avg_rating NUMERIC;
  v_satisfaction NUMERIC;
  v_countries BIGINT;
  v_member_count BIGINT;
BEGIN
  SELECT COALESCE(SUM(e.amount), 0) INTO v_total_escrow
    FROM public.escrow e
   WHERE e.status IN ('released', 'refunded');

  SELECT COUNT(*)::BIGINT, COALESCE(ROUND(AVG(r.rating)::NUMERIC, 1), 0)
    INTO v_total_reviews, v_avg_rating
    FROM public.reviews r;

  v_satisfaction := CASE
    WHEN v_total_reviews >= 5 THEN ROUND((v_avg_rating / 5.0) * 100, 0)
    ELSE NULL
  END;

  SELECT COUNT(DISTINCT public.normalize_country(p.country))::BIGINT
    INTO v_countries
    FROM public.profiles p
   WHERE p.country IS NOT NULL
     AND btrim(p.country) <> ''
     AND p.deleted_at IS NULL;

  SELECT COUNT(*)::BIGINT INTO v_member_count
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
   WHERE p.deleted_at IS NULL;

  INSERT INTO public.platform_live_metrics (
    id, total_escrow_inr, total_reviews, avg_satisfaction_percent,
    countries, member_count, updated_at
  )
  VALUES (
    1, v_total_escrow, v_total_reviews, v_satisfaction,
    v_countries, v_member_count, NOW()
  )
  ON CONFLICT (id) DO UPDATE
    SET total_escrow_inr = EXCLUDED.total_escrow_inr,
        total_reviews = EXCLUDED.total_reviews,
        avg_satisfaction_percent = EXCLUDED.avg_satisfaction_percent,
        countries = EXCLUDED.countries,
        member_count = EXCLUDED.member_count,
        updated_at = EXCLUDED.updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_platform_live_metrics() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refresh_platform_live_metrics() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_platform_live_metrics() TO service_role;

CREATE OR REPLACE FUNCTION public.trg_refresh_platform_live_metrics()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  PERFORM public.refresh_platform_live_metrics();
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_refresh_platform_live_metrics() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.trg_refresh_platform_live_metrics() FROM anon, authenticated;

DROP TRIGGER IF EXISTS trg_escrow_platform_live_metrics ON public.escrow;
CREATE TRIGGER trg_escrow_platform_live_metrics
  AFTER INSERT OR UPDATE OR DELETE ON public.escrow
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trg_refresh_platform_live_metrics();

DROP TRIGGER IF EXISTS trg_reviews_platform_live_metrics ON public.reviews;
CREATE TRIGGER trg_reviews_platform_live_metrics
  AFTER INSERT OR UPDATE OR DELETE ON public.reviews
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trg_refresh_platform_live_metrics();

DROP TRIGGER IF EXISTS trg_profiles_platform_live_metrics ON public.profiles;
CREATE TRIGGER trg_profiles_platform_live_metrics
  AFTER INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trg_refresh_platform_live_metrics();

-- Seed the row now so Realtime has a value before the next data change.
SELECT public.refresh_platform_live_metrics();

-- Publish only this aggregate row so anon visitors get live updates.
DO $pub$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'platform_live_metrics'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.platform_live_metrics;
  END IF;
END;
$pub$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 20271235000000_country_metric_real_countries_only.sql
--
-- The public "countries" metric counted work-mode values as countries.
-- Onboarding lets a user pick "Remote / Online", which is stored in
-- profiles.country as 'Remote'. normalize_country() falls back to the trimmed
-- input for values not in public.countries, so 'Remote' was counted as a
-- second country next to 'India'.
--
-- Fix: count only values that resolve to a real row in public.countries.
-- Applied to both the public RPC (get_public_platform_metrics) and the
-- realtime aggregate refresh (refresh_platform_live_metrics).
-- Idempotent: CREATE OR REPLACE FUNCTION.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.get_public_platform_metrics()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  v_total_escrow NUMERIC;
  v_total_reviews BIGINT;
  v_avg_rating NUMERIC;
  v_countries BIGINT;
  v_member_count BIGINT;
BEGIN
  SELECT COALESCE(SUM(amount), 0) INTO v_total_escrow
    FROM public.escrow
   WHERE status IN ('released', 'refunded');

  SELECT COUNT(*), COALESCE(ROUND(AVG(rating)::NUMERIC, 1), 0)
    INTO v_total_reviews, v_avg_rating
    FROM public.reviews;

  -- Only real countries from the reference table are counted. Work modes
  -- such as 'Remote' (and any free-text leftovers) resolve to no country row
  -- and are excluded.
  SELECT COUNT(DISTINCT c.name)::BIGINT INTO v_countries
    FROM public.profiles p
    JOIN public.countries c
      ON lower(c.name) = lower(public.normalize_country(p.country))
   WHERE p.country IS NOT NULL
     AND btrim(p.country) <> ''
     AND p.deleted_at IS NULL;

  -- Honest member count: living profiles that still have an auth user row.
  SELECT COUNT(*)::BIGINT INTO v_member_count
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
   WHERE p.deleted_at IS NULL;

  RETURN jsonb_build_object(
    'totalEscrowInr', v_total_escrow,
    'totalReviews', v_total_reviews,
    'avgSatisfactionPercent',
      CASE WHEN v_total_reviews >= 5 THEN ROUND((v_avg_rating / 5.0) * 100, 0) ELSE NULL END,
    'countries', v_countries,
    'memberCount', v_member_count
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_public_platform_metrics() TO anon, authenticated;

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

  SELECT COUNT(DISTINCT c.name)::BIGINT
    INTO v_countries
    FROM public.profiles p
    JOIN public.countries c
      ON lower(c.name) = lower(public.normalize_country(p.country))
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

-- Refresh the aggregate row now so realtime consumers see the fixed count.
SELECT public.refresh_platform_live_metrics();

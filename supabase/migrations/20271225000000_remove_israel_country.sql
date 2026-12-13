-- ═══════════════════════════════════════════════════════════════════════════
-- Remove Israel from the platform country list.
--
-- The onboarding dropdown reads public.countries, so a row here is the only
-- thing that can offer the country. Removing the row removes it everywhere the
-- list is read (onboarding, waitlist interest, admin insights). Historical
-- waitlist rows are left untouched: they are member records, not a list.
-- ═══════════════════════════════════════════════════════════════════════════

DELETE FROM public.countries WHERE upper(code) = 'IL';

DO $assert$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
    FROM public.countries
   WHERE upper(code) = 'IL' OR lower(name) = 'israel';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'assertion failed: % Israel row(s) still in public.countries', v_count;
  END IF;

  -- The list must still resolve the countries around it (a positive control:
  -- the delete must not have taken neighbours with it).
  SELECT count(*) INTO v_count
    FROM public.countries
   WHERE upper(code) IN ('IE', 'IT', 'IN');
  IF v_count < 3 THEN
    RAISE EXCEPTION 'assertion failed: neighbour countries went missing (% of 3 left)', v_count;
  END IF;
END $assert$;

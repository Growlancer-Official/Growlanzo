-- Add 2 new categories to grow the live catalogue from 145 to 147.
-- Idempotent: re-running does not duplicate rows.

INSERT INTO public.categories (name, slug, description, display_order)
VALUES
  ('Content Strategy', 'content-strategy', 'Editorial planning, content audits, and channel strategy', 147),
  ('Podcast Production', 'podcast-production', 'Podcast recording, editing, show notes, and distribution', 148)
ON CONFLICT (name) DO UPDATE
  SET slug = EXCLUDED.slug,
      description = EXCLUDED.description,
      is_active = true;

-- Keep display_order alphabetical for the two new rows and the rows they sit between.
UPDATE public.categories SET display_order = 26 WHERE name = 'Content Marketing';
UPDATE public.categories SET display_order = 27 WHERE name = 'Content Strategy';
UPDATE public.categories SET display_order = 28 WHERE name = 'Content Writing';
UPDATE public.categories SET display_order = 93 WHERE name = 'Photography';
UPDATE public.categories SET display_order = 94 WHERE name = 'Podcast Production';
UPDATE public.categories SET display_order = 95 WHERE name = 'PPC Advertising';

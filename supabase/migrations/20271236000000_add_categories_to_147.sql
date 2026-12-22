-- Add 2 new categories to grow the live catalogue from 145 to 147.
-- Idempotent: re-running does not duplicate rows.
--
-- No ON CONFLICT (name) clause: live `categories` has no UNIQUE(name)
-- constraint (20260725000001's guarded ALTER did not land), so the previous
-- version failed with SQLSTATE 42P10. Guard with WHERE NOT EXISTS instead.

INSERT INTO public.categories (name, slug, description, display_order)
SELECT v.name, v.slug, v.description, v.display_order
FROM (
  VALUES
    ('Content Strategy', 'content-strategy', 'Editorial planning, content audits, and channel strategy', 147),
    ('Podcast Production', 'podcast-production', 'Podcast recording, editing, show notes, and distribution', 148)
) AS v(name, slug, description, display_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.categories c
  WHERE c.name = v.name OR c.slug = v.slug
);

-- Fill in the new copy when a row with the same name already exists.
UPDATE public.categories
SET slug = 'content-strategy',
    description = 'Editorial planning, content audits, and channel strategy',
    is_active = true
WHERE name = 'Content Strategy';

UPDATE public.categories
SET slug = 'podcast-production',
    description = 'Podcast recording, editing, show notes, and distribution',
    is_active = true
WHERE name = 'Podcast Production';

-- Keep display_order alphabetical for the two new rows and the rows they sit between.
UPDATE public.categories SET display_order = 26 WHERE name = 'Content Marketing';
UPDATE public.categories SET display_order = 27 WHERE name = 'Content Strategy';
UPDATE public.categories SET display_order = 28 WHERE name = 'Content Writing';
UPDATE public.categories SET display_order = 93 WHERE name = 'Photography';
UPDATE public.categories SET display_order = 94 WHERE name = 'Podcast Production';
UPDATE public.categories SET display_order = 95 WHERE name = 'PPC Advertising';

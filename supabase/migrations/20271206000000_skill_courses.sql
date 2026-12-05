-- 20271206000000_skill_courses.sql
--
-- Skill-matched learning for the Beta release.
--
-- Product rules encoded here:
--   * The catalog is CURATED per skill — modules and lessons are authored rows,
--     not generated text. A freelancer sees the courses whose `skill_keys`
--     overlap their own profile skills (matched in the client from the profile
--     they already have; the server owns progress and completion).
--   * Progress is server-derived. A client can never post "100%" or a
--     completion row: `complete_course_lesson` inserts the lesson progress,
--     recounts the course, and writes the enrollment/completion rows itself.
--   * Completions are public achievements. `skill_course_completions` is
--     readable by anyone (clients included) so a finished course appears on the
--     freelancer's public profile; writes are RPC-only.
--   * No money, no PII beyond user_id + course_id, no admin surface.

-- ---------------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.skill_courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  description TEXT NOT NULL,
  skill_keys TEXT[] NOT NULL DEFAULT '{}',
  category TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('beginner', 'intermediate', 'advanced')),
  estimated_minutes INTEGER NOT NULL DEFAULT 60,
  outcome TEXT NOT NULL,
  is_published BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.skill_course_modules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES public.skill_courses(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  UNIQUE (course_id, position)
);

CREATE TABLE IF NOT EXISTS public.skill_course_lessons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id UUID NOT NULL REFERENCES public.skill_course_modules(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  body_md TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 8,
  UNIQUE (module_id, position)
);

CREATE TABLE IF NOT EXISTS public.skill_course_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES public.skill_courses(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  UNIQUE (user_id, course_id)
);

CREATE TABLE IF NOT EXISTS public.skill_course_lesson_progress (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  lesson_id UUID NOT NULL REFERENCES public.skill_course_lessons(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES public.skill_courses(id) ON DELETE CASCADE,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)
);

-- Public achievement: what a client sees on the freelancer's profile.
CREATE TABLE IF NOT EXISTS public.skill_course_completions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES public.skill_courses(id) ON DELETE CASCADE,
  lessons_completed INTEGER NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, course_id)
);

CREATE INDEX IF NOT EXISTS idx_skill_course_modules_course ON public.skill_course_modules(course_id, position);
CREATE INDEX IF NOT EXISTS idx_skill_course_lessons_module ON public.skill_course_lessons(module_id, position);
CREATE INDEX IF NOT EXISTS idx_skill_course_enrollments_user ON public.skill_course_enrollments(user_id);
CREATE INDEX IF NOT EXISTS idx_skill_course_progress_user ON public.skill_course_lesson_progress(user_id, course_id);
CREATE INDEX IF NOT EXISTS idx_skill_course_completions_user ON public.skill_course_completions(user_id, completed_at DESC);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.skill_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_course_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_course_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_course_lesson_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_course_completions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Published courses are readable" ON public.skill_courses;
CREATE POLICY "Published courses are readable"
  ON public.skill_courses FOR SELECT
  TO anon, authenticated
  USING (is_published = true);

DROP POLICY IF EXISTS "Modules of published courses are readable" ON public.skill_course_modules;
CREATE POLICY "Modules of published courses are readable"
  ON public.skill_course_modules FOR SELECT
  TO anon, authenticated
  USING (EXISTS (
    SELECT 1 FROM public.skill_courses c
    WHERE c.id = skill_course_modules.course_id AND c.is_published = true
  ));

DROP POLICY IF EXISTS "Lessons of published courses are readable" ON public.skill_course_lessons;
CREATE POLICY "Lessons of published courses are readable"
  ON public.skill_course_lessons FOR SELECT
  TO anon, authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.skill_course_modules m
    JOIN public.skill_courses c ON c.id = m.course_id
    WHERE m.id = skill_course_lessons.module_id AND c.is_published = true
  ));

DROP POLICY IF EXISTS "Users read their own enrollments" ON public.skill_course_enrollments;
CREATE POLICY "Users read their own enrollments"
  ON public.skill_course_enrollments FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users read their own lesson progress" ON public.skill_course_lesson_progress;
CREATE POLICY "Users read their own lesson progress"
  ON public.skill_course_lesson_progress FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- Achievements are public by design: this is how a completed course reaches a
-- client on the freelancer's profile.
DROP POLICY IF EXISTS "Course completions are public achievements" ON public.skill_course_completions;
CREATE POLICY "Course completions are public achievements"
  ON public.skill_course_completions FOR SELECT
  TO anon, authenticated
  USING (true);

-- No INSERT/UPDATE/DELETE policies: all writes go through the SECURITY DEFINER
-- functions below. A signed-in user cannot fabricate progress or a completion.

-- ---------------------------------------------------------------------------
-- RPC: start a course
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enroll_in_skill_course(p_course_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_published BOOLEAN;
  v_enrollment public.skill_course_enrollments;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in to start a course.' USING ERRCODE = '42501';
  END IF;

  SELECT is_published INTO v_published FROM public.skill_courses WHERE id = p_course_id;
  IF v_published IS NOT TRUE THEN
    RAISE EXCEPTION 'This course is not available.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.skill_course_enrollments (user_id, course_id)
  VALUES (v_user, p_course_id)
  ON CONFLICT (user_id, course_id) DO NOTHING;

  SELECT * INTO v_enrollment
  FROM public.skill_course_enrollments
  WHERE user_id = v_user AND course_id = p_course_id;

  RETURN jsonb_build_object(
    'enrollment_id', v_enrollment.id,
    'status', v_enrollment.status,
    'started_at', v_enrollment.started_at
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- RPC: complete one lesson (server-derived progress + completion)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_course_lesson(p_lesson_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_course UUID;
  v_published BOOLEAN;
  v_total INTEGER;
  v_done INTEGER;
  v_status TEXT;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in to continue this course.' USING ERRCODE = '42501';
  END IF;

  SELECT m.course_id, c.is_published
    INTO v_course, v_published
  FROM public.skill_course_lessons l
  JOIN public.skill_course_modules m ON m.id = l.module_id
  JOIN public.skill_courses c ON c.id = m.course_id
  WHERE l.id = p_lesson_id;

  IF v_course IS NULL OR v_published IS NOT TRUE THEN
    RAISE EXCEPTION 'Lesson not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Lesson completion always implies an enrollment (created on first lesson).
  INSERT INTO public.skill_course_enrollments (user_id, course_id)
  VALUES (v_user, v_course)
  ON CONFLICT (user_id, course_id) DO NOTHING;

  INSERT INTO public.skill_course_lesson_progress (user_id, lesson_id, course_id)
  VALUES (v_user, p_lesson_id, v_course)
  ON CONFLICT (user_id, lesson_id) DO NOTHING;

  SELECT count(*) INTO v_total
  FROM public.skill_course_lessons l
  JOIN public.skill_course_modules m ON m.id = l.module_id
  WHERE m.course_id = v_course;

  SELECT count(*) INTO v_done
  FROM public.skill_course_lesson_progress p
  WHERE p.user_id = v_user AND p.course_id = v_course;

  SELECT status INTO v_status
  FROM public.skill_course_enrollments
  WHERE user_id = v_user AND course_id = v_course;

  IF v_total > 0 AND v_done >= v_total AND v_status <> 'completed' THEN
    UPDATE public.skill_course_enrollments
    SET status = 'completed', completed_at = now()
    WHERE user_id = v_user AND course_id = v_course;

    INSERT INTO public.skill_course_completions (user_id, course_id, lessons_completed)
    VALUES (v_user, v_course, v_total)
    ON CONFLICT (user_id, course_id) DO UPDATE
      SET lessons_completed = EXCLUDED.lessons_completed,
          completed_at = now();

    v_status := 'completed';
  END IF;

  RETURN jsonb_build_object(
    'completed_lessons', v_done,
    'total_lessons', v_total,
    'progress_percent', CASE WHEN v_total = 0 THEN 0 ELSE round((v_done::numeric / v_total::numeric) * 100)::int END,
    'course_completed', v_status = 'completed'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.enroll_in_skill_course(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_course_lesson(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enroll_in_skill_course(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_course_lesson(UUID) TO authenticated;

-- ---------------------------------------------------------------------------
-- Curated catalog — authored modules, not generated copy.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_course UUID;
  v_module UUID;
BEGIN
  ---------------------------------------------------------------- course 1
  INSERT INTO public.skill_courses
    (slug, title, summary, description, skill_keys, category, level, estimated_minutes, outcome, sort_order)
  VALUES
    ('web-development-foundations',
     'Web Development Foundations',
     'Build and ship a real React interface: the browser model, modern JavaScript, and production UI patterns.',
     'A practical track for frontend and full-stack freelancers. You work through how a page actually loads, how to structure semantic markup, how modern JavaScript handles async data, and how to build React screens that stay fast and accessible. Every lesson ends with a concrete change you can make in your own project.',
     ARRAY['web development', 'frontend development', 'full stack development', 'react', 'javascript', 'typescript', 'html', 'css', 'next.js', 'web design'],
     'Development', 'intermediate', 150,
     'A shipped React screen with documented state, loading and error handling.',
     10)
  ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title, summary = EXCLUDED.summary, description = EXCLUDED.description,
    skill_keys = EXCLUDED.skill_keys, category = EXCLUDED.category, level = EXCLUDED.level,
    estimated_minutes = EXCLUDED.estimated_minutes, outcome = EXCLUDED.outcome,
    sort_order = EXCLUDED.sort_order, is_published = true
  RETURNING id INTO v_course;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 1, 'How the browser runs your page',
          'The request-to-pixels path, semantic HTML, and layout that survives real content.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'From URL to pixels',
     E'When a client opens a page, four things happen in order: DNS resolves the host, the server returns HTML, the browser parses it into the DOM, and CSS plus JavaScript turn that DOM into pixels.\n\nTwo consequences matter for your work. First, **HTML arrives first** — anything critical that only exists after JavaScript runs is invisible to crawlers and to slow devices. Second, every extra blocking request delays the first paint.\n\n**Practice:** open your own project in DevTools → Network, disable cache, and reload. Note the request that delays first paint the most. In most React apps it is a large bundle or a web font, not the HTML.', 8),
    (v_module, 2, 'Semantic markup and layout that holds',
     E'Semantic HTML is not decoration: `<header>`, `<nav>`, `<main>`, `<section>` and `<button>` give screen readers and browsers the structure they need. A clickable `<div>` breaks keyboard access; a `<button>` gets focus, Enter/Space activation and a role for free.\n\nFor layout, start with a single column that reads well at 360px, then add breakpoints only where the content actually breaks. Use `flex` for one-dimensional rows, `grid` for two-dimensional page areas, and avoid fixed pixel heights around text — real copy is longer than your placeholder.\n\n**Practice:** resize one page to 360px and tab through it with the keyboard. Fix the first two things that fail.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 2, 'JavaScript and data',
          'Async flow, API boundaries, and error states that users can actually recover from.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'Async without surprises',
     E'Every network call has three outcomes: success, failure, and still loading. Code that handles only success is the most common source of broken screens.\n\nUse `async/await` with a `try/catch/finally` around the request. Keep a boolean `loading` and an `error` value next to your data. Never leave a spinner running after a rejection, and never render `data.map(...)` before checking that `data` exists.\n\n**Practice:** take one `fetch` in your project and rewrite it with explicit loading, error and empty states. Then switch DevTools to offline and confirm the page explains what happened instead of freezing.', 10),
    (v_module, 2, 'Typed boundaries',
     E'Treat everything that crosses the network as unknown. In TypeScript, type the response as `unknown`, validate the fields you use, then narrow. This catches the API-change bug before a client sees a blank screen.\n\nDefine one type per resource in a shared module, and let the UI consume that type instead of repeating object shapes inline. When a field can be missing, say so with `| null` and handle it — `undefined` quietly rendered as an empty string is how "₹0" and "N/A" bugs ship.\n\n**Practice:** pick the largest response your app renders and move its type into `src/lib`. Compile with `tsc --noEmit` and fix what the stricter type exposes.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 3, 'React screens that stay fast',
          'Component boundaries, derived state, and accessibility as a build habit.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'State you can explain',
     E'Put state where it is used. A modal''s open flag belongs beside the button that opens it; a user session belongs in a context; derived values should be computed during render, not copied into state and kept in sync by hand.\n\nWhen two pieces of state can disagree, one of them is wrong. If you store both `items` and `itemCount`, a later update will drift. Store the list and read `items.length`.\n\n**Practice:** list every `useState` in one page. Mark each as server data, UI state, or derived. Delete or move at least one derived state.', 9),
    (v_module, 2, 'Accessible by default',
     E'Accessibility is cheaper when it is a habit, not an audit. Label every input, keep focus visible, use real buttons and links, and announce async results with `aria-live`.\n\nTest with the keyboard before you test with a mouse: Tab reaches every action, Enter activates it, Escape closes overlays, and focus returns to the element that opened them. Colour alone must never carry meaning — pair red/green with text or an icon.\n\n**Practice:** complete one core flow using only the keyboard. Log every point where you get stuck and fix the first one.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  ---------------------------------------------------------------- course 2
  INSERT INTO public.skill_courses
    (slug, title, summary, description, skill_keys, category, level, estimated_minutes, outcome, sort_order)
  VALUES
    ('ui-ux-design-systems',
     'UI/UX Design Systems',
     'Turn a brief into a usable interface: research, layout, components, and a handoff developers can build.',
     'For designers and product-minded freelancers. The track covers the discovery questions that prevent rework, layout and hierarchy that guide the eye, a small component system you can reuse across screens, and a handoff that answers developer questions before they are asked.',
     ARRAY['ui/ux design', 'ui design', 'ux design', 'product design', 'graphic design', 'web design', 'mobile app design', 'figma', 'brand strategy'],
     'Design', 'intermediate', 140,
     'A clickable prototype and a component sheet ready for developer handoff.',
     20)
  ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title, summary = EXCLUDED.summary, description = EXCLUDED.description,
    skill_keys = EXCLUDED.skill_keys, category = EXCLUDED.category, level = EXCLUDED.level,
    estimated_minutes = EXCLUDED.estimated_minutes, outcome = EXCLUDED.outcome,
    sort_order = EXCLUDED.sort_order, is_published = true
  RETURNING id INTO v_course;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 1, 'Understand before drawing',
          'The five questions that define a screen, and how to map a real user journey.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'The brief behind the brief',
     E'A client usually describes a solution ("make it look premium") rather than a problem. Ask five questions before opening the design tool: Who is the user? What are they trying to finish? What do they do today? What must they see first? How will we know it worked?\n\nWrite the answers in one sentence each and send them back for confirmation. This single message prevents most revision cycles, because it makes the goal explicit while changing it is still free.\n\n**Practice:** rewrite one brief you have received into those five answers, then note which answer the client never actually gave you.', 9),
    (v_module, 2, 'Journey before screens',
     E'Design the flow, not the first screen. Write the steps a user takes from arrival to done: entry point, decision, action, confirmation, failure. Each step is a screen or a state, and every action needs a result — including "nothing happened yet" and "it failed".\n\nMark the step where the user is most likely to abandon. That is where clarity earns the most: a shorter form, a clearer label, or a visible progress indicator.\n\n**Practice:** map one flow as five boxes on paper. Add the empty, loading and error state under the step that needs them.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 2, 'Hierarchy, spacing and type',
          'One clear focal point per screen, a spacing scale, and type that reads on a phone.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'One focal point',
     E'A screen with five equally loud elements has no hierarchy. Decide the single thing the user should notice first, then make everything else quieter: smaller type, lower contrast, more space.\n\nSize, weight, colour and position all compete for attention. Change one at a time — a bigger heading is usually enough; adding bold, colour and an underline at once reads as an alert.\n\n**Practice:** screenshot one screen, blur it, and ask what you still see. If it is not the primary action, adjust until it is.', 8),
    (v_module, 2, 'Spacing and type scales',
     E'Use a spacing scale (4, 8, 12, 16, 24, 32, 48) instead of arbitrary values. Consistent gaps make unrelated screens feel like one product, and they remove a hundred small decisions.\n\nFor type, set a body size that is comfortable at 360px (16px is the safe floor), a line height around 1.5 for paragraphs, and a maximum line length of roughly 70 characters. Headings should step down clearly: if h2 and h3 look almost the same, the outline is not doing its job.\n\n**Practice:** replace every off-scale margin in one screen and compare the before/after.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 3, 'Components and handoff',
          'A minimal component sheet, real states, and a handoff checklist.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'A component sheet, not a screen library',
     E'Start with the pieces you repeat: button, input, card, badge, modal, empty state. For each one define the states that exist in the product — default, hover, focus, disabled, loading, error, empty.\n\nA component sheet is a contract. When a developer builds "the button", they build every state once and reuse it, instead of inventing a different disabled style on each screen.\n\n**Practice:** build a page with those six components in all their states, then delete any style that is not used twice.', 10),
    (v_module, 2, 'Handoff that answers questions',
     E'A good handoff is boring: measured spacing, named tokens, real content, and annotated behaviour. Replace "Lorem ipsum" with the longest realistic string so truncation is visible. Annotate what happens on click, on failure, and on a slow connection.\n\nList the assets the developer needs — icons, images, fonts — and where they live. Flag anything that is intentionally different from the design system so it is not "fixed" later.\n\n**Practice:** hand one screen to a developer with no verbal explanation. Write down every question they ask; those become your handoff template.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  ---------------------------------------------------------------- course 3
  INSERT INTO public.skill_courses
    (slug, title, summary, description, skill_keys, category, level, estimated_minutes, outcome, sort_order)
  VALUES
    ('content-writing-that-converts',
     'Content Writing That Converts',
     'Research, structure and edit copy that a reader can act on — for landing pages, service pages and articles.',
     'For writers and marketers who want work that performs, not just reads well. You will learn how to research the reader, structure a page around one decision, write a first draft quickly, and edit until every sentence earns its place. Includes the SEO basics that belong in the draft rather than bolted on afterwards.',
     ARRAY['content writing', 'copywriting', 'seo content', 'writing', 'blog writing', 'technical writing', 'social media marketing'],
     'Writing', 'beginner', 110,
     'A published piece with a clear promise, structure and call to action.',
     30)
  ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title, summary = EXCLUDED.summary, description = EXCLUDED.description,
    skill_keys = EXCLUDED.skill_keys, category = EXCLUDED.category, level = EXCLUDED.level,
    estimated_minutes = EXCLUDED.estimated_minutes, outcome = EXCLUDED.outcome,
    sort_order = EXCLUDED.sort_order, is_published = true
  RETURNING id INTO v_course;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 1, 'Research the reader',
          'Who is reading, what they already know, and the promise that keeps them scrolling.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'One reader, one problem',
     E'Write for a specific person with a specific problem. "Businesses that need a website" is not a reader; "a studio owner who has a portfolio PDF and no site" is.\n\nNote what they already believe, what they are afraid of, and the words they use for the problem. Use their words in the headline — not industry jargon. The goal of the first screen is not to describe you; it is to make the reader say "this is about me".\n\n**Practice:** write a one-paragraph reader profile before your next piece, including one sentence they would say out loud.', 8),
    (v_module, 2, 'The promise and the proof',
     E'Every page makes a promise and then has to prove it. The promise is the outcome ("ship a working store in two weeks"), not the feature ("we use React").\n\nThe proof is specific: a number, a named example, a screenshot, a testimonial with a role, a process step. Vague praise ("high quality") is weaker than a single concrete detail. Put the strongest proof directly under the promise, where doubt appears first.\n\n**Practice:** write your promise in under 12 words, then list three proofs. Remove any proof you cannot defend if a client asks for details.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 2, 'Structure before sentences',
          'Outlines that hold attention, short paragraphs, and scannable headings.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'Outline that survives a skim',
     E'Most readers skim before they read. Write the headings first and check that the page still makes sense when only the headings are visible.\n\nA useful structure for a service page: problem → what changes → how it works → proof → price or next step. For an article: claim → why it matters → evidence → how to apply it → what to do next. Each section should answer the question the previous one raises.\n\n**Practice:** outline your next piece as headings only, then read them as a list. Rewrite any heading that is a label ("Introduction") into a statement ("Here is what breaks first").', 9),
    (v_module, 2, 'Short paragraphs, real verbs',
     E'One idea per paragraph, two to four sentences. Cut throat-clearing ("In today''s fast-paced world") and hedging ("it could be argued that"). Prefer verbs to nominalisations: "decide" instead of "make a decision".\n\nRead the draft aloud. Every place you run out of breath is a sentence to split; every place you would skip is a sentence to cut. Adverbs are usually a sign that the verb is weak.\n\n**Practice:** take 300 words you wrote and cut 20% without losing information. Then read both versions aloud.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 3, 'Edit, publish, measure',
          'A repeatable edit pass, honest SEO, and what to do with the result.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'The three-pass edit',
     E'Edit in passes, not all at once. Pass one: structure — does each section earn its place? Pass two: sentences — cut, split, tighten. Pass three: mechanics — spelling, numbers, links, names.\n\nDo the passes in separate sittings if you can. Proofreading while restructuring means you fix commas in a paragraph you should delete.\n\n**Practice:** mark up a draft with three colours, one per pass. Fix only the structural issues first, then reread before touching wording.', 8),
    (v_module, 2, 'SEO that belongs in the draft',
     E'Search optimisation is not a separate layer. Pick one primary query the page genuinely answers, use it in the title and first paragraph naturally, and structure the page with the related questions a reader would ask.\n\nWrite a title under 60 characters and a description under 155 that state the outcome. Link to two or three relevant pages with descriptive anchor text, and give images alt text that describes them. Never write for a keyword at the expense of the reader — the page that answers the question is the page that ranks.\n\n**Practice:** write the title, description and H2 outline for one page before drafting the body.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  ---------------------------------------------------------------- course 4
  INSERT INTO public.skill_courses
    (slug, title, summary, description, skill_keys, category, level, estimated_minutes, outcome, sort_order)
  VALUES
    ('seo-and-digital-marketing',
     'SEO and Digital Marketing',
     'Earn attention honestly: search intent, on-page fundamentals, and a content plan you can measure.',
     'A working track for marketers and freelancers who are asked to "get us traffic". You will learn how search intent shapes a page, the on-page work that actually moves rankings, how to build a simple content calendar, and which numbers to report without inflating them.',
     ARRAY['seo', 'digital marketing', 'social media marketing', 'marketing', 'brand strategy', 'content marketing', 'growth marketing', 'email marketing'],
     'Marketing', 'intermediate', 130,
     'A 30-day content plan with target queries and a measurement sheet.',
     40)
  ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title, summary = EXCLUDED.summary, description = EXCLUDED.description,
    skill_keys = EXCLUDED.skill_keys, category = EXCLUDED.category, level = EXCLUDED.level,
    estimated_minutes = EXCLUDED.estimated_minutes, outcome = EXCLUDED.outcome,
    sort_order = EXCLUDED.sort_order, is_published = true
  RETURNING id INTO v_course;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 1, 'Search intent and the page',
          'Why a page ranks, and the four intents you must not mix.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'Match the intent, not the keyword',
     E'Every query carries an intent: informational ("how does escrow work"), navigational ("growlanzo login"), commercial ("best freelance platform india") or transactional ("hire react developer"). A page that answers a different intent will not rank, however many times the keyword appears.\n\nLook at the current results for a query. If they are all listicles, a product page will struggle; if they are all product pages, an article will. Match the format that already satisfies the searcher, then be more useful than it.\n\n**Practice:** take five target queries and label the intent and the dominant result format for each.', 9),
    (v_module, 2, 'On-page fundamentals that move',
     E'One page, one primary query. Put it in the title, the H1 and the first 100 words — naturally. Then cover the related questions in H2 sections, because those are what readers search next.\n\nFix the technical basics once: a single canonical URL, descriptive internal links, compressed images with alt text, and no duplicate titles across pages. Speed matters, but a fast page that answers the wrong question still loses.\n\n**Practice:** audit one page against that list and write the three highest-impact fixes.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 2, 'A plan you can keep',
          'Clusters instead of isolated posts, and a calendar small enough to survive.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'Topic clusters',
     E'Ten unrelated posts compete with each other for attention and authority. A cluster is one broad topic with a pillar page and several specific pages that link to it.\n\nChoose a cluster your business can own: close to the product, with real questions people ask. Each supporting page targets one query and links to the pillar; the pillar links back to every supporting page.\n\n**Practice:** sketch one cluster with a pillar title and five supporting queries. Mark which two you can write this month.', 9),
    (v_module, 2, 'A calendar that survives contact',
     E'Plan for the week you will actually have, not an ideal one. Two solid pieces a month beat eight abandoned drafts.\n\nGive each slot a query, a format, an owner and a publish date. Batch research, then drafting, then editing. Leave one slot empty for reactive work — a launch, a question from sales, a change in the product.\n\n**Practice:** build a four-week calendar with realistic effort per slot. Cut it by a third and see whether it still covers the cluster.', 8)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 3, 'Measure without vanity',
          'The three numbers that matter, and how to report a flat month honestly.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'Pick three numbers',
     E'A useful report connects reach to outcome: qualified sessions (the right pages, not all traffic), conversion actions (signup, enquiry, purchase), and cost or effort per result.\n\nImpressions and followers are context, not results. If a month is flat, say it is flat and explain what you changed and when the effect should appear. Clients trust the person who reports bad news early more than the one who decorates a graph.\n\n**Practice:** define your three numbers and where each is read from, before the campaign starts.', 9),
    (v_module, 2, 'Iterate on what already works',
     E'Before writing something new, improve the page that already gets impressions but few clicks, or the page that gets clicks but no conversion. Those are the cheapest wins available.\n\nRewrite the title for click-through, then the first screen for conversion. Change one thing at a time and give it two weeks before judging. Keep a short log of what you changed and the result — that log becomes your case study.\n\n**Practice:** find one page with high impressions and low clicks. Rewrite its title and description, log the date, and check again in 14 days.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  ---------------------------------------------------------------- course 5
  INSERT INTO public.skill_courses
    (slug, title, summary, description, skill_keys, category, level, estimated_minutes, outcome, sort_order)
  VALUES
    ('mobile-app-development',
     'Mobile App Development',
     'Plan, build and ship a mobile screen: navigation, device constraints, and release readiness.',
     'For developers moving web skills to mobile, or mobile developers tightening their process. Covers the navigation model users expect, the constraints of a real device (network, battery, small screens), the data and offline states a store review will expose, and the checklist before a build reaches a tester.',
     ARRAY['mobile development', 'mobile app development', 'react native', 'flutter', 'android', 'ios', 'swift', 'kotlin', 'full stack development'],
     'Development', 'intermediate', 135,
     'A testable build with navigation, offline handling and a release checklist.',
     50)
  ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title, summary = EXCLUDED.summary, description = EXCLUDED.description,
    skill_keys = EXCLUDED.skill_keys, category = EXCLUDED.category, level = EXCLUDED.level,
    estimated_minutes = EXCLUDED.estimated_minutes, outcome = EXCLUDED.outcome,
    sort_order = EXCLUDED.sort_order, is_published = true
  RETURNING id INTO v_course;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 1, 'The mobile model',
          'Navigation patterns, thumb reach, and platform expectations.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'Navigation users already know',
     E'Mobile users expect a small number of top-level destinations (three to five), reached from a tab bar, with a back gesture that always goes one step back. Deep detail lives one level down, not in the tab bar.\n\nKeep state when a user switches tabs. If returning to a list resets the scroll position, the app feels broken. Decide early whether a screen is a push (back returns) or a modal (back dismisses), and be consistent.\n\n**Practice:** draw your app as five destinations and list every screen beneath them. Merge any destination that duplicates another.', 9),
    (v_module, 2, 'Design for the thumb and the sun',
     E'Primary actions belong in the lower third of the screen, where a thumb reaches. Touch targets should be at least 44×44 points with space between them — a row of tiny icons is a support ticket waiting to happen.\n\nTest outdoors: light text on a white card disappears in sunlight. Test with large system fonts enabled; fixed-height rows will clip. Respect safe areas on notched devices instead of drawing under the status bar.\n\n**Practice:** use your app one-handed for ten minutes and note every action that requires a stretch or a second hand.', 8)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 2, 'Networks, storage and state',
          'Slow connections, offline behaviour, and data that survives a restart.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'Assume a bad connection',
     E'Mobile networks drop. Every request needs a timeout, a retry with backoff, and a visible state for "still trying". Mutations sent while offline should queue or fail loudly — never disappear silently.\n\nCache the last successful response for every list a user opens. Showing yesterday''s data with a "last updated" label is far better than an empty screen and a spinner that never ends.\n\n**Practice:** put the device in airplane mode after loading a list. Confirm the app explains the situation and keeps the cached data readable.', 9),
    (v_module, 2, 'The data that outlives the screen',
     E'Separate server data from screen state. A screen can unmount at any moment (a call, a notification); anything the user expects to still be there must live in storage, not in a component variable.\n\nStore the minimum: an id, the fields needed to render, and a timestamp. Encrypt or avoid sensitive values — a phone left in a taxi is a real threat model. Migrate stored shapes deliberately when fields change.\n\n**Practice:** close and reopen the app mid-flow. List everything that was lost and decide, per item, whether it should persist.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 3, 'Before the build ships',
          'Crash reporting, permissions, and a release checklist.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'Know when it breaks',
     E'You cannot fix what you cannot see. Wire crash reporting and a small set of product events (screen opened, action completed, action failed) before the first tester installs the build.\n\nTreat every crash as a story: which screen, which action, which device. A single reproducible crash in checkout costs more than ten cosmetic issues.\n\n**Practice:** trigger one handled error and one unhandled error in a test build. Confirm both are visible in your reporting tool with enough context to find the line.', 8),
    (v_module, 2, 'The release checklist',
     E'Run the same ten checks before every build: fresh install, upgrade install, sign in, sign out, core action, offline core action, permission denial, rotation or large font, low battery mode, and a slow network.\n\nPermissions must be requested at the moment they are needed, with a reason on screen. A denied permission must leave the app usable, not stuck. Store the checklist in the repo so the next release does not depend on memory.\n\n**Practice:** write your checklist as a file in the project. Run it on one build and note the first failure.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  ---------------------------------------------------------------- course 6
  INSERT INTO public.skill_courses
    (slug, title, summary, description, skill_keys, category, level, estimated_minutes, outcome, sort_order)
  VALUES
    ('data-analysis-with-sql',
     'Data Analysis with SQL',
     'Answer real questions from a database: SELECT and joins, aggregation, and analysis you can defend.',
     'For analysts, backend developers and freelancers who are handed a database and a question. You will write joins that do not duplicate rows, aggregate without losing the detail, and present a result with its assumptions attached. Every lesson uses questions a client actually asks.',
     ARRAY['data analysis', 'sql', 'analytics', 'data science', 'python', 'backend development', 'database', 'business intelligence'],
     'Data', 'beginner', 120,
     'A reviewed analysis query set with a written answer per question.',
     60)
  ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title, summary = EXCLUDED.summary, description = EXCLUDED.description,
    skill_keys = EXCLUDED.skill_keys, category = EXCLUDED.category, level = EXCLUDED.level,
    estimated_minutes = EXCLUDED.estimated_minutes, outcome = EXCLUDED.outcome,
    sort_order = EXCLUDED.sort_order, is_published = true
  RETURNING id INTO v_course;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 1, 'Reading a schema',
          'Tables, keys, and the question behind the query.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'Schema before SQL',
     E'Before writing a query, read the schema: which column is the primary key, which foreign keys connect the tables, and whether a row represents an event or a current state. That distinction changes the answer.\n\nAn `orders` table with one row per order and an `order_items` table with one row per line item will inflate a naive `SUM(orders.total)` when joined. Knowing the grain of each table prevents most "the numbers are wrong" bugs.\n\n**Practice:** list each table you will touch, its grain, and its key. Write one sentence for each relationship.', 9),
    (v_module, 2, 'SELECT with intent',
     E'Select only the columns you need, filter as early as possible, and order deterministically. `SELECT *` hides schema changes and moves more data than necessary.\n\nUse `WHERE` for row filters, `HAVING` for filters on aggregates, and `LIMIT` while exploring — but never in a report where the client expects the full set. Add `ORDER BY` whenever the output is shown to a human; an unordered result is not reproducible.\n\n**Practice:** take a query you use and remove every unneeded column. Check the result is unchanged.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 2, 'Joins and aggregates',
          'One row per fact, correct totals, and grouped answers.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'Joins without duplicates',
     E'Join on the key that matches the grain you want. If the joined table has many rows per key and you sum a value from the parent, that value is counted once per child — a classic overcount.\n\n`LEFT JOIN` keeps rows with no match; `INNER JOIN` drops them. For "customers with no orders", use `LEFT JOIN ... WHERE child.id IS NULL`, not `NOT IN` with a nullable column (which silently drops everything).\n\n**Practice:** join a parent and child table, then compare `count(*)` with `count(distinct parent.id)`. Explain any difference.', 10),
    (v_module, 2, 'Group and compare',
     E'`GROUP BY` collapses rows to one per group; every selected non-aggregate must be in the group. Use `COUNT(*)` for rows, `COUNT(column)` for non-null values, and `COUNT(DISTINCT column)` for unique entities — mixing them is how "users" becomes "sessions".\n\nCompare groups fairly: same date range, same filters, and a denominator. A conversion rate needs both the numerator and the population; revenue per user needs the user count.\n\n**Practice:** answer "which category has the highest average order value?" and state the row count behind each average.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

  INSERT INTO public.skill_course_modules (course_id, position, title, summary)
  VALUES (v_course, 3, 'An analysis you can defend',
          'Windows for trends, sanity checks, and a written conclusion.')
  ON CONFLICT (course_id, position) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary
  RETURNING id INTO v_module;
  INSERT INTO public.skill_course_lessons (module_id, position, title, body_md, duration_minutes)
  VALUES
    (v_module, 1, 'Trends with windows',
     E'Window functions compare a row to its neighbours without collapsing the rows. `ROW_NUMBER()` ranks, `LAG()` reads the previous period, and `SUM() OVER (...)` builds a running total.\n\nAlways define the window explicitly (`PARTITION BY`, `ORDER BY`) and decide how to handle ties and missing periods. A month with no orders should appear as zero, not vanish and make the chart look continuous.\n\n**Practice:** produce month-over-month growth per category and include months with no data.', 9),
    (v_module, 2, 'Sanity checks and the write-up',
     E'Before sending a number, check it three ways: total row counts, a manual spot-check of one row, and an independent simple query. If two methods disagree, the join is usually the cause.\n\nWrite the answer in three sentences: the number, the time range and population, and the caveat. "Average order value rose 12% in October for paid orders; sample is 240 orders and excludes refunds" is defensible. A chart with no population is not.\n\n**Practice:** write a three-sentence conclusion for one query, including the caveat a careful reader would ask about.', 9)
  ON CONFLICT (module_id, position) DO UPDATE SET title = EXCLUDED.title, body_md = EXCLUDED.body_md, duration_minutes = EXCLUDED.duration_minutes;

END $$;

-- Assert the catalog is complete: six published courses, each with three
-- modules and two lessons per module. Fails the migration rather than shipping
-- a half-seeded catalog.
DO $$
DECLARE
  v_courses INTEGER;
  v_incomplete INTEGER;
BEGIN
  SELECT count(*) INTO v_courses FROM public.skill_courses WHERE is_published = true;
  IF v_courses < 6 THEN
    RAISE EXCEPTION 'skill courses: expected at least 6 published courses, found %', v_courses;
  END IF;

  SELECT count(*) INTO v_incomplete
  FROM public.skill_courses c
  WHERE c.is_published = true
    AND (
      (SELECT count(*) FROM public.skill_course_modules m WHERE m.course_id = c.id) < 3
      OR EXISTS (
        SELECT 1 FROM public.skill_course_modules m
        WHERE m.course_id = c.id
          AND (SELECT count(*) FROM public.skill_course_lessons l WHERE l.module_id = m.id) < 2
      )
    );
  IF v_incomplete > 0 THEN
    RAISE EXCEPTION 'skill courses: % published course(s) missing modules or lessons', v_incomplete;
  END IF;
END $$;

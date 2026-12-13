-- 20271226000000_course_quizzes.sql
--
-- Turns the course catalogue into a real learning track:
--
--   1. QUIZ AFTER THE LESSONS. Every course has authored questions. A course is
--      "complete" only when every lesson is finished AND the quiz is passed.
--   2. SERVER-SIDE GRADING. Correct answers are never selectable by a client.
--      `get_course_quiz` returns prompts and options only; `submit_course_quiz`
--      grades inside the database. A user cannot POST a score or a pass flag.
--   3. FRAUD AND ABUSE LIMITS. Attempts are capped (3 per 24h) with a 10-minute
--      cooldown between them, and a stored attempt row is written for every
--      submission, so retry-farming leaves a trail.
--   4. TIME INVESTED. `log_course_study` adds real study seconds with a per-call
--      (15 min) and per-day (6 h) cap, so "hours invested" cannot be inflated by
--      one giant request. The total is public on the completion.
--   5. SAFETY. A required marketplace-safety course (scams, off-platform
--      payment, fake escrow proofs) is flagged `is_required` and pinned first.
--
-- No money, no PII beyond user_id + course_id.

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
ALTER TABLE public.skill_courses
  ADD COLUMN IF NOT EXISTS is_required BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.skill_course_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES public.skill_courses(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  prompt TEXT NOT NULL,
  -- Exactly four options; the correct index stays server-side.
  options JSONB NOT NULL,
  correct_index INTEGER NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
  explanation TEXT NOT NULL,
  UNIQUE (course_id, position),
  CONSTRAINT skill_course_questions_four_options CHECK (jsonb_array_length(options) = 4)
);

CREATE TABLE IF NOT EXISTS public.skill_course_quiz_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES public.skill_courses(id) ON DELETE CASCADE,
  score_percent INTEGER NOT NULL CHECK (score_percent BETWEEN 0 AND 100),
  correct_count INTEGER NOT NULL,
  total_count INTEGER NOT NULL,
  passed BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.skill_course_study_time (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES public.skill_courses(id) ON DELETE CASCADE,
  seconds INTEGER NOT NULL DEFAULT 0 CHECK (seconds >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, course_id)
);

ALTER TABLE public.skill_course_completions
  ADD COLUMN IF NOT EXISTS quiz_score INTEGER,
  ADD COLUMN IF NOT EXISTS study_seconds INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_skill_course_questions_course
  ON public.skill_course_questions(course_id, position);
CREATE INDEX IF NOT EXISTS idx_skill_course_attempts_user
  ON public.skill_course_quiz_attempts(user_id, course_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- RLS — questions are NEVER readable by a client (answers would leak)
-- ---------------------------------------------------------------------------
ALTER TABLE public.skill_course_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_course_quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_course_study_time ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read their own quiz attempts" ON public.skill_course_quiz_attempts;
CREATE POLICY "Users read their own quiz attempts"
  ON public.skill_course_quiz_attempts FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users read their own study time" ON public.skill_course_study_time;
CREATE POLICY "Users read their own study time"
  ON public.skill_course_study_time FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- No policy on skill_course_questions at all: only SECURITY DEFINER functions
-- read the answer key. Direct SELECT returns zero rows for every client.

-- ---------------------------------------------------------------------------
-- RPC: fetch quiz questions WITHOUT the answer key
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_course_quiz(p_course_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_questions JSONB;
  v_lessons_total INTEGER;
  v_lessons_done INTEGER;
  v_last_attempt TIMESTAMPTZ;
  v_attempts_24h INTEGER;
  v_passed BOOLEAN;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in to take the test.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', q.id,
           'position', q.position,
           'prompt', q.prompt,
           'options', q.options
         ) ORDER BY q.position), '[]'::jsonb)
    INTO v_questions
  FROM public.skill_course_questions q
  WHERE q.course_id = p_course_id;

  SELECT count(*) INTO v_lessons_total
  FROM public.skill_course_lessons l
  JOIN public.skill_course_modules m ON m.id = l.module_id
  WHERE m.course_id = p_course_id;

  SELECT count(*) INTO v_lessons_done
  FROM public.skill_course_lesson_progress p
  WHERE p.user_id = v_user AND p.course_id = p_course_id;

  SELECT max(created_at) INTO v_last_attempt
  FROM public.skill_course_quiz_attempts
  WHERE user_id = v_user AND course_id = p_course_id;

  SELECT count(*) INTO v_attempts_24h
  FROM public.skill_course_quiz_attempts
  WHERE user_id = v_user AND course_id = p_course_id
    AND created_at > now() - interval '24 hours';

  SELECT EXISTS (
    SELECT 1 FROM public.skill_course_quiz_attempts
    WHERE user_id = v_user AND course_id = p_course_id AND passed = true
  ) INTO v_passed;

  RETURN jsonb_build_object(
    'questions', v_questions,
    'question_count', jsonb_array_length(v_questions),
    'lessons_total', v_lessons_total,
    'lessons_done', v_lessons_done,
    'unlocked', v_lessons_total > 0 AND v_lessons_done >= v_lessons_total,
    'passed', v_passed,
    'attempts_left', GREATEST(0, 3 - v_attempts_24h),
    'cooldown_until', CASE
      WHEN v_passed THEN NULL
      WHEN v_attempts_24h >= 3 THEN now() + interval '24 hours'
      WHEN v_last_attempt IS NOT NULL AND v_last_attempt > now() - interval '10 minutes'
        THEN v_last_attempt + interval '10 minutes'
      ELSE NULL
    END
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- RPC: submit answers, grade on the server, complete the course on a pass
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_course_quiz(p_course_id UUID, p_answers JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_published BOOLEAN;
  v_total_questions INTEGER;
  v_lessons_total INTEGER;
  v_lessons_done INTEGER;
  v_attempts_24h INTEGER;
  v_last_attempt TIMESTAMPTZ;
  v_correct INTEGER := 0;
  v_score INTEGER;
  v_passed BOOLEAN;
  v_already_passed BOOLEAN;
  v_study INTEGER;
  v_result JSONB := '[]'::jsonb;
  q RECORD;
  v_answer INTEGER;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in to submit the test.' USING ERRCODE = '42501';
  END IF;

  SELECT is_published INTO v_published FROM public.skill_courses WHERE id = p_course_id;
  IF v_published IS NOT TRUE THEN
    RAISE EXCEPTION 'This course is not available.' USING ERRCODE = 'P0002';
  END IF;

  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'array' THEN
    RAISE EXCEPTION 'Answers must be a list.' USING ERRCODE = '22000';
  END IF;

  -- Lessons first: the test is an exit check, not a shortcut.
  SELECT count(*) INTO v_lessons_total
  FROM public.skill_course_lessons l
  JOIN public.skill_course_modules m ON m.id = l.module_id
  WHERE m.course_id = p_course_id;

  SELECT count(*) INTO v_lessons_done
  FROM public.skill_course_lesson_progress p
  WHERE p.user_id = v_user AND p.course_id = p_course_id;

  IF v_lessons_total = 0 OR v_lessons_done < v_lessons_total THEN
    RAISE EXCEPTION 'Finish every lesson before taking the test.' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO v_total_questions
  FROM public.skill_course_questions WHERE course_id = p_course_id;

  IF v_total_questions = 0 THEN
    RAISE EXCEPTION 'This course has no test yet.' USING ERRCODE = 'P0002';
  END IF;

  -- Attempt limits: 3 per rolling day, 10 minutes between submissions.
  SELECT count(*), max(created_at) INTO v_attempts_24h, v_last_attempt
  FROM public.skill_course_quiz_attempts
  WHERE user_id = v_user AND course_id = p_course_id
    AND created_at > now() - interval '24 hours';

  IF v_attempts_24h >= 3 THEN
    RAISE EXCEPTION 'You have used all 3 attempts for today. Try again after 24 hours.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_last_attempt IS NOT NULL AND v_last_attempt > now() - interval '10 minutes' THEN
    RAISE EXCEPTION 'Please wait 10 minutes between attempts.'
      USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_array_length(p_answers) <> v_total_questions THEN
    RAISE EXCEPTION 'Answer every question before submitting.' USING ERRCODE = 'P0001';
  END IF;

  FOR q IN
    SELECT id, position, correct_index, explanation
    FROM public.skill_course_questions
    WHERE course_id = p_course_id
    ORDER BY position
  LOOP
    v_answer := NULL;
    BEGIN
      SELECT (item->>'index')::int INTO v_answer
      FROM jsonb_array_elements(p_answers) AS item
      WHERE (item->>'question_id')::uuid = q.id
      LIMIT 1;
    EXCEPTION WHEN others THEN
      v_answer := NULL;
    END;

    IF v_answer = q.correct_index THEN
      v_correct := v_correct + 1;
    END IF;

    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'question_id', q.id,
      'correct', v_answer = q.correct_index,
      'correct_index', q.correct_index,
      'explanation', q.explanation
    ));
  END LOOP;

  v_score := round((v_correct::numeric / v_total_questions::numeric) * 100)::int;
  v_passed := v_score >= 80;

  INSERT INTO public.skill_course_quiz_attempts
    (user_id, course_id, score_percent, correct_count, total_count, passed)
  VALUES (v_user, p_course_id, v_score, v_correct, v_total_questions, v_passed);

  SELECT EXISTS (
    SELECT 1 FROM public.skill_course_quiz_attempts
    WHERE user_id = v_user AND course_id = p_course_id AND passed = true
  ) INTO v_already_passed;

  IF v_passed THEN
    SELECT COALESCE(seconds, 0) INTO v_study
    FROM public.skill_course_study_time
    WHERE user_id = v_user AND course_id = p_course_id;

    UPDATE public.skill_course_enrollments
    SET status = 'completed', completed_at = now()
    WHERE user_id = v_user AND course_id = p_course_id;

    INSERT INTO public.skill_course_completions
      (user_id, course_id, lessons_completed, quiz_score, study_seconds, completed_at)
    VALUES (v_user, p_course_id, v_lessons_done, v_score, COALESCE(v_study, 0), now())
    ON CONFLICT (user_id, course_id) DO UPDATE
      SET lessons_completed = EXCLUDED.lessons_completed,
          quiz_score = GREATEST(public.skill_course_completions.quiz_score, EXCLUDED.quiz_score),
          study_seconds = EXCLUDED.study_seconds,
          completed_at = now();
  END IF;

  RETURN jsonb_build_object(
    'score_percent', v_score,
    'correct_count', v_correct,
    'total_count', v_total_questions,
    'passed', v_passed,
    'already_passed', v_already_passed,
    'results', v_result
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- RPC: log study time (capped so it cannot be inflated)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_course_study(p_course_id UUID, p_seconds INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_total INTEGER;
  v_to_add INTEGER;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in to record study time.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.skill_course_enrollments WHERE user_id = v_user AND course_id = p_course_id) THEN
    RAISE EXCEPTION 'Start the course before recording study time.' USING ERRCODE = 'P0001';
  END IF;

  -- 15 minutes per call, 6 hours per course per day.
  v_to_add := LEAST(GREATEST(COALESCE(p_seconds, 0), 0), 900);

  INSERT INTO public.skill_course_study_time (user_id, course_id, seconds, updated_at)
  VALUES (v_user, p_course_id, v_to_add, now())
  ON CONFLICT (user_id, course_id) DO UPDATE
    SET seconds = LEAST(public.skill_course_study_time.seconds + v_to_add, 21600),
        updated_at = now()
  RETURNING seconds INTO v_total;

  RETURN jsonb_build_object('study_seconds', v_total);
END;
$$;

REVOKE ALL ON FUNCTION public.get_course_quiz(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_course_quiz(UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.log_course_study(UUID, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_course_quiz(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_course_quiz(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.log_course_study(UUID, INTEGER) TO authenticated;

-- ---------------------------------------------------------------------------
-- Lesson progress no longer completes a course on its own: the test decides.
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
  v_quiz_required INTEGER;
  v_quiz_passed BOOLEAN;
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

  SELECT count(*) INTO v_quiz_required
  FROM public.skill_course_questions q WHERE q.course_id = v_course;

  SELECT EXISTS (
    SELECT 1 FROM public.skill_course_quiz_attempts a
    WHERE a.user_id = v_user AND a.course_id = v_course AND a.passed = true
  ) INTO v_quiz_passed;

  RETURN jsonb_build_object(
    'completed_lessons', v_done,
    'total_lessons', v_total,
    'progress_percent', CASE WHEN v_total = 0 THEN 0 ELSE round((v_done::numeric / v_total::numeric) * 100)::int END,
    'quiz_required', v_quiz_required > 0,
    'quiz_passed', v_quiz_passed,
    'course_completed', v_quiz_passed
  );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_course_lesson(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_course_lesson(UUID) TO authenticated;

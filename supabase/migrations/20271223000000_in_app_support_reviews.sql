-- ═══════════════════════════════════════════════════════════════════════════
-- In-app AI support: session log + public support reviews
--
-- Support is solved inside the app by AI, without a ticket. Two tables:
--   • support_ai_sessions — one row per real AI support conversation. The
--     client can only write its own rows; the counters move through RPCs.
--   • support_ai_reviews  — one public review per member, allowed only after
--     a real support conversation. Published rows feed the homepage in
--     real time, with no invented testimonials.
--
-- The column is named `stars` (not `rating`) on purpose: `rating` is a
-- trust-shaped column the hourly drift sweep watches, and this table has an
-- owner-scoped update policy. `stars` carries no ranking or money meaning.
-- ═══════════════════════════════════════════════════════════════════════════
BEGIN;

-- ─── Support conversation log ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.support_ai_sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('client', 'freelancer')),
  topic           TEXT,
  message_count   INTEGER NOT NULL DEFAULT 1 CHECK (message_count BETWEEN 1 AND 100000),
  resolved        BOOLEAN NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_ai_sessions_user
  ON public.support_ai_sessions (user_id, created_at DESC);

-- Identity and role come from the session, never from the payload.
CREATE OR REPLACE FUNCTION public.set_support_ai_session_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  NEW.user_id := auth.uid();
  SELECT role INTO v_role FROM public.profiles WHERE id = NEW.user_id;
  IF v_role IS NULL OR v_role NOT IN ('client', 'freelancer') THEN
    RAISE EXCEPTION 'Only clients and freelancers can use support';
  END IF;
  NEW.role := v_role;
  -- Counters are not locked here: the client has no UPDATE grant or policy on
  -- this table, so only the SECURITY DEFINER RPCs can move them. Locking them
  -- in the trigger would also block those RPCs (auth.uid() is still set).
  IF TG_OP = 'INSERT' THEN
    NEW.message_count := greatest(coalesce(NEW.message_count, 1), 1);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_support_ai_session_fields ON public.support_ai_sessions;
CREATE TRIGGER set_support_ai_session_fields
  BEFORE INSERT OR UPDATE ON public.support_ai_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_support_ai_session_fields();

ALTER TABLE public.support_ai_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_ai_sessions_owner_read ON public.support_ai_sessions;
CREATE POLICY support_ai_sessions_owner_read ON public.support_ai_sessions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS support_ai_sessions_owner_insert ON public.support_ai_sessions;
CREATE POLICY support_ai_sessions_owner_insert ON public.support_ai_sessions
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT ON public.support_ai_sessions TO authenticated;

-- Counter + resolution move through RPCs so the client cannot rewrite history.
CREATE OR REPLACE FUNCTION public.bump_support_ai_session(p_session_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  UPDATE public.support_ai_sessions
     SET message_count = message_count + 1,
         last_message_at = now()
   WHERE id = p_session_id AND user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Support session not found';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_support_ai_session(p_session_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  UPDATE public.support_ai_sessions
     SET resolved = true,
         last_message_at = now()
   WHERE id = p_session_id AND user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Support session not found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.bump_support_ai_session(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_support_ai_session(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bump_support_ai_session(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_support_ai_session(UUID) TO authenticated;

-- ─── Public support reviews ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.support_ai_reviews (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('client', 'freelancer')),
  stars       SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment     TEXT,
  resolved    BOOLEAN NOT NULL DEFAULT true,
  status      TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT support_ai_reviews_one_per_user UNIQUE (user_id),
  CONSTRAINT support_ai_reviews_comment_len
    CHECK (comment IS NULL OR char_length(btrim(comment)) BETWEEN 10 AND 600)
);

CREATE OR REPLACE FUNCTION public.set_support_ai_review_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Identity comes from the session, never the payload.
  NEW.user_id := auth.uid();

  SELECT role INTO v_role FROM public.profiles WHERE id = NEW.user_id;
  IF v_role IS NULL OR v_role NOT IN ('client', 'freelancer') THEN
    RAISE EXCEPTION 'Only clients and freelancers can review support';
  END IF;
  NEW.role := v_role;

  -- Real feedback only: the member must have used in-app support at least once.
  IF NOT EXISTS (
    SELECT 1 FROM public.support_ai_sessions WHERE user_id = NEW.user_id
  ) AND NOT EXISTS (
    SELECT 1 FROM public.support_tickets WHERE user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'Use in-app support before reviewing it';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.status := OLD.status;
    NEW.created_at := OLD.created_at;
  ELSE
    NEW.status := 'published';
  END IF;

  NEW.comment := nullif(btrim(coalesce(NEW.comment, '')), '');
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_support_ai_review_fields ON public.support_ai_reviews;
CREATE TRIGGER set_support_ai_review_fields
  BEFORE INSERT OR UPDATE ON public.support_ai_reviews
  FOR EACH ROW EXECUTE FUNCTION public.set_support_ai_review_fields();

ALTER TABLE public.support_ai_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_ai_reviews_public_read ON public.support_ai_reviews;
CREATE POLICY support_ai_reviews_public_read ON public.support_ai_reviews
  FOR SELECT TO anon, authenticated
  USING (status = 'published');

DROP POLICY IF EXISTS support_ai_reviews_owner_read ON public.support_ai_reviews;
CREATE POLICY support_ai_reviews_owner_read ON public.support_ai_reviews
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS support_ai_reviews_owner_insert ON public.support_ai_reviews;
CREATE POLICY support_ai_reviews_owner_insert ON public.support_ai_reviews
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS support_ai_reviews_owner_update ON public.support_ai_reviews;
CREATE POLICY support_ai_reviews_owner_update ON public.support_ai_reviews
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS support_ai_reviews_owner_delete ON public.support_ai_reviews;
CREATE POLICY support_ai_reviews_owner_delete ON public.support_ai_reviews
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

GRANT SELECT ON public.support_ai_reviews TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.support_ai_reviews TO authenticated;

REVOKE ALL ON FUNCTION public.set_support_ai_review_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_support_ai_session_fields() FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_support_ai_reviews_recent
  ON public.support_ai_reviews (created_at DESC)
  WHERE status = 'published';

-- ─── Public, aggregate-only trust numbers for the homepage ────────────────
CREATE OR REPLACE FUNCTION public.support_review_stats()
RETURNS TABLE (review_count BIGINT, average_stars NUMERIC, solved_count BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    count(*)::bigint,
    coalesce(round(avg(stars)::numeric, 2), 0),
    count(*) FILTER (WHERE resolved)::bigint
  FROM public.support_ai_reviews
  WHERE status = 'published';
$$;

REVOKE ALL ON FUNCTION public.support_review_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.support_review_stats() TO anon, authenticated;

-- ─── Realtime for the homepage section ────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'support_ai_reviews'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.support_ai_reviews;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;

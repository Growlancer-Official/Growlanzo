-- ─────────────────────────────────────────────────────────────────────────────
-- Hard platform-wide AI budget.
--
-- Every AI feature already has a PER-USER limit (assistant 30 free / 120 Pro
-- messages a month, 100 client messages a day, writer 5/100 writes a day,
-- matching 60 an hour + 100 a day per client). Nothing capped the TOTAL: a
-- signup wave, a retry loop inside one edge worker, or a leaked key replayed
-- from many accounts could keep spending without ever tripping a per-user
-- limit. That is the "unexpected five-figure invoice" failure mode.
--
-- This adds one atomic, platform-wide counter per UTC day. Every AI request
-- (chat, writer, support reply, matching semantic pass) consumes one slot
-- BEFORE the provider is called. Past the ceiling the callers degrade: the
-- assistant answers "AI is busy, try again shortly", matching silently keeps
-- its deterministic scores, and the writer returns a friendly retry message.
-- Ceiling is an env-tunable (AI_DAILY_REQUEST_BUDGET, default 2000) and can be
-- retuned without a deploy by updating the same default here.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.ai_request_budget (
  day         DATE PRIMARY KEY,
  requests    INTEGER NOT NULL DEFAULT 0,
  blocked     INTEGER NOT NULL DEFAULT 0,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ai_request_budget_requests_non_negative CHECK (requests >= 0),
  CONSTRAINT ai_request_budget_blocked_non_negative CHECK (blocked >= 0)
);

ALTER TABLE public.ai_request_budget ENABLE ROW LEVEL SECURITY;
-- No policies at all: only the SECURITY DEFINER function and the service role
-- (edge functions) may touch this table. Browser roles get nothing.
REVOKE ALL ON TABLE public.ai_request_budget FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.ai_request_budget TO service_role;

COMMENT ON TABLE public.ai_request_budget IS
  'Platform-wide AI request ceiling per UTC day. Written only by consume_ai_request(); browser roles have no access.';

-- One atomic upsert-increment, so concurrent edge isolates cannot lose a count.
CREATE OR REPLACE FUNCTION public.consume_ai_request(p_daily_limit INTEGER DEFAULT 2000)
RETURNS TABLE (allowed BOOLEAN, used INTEGER, daily_limit INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_day   DATE := (now() AT TIME ZONE 'utc')::date;
  v_limit INTEGER := GREATEST(1, COALESCE(p_daily_limit, 2000));
  v_used  INTEGER;
BEGIN
  INSERT INTO public.ai_request_budget (day, requests)
  VALUES (v_day, 1)
  ON CONFLICT (day) DO UPDATE
     SET requests = public.ai_request_budget.requests + 1,
         updated_at = now()
  RETURNING requests INTO v_used;

  IF v_used > v_limit THEN
    UPDATE public.ai_request_budget
       SET blocked = blocked + 1,
           updated_at = now()
     WHERE day = v_day;
    RETURN QUERY SELECT false, v_used, v_limit;
  END IF;

  RETURN QUERY SELECT true, v_used, v_limit;
END;
$function$;

-- Server-only: a browser must never be able to read or burn the platform budget.
REVOKE ALL ON FUNCTION public.consume_ai_request(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_request(INTEGER) TO service_role;

COMMENT ON FUNCTION public.consume_ai_request(INTEGER) IS
  'Atomically consumes one slot from the platform-wide daily AI budget. service_role only.';

-- Assertions ─────────────────────────────────────────────────────────────────
DO $assert$
BEGIN
  IF has_function_privilege('authenticated', 'public.consume_ai_request(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'AI budget RPC is still callable by authenticated users';
  END IF;
  IF has_function_privilege('anon', 'public.consume_ai_request(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'AI budget RPC is callable by anon';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.consume_ai_request(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'AI budget RPC is not callable by service_role';
  END IF;
END
$assert$;

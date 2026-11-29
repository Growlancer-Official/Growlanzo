-- ─────────────────────────────────────────────────────────────────────────────
-- FIX: consume_ai_request() returned TWO rows once the budget was spent.
--
-- The blocked branch did `RETURN QUERY SELECT false, …` and then fell through to
-- the unconditional `RETURN QUERY SELECT true, …` at the end, so a caller got
-- `[{allowed:false},{allowed:true}]`. PostgREST clients that read the first row
-- (including supabase-js `.rpc()` used by the edge functions) saw the right
-- answer, but any caller doing `.limit(1)` with an ORDER BY, or reading the
-- last row, would have been told the budget was fine — a cost guard that can
-- answer "yes" after saying "no" is not a guard. `RETURN;` ends the blocked
-- branch explicitly.
-- ─────────────────────────────────────────────────────────────────────────────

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
    RETURN;  -- exactly one row per call
  END IF;

  RETURN QUERY SELECT true, v_used, v_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.consume_ai_request(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_request(INTEGER) TO service_role;

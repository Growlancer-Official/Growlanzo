-- ============================================================================
-- Contest entry capacity + deadline, enforced in the database.
--
-- Why: `contests.max_submissions` is exposed in the create form ("0 = unlimited")
-- and the public card counts entries, but nothing enforced it. The insert policy
-- only checked `status = 'active'` and `end_date > now()`, so a contest could
-- take unlimited entries past its stated cap, and the count shown to clients was
-- decorative. `submission_count` is also bumped by a trigger, which means the
-- cap has to be checked with the contest row locked to avoid a race where two
-- simultaneous inserts both pass a stale count.
--
-- This is a guard only: it never moves money and never widens access.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_contest_entry_capacity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_status   text;
  v_end      timestamptz;
  v_max      integer;
  v_count    integer;
BEGIN
  -- Lock the contest row so the cap check and the counter trigger cannot race.
  SELECT status, end_date, COALESCE(max_submissions, 0), COALESCE(submission_count, 0)
    INTO v_status, v_end, v_max, v_count
    FROM public.contests
   WHERE id = NEW.contest_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contest not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_status <> 'active' THEN
    RAISE EXCEPTION 'Contest is not accepting entries' USING ERRCODE = 'P0001';
  END IF;

  IF v_end IS NULL OR v_end <= now() THEN
    RAISE EXCEPTION 'Contest deadline has passed' USING ERRCODE = 'P0001';
  END IF;

  IF v_max > 0 AND v_count >= v_max THEN
    RAISE EXCEPTION 'Contest entry limit reached' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_contest_entry_capacity ON public.contest_submissions;
CREATE TRIGGER trg_enforce_contest_entry_capacity
BEFORE INSERT ON public.contest_submissions
FOR EACH ROW
EXECUTE FUNCTION public.enforce_contest_entry_capacity();

-- Only the trigger needs to run this; never expose it as an RPC.
REVOKE ALL ON FUNCTION public.enforce_contest_entry_capacity() FROM PUBLIC, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- The deploy's surface audit failed on 2 anon-reachable "money" functions:
--   trg_email_milestone_released(), trg_email_project_completed()
-- They are TRIGGER functions (RETURNS trigger) that only queue a lifecycle
-- email. Postgres refuses a direct call to a trigger function, so this was not
-- an exploitable path — but anon/authenticated must not hold EXECUTE on any
-- trigger function at all. Trigger execution does NOT check EXECUTE privilege,
-- so revoking it keeps every trigger working and closes the detector finding.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- Revoke from every trigger-returning function in the public schema, not just
-- the two the detector named: the next trigger added inherits the safe posture.
DO $$
DECLARE
  v_fn RECORD;
  v_count integer := 0;
BEGIN
  FOR v_fn IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prorettype = 'trigger'::regtype
  LOOP
    EXECUTE format(
      'REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated',
      v_fn.signature
    );
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'revoked EXECUTE on % trigger function(s)', v_count;
END $$;

-- Assertions: the detector is clean and both email triggers still exist.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.anon_reachable_money_rpc()) THEN
    RAISE EXCEPTION 'anon_reachable_money_rpc() still reports a finding';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_email_milestone_released' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'trg_email_milestone_released trigger is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_email_project_completed' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'trg_email_project_completed trigger is missing';
  END IF;

  IF has_function_privilege('anon', 'public.trg_email_milestone_released()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.trg_email_project_completed()', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon still holds EXECUTE on an email trigger function';
  END IF;
END $$;

COMMIT;

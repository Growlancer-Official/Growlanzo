-- ─────────────────────────────────────────────────────────────────────────────
-- Security scan found 3 email trigger functions still reachable by anon:
--   trg_email_milestone_events(), trg_email_milestone_released(),
--   trg_email_project_completed()
-- Cause: the earlier revoke named only anon and authenticated. A new function
-- starts with EXECUTE granted to PUBLIC, and anon inherits that grant, so the
-- function stayed reachable. Revoke from PUBLIC as well.
-- Trigger execution does not check EXECUTE, so all triggers keep working.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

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

-- Assertions: no trigger function is reachable by anon or authenticated.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prorettype = 'trigger'::regtype
      AND (
        has_function_privilege('anon', p.oid, 'EXECUTE')
        OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
      )
  ) THEN
    RAISE EXCEPTION 'anon or authenticated still holds EXECUTE on a trigger function';
  END IF;
END $$;

COMMIT;

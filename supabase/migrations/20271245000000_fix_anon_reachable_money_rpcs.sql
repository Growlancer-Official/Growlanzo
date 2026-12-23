-- Fix the security drift findings on `anon_reachable_money_rpc`:
--
-- 1. sync_project_status_on_contract_complete() was (re)created without a
--    REVOKE, so it inherited PUBLIC's default EXECUTE grant and anon could
--    call it. Trigger functions never need an EXECUTE grant — PostgreSQL does
--    not check EXECUTE when a trigger fires. Revoke every trigger function
--    from PUBLIC, anon and authenticated (the email trigger functions were
--    already revoked; this keeps the whole class closed).
-- 2. can_view_project() is SECURITY DEFINER and reads `contracts`, so the
--    detector flags it while anon holds EXECUTE. Anon only ever needed the
--    public project rule (status open/completed + visibility public), so give
--    anon a plain RLS policy for that and keep can_view_project for
--    authenticated users only.
-- 3. Close the five stale security_alerts rows after the checks prove the
--    detector is clean.

BEGIN;

-- ── 1. No trigger function is reachable by anon/authenticated ───────────────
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

-- ── 2. Public project reads for anon without the money-table function ───────
ALTER POLICY "Projects visible via can_view_project"
  ON public.projects
  TO authenticated;

DROP POLICY IF EXISTS "Anon can read public projects" ON public.projects;
CREATE POLICY "Anon can read public projects"
  ON public.projects
  FOR SELECT
  TO anon
  USING (status IN ('open', 'completed') AND visibility = 'public');

REVOKE ALL ON FUNCTION public.can_view_project(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_project(uuid) TO authenticated, service_role;

-- ── 3. Assertions: detector is clean and access still works ─────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.anon_reachable_money_rpc()) THEN
    RAISE EXCEPTION 'anon_reachable_money_rpc() still reports a finding';
  END IF;

  IF has_function_privilege('anon', 'public.can_view_project(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon still holds EXECUTE on can_view_project';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.can_view_project(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated lost EXECUTE on can_view_project';
  END IF;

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

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'projects'
      AND policyname = 'Anon can read public projects'
  ) THEN
    RAISE EXCEPTION 'anon public-project policy is missing';
  END IF;
END $$;

-- ── 4. Resolve only the verified findings ───────────────────────────────────
UPDATE public.security_alerts
   SET is_resolved = true,
       resolved_at = now()
 WHERE is_resolved = false
   AND category = 'anon_reachable_money_rpc'
   AND (
     detail LIKE '%can_view_project%'
     OR detail LIKE '%sync_project_status_on_contract_complete%'
     OR detail LIKE '%trg_email_milestone_events%'
     OR detail LIKE '%trg_email_milestone_released%'
     OR detail LIKE '%trg_email_project_completed%'
   );

DO $$
DECLARE
  v_remaining integer;
BEGIN
  SELECT count(*) INTO v_remaining
    FROM public.security_alerts
   WHERE is_resolved = false
     AND category = 'anon_reachable_money_rpc'
     AND (
       detail LIKE '%can_view_project%'
       OR detail LIKE '%sync_project_status_on_contract_complete%'
       OR detail LIKE '%trg_email_milestone_events%'
       OR detail LIKE '%trg_email_milestone_released%'
       OR detail LIKE '%trg_email_project_completed%'
     );
  IF v_remaining > 0 THEN
    RAISE EXCEPTION 'Still % open alert(s) for the verified findings', v_remaining;
  END IF;
END $$;

COMMIT;

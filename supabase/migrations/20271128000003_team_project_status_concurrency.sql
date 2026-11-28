-- 20271128000003_team_project_status_concurrency.sql
--
-- BUG: a Team Project could stay 'in_progress' forever even though all ten
-- seats were filled and every seat's contract had been released.
--
-- `trg_team_project_status_sync` (20271126000000) recomputes the project state
-- from `contracts` after each seat's status change. When the last two seats are
-- released in two overlapping transactions, each one still sees the other's
-- row as not-yet-completed, so neither satisfies `v_pending_contracts = 0` and
-- nothing ever flips the project to 'completed'. Reproduced in the 150-user
-- scale run: team 2 had 10/10 roles filled and 10/10 contracts completed, yet
-- team_projects.status stayed 'in_progress' permanently (teams 1, 3, 4, 5 —
-- released serially — completed correctly).
--
-- Fix:
--   1. Serialise the recomputation per team project with a transaction-scoped
--      advisory lock taken BEFORE the counts are read, so the second
--      transaction counts against the first one's committed rows.
--   2. Reconcile every project that is already stuck in this state.

BEGIN;

CREATE OR REPLACE FUNCTION public.sync_team_project_status_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_pending_contracts integer;
  v_unfilled_roles integer;
BEGIN
  IF NEW.team_project_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Serialise status derivation for THIS team project. Without it, two seat
  -- releases committing at the same time each see the other seat as pending
  -- and the project never reaches 'completed'.
  PERFORM pg_advisory_xact_lock(
    hashtext('team_project_status:' || NEW.team_project_id::text)
  );

  SELECT count(*) INTO v_pending_contracts
    FROM public.contracts
   WHERE team_project_id = NEW.team_project_id
     AND status IS DISTINCT FROM 'completed';

  IF v_pending_contracts = 0 THEN
    SELECT count(*) INTO v_unfilled_roles
      FROM public.team_project_roles
     WHERE team_project_id = NEW.team_project_id
       AND status IS DISTINCT FROM 'filled';

    IF v_unfilled_roles = 0 THEN
      UPDATE public.team_projects
         SET status = 'completed', updated_at = now()
       WHERE id = NEW.team_project_id
         AND status IS DISTINCT FROM 'completed';
      RETURN NEW;
    END IF;
  END IF;

  UPDATE public.team_projects
     SET status = 'in_progress', updated_at = now()
   WHERE id = NEW.team_project_id
     AND status = 'open';

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_team_project_status_fn() FROM PUBLIC, anon, authenticated;

-- Reconcile projects already stranded by the race: every seat hired, every
-- contract completed, project still open/in_progress.
UPDATE public.team_projects tp
   SET status = 'completed', updated_at = now()
 WHERE tp.status IS DISTINCT FROM 'completed'
   AND EXISTS (
     SELECT 1 FROM public.contracts c WHERE c.team_project_id = tp.id
   )
   AND NOT EXISTS (
     SELECT 1 FROM public.contracts c
      WHERE c.team_project_id = tp.id
        AND c.status IS DISTINCT FROM 'completed'
   )
   AND NOT EXISTS (
     SELECT 1 FROM public.team_project_roles r
      WHERE r.team_project_id = tp.id
        AND r.status IS DISTINCT FROM 'filled'
   );

-- Fail-closed guard: the deploy refuses if the lock is missing.
DO $guards$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'sync_team_project_status_fn';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'team status fix failed: sync_team_project_status_fn is missing';
  END IF;
  IF v_def NOT LIKE '%pg_advisory_xact_lock%' THEN
    RAISE EXCEPTION 'team status fix failed: the per-project lock is missing';
  END IF;
END;
$guards$;

NOTIFY pgrst, 'reload schema';

COMMIT;

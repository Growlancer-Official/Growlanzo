-- Keep contract dates complete:
--
-- 1. Releasing escrow marks a contract `completed`, but `contracts.end_date`
--    stayed NULL. The completion trigger now stamps `end_date = CURRENT_DATE`
--    (and fills a missing `start_date`) on every transition to `completed`.
-- 2. Backfill existing rows so completed contracts show a real end date and
--    live contracts never report a null start date.

CREATE OR REPLACE FUNCTION public.sync_project_status_on_contract_complete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
    UPDATE public.contracts
    SET end_date = COALESCE(end_date, CURRENT_DATE),
        start_date = COALESCE(start_date, CURRENT_DATE)
    WHERE id = NEW.id;

    UPDATE public.projects
    SET status = 'completed', updated_at = now()
    WHERE id = NEW.project_id
      AND status NOT IN ('completed', 'cancelled');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_projects_sync_on_contract_complete ON public.contracts;
CREATE TRIGGER trg_projects_sync_on_contract_complete
AFTER UPDATE OF status ON public.contracts
FOR EACH ROW
EXECUTE FUNCTION public.sync_project_status_on_contract_complete();

-- Backfill: completed contracts get the date they were finished.
UPDATE public.contracts
SET end_date = COALESCE(updated_at::date, CURRENT_DATE)
WHERE status = 'completed'
  AND end_date IS NULL;

-- Backfill: no live or completed contract should have a null start date.
UPDATE public.contracts
SET start_date = COALESCE(created_at::date, CURRENT_DATE)
WHERE status IN ('pending', 'active', 'completed')
  AND start_date IS NULL;

-- Existing completed projects get a completion date consistent with the
-- contract change above (projects.updated_at already records the transition).
UPDATE public.projects p
SET updated_at = COALESCE(
  (SELECT c.end_date::timestamptz FROM public.contracts c WHERE c.project_id = p.id ORDER BY c.updated_at DESC LIMIT 1),
  p.updated_at
)
WHERE p.status = 'completed'
  AND EXISTS (SELECT 1 FROM public.contracts c WHERE c.project_id = p.id AND c.status = 'completed');

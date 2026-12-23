-- ============================================================================
-- PUBLIC COMPLETED PROJECTS + SHORTLISTED PROPOSALS
-- ----------------------------------------------------------------------------
-- Visibility rule:
--   open      → public feed, anyone can apply
--   in_progress/active → private (client, contract party, applicant/match only)
--   completed → public read-only proof (only when visibility = 'public')
--   cancelled → private (parties only)
--
-- Public visitors (logged in or not) can read open public projects and
-- completed public projects. Everything else needs a relationship to the
-- project (owner, contract party, applicant, or AI match).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.can_view_project(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    WHERE p.id = p_project_id
      AND (
        p.client_id = auth.uid()
        OR (p.status IN ('open', 'completed') AND p.visibility = 'public')
        OR EXISTS (
          SELECT 1 FROM public.contracts c
          WHERE c.project_id = p.id
            AND (c.client_id = auth.uid() OR c.freelancer_id = auth.uid())
        )
        OR EXISTS (
          SELECT 1 FROM public.proposals pr
          WHERE pr.project_id = p.id
            AND pr.freelancer_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1 FROM public.ai_matches m
          WHERE m.project_id = p.id
            AND m.freelancer_id = auth.uid()
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_view_project(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_view_project(uuid) TO authenticated, anon;

-- Completed showcase query: recent completed public projects.
CREATE INDEX IF NOT EXISTS idx_projects_completed_public
  ON public.projects (updated_at DESC)
  WHERE status = 'completed' AND visibility = 'public';

-- Proposal tracking: clients can shortlist a pending proposal before hiring.
-- The existing "Clients can update proposals on own projects" RLS policy
-- already allows the project owner to change the status.
ALTER TABLE public.proposals DROP CONSTRAINT IF EXISTS proposals_status_check;
ALTER TABLE public.proposals
  ADD CONSTRAINT proposals_status_check
  CHECK (status = ANY (ARRAY[
    'pending'::text,
    'shortlisted'::text,
    'accepted'::text,
    'rejected'::text,
    'withdrawn'::text,
    'hired'::text
  ]));

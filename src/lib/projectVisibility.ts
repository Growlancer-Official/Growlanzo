/**
 * Project visibility and workflow helpers.
 *
 * Visibility rule (keep in sync with `can_view_project` in SQL):
 *   open                 → public feed, anyone can apply
 *   in_progress / active → private to the client, hired freelancer and applicants
 *   completed            → public read-only proof (public visibility only)
 *   cancelled            → private to the parties
 */

export type ProjectStatusLike =
  | 'open'
  | 'in_progress'
  | 'active'
  | 'completed'
  | 'cancelled'
  | string
  | null
  | undefined;

/** Only open projects belong in the public feed. Ongoing work stays private. */
export function isFeedProject(status: ProjectStatusLike): boolean {
  return status === 'open';
}

/** Completed projects are public proof. */
export function isCompletedShowcaseProject(status: ProjectStatusLike): boolean {
  return status === 'completed';
}

/** Ongoing means a contract exists but the work is not finished. */
export function isOngoingProject(status: ProjectStatusLike): boolean {
  return status === 'in_progress' || status === 'active';
}

/** Step index on the project timeline: Posted → In progress → Completed. */
export function projectStepIndex(status: ProjectStatusLike): number {
  if (status === 'completed') return 2;
  if (isOngoingProject(status)) return 1;
  if (status === 'open') return 0;
  return -1;
}

export type ProposalStage = 'sent' | 'shortlisted' | 'hired' | 'closed';

export function getProposalStage(status: string | null | undefined): ProposalStage {
  switch (status) {
    case 'shortlisted':
      return 'shortlisted';
    case 'hired':
    case 'accepted':
      return 'hired';
    case 'rejected':
    case 'withdrawn':
      return 'closed';
    default:
      return 'sent';
  }
}

export function proposalStageLabel(status: string | null | undefined): string {
  switch (status) {
    case 'shortlisted':
      return 'Shortlisted';
    case 'hired':
      return 'Hired';
    case 'accepted':
      return 'Accepted';
    case 'rejected':
      return 'Not selected';
    case 'withdrawn':
      return 'Withdrawn';
    default:
      return 'Sent';
  }
}

export type NextStep = {
  title: string;
  detail: string;
  action: string;
  to: string;
};

/** The one clear action a client should take next on a project. */
export function getClientNextStep(project: {
  id: string;
  status: ProjectStatusLike;
  proposals_count?: number | null;
}): NextStep | null {
  const proposals = Number(project.proposals_count ?? 0);

  if (isFeedProject(project.status)) {
    if (proposals > 0) {
      return {
        title: 'Review proposals',
        detail: `${proposals} freelancer${proposals === 1 ? '' : 's'} sent a proposal. Shortlist and hire the best one.`,
        action: 'Review proposals',
        to: '/client/proposals',
      };
    }
    return {
      title: 'Invite matched freelancers',
      detail: 'No proposals yet. See AI matches and invite the best fit.',
      action: 'See AI matches',
      to: `/client/matches?project_id=${project.id}`,
    };
  }

  if (isOngoingProject(project.status)) {
    return {
      title: 'Manage the work in your workspace',
      detail: 'Fund escrow, track milestones and approve the delivery in one place.',
      action: 'Open workspace',
      to: `/client/workspace?project=${project.id}`,
    };
  }

  if (isCompletedShowcaseProject(project.status)) {
    return {
      title: 'Hire again for the next project',
      detail: 'Post a similar project. The title, budget and skills are filled in for you.',
      action: 'Post similar project',
      to: `/client/post?from=${project.id}`,
    };
  }

  return null;
}

/** The one clear action a freelancer should take next on a project. */
export function getFreelancerNextStep(
  project: { id: string; status: ProjectStatusLike },
  relation: { applied?: boolean; contractId?: string | null; contractStatus?: string | null } = {}
): NextStep | null {
  if (relation.contractId) {
    const done = relation.contractStatus === 'completed';
    return {
      title: done ? 'Work completed' : 'Open your contract',
      detail: done
        ? 'This contract is complete. Add the work to your portfolio.'
        : 'Deliver milestones, chat with the client and track payment in the workspace.',
      action: done ? 'Go to portfolio' : 'Open workspace',
      to: done ? '/dashboard/portfolio' : `/dashboard/workspace?contract=${relation.contractId}`,
    };
  }

  if (isFeedProject(project.status)) {
    if (relation.applied) {
      return {
        title: 'Proposal sent',
        detail: 'You will see an update here when the client shortlists or hires you.',
        action: 'Track my proposal',
        to: '/dashboard/proposals',
      };
    }
    return {
      title: 'Apply to this project',
      detail: 'Send your rate and a short message. The client reviews proposals in real time.',
      action: 'Apply now',
      to: `/dashboard/feed?apply=${project.id}`,
    };
  }

  if (isCompletedShowcaseProject(project.status)) {
    return null;
  }

  return null;
}

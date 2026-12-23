import { describe, expect, it } from 'vitest';
import {
  getClientNextStep,
  getFreelancerNextStep,
  getProposalStage,
  isCompletedShowcaseProject,
  isFeedProject,
  isOngoingProject,
  projectStepIndex,
  proposalStageLabel,
} from '../lib/projectVisibility';

describe('project visibility rules', () => {
  it('keeps only open projects in the public feed', () => {
    expect(isFeedProject('open')).toBe(true);
    expect(isFeedProject('in_progress')).toBe(false);
    expect(isFeedProject('active')).toBe(false);
    expect(isFeedProject('completed')).toBe(false);
    expect(isFeedProject('cancelled')).toBe(false);
  });

  it('treats completed projects as public proof', () => {
    expect(isCompletedShowcaseProject('completed')).toBe(true);
    expect(isCompletedShowcaseProject('in_progress')).toBe(false);
  });

  it('treats in_progress and active as ongoing/private work', () => {
    expect(isOngoingProject('in_progress')).toBe(true);
    expect(isOngoingProject('active')).toBe(true);
    expect(isOngoingProject('open')).toBe(false);
    expect(isOngoingProject('completed')).toBe(false);
  });

  it('maps lifecycle to timeline steps', () => {
    expect(projectStepIndex('open')).toBe(0);
    expect(projectStepIndex('in_progress')).toBe(1);
    expect(projectStepIndex('active')).toBe(1);
    expect(projectStepIndex('completed')).toBe(2);
    expect(projectStepIndex('cancelled')).toBe(-1);
  });
});

describe('proposal tracking stages', () => {
  it('maps proposal statuses to four simple stages', () => {
    expect(getProposalStage('pending')).toBe('sent');
    expect(getProposalStage('shortlisted')).toBe('shortlisted');
    expect(getProposalStage('accepted')).toBe('hired');
    expect(getProposalStage('hired')).toBe('hired');
    expect(getProposalStage('rejected')).toBe('closed');
    expect(getProposalStage('withdrawn')).toBe('closed');
  });

  it('labels statuses in plain words', () => {
    expect(proposalStageLabel('pending')).toBe('Sent');
    expect(proposalStageLabel('shortlisted')).toBe('Shortlisted');
    expect(proposalStageLabel('hired')).toBe('Hired');
    expect(proposalStageLabel('rejected')).toBe('Not selected');
    expect(proposalStageLabel('withdrawn')).toBe('Withdrawn');
  });
});

describe('client next step', () => {
  it('asks for invites when there are no proposals', () => {
    const step = getClientNextStep({ id: 'p1', status: 'open', proposals_count: 0 });
    expect(step?.action).toBe('See AI matches');
    expect(step?.to).toBe('/client/matches?project_id=p1');
  });

  it('asks for proposal review when proposals exist', () => {
    const step = getClientNextStep({ id: 'p1', status: 'open', proposals_count: 3 });
    expect(step?.title).toBe('Review proposals');
    expect(step?.detail).toContain('3 freelancers');
    expect(step?.to).toBe('/client/proposals');
  });

  it('points ongoing work to the workspace', () => {
    const step = getClientNextStep({ id: 'p1', status: 'in_progress' });
    expect(step?.to).toBe('/client/workspace?project=p1');
  });

  it('offers repeat hire for a completed project', () => {
    const step = getClientNextStep({ id: 'p1', status: 'completed' });
    expect(step?.action).toBe('Post similar project');
    expect(step?.to).toBe('/client/post?from=p1');
  });

  it('returns no step for cancelled projects', () => {
    expect(getClientNextStep({ id: 'p1', status: 'cancelled' })).toBeNull();
  });
});

describe('freelancer next step', () => {
  it('asks to apply on an open project', () => {
    const step = getFreelancerNextStep({ id: 'p1', status: 'open' });
    expect(step?.action).toBe('Apply now');
    expect(step?.to).toBe('/dashboard/feed?apply=p1');
  });

  it('shows tracking after applying', () => {
    const step = getFreelancerNextStep({ id: 'p1', status: 'open' }, { applied: true });
    expect(step?.title).toBe('Proposal sent');
    expect(step?.to).toBe('/dashboard/proposals');
  });

  it('opens the contract workspace when hired', () => {
    const step = getFreelancerNextStep(
      { id: 'p1', status: 'in_progress' },
      { contractId: 'c1', contractStatus: 'active' }
    );
    expect(step?.action).toBe('Open workspace');
    expect(step?.to).toBe('/dashboard/workspace?contract=c1');
  });

  it('shows no action for a completed project to a non-hired freelancer', () => {
    expect(getFreelancerNextStep({ id: 'p1', status: 'completed' })).toBeNull();
  });
});

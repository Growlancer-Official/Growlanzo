import { beforeAll, describe, expect, it, vi } from 'vitest';

type TemplateModule = typeof import('../../supabase/functions/_shared/emailTemplates.ts');
let mod: TemplateModule;

beforeAll(async () => {
  // Edge shared modules read Deno.env at import time; stub it for the unit test.
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  mod = await import('../../supabase/functions/_shared/emailTemplates.ts');
});

describe('dedicated reminder email templates', () => {
  it('escrow funding reminder has its own subject, rows and fund link', () => {
    const rendered = mod.renderEmail('escrow_funding_reminder', {
      name: 'Asha Kumar',
      project_title: 'Landing page redesign',
      contract_id: 'contract-1',
      amount: 10000,
    });
    expect(rendered.subject).toContain('Reminder: fund escrow');
    expect(rendered.subject).toContain('Landing page redesign');
    expect(rendered.html).toContain('Fund escrow to start work');
    expect(rendered.html).toContain('Waiting for escrow funding');
    expect(rendered.html).toContain('/client/workspace/contract-1');
    expect(rendered.templateId).toBe('escrow-funding-reminder');
    expect(mod.emailCategory('escrow_funding_reminder')).toBe('Reminders');
  });

  it('milestone due reminder names the milestone, due date and workspace link', () => {
    const rendered = mod.renderEmail('milestone_due_reminder', {
      name: 'Ravi Shah',
      project_title: 'Shop website',
      contract_id: 'contract-2',
      milestone_title: 'Design draft',
      due_date: '2026-12-20',
      amount: 4000,
    });
    expect(rendered.subject).toContain('is past its due date');
    expect(rendered.html).toContain('Design draft');
    expect(rendered.html).toContain('2026-12-20');
    expect(rendered.html).toContain('/dashboard/workspace?contract=contract-2');
    expect(rendered.templateId).toBe('milestone-due-reminder');
    expect(mod.emailCategory('milestone_due_reminder')).toBe('Reminders');
  });

  it('review window reminder shows the closing time and review link', () => {
    const rendered = mod.renderEmail('review_window_reminder', {
      name: 'Asha Kumar',
      project_title: 'Shop website',
      contract_id: 'contract-3',
      milestone_title: 'Final files',
      window_ends: '2026-12-23 09:15 UTC',
      amount: 6000,
    });
    expect(rendered.subject).toContain('review');
    expect(rendered.html).toContain('Review window ends soon');
    expect(rendered.html).toContain('Final files');
    expect(rendered.html).toContain('2026-12-23 09:15 UTC');
    expect(rendered.html).toContain('/client/workspace/contract-3');
    expect(rendered.templateId).toBe('review-window-reminder');
    expect(mod.emailCategory('review_window_reminder')).toBe('Reminders');
  });

  it('escapes user text in reminder templates', () => {
    const rendered = mod.renderEmail('escrow_funding_reminder', {
      name: 'Test',
      project_title: '<script>alert(1)</script>',
      contract_id: 'contract-4',
      amount: 100,
    });
    expect(rendered.html).not.toContain('<script>alert(1)</script>');
    expect(rendered.html).toContain('&lt;script&gt;');
  });
});

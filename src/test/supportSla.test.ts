import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  acknowledgementSla,
  resolutionSla,
  needsSupportAction,
  formatHours,
  ACK_TARGET_HOURS,
  RESOLUTION_TARGET_HOURS,
} from '../lib/supportSla';

const isoAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const isoIn = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

describe('support SLA helpers', () => {
  it('publishes the 1-hour acknowledgement and 24-hour resolution targets', () => {
    expect(ACK_TARGET_HOURS).toBe(1);
    expect(RESOLUTION_TARGET_HOURS).toBe(24);
  });

  it('counts an unacknowledged fresh ticket as on track', () => {
    const sla = acknowledgementSla({ created_at: isoAgo(0.2), status: 'open' });
    expect(sla.state).toBe('on_track');
  });

  it('marks the acknowledgement target overdue after one hour', () => {
    const sla = acknowledgementSla({ created_at: isoAgo(1.5), status: 'open' });
    expect(sla.state).toBe('breached');
  });

  it('treats a first response as acknowledged', () => {
    const sla = acknowledgementSla({
      created_at: isoAgo(3),
      first_response_at: isoAgo(0.5),
      status: 'in_progress',
    });
    expect(sla.state).toBe('met');
  });

  it('uses the stored resolution due time and flags a passed target', () => {
    expect(resolutionSla({ created_at: isoAgo(2), resolution_due_at: isoIn(20), status: 'in_progress' }).state).toBe('on_track');
    expect(resolutionSla({ created_at: isoAgo(25), resolution_due_at: isoAgo(1), status: 'in_progress' }).state).toBe('breached');
    expect(resolutionSla({ created_at: isoAgo(23), resolution_due_at: isoIn(1), status: 'escalated' }).state).toBe('due_soon');
  });

  it('stops the clock on resolved and closed tickets', () => {
    expect(resolutionSla({ created_at: isoAgo(40), status: 'resolved' }).state).toBe('met');
    expect(needsSupportAction('resolved')).toBe(false);
    expect(needsSupportAction('closed')).toBe(false);
    expect(needsSupportAction('awaiting_user')).toBe(true);
  });

  it('formats short durations in minutes and hours', () => {
    expect(formatHours(0.25)).toBe('15 min');
    expect(formatHours(3)).toBe('3 h');
  });
});

describe('enterprise support migration', () => {
  const sql = readFileSync(resolve(__dirname, '../../supabase/migrations/20270416000000_enterprise_support_sla.sql'), 'utf8');

  it('creates the full seven-state workflow', () => {
    for (const status of ['open', 'acknowledged', 'in_progress', 'awaiting_user', 'escalated', 'resolved', 'closed']) {
      expect(sql).toContain(`'${status}'`);
    }
    expect(sql).toMatch(/UPDATE public\.support_tickets SET status = 'in_progress' WHERE status = 'pending'/);
  });

  it('adds a human ticket reference and both SLA clocks', () => {
    expect(sql).toContain('ticket_ref text');
    expect(sql).toContain("interval '1 hour'");
    expect(sql).toContain("interval '24 hours'");
    expect(sql).toContain('idx_support_tickets_ref');
  });

  it('keeps internal notes hidden from the ticket owner', () => {
    expect(sql).toMatch(/Users view ticket messages[\s\S]{0,300}is_internal = false/);
  });

  it('requires confirmation or a written note before resolving', () => {
    expect(sql).toContain("length(btrim(coalesce(NEW.resolution_note, ''))) < 10");
    expect(sql).toContain('NEW.user_confirmed := true');
  });

  it('protects the SLA fields from owner edits and audits changes', () => {
    expect(sql).toContain('support_ticket_events');
    expect(sql).toContain('NEW.assigned_to := OLD.assigned_to');
    expect(sql).toContain('NEW.resolution_due_at := OLD.resolution_due_at');
  });

  it('scans both targets on a schedule and escalates honestly', () => {
    expect(sql).toContain('FUNCTION public.support_sla_scan');
    expect(sql).toContain("'sla_ack_breach'");
    expect(sql).toContain("'sla_resolution_breach'");
    expect(sql).toContain('growlanzo-support-sla-scan');
  });

  it('stores attachments in a private bucket with owner-scoped policies', () => {
    expect(sql).toContain("'support-attachments'");
    expect(sql).toMatch(/'support-attachments',\s*'support-attachments',\s*false/);
    expect(sql).toContain('ticket_attachments');
  });
});

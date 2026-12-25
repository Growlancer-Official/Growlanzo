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
  const sql = readFileSync(resolve(__dirname, '../../supabase/migrations/20271220000000_enterprise_support_sla.sql'), 'utf8');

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

describe('support email intake', () => {
  const fn = readFileSync(resolve(__dirname, '../../supabase/functions/support-email-inbound/index.ts'), 'utf8');
  const config = readFileSync(resolve(__dirname, '../../supabase/config.toml'), 'utf8');

  it('is fail-closed until its shared secret is configured', () => {
    expect(fn).toContain("Deno.env.get('SUPPORT_INBOUND_SECRET')");
    expect(fn).toContain('refusing every request');
    expect(fn).toContain('503');
    expect(fn).toContain('x-support-inbound-secret');
  });

  it('only accepts a reply from the ticket owner', () => {
    expect(fn).toContain("from('profiles_private')");
    expect(fn).toContain('fromEmail !== registered && fromEmail !== onTicket');
  });

  it('deduplicates a retried webhook', () => {
    expect(fn).toContain("'email_received'");
    expect(fn).toContain("detail->>message_id");
  });

  it('is deployed without a Supabase JWT but with its own secret check', () => {
    expect(config).toMatch(/\[functions\.support-email-inbound\]\s*verify_jwt = false/);
  });

  it('accepts the Zoho Mail webhook payload and the URL secret', () => {
    expect(fn).toContain("'fromAddress'");
    expect(fn).toContain("'messageId'");
    expect(fn).toContain("searchParams.get('secret')");
  });

  it('opens a ticket and sends the acknowledgement for a new email', () => {
    expect(fn).toContain('created_ticket: true');
    expect(fn).toContain("event: 'support_ticket_ack'");
    expect(fn).toContain("ignored: 'unknown_sender'");
  });

  it('answers Zoho\'s save handshake (empty payload) with 200 and writes nothing', () => {
    expect(fn).toContain("ignored: 'incomplete_payload'");
    expect(fn).toContain('webhook verification or empty email');
  });

  it('accepts Zapier and Make email payload fields and form-encoded posts', () => {
    // key normalisation: From / from / headers.from, Body Plain / body_plain, Message-ID / message_id
    expect(fn).toContain("key.toLowerCase().replace(/[\\s_-]+/g, '')");
    expect(fn).toContain('fieldMap(body.headers)');
    expect(fn).toContain('fieldMap(body.body)');
    expect(fn).toContain("'body_plain'");
    expect(fn).toContain("'body_html'");
    expect(fn).toContain("'Message-ID'");
    expect(fn).toContain('application/x-www-form-urlencoded');
    // email wrappers used by webhook services
    expect(fn).toContain('payload.email, payload.payload');
  });
});

describe('support email templates', () => {
  const fn = readFileSync(resolve(__dirname, '../../supabase/functions/email-notifications/index.ts'), 'utf8');

  it('uses one branded support layout for every support email', () => {
    expect(fn).toContain('function supportEmailShell(');
    expect(fn).toContain('Growlanzo support desk');
    expect(fn.match(/supportEmailShell\(\{/g)?.length).toBe(3);
  });

  it('states the 1-hour / 24-hour promise in the acknowledgement', () => {
    expect(fn).toContain('1 hour');
    expect(fn).toContain('24 hours');
    expect(fn).toContain('never mark a request resolved without your confirmation or a verified fix');
  });

  it('links the button to the reader\'s own ticket list', () => {
    expect(fn).toContain('async function supportTicketPath(');
    expect(fn).toContain("'/client/support-tickets'");
    expect(fn).toContain("'/dashboard/support-tickets'");
  });

  it('sends support mail from the support identity, not info', () => {
    expect(fn).toMatch(/support_ticket_ack: 'support'/);
    expect(fn).toMatch(/support_reply: 'support'/);
    expect(fn).toMatch(/support_resolved: 'support'/);
  });

  it('promises email replies only when intake is configured', () => {
    expect(fn).toContain("Boolean(Deno.env.get('SUPPORT_INBOUND_SECRET'))");
    expect(fn).toContain('Email replies are recorded once email intake is enabled');
  });

  it('never copies a support reply into email and never asks for secrets', () => {
    expect(fn).toContain('we do not copy support replies into email');
    expect(fn).toContain('Never send a password, an OTP or a payment secret');
  });
});

describe('automatic AI first response', () => {
  const responder = readFileSync(resolve(__dirname, '../../supabase/functions/ai-ticket-responder/index.ts'), 'utf8');
  const inbound = readFileSync(resolve(__dirname, '../../supabase/functions/support-email-inbound/index.ts'), 'utf8');
  const page = readFileSync(resolve(__dirname, '../pages/dashboard/SupportTicketsPage.tsx'), 'utf8');

  it('accepts only a real service-role bearer as an internal caller', () => {
    expect(responder).toContain('const isInternal = !!serviceRoleEnv && bearer.length > 0 && bearer === serviceRoleEnv');
    expect(responder).toContain('if (!isInternal)');
  });

  it('answers a new website ticket without a click', () => {
    expect(page).toContain('const answer = await ticketService.askAI(result.ticket)');
  });

  it('answers new emails and email replies from the AI desk', () => {
    expect(inbound).toContain('ai-ticket-responder');
    expect(inbound).toContain('AI first reply failed');
    expect(inbound).toContain('AI reply failed');
  });

  it('calls the AI desk with the service key as both bearer and apikey', () => {
    const calls = inbound.split('ai-ticket-responder').slice(1);
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const call of calls) {
      const block = call.slice(0, 320);
      expect(block).toContain('Authorization: `Bearer ${serviceKey}`');
      expect(block).toContain('apikey: serviceKey');
      expect(block).not.toContain('SUPABASE_ANON_KEY');
    }
  });

  it('does not promise a human on the first reply', () => {
    const email = readFileSync(resolve(__dirname, '../../supabase/functions/email-notifications/index.ts'), 'utf8');
    expect(email).toContain('Growlanzo AI Support reads your request');
    expect(email).not.toContain('A support agent reviews your request');
  });
});

describe('published support copy', () => {
  const files = ['src/pages/TermsPage.tsx', 'src/pages/PricingPage.tsx', 'src/pages/ProSubscriptionPage.tsx'];
  for (const file of files) {
    it(`${file} states the 1-hour / 24-hour commitment and no retired target`, () => {
      const source = readFileSync(resolve(__dirname, '../..', file), 'utf8');
      expect(source).not.toMatch(/2 business days|12-business-hour|12 business hours/i);
      expect(source).toMatch(/1 hour|1-hour/i);
      expect(source).toMatch(/24 hours?/i);
    });
  }
});

describe('Zoho Mail polling fallback', () => {
  const poller = readFileSync(resolve(__dirname, '../../supabase/functions/support-email-poll/index.ts'), 'utf8');
  const config = readFileSync(resolve(__dirname, '../../supabase/config.toml'), 'utf8');
  const migration = readFileSync(resolve(__dirname, '../../supabase/migrations/20271246000000_support_email_poll.sql'), 'utf8');

  it('feeds unseen Zoho emails into the same inbound webhook path', () => {
    expect(poller).toContain('/functions/v1/support-email-inbound');
    expect(poller).toContain("'x-support-inbound-secret': expectedInbound");
    expect(poller).toContain('support_email_processed');
    expect(poller).toContain('Do not mark processed: a retry can still save this email');
  });

  it('skips our own outbound addresses and never echoes the refresh token', () => {
    expect(poller).toContain('OWN_SENDERS');
    expect(poller).toContain('zoho_error: tokenError');
    expect(poller).not.toMatch(/console\.(log|error)\([^)]*refreshToken/);
  });

  it('fails closed without SUPPORT_INBOUND_SECRET', () => {
    expect(poller).toContain("if (!expectedInbound)");
    expect(poller).toContain('refusing every request');
  });

  it('is public to pg_cron and schedules a 2-minute poll job', () => {
    expect(config).toMatch(/\[functions\.support-email-poll\]\s+verify_jwt = false/);
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS public.support_email_processed');
    expect(migration).toContain("v_jobname text := 'growlanzo-support-email-poll'");
    expect(migration).toContain("'*/2 * * * *'");
    expect(migration).toContain('/functions/v1/support-email-poll');
  });
});

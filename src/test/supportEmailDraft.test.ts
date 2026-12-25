import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { supportMailto, SUPPORT_EMAIL } from '../lib/supportEmail';

const THIS_FILE = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(THIS_FILE), '../..');
const read = (p: string): string => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('prebuilt support email link', () => {
  it('puts the ticket ref in the subject and body', () => {
    const href = supportMailto({ ticketRef: 'GRW-2612-ABCDEF', page: 'Support Center' });
    expect(href.startsWith(`mailto:${SUPPORT_EMAIL}?subject=`)).toBe(true);
    const subject = decodeURIComponent(href.split('subject=')[1].split('&')[0]);
    const body = decodeURIComponent(href.split('body=')[1]);
    expect(subject).toContain('[GRW-2612-ABCDEF]');
    expect(body).toContain('Ticket ID: GRW-2612-ABCDEF');
    expect(body).toContain('What is wrong:');
    expect(body).toContain('Page or screen: Support Center');
    expect(body).toContain('Never include your password, OTP, card number or CVV.');
  });

  it('still gives a useful template without a ticket', () => {
    const href = supportMailto();
    const body = decodeURIComponent(href.split('body=')[1]);
    expect(href.startsWith(`mailto:${SUPPORT_EMAIL}?subject=`)).toBe(true);
    expect(body).not.toContain('Ticket ID:');
    expect(body).toContain('What I expected to happen:');
  });
});

describe('website email support opens a prebuilt ticket', () => {
  const hook = read('src/hooks/useEmailSupport.ts');
  const service = read('src/lib/supportTicketService.ts');
  const inbound = read('supabase/functions/support-email-inbound/index.ts');
  const migration = read('supabase/migrations/20271247000000_support_email_drafts.sql');

  it('creates or reuses a draft then opens the mail app with its ref', () => {
    expect(hook).toContain('ticketService.createEmailDraft');
    expect(hook).toContain('supportMailto({ ticketRef: result.ticket.ticket_ref })');
    expect(hook.indexOf('createEmailDraft')).toBeLessThan(hook.indexOf('window.location.href = supportMailto({ ticketRef'));
    expect(hook).not.toContain("supabase.functions.invoke('email-notifications'");
  });

  it('draft ticket is silent: no ack email, no SLA clocks, no notifications', () => {
    expect(service).toContain('email_draft: true');
    expect(service).toContain("subject: (params.subject ?? 'Support request from Growlanzo')");
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS email_draft boolean NOT NULL DEFAULT false');
    expect(migration).toContain('IF COALESCE(NEW.email_draft, false) THEN');
    expect(migration).toContain('NEW.ack_due_at := NULL;');
    const draftBlock = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.support_ticket_after_insert'));
    const draftReturn = draftBlock.indexOf('RETURN NEW;');
    expect(draftBlock.indexOf("'email_draft'")).toBeLessThan(draftReturn);
    expect(draftBlock.indexOf('support_notify')).toBeGreaterThan(draftReturn);
  });

  it('first email for the draft activates it and starts the clocks before saving', () => {
    expect(inbound).toContain("select('id,user_id,ticket_ref,status,contact_email,subject,email_draft')");
    expect(inbound).toContain('if (ticket.email_draft)');
    expect(inbound).toContain('email_draft: false,');
    const activateAt = inbound.indexOf('if (ticket.email_draft)');
    const insertAt = inbound.indexOf("await db.from('ticket_messages').insert");
    expect(activateAt).toBeGreaterThan(-1);
    expect(activateAt).toBeLessThan(insertAt);
  });

  it('support surfaces use the prebuilt-ticket action', () => {
    for (const file of [
      'src/pages/dashboard/SupportCenterPage.tsx',
      'src/pages/dashboard/SupportTicketsPage.tsx',
      'src/pages/HelpCenterPage.tsx',
      'src/components/SupportHelpCard.tsx',
    ]) {
      expect(read(file), file).toContain('openEmailSupport');
    }
    const tickets = read('src/pages/dashboard/SupportTicketsPage.tsx');
    expect(tickets).toContain("label: 'Email draft'");
    expect(tickets).toContain('This ticket is ready for your email');
    expect(tickets).toContain('Email this ticket');
    expect(tickets).toContain('supportMailto({ ticketRef: ticket.ticket_ref');
  });
});

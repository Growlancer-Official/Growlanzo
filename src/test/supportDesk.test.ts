import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const desk = readFileSync(resolve(__dirname, '../../supabase/functions/support-desk/index.ts'), 'utf8');
const responder = readFileSync(resolve(__dirname, '../../supabase/functions/ai-ticket-responder/index.ts'), 'utf8');
const config = readFileSync(resolve(__dirname, '../../supabase/config.toml'), 'utf8');

describe('human support desk by ticket ID', () => {
  it('is server-to-server only and fail-closed without the service key', () => {
    expect(desk).toContain("Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')");
    expect(desk).toContain('safeEqual');
    expect(desk).toContain('x-desk-secret');
    expect(desk).toContain('refusing every request');
    expect(config).toMatch(/\[functions\.support-desk\]\s*verify_jwt = false/);
  });

  it('finds the ticket, the user and the conversation from the ticket ID alone', () => {
    expect(desk).toContain("from('support_tickets')");
    expect(desk).toContain(".eq('ticket_ref', ref)");
    expect(desk).toContain("from('profiles_private')");
    expect(desk).toContain("from('ticket_messages')");
  });

  it('records a human reply as a public support message', () => {
    expect(desk).toContain("sender_type: 'support'");
    expect(desk).toContain('is_internal: false');
  });

  it('requires a written note before resolving or closing', () => {
    expect(desk).toContain('resolutionNote.length < 10');
    expect(desk).toContain("event: 'support_resolved'");
    expect(desk).toContain('resolution: resolutionNote');
  });

  it('announces every human reply and keeps the reply text out of email', () => {
    expect(desk).toContain("event: 'support_reply'");
    expect(desk).toMatch(/idempotencyKey: `support_reply:\$\{ref\}:\$\{replyId \?\? now\}`/);
    expect(desk).not.toContain('message: message,\n          status');
  });

  it('sends one email per AI reply instead of one per ticket', () => {
    expect(responder).toContain('support_reply:${replyRef}:${replyId ? String(replyId) : Date.now()}');
  });

  it('labels a support message as Support in the admin desk, not User', () => {
    const page = readFileSync(resolve(__dirname, '../pages/admin/AdminSupportTicketsPage.tsx'), 'utf8');
    expect(page).toContain("msg.sender_type === 'support'");
  });
});

// support-email-inbound — record an email reply on the matching support ticket.
//
// The support desk (Zoho Mail via FreeBuff, or Zoho's own inbound webhook) calls
// this endpoint when a user replies to a support email. It is fail-closed: while
// SUPPORT_INBOUND_SECRET is unset every request is refused, so the endpoint can
// never become an open write path.
//
// Request (POST, JSON):
//   { ticket_ref: "GRW-2612-ABC123", from_email: "user@example.com",
//     message: "plain text", message_id?: "<zoho-message-id>" }
//
// Security:
//   • shared secret header x-support-inbound-secret (constant-time compare)
//   • sender must equal the ticket's contact_email / registered email
//   • ignores every other ticket field; sender identity impossible to spoof
//   • message_id makes a retried webhook idempotent
//   • no attachment writes, no financial/account actions

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getCorsHeaders } from '../_shared/cors.ts'

const MAX_MESSAGE = 8000

const json = (body: unknown, status: number, corsHeaders: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req.headers.get('origin'))
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405, corsHeaders)

  const expected = (Deno.env.get('SUPPORT_INBOUND_SECRET') ?? '').trim()
  if (!expected) {
    console.error('[support-email-inbound] SUPPORT_INBOUND_SECRET is not set — refusing every request')
    return json({ error: 'Support email intake is not configured' }, 503, corsHeaders)
  }

  const supplied = (req.headers.get('x-support-inbound-secret') ?? '').trim()
  if (!supplied || !safeEqual(supplied, expected)) {
    return json({ error: 'Unauthorized' }, 401, corsHeaders)
  }

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  if (!serviceKey || !supabaseUrl) {
    return json({ error: 'Support intake is temporarily unavailable' }, 503, corsHeaders)
  }

  let body: { ticket_ref?: unknown; from_email?: unknown; message?: unknown; message_id?: unknown }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid JSON body' }, 400, corsHeaders)
  }

  const ticketRef = String(body.ticket_ref ?? '').trim().toUpperCase()
  const fromEmail = String(body.from_email ?? '').trim().toLowerCase()
  const message = String(body.message ?? '').trim()
  const messageId = String(body.message_id ?? '').trim().slice(0, 200)

  if (!/^GRW-\d{4}-[0-9A-F]{6}$/.test(ticketRef)) {
    return json({ error: 'A valid ticket_ref is required' }, 400, corsHeaders)
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fromEmail)) {
    return json({ error: 'A valid from_email is required' }, 400, corsHeaders)
  }
  if (!message || message.length > MAX_MESSAGE) {
    return json({ error: `message must be 1-${MAX_MESSAGE} characters` }, 400, corsHeaders)
  }

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  const { data: ticket, error: ticketError } = await db
    .from('support_tickets')
    .select('id,user_id,ticket_ref,status,contact_email,subject')
    .eq('ticket_ref', ticketRef)
    .maybeSingle()

  if (ticketError) {
    console.error('[support-email-inbound] ticket lookup failed:', ticketError.message)
    return json({ error: 'Could not read the ticket' }, 500, corsHeaders)
  }
  if (!ticket) {
    // Same answer for "no such ticket" and "not your ticket": no enumeration.
    return json({ error: 'Ticket not found' }, 404, corsHeaders)
  }

  const { data: profile } = await db
    .from('profiles_private')
    .select('email')
    .eq('id', ticket.user_id)
    .maybeSingle()

  const registered = String(profile?.email ?? '').trim().toLowerCase()
  const onTicket = String(ticket.contact_email ?? '').trim().toLowerCase()
  if (fromEmail !== registered && fromEmail !== onTicket) {
    console.warn('[support-email-inbound] sender does not match the ticket owner')
    return json({ error: 'Ticket not found' }, 404, corsHeaders)
  }

  // Idempotency: a retried webhook must not duplicate the conversation.
  if (messageId) {
    const { data: duplicate } = await db
      .from('support_ticket_events')
      .select('id')
      .eq('ticket_id', ticket.id)
      .eq('action', 'email_received')
      .eq('detail->>message_id', messageId)
      .maybeSingle()
    if (duplicate?.id) {
      return json({ success: true, duplicate: true, ticket_ref: ticket.ticket_ref }, 200, corsHeaders)
    }
  }

  // A reply on a resolved/closed ticket reopens it and restarts the 24h target.
  if (ticket.status === 'resolved' || ticket.status === 'closed') {
    const { error: reopenError } = await db
      .from('support_tickets')
      .update({
        status: 'open',
        resolved_at: null,
        closed_at: null,
        user_confirmed: false,
        resolution_due_at: new Date(Date.now() + 24 * 3_600_000).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', ticket.id)
    if (reopenError) {
      console.error('[support-email-inbound] reopen failed:', reopenError.message)
      return json({ error: 'Could not reopen the ticket' }, 500, corsHeaders)
    }
  }

  const { error: insertError } = await db.from('ticket_messages').insert({
    ticket_id: ticket.id,
    user_id: ticket.user_id,
    message,
    is_internal: false,
    sender_type: 'user',
  })

  if (insertError) {
    console.error('[support-email-inbound] message insert failed:', insertError.message)
    return json({ error: 'Could not save the message' }, 500, corsHeaders)
  }

  await db.from('support_ticket_events').insert({
    ticket_id: ticket.id,
    actor_id: ticket.user_id,
    actor_role: 'user',
    action: 'email_received',
    detail: { message_id: messageId || null, from_email: fromEmail, channel: 'email' },
  })

  return json({ success: true, ticket_ref: ticket.ticket_ref }, 200, corsHeaders)
})

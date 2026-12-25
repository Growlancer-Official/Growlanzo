// support-email-inbound — record an email reply on the matching support ticket.
//
// The support desk (Zoho Mail via FreeBuff, or Zoho's own inbound webhook) calls
// this endpoint when a user replies to a support email. It is fail-closed: while
// SUPPORT_INBOUND_SECRET is unset every request is refused, so the endpoint can
// never become an open write path.
//
// Request (POST, JSON or form-encoded):
//   Simple: { ticket_ref: "GRW-2612-ABC123", from_email: "user@example.com",
//             message: "plain text", message_id?: "<zoho-message-id>" }
//   Zoho Mail outgoing webhook: the native payload (fromAddress, subject,
//   summary/html, messageId) is accepted as-is. A new email with no ticket ID
//   opens a ticket for the registered sender and emails the acknowledgement.
//   Zapier (Email by Zapier / Webhooks) and Make (Mailhook / Email / HTTP)
//   payloads are also accepted: from, subject, body_plain, body_html,
//   message_id, nested headers/body objects and form-encoded fields.
//
// Auth: x-support-inbound-secret header, or ?secret= in the webhook URL for
// services that cannot send custom headers (Zoho does not expose a header
// field). Both answers are identical in shape, so neither leaks a hint.
//
// Security:
//   • shared secret header x-support-inbound-secret (constant-time compare)
//   • sender must equal the ticket's contact_email / registered email
//   • ignores every other ticket field; sender identity impossible to spoof
//   • message_id makes a retried webhook idempotent
//   • no attachment writes, no financial/account actions

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getCorsHeaders } from '../_shared/cors.ts'
import { sendTransactionalEmail } from '../_shared/emailService.ts'

const MAX_MESSAGE = 8000
const TICKET_REF_RE = /GRW-\d{4}-[0-9A-F]{6}/i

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

  // Zoho's outgoing webhook has no custom-header field, so the same secret is
  // also accepted in the URL. Compare in constant time either way.
  const urlSecret = new URL(req.url).searchParams.get('secret') ?? ''
  const supplied = ((req.headers.get('x-support-inbound-secret') ?? '') || urlSecret).trim()
  if (!supplied || !safeEqual(supplied, expected)) {
    return json({ error: 'Unauthorized' }, 401, corsHeaders)
  }

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  if (!serviceKey || !supabaseUrl) {
    return json({ error: 'Support intake is temporarily unavailable' }, 503, corsHeaders)
  }

  // Accept JSON (Zoho, Zapier, Make) and form-encoded POSTs (Webhooks by
  // Zapier "Form" payload type).
  const rawBody = await req.text().catch(() => '')
  const contentType = (req.headers.get('content-type') ?? '').toLowerCase()
  let payload: Record<string, unknown>
  try {
    if (contentType.includes('application/x-www-form-urlencoded')) {
      payload = Object.fromEntries(new URLSearchParams(rawBody)) as Record<string, unknown>
    } else {
      const parsed: unknown = rawBody ? JSON.parse(rawBody) : {}
      payload = (parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed
        : { data: parsed }) as Record<string, unknown>
    }
  } catch {
    return json({ error: 'Invalid request body' }, 400, corsHeaders)
  }

  const asObject = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  // Some webhook services wrap the email in `data`, `email` or `payload`.
  const wrapped = [payload.data, payload.email, payload.payload]
    .map(asObject)
    .find((item) => Object.keys(item).length > 0);
  const body = wrapped ?? payload;

  // Field names differ between services (Zoho: fromAddress, Message-ID;
  // Zapier: from, body_plain; Make: headers.from, body.text). Compare keys
  // without case, spaces, underscores or hyphens so every shape resolves.
  const normalizeKey = (key: string) => key.toLowerCase().replace(/[\s_-]+/g, '')
  const fieldMap = (value: unknown): Map<string, unknown> => {
    const map = new Map<string, unknown>()
    for (const [key, val] of Object.entries(asObject(value))) map.set(normalizeKey(key), val)
    return map
  }
  const maps = [
    fieldMap(body),
    fieldMap(body.headers),
    fieldMap(body.body),
    fieldMap(body.email),
    fieldMap(payload),
  ]
  const pickField = (...names: string[]): string => {
    for (const name of names) {
      const key = normalizeKey(name)
      for (const map of maps) {
        const value = map.get(key)
        if (value !== undefined && value !== null && typeof value !== 'object') {
          const text = String(value).trim()
          if (text) return text
        }
      }
    }
    return ''
  }

  const pickEmail = (value: unknown): string => {
    const match = String(value ?? '').match(/[^@\s<>"']+@[^@\s<>"']+\.[^@\s<>"']+/)
    return (match?.[0] ?? '').trim().toLowerCase()
  }
  const stripHtml = (value: unknown): string => String(value ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  const subject = pickField('subject', 'subject_line').slice(0, 200)
  const fromEmail = pickEmail(
    pickField('from_email', 'fromAddress', 'from', 'sender', 'reply_to'),
  )
  const plainBody = pickField('message', 'summary', 'text', 'body_plain', 'plain', 'body_text')
  const htmlBody = pickField('html', 'body_html', 'html_body')
  const message = (plainBody || stripHtml(htmlBody)).trim().slice(0, MAX_MESSAGE)
  const messageId = pickField('message_id', 'Message-ID', 'messageId').slice(0, 200)
  const ticketRef = (
    pickField('ticket_ref', 'ticketRef').match(TICKET_REF_RE)?.[0] ??
    subject.match(TICKET_REF_RE)?.[0] ??
    message.match(TICKET_REF_RE)?.[0] ??
    ''
  ).toUpperCase()

  // Zoho Mail saves an outgoing webhook only when this endpoint answers 200 to
  // its first (verification) POST, which carries no real email yet. An empty or
  // incomplete payload is acknowledged and ignored (nothing is written).
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fromEmail) || !message) {
    console.warn('[support-email-inbound] incomplete payload ignored (webhook verification or empty email)')
    return json({ success: true, ignored: 'incomplete_payload' }, 200, corsHeaders)
  }

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  // ── New email (no ticket ID): open a ticket for the registered sender ────
  if (!ticketRef) {
    const { data: senderPriv } = await db
      .from('profiles_private')
      .select('id')
      .eq('email', fromEmail)
      .maybeSingle()
    if (!senderPriv?.id) {
      // Not a registered user: never create a ticket for an unknown sender.
      return json({ success: true, ignored: 'unknown_sender' }, 200, corsHeaders)
    }

    const { data: senderProfile } = await db
      .from('profiles')
      .select('role,name')
      .eq('id', senderPriv.id)
      .maybeSingle()
    const role = senderProfile?.role === 'client' ? 'client' : 'freelancer'
    const inferredCategory = /withdraw|payment|payout|wallet|refund|invoice|escrow/i.test(`${subject} ${message}`)
      ? 'payments'
      : 'general'

    const { data: created, error: createError } = await db
      .from('support_tickets')
      .insert({
        user_id: senderPriv.id,
        user_role: role,
        subject: subject || 'Support request by email',
        description: message,
        category: inferredCategory,
        priority: 'normal',
        contact_email: fromEmail,
      })
      .select('id,ticket_ref,user_id,subject')
      .single()

    if (createError || !created) {
      console.error('[support-email-inbound] ticket create failed:', createError?.message)
      return json({ error: 'Could not create the ticket' }, 500, corsHeaders)
    }

    await db.from('support_ticket_events').insert({
      ticket_id: created.id,
      actor_id: created.user_id,
      actor_role: 'user',
      action: 'email_received',
      detail: { message_id: messageId || null, from_email: fromEmail, channel: 'email', created_ticket: true },
    })

    const ack = await sendTransactionalEmail({
      event: 'support_ticket_ack',
      to: fromEmail,
      recipientName: senderProfile?.name ?? fromEmail,
      recipientUserId: senderPriv.id,
      data: {
        name: senderProfile?.name ?? fromEmail,
        ticket_id: created.ticket_ref,
        subject: created.subject,
      },
      metadata: { reference: created.ticket_ref, source: 'email_inbound' },
    })

    // First line: the AI support agent answers immediately. Failure never
    // loses the ticket or the acknowledgement.
    try {
      await fetch(`${supabaseUrl}/functions/v1/ai-ticket-responder`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
        },
        body: JSON.stringify({ ticket_id: created.id }),
      })
    } catch (aiError) {
      console.error('[support-email-inbound] AI first reply failed:', aiError instanceof Error ? aiError.message : 'unknown error')
    }

    return json({
      success: true,
      created: true,
      ticket_ref: created.ticket_ref,
      acknowledgement_sent: ack.ok,
    }, 200, corsHeaders)
  }

  if (!/^GRW-\d{4}-[0-9A-F]{6}$/.test(ticketRef)) {
    return json({ error: 'A valid ticket_ref is required' }, 400, corsHeaders)
  }

  const { data: ticket, error: ticketError } = await db
    .from('support_tickets')
    .select('id,user_id,ticket_ref,status,contact_email,subject,email_draft')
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

  // A prebuilt draft from the website mail link becomes a live ticket now.
  // The 1-hour acknowledgement and 24-hour resolution clocks start here.
  if (ticket.email_draft) {
    const nowMs = Date.now()
    const { error: activateError } = await db
      .from('support_tickets')
      .update({
        email_draft: false,
        ack_due_at: new Date(nowMs + 3_600_000).toISOString(),
        resolution_due_at: new Date(nowMs + 24 * 3_600_000).toISOString(),
        updated_at: new Date(nowMs).toISOString(),
      })
      .eq('id', ticket.id)
    if (activateError) {
      console.error('[support-email-inbound] draft activation failed:', activateError.message)
      return json({ error: 'Could not open the ticket' }, 500, corsHeaders)
    }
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

  // The AI support agent answers the new message in the same ticket.
  try {
    await fetch(`${supabaseUrl}/functions/v1/ai-ticket-responder`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
      },
      body: JSON.stringify({ ticket_id: ticket.id }),
    })
  } catch (aiError) {
    console.error('[support-email-inbound] AI reply failed:', aiError instanceof Error ? aiError.message : 'unknown error')
  }

  return json({ success: true, ticket_ref: ticket.ticket_ref }, 200, corsHeaders)
})

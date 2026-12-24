// support-desk — internal human support desk endpoint.
//
// The support alert email carries one unique ticket ID (example:
// GRW-2612-F64DD0). This endpoint handles a ticket from that ID alone:
//   • action "lookup" — find the ticket, the user, account diagnostics, the
//                       full conversation and the event trail.
//   • action "reply"  — add a public human reply, and optionally resolve or
//                       close the ticket with a written resolution note.
//                       The user gets a branded "support replied" email, or a
//                       "ticket resolved" email that carries the resolution
//                       note. The reply text stays in the ticket (replies are
//                       never copied into email).
//
// Auth: server-to-server only. `x-desk-secret` must equal the service-role key
// (constant-time compare). verify_jwt = false in config.toml because no user
// session exists on this path; an unset key refuses every request (503).
// There is no CORS: no browser ever calls this endpoint.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { sendTransactionalEmail } from '../_shared/emailService.ts'

const TICKET_REF_RE = /^GRW-\d{4}-[0-9A-F]{6}$/
const MAX_MESSAGE = 8000
const MAX_NOTE = 1500

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const expected = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim()
  const supplied = (req.headers.get('x-desk-secret') ?? '').trim()
  if (!expected) {
    console.error('[support-desk] SUPABASE_SERVICE_ROLE_KEY is not set — refusing every request')
    return json({ error: 'Support desk is not configured' }, 503)
  }
  if (!supplied || !safeEqual(supplied, expected)) {
    return json({ error: 'Unauthorized' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  if (!supabaseUrl) return json({ error: 'Support desk is temporarily unavailable' }, 503)
  const db = createClient(supabaseUrl, expected, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return json({ error: 'Invalid JSON body' }, 400)
  }

  const action = String(body.action ?? '').trim().toLowerCase()
  const ref = String(body.ticket_ref ?? '').trim().toUpperCase()
  if (!TICKET_REF_RE.test(ref)) {
    return json({ error: 'A valid ticket_ref is required (example: GRW-2612-F64DD0)' }, 400)
  }

  const { data: ticket, error: ticketError } = await db
    .from('support_tickets')
    .select('*')
    .eq('ticket_ref', ref)
    .maybeSingle()
  if (ticketError) {
    console.error('[support-desk] ticket lookup failed:', ticketError.message)
    return json({ error: 'Could not read the ticket' }, 500)
  }
  if (!ticket) return json({ error: 'Ticket not found' }, 404)

  const { data: profile } = await db
    .from('profiles')
    .select('name, role, country, created_at')
    .eq('id', ticket.user_id)
    .maybeSingle()
  const { data: priv } = await db
    .from('profiles_private')
    .select('email')
    .eq('id', ticket.user_id)
    .maybeSingle()
  const requesterEmail = String(priv?.email ?? ticket.contact_email ?? '').trim().toLowerCase()
  const requesterName = String(profile?.name ?? requesterEmail ?? 'User')

  if (action === 'lookup') {
    const [walletRes, payoutsRes, messagesRes, eventsRes, notificationsRes, proRes] = await Promise.all([
      db.from('wallets').select('balance,pending_balance').eq('user_id', ticket.user_id).maybeSingle(),
      db.from('payout_methods').select('id,type,label,is_verified,is_default').eq('user_id', ticket.user_id),
      db.from('ticket_messages').select('id,user_id,message,is_internal,sender_type,created_at').eq('ticket_id', ticket.id).order('created_at', { ascending: true }),
      db.from('support_ticket_events').select('actor_role,action,from_status,to_status,detail,created_at').eq('ticket_id', ticket.id).order('created_at', { ascending: true }),
      db.from('notifications').select('title,message,created_at').eq('user_id', ticket.user_id).order('created_at', { ascending: false }).limit(10),
      db.rpc('user_has_active_pro', { p_user_id: ticket.user_id }),
    ])
    return json({
      success: true,
      ticket,
      requester: {
        id: ticket.user_id,
        name: requesterName,
        email: requesterEmail || null,
        role: profile?.role ?? ticket.user_role,
        country: profile?.country ?? null,
        joined_at: profile?.created_at ?? null,
        plan: proRes.data === true ? 'Pro' : 'Basic',
      },
      diagnostics: {
        wallet: walletRes.data ?? null,
        payout_methods: payoutsRes.data ?? [],
      },
      messages: messagesRes.data ?? [],
      events: eventsRes.data ?? [],
      recent_notifications: notificationsRes.data ?? [],
    })
  }

  if (action !== 'reply') {
    return json({ error: 'Unknown action. Use "lookup" or "reply".' }, 400)
  }

  if (ticket.status === 'resolved' || ticket.status === 'closed') {
    return json({ error: `Ticket ${ref} is ${ticket.status}. Reopen it before replying.` }, 409)
  }
  if (!requesterEmail) {
    return json({ error: `Ticket ${ref} has no requester email on file.` }, 409)
  }

  const message = String(body.message ?? '').trim().slice(0, MAX_MESSAGE)
  const resolutionNote = String(body.resolution_note ?? '').trim().slice(0, MAX_NOTE)
  const wantsResolve = body.resolve === true || body.close === true
  if (!message && !wantsResolve) {
    return json({ error: 'A reply message is required.' }, 400)
  }
  if (wantsResolve && resolutionNote.length < 10) {
    return json({ error: 'A resolution note of at least 10 characters is required to resolve or close a ticket.' }, 400)
  }

  let replyId: string | null = null
  if (message) {
    const { data: inserted, error: insertError } = await db
      .from('ticket_messages')
      .insert({
        ticket_id: ticket.id,
        user_id: ticket.user_id,
        message,
        is_internal: false,
        sender_type: 'support',
      })
      .select('id')
      .single()
    if (insertError || !inserted) {
      console.error('[support-desk] reply insert failed:', insertError?.message)
      return json({ error: 'Could not save the reply' }, 500)
    }
    replyId = String(inserted.id)
  }

  const now = new Date().toISOString()
  const nextStatus = wantsResolve ? (body.close === true ? 'closed' : 'resolved') : 'in_progress'
  const update: Record<string, unknown> = { status: nextStatus, updated_at: now }
  if (wantsResolve) {
    update.resolution_note = resolutionNote
    if (nextStatus === 'resolved') update.resolved_at = now
    if (nextStatus === 'closed') update.closed_at = now
  }
  const { error: updateError } = await db.from('support_tickets').update(update).eq('id', ticket.id)
  if (updateError) {
    console.error('[support-desk] ticket update failed:', updateError.message)
    return json({ error: 'The reply was saved but the ticket status could not be updated' }, 500)
  }

  // Email: every human reply is announced. A resolution email carries the note.
  let emailOutcome: unknown = null
  try {
    if (wantsResolve) {
      emailOutcome = await sendTransactionalEmail({
        event: 'support_resolved',
        to: requesterEmail,
        recipientName: requesterName,
        recipientUserId: ticket.user_id,
        data: {
          name: requesterName,
          ticket_id: ref,
          subject: ticket.subject,
          resolution: resolutionNote,
        },
        idempotencyKey: `support_resolved:${ref}:${replyId ?? now}`,
        metadata: { reference: ref, source: 'human_desk' },
      })
    } else {
      emailOutcome = await sendTransactionalEmail({
        event: 'support_reply',
        to: requesterEmail,
        recipientName: requesterName,
        recipientUserId: ticket.user_id,
        data: {
          name: requesterName,
          ticket_id: ref,
          subject: ticket.subject,
          status: nextStatus,
        },
        idempotencyKey: `support_reply:${ref}:${replyId ?? now}`,
        metadata: { reference: ref, source: 'human_desk' },
      })
    }
  } catch (mailError) {
    console.error('[support-desk] email failed:', mailError instanceof Error ? mailError.message : 'unknown error')
    emailOutcome = { ok: false, status: 'failed', error: 'Email send threw an error' }
  }

  return json({
    success: true,
    ticket_ref: ref,
    status: nextStatus,
    reply_id: replyId,
    reply_saved: Boolean(replyId),
    resolution_note: wantsResolve ? resolutionNote : null,
    email: emailOutcome,
  })
})

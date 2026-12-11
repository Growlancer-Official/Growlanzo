// support-email-poll — free-plan Zoho Mail polling (no outgoing webhook needed).
//
// Runs every 2 minutes via pg_cron → pg_net. Exchanges the Zoho refresh token
// for a short-lived access token, lists recent Inbox messages, and processes
// each one that has not been seen before:
//   • registered sender + no ticket ref  → new ticket + ack email + AI reply
//   • registered sender + ticket ref     → reply on that ticket + AI reply
//   • unknown sender                     → ignored (no ticket, no spam)
//   • our own outbound mail              → skipped
//
// Auth: CRON_SECRET (env or cron_settings) OR SUPPORT_INBOUND_SECRET (env) OR
// ?secret= in the URL. Fail-closed when no secret is configured.
//
// Security: secrets are never logged or returned in responses.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getCorsHeaders } from '../_shared/cors.ts'
import { sendTransactionalEmail } from '../_shared/emailService.ts'

const MAX_MESSAGE = 8000
const TICKET_REF_RE = /GRW-\d{4}-[0-9A-F]{6}/i
const POLL_LIMIT = 25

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

function pickEmail(value: unknown): string {
  const match = String(value ?? '').match(/[^@\s<>"']+@[^@\s<>"']+\.[^@\s<>"']+/)
  return (match?.[0] ?? '').trim().toLowerCase()
}

function stripHtml(value: unknown): string {
  return String(value ?? '')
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
}

function regionBaseUrl(region: string): { accounts: string; mail: string } {
  const r = (region || 'com').trim().toLowerCase()
  const map: Record<string, { accounts: string; mail: string }> = {
    com: { accounts: 'https://accounts.zoho.com', mail: 'https://mail.zoho.com' },
    us: { accounts: 'https://accounts.zoho.com', mail: 'https://mail.zoho.com' },
    in: { accounts: 'https://accounts.zoho.in', mail: 'https://mail.zoho.in' },
    eu: { accounts: 'https://accounts.zoho.eu', mail: 'https://mail.zoho.eu' },
    'com.au': { accounts: 'https://accounts.zoho.com.au', mail: 'https://mail.zoho.com.au' },
    au: { accounts: 'https://accounts.zoho.com.au', mail: 'https://mail.zoho.com.au' },
    jp: { accounts: 'https://accounts.zoho.jp', mail: 'https://mail.zoho.jp' },
    ca: { accounts: 'https://accounts.zoho.ca', mail: 'https://mail.zoho.ca' },
  }
  return map[r] || map.com
}

interface TokenResult {
  token: string | null
  /** Zoho's own error code (e.g. invalid_client). Never contains a secret. */
  error: string | null
}

async function refreshZohoToken(
  clientId: string,
  clientSecret: string,
  refreshToken: string,
  region: string,
): Promise<TokenResult> {
  const base = regionBaseUrl(region).accounts
  try {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    })
    const resp = await fetch(`${base}/oauth/v2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    })
    const text = await resp.text()
    let data: Record<string, unknown> | null = null
    try {
      data = JSON.parse(text) as Record<string, unknown>
    } catch {
      data = null
    }
    if (typeof data?.access_token === 'string' && data.access_token) {
      return { token: data.access_token, error: null }
    }
    // Zoho answers 200 with {error:"invalid_client"} for a data-centre or
    // client mismatch, so the status alone does not explain the failure.
    const code = typeof data?.error === 'string' ? data.error : `http_${resp.status}`
    console.error('[support-email-poll] token refresh failed:', code)
    return { token: null, error: code }
  } catch (e) {
    const message = e instanceof Error ? e.message : 'unknown'
    console.error('[support-email-poll] token refresh error:', message)
    return { token: null, error: 'network_error' }
  }
}

/**
 * On a token failure, ask every Zoho data centre the same question. A token
 * issued in one DC is rejected by the others with `invalid_code`, so this tells
 * us whether the stored ZOHO_REGION is wrong. Returns status labels only — never
 * a secret or a token.
 */
async function probeZohoRegions(
  clientId: string,
  clientSecret: string,
  refreshToken: string,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const region of ['in', 'com', 'eu', 'com.au', 'jp', 'ca']) {
    try {
      const resp = await fetch(`${regionBaseUrl(region).accounts}/oauth/v2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
        }).toString(),
      })
      const text = await resp.text()
      let data: Record<string, unknown> | null = null
      try {
        data = JSON.parse(text) as Record<string, unknown>
      } catch {
        data = null
      }
      out[region] = typeof data?.access_token === 'string' && data.access_token
        ? 'ok'
        : typeof data?.error === 'string'
          ? data.error
          : `http_${resp.status}`
    } catch {
      out[region] = 'network_error'
    }
  }
  return out
}

interface ZohoMessage {
  messageId?: string
  messageIdStr?: string
  folderId?: string
  fromAddress?: string
  subject?: string
  summary?: string
  htmlContent?: string
  textContent?: string
  receivedTime?: string | number
  toAddress?: string
  threadId?: string
  ccAddress?: string
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req.headers.get('origin'))
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!serviceKey || !supabaseUrl) {
    return json({ error: 'Support intake is temporarily unavailable' }, 503, corsHeaders)
  }

  // ── Auth: accept CRON_SECRET / SUPPORT_INBOUND_SECRET / ?secret= ──────────
  const expectedInbound = (Deno.env.get('SUPPORT_INBOUND_SECRET') ?? '').trim()
  const expectedCron = (Deno.env.get('CRON_SECRET') ?? '').trim()

  const urlSecret = new URL(req.url).searchParams.get('secret') ?? ''
  const authHeader = req.headers.get('Authorization') ?? ''
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''

  let authorized = false
  // Check against edge-function secrets.
  if (bearer && expectedCron && safeEqual(bearer, expectedCron)) authorized = true
  if (bearer && expectedInbound && safeEqual(bearer, expectedInbound)) authorized = true
  if (urlSecret && expectedInbound && safeEqual(urlSecret.trim(), expectedInbound)) authorized = true

  // Also check cron_settings.cron_secret from the database.
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  if (!authorized && bearer) {
    try {
      const { data: cs } = await db.from('cron_settings').select('value').eq('key', 'cron_secret').maybeSingle()
      const dbSecret = String(cs?.value ?? '').trim()
      if (dbSecret && safeEqual(bearer, dbSecret)) authorized = true
    } catch {
      // ignore — fail closed
    }
  }

  if (!authorized) {
    return json({ error: 'Unauthorized' }, 401, corsHeaders)
  }

  // ── Zoho OAuth: exchange refresh token for access token ───────────────────
  const clientId = (Deno.env.get('ZOHO_CLIENT_ID') ?? '').trim()
  const clientSecret = (Deno.env.get('ZOHO_CLIENT_SECRET') ?? '').trim()
  // Strip whitespace and accidental JSON quotes from a dashboard paste.
  const refreshToken = (Deno.env.get('ZOHO_REFRESH_TOKEN') ?? '')
    .trim()
    .replace(/^["']+/, '')
    .replace(/["']+$/, '')
  const region = (Deno.env.get('ZOHO_REGION') ?? 'in').trim()
  const accountId = (Deno.env.get('ZOHO_ACCOUNT_ID') ?? '').trim()
  const folderId = (Deno.env.get('ZOHO_INBOX_FOLDER_ID') ?? '').trim()

  if (!clientId || !clientSecret || !refreshToken) {
    console.error('[support-email-poll] Zoho OAuth credentials are not configured')
    return json({ error: 'Zoho credentials not configured' }, 503, corsHeaders)
  }
  if (!accountId || !folderId) {
    console.error('[support-email-poll] ZOHO_ACCOUNT_ID or ZOHO_INBOX_FOLDER_ID is not set')
    return json({ error: 'Zoho account/folder not configured' }, 503, corsHeaders)
  }

  const { token: accessToken, error: tokenError } = await refreshZohoToken(
    clientId,
    clientSecret,
    refreshToken,
    region,
  )
  if (!accessToken) {
    const regionProbe = await probeZohoRegions(clientId, clientSecret, refreshToken)
    console.error('[support-email-poll] region probe:', JSON.stringify(regionProbe))
    return json(
      {
        error: 'Could not obtain Zoho access token',
        zoho_error: tokenError,
        // Shape only: enough to spot a wrong paste, never the value itself.
        token_shape: {
          len: refreshToken.length,
          has_space: /\s/.test(refreshToken),
          has_quote: /["']/.test(refreshToken),
          looks_like_zoho: /^1000\.[0-9a-f]+\.[0-9a-f]+$/i.test(refreshToken),
        },
        region_probe: regionProbe,
      },
      502,
      corsHeaders,
    )
  }

  // ── List recent Inbox messages ────────────────────────────────────────────
  const mailBase = regionBaseUrl(region).mail
  let messages: ZohoMessage[] = []
  try {
    const listUrl = `${mailBase}/api/accounts/${accountId}/folders/${folderId}/messages?limit=${POLL_LIMIT}`
    const resp = await fetch(listUrl, {
      headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
    })
    if (!resp.ok) {
      console.error('[support-email-poll] list messages failed:', resp.status)
      return json({ error: 'Could not list Zoho messages' }, 502, corsHeaders)
    }
    const data = await resp.json()
    const raw = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : []
    messages = raw as ZohoMessage[]
  } catch (e) {
    console.error('[support-email-poll] list messages error:', e instanceof Error ? e.message : 'unknown')
    return json({ error: 'Could not list Zoho messages' }, 502, corsHeaders)
  }

  // ── Process each message ──────────────────────────────────────────────────
  const results: { messageId: string; action: string; ticket_ref?: string }[] = []
  const supportSender = 'support@growlanzo.com'

  for (const msg of messages) {
    const messageId = String(msg.messageId ?? msg.messageIdStr ?? '').trim()
    if (!messageId) continue

    // Skip our own outbound emails (they land in Inbox as copies sometimes).
    const fromEmail = pickEmail(msg.fromAddress)
    if (fromEmail === supportSender) {
      // Mark as processed so we never re-check.
      await db.from('support_email_processed').upsert(
        { message_id: messageId, action: 'skipped_own_sender', from_email: fromEmail },
        { onConflict: 'message_id' },
      )
      results.push({ messageId, action: 'skipped_own_sender' })
      continue
    }

    // Dedup: skip already-processed messages.
    const { data: existing } = await db
      .from('support_email_processed')
      .select('id')
      .eq('message_id', messageId)
      .maybeSingle()
    if (existing?.id) {
      results.push({ messageId, action: 'already_processed' })
      continue
    }

    const subject = String(msg.subject ?? '').trim().slice(0, 200)
    const summary = String(msg.summary ?? msg.textContent ?? '').trim()
    const message = (summary ? stripHtml(summary) : '').slice(0, MAX_MESSAGE) ||
      String(msg.htmlContent ? stripHtml(msg.htmlContent) : '').slice(0, MAX_MESSAGE)

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fromEmail)) {
      await db.from('support_email_processed').insert({
        message_id: messageId,
        action: 'skipped_no_sender',
        from_email: fromEmail || null,
      })
      results.push({ messageId, action: 'skipped_no_sender' })
      continue
    }

    if (!message) {
      await db.from('support_email_processed').insert({
        message_id: messageId,
        action: 'skipped_empty',
        from_email: fromEmail,
      })
      results.push({ messageId, action: 'skipped_empty' })
      continue
    }

    // Registered sender check.
    const { data: senderPriv } = await db
      .from('profiles_private')
      .select('id')
      .eq('email', fromEmail)
      .maybeSingle()
    if (!senderPriv?.id) {
      await db.from('support_email_processed').insert({
        message_id: messageId,
        action: 'ignored_unknown_sender',
        from_email: fromEmail,
      })
      results.push({ messageId, action: 'ignored_unknown_sender' })
      continue
    }

    const { data: senderProfile } = await db
      .from('profiles')
      .select('role,name')
      .eq('id', senderPriv.id)
      .maybeSingle()
    const role = senderProfile?.role === 'client' ? 'client' : 'freelancer'

    const ticketRef = (
      subject.match(TICKET_REF_RE)?.[0] ??
      message.match(TICKET_REF_RE)?.[0] ??
      ''
    ).toUpperCase()

    // ── New email (no ticket ref): open a ticket ────────────────────────────
    if (!ticketRef) {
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
        console.error('[support-email-poll] ticket create failed:', createError?.message)
        results.push({ messageId, action: 'error_create_ticket' })
        continue
      }

      await db.from('support_ticket_events').insert({
        ticket_id: created.id,
        actor_id: created.user_id,
        actor_role: 'user',
        action: 'email_received',
        detail: { message_id: messageId, from_email: fromEmail, channel: 'email', created_ticket: true, source: 'poll' },
      })

      await sendTransactionalEmail({
        event: 'support_ticket_ack',
        to: fromEmail,
        recipientName: senderProfile?.name ?? fromEmail,
        recipientUserId: senderPriv.id,
        data: {
          name: senderProfile?.name ?? fromEmail,
          ticket_id: created.ticket_ref,
          subject: created.subject,
        },
        metadata: { reference: created.ticket_ref, source: 'email_poll' },
      })

      // AI first reply (best effort).
      try {
        await fetch(`${supabaseUrl}/functions/v1/ai-ticket-responder`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${serviceKey}`,
            apikey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
          },
          body: JSON.stringify({ ticket_id: created.id }),
        })
      } catch (aiError) {
        console.error('[support-email-poll] AI first reply failed:', aiError instanceof Error ? aiError.message : 'unknown')
      }

      await db.from('support_email_processed').insert({
        message_id: messageId,
        ticket_ref: created.ticket_ref,
        from_email: fromEmail,
        action: 'created_ticket',
      })
      results.push({ messageId, action: 'created_ticket', ticket_ref: created.ticket_ref })
      continue
    }

    // ── Reply on existing ticket ────────────────────────────────────────────
    if (!/^GRW-\d{4}-[0-9A-F]{6}$/.test(ticketRef)) {
      await db.from('support_email_processed').insert({
        message_id: messageId,
        action: 'skipped_invalid_ref',
        from_email: fromEmail,
      })
      results.push({ messageId, action: 'skipped_invalid_ref' })
      continue
    }

    const { data: ticket } = await db
      .from('support_tickets')
      .select('id,user_id,ticket_ref,status,contact_email,subject')
      .eq('ticket_ref', ticketRef)
      .maybeSingle()

    if (!ticket) {
      await db.from('support_email_processed').insert({
        message_id: messageId,
        action: 'skipped_ticket_not_found',
        from_email: fromEmail,
      })
      results.push({ messageId, action: 'skipped_ticket_not_found' })
      continue
    }

    const { data: profile } = await db
      .from('profiles_private')
      .select('email')
      .eq('id', ticket.user_id)
      .maybeSingle()

    const registered = String(profile?.email ?? '').trim().toLowerCase()
    const onTicket = String(ticket.contact_email ?? '').trim().toLowerCase()
    if (fromEmail !== registered && fromEmail !== onTicket) {
      await db.from('support_email_processed').insert({
        message_id: messageId,
        action: 'skipped_sender_mismatch',
        from_email: fromEmail,
      })
      results.push({ messageId, action: 'skipped_sender_mismatch' })
      continue
    }

    // Idempotency check.
    const { data: duplicate } = await db
      .from('support_ticket_events')
      .select('id')
      .eq('ticket_id', ticket.id)
      .eq('action', 'email_received')
      .eq('detail->>message_id', messageId)
      .maybeSingle()
    if (duplicate?.id) {
      await db.from('support_email_processed').insert({
        message_id: messageId,
        ticket_ref: ticket.ticket_ref,
        from_email: fromEmail,
        action: 'duplicate',
      })
      results.push({ messageId, action: 'duplicate', ticket_ref: ticket.ticket_ref })
      continue
    }

    // Reopen if resolved/closed.
    if (ticket.status === 'resolved' || ticket.status === 'closed') {
      await db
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
    }

    await db.from('ticket_messages').insert({
      ticket_id: ticket.id,
      user_id: ticket.user_id,
      message,
      is_internal: false,
      sender_type: 'user',
    })

    await db.from('support_ticket_events').insert({
      ticket_id: ticket.id,
      actor_id: ticket.user_id,
      actor_role: 'user',
      action: 'email_received',
      detail: { message_id: messageId, from_email: fromEmail, channel: 'email', source: 'poll' },
    })

    try {
      await fetch(`${supabaseUrl}/functions/v1/ai-ticket-responder`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${serviceKey}`,
          apikey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
        },
        body: JSON.stringify({ ticket_id: ticket.id }),
      })
    } catch (aiError) {
      console.error('[support-email-poll] AI reply failed:', aiError instanceof Error ? aiError.message : 'unknown')
    }

    await db.from('support_email_processed').insert({
      message_id: messageId,
      ticket_ref: ticket.ticket_ref,
      from_email: fromEmail,
      action: 'replied',
    })
    results.push({ messageId, action: 'replied', ticket_ref: ticket.ticket_ref })
  }

  return json({
    success: true,
    polled: messages.length,
    processed: results.length,
    results,
  }, 200, corsHeaders)
})

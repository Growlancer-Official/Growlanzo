// support-email-poll — poll Zoho Mail and feed support-email-inbound.
//
// Zoho Mail's Free plan has no inbox forwarding, IMAP or outgoing webhooks.
// The Mail REST API still works, so pg_cron calls this function every 2
// minutes. It exchanges ZOHO_REFRESH_TOKEN for an access token, lists recent
// Inbox messages and posts each unseen email to support-email-inbound, which
// owns all ticket logic (new ticket, ack, AI reply, owner alert, reopen,
// owner-only reply checks). One code path for webhook and polling.
//
// Auth: CRON_SECRET or SUPPORT_INBOUND_SECRET (header or ?secret=) or
// cron_settings.cron_secret. Fail-closed when SUPPORT_INBOUND_SECRET is unset.
// Secrets and tokens are never logged or returned.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const POLL_LIMIT = 25
const TICKET_REF_RE = /GRW-\d{4}-[0-9A-F]{6}/i
const OWN_SENDERS = new Set([
  'support@growlanzo.com',
  'info@growlanzo.com',
  'hello@growlanzo.com',
  'security@growlanzo.com',
  'partnership@growlanzo.com',
])

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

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
    const resp = await fetch(`${base}/oauth/v2/token`, {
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
    if (typeof data?.access_token === 'string' && data.access_token) {
      return { token: data.access_token, error: null }
    }
    const code = typeof data?.error === 'string' ? data.error : `http_${resp.status}`
    console.error('[support-email-poll] token refresh failed:', code)
    return { token: null, error: code }
  } catch (e) {
    console.error('[support-email-poll] token refresh error:', e instanceof Error ? e.message : 'unknown')
    return { token: null, error: 'network_error' }
  }
}

interface ZohoMessage {
  messageId?: string
  messageIdStr?: string
  fromAddress?: string
  sender?: string
  subject?: string
  summary?: string
  htmlContent?: string
  textContent?: string
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!serviceKey || !supabaseUrl) return json({ error: 'Support intake is temporarily unavailable' }, 503)

  const expectedInbound = (Deno.env.get('SUPPORT_INBOUND_SECRET') ?? '').trim()
  const expectedCron = (Deno.env.get('CRON_SECRET') ?? '').trim()
  if (!expectedInbound) {
    console.error('[support-email-poll] SUPPORT_INBOUND_SECRET is not set — refusing every request')
    return json({ error: 'Support email intake is not configured' }, 503)
  }

  const urlSecret = new URL(req.url).searchParams.get('secret') ?? ''
  const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  let authorized =
    (!!bearer && !!expectedCron && safeEqual(bearer, expectedCron)) ||
    (!!bearer && safeEqual(bearer, expectedInbound)) ||
    (!!urlSecret && safeEqual(urlSecret.trim(), expectedInbound))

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
  if (!authorized) return json({ error: 'Unauthorized' }, 401)

  const clientId = (Deno.env.get('ZOHO_CLIENT_ID') ?? '').trim()
  const clientSecret = (Deno.env.get('ZOHO_CLIENT_SECRET') ?? '').trim()
  const refreshToken = (Deno.env.get('ZOHO_REFRESH_TOKEN') ?? '')
    .trim()
    .replace(/^["']+/, '')
    .replace(/["']+$/, '')
  const region = (Deno.env.get('ZOHO_REGION') ?? 'in').trim()
  const accountId = (Deno.env.get('ZOHO_ACCOUNT_ID') ?? '').trim()
  const folderId = (Deno.env.get('ZOHO_INBOX_FOLDER_ID') ?? '').trim()
  if (!clientId || !clientSecret || !refreshToken) {
    console.error('[support-email-poll] Zoho OAuth credentials are not configured')
    return json({ error: 'Zoho credentials not configured' }, 503)
  }
  if (!accountId || !folderId) {
    console.error('[support-email-poll] ZOHO_ACCOUNT_ID or ZOHO_INBOX_FOLDER_ID is not set')
    return json({ error: 'Zoho account/folder not configured' }, 503)
  }

  const { token: accessToken, error: tokenError } = await refreshZohoToken(
    clientId,
    clientSecret,
    refreshToken,
    region,
  )
  if (!accessToken) {
    // Shape only — never the value. Owner can spot a wrong paste from this.
    return json(
      {
        error: 'Could not obtain Zoho access token',
        zoho_error: tokenError,
        token_shape: {
          len: refreshToken.length,
          has_space: /\s/.test(refreshToken),
          has_quote: /["']/.test(refreshToken),
          looks_like_zoho: /^1000\.[0-9a-f]+\.[0-9a-f]+$/i.test(refreshToken),
        },
      },
      502,
    )
  }

  const mailBase = regionBaseUrl(region).mail
  let messages: ZohoMessage[] = []
  try {
    const resp = await fetch(
      `${mailBase}/api/accounts/${accountId}/folders/${folderId}/messages?limit=${POLL_LIMIT}`,
      { headers: { Authorization: `Zoho-oauthtoken ${accessToken}` } },
    )
    if (!resp.ok) {
      console.error('[support-email-poll] list messages failed:', resp.status)
      return json({ error: 'Could not list Zoho messages' }, 502)
    }
    const data = await resp.json()
    const raw = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : []
    messages = raw as ZohoMessage[]
  } catch (e) {
    console.error('[support-email-poll] list messages error:', e instanceof Error ? e.message : 'unknown')
    return json({ error: 'Could not list Zoho messages' }, 502)
  }

  const inboundUrl = `${supabaseUrl}/functions/v1/support-email-inbound`
  const results: Array<Record<string, unknown>> = []

  for (const msg of messages) {
    const messageId = String(msg.messageId ?? msg.messageIdStr ?? '').trim()
    if (!messageId) continue

    const { data: existing } = await db
      .from('support_email_processed')
      .select('id')
      .eq('message_id', messageId)
      .maybeSingle()
    if (existing?.id) continue

    const fromEmail = pickEmail(msg.fromAddress ?? msg.sender ?? '')
    const subject = String(msg.subject ?? '').trim().slice(0, 200)
    const summary = String(msg.summary ?? msg.textContent ?? '').trim()
    const message = (summary ? stripHtml(summary) : stripHtml(msg.htmlContent)).slice(0, 8000)

    const markProcessed = async (action: string, ticketRef?: string | null) => {
      await db.from('support_email_processed').upsert(
        { message_id: messageId, ticket_ref: ticketRef ?? null, from_email: fromEmail || null, action },
        { onConflict: 'message_id' },
      )
    }

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fromEmail) || OWN_SENDERS.has(fromEmail)) {
      const action = fromEmail ? 'skipped_own_sender' : 'skipped_no_sender'
      await markProcessed(action)
      results.push({ messageId, action })
      continue
    }
    if (!message) {
      await markProcessed('skipped_empty')
      results.push({ messageId, action: 'skipped_empty' })
      continue
    }

    const ticketRef =
      subject.match(TICKET_REF_RE)?.[0] ??
      message.match(TICKET_REF_RE)?.[0] ??
      undefined

    let inboundStatus = 0
    let inboundBody: Record<string, unknown> = {}
    try {
      const resp = await fetch(inboundUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-support-inbound-secret': expectedInbound,
        },
        body: JSON.stringify({
          from_email: fromEmail,
          subject,
          message,
          message_id: messageId,
          ...(ticketRef ? { ticket_ref: ticketRef } : {}),
        }),
      })
      inboundStatus = resp.status
      inboundBody = (await resp.json().catch(() => ({}))) as Record<string, unknown>
    } catch (e) {
      console.error('[support-email-poll] inbound call failed:', e instanceof Error ? e.message : 'unknown')
      results.push({ messageId, action: 'error_inbound_unreachable' })
      continue
    }

    if (inboundStatus < 200 || inboundStatus >= 300) {
      // Do not mark processed: a retry can still save this email.
      results.push({ messageId, action: 'error_inbound', status: inboundStatus })
      continue
    }

    const ticketRefOut = typeof inboundBody.ticket_ref === 'string' ? inboundBody.ticket_ref : null
    const action = inboundBody.created
      ? 'created_ticket'
      : inboundBody.duplicate
        ? 'duplicate'
        : typeof inboundBody.ignored === 'string'
          ? `ignored_${inboundBody.ignored}`
          : 'replied'
    await markProcessed(action, ticketRefOut)
    results.push({ messageId, action, ...(ticketRefOut ? { ticket_ref: ticketRefOut } : {}) })
  }

  return json({ success: true, checked: messages.length, processed: results.length, results })
})

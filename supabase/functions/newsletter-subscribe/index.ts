// Newsletter Subscribe Edge Function
// Handles newsletter subscriptions with:
//   1) DB insert of subscriber
//   2) Welcome email
//   3) Newsletter contact record

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { sendEmail } from '../_shared/brevo.ts'
import { brandedEmailHtml } from '../_shared/emailTemplates.ts'
import { getCorsHeaders } from '../_shared/cors.ts'
import { SITE_URL } from '../_shared/site.ts'

// Transactional email via Brevo (shared helper).
const APP_URL = SITE_URL

// ─── HTML Escape Helper ─────────────────────────────────────────────────
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ─── Disposable / temporary email rejection (server-side) ───────────────
// Delegates to the DB function is_disposable_email_domain (single source of
// truth, ~300 curated domains + subdomain matching) — the same list the auth
// trigger enforces. Temp-mail is NEVER accepted anywhere on the platform
// (prevents referral farming + spam signups).
async function isDisposableEmail(
  supabase: ReturnType<typeof createClient>,
  email: string
): Promise<boolean> {
  const domain = email.split('@')[1]?.toLowerCase() || '';
  if (!domain) return true;
  try {
    const { data, error } = await supabase.rpc('is_disposable_email_domain', {
      p_domain: domain,
    });
    if (error) {
      console.error('[newsletter] is_disposable_email_domain RPC error:', error.message);
      return false; // fail-open on infra error (never block a legit user on RPC failure)
    }
    return data === true;
  } catch {
    return false;
  }
}

// ─── Per-IP rate limiting (in-memory sliding window) ────────────────────
// Prevents newsletter subscription abuse (email bombing of the welcome
// email / waitlist rows). Public endpoint → keyed by client IP.
const SUB_WINDOW_MINUTES = 60;
const SUB_MAX_PER_WINDOW = 5;
const subLog = new Map<string, number[]>(); // ip -> [timestamps]

function rateLimited(key: string): boolean {
  const now = Date.now();
  const windowStart = now - SUB_WINDOW_MINUTES * 60 * 1000;
  const hits = (subLog.get(key) ?? []).filter(t => t > windowStart);
  if (hits.length >= SUB_MAX_PER_WINDOW) return true;
  hits.push(now);
  subLog.set(key, hits);
  // Memory safety: prune stale entries when the map grows large.
  if (subLog.size > 5000) {
    for (const [k, v] of subLog) {
      if (!v.some(t => t > windowStart)) subLog.delete(k);
    }
  }
  return false;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;


// ─── Email helper (Brevo) ────────────────────────────────────────────────
async function sendNotificationEmail(
  to: string,
  toName: string,
  subject: string,
  htmlContent: string,
): Promise<boolean> {
  void toName;
  return sendEmail({ to, subject, html: htmlContent })
}

// ─── Add contact to newsletter list ─────────────────────────────────────────
async function syncNewsletterContact(email: string, name: string): Promise<string | null> {
  // Contact sync disabled — the newsletter list lives in the DB only.
  console.log('[newsletter] Newsletter contact sync skipped (DB-only list):', email)
  return null
}

// ─── Welcome Email Template ────────────────────────────────────────────────
function welcomeEmailHtml(name: string, email: string): string {
  const escapedName = escapeHtml(name || 'there');
  const unsubLink = `${APP_URL}/unsubscribe?email=${encodeURIComponent(email)}`
  const items: Array<[string, string]> = [
    ['Product updates', 'New features and what changed, in plain words.'],
    ['Freelancing tips', 'Pricing, proposals and client communication.'],
    ['Early access', 'Beta features before they go public.'],
    ['Market notes', 'What clients are hiring for right now.'],
  ];
  const bodyHtml = `
    <p style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:27px;color:#5d6b62;">Hi ${escapedName},</p>
    <p style="margin:0 0 20px;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:27px;color:#5d6b62;">
      You are on the Growlanzo newsletter list. Here is what arrives, about once a month.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 22px;">
      ${items
        .map(
          ([label, text], index) => `
      <tr>
        <td style="padding:11px 14px 11px 0;color:#8a938c;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;vertical-align:top;width:38%;${index ? 'border-top:1px solid #e6e4dc;' : ''}">${label}</td>
        <td style="padding:11px 0;color:#12211a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;font-size:14px;font-weight:600;line-height:21px;vertical-align:top;${index ? 'border-top:1px solid #e6e4dc;' : ''}">${text}</td>
      </tr>`,
        )
        .join('')}
    </table>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 18px;">
      <tr>
        <td style="background:#14861f;border-radius:4px;padding:15px 26px;" bgcolor="#14861f">
          <a href="${APP_URL}" target="_blank" rel="noopener noreferrer" style="display:inline-block;color:#ffffff;text-decoration:none;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;">Explore Growlanzo &rarr;</a>
        </td>
      </tr>
    </table>
    <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;font-size:12px;line-height:19px;color:#8a938c;">
      One email a month, no ads. <a href="${unsubLink}" style="color:#14861f;text-decoration:none;">Unsubscribe</a> at any time.
    </p>`;
  return brandedEmailHtml({
    title: 'You are on the list',
    eyebrow: 'Newsletter',
    preheader: 'Product updates, freelancing tips, early access and market notes.',
    bodyHtml,
    tone: 'success',
  })
}

// ─── Main Server ────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsHeaders = getCorsHeaders(origin);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    )

    const { method } = req

    // ─── POST: Subscribe ──────────────────────────────────────────────
    if (method === 'POST') {
      const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
        || req.headers.get('x-real-ip')
        || 'unknown';
      if (rateLimited(clientIp)) {
        return new Response(
          JSON.stringify({ error: 'Too many subscription attempts — please try again later.' }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const body = await req.json()
      const { email, name, country } = body

      const normalizedEmail = String(email ?? '').trim().toLowerCase()
      if (!EMAIL_RE.test(normalizedEmail)) {
        return new Response(
          JSON.stringify({ error: 'Valid email is required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      if (await isDisposableEmail(supabaseClient, normalizedEmail)) {
        return new Response(
          JSON.stringify({ error: 'This format is not acceptable. Disposable / temporary email addresses are not allowed — please use a permanent email address.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      if (country && typeof country !== 'string') {
        return new Response(
          JSON.stringify({ error: 'Invalid country' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Also record the waitlist interest (name + email + country) so the admin
      // section can show which country is interested.
      try {
        await supabaseClient.rpc('join_waitlist', {
          p_email: normalizedEmail,
          p_country: country || null,
          p_signup_source: 'homepage',
          p_name: name || null,
        })
      } catch (waitlistErr) {
        console.error('Waitlist insert error (non-fatal):', waitlistErr)
      }

      // Check if already subscribed
      const { data: existing } = await supabaseClient
        .from('newsletter_subscribers')
        .select('id, unsubscribed_at')
        .eq('email', normalizedEmail)
        .maybeSingle()

      if (existing) {
        if (!existing.unsubscribed_at) {
          return new Response(
            JSON.stringify({ success: true, message: 'Already subscribed!' }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          )
        }

        // Re-subscribe
        await supabaseClient
          .from('newsletter_subscribers')
          .update({ unsubscribed_at: null, updated_at: new Date().toISOString() })
          .eq('id', existing.id)
      } else {
        // Create new subscriber in DB
        const { error: insertError } = await supabaseClient
          .from('newsletter_subscribers')
          .insert({
            email: normalizedEmail,
            name: name || null,
            source: 'website',
          })

        if (insertError) {
          console.error('Insert error:', insertError)
          return new Response(
            JSON.stringify({ error: 'Failed to subscribe. Please try again.' }),
            { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          )
        }
      }

      // Sync to newsletter contact list
      const contactId = await syncNewsletterContact(normalizedEmail, name || normalizedEmail.split('@')[0])
      if (contactId) {
        await supabaseClient
          .from('newsletter_subscribers')
          .update({ brevo_contact_id: contactId })
          .eq('email', normalizedEmail)
      }

      // Send welcome email
      const welcomeSent = await sendNotificationEmail(
        normalizedEmail,
        name || normalizedEmail.split('@')[0],
        'Welcome to Growlanzo Newsletter! 🎉',
        welcomeEmailHtml(name || normalizedEmail.split('@')[0], normalizedEmail),
      )

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Successfully subscribed!',
          welcome_email_sent: welcomeSent,
        }),
        { status: 201, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // ─── PATCH: Unsubscribe ───────────────────────────────────────────
    if (method === 'PATCH') {
      const body = await req.json()
      const { email, reason } = body

      if (!email) {
        return new Response(
          JSON.stringify({ error: 'Email is required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // 🐛 FIX: normalizedEmail was undefined in the PATCH branch (only the
      // POST branch defined it) — .eq('email', undefined) matched nothing, so
      // unsubscribe silently did nothing. Normalize here before matching.
      const normalizedEmail = String(email ?? '').trim().toLowerCase()

      await supabaseClient
        .from('newsletter_subscribers')
        .update({
          unsubscribed_at: new Date().toISOString(),
          unsubscribed_reason: reason || null,
        })
        .eq('email', normalizedEmail)

      return new Response(
        JSON.stringify({ success: true, message: 'Unsubscribed successfully.' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    return new Response(
      JSON.stringify({ error: 'Method not allowed' }),
      { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error) {
    console.error('Newsletter error:', error)
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

// Email Notifications Edge Function
// Sends real transactional email notifications:
//   0) Welcome + email-verified (real time, on GitHub/LinkedIn signup)
//   1) Withdrawal completed
//   2) Withdrawal failed (funds returned to wallet)
//   3) Dispute opened (both parties)
//   4) Dispute resolved (both parties)
//   5) Escrow funded (notify freelancer to start work)
//   6) Milestone released (notify freelancer funds landed)
//   7) Identity verification approved/rejected
//   8) Account suspended (with reason if provided)
//
// Reuses the same branded template pattern from proposal-notifications

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { sendLoggedEmail } from '../_shared/emailService.ts'
import { brandedEmailHtml, htmlToText } from '../_shared/emailTemplates.ts'
import type { EmailSenderKey } from '../_shared/emailSenders.ts';
import { getCorsHeaders } from '../_shared/cors.ts'
import { SITE_URL } from '../_shared/site.ts'

const APP_URL = SITE_URL

// ─── Per-user rate limiting (in-memory sliding window) ────────────────────
// Prevents an authenticated user from using this endpoint as an email
// spam relay. Max EMAIL_SENDS_PER_WINDOW per EMAIL_WINDOW_MINUTES.
const EMAIL_WINDOW_MINUTES = 60;
const EMAIL_SENDS_PER_WINDOW = 10;
const sendLog = new Map<string, number[]>(); // userId -> [timestamps]

function rateLimited(userId: string): boolean {
  const now = Date.now();
  const windowStart = now - EMAIL_WINDOW_MINUTES * 60 * 1000;
  const hits = (sendLog.get(userId) ?? []).filter(t => t > windowStart);
  if (hits.length >= EMAIL_SENDS_PER_WINDOW) return true;
  hits.push(now);
  sendLog.set(userId, hits);
  // Memory safety: prune stale entries when the map grows large.
  if (sendLog.size > 5000) {
    for (const [k, v] of sendLog) {
      if (!v.some(t => t > windowStart)) sendLog.delete(k);
    }
  }
  return false;
}

// ─── HTML Escape Helper ─────────────────────────────────────────────────
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(amount);
}

/**
 * Where the recipient reads their tickets. Resolved server-side from their
 * role, so the button is never wrong for a client. Falls back to the public
 * Help Centre when the lookup is unavailable.
 */
async function supportTicketPath(email: string): Promise<string> {
  try {
    const url = Deno.env.get('SUPABASE_URL')
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !key || !email) return '/help-center'
    const admin = createClient(url, key, { auth: { persistSession: false } })
    const { data: priv } = await admin
      .from('profiles_private')
      .select('id')
      .eq('email', email.trim().toLowerCase())
      .maybeSingle()
    if (!priv?.id) return '/help-center'
    const { data: prof } = await admin.from('profiles').select('role').eq('id', priv.id).maybeSingle()
    return prof?.role === 'client' ? '/client/support-tickets' : '/dashboard/support-tickets'
  } catch {
    return '/help-center'
  }
}

const SUPPORT_TONES = {
  neutral: { bg: '#f1f5f9', border: '#e2e8f0', text: '#334155' },
  progress: { bg: '#eff6ff', border: '#bfdbfe', text: '#1d4ed8' },
  success: { bg: '#f0fdf4', border: '#bbf7d0', text: '#166534' },
} as const

/** One professional, branded layout for every support email. */
function supportEmailShell(opts: {
  title: string
  intro: string
  ticketRef: string
  ticketSubject: string
  badge?: string
  tone: keyof typeof SUPPORT_TONES
  bodyHtml?: string
  sla?: boolean
  ctaPath: string
  ctaLabel: string
  footnote?: string
  /** Only promise email replies when inbound intake is actually configured. */
  replyByEmail: boolean
}): string {
  const tone = SUPPORT_TONES[opts.tone]
  const ref = escapeHtml(opts.ticketRef || '—')
  const subject = escapeHtml(opts.ticketSubject || 'Support request')
  const cta = `${APP_URL}${opts.ctaPath}`
  return baseEmailHtml(
    opts.title,
    `
    <p style="margin:0 0 6px;color:#64748b;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Growlanzo support desk</p>
    <p style="margin:0 0 18px;color:#334155;font-size:16px;line-height:1.65;">${opts.intro}</p>

    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 18px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">
      <tr>
        <td style="padding:16px 18px;">
          <p style="margin:0 0 4px;color:#64748b;font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;">Ticket ID</p>
          <p style="margin:0;color:#0f172a;font-size:18px;font-weight:800;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${ref}</p>
        </td>
        <td align="right" style="padding:16px 18px;">
          <span style="display:inline-block;background:${tone.bg};border:1px solid ${tone.border};color:${tone.text};font-size:12px;font-weight:700;padding:6px 12px;border-radius:999px;">${escapeHtml(opts.badge || 'Received')}</span>
        </td>
      </tr>
      <tr>
        <td colspan="2" style="padding:0 18px 16px;">
          <p style="margin:0;color:#475569;font-size:13px;">Subject: <strong style="color:#0f172a;">${subject}</strong></p>
        </td>
      </tr>
    </table>

    ${opts.sla ? `
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 18px;">
      <tr>
        <td width="50%" style="padding:14px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px 0 0 12px;">
          <p style="margin:0 0 2px;color:#166534;font-size:20px;font-weight:800;">1 hour</p>
          <p style="margin:0;color:#166534;font-size:12px;">Acknowledgement</p>
        </td>
        <td width="50%" style="padding:14px;background:#f0fdf4;border:1px solid #bbf7d0;border-left:0;border-radius:0 12px 12px 0;">
          <p style="margin:0 0 2px;color:#166534;font-size:20px;font-weight:800;">24 hours</p>
          <p style="margin:0;color:#166534;font-size:12px;">Target resolution</p>
        </td>
      </tr>
    </table>` : ''}

    ${opts.bodyHtml || ''}

    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">
      <tr><td align="center">
        <a href="${escapeHtml(cta)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#14861f;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 28px;border-radius:12px;">${escapeHtml(opts.ctaLabel)}</a>
      </td></tr>
    </table>

    <p style="margin:0 0 6px;color:#475569;font-size:13px;line-height:1.65;">
      ${opts.replyByEmail
        ? 'You can reply to this email. The desk adds your message to the same ticket, and only the email address on the ticket is accepted.'
        : 'Open the ticket with the button above to add details. Email replies are recorded once email intake is enabled for the support mailbox.'}
    </p>
    <p style="margin:0 0 18px;color:#475569;font-size:13px;line-height:1.65;">
      Never send a password, an OTP or a payment secret. Growlanzo staff never ask for them.
    </p>
    ${opts.footnote ? `<p style="margin:0 0 14px;color:#475569;font-size:13px;line-height:1.65;">${opts.footnote}</p>` : ''}
    <p style="margin:0;color:#64748b;font-size:13px;">— Growlanzo Support Team<br />
      <a href="mailto:support@growlanzo.com" style="color:#14861f;text-decoration:none;">support@growlanzo.com</a>
    </p>
    `
  )
}

function buildSupportTicketHtml(name: string, ticketRef: string, ticketSubject: string | undefined, ctaPath: string, replyByEmail: boolean): string {
  return supportEmailShell({
    replyByEmail,
    title: 'We received your support request',
    intro: `Hi ${escapeHtml(name || 'there')}, thank you for contacting Growlanzo Support. Your request is now in our queue.`,
    ticketRef,
    ticketSubject: ticketSubject || 'Support request',
    badge: 'Received',
    tone: 'neutral',
    sla: true,
    ctaPath,
    ctaLabel: 'Open my ticket',
    bodyHtml: `
    <p style="margin:0 0 10px;color:#0f172a;font-size:14px;font-weight:700;">What happens next</p>
    <ol style="margin:0 0 18px;padding-left:20px;color:#475569;font-size:13px;line-height:1.75;">
      <li>Growlanzo AI Support reads your request and replies right away — within 1 hour at the latest.</li>
      <li>You can add details here or in your ticket. Use ticket ID <strong>${escapeHtml(ticketRef || '—')}</strong> in every message.</li>
      <li>If the issue is complex, we tell you why and give a new time. The target is 24 hours.</li>
    </ol>
    <p style="margin:0 0 18px;color:#475569;font-size:13px;line-height:1.65;">
      We never mark a request resolved without your confirmation or a verified fix.
    </p>`,
  })
}

/** Support reply notification — the reply itself stays in the secure ticket. */
function buildSupportReplyHtml(name: string, ticketRef: string, ticketSubject: string, statusLabel: string, ctaPath: string, replyByEmail: boolean): string {
  return supportEmailShell({
    replyByEmail,
    title: 'Growlanzo AI Support replied to your ticket',
    intro: `Hi ${escapeHtml(name || 'there')}, your support request has a new reply. The full message is in your ticket.`,
    ticketRef,
    ticketSubject,
    badge: statusLabel || 'In progress',
    tone: 'progress',
    ctaPath,
    ctaLabel: 'Read the reply in my ticket',
    bodyHtml: `
    <p style="margin:0 0 18px;color:#475569;font-size:13px;line-height:1.65;">
      For your security, we do not copy support replies into email. Open the ticket with the button below to read the answer and continue the conversation.
    </p>`,
  })
}

function buildSupportResolvedHtml(name: string, ticketRef: string, ticketSubject: string, resolutionNote: string | undefined, ctaPath: string, replyByEmail: boolean): string {
  const note = resolutionNote ? escapeHtml(resolutionNote).slice(0, 800) : ''
  return supportEmailShell({
    title: 'Your support ticket is resolved',
    intro: `Hi ${escapeHtml(name || 'there')}, we marked your request resolved.`,
    ticketRef,
    ticketSubject,
    badge: 'Resolved',
    tone: 'success',
    ctaPath,
    ctaLabel: 'Review the ticket',
    replyByEmail,
    footnote: 'If the issue is not fully fixed, reopen this ticket. We continue in the same conversation.',
    bodyHtml: `${note ? `<div style="margin:0 0 18px;padding:16px 18px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;"><p style="margin:0 0 4px;color:#166534;font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;">Resolution</p><p style="margin:0;color:#166534;font-size:14px;line-height:1.6;">${note}</p></div>` : ''}`,
  })
}


// ─── Signup emails (sent in real time on account creation) ───────────
/** Human name for a provider id — used in every user-facing message. */
function providerLabel(provider: unknown): string {
  const p = String(provider ?? '').toLowerCase()
  if (p.includes('linkedin')) return 'LinkedIn'
  if (p.includes('github')) return 'GitHub'
  return 'your sign-in provider'
}

function buildWelcomeHtml(name: string, email: string, provider: unknown, role: unknown): string {
  const safeName = escapeHtml(name || 'there')
  const safeEmail = escapeHtml(email || '')
  const providerLabel_ = providerLabel(provider)
  const roleLabel = String(role ?? '').toLowerCase() === 'client' ? 'client' : 'freelancer'
  const nextStep = roleLabel === 'client'
    ? 'Post your first project — it takes about two minutes, and escrow protects every contract.'
    : 'Complete your profile and set your skills — that is what gets you ranked in client searches.'
  return baseEmailHtml(
    `Welcome to Growlanzo, ${safeName} 👋`,
    `
    <p style="margin:0 0 16px;color:#334155;">Hi ${safeName},</p>
    <p style="margin:0 0 16px;color:#334155;">
      Your <strong>${roleLabel}</strong> account is live. You signed up with <strong>${providerLabel_}</strong>,
      so you are already signed in — there is nothing else to verify.
    </p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:0 0 16px;">
      <p style="margin:0 0 4px;color:#475569;font-size:13px;">Account email</p>
      <p style="margin:0;font-weight:700;color:#0f172a;font-size:15px;">${safeEmail || '—'}</p>
      <p style="margin:12px 0 4px;color:#475569;font-size:13px;">Next step</p>
      <p style="margin:0;color:#0f172a;font-size:14px;">${nextStep}</p>
    </div>
    <p style="margin:0 0 16px;color:#334155;">
      Every contract on Growlanzo runs on protected escrow, and we earn one flat 5% only when
      the freelancer gets paid.
    </p>
    <p style="margin:0;color:#64748b;font-size:13px;">— The Growlanzo Team</p>
    `
  )
}

function buildEmailVerifiedHtml(name: string, email: string, provider: unknown): string {
  const safeName = escapeHtml(name || 'there')
  const safeEmail = escapeHtml(email || '')
  const providerLabel_ = providerLabel(provider)
  return baseEmailHtml(
    'Your email is verified ✅',
    `
    <p style="margin:0 0 16px;color:#334155;">Hi ${safeName},</p>
    <p style="margin:0 0 16px;color:#334155;">
      The email address on your Growlanzo account has been confirmed:
    </p>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:0 0 16px;">
      <p style="margin:0 0 4px;color:#475569;font-size:13px;">Verified email</p>
      <p style="margin:0;font-weight:700;color:#0f172a;font-size:15px;">${safeEmail || '—'}</p>
      <p style="margin:12px 0 4px;color:#475569;font-size:13px;">Confirmed by</p>
      <p style="margin:0;color:#0f172a;font-size:14px;">${providerLabel_} (at sign-in)</p>
    </div>
    <p style="margin:0 0 16px;color:#334155;">
      ${providerLabel_} verified this address when you signed in, so there is no confirmation
      link to click and nothing left to do.
    </p>
    <p style="margin:0 0 16px;color:#334155;">
      Did not create this account? Reply to this email and our support team will remove it.
    </p>
    <p style="margin:0;color:#64748b;font-size:13px;">— The Growlanzo Team</p>
    `
  )
}

// ─── Email Sender (central service) ──────────────────────────────────────
// Every message goes through _shared/emailService so it gets sender routing,
// an email_logs audit row, idempotency and retry — not a bare Brevo call.
//
// Purpose → verified sender:
//   welcome/verification → hello · support → support · money/account → info
type NotificationType = string;

const EVENT_SENDER: Record<NotificationType, EmailSenderKey> = {
  welcome_account: 'hello',
  email_verified: 'hello',
  support_ticket_created: 'support',
  support_ticket_ack: 'support',
  support_reply: 'support',
  support_resolved: 'support',
  withdrawal_completed: 'info',
  withdrawal_failed: 'info',
  dispute_opened: 'info',
  dispute_resolved: 'info',
  escrow_funded: 'info',
  milestone_released: 'info',
  verification_approved: 'info',
  verification_rejected: 'info',
  account_suspended: 'info',
  skills_courses: 'info',
  admin_message: 'info',
};

async function sendNotificationEmail(
  to: string,
  toName: string,
  subject: string,
  htmlContent: string,
  type: NotificationType,
  data: Record<string, unknown> = {}
): Promise<boolean> {
  // Reference id from the workflow, so a duplicated call cannot email twice.
  const ref =
    (data.contract_id as string | undefined) ??
    (data.dispute_id as string | undefined) ??
    (data.ticket_id as string | undefined) ??
    (data.withdrawal_id as string | undefined) ??
    null;

  const outcome = await sendLoggedEmail({
    event: type,
    to,
    subject,
    html: htmlContent,
    text: htmlToText(htmlContent),
    senderKey: EVENT_SENDER[type] ?? 'info',
    templateId: type,
    recipientName: toName,
    recipientUserId: (data.user_id as string | undefined) ?? null,
    idempotencyKey: ref ? `${type}:${ref}:${String(to).toLowerCase()}` : null,
    metadata: ref ? { reference: ref } : {},
  });

  return outcome.ok;
}

function baseEmailHtml(title: string, bodyHtml: string): string {
  // Shared branded shell: logo, gradient header, responsive 600px layout and
  // the social follow-us footer (X / Instagram / LinkedIn). The local name is
  // kept so the template builders below stay unchanged, but the markup now
  // lives in _shared/emailTemplates.ts — one place, every email.
  return brandedEmailHtml({ title, bodyHtml })
}

// ─── Email Builders ────────────────────────────────────────────────────────

/** 1. Withdrawal Completed */
function buildWithdrawalCompletedHtml(name: string, amount: number, netAmount: number, method: string): string {
  const body = `
    <p style="font-size: 16px; color: #0f172a; line-height: 1.7; margin: 0 0 20px;">Hi ${escapeHtml(name)},</p>
    <div style="margin: 0 0 24px; padding: 20px; background: #f1fcef; border: 1px solid #89e07f; border-radius: 14px; text-align: center;">
      <p style="font-size: 36px; margin: 0 0 8px; line-height: 1;">🎉</p>
      <h2 style="font-size: 18px; color: #10591a; margin: 0 0 4px; font-weight: 800;">Withdrawal Processed!</h2>
      <p style="font-size: 14px; color: #0f6f1a; margin: 0;">
        Your withdrawal of <strong>${formatCurrency(amount)}</strong> has been successfully processed.
      </p>
    </div>
    <div style="margin: 0 0 24px; padding: 18px 20px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px;">
      <table width="100%" cellpadding="4" cellspacing="0" style="font-size: 14px; color: #475569;">
        <tr><td style="font-weight: 600; color: #0f172a; width: 110px;">Amount</td><td>${formatCurrency(amount)}</td></tr>
        <tr><td style="font-weight: 600; color: #0f172a;">Net Received</td><td>${formatCurrency(netAmount)}</td></tr>
        <tr><td style="font-weight: 600; color: #0f172a;">Method</td><td>${escapeHtml(method)}</td></tr>
      </table>
    </div>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0 0 24px;">
      The funds should appear in your account within 1–3 business days depending on your payment provider.
    </p>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 20px;">
      <tr><td align="center">
        <table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
          <tr>
            <td style="background: #14861f; border-radius: 12px; padding: 14px 32px;" bgcolor="#14861f">
              <a href="${APP_URL}/dashboard/wallet" target="_blank" rel="noopener noreferrer" style="display: inline-block; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700;">View Wallet →</a>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0;">— The Growlanzo Team</p>`
  return baseEmailHtml('Withdrawal Processed ✅', body)
}

/** 2. Withdrawal Failed */
function buildWithdrawalFailedHtml(name: string, amount: number, reason: string): string {
  const body = `
    <p style="font-size: 16px; color: #0f172a; line-height: 1.7; margin: 0 0 20px;">Hi ${escapeHtml(name)},</p>
    <div style="margin: 0 0 24px; padding: 20px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 14px; text-align: center;">
      <p style="font-size: 36px; margin: 0 0 8px; line-height: 1;">❌</p>
      <h2 style="font-size: 18px; color: #991b1b; margin: 0 0 4px; font-weight: 800;">Withdrawal Failed</h2>
      <p style="font-size: 14px; color: #7f1d1d; margin: 0;">
        Your withdrawal of <strong>${formatCurrency(amount)}</strong> could not be processed.
      </p>
    </div>
    <div style="margin: 0 0 24px; padding: 18px 20px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 12px;">
      <h3 style="font-size: 14px; color: #991b1b; margin: 0 0 8px; font-weight: 700;">📋 Reason for Failure</h3>
      <p style="font-size: 14px; color: #7f1d1d; margin: 0; line-height: 1.5;">${escapeHtml(reason || 'An unexpected error occurred. Please try again.')}</p>
    </div>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0 0 24px;">
      The full amount of <strong>${formatCurrency(amount)}</strong> has been returned to your Growlanzo wallet.
    </p>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 20px;">
      <tr><td align="center">
        <table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
          <tr>
            <td style="background: #14861f; border-radius: 12px; padding: 14px 32px;" bgcolor="#14861f">
              <a href="${APP_URL}/dashboard/wallet" target="_blank" rel="noopener noreferrer" style="display: inline-block; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700;">Check Wallet →</a>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0;">
      If the issue persists, please <a href="mailto:support@growlanzo.com" style="color: #14861f; font-weight: 600;">contact support</a>.
    </p>`
  return baseEmailHtml('Withdrawal Failed 💔', body)
}

/** 3. Dispute Opened */
function buildDisputeOpenedHtml(name: string, disputeId: string, reason: string, role: 'client' | 'freelancer'): string {
  const roleLabel = role === 'client' ? 'the client' : 'the freelancer';
  const body = `
    <p style="font-size: 16px; color: #0f172a; line-height: 1.7; margin: 0 0 20px;">Hi ${escapeHtml(name)},</p>
    <div style="margin: 0 0 24px; padding: 20px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 14px; text-align: center;">
      <p style="font-size: 36px; margin: 0 0 8px; line-height: 1;">⚠️</p>
      <h2 style="font-size: 18px; color: #92400e; margin: 0 0 4px; font-weight: 800;">Dispute Opened</h2>
      <p style="font-size: 14px; color: #92400e; margin: 0;">
        A dispute has been opened on one of your contracts by ${roleLabel}.
      </p>
    </div>
    <div style="margin: 0 0 24px; padding: 18px 20px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 12px;">
      <h3 style="font-size: 14px; color: #92400e; margin: 0 0 8px; font-weight: 700;">📋 Dispute Details</h3>
      <p style="font-size: 14px; color: #92400e; margin: 0 0 4px;"><strong>Reason:</strong> ${escapeHtml(reason)}</p>
      <p style="font-size: 14px; color: #92400e; margin: 0;"><strong>Case ID:</strong> #${escapeHtml(disputeId.slice(0, 8))}</p>
    </div>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0 0 24px;">
      Our team will review the case and reach a resolution. You may be asked to provide additional information or evidence.
    </p>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 20px;">
      <tr><td align="center">
        <table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
          <tr>
            <td style="background: #14861f; border-radius: 12px; padding: 14px 32px;" bgcolor="#14861f">
              <a href="${APP_URL}/dashboard/disputes" target="_blank" rel="noopener noreferrer" style="display: inline-block; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700;">View Dispute Details →</a>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0;">— The Growlanzo Team</p>`
  return baseEmailHtml('Dispute Opened ⚠️', body)
}

/** 4. Dispute Resolved */
function buildDisputeResolvedHtml(name: string, disputeId: string, resolution: string, outcome: string): string {
  const isFavorable = outcome === 'resolved';
  const emoji = isFavorable ? '✅' : '🔄';
  const titleText = isFavorable ? 'Dispute Resolved in Your Favor' : 'Dispute Resolved';
  const color = isFavorable ? '#10591a' : '#92400e';
  const bgColor = isFavorable ? '#f1fcef' : '#fffbeb';
  const borderColor = isFavorable ? '#89e07f' : '#fde68a';

  const body = `
    <p style="font-size: 16px; color: #0f172a; line-height: 1.7; margin: 0 0 20px;">Hi ${escapeHtml(name)},</p>
    <div style="margin: 0 0 24px; padding: 20px; background: ${bgColor}; border: 1px solid ${borderColor}; border-radius: 14px; text-align: center;">
      <p style="font-size: 36px; margin: 0 0 8px; line-height: 1;">${emoji}</p>
      <h2 style="font-size: 18px; color: ${color}; margin: 0 0 4px; font-weight: 800;">${titleText}</h2>
      <p style="font-size: 14px; color: ${color}; margin: 0;">
        Dispute <strong>#${escapeHtml(disputeId.slice(0, 8))}</strong> has been resolved.
      </p>
    </div>
    <div style="margin: 0 0 24px; padding: 18px 20px; background: ${bgColor}; border: 1px solid ${borderColor}; border-radius: 12px;">
      <h3 style="font-size: 14px; color: ${color}; margin: 0 0 8px; font-weight: 700;">📋 Resolution</h3>
      <p style="font-size: 14px; color: ${color}; margin: 0; line-height: 1.5;">${escapeHtml(resolution)}</p>
    </div>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 20px;">
      <tr><td align="center">
        <table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
          <tr>
            <td style="background: #14861f; border-radius: 12px; padding: 14px 32px;" bgcolor="#14861f">
              <a href="${APP_URL}/dashboard/disputes" target="_blank" rel="noopener noreferrer" style="display: inline-block; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700;">View Details →</a>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0;">
      If you have any questions about this resolution, please <a href="mailto:support@growlanzo.com" style="color: #14861f; font-weight: 600;">contact our support team</a>.
    </p>`
  return baseEmailHtml(isFavorable ? 'Dispute Resolved ✅' : 'Dispute Updated 💙', body)
}

/** 5. Escrow Funded */
function buildEscrowFundedHtml(name: string, projectTitle: string, amount: number): string {
  const body = `
    <p style="font-size: 16px; color: #0f172a; line-height: 1.7; margin: 0 0 20px;">Hi ${escapeHtml(name)},</p>
    <div style="margin: 0 0 24px; padding: 20px; background: #f1fcef; border: 1px solid #89e07f; border-radius: 14px; text-align: center;">
      <p style="font-size: 36px; margin: 0 0 8px; line-height: 1;">💰</p>
      <h2 style="font-size: 18px; color: #10591a; margin: 0 0 4px; font-weight: 800;">Escrow Funded!</h2>
      <p style="font-size: 14px; color: #0f6f1a; margin: 0;">
        The client has funded the escrow for <strong>${escapeHtml(projectTitle)}</strong>.
      </p>
    </div>
    <div style="margin: 0 0 24px; padding: 18px 20px; background: #f1fcef; border: 1px solid #bbefb4; border-radius: 12px;">
      <h3 style="font-size: 14px; color: #10591a; margin: 0 0 8px; font-weight: 700;">💰 Amount Funded</h3>
      <p style="font-size: 24px; color: #14861f; margin: 0; font-weight: 800;">${formatCurrency(amount)}</p>
      <p style="font-size: 13px; color: #0f6f1a; margin: 4px 0 0;">✅ Ready to start working</p>
    </div>
    <div style="margin: 0 0 24px; padding: 18px 20px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 12px;">
      <h3 style="font-size: 14px; color: #1e40af; margin: 0 0 12px; font-weight: 700;">🚀 Your Next Steps</h3>
      <table width="100%" cellpadding="0" cellspacing="0" style="font-size: 14px; color: #1e3a5f;">
        <tr><td width="28" style="padding: 4px 8px 4px 0; vertical-align: top; font-weight: 700; color: #2563eb;">1.</td><td style="padding: 4px 0;">Review the project requirements carefully</td></tr>
        <tr><td width="28" style="padding: 4px 8px 4px 0; vertical-align: top; font-weight: 700; color: #2563eb;">2.</td><td style="padding: 4px 0;">Use the workspace to collaborate with your client</td></tr>
        <tr><td width="28" style="padding: 4px 8px 4px 0; vertical-align: top; font-weight: 700; color: #2563eb;">3.</td><td style="padding: 4px 0;">Submit milestones for payment as you complete them</td></tr>
      </table>
    </div>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 20px;">
      <tr><td align="center">
        <table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
          <tr>
            <td style="background: #14861f; border-radius: 12px; padding: 14px 32px;" bgcolor="#14861f">
              <a href="${APP_URL}/dashboard/contracts" target="_blank" rel="noopener noreferrer" style="display: inline-block; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700;">Go to Workspace →</a>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0;">— The Growlanzo Team</p>`
  return baseEmailHtml('Escrow Funded — Start Working! 🚀', body)
}

/** 6. Milestone Released */
function buildMilestoneReleasedHtml(name: string, projectTitle: string, amount: number): string {
  const body = `
    <p style="font-size: 16px; color: #0f172a; line-height: 1.7; margin: 0 0 20px;">Hi ${escapeHtml(name)},</p>
    <div style="margin: 0 0 24px; padding: 20px; background: #f1fcef; border: 1px solid #89e07f; border-radius: 14px; text-align: center;">
      <p style="font-size: 36px; margin: 0 0 8px; line-height: 1;">💵</p>
      <h2 style="font-size: 18px; color: #10591a; margin: 0 0 4px; font-weight: 800;">Milestone Payment Released!</h2>
      <p style="font-size: 14px; color: #0f6f1a; margin: 0;">
        A milestone payment has been released for <strong>${escapeHtml(projectTitle)}</strong>.
      </p>
    </div>
    <div style="margin: 0 0 24px; padding: 18px 20px; background: #f1fcef; border: 1px solid #bbefb4; border-radius: 12px; text-align: center;">
      <h3 style="font-size: 13px; color: #10591a; margin: 0 0 4px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">Amount Received</h3>
      <p style="font-size: 28px; color: #14861f; margin: 0 0 4px; font-weight: 800;">${formatCurrency(amount)}</p>
      <p style="font-size: 13px; color: #0f6f1a; margin: 0;">✅ Funds added to your wallet balance</p>
    </div>
    <p style="font-size: 14px; color: #475569; line-height: 1.7; margin: 0 0 24px;">
      The funds are now available in your Growlanzo wallet. You can withdraw them at any time.
    </p>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 20px;">
      <tr><td align="center">
        <table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
          <tr>
            <td style="background: #14861f; border-radius: 12px; padding: 14px 32px;" bgcolor="#14861f">
              <a href="${APP_URL}/dashboard/wallet" target="_blank" rel="noopener noreferrer" style="display: inline-block; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700;">View Wallet →</a>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0;">— The Growlanzo Team</p>`
  return baseEmailHtml('Milestone Payment Released 💵', body)
}

/** 7. Identity Verification Approved/Rejected */
function buildVerificationEmailHtml(name: string, status: 'approved' | 'rejected', rejectionReason?: string): string {
  const isApproved = status === 'approved';
  const body = isApproved ? `
    <p style="font-size: 16px; color: #0f172a; line-height: 1.7; margin: 0 0 20px;">Hi ${escapeHtml(name)},</p>
    <div style="margin: 0 0 24px; padding: 20px; background: #f1fcef; border: 1px solid #89e07f; border-radius: 14px; text-align: center;">
      <p style="font-size: 36px; margin: 0 0 8px; line-height: 1;">✅</p>
      <h2 style="font-size: 18px; color: #10591a; margin: 0 0 4px; font-weight: 800;">Identity Verified!</h2>
      <p style="font-size: 14px; color: #0f6f1a; margin: 0;">Your identity verification has been approved.</p>
    </div>
    <div style="margin: 0 0 24px; padding: 18px 20px; background: #f1fcef; border: 1px solid #bbefb4; border-radius: 12px;">
      <h3 style="font-size: 14px; color: #10591a; margin: 0 0 8px; font-weight: 700;">🎉 You're Verified!</h3>
      <p style="font-size: 14px; color: #0f6f1a; margin: 0; line-height: 1.5;">
        Your account now has the verified badge. This increases trust with clients and unlocks additional platform features.
      </p>
    </div>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0 0 24px;">
      You can see your verified status on your profile and in your account settings.
    </p>
    <table width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center">
        <table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
          <tr>
            <td style="background: #14861f; border-radius: 12px; padding: 14px 32px;" bgcolor="#14861f">
              <a href="${APP_URL}/dashboard/settings" target="_blank" rel="noopener noreferrer" style="display: inline-block; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700;">View Profile →</a>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>` : `
    <p style="font-size: 16px; color: #0f172a; line-height: 1.7; margin: 0 0 20px;">Hi ${escapeHtml(name)},</p>
    <div style="margin: 0 0 24px; padding: 20px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 14px; text-align: center;">
      <p style="font-size: 36px; margin: 0 0 8px; line-height: 1;">📋</p>
      <h2 style="font-size: 18px; color: #991b1b; margin: 0 0 4px; font-weight: 800;">Verification Update</h2>
      <p style="font-size: 14px; color: #7f1d1d; margin: 0;">Your identity verification could not be approved at this time.</p>
    </div>
    ${rejectionReason ? `
    <div style="margin: 0 0 24px; padding: 18px 20px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 12px;">
      <h3 style="font-size: 14px; color: #991b1b; margin: 0 0 8px; font-weight: 700;">📋 Reason</h3>
      <p style="font-size: 14px; color: #7f1d1d; margin: 0; line-height: 1.5;">${escapeHtml(rejectionReason)}</p>
    </div>` : ''}
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0 0 24px;">
      You can resubmit your verification with corrected documents at any time.
    </p>
    <table width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center">
        <table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
          <tr>
            <td style="background: #14861f; border-radius: 12px; padding: 14px 32px;" bgcolor="#14861f">
              <a href="${APP_URL}/dashboard/settings" target="_blank" rel="noopener noreferrer" style="display: inline-block; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700;">Resubmit Verification →</a>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>`;
  return baseEmailHtml(isApproved ? 'Identity Verified ✅' : 'Verification Update 📋', body)
}

/** 8. Account Suspended */
function buildAccountSuspendedHtml(name: string, reason?: string): string {
  const body = `
    <p style="font-size: 16px; color: #0f172a; line-height: 1.7; margin: 0 0 20px;">Hi ${escapeHtml(name)},</p>
    <div style="margin: 0 0 24px; padding: 20px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 14px; text-align: center;">
      <p style="font-size: 36px; margin: 0 0 8px; line-height: 1;">⚠️</p>
      <h2 style="font-size: 18px; color: #991b1b; margin: 0 0 4px; font-weight: 800;">Account Suspended</h2>
      <p style="font-size: 14px; color: #7f1d1d; margin: 0;">
        Your Growlanzo account has been temporarily suspended.
      </p>
    </div>
    ${reason ? `
    <div style="margin: 0 0 24px; padding: 18px 20px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 12px;">
      <h3 style="font-size: 14px; color: #991b1b; margin: 0 0 8px; font-weight: 700;">📋 Reason</h3>
      <p style="font-size: 14px; color: #7f1d1d; margin: 0; line-height: 1.5;">${escapeHtml(reason)}</p>
    </div>` : ''}
    <p style="font-size: 14px; color: #475569; line-height: 1.7; margin: 0 0 20px;">
      During this time, you will not be able to access your dashboard, submit proposals, or communicate with clients.
    </p>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0;">
      If you believe this was done in error or would like more information, please <a href="mailto:support@growlanzo.com" style="color: #14861f; font-weight: 600;">contact our support team</a>.
    </p>`
  return baseEmailHtml('Account Suspended ⚠️', body)
}

/** Skills-based courses recommended after a freelancer adds skills. */
function buildSkillsCoursesHtml(name: string, skills: string[]): string {
  const safeName = escapeHtml(name || 'there')
  const skillList = skills.map((s) => escapeHtml(String(s)).trim()).filter((x: string) => x.length > 0)
  const skillsHtml = skillList.length
    ? skillList.map((s) => `<span style="display:inline-block;background:#eaf5ea;color:#14861f;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;margin:2px;">${s}</span>`).join(' ')
    : '<span style="color:#64748b;font-size:13px;">your new skills</span>'
  const body = `
    <p style="font-size: 16px; color: #0f172a; line-height: 1.7; margin: 0 0 20px;">Hi ${safeName},</p>
    <div style="margin: 0 0 24px; padding: 20px; background: #f1fcef; border: 1px solid #89e07f; border-radius: 14px; text-align: center;">
      <p style="font-size: 36px; margin: 0 0 8px; line-height: 1;">📚</p>
      <h2 style="font-size: 18px; color: #10591a; margin: 0 0 4px; font-weight: 800;">New skill courses for you</h2>
      <p style="font-size: 14px; color: #0f6f1a; margin: 0;">
        We matched courses to the skills you just added.
      </p>
    </div>
    <div style="margin: 0 0 24px; padding: 18px 20px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px;">
      <h3 style="font-size: 14px; color: #0f172a; margin: 0 0 10px; font-weight: 700;">Your skills</h3>
      <p style="margin: 0 0 14px;">${skillsHtml}</p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6; margin: 0;">
        Open the courses page to start learning. Completing a course adds a verified badge to your profile and lifts your AI match score.
      </p>
    </div>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 20px;">
      <tr><td align="center">
        <table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
          <tr>
            <td style="background: #14861f; border-radius: 12px; padding: 14px 32px;" bgcolor="#14861f">
              <a href="${APP_URL}/dashboard/courses" target="_blank" rel="noopener noreferrer" style="display: inline-block; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700;">Browse my courses →</a>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0;">— The Growlanzo Team</p>`
  return baseEmailHtml('Skill courses for you 📚', body)
}

/** Admin-authored message to a user, in the standard branded template. */
function buildAdminMessageHtml(name: string, title: string, message: string, ctaLabel?: string, ctaPath?: string): string {
  const body = `
    <p style="font-size: 16px; color: #0f172a; line-height: 1.7; margin: 0 0 20px;">Hi ${escapeHtml(name || 'there')},</p>
    <div style="margin: 0 0 24px; padding: 20px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px;">
      <h2 style="font-size: 18px; color: #0f172a; margin: 0 0 10px; font-weight: 800;">${escapeHtml(title || 'Message from Growlanzo')}</h2>
      <p style="font-size: 14px; color: #475569; line-height: 1.7; margin: 0; white-space: pre-wrap;">${escapeHtml(message || '')}</p>
    </div>
    ${ctaLabel && ctaPath ? `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin: 0 0 20px;">
      <tr><td align="center">
        <table cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
          <tr>
            <td style="background: #14861f; border-radius: 12px; padding: 14px 32px;" bgcolor="#14861f">
              <a href="${APP_URL}${ctaPath}" target="_blank" rel="noopener noreferrer" style="display: inline-block; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700;">${escapeHtml(ctaLabel)} →</a>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>` : ''}
    <p style="font-size: 14px; color: #64748b; line-height: 1.7; margin: 0;">— The Growlanzo Team</p>`
  return baseEmailHtml(title || 'Message from Growlanzo', body)
}

// ─── Main Server ────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsHeaders = getCorsHeaders(origin);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    if (req.method !== 'POST') {
      return new Response(
        JSON.stringify({ error: 'Method not allowed' }),
        { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 🔐 Auth: the caller MUST be a real authenticated user (gateway JWT
    // alone is not enough — we verify the identity server-side).
    const authHeader = req.headers.get('Authorization') ?? '';
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized — valid session required' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 🔐 Anti-spam: per-user rate limit before doing any work.
    if (rateLimited(user.id)) {
      return new Response(
        JSON.stringify({ error: `Rate limit exceeded — max ${EMAIL_SENDS_PER_WINDOW} emails per ${EMAIL_WINDOW_MINUTES} minutes` }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const body = await req.json()
    const { type, data } = body // type: 'withdrawal_completed' | 'withdrawal_failed' | ...

    if (!type || !data) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: type, data' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const { recipient_email, recipient_name } = data
    if (!recipient_email || !recipient_name) {
      return new Response(
        JSON.stringify({ error: 'recipient_email and recipient_name are required in data' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 🔐 Recipient authorization: the recipient must be legitimately
    // connected to the caller — one of:
    //   (a) the caller's own registered email,
    //   (b) a registered user who shares a contract with the caller
    //       (client <-> freelancer), verified server-side,
    //   (c) any registered user, when the caller is an admin
    //       (suspension, verification, dispute-resolution emails).
    // This blocks arbitrary-address spam relays even with a valid JWT.
    // email was moved to profiles_private (migration 20261221000000)
    const [{ data: callerProfile }, { data: callerPriv }] = await Promise.all([
      supabase.from('profiles').select('role').eq('id', user.id).maybeSingle(),
      supabase.from('profiles_private').select('email').eq('id', user.id).maybeSingle(),
    ]);
    const callerEmail = String(callerPriv?.email ?? '').trim().toLowerCase();
    const requestedEmail = String(recipient_email ?? '').trim().toLowerCase();
    const { data: callerAdminFlag } = await supabase
      .from('profiles_private')
      .select('is_admin')
      .eq('id', user.id)
      .maybeSingle();
    const isAdmin = callerProfile?.role === 'admin' || callerAdminFlag?.is_admin === true;

    let recipientAuthorized = false;
    if (isAdmin) {
      // Admin may email any registered user (verified via profiles_private).
      const { data: anyUser } = await supabase
        .from('profiles_private')
        .select('id')
        .eq('email', requestedEmail)
        .maybeSingle();
      recipientAuthorized = !!anyUser;
    } else if (requestedEmail === callerEmail) {
      recipientAuthorized = true; // own email
    } else if (type === 'dispute_opened' || type === 'dispute_resolved') {
      // The caller must be a party to the dispute AND the recipient must
      // be one of the two parties (client or freelancer) of that dispute.
      const disputeId = data?.dispute_id;
      if (disputeId) {
        const { data: d } = await supabase
          .from('disputes')
          .select('client_id, freelancer_id')
          .eq('id', disputeId)
          .maybeSingle();
        const callerIsParty = !!d &&
          (d.client_id === user.id || d.freelancer_id === user.id);
        // Emails come from profiles_private — the old embedded
        // profiles(email) join broke once migration 20261221000000 dropped
        // the column, which silently denied every legitimate dispute email.
        let partyEmails: string[] = [];
        if (callerIsParty && d) {
          const { data: parties } = await supabase
            .from('profiles_private')
            .select('email')
            .in('id', [d.client_id, d.freelancer_id]);
          partyEmails = (parties ?? [])
            .map((p) => String(p.email ?? '').trim().toLowerCase())
            .filter(Boolean);
        }
        recipientAuthorized = callerIsParty && partyEmails.includes(requestedEmail);
      }
    } else {
      // The recipient must be a registered user who shares a contract
      // with the caller (escrow, milestone, or dispute counterparty).
      // Look the recipient up by email in profiles_private (email moved there
      // in migration 20261221000000; filtering profiles by email returned
      // nothing, so every counterparty email was rejected as unauthorized).
      const { data: recipientProfile } = await supabase
        .from('profiles_private')
        .select('id')
        .eq('email', requestedEmail)
        .maybeSingle();
      if (recipientProfile) {
        const { data: sharedContract } = await supabase
          .from('contracts')
          .select('id')
          .or(`and(client_id.eq.${user.id},freelancer_id.eq.${recipientProfile.id}),and(freelancer_id.eq.${user.id},client_id.eq.${recipientProfile.id})`)
          .limit(1)
          .maybeSingle();
        recipientAuthorized = !!sharedContract;
      }
    }

    if (!recipientAuthorized) {
      console.warn(`[email-notifications] FORBIDDEN: user ${user.id} tried to email ${requestedEmail} (type=${type})`);
      return new Response(
        JSON.stringify({ error: 'Forbidden — recipient is not connected to your account' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    let subject = ''
    let htmlContent = ''

    switch (type) {
      case 'welcome_account': {
        subject = `Welcome to Growlanzo, ${recipient_name?.split(' ')[0] || 'there'} 👋 Your account is ready`
        htmlContent = buildWelcomeHtml(recipient_name, recipient_email, data.provider, data.role)
        break
      }
      case 'email_verified': {
        subject = 'Your Growlanzo email is verified ✅'
        htmlContent = buildEmailVerifiedHtml(recipient_name, recipient_email, data.provider)
        break
      }
      case 'withdrawal_completed': {
        subject = `Withdrawal of ${formatCurrency(data.amount)} Processed Successfully ✅`
        htmlContent = buildWithdrawalCompletedHtml(recipient_name, data.amount, data.net_amount || data.amount, data.method || 'PayPal')
        break
      }
      case 'withdrawal_failed': {
        subject = `Withdrawal of ${formatCurrency(data.amount)} Failed — Funds Returned 💔`
        htmlContent = buildWithdrawalFailedHtml(recipient_name, data.amount, data.reason || 'Unknown error')
        break
      }
      case 'dispute_opened': {
        subject = `A Dispute Has Been Opened on Your Contract ⚠️`
        htmlContent = buildDisputeOpenedHtml(recipient_name, data.dispute_id, data.reason, data.role || 'client')
        break
      }
      case 'dispute_resolved': {
        const outcome = data.outcome || 'resolved'
        subject = `Dispute #${data.dispute_id?.slice(0, 8)} Has Been Resolved ✅`
        htmlContent = buildDisputeResolvedHtml(recipient_name, data.dispute_id, data.resolution, outcome)
        break
      }
      case 'escrow_funded': {
        subject = `Escrow Funded — Start Working on "${data.project_title}" 🚀`
        htmlContent = buildEscrowFundedHtml(recipient_name, data.project_title, data.amount)
        break
      }
      case 'milestone_released': {
        subject = `Milestone Payment of ${formatCurrency(data.amount)} Released 💵`
        htmlContent = buildMilestoneReleasedHtml(recipient_name, data.project_title, data.amount)
        break
      }
      case 'verification_approved': {
        subject = 'Identity Verification Approved ✅'
        htmlContent = buildVerificationEmailHtml(recipient_name, 'approved')
        break
      }
      case 'verification_rejected': {
        subject = 'Identity Verification Update 📋'
        htmlContent = buildVerificationEmailHtml(recipient_name, 'rejected', data.rejection_reason)
        break
      }
      case 'account_suspended': {
        subject = 'Account Suspended ⚠️'
        htmlContent = buildAccountSuspendedHtml(recipient_name, data.reason)
        break
      }
      case 'skills_courses': {
        subject = 'Skill courses matched to your new skills 📚'
        htmlContent = buildSkillsCoursesHtml(recipient_name, Array.isArray(data.skills) ? data.skills : [])
        break
      }
      case 'admin_message': {
        subject = String(data.subject || 'Message from Growlanzo')
        htmlContent = buildAdminMessageHtml(
          recipient_name,
          String(data.title || data.subject || 'Message from Growlanzo'),
          String(data.message || ''),
          data.cta_label ? String(data.cta_label) : undefined,
          data.cta_path ? String(data.cta_path) : undefined,
        )
        break
      }
      case 'support_ticket_created':
      case 'support_ticket_ack': {
        const ref = data.ticket_ref || data.ticket_id
        subject = `We received your support request ${ref ? `— ${ref}` : ''} ✅`
        htmlContent = buildSupportTicketHtml(recipient_name, String(ref ?? ''), data.subject, await supportTicketPath(recipient_email), Boolean(Deno.env.get('SUPPORT_INBOUND_SECRET')))
        break
      }
      case 'support_reply': {
        const ref = data.ticket_ref || data.ticket_id
        const statusLabels: Record<string, string> = {
          open: 'Open', acknowledged: 'Acknowledged', in_progress: 'In progress',
          awaiting_user: 'Awaiting your reply', escalated: 'Escalated',
          resolved: 'Resolved', closed: 'Closed',
        }
        subject = `New reply on your support ticket ${ref ? `— ${ref}` : ''}`
        htmlContent = buildSupportReplyHtml(
          recipient_name,
          String(ref ?? ''),
          String(data.subject ?? 'Support request'),
          statusLabels[String(data.status ?? 'in_progress')] ?? 'In progress',
          await supportTicketPath(recipient_email),
          Boolean(Deno.env.get('SUPPORT_INBOUND_SECRET')),
        )
        break
      }
      case 'support_resolved': {
        const ref = data.ticket_ref || data.ticket_id
        subject = `Your support ticket ${ref ? `— ${ref}` : ''} was resolved`
        htmlContent = buildSupportResolvedHtml(
          recipient_name,
          String(ref ?? ''),
          String(data.subject ?? 'Support request'),
          data.resolution_note ? String(data.resolution_note) : undefined,
          await supportTicketPath(recipient_email),
          Boolean(Deno.env.get('SUPPORT_INBOUND_SECRET')),
        )
        break
      }
      default: {
        return new Response(
          JSON.stringify({ error: `Unknown notification type: ${type}` }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    }

    // Send the email
    const emailSent = await sendNotificationEmail(recipient_email, recipient_name, subject, htmlContent, type, data)

    console.log(`Email notification ${type} — sent: ${emailSent}`)

    return new Response(
      JSON.stringify({
        success: true,
        email_sent: emailSent,
        type,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Email notifications error:', error)
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

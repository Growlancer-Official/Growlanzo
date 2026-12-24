// ═══════════════════════════════════════════════════════════════════════════
// Internal alerts — the PRIVATE ops inbox.
//
// The address below is an internal recipient only. It must NEVER be rendered
// in any user-facing surface: no page, no email body, no API response. The user
// sees the conversation in the app and a reply from the public support sender.
//
// Priority (Pro) support tickets are emailed here the moment they are opened,
// so the team is alerted without the user ever leaving the app.
// ═══════════════════════════════════════════════════════════════════════════

import { sendEmail } from './brevo.ts';
import { brandedEmailHtml } from './emailTemplates.ts';
import { getSender } from './emailSenders.ts';
import { siteUrl } from './site.ts';

/**
 * Private inbox for priority-ticket alerts. `INTERNAL_ALERT_EMAIL` overrides it
 * (edge-function secret); the default is the owner ops inbox.
 */
const ALERT_INBOX = (Deno.env.get('INTERNAL_ALERT_EMAIL') ?? 'growlanzo.own@gmail.com').trim();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface SupportTicketAlert {
  ticketId: string;
  ticketRef: string;
  subject: string;
  message: string;
  event: 'new_ticket' | 'new_reply';
  category: string;
  priority: string;
  userRole: string;
  userName?: string | null;
  userEmail?: string | null;
  plan: string;
}

/**
 * Email the private ops inbox about every new ticket and every new user
 * reply, so the owner sees the issue (and its unique ticket ID) without
 * opening the admin desk. Best-effort: a failed alert never blocks the user.
 */
export async function sendSupportTicketAlert(alert: SupportTicketAlert): Promise<boolean> {
  if (!ALERT_INBOX) return false;

  const adminUrl = siteUrl('/admin/support-tickets');
  const isReply = alert.event === 'new_reply';
  const ref = alert.ticketRef || alert.ticketId;
  const subject = `${isReply ? '[Support reply]' : '[New support ticket]'} ${ref} — ${alert.subject}`.slice(0, 180);
  const rows: Array<[string, string]> = [
    ['Ticket ID', ref],
    ['Type', isReply ? 'New reply from the user' : 'New support request'],
    ['From', `${alert.userName || 'User'}${alert.userEmail ? ` (${alert.userEmail})` : ''}`],
    ['Role', alert.userRole],
    ['Plan', alert.plan],
    ['Priority', alert.priority],
    ['Category', alert.category],
  ];

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 20px;">
      ${rows
        .map(
          ([label, value], index) =>
            `<tr>
              <td style="padding:11px 14px 11px 0;color:#8a938c;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;vertical-align:top;width:38%;${index ? 'border-top:1px solid #e6e4dc;' : ''}">${escapeHtml(label)}</td>
              <td style="padding:11px 0;color:#12211a;font-size:14px;font-weight:600;line-height:21px;vertical-align:top;word-break:break-word;${index ? 'border-top:1px solid #e6e4dc;' : ''}">${escapeHtml(value)}</td>
            </tr>`,
        )
        .join('')}
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 20px;">
      <tr>
        <td style="border-left:3px solid #14861f;background:#f1f8f1;padding:14px 16px;">
          <p style="margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#14861f;">${isReply ? 'Reply' : 'Issue'}</p>
          <p style="margin:0;font-size:13px;line-height:21px;color:#3d4a41;white-space:pre-wrap;">${escapeHtml(
            alert.message.slice(0, 4000),
          )}</p>
        </td>
      </tr>
    </table>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 16px;">
      <tr>
        <td style="background:#12211a;border-radius:4px;padding:15px 26px;">
          <a href="${escapeHtml(adminUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;color:#ffffff;text-decoration:none;font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;">Open the ticket &rarr;</a>
        </td>
      </tr>
    </table>
    <p style="margin:0;font-size:12px;line-height:19px;color:#8a938c;">
      Internal alert for the support desk. The user already has the ticket ID by email and sees every reply in the app.
    </p>`;
  const html = brandedEmailHtml({
    title: `${isReply ? 'New reply on' : 'New ticket'} ${ref}`,
    eyebrow: 'Support desk alert',
    preheader: `${isReply ? 'New reply' : 'New support ticket'} ${ref} — ${alert.subject}`,
    bodyHtml,
    tone: 'neutral',
  });

  const text = [
    `${isReply ? 'New reply on support ticket' : 'New support ticket'} ${ref}`,
    `Subject: ${alert.subject}`,
    `From: ${alert.userName || 'User'}${alert.userEmail ? ` (${alert.userEmail})` : ''}`,
    `Role: ${alert.userRole} · Plan: ${alert.plan} · Priority: ${alert.priority} · Category: ${alert.category}`,
    '',
    alert.message.slice(0, 4000),
    '',
    `Open: ${adminUrl}`,
  ].join('\n');

  return sendEmail({
    to: ALERT_INBOX,
    subject,
    html,
    text,
    sender: getSender('support'),
    senderKey: 'support',
    ...(alert.userEmail ? { replyTo: alert.userEmail } : {}),
    tags: ['support-ticket', alert.event],
  });
}

export interface PriorityTicketAlert {
  ticketId: string;
  subject: string;
  description: string;
  category: string;
  priority: string;
  userRole: string;
  userEmail?: string | null;
  plan: string;
}

/**
 * Email one internal alert for a priority ticket. Best-effort: a missing Brevo
 * key or a rejected send never blocks the user's reply in the app.
 */
export async function sendPriorityTicketAlert(alert: PriorityTicketAlert): Promise<boolean> {
  if (!ALERT_INBOX) return false;

  const adminUrl = siteUrl('/admin/support-tickets');
  const subject = `[Priority support] ${alert.subject}`.slice(0, 180);
  const rows: Array<[string, string]> = [
    ['Ticket', alert.ticketId],
    ['Plan', alert.plan],
    ['Priority', alert.priority],
    ['Role', alert.userRole],
    ['Category', alert.category],
    ['Opened by', alert.userEmail ?? 'not available'],
  ];

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 20px;">
      ${rows
        .map(
          ([label, value], index) =>
            `<tr>
              <td style="padding:11px 14px 11px 0;color:#8a938c;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;vertical-align:top;width:38%;${index ? 'border-top:1px solid #e6e4dc;' : ''}">${escapeHtml(label)}</td>
              <td style="padding:11px 0;color:#12211a;font-size:14px;font-weight:600;line-height:21px;vertical-align:top;word-break:break-word;${index ? 'border-top:1px solid #e6e4dc;' : ''}">${escapeHtml(value)}</td>
            </tr>`,
        )
        .join('')}
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 20px;">
      <tr>
        <td style="border-left:3px solid #b45309;background:#fdf6e8;padding:14px 16px;">
          <p style="margin:0;font-size:13px;line-height:21px;color:#3d4a41;white-space:pre-wrap;">${escapeHtml(
            alert.description.slice(0, 4000),
          )}</p>
        </td>
      </tr>
    </table>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 16px;">
      <tr>
        <td style="background:#12211a;border-radius:4px;padding:15px 26px;">
          <a href="${escapeHtml(adminUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;color:#ffffff;text-decoration:none;font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;">Open the ticket &rarr;</a>
        </td>
      </tr>
    </table>
    <p style="margin:0;font-size:12px;line-height:19px;color:#8a938c;">
      Reply to this email to answer the user from the support address. The user sees the reply in the app. Internal alert — do not forward.
    </p>`;
  const html = brandedEmailHtml({
    title: alert.subject,
    eyebrow: 'Priority support',
    preheader: `Priority support ticket ${alert.ticketId}`,
    bodyHtml,
    tone: 'warning',
  });

  const text = [
    `Priority support ticket`,
    `Subject: ${alert.subject}`,
    `Ticket: ${alert.ticketId}`,
    `Plan: ${alert.plan} · Priority: ${alert.priority} · Role: ${alert.userRole} · Category: ${alert.category}`,
    `Opened by: ${alert.userEmail ?? 'not available'}`,
    '',
    alert.description.slice(0, 4000),
    '',
    `Open: ${adminUrl}`,
  ].join('\n');

  return sendEmail({
    to: ALERT_INBOX,
    subject,
    html,
    text,
    sender: getSender('support'),
    senderKey: 'support',
    // The team can answer the user straight from the ops inbox.
    ...(alert.userEmail ? { replyTo: alert.userEmail } : {}),
    tags: ['priority-ticket'],
  });
}

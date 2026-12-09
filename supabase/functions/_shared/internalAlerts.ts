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

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:system-ui,-apple-system,'Segoe UI',Arial,sans-serif;color:#0f172a;">
  <div style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
    <div style="background:#065f46;color:#ffffff;padding:18px 22px;">
      <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.85;">Priority support · internal alert</div>
      <h1 style="margin:6px 0 0;font-size:18px;line-height:1.35;">${escapeHtml(alert.subject)}</h1>
    </div>
    <div style="padding:20px 22px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        ${rows
          .map(
            ([label, value]) =>
              `<tr><td style="padding:6px 0;color:#64748b;width:120px;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:6px 0;color:#0f172a;word-break:break-word;">${escapeHtml(value)}</td></tr>`,
          )
          .join('')}
      </table>
      <div style="margin-top:16px;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-size:13px;line-height:1.6;color:#334155;white-space:pre-wrap;">${escapeHtml(
        alert.description.slice(0, 4000),
      )}</div>
      <p style="margin:18px 0 0;">
        <a href="${escapeHtml(adminUrl)}" style="display:inline-block;padding:10px 18px;background:#059669;color:#ffffff;border-radius:10px;font-size:13px;font-weight:700;text-decoration:none;">Open the ticket</a>
      </p>
      <p style="margin:14px 0 0;font-size:12px;color:#64748b;line-height:1.6;">
        Reply to this email to answer the user directly from the support address. The user sees the reply in the app.
      </p>
    </div>
    <div style="padding:12px 22px;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;">
      Growlanzo internal alert. Do not forward this address to a user.
    </div>
  </div>
</body></html>`;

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

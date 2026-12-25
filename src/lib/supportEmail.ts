export const SUPPORT_EMAIL = 'support@growlanzo.com';

/**
 * Build the website "Email support" mailto link.
 *
 * With a ticketRef the subject carries the ticket ID, so the inbound webhook or
 * Zoho poller joins the email to the existing ticket. Without one, a signed-in
 * member's email from their registered address opens a new ticket automatically.
 * The body is a short prebuilt template so the first email already has the
 * details the AI desk needs to diagnose the issue.
 */
export function supportMailto(params: {
  ticketRef?: string | null;
  subject?: string;
  page?: string;
} = {}): string {
  const ref = String(params.ticketRef ?? '').trim().toUpperCase();
  const base = String(params.subject ?? 'Support request')
    .replace(/[<>"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'Support request';
  const subject = ref ? `[${ref}] ${base} — Growlanzo` : `${base} — Growlanzo`;
  const lines = [
    ...(ref ? [`Ticket ID: ${ref}`, ''] : []),
    'Hello Growlanzo Support,',
    '',
    'What is wrong:',
    '',
    '',
    'What I expected to happen:',
    '',
    '',
    `Page or screen: ${params.page ?? ''}`,
    '',
    'You can reply to this email with screenshots or more details.',
    'Never include your password, OTP, card number or CVV.',
  ];
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\n'))}`;
}

// ────────────────────────────────────────────────────────────────────────────
// security-alert-notify — real-time admin alert for security drift findings
//
// Called by pg_cron → pg_net with the shared CRON_SECRET bearer token
// (verify_jwt = false in config.toml). Reads the latest unresolved
// security_alerts and emails the admin via Brevo.
// ────────────────────────────────────────────────────────────────────────────

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { sendEmail } from '../_shared/brevo.ts';
import { brandedEmailHtml } from '../_shared/emailTemplates.ts';
import { getSender } from '../_shared/emailSenders.ts';
import { SITE_URL } from '../_shared/site.ts';

const ADMIN_EMAIL = Deno.env.get('ADMIN_EMAIL') ?? 'growlanzo.own@gmail.com';
const APP_URL = SITE_URL;

function escapeHtml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function buildAlertHtml(count: number, alerts: Array<{ severity: string; category: string; detail: string }>): string {
  const rows = alerts.slice(0, 10).map(a => `
    <tr>
      <td style="padding:10px 12px 10px 0;border-bottom:1px solid #e6e4dc;font-size:12px;color:#b3261e;font-weight:700;text-transform:uppercase;letter-spacing:.6px;vertical-align:top;">${escapeHtml(a.severity.toUpperCase())}</td>
      <td style="padding:10px 12px 10px 0;border-bottom:1px solid #e6e4dc;font-size:13px;color:#5d6b62;vertical-align:top;">${escapeHtml(a.category)}</td>
      <td style="padding:10px 0;border-bottom:1px solid #e6e4dc;font-size:13px;color:#12211a;vertical-align:top;word-break:break-word;">${escapeHtml(a.detail)}</td>
    </tr>
  `).join('');

  const bodyHtml = `
    <p style="margin:0 0 20px;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:27px;color:#5d6b62;">
      The hourly security scan found <strong style="color:#12211a;">${count} new finding(s)</strong> on the live database.
    </p>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px;">
      <tr>
        <th align="left" style="padding:0 12px 8px 0;font-size:11px;color:#8a938c;text-transform:uppercase;letter-spacing:1.2px;font-weight:700;">Severity</th>
        <th align="left" style="padding:0 12px 8px 0;font-size:11px;color:#8a938c;text-transform:uppercase;letter-spacing:1.2px;font-weight:700;">Category</th>
        <th align="left" style="padding:0 0 8px;font-size:11px;color:#8a938c;text-transform:uppercase;letter-spacing:1.2px;font-weight:700;">Detail</th>
      </tr>
      ${rows}
    </table>
    ${alerts.length > 10 ? `<p style="margin:0 0 18px;font-size:12px;color:#8a938c;">…and ${alerts.length - 10} more findings.</p>` : ''}
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 18px;">
      <tr>
        <td style="background:#b3261e;border-radius:4px;padding:15px 26px;" bgcolor="#b3261e">
          <a href="${APP_URL}/admin" target="_blank" rel="noopener noreferrer" style="display:inline-block;color:#ffffff;text-decoration:none;font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;">Open admin console &rarr;</a>
        </td>
      </tr>
    </table>
    <p style="margin:0;font-size:12px;line-height:19px;color:#8a938c;">
      Automated security monitoring. Resolve alerts in the admin console, or run <code>node scripts/security-audit.mjs</code>.
    </p>`;
  return brandedEmailHtml({
    title: 'Security drift detected',
    eyebrow: 'Security monitoring',
    preheader: `${count} new finding(s) on the live database`,
    bodyHtml,
    tone: 'danger',
  });
}

Deno.serve(async (req) => {
  // 🔐 CRON_SECRET check — only pg_cron (via pg_net) may call this.
  const expected = Deno.env.get('CRON_SECRET') ?? '';
  const auth = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  // Accepts the env CRON_SECRET or the DB cron_settings.cron_secret row, so a
  // one-sided secret rotation can never silently break the alert email again.
  let authorized = !!auth && !!expected && auth === expected;
  if (!authorized && auth) {
    try {
      const probe = createClient(
        Deno.env.get('SUPABASE_URL') ?? '',
        Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      );
      const { data } = await probe.from('cron_settings').select('value').eq('key', 'cron_secret').maybeSingle();
      authorized = !!data?.value && auth === (data.value as string);
    } catch {
      authorized = false;
    }
  }
  if (!authorized) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    );

    const { data: alerts, error } = await supabase
      .from('security_alerts')
      .select('severity, category, detail')
      .eq('is_resolved', false)
      .order('created_at', { ascending: false })
      .limit(25);

    if (error) throw error;
    const list = (alerts ?? []) as Array<{ severity: string; category: string; detail: string }>;
    if (!list.length) {
      return new Response(JSON.stringify({ success: true, emailed: false, reason: 'no unresolved alerts' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const critical = list.filter(a => a.severity === 'critical').length;
    const high = list.filter(a => a.severity === 'high').length;

    const emailed = await sendEmail({
      to: ADMIN_EMAIL,
      subject: `🚨 Growlanzo Security: ${critical} critical / ${high} high finding(s)`,
      html: buildAlertHtml(list.length, list),
      sender: getSender('security'),
    });

    return new Response(JSON.stringify({ success: true, emailed, count: list.length }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('security-alert-notify error:', err);
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});

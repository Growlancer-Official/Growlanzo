// ═══════════════════════════════════════════════════════════════════════════
// GROWLANZO — ADMIN CONSOLE CAPTURE (deck, production)
//
// Signs in as the demo admin (scripts/e2e/demo-admin.cjs) and captures the
// operator surfaces the investor deck needs: overview, users, projects,
// contracts, finance, withdrawals, disputes, support, verification, reports,
// team. Files land in artifacts/deck-2026-12/screens/.
//
// Run from a Playwright session that has `browser` in scope:
//   const D = require('<workspace>/scripts/e2e/deck-admin.cjs');
//   await D.capture(browser);
// ═══════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const J = require('./both-users-journey.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'deck-2026-12');
const SHOTS = path.join(OUT, 'screens');
const STATE = JSON.parse(fs.readFileSync(path.join(ROOT, 'artifacts', 'demo', 'accounts.json'), 'utf8'));
const VIEWPORT = { width: 1600, height: 900 };

function readEnv() {
  const out = {};
  for (const f of ['.env', '.env.local']) {
    try {
      for (const line of fs.readFileSync(path.join(ROOT, f), 'utf8').split(/\r?\n/)) {
        if (!line.includes('=') || line.trim().startsWith('#')) continue;
        const i = line.indexOf('=');
        const k = line.slice(0, i).trim();
        if (!(k in out)) out[k] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
      }
    } catch {
      /* absent */
    }
  }
  return out;
}
const ENV = readEnv();
const SUPABASE_URL = ENV.VITE_SUPABASE_URL;
const ANON = ENV.VITE_SUPABASE_ANON_KEY;

async function adminSession() {
  const { email, password } = STATE.logins.admin;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const json = await res.json().catch(() => null);
  if (!json?.access_token) throw new Error(`sign-in ${email}: ${res.status} ${JSON.stringify(json).slice(0, 160)}`);
  return json;
}

const ROUTES = [
  ['/admin', 'admin-overview'],
  ['/admin/users', 'admin-users'],
  ['/admin/projects', 'admin-projects'],
  ['/admin/contracts', 'admin-contracts'],
  ['/admin/payments', 'admin-payments'],
  ['/admin/finance', 'admin-finance'],
  ['/admin/withdrawals', 'admin-withdrawals'],
  ['/admin/disputes', 'admin-disputes'],
  ['/admin/support-tickets', 'admin-support'],
  ['/admin/identity-verification', 'admin-identity'],
  ['/admin/reports', 'admin-reports'],
  ['/admin/team', 'admin-team'],
];

async function facts(page) {
  return page
    .evaluate(() => {
      const main = document.querySelector('main') || document.body;
      const text = (main.innerText || '').replace(/\s+/g, ' ').trim();
      return {
        url: location.pathname + location.search,
        h1: (document.querySelector('h1')?.textContent || '').replace(/\s+/g, ' ').trim(),
        rows: document.querySelectorAll('tbody tr').length,
        text: text.slice(0, 3000),
        rupees: (text.match(/₹\s?[\d,]+/g) || []).length,
      };
    })
    .catch(() => ({ url: '', h1: '', rows: 0, text: '', rupees: 0 }));
}

async function dismiss(page) {
  await page.getByRole('button', { name: /Reject optional/i }).first().click({ timeout: 1500 }).catch(() => {});
  await page.locator('[aria-label="Close cookie notice"], [aria-label="Close cookie preferences"]').first().click({ timeout: 1500 }).catch(() => {});
  await page.addStyleTag({ content: '.fixed.z-\\[60\\], [aria-label="Close cookie notice"] { display: none !important; }' }).catch(() => {});
  await page.waitForTimeout(300);
}

async function capture(browser, opts = {}) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const session = await adminSession();
  const { context, page } = await J._internals.newPage(browser, session, VIEWPORT);
  const report = { generatedAt: new Date().toISOString(), base: J.BASE, pages: [] };
  const slice = ROUTES.slice(opts.from ?? 0, opts.to ?? 99);
  let n = opts.start ?? 1;
  try {
    for (const [route, name] of slice) {
      await J._internals.bootAuthed(page, route);
      await dismiss(page);
      await page.waitForTimeout(900);
      const f = await facts(page);
      const file = path.join(SHOTS, `${String(n).padStart(2, '0')}-${name}.png`);
      await page.screenshot({ path: file, fullPage: false });
      report.pages.push({ ...f, name, shot: path.basename(file), signedIn: !/admin sign in|sign in to continue/i.test(f.text) });
      console.log(`${f.rows > 0 || f.rupees > 0 ? '✓' : '·'} ${route} — ${f.h1 || '(no h1)'} rows=${f.rows} ₹=${f.rupees}`);
      n += 1;
    }
  } finally {
    await context.close().catch(() => {});
    const file = path.join(OUT, 'admin-audit.json');
    let prev = { pages: [] };
    try {
      prev = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      /* new */
    }
    const byName = new Map(prev.pages.map((p) => [p.name, p]));
    for (const p of report.pages) byName.set(p.name, p);
    report.pages = [...byName.values()];
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
  }
  return report;
}

module.exports = { capture, ROUTES };

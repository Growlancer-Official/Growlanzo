// ═══════════════════════════════════════════════════════════════════════════
// GROWLANZO — DEMO SURFACE AUDIT
//
// Walks the real production site as the demo client and demo freelancer and
// records, per section: heading, whether real rows rendered, which empty-state
// copy appeared, and the rupee figures on screen. Screenshots land in
// artifacts/demo/shots/ for the investor deck.
//
// Run from a Playwright session that has `browser` in scope:
//   const A = require('<workspace>/scripts/e2e/demo-audit.cjs');
//   await A.public(browser);
//   await A.client(browser, { from: 0, to: 8 });
//   await A.freelancer(browser, { from: 0, to: 8 });
//   await A.finish();
// ═══════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const J = require('./both-users-journey.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'demo');
const SHOTS = path.join(OUT, 'shots');
const STATE = JSON.parse(fs.readFileSync(path.join(OUT, 'accounts.json'), 'utf8'));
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

// The journey helper signs in with its own throwaway password; the demo cast has
// a different one, so authenticate from the seeded login record.
async function demoSession(role) {
  const key = role === 'client' ? 'c1' : 'f1';
  const { email, password } = STATE.logins[key];
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const json = await res.json().catch(() => null);
  if (!json?.access_token) throw new Error(`sign-in ${email}: ${res.status} ${JSON.stringify(json).slice(0, 160)}`);
  return json;
}

const EMPTY_HINTS = [
  /no\s+[a-z ]{2,30}\s+(yet|found|available)/i,
  /nothing\s+(here|yet)/i,
  /be the first/i,
  /start by\s+[a-z]/i,
  /haven'?t\s+[a-z ]+\s+yet/i,
  /you don'?t have any/i,
  /no results/i,
];

const PUBLIC_ROUTES = [
  ['/', 'home', true],
  ['/freelancers', 'talent', true],
  ['/services', 'services-catalogue', true],
  ['/pricing', 'pricing', false],
  ['/how-it-works', 'how-it-works', false],
];

const CLIENT_ROUTES = [
  ['/client', 'dashboard'],
  ['/client/matches', 'ai-matches'],
  ['/client/projects', 'projects'],
  ['/client/proposals', 'proposals'],
  ['/client/contracts', 'contracts'],
  ['/client/payments', 'payments'],
  ['/client/workspace?contract=' + (Object.values(STATE.deals)[0]?.contractId || ''), 'workspace'],
  ['/client/team-projects', 'team-projects'],
  [`/client/team-projects/${STATE.teamProjectId}`, 'team-project-detail'],
  ['/client/reviews', 'reviews'],
  ['/client/analytics', 'analytics'],
  ['/client/referrals', 'referrals'],
  ['/client/invites', 'invites'],
  ['/client/notifications', 'notifications'],
  ['/client/settings', 'settings'],
  ['/client/verification', 'verification'],
  ['/client/support-tickets', 'support'],
  ['/client/find-talent', 'find-talent'],
  ['/client/ai-assistant', 'ai-assistant'],
  ['/client/premium', 'premium'],
  ['/client/post', 'post-project'],
];

const FREELANCER_ROUTES = [
  ['/dashboard', 'dashboard'],
  ['/dashboard/feed', 'feed'],
  ['/dashboard/proposals', 'proposals'],
  ['/dashboard/contracts', 'contracts'],
  ['/dashboard/workspace?contract=' + (Object.values(STATE.deals)[0]?.contractId || ''), 'workspace'],
  ['/dashboard/wallet', 'wallet'],
  ['/dashboard/services', 'services'],
  ['/dashboard/portfolio', 'portfolio'],
  ['/dashboard/profile', 'profile'],
  ['/dashboard/analytics', 'analytics'],
  ['/dashboard/referrals', 'referrals'],
  ['/dashboard/notifications', 'notifications'],
  ['/dashboard/invites', 'invites'],
  ['/dashboard/time-tracking', 'time-tracking'],
  ['/dashboard/disputes', 'disputes'],
  ['/dashboard/support-tickets', 'support'],
  ['/dashboard/identity-verification', 'verification'],
  ['/dashboard/pro', 'premium'],
  ['/dashboard/ai-assistant', 'ai-assistant'],
  ['/dashboard/certifications', 'certifications'],
  ['/dashboard/contests', 'contests'],
];

function state() {
  try {
    return JSON.parse(fs.readFileSync(path.join(OUT, 'audit.json'), 'utf8'));
  } catch {
    return { generatedAt: new Date().toISOString(), base: J.BASE, pages: [] };
  }
}
function save(s) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'audit.json'), JSON.stringify(s, null, 2));
}
function record(entry) {
  const s = state();
  s.pages = s.pages.filter((p) => !(p.role === entry.role && p.route === entry.route));
  s.pages.push(entry);
  s.updatedAt = new Date().toISOString();
  s.summary = {
    total: s.pages.length,
    withEmptyState: s.pages.filter((p) => p.empty.length).length,
    withRupees: s.pages.filter((p) => p.rupees > 0).length,
    errors: s.pages.filter((p) => p.errors.length).length,
  };
  save(s);
  console.log(`${entry.empty.length ? '·' : '✓'} ${entry.role} ${entry.route} — ${entry.h1 || '(no h1)'}${entry.empty.length ? ' :: ' + entry.empty.join(' | ') : ''}`);
}

async function dismiss(page) {
  await page.getByRole('button', { name: /Reject optional/i }).first().click({ timeout: 1500 }).catch(() => {});
  await page.locator('[aria-label="Close cookie notice"], [aria-label="Close cookie preferences"]').first().click({ timeout: 1500 }).catch(() => {});
  await page.addStyleTag({ content: '.fixed.z-\\[60\\], [aria-label="Close cookie notice"] { display: none !important; }' }).catch(() => {});
  await page.waitForTimeout(300);
}

async function facts(page) {
  return page.evaluate(() => {
    const main = document.querySelector('main') || document.body;
    const text = (main.innerText || '').replace(/\s+/g, ' ').trim();
    const headings = [...document.querySelectorAll('h1,h2')].slice(0, 6).map((h) => (h.textContent || '').trim()).filter(Boolean);
    const rows = document.querySelectorAll('tbody tr').length;
    const cards = document.querySelectorAll('[class*="rounded"][class*="border"]').length;
    return {
      url: location.pathname + location.search,
      h1: (document.querySelector('h1')?.textContent || '').replace(/\s+/g, ' ').trim(),
      headings,
      text: text.slice(0, 6000),
      rows,
      cards,
      rupees: (text.match(/₹\s?[\d,]+/g) || []).length,
      signIn: /sign in to|log in to/i.test(text),
    };
  }).catch(() => ({ url: '', h1: '', headings: [], text: '', rows: 0, cards: 0, rupees: 0, signIn: false }));
}

async function visit(page, route) {
  await J._internals.bootAuthed(page, route);
  await dismiss(page);
  await page.waitForTimeout(900);
}

async function shot(page, n, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, `${String(n).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  return path.basename(file);
}

async function publicPages(browser) {
  const context = await browser.newContext({ viewport: VIEWPORT, locale: 'en-IN' });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const results = [];
  let i = 1;
  try {
    for (const [route, name, wantShot] of PUBLIC_ROUTES) {
      await page.goto(`${J.BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      await dismiss(page);
      await page.waitForTimeout(2500);
      const f = await facts(page);
      const empty = EMPTY_HINTS.map((re) => (f.text.match(re) || [])[0]).filter(Boolean);
      const entry = {
        role: 'public',
        route,
        name,
        url: f.url,
        h1: f.h1,
        headings: f.headings,
        rows: f.rows,
        cards: f.cards,
        rupees: f.rupees,
        empty: [...new Set(empty)],
        signIn: false,
        errors: [],
        snippet: f.text.slice(0, 700),
        at: new Date().toISOString(),
        screenshot: wantShot ? await shot(page, i, `public-${name}`) : null,
      };
      record(entry);
      results.push(entry);
      i++;
    }
  } finally {
    await context.close().catch(() => {});
  }
  return results;
}

// ── the production page needs a session in localStorage; J.newPage handles it,
// but it requires a real `browser` object. This wrapper reuses its shape.
async function withDemo(browser, role, fn) {
  const session = await demoSession(role);
  const ctx = await browser.newContext({ viewport: VIEWPORT, locale: 'en-IN' });
  await ctx.addInitScript(
    ([key, value]) => {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* blocked */
      }
    },
    [J._internals.STORAGE_KEY, JSON.stringify(session)],
  );
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  try {
    return await fn(page);
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function roleWalk(browser, role, opts) {
  const routes = role === 'client' ? CLIENT_ROUTES : FREELANCER_ROUTES;
  return withDemo(browser, role, async (page) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e && e.message).slice(0, 200)));
    const slice = routes.slice(opts?.from ?? 0, opts?.to ?? 99);
    let i = opts?.startAt ?? 1;
    const results = [];
    for (const [route, name] of slice) {
      errors.length = 0;
      await visit(page, route);
      const f = await facts(page);
      const empty = EMPTY_HINTS.map((re) => (f.text.match(re) || [])[0]).filter(Boolean);
      const entry = {
        role,
        route,
        name,
        url: f.url,
        h1: f.h1,
        headings: f.headings,
        rows: f.rows,
        cards: f.cards,
        rupees: f.rupees,
        empty: [...new Set(empty.map((e) => e.slice(0, 90)))],
        signIn: f.signIn,
        errors: [...errors],
        snippet: f.text.slice(0, 900),
        at: new Date().toISOString(),
        screenshot: opts?.shots === false ? null : await shot(page, i, `${role}-${name}`),
      };
      record(entry);
      results.push(entry);
      i++;
    }
    return results;
  });
}

const client = (browser, opts) => roleWalk(browser, 'client', opts);
const freelancer = (browser, opts) => roleWalk(browser, 'freelancer', opts);

function finish() {
  const s = state();
  console.log(JSON.stringify(s.summary || {}, null, 2));
  return s.summary;
}

module.exports = { publicPages, client, freelancer, finish, CLIENT_ROUTES, FREELANCER_ROUTES, _debug: { demoSession, withDemo } };

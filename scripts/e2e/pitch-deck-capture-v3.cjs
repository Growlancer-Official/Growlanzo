// ═══════════════════════════════════════════════════════════════════════════
// GROWLANZO — PITCH DECK CAPTURE v3 (live production)
//
// Walks BOTH sides of the marketplace from overview to logout, records what the
// page actually showed (h1, data-bearing text, real ₹ values) and captures a
// 1600×900 screenshot per stage. The walk report is written to
// artifacts/pitch-deck/walk-v3.json so the deck can be built from evidence.
//
// Run through the cloud browser:
//   const cap = require('<workspace>/scripts/e2e/pitch-deck-capture-v3.cjs');
//   await cap.walkClient(browser);
// ═══════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'investor-pitch-deck', 'screenshots-v3');
const REPORT = path.join(ROOT, 'artifacts', 'pitch-deck', 'walk-v3.json');
const VIEWPORT = { width: 1600, height: 900 };

function state() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'artifacts', 'pitch-deck', 'state.json'), 'utf8'));
}

function mergeRows(section, rows) {
  let report = { sections: {} };
  try { report = JSON.parse(fs.readFileSync(REPORT, 'utf8')); } catch { /* new */ }
  const prev = report.sections?.[section] || [];
  const byName = new Map(prev.map((r) => [r.name, r]));
  for (const r of rows) byName.set(r.name, r);
  const merged = [...byName.values()];
  saveReport(section, merged);
  return merged;
}

function saveReport(section, rows) {
  let report = { generatedAt: new Date().toISOString(), base: 'https://www.growlanzo.com', sections: {} };
  try { report = JSON.parse(fs.readFileSync(REPORT, 'utf8')); } catch { /* new */ }
  report.generatedAt = new Date().toISOString();
  report.sections[section] = rows;
  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
}

async function shot(page, name) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file });
  return path.basename(file);
}

async function dismiss(page) {
  await page.getByRole('button', { name: /Reject optional|Accept all/i }).first().click({ timeout: 1200 }).catch(() => {});
  await page.locator('[aria-label="Close cookie notice"], [aria-label="Close cookie preferences"], [aria-label="Dismiss"]').first()
    .click({ timeout: 1200 }).catch(() => {});
  await page.addStyleTag({ content: '.fixed.z-\\[60\\], [aria-label="Close cookie notice"], [role="dialog"][aria-label*="cookie" i] { display: none !important; }' }).catch(() => {});
  await page.waitForTimeout(200);
}

// Wait until the page has settled into real content: no boot overlay, main text
// present and stable, and no visible "loading" placeholder left behind.
async function settle(page, expect) {
  await page.waitForFunction(() => !document.getElementById('boot-overlay'), { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => {
    const main = document.querySelector('main');
    return (main ? main.innerText.trim().length : document.body.innerText.trim().length) > 250;
  }, { timeout: 20000 }).catch(() => {});
  if (expect) await page.getByText(expect, { exact: false }).first().waitFor({ timeout: 12000 }).catch(() => {});
  for (let i = 0; i < 14; i++) {
    const busy = await page.evaluate(() => /^\s*loading/i.test(document.body.innerText.trim()) || !!document.querySelector('[aria-busy="true"]')).catch(() => false);
    if (!busy) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(900);
}

async function facts(page) {
  return page.evaluate(() => {
    const text = (document.querySelector('main')?.innerText || document.body.innerText || '').replace(/\s+/g, ' ').trim();
    const money = Array.from(new Set(text.match(/₹\s?[\d,]+/g) || [])).slice(0, 14);
    return {
      path: location.pathname + location.search,
      h1: (document.querySelector('h1')?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120),
      title: document.title,
      chars: text.length,
      money,
      hasLoading: /^\s*loading/i.test(text) || /spinner/i.test(text.slice(0, 300)),
      sample: text.slice(0, 700),
    };
  }).catch(() => ({ path: '', h1: '', title: '', chars: 0, money: [], hasLoading: true, sample: '' }));
}

async function step(page, rows, name, route, opts = {}) {
  const { expect, auth = true, before, settleMs = 0 } = opts;
  if (auth) await J.bootAuthed(page, route);
  else {
    await page.goto(`${J.BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(1200);
  }
  await dismiss(page);
  await settle(page, expect);
  if (settleMs) await page.waitForTimeout(settleMs);
  if (before) await before(page);
  await dismiss(page);
  const f = await facts(page);
  f.file = await shot(page, name);
  rows.push({ name, route, ...f });
  return f;
}

function withSession(browser, email) {
  return (async () => {
    const session = await J.sessionFor(email, true);
    return J.newPage(browser, session, VIEWPORT);
  })();
}

let J;

function init(deck) {
  J = Object.assign({ BASE: deck.BASE }, deck._internals);
}

// ── public pages ──────────────────────────────────────────────────────────
async function walkPublic(browser, deck) {
  init(deck);
  const rows = [];
  const context = await browser.newContext({ viewport: VIEWPORT, locale: 'en-IN' });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('dialog', (d) => d.accept().catch(() => {}));
  try {
    await step(page, rows, '01-homepage', '/', { auth: false, expect: 'Growlanzo' });
    await step(page, rows, '02-how-it-works', '/how-it-works', { auth: false, expect: 'How' });
    await step(page, rows, '03-india-value', '/', {
      auth: false,
      before: async (p) => { await p.evaluate(() => { const el = document.getElementById('why-growlanzo'); if (el) window.scrollTo(0, el.offsetTop - 80); }); await p.waitForTimeout(900); },
    });
    await step(page, rows, '04-browse-freelancers', '/freelancers', { auth: false, expect: 'freelancer' });
    await step(page, rows, '05-pricing', '/pricing', { auth: false, expect: '5%' });
    const st = state();
    await step(page, rows, '06-public-profile', `/freelancer/${st.accounts['deck.f001@growlanzo.test'].id}`, { auth: false });
  } finally {
    await context.close().catch(() => {});
  }
  saveReport('public', rows);
  return rows;
}

// ── client: overview → post → AI match → proposals → escrow → payments →
//    workspace → notifications → settings → logout ─────────────────────────
async function logoutStep(page, rows, name, route) {
  await J.bootAuthed(page, route);
  await dismiss(page);
  await settle(page);
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((el) => /^logout$/i.test((el.innerText || '').trim()));
    b?.click();
  }).catch(() => {});
  await page.waitForTimeout(2500);
  const signedOut = await page.evaluate(() => !Object.keys(localStorage).some((k) => k.includes('auth-token') && (localStorage.getItem(k) || '').includes('access_token'))).catch(() => false);
  await page.goto(`${J.BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  await settle(page);
  const f = await facts(page);
  f.name = name;
  f.route = route;
  f.signedOut = signedOut;
  f.file = await shot(page, name);
  f.note = signedOut ? 'session cleared; protected route bounced' : 'session NOT cleared';
  rows.push(f);
  return f;
}

function clientPlan(st) {
  const checkout = st.projects.find((p) => p.key === 'checkout');
  return [
    { name: '10-client-overview', route: '/client', opts: { expect: 'Nova Retail' } },
    { name: '11-client-post-project', route: '/client/post', opts: { expect: 'budget' } },
    {
      name: '12-client-ai-matching',
      route: `/client/matches?project_id=${checkout.projectId}`,
      opts: {
        before: async (p) => { await p.waitForTimeout(3500); await settle(p); },
      },
    },
    { name: '13-client-projects', route: '/client/projects', opts: { expect: checkout.title } },
    { name: '14-client-proposals', route: '/client/proposals', opts: {} },
    { name: '15-client-contracts', route: '/client/contracts', opts: {} },
    { name: '16-client-payments', route: '/client/payments', opts: { expect: 'invoice' } },
    { name: '17-client-workspace', route: `/client/workspace?contract=${checkout.contractId}`, opts: { expect: 'Milestone' } },
    { name: '18-client-notifications', route: '/client/notifications', opts: {} },
    { name: '19-client-settings', route: '/client/settings', opts: {} },
  ];
}

async function walkClient(browser, deck, opts = {}) {
  init(deck);
  const plan = clientPlan(state());
  const from = opts.from ?? 0;
  const to = opts.to ?? plan.length;
  const { context, page } = await withSession(browser, 'deck.c001@growlanzo.test');
  let rows = [];
  try {
    for (const s of plan.slice(from, to)) {
      await step(page, rows, s.name, s.route, s.opts);
    }
    if (to >= plan.length) await logoutStep(page, rows, '20-client-logged-out', '/client');
  } finally {
    await context.close().catch(() => {});
  }
  rows = mergeRows('client', rows);
  return rows;
}

// ── freelancer: overview → feed → AI assistant → proposals → contracts →
//    wallet → workspace → notifications → profile → analytics → logout ─────
function freelancerPlan(st) {
  const checkout = st.projects.find((p) => p.key === 'checkout');
  return [
    { name: '30-freelancer-overview', route: '/dashboard', opts: { expect: 'Aarav' } },
    { name: '31-freelancer-feed', route: '/dashboard/feed', opts: { expect: 'project' } },
    { name: '32-freelancer-ai-assistant', route: '/dashboard/ai-assistant', opts: {} },
    { name: '33-freelancer-proposals', route: '/dashboard/proposals', opts: {} },
    { name: '34-freelancer-contracts', route: '/dashboard/contracts', opts: {} },
    { name: '35-freelancer-wallet', route: '/dashboard/wallet', opts: { expect: '55,100' } },
    { name: '36-freelancer-workspace', route: `/dashboard/workspace?contract=${checkout.contractId}`, opts: { expect: 'drop-off' } },
    { name: '37-freelancer-notifications', route: '/dashboard/notifications', opts: {} },
    { name: '38-freelancer-profile', route: '/dashboard/profile', opts: { expect: 'Budget' } },
    { name: '39-freelancer-analytics', route: '/dashboard/analytics', opts: {} },
  ];
}

async function walkFreelancer(browser, deck, opts = {}) {
  init(deck);
  const plan = freelancerPlan(state());
  const from = opts.from ?? 0;
  const to = opts.to ?? plan.length;
  const { context, page } = await withSession(browser, 'deck.f001@growlanzo.test');
  let rows = [];
  try {
    for (const s of plan.slice(from, to)) {
      await step(page, rows, s.name, s.route, s.opts);
    }
    if (to >= plan.length) await logoutStep(page, rows, '40-freelancer-logged-out', '/dashboard');
  } finally {
    await context.close().catch(() => {});
  }
  rows = mergeRows('freelancer', rows);
  return rows;
}

// ── second client (different project, different AI scores) ────────────────
async function walkSecondClient(browser, deck) {
  init(deck);
  const st = state();
  const api = st.projects.find((p) => p.key === 'api');
  const { context, page } = await withSession(browser, 'deck.c002@growlanzo.test');
  const rows = [];
  try {
    await step(page, rows, '50-second-client-overview', '/client', { expect: 'Zenith' });
    await step(page, rows, '51-second-client-matching', '/client/matches', {
      expect: api.title,
      before: async (p) => {
        await p.getByText(api.title, { exact: false }).first().click({ timeout: 8000 }).catch(() => {});
        await p.waitForTimeout(4000);
        await settle(p);
      },
    });
  } finally {
    await context.close().catch(() => {});
  }
  saveReport('second-client', rows);
  return rows;
}

module.exports = { walkPublic, walkClient, walkFreelancer, walkSecondClient, OUT, REPORT };

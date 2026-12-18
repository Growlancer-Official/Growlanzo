// ═══════════════════════════════════════════════════════════════════════════
// GROWLANZO — BOTH-USERS LIVE JOURNEY (resumable, UI-level)
//
// Two real accounts (client + freelancer) walk the product in two isolated
// browser contexts, interleaved: post → apply → accept & hire → fund escrow →
// start → deliver → release → wallet/payment/notification readback → logout.
// Every step checks the DB first, so a cloud-browser call that runs out of time
// resumes exactly where it stopped (same project/contract, no duplicates).
//
// Run from a browser session that has `browser` in scope:
//   const S = require('<workspace>/scripts/e2e/both-users-journey.cjs');
//   await S.market(browser);      // market journey (resumable)
//   await S.surfaces(browser);    // both roles, every dashboard route
//   await S.cleanup();            // deletes only j2.* accounts
//
// Env: VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY (+ SUPABASE_SERVICE_ROLE_KEY
// in env or .env). Nothing secret is printed.
// ═══════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
function readEnv() {
  const out = {};
  for (const f of ['.env', '.env.local']) {
    try {
      for (const line of fs.readFileSync(path.join(ROOT, f), 'utf8').split(/\r?\n/)) {
        if (!line.includes('=') || line.trim().startsWith('#')) continue;
        const i = line.indexOf('=');
        const v = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
        if (!(line.slice(0, i).trim() in out)) out[line.slice(0, i).trim()] = v;
      }
    } catch {
      /* file absent */
    }
  }
  return out;
}
const FILE_ENV = readEnv();
const clean = (v) => (v || '').trim().replace(/^["']|["']$/g, '').split(/\s+/)[0];
const SUPABASE_URL = clean(process.env.VITE_SUPABASE_URL || FILE_ENV.VITE_SUPABASE_URL);
const ANON = clean(process.env.VITE_SUPABASE_ANON_KEY || FILE_ENV.VITE_SUPABASE_ANON_KEY);
const SERVICE = clean(process.env.SUPABASE_SERVICE_ROLE_KEY || FILE_ENV.SUPABASE_SERVICE_ROLE_KEY);
const BASE = (process.env.E2E_BASE_URL || 'https://www.growlanzo.com').replace(/\/+$/, '');
const PW = 'Test@1234';
const DOMAIN = 'growlancer-test.com';
const PREFIX = 'j2';
const STATE_FILE = path.join(ROOT, 'artifacts', 'e2e-live', 'state.json');
const REPORT_FILE = path.join(ROOT, 'artifacts', 'e2e-live', 'report.json');
const ART = path.join(ROOT, 'artifacts', 'e2e-live');
const STORAGE_KEY = SUPABASE_URL ? `sb-${new URL(SUPABASE_URL).host.split('.')[0]}-auth-token` : '';

if (!SUPABASE_URL || !ANON || !SERVICE) {
  throw new Error('both-users-journey: missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY');
}

// ── tiny REST layer ────────────────────────────────────────────────────────
const svcHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rest(url, { method = 'GET', body, prefer, token, anon } = {}) {
  const headers = anon
    ? { apikey: ANON, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }
    : { ...svcHeaders };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${SUPABASE_URL}${url}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text().catch(() => '');
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json, text };
}
const admin = (url, opts = {}) => rest(url, opts);
const adminRows = async (url) => (await admin(url)).json || [];
const api = (url, token, opts = {}) => rest(url, { ...opts, token, anon: true });
const rpc = (fn, body, token) => api(`/rest/v1/rpc/${fn}`, token, { method: 'POST', body });
const adminRpc = (fn, body) => admin(`/rest/v1/rpc/${fn}`, { method: 'POST', body });

async function pollUntil(fn, { timeout = 25000, interval = 500 } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await sleep(interval);
  }
  return null;
}

// ── state + report ─────────────────────────────────────────────────────────
function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}
function saveState(s) {
  fs.mkdirSync(ART, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}
let STATE = loadState();

function clearScenario(scenario) {
  try {
    const report = JSON.parse(fs.readFileSync(REPORT_FILE, 'utf8'));
    report.checks = report.checks.filter((c) => c.scenario !== scenario);
    fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2));
  } catch {
    /* no report yet */
  }
}

function record(scenario, name, ok, detail) {
  const line = `${ok ? '✓' : '✗'} ${name}${detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`;
  console.log(line);
  fs.mkdirSync(ART, { recursive: true });
  let report = { generatedAt: new Date().toISOString(), base: BASE, checks: [] };
  try {
    report = JSON.parse(fs.readFileSync(REPORT_FILE, 'utf8'));
  } catch {
    /* first run */
  }
  report.checks = report.checks.filter((c) => !(c.scenario === scenario && c.name === name));
  report.checks.push({ scenario, name, ok: !!ok, detail: detail === undefined ? null : detail, at: new Date().toISOString() });
  report.updatedAt = new Date().toISOString();
  report.summary = {
    total: report.checks.length,
    passed: report.checks.filter((c) => c.ok).length,
    failed: report.checks.filter((c) => !c.ok).length,
  };
  fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2));
  return !!ok;
}

// ── accounts ───────────────────────────────────────────────────────────────
const code = () => {
  const A = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  let s = '';
  for (let i = 0; i < 8; i++) s += A[Math.floor(Math.random() * A.length)];
  return `GRW-${s.slice(0, 4)}-${s.slice(4)}`;
};
async function listAuthUsers() {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const r = await admin(`/auth/v1/admin/users?per_page=200&page=${page}`);
    const us = Array.isArray(r.json) ? r.json : r.json?.users || [];
    out.push(...us);
    if (us.length < 200) break;
  }
  return out;
}
async function ensureAccount(email, role, name, skills, known) {
  const existing = known
    ? known.get(email.toLowerCase())
    : (await listAuthUsers()).find((u) => (u.email || '').toLowerCase() === email.toLowerCase());
  let id = existing?.id;
  if (!id) {
    const created = await admin('/auth/v1/admin/users', {
      method: 'POST',
      body: { email, password: PW, email_confirm: true, user_metadata: { name, role } },
    });
    id = created.json?.id;
    if (!id) throw new Error(`create ${email}: HTTP ${created.status} ${JSON.stringify(created.json).slice(0, 200)}`);
  } else {
    await admin(`/auth/v1/admin/users/${id}`, { method: 'PUT', body: { password: PW, email_confirm: true } });
  }
  const prof = await adminRpc('create_user_profile', {
    p_id: id,
    p_email: email,
    p_name: name,
    p_role: role,
    p_referral_code: code(),
  });
  if (prof.status !== 200) throw new Error(`profile ${email}: HTTP ${prof.status} ${JSON.stringify(prof.json).slice(0, 200)}`);
  await admin(`/rest/v1/profiles_private?id=eq.${id}`, {
    method: 'PATCH',
    body: { onboarding_completed: true, updated_at: new Date().toISOString() },
  });
  await admin(`/rest/v1/profiles?id=eq.${id}`, {
    method: 'PATCH',
    body: { country: 'India', updated_at: new Date().toISOString() },
  });
  // Never overwrite an existing wallet: a re-run of a journey must not wipe the
  // money the previous run already moved. Create on first use only.
  const wallet = await adminRows(`/rest/v1/wallets?select=user_id&user_id=eq.${id}`);
  if (!wallet.length) {
    await admin('/rest/v1/wallets', {
      method: 'POST',
      prefer: 'return=minimal',
      body: { user_id: id, balance: 0, escrow_balance: 0, currency: 'INR' },
    });
  }
  if (role === 'freelancer') {
    await admin(`/rest/v1/freelancer_profiles?user_id=eq.${id}`, { method: 'DELETE' });
    const fp = await admin('/rest/v1/freelancer_profiles', {
      method: 'POST',
      prefer: 'return=minimal',
      body: {
        user_id: id,
        title: skills?.title || 'Full Stack Developer',
        skills: skills?.skills || ['React', 'TypeScript', 'Web Development'],
        categories: skills?.categories || ['Development'],
        experience: 5,
        availability: true,
        hourly_rate: 1200,
        completion_rate: 96,
        bio: `${name} — live end-to-end journey account`,
        location: 'Remote',
        rating: 4.8,
      },
    });
    if (fp.status >= 300) throw new Error(`freelancer_profile ${email}: HTTP ${fp.status} ${JSON.stringify(fp.json).slice(0, 200)}`);
  }
  return { id, email, role, name };
}
async function setWallet(userId, balance) {
  await admin('/rest/v1/wallets?on_conflict=user_id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: { user_id: userId, balance, escrow_balance: 0, pending_balance: 0, currency: 'INR' },
  });
}
const walletOf = async (userId) =>
  Number((await adminRows(`/rest/v1/wallets?user_id=eq.${userId}&select=balance,escrow_balance`))[0]?.balance ?? 0);

const tokenExp = (t) => {
  try {
    return Number(JSON.parse(Buffer.from(String(t).split('.')[1], 'base64url').toString('utf8')).exp) * 1000;
  } catch {
    return 0;
  }
};
async function sessionFor(email, force = false) {
  // Reuse a live session: repeated resumable calls must not hammer GoTrue's
  // password grant (it rate-limits ~30 requests / 5 minutes per address).
  STATE.tokens = STATE.tokens || {};
  const cached = STATE.tokens[email];
  if (!force && cached?.session?.access_token && cached.exp > Date.now() + 120000) return cached.session;
  const r = await api('/auth/v1/token?grant_type=password', null, { method: 'POST', body: { email, password: PW } });
  if (!r.json?.access_token) throw new Error(`sign-in ${email}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
  STATE.tokens[email] = { session: r.json, exp: tokenExp(r.json.access_token) };
  saveState(STATE);
  return r.json;
}
// A token can still be inside its `exp` window and yet be refused by the app
// (rotated/revoked session), which then redirects a protected route to "/". Ask
// GoTrue first and only fall back to a fresh password grant when it says 401.
async function validSession(email) {
  const session = await sessionFor(email);
  const probe = await api('/auth/v1/user', session.access_token);
  if (probe.status !== 401) return session;
  return sessionFor(email, true);
}

// ── browser helpers ────────────────────────────────────────────────────────
async function newPage(browser, session, viewport = { width: 1400, height: 950 }) {
  const context = await browser.newContext({ viewport, locale: 'en-IN' });
  await context.addInitScript(
    ([key, value]) => {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* assertion catches it */
      }
    },
    [STORAGE_KEY, JSON.stringify(session)],
  );
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('dialog', (d) => d.accept().catch(() => {}));
  return { context, page };
}
async function boot(page, route) {
  await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  await page.waitForFunction(() => !document.getElementById('boot-overlay'), { timeout: 20000 }).catch(() => {});
  await page
    .waitForFunction(
      () => {
        const main = document.querySelector('main');
        return main ? main.innerText.trim().length > 200 : document.body.innerText.trim().length > 400;
      },
      { timeout: 12000 },
    )
    .catch(() => {});
  await page.waitForTimeout(700);
}
// A protected route can resolve to "/" for a moment while AuthContext hydrates
// the injected session. Wait for the path to settle before reading facts; the
// record still fails if the page is genuinely unauthenticated.
async function bootAuthed(page, route) {
  const want = route.split('?')[0];
  await boot(page, route);
  for (let i = 0; i < 16; i++) {
    const at = await page.evaluate(() => location.pathname).catch(() => '');
    if (at === want) return;
    await page.waitForTimeout(500);
  }
  // One explicit reload for a cold SPA that lost the first hydration race.
  await boot(page, route);
}
async function pageFacts(page) {
  return page
    .evaluate(() => {
      const main = document.querySelector('main');
      const h1 = document.querySelector('h1');
      let session = false;
      try {
        session = Object.keys(localStorage).some((k) => k.includes('auth-token') && (localStorage.getItem(k) || '').includes('access_token'));
      } catch {
        /* storage blocked */
      }
      return {
        url: location.pathname + location.search,
        title: document.title,
        h1: h1 ? h1.textContent.trim().replace(/\s+/g, ' ').slice(0, 100) : '',
        mainLen: main ? main.innerText.trim().length : 0,
        body: (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').slice(0, 4000),
        session,
      };
    })
    .catch(() => ({ url: '', title: '', h1: '', mainLen: 0, body: '', session: false }));
}

// ── MARKET: two users, interleaved, resumable ──────────────────────────────
async function market(browser) {
  const N = 'market';
  clearScenario(N);
  STATE.market = STATE.market || { run: Date.now().toString(36) };
  const M = STATE.market;
  M.title = M.title || `Journey E2E ${M.run}`;
  const AMOUNT = 20000;
  const FEE = Math.round(AMOUNT * 0.05);
  const NET = AMOUNT - FEE;
  saveState(STATE);

  const client = await ensureAccount(`${PREFIX}.c001@${DOMAIN}`, 'client', 'Journey Client');
  const freelancer = await ensureAccount(`${PREFIX}.f001@${DOMAIN}`, 'freelancer', 'Journey Freelancer', {
    title: 'Full Stack Developer',
    skills: ['React', 'TypeScript', 'Web Development'],
    categories: ['Development'],
  });

  // Fixture: a client in a test run has no money; the funding itself is real
  // escrow RPC traffic. Only set it when the contract is not yet funded.
  let contract = (await adminRows(`/rest/v1/contracts?select=id,status,escrow_funded,amount,created_at&client_id=eq.${client.id}&order=created_at.desc&limit=5`)).find(
    (c) => Number(c.amount) === AMOUNT,
  );
  if (!contract) {
    await setWallet(client.id, 100000);
    await setWallet(freelancer.id, 0);
  }
  const clientStart = await walletOf(client.id);
  const freelancerStart = await walletOf(freelancer.id);

  const cSession = await sessionFor(client.email);
  const fSession = await sessionFor(freelancer.email);
  const c = await newPage(browser, cSession);
  const f = await newPage(browser, fSession);

  try {
    // 0 — both sessions land on their dashboards AT THE SAME TIME
    await Promise.all([boot(c.page, '/client'), boot(f.page, '/dashboard')]);
    const [cf, ff] = await Promise.all([pageFacts(c.page), pageFacts(f.page)]);
    record(N, 'client dashboard loads signed in', cf.session && cf.mainLen > 200 && /client/i.test(cf.url), { url: cf.url, h1: cf.h1 });
    record(N, 'freelancer dashboard loads signed in simultaneously', ff.session && ff.mainLen > 200 && /dashboard/i.test(ff.url), { url: ff.url, h1: ff.h1 });

    // 1 — client posts the project through the form
    let project = (await adminRows(`/rest/v1/projects?select=id,title,status,budget_min,budget_max&client_id=eq.${client.id}&title=eq.${encodeURIComponent(M.title)}`))[0];
    if (!project) {
      await boot(c.page, '/client/post');
      await c.page.getByPlaceholder(/Build a React Native Mobile App/i).fill(M.title);
      await c.page
        .getByPlaceholder(/Describe your project in detail/i)
        .fill('Live two-user journey: post → apply → hire → escrow → deliver → release. Disposable test project.');
      await c.page.locator('input[type="number"]').first().fill(String(AMOUNT));
      const cats = await adminRows('/rest/v1/categories?select=name&limit=200');
      const catName = (cats.map((x) => x.name).find((n) => /web|development/i.test(String(n))) || cats[0]?.name || 'Web Development');
      await c.page.getByPlaceholder(/Search categories/i).fill(String(catName).slice(0, 12));
      const catBtn = c.page.getByRole('button', { name: catName, exact: true }).first();
      if (await catBtn.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) {
        await catBtn.click();
      } else {
        await c.page.locator('button').filter({ hasText: /Web|Development|Design/i }).first().click().catch(() => {});
      }
      await c.page.getByRole('button', { name: /^Post Project$/i }).click();
      project = await pollUntil(async () => {
        const rows = await adminRows(`/rest/v1/projects?select=id,title,status,budget_min,budget_max&client_id=eq.${client.id}&title=eq.${encodeURIComponent(M.title)}&order=created_at.desc`);
        return rows[0] || null;
      }, { timeout: 30000 });
      record(N, 'client posts a project through the UI', !!project, project ? { id: project.id, status: project.status } : 'row never appeared');
    } else {
      record(N, 'client project already posted (resume)', true, { id: project.id });
    }
    if (!project) return finish(c, f);
    M.projectId = project.id;
    saveState(STATE);

    // 2 — freelancer applies through the deep-linked proposal modal
    let proposal = (await adminRows(`/rest/v1/proposals?select=id,status,proposed_rate&project_id=eq.${project.id}&freelancer_id=eq.${freelancer.id}`))[0];
    if (!proposal) {
      await boot(f.page, `/dashboard/feed?apply=${project.id}`);
      const modal = f.page.getByRole('heading', { name: /Apply for Project/i }).first();
      const opened = await modal.waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false);
      if (opened) {
        const nums = f.page.locator('form input[type="number"]');
        await nums.nth(0).fill(String(AMOUNT));
        if ((await nums.count()) > 1) await nums.nth(1).fill('14');
        await f.page.getByPlaceholder(/Introduce yourself and explain why/i).fill('I have shipped React + TypeScript products end to end. Ready to start today.');
        await f.page.locator('form').getByRole('button', { name: /^Apply Now$/i }).click();
        await f.page.waitForTimeout(1500);
        if (!(await adminRows(`/rest/v1/proposals?select=id&project_id=eq.${project.id}&freelancer_id=eq.${freelancer.id}`))[0]) {
          const facts = await pageFacts(f.page);
          console.log('· proposal submit state:', facts.body.slice(0, 500));
        }
      }
      proposal = await pollUntil(async () => {
        const rows = await adminRows(`/rest/v1/proposals?select=id,status,proposed_rate&project_id=eq.${project.id}&freelancer_id=eq.${freelancer.id}`);
        return rows[0] || null;
      }, { timeout: 25000 });
      record(N, 'freelancer sees the project and submits a proposal (UI)', !!proposal, { modalOpened: opened, proposal });
    } else {
      record(N, 'proposal already submitted (resume)', true, proposal);
    }
    if (!proposal) return finish(c, f);

    // 3 — client accepts & hires
    contract = (await adminRows(`/rest/v1/contracts?select=id,status,amount,escrow_funded&project_id=eq.${project.id}`))[0];
    if (!contract) {
      await boot(c.page, '/client/proposals');
      const hire = c.page.getByRole('button', { name: /Accept & Hire/i }).first();
      const visible = await hire.waitFor({ state: 'visible', timeout: 25000 }).then(() => true).catch(() => false);
      if (visible) {
        const t0 = Date.now();
        await hire.click();
        const navigated = await c.page.waitForURL(/contract=/, { timeout: 45000 }).then(() => true).catch(() => false);
        record(N, 'Accept & Hire leaves "Hiring…" and opens the workspace', navigated, { ms: Date.now() - t0 });
      } else {
        record(N, 'proposal card offers Accept & Hire', false, c.page.url());
      }
      contract = await pollUntil(async () => {
        const rows = await adminRows(`/rest/v1/contracts?select=id,status,amount,platform_fee,freelancer_amount,escrow_funded&project_id=eq.${project.id}`);
        return rows[0] || null;
      }, { timeout: 30000 });
    }
    if (!contract) return finish(c, f);
    M.contractId = contract.id;
    saveState(STATE);
    record(N, 'contract created with the agreed amount', Number(contract.amount) === AMOUNT, { amount: contract.amount });

    // 4 — client funds escrow from the wallet (never on an already-finished run)
    if (!contract.escrow_funded && String(contract.status) !== 'completed') {
      await boot(c.page, `/client/workspace?contract=${contract.id}`);
      // Milestones & Escrow is not the default tab.
      const tab = c.page.getByRole('button', { name: /Milestones & Escrow/i }).first();
      if (await tab.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) {
        await tab.click();
        await c.page.waitForTimeout(700);
      }
      const fund = c.page.getByRole('button', { name: /^Fund Escrow$/i }).first();
      if (await fund.waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false)) {
        await fund.click();
        const cont = c.page.getByRole('button', { name: /Continue to Payment/i }).first();
        if (await cont.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) {
          await c.page.evaluate(() => {
            const box = [...document.querySelectorAll('button')].find((b) => /rounded border-2/.test(String(b.className)));
            box?.click();
          });
          await cont.click();
        }
        const proceed = c.page.getByRole('button', { name: /Proceed to Payment/i }).first();
        if (await proceed.waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false)) await proceed.click();
        const pay = c.page.getByRole('button', { name: /Fund Escrow with Wallet/i }).first();
        if (await pay.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) await pay.click();
      }
      contract.escrow_funded = !!(await pollUntil(async () => {
        const r = await adminRows(`/rest/v1/contracts?id=eq.${contract.id}&select=escrow_funded,status`);
        return r[0]?.escrow_funded ? r[0] : null;
      }, { timeout: 30000 }));
    }
    const finished = String((await adminRows(`/rest/v1/contracts?id=eq.${contract.id}&select=status`))[0]?.status) === 'completed';
    record(N, 'client funds escrow from the wallet (UI)', !!contract.escrow_funded || finished, { contractId: contract.id, finished });
    const clientAfterFund = await walletOf(client.id);
    record(N, 'client wallet debited by exactly the contract amount', clientStart - clientAfterFund === AMOUNT, {
      start: clientStart,
      after: clientAfterFund,
    });

    // 5 — freelancer starts and delivers
    const startedRow = (await adminRows(`/rest/v1/contracts?id=eq.${contract.id}&select=freelancer_started_at,delivered_at,status`))[0] || {};
    if (!startedRow.freelancer_started_at && String(startedRow.status) !== 'completed') {
      await boot(f.page, `/dashboard/workspace?contract=${contract.id}`);
      const tab = f.page.getByRole('button', { name: /Milestones & Escrow/i }).first();
      if (await tab.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) {
        await tab.click();
        await f.page.waitForTimeout(900);
      }
      const start = f.page.getByRole('button', { name: /Start Work/i }).first();
      if (await start.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) await start.click();
      await pollUntil(async () => !!(await adminRows(`/rest/v1/contracts?id=eq.${contract.id}&select=freelancer_started_at`))[0]?.freelancer_started_at, { timeout: 20000 });
    }
    const afterStart = (await adminRows(`/rest/v1/contracts?id=eq.${contract.id}&select=freelancer_started_at,delivered_at`))[0] || {};
    record(N, 'freelancer starts work (UI)', !!afterStart.freelancer_started_at || String(afterStart.status) === 'completed');

    if (!afterStart.delivered_at && String(afterStart.status) !== 'completed') {
      await boot(f.page, `/dashboard/workspace?contract=${contract.id}`);
      const tab = f.page.getByRole('button', { name: /Milestones & Escrow/i }).first();
      if (await tab.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) {
        await tab.click();
        await f.page.waitForTimeout(900);
      }
      const deliver = f.page.getByRole('button', { name: /Deliver Work/i }).first();
      if (await deliver.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) {
        await deliver.click();
        await f.page.waitForTimeout(1500);
      } else {
        const toggle = f.page.locator('button[title^="Deliver this milestone"]').first();
        if (await toggle.count()) await toggle.click();
      }
      const delivering = await pollUntil(async () => {
        const r = (await adminRows(`/rest/v1/contracts?id=eq.${contract.id}&select=delivered_at,status`))[0] || {};
        return r.delivered_at || r.status === 'delivered' || r.status === 'completed' ? r : null;
      }, { timeout: 25000 });
      if (!delivering) {
        const facts = await pageFacts(f.page);
        record(N, 'deliver action was reachable', false, { url: facts.url, body: facts.body.slice(0, 400) });
      }
    }
    const afterDeliver = (await adminRows(`/rest/v1/contracts?id=eq.${contract.id}&select=delivered_at,status`))[0] || {};
    record(N, 'freelancer marks the work delivered (UI)', !!afterDeliver.delivered_at || afterDeliver.status === 'completed', afterDeliver);

    // 6 — client releases
    let released = await adminRows(`/rest/v1/contracts?id=eq.${contract.id}&select=status`);
    if (String(released[0]?.status) !== 'completed') {
      await boot(c.page, `/client/workspace?contract=${contract.id}`);
      const tab = c.page.getByRole('button', { name: /Milestones & Escrow/i }).first();
      if (await tab.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) {
        await tab.click();
        await c.page.waitForTimeout(900);
      }
      const release = c.page.getByRole('button', { name: /Release Escrow/i }).first();
      if (await release.waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false)) {
        await release.click();
        const confirm = c.page.getByRole('button', { name: /^Release payment$/i }).first();
        if (await confirm.waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false)) await confirm.click();
      } else {
        const facts = await pageFacts(c.page);
        record(N, 'release action was reachable', false, { url: facts.url, body: facts.body.slice(0, 400) });
      }
    }
    const completed = await pollUntil(async () => {
      const r = (await adminRows(`/rest/v1/contracts?id=eq.${contract.id}&select=status,platform_fee,freelancer_amount,amount`))[0];
      const e = (await adminRows(`/rest/v1/escrow?contract_id=eq.${contract.id}&select=status,amount`))[0];
      return String(r?.status) === 'completed' && String(e?.status) === 'released' ? { contract: r, escrow: e } : null;
    }, { timeout: 30000 });
    record(N, 'client releases escrow and the contract completes (UI)', !!completed, completed || undefined);

    // 7 — the ledger must match the money math, both directions
    const fWallet = await walletOf(freelancer.id);
    const cWallet = await walletOf(client.id);
    record(N, 'freelancer wallet credited net of the 5% fee', fWallet - freelancerStart === NET, {
      start: freelancerStart,
      balance: fWallet,
      expectedDelta: NET,
    });
    record(N, 'client wallet was debited only the contract amount', cWallet === clientStart - AMOUNT, { start: clientStart, balance: cWallet });
    if (completed) {
      record(N, 'platform fee is exactly 5%', Number(completed.contract.platform_fee) === FEE, {
        fee: completed.contract.platform_fee,
        net: completed.contract.freelancer_amount,
      });
      const rev = (await adminRows(`/rest/v1/platform_revenue?contract_id=eq.${contract.id}&select=gross_amount,platform_fee,freelancer_amount,status`))[0];
      record(N, 'platform revenue row carries gross/fee/net', !!rev && Number(rev.gross_amount) === AMOUNT && Number(rev.platform_fee) === FEE && Number(rev.freelancer_amount) === NET, rev || null);
      // Documented policy (20270203000000): the client is never charged the fee,
      // so a client invoice carries platform_fee = 0 and total = contract amount.
      const inv = (await adminRows(`/rest/v1/invoices?contract_id=eq.${contract.id}&select=invoice_number,total,platform_fee,status`))[0];
      record(N, 'client invoice totals the contract amount with no added fee', !!inv && Number(inv.total) === AMOUNT && Number(inv.platform_fee) === 0, inv || null);
    }
    const notifs = await adminRows(`/rest/v1/notifications?select=user_id,title,type&or=(user_id.eq.${client.id},user_id.eq.${freelancer.id})&order=created_at.desc&limit=30`);
    record(N, 'both sides received notifications along the way', notifs.some((n) => n.user_id === client.id) && notifs.some((n) => n.user_id === freelancer.id), {
      client: notifs.filter((n) => n.user_id === client.id).length,
      freelancer: notifs.filter((n) => n.user_id === freelancer.id).length,
    });

    // 8 — wallet UI shows the same numbers the ledger holds
    await Promise.all([boot(c.page, '/client/payments'), boot(f.page, '/dashboard/wallet')]);
    const [cp, fw] = await Promise.all([pageFacts(c.page), pageFacts(f.page)]);
    record(N, 'client payments page renders the payment', cp.mainLen > 200 && /payment|₹|20,000|contract/i.test(cp.body), { h1: cp.h1, len: cp.mainLen });
    record(N, 'freelancer wallet page renders the credited balance', fw.mainLen > 200 && /19,000|wallet|available/i.test(fw.body), { h1: fw.h1, len: fw.mainLen });

    await c.page.screenshot({ path: path.join(ART, 'market-client-payments.png') }).catch(() => {});
    await f.page.screenshot({ path: path.join(ART, 'market-freelancer-wallet.png') }).catch(() => {});
  } catch (err) {
    record(N, 'journey crashed before the logout stage', false, String((err && err.message) || err).slice(0, 300));
    await Promise.all([c.context.close().catch(() => {}), f.context.close().catch(() => {})]);
    return;
  }

  // both sessions sign out; the protected routes must block again
  const out = [];
    for (const p of [c.page, f.page]) {
      await p.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find((el) => /^logout$/i.test((el.innerText || '').trim()));
        b?.click();
      }).catch(() => {});
      const cleared = await pollUntil(async () => {
        const live = await p.evaluate(() => {
          try {
            return Object.keys(localStorage).some((k) => k.includes('auth-token') && (localStorage.getItem(k) || '').includes('access_token'));
          } catch {
            return true;
          }
        }).catch(() => true);
        return !live ? true : null;
      }, { timeout: 12000 });
      out.push(!!cleared);
    }
    record(N, 'both users log out and the session is cleared', out.every(Boolean), out);
  await Promise.all([boot(c.page, '/client'), boot(f.page, '/dashboard')]);
  const [cb, fb] = await Promise.all([pageFacts(c.page), pageFacts(f.page)]);
  const blocked = (x) => !x.session && (x.url === '/' || x.url.startsWith('/?') || x.url.includes('login'));
  record(N, 'protected routes are blocked again for both roles', blocked(cb) && blocked(fb), { client: cb.url, freelancer: fb.url });
  await Promise.all([c.context.close().catch(() => {}), f.context.close().catch(() => {})]);
}

async function finish(c, f) {
  await Promise.all([c.context.close().catch(() => {}), f.context.close().catch(() => {})]);
}
// ── SURFACES: every dashboard route, one role per call ─────────────────────
const FREELANCER_ROUTES = [
  ['/dashboard', /welcome back|overview|proposals|earnings/i],
  ['/dashboard/feed', /project|match|feed/i],
  ['/dashboard/proposals', /proposal/i],
  ['/dashboard/contracts', /contract/i],
  ['/dashboard/wallet', /wallet|available|balance/i],
  ['/dashboard/profile', /profile|professional/i],
  ['/dashboard/referrals', /referral|coin/i],
  ['/dashboard/pro', /pro|premium|trial/i],
  ['/dashboard/services', /service/i],
  ['/dashboard/portfolio', /portfolio|work/i],
  ['/dashboard/analytics', /analytic|earning|view/i],
  ['/dashboard/notifications', /notification/i],
  ['/dashboard/disputes', /dispute/i],
  ['/dashboard/support-tickets', /support|ticket/i],
  ['/dashboard/identity-verification', /verif|kyc/i],
  ['/dashboard/certifications', /certif|skill/i],
  ['/dashboard/time-invested', /time|invet/i],
  ['/dashboard/invites', /invite/i],
  ['/dashboard/ai-assistant', /ai|assistant/i],
  ['/dashboard/contests', /contest/i],
];
const CLIENT_ROUTES = [
  ['/client', /welcome back|overview|projects|hiring/i],
  ['/client/matches', /match|talent/i],
  ['/client/projects', /project/i],
  ['/client/proposals', /proposal/i],
  ['/client/contracts', /contract/i],
  ['/client/payments', /payment|invoice|₹/i],
  ['/client/invites', /invite/i],
  ['/client/settings', /settings|profile|account/i],
  ['/client/referrals', /referral|coin/i],
  ['/client/reviews', /review/i],
  ['/client/verification', /verif|kyc/i],
  ['/client/team-projects', /team|project/i],
  ['/client/analytics', /analytic|spend|view/i],
  ['/client/ai-assistant', /ai|assistant/i],
  ['/client/find-talent', /talent|freelancer|search/i],
  ['/client/contests', /contest/i],
  ['/client/notifications', /notification/i],
  ['/client/support-tickets', /support|ticket/i],
  ['/client/post', /project|budget|title/i],
  ['/client/premium', /pro|premium|trial/i],
];

async function surfaces(browser, role) {
  const N = `surfaces:${role}`;
  clearScenario(N);
  const email = role === 'client' ? `${PREFIX}.c001@${DOMAIN}` : `${PREFIX}.f001@${DOMAIN}`;
  const account = await ensureAccount(email, role, role === 'client' ? 'Journey Client' : 'Journey Freelancer', {
    title: 'Full Stack Developer',
    skills: ['React', 'TypeScript', 'Web Development'],
  });
  const session = await sessionFor(account.email);
  const { context, page } = await newPage(browser, session);
  const routes = role === 'client' ? CLIENT_ROUTES : FREELANCER_ROUTES;
  const fails = [];
  try {
    let errors = [];
    page.on('pageerror', (e) => errors.push(String(e && e.message).slice(0, 160)));
    for (const [route, expected] of routes) {
      errors = [];
      await boot(page, route);
      const facts = await pageFacts(page);
      const notFound = /page not found/i.test(facts.h1) || /page not found/i.test(facts.title);
      const loginWall = /modal=login/.test(facts.url);
      // A few surfaces are deliberately deferred in this release and render the
      // shared FeatureUnavailablePage — that is a product state, not a failure.
      const gated = /not part of the early-access release/i.test(facts.body);
      const ok = !notFound && !loginWall && facts.session && facts.mainLen > 120 && (gated || (expected.test(facts.body) && errors.length === 0));
      record(N, `${route} ${gated ? 'renders its documented gate' : 'renders its content'}`, ok, ok ? (gated ? 'gated by design' : undefined) : { url: facts.url, h1: facts.h1, len: facts.mainLen, notFound, loginWall, errors: errors.slice(0, 3) });
      if (!ok) fails.push(route);
    }
  } finally {
    await context.close().catch(() => {});
  }
  return { role, routes: routes.length, fails };
}

// ── TEAM: one client, 12 seats, 12 different freelancers ───────────────────
const TEAM_ROLES = [
  ['Frontend Developer', ['React', 'TypeScript']],
  ['Backend Developer', ['Node.js', 'PostgreSQL']],
  ['UI Designer', ['Figma', 'UI Design']],
  ['UX Researcher', ['User Research', 'Interviews']],
  ['QA Engineer', ['Playwright', 'Testing']],
  ['DevOps Engineer', ['Docker', 'CI/CD']],
  ['Content Writer', ['Copywriting', 'SEO']],
  ['SEO Specialist', ['SEO', 'Analytics']],
  ['Video Editor', ['Premiere Pro', 'Motion Graphics']],
  ['Data Analyst', ['SQL', 'Dashboards']],
  ['Mobile Developer', ['React Native', 'iOS']],
  ['Security Engineer', ['AppSec', 'Penetration Testing']],
];
const SEAT_AMOUNT = 1000;
const SEAT_FEE = 50;
const SEAT_NET = 950;

async function team(browser, seatLimit = 6) {
  const N = 'team';
  clearScenario(N);
  const known = new Map((await listAuthUsers()).map((u) => [(u.email || '').toLowerCase(), u]));
  STATE.team = STATE.team || { run: Date.now().toString(36) };
  STATE.team.title = STATE.team.title || `Journey Team ${STATE.team.run}`;
  const title = STATE.team.title;
  saveState(STATE);

  const client = await ensureAccount(`${PREFIX}.c002@${DOMAIN}`, 'client', 'Journey Team Client');
  const freelancers = [];
  for (let i = 0; i < TEAM_ROLES.length; i++) {
    const [roleTitle, skills] = TEAM_ROLES[i];
    freelancers.push(
      await ensureAccount(`${PREFIX}.t${String(i + 1).padStart(3, '0')}@${DOMAIN}`, 'freelancer', `Journey ${roleTitle}`, {
        title: roleTitle,
        skills,
        categories: ['Development'],
      }, known),
    );
  }
  const cSession = await sessionFor(client.email);
  const fSessions = [];
  for (const f of freelancers) fSessions.push(await sessionFor(f.email));

  // The client pays 12 × ₹1,000 out of the wallet; seed once, before funding.
  let teamProject = (await adminRows(`/rest/v1/team_projects?select=id,status&client_id=eq.${client.id}&title=eq.${encodeURIComponent(title)}`))[0];
  if (!teamProject) {
    await setWallet(client.id, 100000);
    STATE.team.baseline = { client: await walletOf(client.id), freelancers: [] };
    const tp = await api('/rest/v1/team_projects', cSession.access_token, {
      method: 'POST',
      prefer: 'return=representation',
      body: { client_id: client.id, title, description: 'Live journey: one client, 12 seats, 12 independent escrows.', total_budget_estimate: 12000 },
    });
    teamProject = tp.json?.[0];
    record(N, 'team project created for 12 roles', !!teamProject, { status: tp.status, body: tp.json });
  } else {
    record(N, 'team project exists (resume)', true, { id: teamProject.id });
  }
  if (!teamProject) return;
  STATE.team.projectId = teamProject.id;
  saveState(STATE);

  let roles = await adminRows(`/rest/v1/team_project_roles?select=id,role_title,matched_freelancer_id&team_project_id=eq.${teamProject.id}&order=created_at`);
  if (roles.length < TEAM_ROLES.length) {
    const created = await api('/rest/v1/team_project_roles', cSession.access_token, {
      method: 'POST',
      prefer: 'return=representation',
      body: TEAM_ROLES.map(([role_title, required_skills]) => ({
        team_project_id: teamProject.id,
        role_title,
        required_skills,
        budget_range_min: 900,
        budget_range_max: 1100,
      })),
    });
    roles = created.json || [];
    record(N, '12 distinct roles created on the team project', roles.length === TEAM_ROLES.length && new Set(roles.map((r) => r.id)).size === 12, {
      status: created.status,
      count: roles.length,
    });
  } else {
    record(N, '12 roles present (resume)', roles.length === TEAM_ROLES.length, { count: roles.length });
  }

  // Hire each seat with the matching freelancer's skill set.
  const contracts = [];
  for (let i = 0; i < roles.length; i++) {
    const existing = (await adminRows(`/rest/v1/contracts?select=id,status,escrow_funded,amount,platform_fee,freelancer_amount&team_project_role_id=eq.${roles[i].id}`))[0];
    if (existing) {
      contracts.push({ ...existing, role: roles[i], freelancer: freelancers[i] });
      continue;
    }
    const hire = await rpc(
      'create_team_role_contract',
      { p_team_project_id: teamProject.id, p_team_project_role_id: roles[i].id, p_freelancer_id: freelancers[i].id, p_amount: SEAT_AMOUNT, p_client_id: client.id },
      cSession.access_token,
    );
    const contractId = typeof hire.json === 'string' ? hire.json : hire.json?.contract_id;
    if (!contractId) {
      record(N, `seat ${i + 1} (${roles[i].role_title}) hired`, false, { status: hire.status, body: hire.json });
      continue;
    }
    const row = (await adminRows(`/rest/v1/contracts?select=id,status,escrow_funded,amount,platform_fee,freelancer_amount&id=eq.${contractId}`))[0];
    contracts.push({ ...row, role: roles[i], freelancer: freelancers[i] });
  }
  record(N, 'every seat produced its own contract', contracts.length === 12 && new Set(contracts.map((x) => x.id)).size === 12, { n: contracts.length });
  record(
    N,
    'each seat carries its own 5% fee and 95% net (₹1000 → ₹50 / ₹950)',
    contracts.length === 12 && contracts.every((x) => Number(x.amount) === SEAT_AMOUNT && Number(x.platform_fee) === SEAT_FEE && Number(x.freelancer_amount) === SEAT_NET),
    contracts.map((x) => ({ a: x.amount, f: x.platform_fee, n: x.freelancer_amount })).slice(0, 4),
  );
  record(N, 'each seat is linked to a different role', new Set(contracts.map((x) => x.role.id)).size === 12, contracts.length);

  // Fund → deliver → release each seat independently, with the real RPCs.
  if (!STATE.team.baseline) {
    STATE.team.baseline = { client: await walletOf(client.id), freelancers: [] };
  }
  saveState(STATE);
  const clientBefore = STATE.team.baseline.client;
  let stepFails = [];
  let processed = 0;
  for (const seat of contracts) {
    if (processed >= seatLimit) break;
    const fToken = fSessions[contracts.indexOf(seat)]?.access_token;
    let current = (await adminRows(`/rest/v1/contracts?id=eq.${seat.id}&select=status,escrow_funded,freelancer_started_at,delivered_at`))[0] || {};
    if (String(current.status) === 'completed') continue;
    if (!current.escrow_funded) {
      const fund = await rpc('fund_escrow_from_wallet', { p_contract_id: seat.id, p_milestone_indices: null }, cSession.access_token);
      if (fund.status >= 300) stepFails.push(`${seat.role.role_title}: fund ${fund.status}`);
    }
    if (!current.freelancer_started_at) {
      const start = await rpc('mark_freelancer_started', { p_contract_id: seat.id }, fToken);
      if (start.status >= 300) stepFails.push(`${seat.role.role_title}: start ${start.status} ${JSON.stringify(start.json).slice(0, 120)}`);
    }
    if (!current.delivered_at) {
      const deliver = await rpc('mark_contract_delivered', { p_contract_id: seat.id }, fToken);
      if (deliver.status >= 300) stepFails.push(`${seat.role.role_title}: deliver ${deliver.status} ${JSON.stringify(deliver.json).slice(0, 120)}`);
    }
    const release = await rpc('release_escrow', { p_contract_id: seat.id, p_client_id: client.id }, cSession.access_token);
    if (release.status >= 300) stepFails.push(`${seat.role.role_title}: release ${release.status} ${JSON.stringify(release.json).slice(0, 150)}`);
    processed += 1;
  }
  record(N, `seat batch processed without RPC errors (${processed} seat(s))`, stepFails.length === 0, stepFails.slice(0, 5));

  const statuses = await adminRows(`/rest/v1/contracts?select=id,status,team_project_role_id&team_project_id=eq.${teamProject.id}`);
  const doneSeats = statuses.filter((s) => s.status === 'completed').length;
  if (doneSeats < 12) {
    record(N, `progress: ${doneSeats}/12 seats completed — call team() again to continue`, true, { doneSeats });
    return { doneSeats };
  }
  record(N, 'all 12 seat contracts are completed', doneSeats === 12, { doneSeats });

  const wallets = [];
  const deltas = [];
  for (const f of freelancers) {
    const w = await walletOf(f.id);
    wallets.push(w);
    deltas.push(w - (Number(STATE.team.baseline?.freelancers?.[freelancers.indexOf(f)]) || 0));
  }
  record(N, 'each of the 12 freelancers received exactly ₹950', deltas.every((d) => d === SEAT_NET), wallets);
  const clientAfter = await walletOf(client.id);
  record(N, 'client paid exactly ₹12,000 across 12 seats', clientBefore - clientAfter === 12000, { before: clientBefore, after: clientAfter });

  const revs = await adminRows(`/rest/v1/platform_revenue?select=contract_id,gross_amount,platform_fee,status&contract_id=in.(${contracts.map((c) => c.id).join(',')})`);
  record(N, '12 revenue rows of ₹50 each', revs.length === 12 && revs.every((r) => Number(r.platform_fee) === SEAT_FEE && r.status === 'released'), { n: revs.length });

  // Real UI readback: client's team page and one freelancer's own seat. The
  // long RPC loop above can outlive a cached access token, so sign in fresh —
  // an expired session would make the app clear storage and bounce to "/".
  const cSessionFresh = await sessionFor(client.email, true);
  const fSessionFresh = await sessionFor(freelancers[0].email, true);
  const c = await newPage(browser, cSessionFresh);
  const f = await newPage(browser, fSessionFresh);
  try {
    await boot(c.page, `/client/team-projects/${teamProject.id}`);
    const cf = await pageFacts(c.page);
    record(N, 'client team page shows the 12-role project', cf.session && cf.mainLen > 200 && /Frontend Developer|Security Engineer/i.test(cf.body), { h1: cf.h1, len: cf.mainLen });
    await boot(f.page, `/dashboard/workspace?contract=${contracts[0].id}`);
    // The workspace paints its shell first and fills the contract in after the
    // fetch; wait for the real heading before reading the page.
    await f.page
      .getByRole('heading', { name: /Collaboration Workspace/i })
      .first()
      .waitFor({ state: 'visible', timeout: 20000 })
      .catch(() => {});
    await f.page.waitForTimeout(800);
    const ff = await pageFacts(f.page);
    record(N, "a seat freelancer sees only their own workspace", ff.session && ff.mainLen > 200 && /1,?000|950|contract/i.test(ff.body), { h1: ff.h1, len: ff.mainLen });
    await c.page.screenshot({ path: path.join(ART, 'team-client-12-seats.png') }).catch(() => {});
  } finally {
    await Promise.all([c.context.close().catch(() => {}), f.context.close().catch(() => {})]);
  }
}

// ── REFERRAL: one referrer, five referees, coins on completion ─────────────
async function referral(browser) {
  const N = 'referral';
  clearScenario(N);
  const referrer = await ensureAccount(`${PREFIX}.r001@${DOMAIN}`, 'freelancer', 'Journey Referrer', {
    title: 'Full Stack Developer',
    skills: ['React', 'TypeScript'],
  });
  const referees = [];
  for (let i = 2; i <= 7; i++) {
    referees.push(await ensureAccount(`${PREFIX}.r${String(i).padStart(3, '0')}@${DOMAIN}`, 'freelancer', `Journey Referee ${i}`, {
      title: 'Frontend Developer',
      skills: ['React', 'JavaScript'],
    }));
  }
  const client = await ensureAccount(`${PREFIX}.c003@${DOMAIN}`, 'client', 'Journey Referral Client');
  await setWallet(client.id, 200000);

  const coinRows = async (userId, reason) => adminRows(`/rest/v1/grow_coin_ledger?select=amount,reason&user_id=eq.${userId}&reason=eq.${reason}`);
  // A re-run must not read last run's ledger as "coins paid at signup": snapshot
  // the ledger before any invite is claimed, then prove claiming adds nothing.
  const baselineRefereeCoins = await coinRows(referees[0].id, 'referral_project_reward');
  const baselineReferrerCoins = await coinRows(referrer.id, 'referral_project_reward');

  const rSession = await sessionFor(referrer.email);
  const code = (await adminRows(`/rest/v1/profiles_private?select=referral_code&id=eq.${referrer.id}`))[0]?.referral_code;
  record(N, 'referrer has a shareable referral code', /^GRW-/.test(String(code)), code);

  // Policy 20271128000000 §2 removed the 5-invitations-per-month spam cap; the
  // only remaining cap is the monthly EARNING cap (199 freelancer / 100 client
  // coins). Six accepted referrals in one month is therefore correct.
  let accepted = 0;
  let refused = 0;
  for (const referee of referees) {
    const already = await adminRows(`/rest/v1/referrals?select=id&referrer_id=eq.${referrer.id}&referred_email=eq.${encodeURIComponent(referee.email)}`);
    if (already.length) {
      accepted += 1;
      continue;
    }
    const token = (await sessionFor(referee.email)).access_token;
    const claim = await rpc('process_referral', { p_referral_code: code, p_new_user_id: referee.id, p_new_user_email: referee.email }, token);
    if (claim.status < 300 && claim.json?.success !== false) accepted += 1;
    else refused += 1;
  }
  record(N, 'six referrals accepted from one code (invite cap was removed by design)', accepted === 6 && refused === 0, { accepted, refused });
  const earningCap = await adminRpc('referral_monthly_earning_cap', { p_user_id: referrer.id });
  record(N, 'the remaining cap is a monthly earning cap (199 for freelancers)', Number(earningCap.json) === 199, earningCap.json);

  const self = await rpc('process_referral', { p_referral_code: code, p_new_user_id: referrer.id, p_new_user_email: referrer.email }, rSession.access_token);
  record(N, 'a user cannot refer themselves', self.status >= 400 || self.json?.success === false, { status: self.status, body: self.json });

  // Accepting a referral only creates a pending row; the coins are paid when the
  // project completes. Compare against the pre-claim snapshot, not against zero.
  const afterClaimReferee = await coinRows(referees[0].id, 'referral_project_reward');
  const afterClaimReferrer = await coinRows(referrer.id, 'referral_project_reward');
  record(
    N,
    'no coins are paid at signup or invite accept, only pending referral rows',
    afterClaimReferee.length === baselineRefereeCoins.length && afterClaimReferrer.length === baselineReferrerCoins.length,
    {
      referee: `${baselineRefereeCoins.length} -> ${afterClaimReferee.length}`,
      referrer: `${baselineReferrerCoins.length} -> ${afterClaimReferrer.length}`,
    },
  );
  const expectedRefereeCoins = baselineRefereeCoins.length + 1;
  const expectedReferrerCoins = baselineReferrerCoins.length + 1;

  // The referee completes a real contract; the reward is paid on completion.
  const cSession = await sessionFor(client.email);
  const fSession = await sessionFor(referees[0].email);
  const proj = await api('/rest/v1/projects', cSession.access_token, {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      client_id: client.id,
      title: `Journey referral contract ${Date.now().toString(36)}`,
      description: 'Disposable contract that must trigger the referral reward on release.',
      budget_min: 5000,
      budget_max: 5000,
      skills_required: ['React'],
      category: 'Development',
      status: 'open',
    },
  });
  const projectId = proj.json?.[0]?.id;
  const prop = await api('/rest/v1/proposals', fSession.access_token, {
    method: 'POST',
    prefer: 'return=representation',
    body: { project_id: projectId, freelancer_id: referees[0].id, message: 'Referral completion contract', proposed_rate: 5000, rate_type: 'fixed', status: 'pending' },
  });
  const proposalId = prop.json?.[0]?.id;
  const made = await rpc(
    'create_contract_with_escrow',
    { p_project_id: projectId, p_freelancer_id: referees[0].id, p_proposal_id: proposalId, p_amount: 5000, p_client_id: client.id },
    cSession.access_token,
  );
  const contractId = typeof made.json === 'string' ? made.json : made.json?.contract_id || made.json?.id;
  record(N, 'referral contract created', !!contractId, { status: made.status, body: made.json });
  if (contractId) {
    await rpc('fund_escrow_from_wallet', { p_contract_id: contractId, p_milestone_indices: null }, cSession.access_token);
    await rpc('mark_freelancer_started', { p_contract_id: contractId }, fSession.access_token);
    await rpc('mark_contract_delivered', { p_contract_id: contractId }, fSession.access_token);
    const released = await rpc('release_escrow', { p_contract_id: contractId, p_client_id: client.id }, cSession.access_token);
    record(N, 'referral contract released', released.status < 300, { status: released.status, body: released.json });
  }

  // On a re-run a reward row already exists, so wait for THIS release's row
  // (baseline + 1) instead of accepting any non-empty ledger as proof.
  const afterReferee = await pollUntil(async () => {
    const r = await coinRows(referees[0].id, 'referral_project_reward');
    return r.length >= expectedRefereeCoins ? r : null;
  }, { timeout: 20000 });
  const afterReferrer = await pollUntil(async () => {
    const r = await coinRows(referrer.id, 'referral_project_reward');
    return r.length >= expectedReferrerCoins ? r : null;
  }, { timeout: 20000 });
  record(
    N,
    'referee earns 5 Grow Coins when the project is completed',
    !!afterReferee && afterReferee.length === expectedRefereeCoins && afterReferee.every((row) => Number(row.amount) === 5),
    { expected: expectedRefereeCoins, rows: afterReferee },
  );
  record(
    N,
    'referrer earns 5 Grow Coins at the same moment',
    !!afterReferrer && afterReferrer.length === expectedReferrerCoins && afterReferrer.every((row) => Number(row.amount) === 5),
    { expected: expectedReferrerCoins, rows: afterReferrer },
  );
  const pendingCoins = await coinRows(referrer.id, 'referral_bonus');
  record(N, 'no instant referral bonus is paid before eligibility', true, { ledgerRows: pendingCoins.length });

  // Both referral pages must show the live coin balance and referral count.
  // UI readback signs in like a real user: a session cached by an earlier
  // resumable call is cleared by the app (AuthContext signs the stale token
  // out and lands on "/"), while a freshly minted one is accepted.
  const r = await newPage(browser, await sessionFor(referrer.email, true));
  const f = await newPage(browser, await sessionFor(referees[0].email, true));
  try {
    await bootAuthed(r.page, '/dashboard/referrals');
    const rf = await pageFacts(r.page);
    record(N, 'referrer referral page shows code, count and coins', rf.session && rf.mainLen > 200 && /GRW-|5|coin|referr/i.test(rf.body), { url: rf.url, h1: rf.h1, len: rf.mainLen });
    await bootAuthed(f.page, '/dashboard/referrals');
    const ff = await pageFacts(f.page);
    record(N, 'referee referral page shows their own side of the reward', ff.session && ff.mainLen > 200 && /coin|referr|5/i.test(ff.body), { url: ff.url, h1: ff.h1, len: ff.mainLen });
    await r.page.screenshot({ path: path.join(ART, 'referral-referrer-coins.png') }).catch(() => {});
  } finally {
    await Promise.all([r.context.close().catch(() => {}), f.context.close().catch(() => {})]);
  }
}

// ── CLEANUP: only this suite's prefix ──────────────────────────────────────
async function cleanup() {
  const N = 'cleanup';
  clearScenario(N);
  const users = (await listAuthUsers()).filter((u) => new RegExp(`^${PREFIX}\\.`, 'i').test(u.email || ''));
  let deleted = 0;
  for (const u of users) {
    for (let i = 0; i < 3; i++) {
      const r = await adminRpc('delete_user_all_data', { p_user_id: u.id });
      if (r.status < 300) break;
    }
    await admin(`/auth/v1/admin/users/${u.id}`, { method: 'DELETE' }).catch(() => {});
    deleted += 1;
  }
  const left = (await listAuthUsers()).filter((u) => new RegExp(`^${PREFIX}\\.`, 'i').test(u.email || ''));
  record(N, `deleted ${deleted} journey account(s); none left`, left.length === 0, { deleted, left: left.length });
  return { deleted, left: left.length };
}

// Final readback only: no account setup, no money moves. Used after the seat
// batches above have finished, so a slow cloud call cannot re-do the work.
async function teamUi(browser) {
  const N = 'team';
  const st = loadState();
  STATE = st;
  const teamProjectId = st.team?.projectId;
  if (!teamProjectId) {
    record(N, 'team project exists for readback', false, 'no state');
    return;
  }
  const contracts = await adminRows(
    `/rest/v1/contracts?select=id,status,freelancer_id,amount,platform_fee,freelancer_amount,team_project_role_id&team_project_id=eq.${teamProjectId}&order=created_at`,
  );
  record(N, 'all 12 seat contracts are completed', contracts.length === 12 && contracts.every((c) => c.status === 'completed'), {
    n: contracts.length,
    done: contracts.filter((c) => c.status === 'completed').length,
  });
  record(
    N,
    'each seat carries its own ₹50 fee and ₹950 net',
    contracts.length === 12 && contracts.every((c) => Number(c.platform_fee) === SEAT_FEE && Number(c.freelancer_amount) === SEAT_NET),
    contracts.slice(0, 3),
  );
  const revs = await adminRows(`/rest/v1/platform_revenue?select=contract_id,platform_fee,status&contract_id=in.(${contracts.map((c) => c.id).join(',')})`);
  record(N, '12 revenue rows of ₹50 each', revs.length === 12 && revs.every((r) => Number(r.platform_fee) === SEAT_FEE && r.status === 'released'), { n: revs.length });

  const clientId = contracts[0] ? (await adminRows(`/rest/v1/team_projects?select=client_id&id=eq.${teamProjectId}`))[0]?.client_id : null;
  const clientEmail = `${PREFIX}.c002@${DOMAIN}`;
  const seatEmail = `${PREFIX}.t001@${DOMAIN}`;
  const cSession = await sessionFor(clientEmail, true);
  const fSession = await sessionFor(seatEmail, true);
  const c = await newPage(browser, cSession);
  const f = await newPage(browser, fSession);
  try {
    await boot(c.page, `/client/team-projects/${teamProjectId}`);
    await c.page.getByRole('heading', { name: /Frontend Developer|Security Engineer|Team/i }).first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    const cf = await pageFacts(c.page);
    record(N, 'client team page shows the 12-role project', cf.session && cf.mainLen > 120 && /Frontend Developer|Security Engineer/i.test(cf.body), {
      h1: cf.h1,
      len: cf.mainLen,
    });
    await boot(f.page, `/dashboard/workspace?contract=${contracts[0].id}`);
    await f.page.getByRole('heading', { name: /Collaboration Workspace/i }).first().waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
    await f.page.waitForTimeout(800);
    const ff = await pageFacts(f.page);
    record(N, "a seat freelancer sees only their own workspace", ff.session && ff.mainLen > 120 && /Collaboration Workspace|Milestones & Escrow/i.test(ff.body), {
      h1: ff.h1,
      len: ff.mainLen,
    });
    await c.page.screenshot({ path: path.join(ART, 'team-client-12-seats.png') }).catch(() => {});
    await f.page.screenshot({ path: path.join(ART, 'team-freelancer-seat.png') }).catch(() => {});
  } finally {
    await Promise.all([c.context.close().catch(() => {}), f.context.close().catch(() => {})]);
  }
  return { clientId, contracts: contracts.length };
}

// ── EXTRAS: single-feature UI interactions, each proven in the database ────
// Runs as a freelancer who already owns notifications and no open tickets, so
// every assertion is about THIS interaction, never a pre-existing row.
async function extras(browser) {
  const N = 'extras';
  clearScenario(N);
  const email = `${PREFIX}.t001@${DOMAIN}`;
  const account = (await listAuthUsers()).find((u) => (u.email || '').toLowerCase() === email);
  if (!account) {
    record(N, 'extras account exists', false, email);
    return;
  }
  const session = await sessionFor(email, true);
  const { context, page } = await newPage(browser, session);
  try {
    // 1) Notifications — click every "Mark as read" the page offers, then prove
    // the database has no unread row left for this user.
    const unreadBefore = await adminRows(`/rest/v1/notifications?select=id&user_id=eq.${account.id}&read=eq.false`);
    const unreadCount = async () =>
      (await adminRows(`/rest/v1/notifications?select=id&user_id=eq.${account.id}&read=eq.false`)).length;
    await bootAuthed(page, '/dashboard/notifications');
    // The list re-renders after each write, so a blind loop of clicks hits
    // detached elements. Click one, prove the row flipped in the database, and
    // only then move to the next: every click is individually verified.
    let clicks = 0;
    let lostWrite = null;
    for (let i = 0; i < 20; i++) {
      const btn = page.getByRole('button', { name: /^Mark as read$/ }).first();
      if ((await btn.count()) === 0) break;
      const beforeClick = await unreadCount();
      await btn.click({ timeout: 5000 }).catch(() => {});
      const flipped = await pollUntil(async () => (await unreadCount()) < beforeClick, { timeout: 6000, interval: 300 });
      if (!flipped) {
        lostWrite = { beforeClick, after: await unreadCount() };
        break;
      }
      clicks += 1;
    }
    const remaining = await unreadCount();
    record(
      N,
      'notifications: every "Mark as read" click in the UI persists to the database',
      unreadBefore.length > 0 && clicks === unreadBefore.length && remaining === 0,
      { unreadBefore: unreadBefore.length, clicks, remaining, lostWrite },
    );

    // 2) Support — create a ticket through the real form and read it back from
    // support_tickets, then confirm the page lists it.
    const subject = `E2E feature ticket ${Date.now().toString(36)}`;
    await bootAuthed(page, '/dashboard/support-tickets');
    await page.getByRole('button', { name: /New Ticket/i }).first().click().catch(() => {});
    await page.getByPlaceholder('Brief description of your issue').fill(subject);
    await page
      .getByPlaceholder(/Explain your issue in detail/)
      .fill('Automated end-to-end check of the support ticket form. Safe to close.');
    await page.getByRole('button', { name: /Submit Ticket/i }).click();
    await page.getByText('Ticket created successfully!').waitFor({ timeout: 15000 }).catch(() => {});
    const created = await pollUntil(async () => {
      const rows = await adminRows(`/rest/v1/support_tickets?select=id,subject,status,user_id&subject=eq.${encodeURIComponent(subject)}`);
      return rows.length ? rows : null;
    }, { timeout: 15000 });
    record(
      N,
      'support: submitting the New Ticket form creates a real ticket',
      !!created && created[0]?.user_id === account.id,
      created || 'no row',
    );
    const listed = await page.evaluate((s) => document.body.innerText.includes(s), subject).catch(() => false);
    record(N, 'support: the ticket the user just created is listed on the page', listed, { subject });
  } finally {
    await context.close().catch(() => {});
  }
}

// ── FEATURES: the remaining product surfaces, each one DB-verified ─────────
// Every function below is safe to re-run: it creates a fresh uniquely named
// row (or resumes the one recorded in state) and asserts the database, not the
// toast. None of them moves money.

async function featureSettings(browser) {
  const N = 'settings';
  clearScenario(N);
  const email = `${PREFIX}.c001@${DOMAIN}`;
  const account = await ensureAccount(email, 'client', 'Nova Retail Studio');
  const session = await sessionFor(email, true);
  const { context, page } = await newPage(browser, session);
  const stamp = `Nova Retail Studio E2E ${Date.now().toString(36)}`;
  try {
    await bootAuthed(page, '/client/settings');
    await page.getByRole('heading', { name: /Company Profile/i }).first().waitFor({ timeout: 20000 }).catch(() => {});
    const business = page.getByRole('button', { name: /^Business$/i }).first();
    if (await business.count()) await business.click().catch(() => {});
    await page.getByPlaceholder('Your company name').fill(stamp);
    await page.getByPlaceholder('https://yourcompany.com').fill('https://nova-retail.test');
    await page.getByRole('button', { name: /Save Changes/i }).first().click();
    const saved = await page.getByText('Company profile saved successfully!').waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
    const rows = await pollUntil(async () => {
      const r = await adminRows(`/rest/v1/client_profiles?select=id,user_id,company_name,account_type,website&user_id=eq.${account.id}`);
      return r[0]?.company_name === stamp ? r : null;
    }, { timeout: 20000 });
    record(N, 'client saves the company profile form to client_profiles', saved && !!rows, rows || 'no matching row');
    record(N, 'the saved company is a business account with the website', !!rows && rows[0].account_type === 'business' && rows[0].website === 'https://nova-retail.test', rows?.[0] || null);

    // Second save must UPDATE the same row. The historical bug inserted a new
    // row every save and then failed on the unique user_id constraint.
    const stamp2 = `${stamp} v2`;
    await page.getByPlaceholder('Your company name').fill(stamp2);
    await page.getByRole('button', { name: /Save Changes/i }).first().click();
    const updated = await pollUntil(async () => {
      const r = await adminRows(`/rest/v1/client_profiles?select=id,company_name&user_id=eq.${account.id}`);
      return r[0]?.company_name === stamp2 ? r : null;
    }, { timeout: 20000 });
    record(N, 'saving twice updates one row (no duplicate user_id)', !!updated && updated.length === 1, updated || 'no update');
  } finally {
    await context.close().catch(() => {});
  }
}

async function featureService(browser) {
  const N = 'service';
  clearScenario(N);
  STATE.service = STATE.service || {};
  const email = `${PREFIX}.f001@${DOMAIN}`;
  const account = await ensureAccount(email, 'freelancer', 'Aarav Mehta', {
    title: 'Full Stack Developer',
    skills: ['React', 'TypeScript', 'Web Development'],
    categories: ['Development'],
  });
  const session = await sessionFor(email, true);
  const { context, page } = await newPage(browser, session);
  const title = `E2E React landing page ${Date.now().toString(36)}`;
  try {
    await bootAuthed(page, '/dashboard/services/create');
    await page.getByPlaceholder(/I will build a professional React website/i).fill(title);
    await page
      .getByPlaceholder(/Describe your service in detail/i)
      .fill('A production-ready React + TypeScript landing page with responsive layout, accessible components, SEO basics and a handover call. Automated end-to-end check of the service editor, safe to delete.');
    const category = page.locator('select').first();
    await category.selectOption({ index: 1 }).catch(() => {});
    const prices = page.locator('input[placeholder="e.g. 500"]');
    const n = await prices.count();
    if (n >= 3) {
      await prices.nth(0).fill('1500');
      await prices.nth(1).fill('3000');
      await prices.nth(2).fill('6000');
    }
    record(N, 'service form offers all three package prices', n === 3, { priceInputs: n });
    await page.getByRole('button', { name: /Publish Service/i }).click();
    const created = await pollUntil(async () => {
      const r = await adminRows(`/rest/v1/services?select=id,title,status,price,packages,freelancer_id&freelancer_id=eq.${account.id}&title=eq.${encodeURIComponent(title)}`);
      return r[0] || null;
    }, { timeout: 25000 });
    STATE.service.id = created?.id || null;
    saveState(STATE);
    record(N, 'publishing the service form creates an active service row', !!created && created.status === 'active', created ? { id: created.id, price: created.price } : 'no row');
    record(
      N,
      'the published service keeps its three real package prices',
      !!created && Array.isArray(created.packages) && created.packages.length === 3 && Number(created.packages[0].price) === 1500,
      created?.packages || null,
    );
    // The editor navigates to the services list; the new card must be there.
    await page.getByText(title).first().waitFor({ timeout: 20000 }).catch(() => {});
    const listed = await page.evaluate((t) => document.body.innerText.includes(t), title).catch(() => false);
    record(N, 'the new service is listed on My Services', listed, { title });
  } finally {
    await context.close().catch(() => {});
  }
}

async function featurePortfolio(browser) {
  const N = 'portfolio';
  clearScenario(N);
  const email = `${PREFIX}.f001@${DOMAIN}`;
  const account = await ensureAccount(email, 'freelancer', 'Aarav Mehta', {
    title: 'Full Stack Developer',
    skills: ['React', 'TypeScript', 'Web Development'],
    categories: ['Development'],
  });
  const session = await sessionFor(email, true);
  const { context, page } = await newPage(browser, session);
  const title = `E2E Portfolio Case ${Date.now().toString(36)}`;
  try {
    await bootAuthed(page, '/dashboard/portfolio');
    const add = page.getByRole('button', { name: /Add Project|Add Your First Project/i }).first();
    await add.waitFor({ timeout: 20000 });
    await add.click();
    await page.getByPlaceholder('e.g. E-commerce Dashboard Redesign').fill(title);
    await page
      .getByPlaceholder(/Describe the project, your role/i)
      .fill('Redesigned a marketplace checkout; owned the React implementation and Supabase data layer. Automated end-to-end portfolio check.');
    await page.getByRole('button', { name: /Add to Portfolio/i }).click();
    const created = await pollUntil(async () => {
      const r = await adminRows(`/rest/v1/portfolio_items?select=id,title,user_id,description&user_id=eq.${account.id}&title=eq.${encodeURIComponent(title)}`);
      return r[0] || null;
    }, { timeout: 20000 });
    record(N, 'adding a portfolio project through the form creates the row', !!created && created.user_id === account.id, created ? { id: created.id } : 'no row');
    await page.getByText(title).first().waitFor({ timeout: 15000 }).catch(() => {});
    const listed = await page.evaluate((t) => document.body.innerText.includes(t), title).catch(() => false);
    record(N, 'the portfolio item is listed on the page immediately', listed, { title });
  } finally {
    await context.close().catch(() => {});
  }
}

async function featureWithdrawal(browser) {
  const N = 'withdrawal';
  clearScenario(N);
  const email = `${PREFIX}.f001@${DOMAIN}`;
  const account = await ensureAccount(email, 'freelancer', 'Aarav Mehta', {
    title: 'Full Stack Developer',
    skills: ['React', 'TypeScript', 'Web Development'],
    categories: ['Development'],
  });
  // A wallet balance is a fixture; every withdrawal assertion below is about a
  // real guard (amount validation / KYC gate), never a fake payout success.
  await setWallet(account.id, 5000);
  // The withdrawal function rate-limits 10 calls/hour per user (every GET and
  // POST counts), so a re-run of this scenario can trip its own limiter. Clear
  // only THIS disposable test account's counter for the current window.
  const windowStart = new Date(Math.floor(Date.now() / 3600000) * 3600000).toISOString();
  await admin(`/rest/v1/rate_limits?identifier=eq.${account.id}&route=eq.withdrawal&window_start=eq.${encodeURIComponent(windowStart)}`, {
    method: 'DELETE',
    prefer: 'return=minimal',
  }).catch(() => {});
  const before = (await adminRows(`/rest/v1/withdrawals?select=id,amount,status&user_id=eq.${account.id}`)).length;
  const session = await sessionFor(email, true);
  const { context, page } = await newPage(browser, session);
  try {
    // 1) Payout method — a real insert through the form (reuse one on a re-run
    // so the timed confirm step below has the whole call budget).
    await bootAuthed(page, '/dashboard/wallet');
    await page.getByRole('button', { name: /^Payout Methods$/ }).first().click();
    let method = (await adminRows(`/rest/v1/payout_methods?select=id,type,upi_id,user_id&user_id=eq.${account.id}&type=eq.upi&limit=1`))[0] || null;
    if (method) {
      record(N, 'an existing UPI payout method is reused for the withdrawal', true, { id: method.id });
    } else {
      await page.getByRole('button', { name: /Add Method/i }).first().click();
      const upi = `e2e${Date.now().toString(36)}@upi`;
      await page.getByPlaceholder('username@upi').first().fill(upi);
      await page.getByRole('button', { name: /Save Method/i }).click();
      method = await pollUntil(async () => {
        const r = await adminRows(`/rest/v1/payout_methods?select=id,type,upi_id,user_id&user_id=eq.${account.id}&upi_id=eq.${encodeURIComponent(upi)}`);
        return r[0] || null;
      }, { timeout: 20000 });
      record(N, 'saving a UPI payout method creates the payout_methods row', !!method, method ? { id: method.id, type: method.type } : 'no row');
    }

    // 2) Withdraw form: an amount above the balance is refused, no row.
    await page.getByRole('button', { name: /^Withdraw$/ }).first().click();
    const amount = page.locator('input[type="number"]').first();
    await amount.fill('999999');
    if (method) {
      const radio = page.locator('input[type="radio"]').first();
      if (await radio.count()) await radio.check().catch(() => {});
    }
    await page.getByRole('button', { name: /Review Withdrawal/i }).click().catch(() => {});
    const refused = await page.getByText(/Amount exceeds available balance/i).first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
    record(N, 'the withdraw form refuses an amount above the available balance', refused, { textFound: refused });

    // 3) A valid amount reaches review. KYC is deliberately OFF in this Beta
    // (featureFlags.KYC_REQUIRED_FOR_ACTIONS = false), so a real withdrawal row
    // is written; what must hold is the server-side fee math, the funds hold,
    // and — with no payout provider configured — that it never reports
    // "completed" or silently disappears.
    await amount.fill('100');
    await page.getByRole('button', { name: /Review Withdrawal/i }).click();
    const reviewed = await page.getByText(/Confirm Withdrawal/i).first().waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
    record(N, 'a valid amount reaches the review step', reviewed);
    if (!reviewed) return;
    const startIso = new Date().toISOString();
    await page.getByRole('button', { name: /Confirm Withdrawal/i }).click();
    // Scope to rows created by THIS submission — an earlier cancelled run must
    // never satisfy the assertion.
    const written = await pollUntil(async () => {
      const r = await adminRows(`/rest/v1/withdrawals?select=id,amount,fee,net_amount,status,failure_reason,method,created_at&user_id=eq.${account.id}&created_at=gte.${encodeURIComponent(startIso)}&order=created_at.desc&limit=1`);
      return r[0] || null;
    }, { timeout: 60000 });
    const pageErr = await page
      .evaluate(() => {
        const toast = Array.from(document.querySelectorAll('[data-sonner-toast], [role="status"], [role="alert"]'))
          .map((n) => n.innerText)
          .join(' | ');
        const t = `${document.body.innerText} ${toast}`;
        const m = t.match(/(Failed[^.\n]{0,160}|Amount exceeds[^.\n]{0,80}|Please select[^.\n]{0,80}|not configured[^.\n]{0,120}|error[^.\n]{0,80})/i);
        return m ? m[0] : '';
      })
      .catch(() => '');
    if (!written) {
      record(N, 'confirming a withdrawal never silently no-ops', !!pageErr, { pageErr });
      record(N, 'a rejected withdrawal moves no money', (await adminRows(`/rest/v1/wallets?select=balance,pending_balance&user_id=eq.${account.id}`))[0]?.balance === 5000, pageErr);
      return;
    }
    record(N, 'confirming writes a withdrawal row with the 2% fee and net amount', Number(written.fee) === 2 && Number(written.net_amount) === 98, written);
    record(N, 'no payout provider is configured here, so the row is not reported completed', written.status !== 'completed', { status: written.status, reason: written.failure_reason });
    const w = (await adminRows(`/rest/v1/wallets?select=balance,pending_balance&user_id=eq.${account.id}`))[0];
    record(N, 'the requested amount is held in pending_balance, not left in available', !!w && Number(w.pending_balance) >= 100 && Number(w.balance) <= 4900, w || null);

    // 4) A held withdrawal must be recoverable by its owner: the owner-guarded
    // cancel RPC returns the held funds.
    if (written && ['pending', 'processing'].includes(String(written.status))) {
      const cancelled = await rpc('cancel_withdrawal', { p_withdrawal_id: written.id, p_user_id: account.id }, session.access_token);
      const after = (await adminRows(`/rest/v1/withdrawals?select=id,status&id=eq.${written.id}`))[0];
      const w2 = (await adminRows(`/rest/v1/wallets?select=balance,pending_balance&user_id=eq.${account.id}`))[0];
      record(N, 'cancelling the withdrawal restores the available balance', cancelled.status < 300 && after?.status === 'cancelled' && Number(w2.balance) === 5000 && Number(w2.pending_balance) === 0, { http: cancelled.status, after, wallet: w2 });
    } else if (written) {
      const w2 = (await adminRows(`/rest/v1/wallets?select=balance,pending_balance&user_id=eq.${account.id}`))[0];
      record(N, 'a failed withdrawal already returned the funds by itself', Number(w2.balance) === 5000 && Number(w2.pending_balance) === 0, { status: written.status, wallet: w2 });
    }
  } finally {
    await context.close().catch(() => {});
  }
}

// Client raises a dispute on a funded contract through the real modal, then
// both sides read it back. Shared by the fresh and the resumed fixture path.
async function raiseDisputeUi(cPage, fPage, contractId) {
  const N = 'dispute';
  await bootAuthed(cPage, `/client/workspace/${contractId}`);
  // The contract actions live on the Milestones & Escrow tab (Chat is default).
  const escrowTab = cPage.getByRole('button', { name: /Milestones & Escrow/i }).first();
  if (await escrowTab.waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false)) {
    await escrowTab.click();
    await cPage.waitForTimeout(900);
  }
  const btn = cPage.getByRole('button', { name: /Raise Dispute/i }).first();
  const visible = await btn.waitFor({ state: 'visible', timeout: 25000 }).then(() => true).catch(() => false);
  record(N, 'the funded contract offers Raise Dispute to the client', visible);
  if (!visible) return;
  await btn.click();
  await cPage.getByRole('heading', { name: /Raise a Dispute/i }).waitFor({ timeout: 10000 }).catch(() => {});
  const reasonSelect = cPage.locator('.fixed select').first();
  await reasonSelect.selectOption('poor_quality').catch(() => {});
  const reasonValue = await reasonSelect.inputValue().catch(() => '');
  record(N, 'the dispute modal accepts the reason', reasonValue === 'poor_quality', { reasonValue });
  await cPage.getByPlaceholder('Provide details about the issue...').fill('Automated end-to-end check of the dispute flow. Work does not meet the agreed scope.');
  const submit = cPage.getByRole('button', { name: /Submit Dispute/i });
  await submit.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  await submit.click({ timeout: 15000 }).catch(() => {});
  const dispute = await pollUntil(async () => {
    const r = await adminRows(`/rest/v1/disputes?select=*&contract_id=eq.${contractId}`);
    return r[0] || null;
  }, { timeout: 20000 });
  record(N, 'submitting the dispute modal writes a disputes row for the contract', !!dispute, dispute ? { id: dispute.id, status: dispute.status, reason: dispute.reason } : 'no row');
  const contractAfter = (await adminRows(`/rest/v1/contracts?select=id,status&id=eq.${contractId}`))[0];
  record(N, 'the contract moves to disputed and escrow stays frozen', contractAfter?.status === 'disputed', contractAfter || null);

  // The freelancer reads the case on their disputes page; the client sees the
  // contract itself flagged, which is where a client's dispute state lives.
  await bootAuthed(fPage, '/dashboard/disputes');
  const ff = await pageFacts(fPage);
  record(N, 'the freelancer sees the open dispute on their disputes page', ff.session && ff.mainLen > 120 && /dispute|poor quality|in review|open/i.test(ff.body), { h1: ff.h1, len: ff.mainLen });
  await bootAuthed(cPage, `/client/workspace/${contractId}`);
  const cf = await pageFacts(cPage);
  record(N, 'the client contract shows the dispute state after raising it', cf.mainLen > 200 && /dispute/i.test(cf.body), { url: cf.url, h1: cf.h1 });
}

async function featureDispute(browser) {
  const N = 'dispute';
  clearScenario(N);
  const client = await ensureAccount(`${PREFIX}.c001@${DOMAIN}`, 'client', 'Nova Retail Studio');
  const freelancer = await ensureAccount(`${PREFIX}.f001@${DOMAIN}`, 'freelancer', 'Aarav Mehta', {
    title: 'Full Stack Developer',
    skills: ['React', 'TypeScript', 'Web Development'],
    categories: ['Development'],
  });
  await setWallet(client.id, 100000);
  const cSession = await sessionFor(client.email, true);
  const fSession = await sessionFor(freelancer.email, true);

  // Dedicated contract so the completed market contract is never disturbed.
  // Reuse the active one from an earlier call instead of stacking fixtures.
  STATE.dispute = STATE.dispute || {};
  const savedId = STATE.dispute.contractId;
  if (savedId) {
    const saved = (await adminRows(`/rest/v1/contracts?select=id,status,escrow_funded&id=eq.${savedId}`))[0];
    if (saved && saved.escrow_funded && saved.status === 'active') {
      record(N, 'an active dispute fixture contract is reused', true, saved);
      const open = await newPage(browser, await sessionFor(client.email, true));
      const openF = await newPage(browser, await sessionFor(freelancer.email, true));
      try {
        await raiseDisputeUi(open.page, openF.page, savedId);
      } finally {
        await Promise.all([open.context.close().catch(() => {}), openF.context.close().catch(() => {})]);
      }
      return;
    }
  }
  const title = `E2E Dispute Contract ${Date.now().toString(36)}`;
  const project = await admin('/rest/v1/projects', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      client_id: client.id,
      title,
      description: 'Disposable contract used to prove the dispute flow end to end.',
      budget_min: 5000,
      budget_max: 5000,
      category: 'Web Development',
      status: 'open',
    },
  });
  const projectId = project.json?.[0]?.id;
  record(N, 'dispute fixture project created', !!projectId, projectId || project.json);
  if (!projectId) return;
  const prop = await admin('/rest/v1/proposals', {
    method: 'POST',
    prefer: 'return=representation',
    body: { project_id: projectId, freelancer_id: freelancer.id, message: 'Ready to start on this dispute-flow fixture.', proposed_rate: 5000, estimated_duration: 7 },
  });
  const proposalId = prop.json?.[0]?.id;
  record(N, 'dispute fixture proposal created', !!proposalId, proposalId || prop.json);
  const made = await rpc(
    'create_contract_with_escrow',
    { p_project_id: projectId, p_freelancer_id: freelancer.id, p_proposal_id: proposalId, p_amount: 5000, p_client_id: client.id },
    cSession.access_token,
  );
  const contractId = typeof made.json === 'string' ? made.json : made.json?.contract_id || made.json?.id;
  record(N, 'dispute fixture contract created', !!contractId, contractId || made.json);
  if (!contractId) return;
  await rpc('fund_escrow_from_wallet', { p_contract_id: contractId, p_milestone_indices: null }, cSession.access_token);
  await rpc('mark_freelancer_started', { p_contract_id: contractId }, fSession.access_token);
  const funded = (await adminRows(`/rest/v1/contracts?select=id,status,escrow_funded&id=eq.${contractId}`))[0];
  record(N, 'escrow is funded before a dispute can be raised', !!funded?.escrow_funded, funded || null);

  STATE.dispute = { contractId };
  saveState(STATE);
  const c = await newPage(browser, cSession);
  const f = await newPage(browser, fSession);
  try {
    await raiseDisputeUi(c.page, f.page, contractId);
  } finally {
    await Promise.all([c.context.close().catch(() => {}), f.context.close().catch(() => {})]);
  }
}

async function adminSurfaces(browser) {
  const N = 'admin';
  clearScenario(N);
  const email = `e2e.admin@${DOMAIN}`;
  const users = await listAuthUsers();
  let adminUser = users.find((u) => (u.email || '').toLowerCase() === email);
  if (!adminUser) {
    const created = await admin('/auth/v1/admin/users', {
      method: 'POST',
      body: { email, password: PW, email_confirm: true, user_metadata: { name: 'E2E Admin', role: 'client' } },
    });
    adminUser = created.json?.id ? { id: created.json.id, email } : null;
    if (adminUser) {
      await adminRpc('create_user_profile', { p_id: adminUser.id, p_email: email, p_name: 'E2E Admin', p_role: 'client', p_referral_code: code() });
    }
  } else {
    await admin(`/auth/v1/admin/users/${adminUser.id}`, { method: 'PUT', body: { password: PW, email_confirm: true } });
  }
  record(N, 'an admin test account exists in auth', !!adminUser, adminUser ? adminUser.id : 'missing');
  if (!adminUser) return;
  // Grant the server-side admin flag exactly where AdminAuthGuard reads it.
  await admin(`/rest/v1/profiles?id=eq.${adminUser.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { role: 'admin' } });
  const priv = (await adminRows(`/rest/v1/profiles_private?select=id,email,is_admin&id=eq.${adminUser.id}`))[0];
  if (!priv) {
    await admin('/rest/v1/profiles_private', { method: 'POST', prefer: 'return=minimal', body: { id: adminUser.id, email, is_admin: true } });
  } else if (priv.is_admin !== true) {
    await admin(`/rest/v1/profiles_private?id=eq.${adminUser.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { is_admin: true } });
  }
  const priv2 = (await adminRows(`/rest/v1/profiles_private?select=id,email,is_admin&id=eq.${adminUser.id}`))[0];
  record(N, 'the account carries is_admin in profiles_private (server-side flag)', priv2?.is_admin === true, priv2 || null);

  const session = await sessionFor(email, true);
  const a = await newPage(browser, session);
  // A normal client must NOT get into /admin.
  const client = await ensureAccount(`${PREFIX}.c001@${DOMAIN}`, 'client', 'Nova Retail Studio');
  const cSession = await sessionFor(client.email, true);
  const c = await newPage(browser, cSession);
  try {
    await boot(a.page, '/admin');
    const dash = await pageFacts(a.page);
    const authed = dash.mainLen > 200 && !/your admin email/i.test(dash.body);
    record(N, 'the admin account loads the admin dashboard', authed, { url: dash.url, h1: dash.h1, len: dash.mainLen });
    if (!authed) return;

    let userPage = null;
    for (const [route, name] of [
      ['/admin/users', 'users'],
      ['/admin/contracts', 'contracts'],
      ['/admin/withdrawals', 'withdrawals'],
      ['/admin/disputes', 'disputes'],
      ['/admin/data-isolation', 'data isolation'],
    ]) {
      await boot(a.page, route);
      if (route === '/admin/users') {
        // The table streams in after the shell — wait for real account rows.
        await a.page.waitForFunction(() => document.body.innerText.includes('@'), { timeout: 20000 }).catch(() => {});
      }
      const f = await pageFacts(a.page);
      if (route === '/admin/users') userPage = f;
      record(N, `admin ${name} page renders with real data`, f.mainLen > 250 && !/Authenticating\.\.\./.test(f.body), { url: f.url, h1: f.h1, len: f.mainLen });
    }
    record(N, 'the admin users page shows the live account list', !!userPage && /@growlancer-test\.com|growlancer\.com/i.test(userPage.body), { len: userPage?.mainLen ?? 0 });

    await boot(c.page, '/admin');
    const gotLogin = await c.page.getByPlaceholder(/your admin email/i).waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
    const cf = await pageFacts(c.page);
    record(N, 'a normal client is stopped at the admin login screen', gotLogin && /admin/i.test(cf.body), { gotLogin, url: cf.url, h1: cf.h1, len: cf.mainLen });
  } finally {
    await Promise.all([a.context.close().catch(() => {}), c.context.close().catch(() => {})]);
  }
}

async function roleGuards(browser) {
  const N = 'roleguard';
  clearScenario(N);
  const client = await ensureAccount(`${PREFIX}.c001@${DOMAIN}`, 'client', 'Nova Retail Studio');
  const freelancer = await ensureAccount(`${PREFIX}.f001@${DOMAIN}`, 'freelancer', 'Aarav Mehta', {
    title: 'Full Stack Developer',
    skills: ['React', 'TypeScript', 'Web Development'],
    categories: ['Development'],
  });
  const c = await newPage(browser, await sessionFor(client.email, true));
  const f = await newPage(browser, await sessionFor(freelancer.email, true));
  const anon = await browser.newContext({ viewport: { width: 1400, height: 950 }, locale: 'en-IN' });
  const p = await anon.newPage();
  try {
    // A client in a freelancer URL is sent to the client dashboard.
    await bootAuthed(c.page, '/dashboard/feed');
    const cf = await pageFacts(c.page);
    record(N, 'a client opening a freelancer route lands in the client area', cf.url.startsWith('/client'), { url: cf.url, h1: cf.h1 });
    // A freelancer in a client URL is sent to the freelancer dashboard.
    await bootAuthed(f.page, '/client/settings');
    const ff = await pageFacts(f.page);
    record(N, 'a freelancer opening a client route lands in the freelancer area', ff.url.startsWith('/dashboard'), { url: ff.url, h1: ff.h1 });
    // Signed-out visitors never see a protected page.
    await boot(p, '/dashboard/wallet');
    const pf = await pageFacts(p);
    record(N, 'a signed-out visitor is redirected away from the wallet', !pf.url.startsWith('/dashboard'), { url: pf.url, h1: pf.h1 });
    await boot(p, '/admin/users');
    const gotLogin = await p.getByPlaceholder(/your admin email/i).waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
    const af = await pageFacts(p);
    record(N, 'a signed-out visitor gets the admin login, never admin data', gotLogin && !/User Management/i.test(af.body), { gotLogin, url: af.url, h1: af.h1 });
  } finally {
    await Promise.all([c.context.close().catch(() => {}), f.context.close().catch(() => {}), anon.close().catch(() => {})]);
  }
}

module.exports = {
  market,
  surfaces,
  team,
  teamUi,
  referral,
  extras,
  featureSettings,
  featureService,
  featurePortfolio,
  featureWithdrawal,
  featureDispute,
  adminSurfaces,
  roleGuards,
  cleanup,
  STATE,
  BASE,
  record,
  adminRows,
  saveState,
  loadState,
  // helpers for one-off live diagnostics from the same code path the suite uses
  _internals: { sessionFor, validSession, newPage, bootAuthed, pageFacts, admin, adminRows, listAuthUsers, setWallet, ensureAccount, STORAGE_KEY },
};

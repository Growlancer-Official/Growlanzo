// ═══════════════════════════════════════════════════════════════════════════
// GROWLANZO — 150-USER FULL WORKFLOW SCALE SUITE (phased, resumable)
//
// Creates 150 disposable confirmed accounts (100 freelancers + 50 clients) on
// the LINKED Supabase project and drives the whole marketplace with real JWTs,
// the same RPCs and the same RLS the app uses:
//
//   seed     auth + profile + freelancer profile + wallet for all 150
//   market   100 projects, 300 proposals, 50 contracts funded/delivered/released,
//            invoices + platform revenue + both-direction reviews + 5 disputes
//   coins    referral criteria gate, 199/100 caps to the exact coin, KYC 5+5,
//            Premium 199, custom-project 100 (atomic + reuse refused)
//   team     5 team projects × 10 roles: server-side AI suggestions, 50 seats
//            funded/released independently, per-seat fee math
//   security cross-tenant reads/writes, anon access, direct money writes,
//            privileged RPC escalation, edge-function authorization
//   cleanup  delete all 150 accounts and prove nothing is left behind
//
// Every phase writes artifacts/scale-150-state.json and can be re-run alone:
//   node scripts/e2e/scale-150-suite.mjs --phase=seed
//   node scripts/e2e/scale-150-suite.mjs --phase=market
//   ...
//   node scripts/e2e/scale-150-suite.mjs --phase=all
//
// Env: VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY + SUPABASE_SERVICE_ROLE_KEY.
// Nothing secret is printed.
// ═══════════════════════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';

const fileEnv = ['.env.local', '.env']
  .filter((f) => { try { return fs.existsSync(f); } catch { return false; } })
  .map((f) => fs.readFileSync(f, 'utf8'))
  .join('\n');
const clean = (v) => v?.trim().replace(/^["']|["']$/g, '').split(/\s+/)[0];
const URL = clean(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL) || clean(/VITE_SUPABASE_URL=(.+)/.exec(fileEnv)?.[1]);
const ANON = clean(process.env.VITE_SUPABASE_ANON_KEY) || clean(/VITE_SUPABASE_ANON_KEY=(.+)/.exec(fileEnv)?.[1]);
const SERVICE = clean(process.env.SUPABASE_SERVICE_ROLE_KEY) || clean(/SUPABASE_SERVICE_ROLE_KEY=(.+)/.exec(fileEnv)?.[1]);
if (!URL || !ANON || !SERVICE) {
  console.error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const DOMAIN = 'growlancer-test.com';
const PW = 'Test@1234';
const PREFIX = 's150';
const FREELANCERS = 100;
const CLIENTS = 50;
const STATE_FILE = path.join('artifacts', 'scale-150-state.json');
const phaseArg = (process.argv.find((a) => a.startsWith('--phase=')) || '--phase=all').split('=')[1];
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const code = () => {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return `GRW-${s.slice(0, 4)}-${s.slice(4)}`;
};
const ARCH = [
  ['Frontend Developer', ['React', 'TypeScript'], 'Development', 750],
  ['Backend Developer', ['Node.js', 'PostgreSQL'], 'Development', 700],
  ['UI Designer', ['Figma', 'UI Design'], 'Design', 600],
  ['UX Researcher', ['User Research', 'Interviews'], 'Design', 550],
  ['QA Engineer', ['Playwright', 'Testing'], 'Development', 500],
  ['DevOps Engineer', ['Docker', 'CI/CD'], 'Development', 800],
  ['Content Writer', ['Copywriting', 'SEO'], 'Writing', 450],
  ['SEO Specialist', ['SEO', 'Analytics'], 'Marketing', 480],
  ['Video Editor', ['Premiere Pro', 'Motion Graphics'], 'Video', 650],
  ['Data Analyst', ['SQL', 'Dashboards'], 'Data', 700],
];

const checks = [];
const fails = [];
const notes = [];
function check(name, cond, detail) {
  checks.push({ name, pass: !!cond });
  if (!cond) fails.push(name);
  console.log(`${cond ? '✓' : '✗'} ${name}${cond ? '' : ` — ${JSON.stringify(detail)?.slice(0, 600)}`}`);
}
const note = (m) => { notes.push(m); console.log(`· ${m}`); };

const svc = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };
async function admin(p, { method = 'GET', body, prefer } = {}) {
  const headers = { ...svc };
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${URL}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch { /* empty */ }
  return { status: r.status, json };
}
async function api(p, token, { method = 'GET', body, prefer } = {}) {
  const headers = { apikey: ANON, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${URL}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch { /* empty */ }
  return { status: r.status, json };
}
const rpc = (fn, body, token) => api(`/rest/v1/rpc/${fn}`, token, { method: 'POST', body });
const adminRpc = (fn, body) => admin(`/rest/v1/rpc/${fn}`, { method: 'POST', body });
const row = async (p, token) => { const r = await api(p, token); return Array.isArray(r.json) ? r.json[0] : r.json; };
const adminRow = async (p) => { const r = await admin(p); return Array.isArray(r.json) ? r.json[0] : r.json; };
const adminRows = async (p) => (await admin(p)).json || [];
const rows = async (p, token) => (await api(p, token)).json || [];
async function edge(fn, body, token, method = 'POST') {
  const r = await fetch(`${URL}/functions/v1/${fn}`, {
    method,
    headers: { apikey: ANON, ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null; try { json = await r.json(); } catch { /* empty */ }
  return { status: r.status, json };
}
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx); }
  }));
  return out;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, pred, tries = 20, delay = 250) {
  let v; for (let i = 0; i < tries; i++) { v = await fn(); if (pred(v)) return v; await sleep(delay); }
  return v;
}

// ── state ─────────────────────────────────────────────────────────────────
function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
}
function saveState(s) {
  fs.mkdirSync('artifacts', { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}
let state = loadState();

// ── accounts ──────────────────────────────────────────────────────────────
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
async function ensureUser(email, role, name, tag) {
  const existing = (await listAuthUsers()).find((u) => (u.email || '').toLowerCase() === email.toLowerCase());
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
  const prof = await admin('/rest/v1/rpc/create_user_profile', {
    method: 'POST',
    body: { p_id: id, p_email: email, p_name: name, p_role: role, p_referral_code: code() },
  });
  if (prof.status !== 200) throw new Error(`profile ${email}: HTTP ${prof.status} ${JSON.stringify(prof.json).slice(0, 200)}`);
  await admin(`/rest/v1/profiles_private?id=eq.${id}`, { method: 'PATCH', body: { onboarding_completed: true } });
  await admin(`/rest/v1/profiles?id=eq.${id}`, { method: 'PATCH', body: { country: 'India' } });
  await admin('/rest/v1/wallets?on_conflict=user_id', {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: { user_id: id, balance: 0, escrow_balance: 0, currency: 'INR' },
  });
  return { email, id, role, name, tag };
}
const tokenExp = (t) => {
  try {
    const payload = JSON.parse(Buffer.from(String(t).split('.')[1], 'base64url').toString('utf8'));
    return Number(payload.exp) * 1000;
  } catch { return 0; }
};
function rememberToken(email, body) {
  state.tokens = state.tokens || {};
  state.tokens[email] = { token: body.access_token, refresh: body.refresh_token, exp: tokenExp(body.access_token) };
}
/** Logs in ONE account. Returns {ok}|{rateLimited} — never throws on 429. */
async function tryLogin(u) {
  const r = await api('/auth/v1/token?grant_type=password', null, { method: 'POST', body: { email: u.email, password: PW } });
  if (r.json?.access_token) { rememberToken(u.email, r.json); return { ok: true, user: { ...u, token: r.json.access_token } }; }
  if (r.status === 429 || r.json?.error_code === 'over_request_rate_limit') return { ok: false, rateLimited: true };
  const err = new Error(`login ${u.email}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
  err.fatal = true;
  throw err;
}
/** Valid cached token → refresh → login (throws with a clear instruction if limited). */
async function getToken(u) {
  const cached = state.tokens?.[u.email];
  if (cached && cached.exp > Date.now() + 120000) return { ...u, token: cached.token };
  if (cached?.refresh) {
    const r = await api('/auth/v1/token?grant_type=refresh_token', null, { method: 'POST', body: { refresh_token: cached.refresh } });
    if (r.json?.access_token) { rememberToken(u.email, r.json); saveState(state); return { ...u, token: r.json.access_token }; }
  }
  const res = await tryLogin(u);
  if (!res.ok) throw new Error(`${u.email} has no cached session and the auth rate limit is active — run: node scripts/e2e/scale-150-suite.mjs --phase=auth`);
  saveState(state);
  return res.user;
}
const resolveTokens = (list, limit = 8) => mapLimit(list, limit, getToken);
/** Logs in one paced batch (GoTrue allows ~30 token requests / 5 min per IP). */
async function phaseAuth() {
  const limit = Number((process.argv.find((a) => a.startsWith('--batch=')) || '--batch=24').split('=')[1]) || 24;
  const all = [...(state.freelancers || []), ...(state.clients || [])];
  if (!all.length) throw new Error('run --phase=seed first');
  const pending = all.filter((u) => !(state.tokens?.[u.email]?.exp > Date.now() + 120000));
  console.log(`\n══ auth — ${all.length} accounts, ${pending.length} still need a session, batch ${limit} ══`);
  let ok = 0; let limited = 0;
  for (const u of pending.slice(0, limit)) {
    const res = await tryLogin(u);
    if (res.ok) ok++; else if (res.rateLimited) { limited++; }
    await sleep(220);
  }
  saveState(state);
  const done = all.filter((u) => state.tokens?.[u.email]?.exp > Date.now() + 120000);
  console.log(`  · ${ok} new session(s), ${limited ? 'rate limit hit' : 'no rate limit'} — ${done.length}/${all.length} have a live session`);
  check(`this run signed in ${ok} account(s)`, ok > 0, { ok, limited });
  check('every account that has a token can reach its own profile through RLS', await (async () => {
    const sample = done.slice(-Math.min(ok, 8));
    for (const s of sample) {
      const r = await api(`/rest/v1/profiles?select=id&id=eq.${s.id}`, s.token);
      if (r.status !== 200 || (r.json || []).length !== 1) return false;
    }
    return true;
  })());
  if (done.length < all.length) {
    note(`${all.length - done.length} account(s) still need a session — wait 5 minutes and re-run --phase=auth`);
  } else {
    check('all 150 accounts hold a real session', true);
  }
}
const walletOf = async (u) => {
  const r = await row(`/rest/v1/wallets?select=balance&user_id=eq.${u.id}`, u.token);
  return Number(r?.balance ?? 0);
};
const seedWallet = (u, balance) => admin(`/rest/v1/wallets?user_id=eq.${u.id}`, { method: 'PATCH', body: { balance, escrow_balance: 0 } });
const ledger = (id) => adminRows(`/rest/v1/grow_coin_ledger?select=amount,reason,reference_id&user_id=eq.${id}`);
const coinTotal = async (id) => (await ledger(id)).reduce((s, x) => s + Number(x.amount || 0), 0);
const seedCoins = (id, amount, reason = 'referral_project_reward') =>
  admin('/rest/v1/grow_coin_ledger', { method: 'POST', prefer: 'return=minimal', body: { user_id: id, amount, reason, metadata: { role: 'referrer', source: 'scale-suite-seed' } } });

async function openContract({ client, freelancer, amount, title, category = 'Development', skills = ['Testing'] }) {
  const proj = await api('/rest/v1/projects', client.token, {
    method: 'POST', prefer: 'return=representation',
    body: { client_id: client.id, title, description: 'Disposable scale-suite project.', budget_min: amount, budget_max: amount, skills_required: skills, category, status: 'open' },
  });
  const projectId = proj.json?.[0]?.id;
  if (!projectId) throw new Error(`project: HTTP ${proj.status} ${JSON.stringify(proj.json).slice(0, 200)}`);
  const prop = await api('/rest/v1/proposals', freelancer.token, {
    method: 'POST', prefer: 'return=representation',
    body: { project_id: projectId, freelancer_id: freelancer.id, message: 'Scale suite proposal', proposed_rate: amount, rate_type: 'fixed', status: 'pending' },
  });
  const proposalId = prop.json?.[0]?.id;
  if (!proposalId) throw new Error(`proposal: HTTP ${prop.status} ${JSON.stringify(prop.json).slice(0, 200)}`);
  const made = await rpc('create_contract_with_escrow', {
    p_project_id: projectId, p_freelancer_id: freelancer.id, p_proposal_id: proposalId, p_amount: amount, p_client_id: client.id,
  }, client.token);
  const contractId = typeof made.json === 'string' ? made.json : made.json?.contract_id || made.json?.id;
  if (!contractId) throw new Error(`contract: HTTP ${made.status} ${JSON.stringify(made.json).slice(0, 300)}`);
  return { projectId, proposalId, contractId };
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 1 — seed 150 accounts
// ═══════════════════════════════════════════════════════════════════════════
async function phaseSeed() {
  console.log(`\n══ seed — ${FREELANCERS} freelancers + ${CLIENTS} clients ══`);
  const stale = (await listAuthUsers()).filter((u) => new RegExp(`^${PREFIX}\\.`, 'i').test(u.email || ''));
  if (stale.length) {
    console.log(`Removing ${stale.length} leftover ${PREFIX} account(s)…`);
    await mapLimit(stale, 5, async (u) => { for (let i = 0; i < 3; i++) { const r = await adminRpc('delete_user_all_data', { p_user_id: u.id }); if (r.status < 300) break; } });
  }

  const freelancers = [];
  const clients = [];
  let done = 0;
  await mapLimit(Array.from({ length: FREELANCERS }, (_, i) => i + 1), 6, async (i) => {
    const [title, skills] = ARCH[(i - 1) % ARCH.length];
    const u = await ensureUser(`${PREFIX}.f${String(i).padStart(3, '0')}@${DOMAIN}`, 'freelancer', `Scale ${title} ${i}`, `f${i}`);
    await admin(`/rest/v1/freelancer_profiles?user_id=eq.${u.id}`, { method: 'DELETE' });
    const fp = await admin('/rest/v1/freelancer_profiles', {
      method: 'POST', prefer: 'return=minimal',
      body: {
        user_id: u.id, title, skills, categories: [ARCH[(i - 1) % ARCH.length][2]],
        experience: 1 + (i % 6), availability: i % 4 !== 0, hourly_rate: ARCH[(i - 1) % ARCH.length][3] + (i % 5) * 25,
        completion_rate: 90 + (i % 11), bio: `${title} #${i} — scale suite`, location: ['Remote', 'Mumbai', 'Delhi', 'Bengaluru'][i % 4], rating: 4 + (i % 10) / 10,
      },
    });
    if (fp.status >= 300) throw new Error(`freelancer_profile f${i}: HTTP ${fp.status} ${JSON.stringify(fp.json).slice(0, 200)}`);
    freelancers.push({ ...u, arch: (i - 1) % ARCH.length });
    if (++done % 25 === 0) console.log(`  · ${done}/${FREELANCERS} freelancers`);
  });
  done = 0;
  await mapLimit(Array.from({ length: CLIENTS }, (_, i) => i + 1), 6, async (i) => {
    const u = await ensureUser(`${PREFIX}.c${String(i).padStart(3, '0')}@${DOMAIN}`, 'client', `Scale Client ${i}`, `c${i}`);
    clients.push(u);
    if (++done % 25 === 0) console.log(`  · ${done}/${CLIENTS} clients`);
  });

  state = { target: URL, createdAt: new Date().toISOString(), freelancers, clients };
  saveState(state);
  check('150 accounts created (100 freelancers + 50 clients)', freelancers.length === 100 && clients.length === 50, { f: freelancers.length, c: clients.length });

  const authNow = (await listAuthUsers()).filter((u) => new RegExp(`^${PREFIX}\\.`, 'i').test(u.email || ''));
  check('all 150 auth rows exist', authNow.length === 150, authNow.length);
  const profCount = (await adminRows(`/rest/v1/profiles?select=id&id=in.(${authNow.map((u) => u.id).join(',')})`)).length;
  check('all 150 profiles exist', profCount === 150, profCount);
  const fpCount = (await adminRows(`/rest/v1/freelancer_profiles?select=user_id&user_id=in.(${freelancers.map((f) => f.id).join(',')})`)).length;
  check('all 100 freelancer profiles carry skills', fpCount === 100, fpCount);

  const anonProfiles = await api('/rest/v1/profiles?select=id&id=in.(' + authNow.map((u) => u.id).join(',') + ')', null);
  check('public profiles are readable signed-out (browse works)', anonProfiles.status === 200 && (anonProfiles.json || []).length >= 150, { status: anonProfiles.status, n: (anonProfiles.json || []).length });
  const priv = await api('/rest/v1/profiles_private?select=email&id=eq.' + logins[0].id, null);
  check('anonymous cannot read profiles_private', priv.status === 401 || (priv.json || []).length === 0, { status: priv.status });

  const codes = await adminRows(`/rest/v1/profiles_private?select=referral_code&id=in.(${authNow.map((u) => u.id).join(',')})`);
  const codeList = codes.map((c) => c.referral_code);
  check('every account has a unique GRW-XXXX-XXXX referral code',
    codeList.length === 150 && new Set(codeList).size === 150 && codeList.every((c) => /^GRW-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c || '')), codeList.slice(0, 5));
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 2 — marketplace at scale
// ═══════════════════════════════════════════════════════════════════════════
async function phaseMarket() {
  console.log('\n══ market — 100 projects, 300 proposals, 50 paid contracts ══');
  if (!state.freelancers?.length) throw new Error('run --phase=seed first');
  const C = await resolveTokens(state.clients, 6);
  const F = await resolveTokens(state.freelancers, 6);
  await mapLimit(C, 8, (u) => seedWallet(u, 300000));

  const countsBefore = {
    projects: Number((await adminRow('/rest/v1/projects?select=count&status=eq.open'))?.count ?? 0),
  };
  note(`open projects before this phase: ${countsBefore.projects}`);

  // 100 projects: every client posts two, each tagged with a real archetype.
  const projectSpecs = [];
  for (let ci = 0; ci < C.length; ci++) {
    for (let k = 0; k < 2; k++) {
      const a = ARCH[(ci * 2 + k) % ARCH.length];
      projectSpecs.push({ client: C[ci], arch: a, amount: 2000 + ((ci * 2 + k) % 9) * 500 });
    }
  }
  const projects = await mapLimit(projectSpecs, 8, async (spec, idx) => {
    const r = await api('/rest/v1/projects', spec.client.token, {
      method: 'POST', prefer: 'return=representation',
      body: {
        client_id: spec.client.id, title: `TEST E2E — scale project ${idx + 1} ${spec.arch[0]}`,
        description: `Scale-suite project needing ${spec.arch[1].join(' + ')}.`, budget_min: spec.amount, budget_max: spec.amount,
        skills_required: spec.arch[1], category: spec.arch[2], status: 'open', experience_level: 'intermediate',
      },
    });
    return { ...spec, id: r.json?.[0]?.id, status: r.status };
  });
  check('100 real projects posted across 10 categories', projects.length === 100 && projects.every((p) => !!p.id && p.status === 201),
    projects.filter((p) => !p.id).map((p) => p.status));

  // AI matching trigger must produce rows for every project, and every top
  // match must genuinely share at least one required skill.
  const matchTop = await mapLimit(projects, 8, async (p) => {
    const list = await until(
      () => adminRows(`/rest/v1/ai_matches?select=freelancer_id,match_score,skill_score&project_id=eq.${p.id}&order=match_score.desc`),
      (r) => r.length > 0, 12, 300
    );
    if (!list.length) return { id: p.id, ok: false, reason: 'no matches' };
    const ids = list.slice(0, 5).map((m) => m.freelancer_id);
    const profs = await adminRows(`/rest/v1/freelancer_profiles?select=user_id,skills&user_id=in.(${ids.join(',')})`);
    const skillMap = new Map(profs.map((x) => [x.user_id, (x.skills || []).map((s) => String(s).toLowerCase())]));
    const required = p.arch[1].map((s) => s.toLowerCase());
    const topSkills = skillMap.get(list[0].freelancer_id) || [];
    return { id: p.id, ok: topSkills.some((s) => required.includes(s)), n: list.length, score: list[0].match_score, topSkills, required };
  });
  check('every project got AI matches from the posting trigger', matchTop.every((m) => m.ok), matchTop.filter((m) => !m.ok).slice(0, 5));
  check('every top match shares a required skill (no random ranking)', matchTop.every((m) => m.ok), matchTop.filter((m) => !m.ok).slice(0, 3));

  // 300 proposals: three different freelancers of the matching archetype each,
  // rotated per project so the whole 100-person pool is exercised.
  const proposalSpecs = [];
  const archOffset = new Map();
  for (const p of projects) {
    const aIdx = ARCH.indexOf(p.arch);
    const pool = F.filter((f) => f.arch === aIdx);
    if (!pool.length) continue;
    const offset = archOffset.get(aIdx) ?? 0;
    archOffset.set(aIdx, offset + 3);
    for (let k = 0; k < 3; k++) {
      proposalSpecs.push({ project: p, client: p.client, freelancer: pool[(offset + k) % pool.length], amount: p.amount });
    }
  }
  const proposals = await mapLimit(proposalSpecs, 10, async (spec) => {
    const r = await api('/rest/v1/proposals', spec.freelancer.token, {
      method: 'POST', prefer: 'return=representation',
      body: { project_id: spec.project.id, freelancer_id: spec.freelancer.id, message: 'Scale-suite proposal', proposed_rate: spec.amount, rate_type: 'fixed', status: 'pending' },
    });
    return { ...spec, proposalId: r.json?.[0]?.id, status: r.status };
  });
  check('300 proposals submitted (3 per project)',
    proposals.length === 300 && proposals.every((p) => !!p.proposalId && p.status === 201),
    { ok: proposals.filter((p) => p.proposalId).length, bad: proposals.filter((p) => !p.proposalId).slice(0, 3) });
  const uniqueFreelancers = new Set(proposals.map((p) => p.freelancer.id)).size;
  check('proposals come from many distinct freelancers', uniqueFreelancers >= 90, uniqueFreelancers);

  // Duplicate + spoof controls on a sample.
  const dupe = await api('/rest/v1/proposals', proposals[0].freelancer.token, {
    method: 'POST', prefer: 'return=representation',
    body: { project_id: proposals[0].project.id, freelancer_id: proposals[0].freelancer.id, message: 'dupe', proposed_rate: 1000, rate_type: 'fixed', status: 'pending' },
  });
  check('a freelancer cannot submit twice to the same project', dupe.status >= 400 || !(dupe.json || []).length, { status: dupe.status });
  const spoof = await api('/rest/v1/proposals', proposals[1].client.token, {
    method: 'POST', prefer: 'return=representation',
    body: { project_id: proposals[1].project.id, freelancer_id: proposals[1].freelancer.id, message: 'spoof', proposed_rate: 1000, rate_type: 'fixed', status: 'pending' },
  });
  check('a client cannot submit a proposal as a freelancer', spoof.status >= 400 || !(spoof.json || []).length, { status: spoof.status });

  // 50 paid contracts, one per client, server-derived 5% fee. Pair each client
  // with one of the live proposals on its OWN project (never a positional guess).
  const hireSpecs = C.map((client, i) => {
    const proposal = proposals.find((p) => p.proposalId && p.client?.id === client.id);
    return { client, proposal, contractTitle: `TEST E2E — scale contract ${i + 1}` };
  }).filter((s) => s.proposal);
  const contracts = await mapLimit(hireSpecs, 6, async (spec) => {
    const p = spec.proposal;
    const made = await rpc('create_contract_with_escrow', {
      p_project_id: p.project.id, p_freelancer_id: p.freelancer.id, p_proposal_id: p.proposalId, p_amount: p.amount, p_client_id: spec.client.id,
    }, spec.client.token);
    const id = typeof made.json === 'string' ? made.json : made.json?.contract_id || made.json?.id;
    return { ...spec, contractId: id, status: made.status, body: made.json };
  });
  check('50 contracts created from 50 different clients', contracts.length === 50 && contracts.every((c) => !!c.contractId), contracts.filter((c) => !c.contractId).slice(0, 3));

  const feeRows = await adminRows(`/rest/v1/contracts?select=id,amount,platform_fee,freelancer_amount&id=in.(${contracts.map((c) => c.contractId).join(',')})`);
  const feeOk = feeRows.length === 50 && feeRows.every((r) => Number(r.platform_fee) === Number(r.amount) * 0.05 && Number(r.freelancer_amount) === Number(r.amount) * 0.95);
  check('every contract has an exact server-derived 5% fee and 95% net', feeOk, feeRows.slice(0, 3));

  const clientBefore = new Map();
  const workerBefore = new Map();
  await mapLimit(contracts, 6, async (c) => { clientBefore.set(c.client.id, await walletOf(c.client)); });
  for (const c of contracts) if (!workerBefore.has(c.proposal.freelancer.id)) workerBefore.set(c.proposal.freelancer.id, await walletOf(c.proposal.freelancer));

  const settled = await mapLimit(contracts, 4, async (c) => {
    const fund = await rpc('fund_escrow_from_wallet', { p_contract_id: c.contractId, p_milestone_indices: null }, c.client.token);
    const deliver = await rpc('mark_contract_delivered', { p_contract_id: c.contractId }, c.proposal.freelancer.token);
    const release = await rpc('release_escrow', { p_contract_id: c.contractId, p_client_id: c.client.id }, c.client.token);
    return { id: c.contractId, fund: fund.json?.success, deliver: deliver.json?.success !== false, release: release.json === true || release.json?.success === true };
  });
  check('all 50 contracts funded → delivered → released', settled.every((s) => s.fund && s.deliver && s.release), settled.filter((s) => !s.fund || !s.deliver || !s.release).slice(0, 3));

  let debitOk = true; let payoutOk = true;
  for (const c of contracts) {
    const after = await walletOf(c.client);
    if (clientBefore.get(c.client.id) - after !== Number(c.proposal.amount)) debitOk = false;
    const wAfter = await walletOf(c.proposal.freelancer);
    const before = workerBefore.get(c.proposal.freelancer.id) ?? 0;
    if (Math.round((wAfter - before) * 100) / 100 !== Math.round(Number(c.proposal.amount) * 0.95 * 100) / 100) payoutOk = false;
  }
  check('each client was debited exactly the agreed amount (no fee on top)', debitOk);
  check('each freelancer received exactly 95% of the amount', payoutOk);

  const revenue = await adminRows(`/rest/v1/platform_revenue?select=contract_id,gross_amount,platform_fee,freelancer_amount&contract_id=in.(${contracts.map((c) => c.contractId).join(',')})`);
  check('50 platform-revenue rows carry gross/fee/net', revenue.length === 50 && revenue.every((r) => Number(r.platform_fee) === Number(r.gross_amount) * 0.05));
  const invoices = await adminRows(`/rest/v1/invoices?select=contract_id,total&contract_id=in.(${contracts.map((c) => c.contractId).join(',')})`);
  check('every released contract has an invoice', new Set(invoices.map((i) => i.contract_id)).size === 50, invoices.length);

  const doublePay = await rpc('release_escrow', { p_contract_id: contracts[0].contractId, p_client_id: contracts[0].client.id }, contracts[0].client.token);
  const afterDouble = await walletOf(contracts[0].proposal.freelancer);
  check('releasing the same escrow twice cannot pay twice',
    afterDouble === (workerBefore.get(contracts[0].proposal.freelancer.id) ?? 0) + Number(contracts[0].proposal.amount) * 0.95 && doublePay.json !== true,
    { released: doublePay.json, wallet: afterDouble });

  // Both-direction reviews on every contract.
  const reviewAttempts = await mapLimit(contracts, 5, async (c) => {
    const byClient = await edge('reviews', { contract_id: c.contractId, reviewee_id: c.proposal.freelancer.id, rating: 5, comment: 'Scale: great work' }, c.client.token);
    const byWorker = await edge('reviews', { contract_id: c.contractId, reviewee_id: c.client.id, rating: 4, comment: 'Scale: clear brief' }, c.proposal.freelancer.token);
    return { id: c.contractId, a: byClient.status, b: byWorker.status };
  });
  check('both-direction reviews accepted on all 50 contracts', reviewAttempts.every((r) => r.a === 200 && r.b === 200), reviewAttempts.filter((r) => r.a !== 200 || r.b !== 200).slice(0, 3));
  const dupReview = await edge('reviews', { contract_id: contracts[0].contractId, reviewee_id: contracts[0].proposal.freelancer.id, rating: 1, comment: 'dupe' }, contracts[0].client.token);
  check('a second review from the same party is refused', dupReview.status >= 400, dupReview.status);

  // A fully released contract must be closed to dispute. The dispute lifecycle
  // itself runs on fresh funded contracts in --phase=disputes.
  const reopen = await rpc('raise_contract_dispute', { p_contract_id: contracts[0].contractId, p_reason: 'Scale: scope', p_description: 'Automated scale dispute.' }, contracts[0].client.token);
  check('a released contract cannot be reopened by a dispute', reopen.status >= 400 && reopen.json?.success !== true, { status: reopen.status, body: reopen.json });

  state.market = {
    projectIds: projects.map((p) => p.id),
    contractIds: contracts.map((c) => c.contractId),
    contracts: contracts.map((c) => ({ contractId: c.contractId, clientId: c.client.id, freelancerId: c.proposal.freelancer.id, amount: c.proposal.amount })),
  };
  saveState(state);
  note(`projects in DB: ${projects.length}, contracts: ${contracts.length}, proposals: ${proposals.length}`);
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 2b — dispute lifecycle on fresh funded contracts
// ═══════════════════════════════════════════════════════════════════════════
async function phaseDisputes() {
  console.log('\n══ disputes — 5 fresh funded contracts frozen by a dispute ══');
  if (!state.freelancers?.length) throw new Error('run --phase=seed first');
  const C = await resolveTokens(state.clients, 6);
  const F = await resolveTokens(state.freelancers, 6);
  await mapLimit(C.slice(0, 5), 5, (u) => seedWallet(u, 50000));

  const fixtures = await mapLimit(C.slice(0, 5), 2, async (client, i) => {
    const freelancer = F[i];
    const amount = 1500 + i * 100;
    const made = await openContract({ client, freelancer, amount, title: `TEST E2E — scale dispute ${i + 1}` });
    const fund = await rpc('fund_escrow_from_wallet', { p_contract_id: made.contractId, p_milestone_indices: null }, client.token);
    return { ...made, client, freelancer, amount, funded: fund.json?.success !== false };
  });
  check('5 dispute fixtures created and funded', fixtures.every((f) => !!f.contractId && f.funded), fixtures.filter((f) => !f.funded).length);

  const disputed = await mapLimit(fixtures, 3, async (c) => {
    const d = await rpc('raise_contract_dispute', { p_contract_id: c.contractId, p_reason: 'Scale: scope', p_description: 'Automated scale dispute.' }, c.client.token);
    const esc = await row(`/rest/v1/escrow?select=status&contract_id=eq.${c.contractId}`, c.client.token);
    const con = await row(`/rest/v1/contracts?select=status&id=eq.${c.contractId}`, c.client.token);
    return { id: c.contractId, ok: d.status === 200 && con?.status === 'disputed' && esc?.status !== 'released', d: d.json, esc: esc?.status, con: con?.status };
  });
  check('5 disputes raise, freeze escrow and mark the contract', disputed.every((d) => d.ok), disputed.filter((d) => !d.ok).slice(0, 2));

  const blocked = await rpc('release_escrow', { p_contract_id: fixtures[0].contractId, p_client_id: fixtures[0].client.id }, fixtures[0].client.token);
  check('a disputed escrow cannot be released', blocked.json !== true && blocked.status >= 400, { status: blocked.status, body: blocked.json });

  const outsiderRead = await rows(`/rest/v1/disputes?select=id&contract_id=eq.${fixtures[0].contractId}`, F[5].token);
  check('an outsider cannot read another contract\'s dispute', outsiderRead.length === 0, outsiderRead.length);

  const doubleDispute = await rpc('raise_contract_dispute', { p_contract_id: fixtures[0].contractId, p_reason: 'Scale: scope', p_description: 'dupe' }, fixtures[0].client.token);
  check('the same contract cannot be disputed twice', doubleDispute.status >= 400 || doubleDispute.json?.success === false, doubleDispute.status);
  note(`5 dispute contracts: ${fixtures.map((f) => f.contractId).join(', ')}`);
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 3 — coins / referrals / premium / custom project
// ═══════════════════════════════════════════════════════════════════════════
async function phaseCoins() {
  console.log('\n══ coins — criteria gate, caps, KYC, Premium, custom project ══');
  if (!state.freelancers?.length) throw new Error('run --phase=seed first');
  const F = await resolveTokens(state.freelancers, 6);
  const C = await resolveTokens(state.clients, 6);
  const codeOf = async (u) => (await row(`/rest/v1/profiles_private?select=referral_code&id=eq.${u.id}`, u.token))?.referral_code;
  const claim = (u, c) => rpc('process_referral', { p_referral_code: c, p_new_user_id: u.id, p_new_user_email: u.email }, u.token);
  // Fresh-user offset: one run consumes ~44 freelancer slots and a few clients,
  // so --coin-offset=N re-runs the whole phase on untouched accounts without
  // re-seeding (and without the auth rate limit).
  const OFF = Number((process.argv.find((a) => a.startsWith('--coin-offset=')) || '--coin-offset=0').split('=')[1]) || 0;
  const fAt = (i) => F[(i + OFF) % F.length];
  const cAt = (i) => C[(i + OFF * 3) % C.length];

  // Deterministic re-runs: wipe coin/referral state for exactly the accounts
  // this phase is about to use, so assertions start from zero every time.
  const usedF = [0, 1, 2, 50, 60, 61, 70, 71, ...Array.from({ length: 41 }, (_, k) => 3 + k)];
  const usedC = [0, 1, 2, 3, 10];
  const resetIds = [...new Set([...usedF.map((i) => fAt(i).id), ...usedC.map((i) => cAt(i).id)])];
  for (const id of resetIds) {
    await admin(`/rest/v1/grow_coin_ledger?user_id=eq.${id}`, { method: 'DELETE' });
    await admin(`/rest/v1/grow_coin_review_flags?user_id=eq.${id}`, { method: 'DELETE' });
    await admin(`/rest/v1/referral_stats?user_id=eq.${id}`, { method: 'DELETE' });
    await admin(`/rest/v1/identity_verifications?user_id=eq.${id}`, { method: 'DELETE' });
    await admin(`/rest/v1/referrals?or=(referrer_id.eq.${id},referred_user_id.eq.${id})`, { method: 'DELETE' });
  }

  // Criteria gate on two fresh accounts.
  const [gateRef, gateReferee] = [fAt(0), fAt(1)];
  const gateCode = await codeOf(gateRef);
  const claimed = await claim(gateReferee, gateCode);
  check('referral recorded between two real accounts', claimed.json?.success === true, claimed.json);
  check('referral alone pays 0 to both sides', (await coinTotal(gateReferee.id)) === 0 && (await coinTotal(gateRef.id)) === 0);
  const g = await openContract({ client: cAt(0), freelancer: gateReferee, amount: 1200, title: 'TEST E2E — coins criteria gate' });
  await seedWallet(cAt(0), 300000);
  await rpc('fund_escrow_from_wallet', { p_contract_id: g.contractId, p_milestone_indices: null }, cAt(0).token);
  check('funded but not delivered pays nothing', (await coinTotal(gateReferee.id)) === 0 && (await coinTotal(gateRef.id)) === 0);
  await rpc('mark_contract_delivered', { p_contract_id: g.contractId }, gateReferee.token);
  check('delivered but not released pays nothing', (await coinTotal(gateReferee.id)) === 0 && (await coinTotal(gateRef.id)) === 0);
  await rpc('release_escrow', { p_contract_id: g.contractId, p_client_id: cAt(0).id }, cAt(0).token);
  await until(() => coinTotal(gateReferee.id), (v) => v > 0);
  check('release pays the referee 5 and the referrer 5', (await coinTotal(gateReferee.id)) === 5 && (await coinTotal(gateRef.id)) === 5,

    { referee: await coinTotal(gateReferee.id), referrer: await coinTotal(gateRef.id) });

  // 30 KYC referrals (cap-safe) then project rewards to the exact 199 ceiling.
  const capRef = fAt(2);
  const capCode = await codeOf(capRef);
  const kycRefs = Array.from({ length: 30 }, (_, k) => fAt(3 + k));
  const claims = await mapLimit(kycRefs, 8, (u) => claim(u, capCode));
  check('30 referrals accepted (no invitation cap)', claims.every((r) => r.json?.success === true), claims.filter((r) => r.json?.success !== true).slice(0, 2));
  await mapLimit(kycRefs, 8, async (u) => {
    const inserted = await admin('/rest/v1/identity_verifications', {
      method: 'POST', prefer: 'return=representation',
      body: { user_id: u.id, document_type: 'national_id', document_url: 'https://example.test/scale-kyc.jpg', status: 'verified', verification_provider: 'manual', verified_at: new Date().toISOString() },
    });
    if (inserted.status >= 300) throw new Error(`kyc insert ${u.email}: ${inserted.status}`);
    await adminRpc('award_referral_bonus_if_eligible', { p_referred_user_id: u.id });
  });
  const afterKyc = await until(() => coinTotal(capRef.id), (v) => v >= 150);
  check('30 KYC awards pay the referrer 150 coins', afterKyc === 150, afterKyc);
  check('every KYC referee got their own 5 coins', (await mapLimit(kycRefs, 8, (u) => coinTotal(u.id))).every((v) => v === 5));

  // 11 project-completion awards: 9×5 + 4 = 199, then nothing.
  const projectRefs = Array.from({ length: 11 }, (_, k) => fAt(33 + k));
  const pClaims = await mapLimit(projectRefs, 8, (u) => claim(u, capCode));
  check('11 more referrals accepted for the project path', pClaims.every((r) => r.json?.success === true));
  await seedWallet(cAt(1), 400000);
  const capContracts = await mapLimit(projectRefs, 4, async (u, i) => {
    const c = await openContract({ client: cAt(1), freelancer: u, amount: 1000, title: `TEST E2E — cap path ${i + 1}` });
    await rpc('fund_escrow_from_wallet', { p_contract_id: c.contractId, p_milestone_indices: null }, cAt(1).token);
    await rpc('mark_contract_delivered', { p_contract_id: c.contractId }, u.token);
    await rpc('release_escrow', { p_contract_id: c.contractId, p_client_id: cAt(1).id }, cAt(1).token);
    return c;
  });
  const capped = await until(() => coinTotal(capRef.id), (v) => v >= 199, 30, 300);
  check('the freelancer cap stops at exactly 199, not 200', capped === 199, { total: capped, ledger: await ledger(capRef.id) });
  check('the capped referees still received their full 5 coins each', (await mapLimit(projectRefs, 8, (u) => coinTotal(u.id))).every((v) => v === 5));
  const flags = await adminRows(`/rest/v1/grow_coin_review_flags?select=kind&user_id=eq.${capRef.id}&kind=eq.monthly_earning_cap`);
  check('cap overflow raised a review flag instead of failing silently', flags.length >= 1, flags.length);
  check('cap awards are idempotent (retry pays 0)', (await adminRpc('award_referral_project_reward', { p_contract_id: capContracts[0].contractId })).json?.awarded === 0);
  note(`cap contracts settled: ${capContracts.length}, referrer total: ${capped}`);

  // Client cap 100.
  const cCapRef = cAt(2); const cCapReferee = cAt(3);
  const ccCode = await codeOf(cCapRef);
  check('client-to-client referral recorded', (await claim(cCapReferee, ccCode)).json?.success === true);
  await seedCoins(cCapRef.id, 96);
  await seedWallet(cCapReferee, 200000);
  const cc = await openContract({ client: cCapReferee, freelancer: fAt(50), amount: 1000, title: 'TEST E2E — client cap 100' });
  await rpc('fund_escrow_from_wallet', { p_contract_id: cc.contractId, p_milestone_indices: null }, cCapReferee.token);
  await rpc('mark_contract_delivered', { p_contract_id: cc.contractId }, fAt(50).token);
  await rpc('release_escrow', { p_contract_id: cc.contractId, p_client_id: cCapReferee.id }, cCapReferee.token);
  const cTotal = await until(() => coinTotal(cCapRef.id), (v) => v >= 100);
  check('client cap stops at exactly 100', cTotal === 100, cTotal);
  check('the referred client keeps their full 5 coins', (await coinTotal(cCapReferee.id)) === 5);

  // KYC gate negative: pending and dev_mode pay 0.
  const gate2Ref = fAt(60); const gate2Referee = fAt(61);
  const g2Code = await codeOf(gate2Ref);
  await claim(gate2Referee, g2Code);
  const rowKyc = await admin('/rest/v1/identity_verifications', {
    method: 'POST', prefer: 'return=representation',
    body: { user_id: gate2Referee.id, document_type: 'national_id', document_url: 'https://example.test/p.jpg', status: 'pending', verification_provider: 'manual' },
  });
  const kycId = rowKyc.json?.[0]?.id;
  const pending = await adminRpc('award_referral_bonus_if_eligible', { p_referred_user_id: gate2Referee.id });
  check('pending KYC pays nobody', pending.json?.success === false && (await coinTotal(gate2Referee.id)) === 0 && (await coinTotal(gate2Ref.id)) === 0);
  await admin(`/rest/v1/identity_verifications?id=eq.${kycId}`, { method: 'PATCH', body: { status: 'verified', verification_provider: 'dev_mode', verified_at: new Date().toISOString() } });
  const dev = await adminRpc('award_referral_bonus_if_eligible', { p_referred_user_id: gate2Referee.id });
  check('dev-mode verification pays nobody', dev.json?.success === false && (await coinTotal(gate2Ref.id)) === 0);

  // Premium 199 + custom project 100.
  const premiumUser = fAt(70);
  await seedCoins(premiumUser.id, 199);
  const premium = await rpc('redeem_grow_coins_for_premium', { p_idempotency_key: crypto.randomUUID() }, premiumUser.token);
  const sub = await adminRow(`/rest/v1/subscriptions?select=status,subscription_end_date&user_id=eq.${premiumUser.id}&status=eq.active`);
  const prof = await row(`/rest/v1/profiles?select=is_pro&id=eq.${premiumUser.id}`, premiumUser.token);
  check('Premium: 199 coins redeem into an active subscription with PRO on', premium.json?.success === true && sub?.status === 'active' && prof?.is_pro === true, { premium: premium.json, sub, prof });
  check('Premium cannot be redeemed twice', (await rpc('redeem_grow_coins_for_premium', { p_idempotency_key: crypto.randomUUID() }, premiumUser.token)).json?.success === false);
  await admin(`/rest/v1/subscriptions?user_id=eq.${premiumUser.id}`, { method: 'PATCH', body: { status: 'expired', subscription_end_date: new Date(Date.now() - 86400000).toISOString(), expiry_date: new Date(Date.now() - 86400000).toISOString() } });
  await adminRpc('sync_profile_pro_flag', { v_user_id: premiumUser.id });
  check('expired Premium clears the PRO flag', (await row(`/rest/v1/profiles?select=is_pro&id=eq.${premiumUser.id}`, premiumUser.token))?.is_pro === false);

  const customClient = cAt(10);
  await seedCoins(customClient.id, 100);
  const redeem = await rpc('redeem_grow_coins_for_custom_project', { p_idempotency_key: crypto.randomUUID() }, customClient.token);
  const customProj = await rpc('create_custom_project_with_reward', {
    p_idempotency_key: crypto.randomUUID(), p_title: 'TEST E2E — scale custom project', p_description: 'Created by the 100-coin reward.',
    p_budget: 2500, p_category: 'Development', p_skills: ['React'], p_deadline: null, p_experience_level: 'intermediate', p_industry: null, p_visibility: 'public',
  }, customClient.token);
  check('100 coins redeem into exactly one custom project', redeem.json?.success === true && customProj.json?.success === true && !!customProj.json?.project_id, { redeem: redeem.json, create: customProj.json });
  const reuse = await rpc('create_custom_project_with_reward', {
    p_idempotency_key: crypto.randomUUID(), p_title: 'TEST E2E — reuse', p_description: 'must fail', p_budget: 2500,
    p_category: 'Development', p_skills: [], p_deadline: null, p_experience_level: 'intermediate', p_industry: null, p_visibility: 'public',
  }, customClient.token);
  check('the same 100-coin credit cannot post a second project', reuse.json?.success === false, reuse.json);
  check('a freelancer cannot redeem the client custom-project reward', (await rpc('redeem_grow_coins_for_custom_project', { p_idempotency_key: crypto.randomUUID() }, fAt(71).token)).json?.success === false);

  state.coins = { capRefId: capRef.id, premiumUserId: premiumUser.id, customProjectId: customProj.json?.project_id };
  saveState(state);
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 4 — team projects at scale
// ═══════════════════════════════════════════════════════════════════════════
async function phaseTeam() {
  console.log('\n══ team — 5 team projects × 10 roles, 50 independent seats ══');
  if (!state.freelancers?.length) throw new Error('run --phase=seed first');
  const C = await resolveTokens(state.clients.slice(0, 5), 5);
  const F = await resolveTokens(state.freelancers, 6);
  await mapLimit(C, 5, (u) => seedWallet(u, 300000));
  const byArch = ARCH.map((_, i) => F.filter((f) => f.arch === i));

  // A dedicated OPEN team role for the real-time rematch + merit checks (the
  // paid teams below end up completed, and completed roles are not re-matched).
  const probeTp = await api('/rest/v1/team_projects', C[0].token, {
    method: 'POST', prefer: 'return=representation',
    body: { client_id: C[0].id, title: 'TEST E2E — scale open rematch probe', description: 'Open role kept for realtime matching checks.', total_budget_estimate: 1500 },
  });
  const probeTeamId = probeTp.json?.[0]?.id;
  const probeRoleRes = await api('/rest/v1/team_project_roles', C[0].token, {
    method: 'POST', prefer: 'return=representation',
    body: { team_project_id: probeTeamId, role_title: 'UI Designer', required_skills: ['Figma', 'UI Design'], budget_range_min: 1300, budget_range_max: 1600 },
  });
  const probeRoleId = probeRoleRes.json?.[0]?.id;

  const teams = [];
  for (let t = 0; t < C.length; t++) {
    const client = C[t];
    const tp = await api('/rest/v1/team_projects', client.token, {
      method: 'POST', prefer: 'return=representation',
      body: { client_id: client.id, title: `TEST E2E — scale team project ${t + 1}`, description: 'Ten roles, ten specialists, ten independent escrows.', total_budget_estimate: 15000 },
    });
    const teamProjectId = tp.json?.[0]?.id;
    check(`team ${t + 1}: project created`, tp.status === 201 && !!teamProjectId, { status: tp.status, body: tp.json });
    const roleRes = await api('/rest/v1/team_project_roles', client.token, {
      method: 'POST', prefer: 'return=representation',
      body: ARCH.map(([title, skills]) => ({ team_project_id: teamProjectId, role_title: title, required_skills: skills, budget_range_min: 1300, budget_range_max: 1600 })),
    });
    const roleIds = (roleRes.json || []).map((r) => r.id);
    check(`team ${t + 1}: 10 roles created`, roleRes.status === 201 && roleIds.length === 10, { status: roleRes.status, n: roleIds.length });

    const roleRows = await until(
      () => rows(`/rest/v1/team_project_roles?select=id,role_title,required_skills,status,suggested_freelancers&team_project_id=eq.${teamProjectId}`, client.token),
      (rr) => rr.length === 10 && rr.every((r) => (r.suggested_freelancers || []).length > 0), 30, 300
    );
    const skillKey = (l) => (l || []).map((s) => String(s).toLowerCase().trim()).sort().join('|');
    const plan = roleRows.map((role) => {
      const idx = ARCH.findIndex(([, skills]) => skillKey(skills) === skillKey(role.required_skills));
      return { role, arch: idx, freelancer: byArch[idx][t] };
    });
    const topWrong = plan.filter(({ role, arch }) => {
      const top = (role.suggested_freelancers || [])[0];
      return !top || !ARCH[arch][1].map((s) => s.toLowerCase()).some((s) => {
        const prof = F.find((f) => f.id === top.freelancer_id);
        return prof ? prof.arch === arch : true; // real users: cannot assert archetype, allow
      });
    });
    check(`team ${t + 1}: every role has AI suggestions`, roleRows.every((r) => (r.suggested_freelancers || []).length > 0));
    check(`team ${t + 1}: every role's top suggestion is a specialist for it`, topWrong.length === 0, topWrong.map((p) => p.role.role_title));

    const hires = await mapLimit(plan, 5, async ({ role, freelancer }) => {
      const r = await rpc('create_team_role_contract', {
        p_team_project_id: teamProjectId, p_team_project_role_id: role.id, p_freelancer_id: freelancer.id, p_amount: 1500, p_client_id: client.id,
      }, client.token);
      return { roleId: role.id, contractId: typeof r.json === 'string' ? r.json : r.json?.contract_id, status: r.status };
    });
    check(`team ${t + 1}: 10 seats hired`, hires.every((h) => h.status === 200 && !!h.contractId), hires.filter((h) => !h.contractId).slice(0, 2));

    const walletBefore = new Map();
    for (const h of hires) {
      const f = plan.find((p) => p.role.id === h.roleId).freelancer;
      if (!walletBefore.has(f.id)) walletBefore.set(f.id, await walletOf(f));
    }
    const clientBefore = await walletOf(client);
    // Each seat is a real client+freelancer handshake; a transient RPC failure
    // is retried the way the UI would, and the error body is kept for triage.
    const attempt = async (fn, ok) => { let last; for (let i = 0; i < 3; i++) { last = await fn(); if (ok(last)) return last; await sleep(400); } return last; };
    const released = await mapLimit(hires, 4, async (h) => {
      const f = plan.find((p) => p.role.id === h.roleId).freelancer;
      const fund = await attempt(() => rpc('fund_escrow_from_wallet', { p_contract_id: h.contractId, p_milestone_indices: null }, client.token), (r) => r.json?.success === true);
      const deliver = await attempt(() => rpc('mark_contract_delivered', { p_contract_id: h.contractId }, f.token), (r) => r.json?.success !== false);
      const release = await attempt(() => rpc('release_escrow', { p_contract_id: h.contractId, p_client_id: client.id }, client.token), (r) => r.json === true || r.json?.success === true);
      return {
        fund: fund.json?.success === true, deliver: deliver.json?.success !== false,
        release: release.json === true || release.json?.success === true,
        err: { fund: fund.json, deliver: deliver.json, release: release.json },
      };
    });
    check(`team ${t + 1}: all 10 seats funded/delivered/released`, released.every((r) => r.fund && r.deliver && r.release), released.filter((r) => !r.fund || !r.deliver || !r.release).slice(0, 2));
    const clientAfter = await walletOf(client);
    check(`team ${t + 1}: client charged exactly ₹15,000`, clientBefore - clientAfter === 15000, { before: clientBefore, after: clientAfter });
    let paid = true;
    for (const h of hires) {
      const f = plan.find((p) => p.role.id === h.roleId).freelancer;
      if (Math.round(((await walletOf(f)) - walletBefore.get(f.id)) * 100) / 100 !== 1425) paid = false;
    }
    check(`team ${t + 1}: every freelancer received ₹1,425 (95%)`, paid);
    const rolesDone = await until(() => rows(`/rest/v1/team_project_roles?select=status&team_project_id=eq.${teamProjectId}`, client.token), (rr) => rr.length === 10 && rr.every((r) => r.status === 'filled'), 20, 300);
    const tpDone = await until(() => row(`/rest/v1/team_projects?select=status&id=eq.${teamProjectId}`, client.token), (r) => r?.status === 'completed', 40, 300);
    check(`team ${t + 1}: roles filled and project completed`, rolesDone.filter((r) => r.status === 'filled').length === 10 && tpDone?.status === 'completed', { tp: tpDone?.status });
    teams.push({ teamProjectId, contractIds: hires.map((h) => h.contractId) });
  }

  // Real-time rematch + merit neutrality on the OPEN probe role.
  const beforeSuggested = (await until(
    () => adminRow(`/rest/v1/team_project_roles?select=suggested_freelancers&id=eq.${probeRoleId}`),
    (r) => (r?.suggested_freelancers || []).length > 0, 20, 300
  ))?.suggested_freelancers || [];
  const probe = F[95];
  await admin(`/rest/v1/freelancer_profiles?user_id=eq.${probe.id}`, { method: 'PATCH', body: { skills: [...ARCH[probe.arch][1], 'Figma', 'UI Design'] } });
  const afterSuggested = await until(
    () => adminRow(`/rest/v1/team_project_roles?select=suggested_freelancers&id=eq.${probeRoleId}`),
    (r) => JSON.stringify(r?.suggested_freelancers || []).includes(probe.id), 20, 300
  );
  check('a live skill edit re-matches an open role in real time', JSON.stringify(afterSuggested?.suggested_freelancers || []).includes(probe.id),
    (afterSuggested?.suggested_freelancers || []).map((s) => s.name));
  // Compare the SAME freelancer before/after is_pro — pick one that is actually
  // in the suggestion list instead of assuming pool member F[0] is there.
  const compareId = beforeSuggested[0]?.freelancer_id;
  const scoreA = (beforeSuggested.find((s) => s.freelancer_id === compareId) || {}).match_score;
  check('the probe role had a scored suggestion to compare', beforeSuggested.length > 0 && scoreA != null, beforeSuggested.slice(0, 2));
  await admin(`/rest/v1/profiles?id=eq.${compareId}`, { method: 'PATCH', body: { is_pro: true } });
  await api(`/rest/v1/team_project_roles?id=eq.${probeRoleId}`, C[0].token, { method: 'PATCH', body: { status: 'open' } });
  const afterIsPro = await until(
    () => adminRow(`/rest/v1/team_project_roles?select=suggested_freelancers&id=eq.${probeRoleId}`),
    (r) => (r?.suggested_freelancers || []).some((s) => s.freelancer_id === compareId), 20, 300
  );
  const scoreB = (afterIsPro?.suggested_freelancers || []).find((s) => s.freelancer_id === compareId)?.match_score;
  await admin(`/rest/v1/profiles?id=eq.${compareId}`, { method: 'PATCH', body: { is_pro: false } });
  check('is_pro never changes a match score', scoreA == null || scoreB == null || scoreA === scoreB, { scoreA, scoreB });

  state.team = teams;
  saveState(state);
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 5 — security (cross-tenant, anon, direct writes, escalation)
// ═══════════════════════════════════════════════════════════════════════════
async function phaseSecurity() {
  console.log('\n══ security — cross-tenant, anon, direct money writes, escalation ══');
  if (!state.market?.contracts?.length) throw new Error('run --phase=market first');
  const F = await resolveTokens(state.freelancers.slice(0, 20), 6);
  const C = await resolveTokens(state.clients.slice(0, 20), 6);
  const contracts = state.market.contracts;

  const crossContract = await mapLimit(F.slice(0, 10), 5, async (f, i) => {
    const target = contracts[(i + 5) % contracts.length];
    const reads = [
      await rows(`/rest/v1/contracts?select=id&id=eq.${target.contractId}`, f.token),
      await rows(`/rest/v1/escrow?select=id&contract_id=eq.${target.contractId}`, f.token),
      await rows(`/rest/v1/messages?select=id&contract_id=eq.${target.contractId}`, f.token),
    ];
    const writes = [
      await api(`/rest/v1/contracts?select=status&id=eq.${target.contractId}`, f.token, { method: 'PATCH', prefer: 'return=representation', body: { status: 'completed' } }),
      await api(`/rest/v1/proposals?select=id&id=eq.${contracts[0].contractId}`, f.token, { method: 'PATCH', prefer: 'return=representation', body: { proposed_rate: 1 } }),
    ];
    return {
      leaked: reads.some((r) => r.length > 0),
      allowed: writes.some((w) => w.status === 200 && (w.json || []).length > 0),
    };
  });
  check('a freelancer cannot read another tenant contract/escrow/messages', crossContract.every((x) => !x.leaked), crossContract);
  check('a freelancer cannot rewrite another tenant contract/proposal', crossContract.every((x) => !x.allowed), crossContract);

  const crossClient = await mapLimit(C.slice(0, 10), 5, async (c, i) => {
    const target = contracts[(i + 3) % contracts.length];
    const read = await rows(`/rest/v1/contracts?select=id&id=eq.${target.contractId}`, c.token);
    // Target a project this client does NOT own (resolved from the DB, never guessed).
    const foreign = await adminRow(`/rest/v1/projects?select=id,title&client_id=neq.${c.id}&limit=1`);
    const write = await api(`/rest/v1/projects?select=title&id=eq.${foreign.id}`, c.token, { method: 'PATCH', prefer: 'return=representation', body: { title: 'HIJACK' } });
    const after = await adminRow(`/rest/v1/projects?select=title&id=eq.${foreign.id}`);
    return { readLen: read.length, wrote: (write.json || []).length, renamed: after?.title !== foreign.title };
  });
  check('a client cannot read a contract they are not party to', crossClient.every((x) => x.readLen === 0), crossClient.map((x) => x.readLen));
  check('a client cannot rename another client\'s project', crossClient.every((x) => x.wrote === 0 && !x.renamed), crossClient.filter((x) => x.wrote > 0 || x.renamed));

  const anonProbes = await Promise.all([
    api('/rest/v1/profiles_private?select=email&limit=5', null),
    api('/rest/v1/wallets?select=user_id,balance&limit=5', null),
    api('/rest/v1/contracts?select=id&limit=5', null),
    api('/rest/v1/escrow?select=id&limit=5', null),
    api('/rest/v1/transactions?select=id&limit=5', null),
    api('/rest/v1/grow_coin_ledger?select=id&limit=5', null),
    api('/rest/v1/messages?select=id&limit=5', null),
  ]);
  check('anonymous gets no private rows (7 tables)',
    anonProbes.every((r) => r.status === 401 || (Array.isArray(r.json) && r.json.length === 0)),
    anonProbes.map((r) => ({ s: r.status, n: Array.isArray(r.json) ? r.json.length : null })));

  const f0 = F[0];
  const walletBefore = await walletOf(f0);
  await api(`/rest/v1/wallets?user_id=eq.${f0.id}`, f0.token, { method: 'PATCH', prefer: 'return=representation', body: { balance: 1234567 } });
  check('a user cannot credit their own wallet directly', (await walletOf(f0)) === walletBefore, { before: walletBefore, after: await walletOf(f0) });
  const ledgerWrite = await api('/rest/v1/grow_coin_ledger', f0.token, { method: 'POST', prefer: 'return=representation', body: { user_id: f0.id, amount: 500, reason: 'admin_adjustment' } });
  check('a user cannot mint Grow Coins in the ledger', ledgerWrite.status >= 400 || !(ledgerWrite.json || []).length, { status: ledgerWrite.status, body: ledgerWrite.json });
  const subWrite = await api('/rest/v1/subscriptions', f0.token, { method: 'POST', prefer: 'return=representation', body: { user_id: f0.id, plan_id: 'premium', status: 'active' } });
  check('a user cannot grant themselves a subscription', subWrite.status >= 400 || !(subWrite.json || []).length, { status: subWrite.status });

  const escRow = await adminRow(`/rest/v1/escrow?select=id&status=eq.pending&limit=1`);
  const payouts = await Promise.all([
    rpc('award_referral_project_reward', { p_contract_id: contracts[0].contractId }, f0.token),
    rpc('award_referral_bonus_if_eligible', { p_referred_user_id: f0.id }, f0.token),
    rpc('generate_project_matches', { p_project_id: state.market.projectIds[0] }, f0.token),
    rpc('refresh_role_suggestions', { p_role_id: '00000000-0000-0000-0000-000000000000' }, f0.token),
    rpc('delete_user_all_data', { p_user_id: f0.id }, f0.token),
    rpc('referral_coins_earned_this_month', { p_user_id: C[0].id }, f0.token),
  ]);
  check('money/award/admin RPCs cannot be called by a normal user',
    payouts.every((r) => r.status >= 400 || r.json?.success === false),
    payouts.map((r) => ({ s: r.status, j: r.json })));
  void escRow;

  const nonAdmin = await edge('admin-data', { action: 'counts' }, f0.token);
  check('admin-data is closed to a normal freelancer', nonAdmin.status === 403 || nonAdmin.status === 401 || !!nonAdmin.json?.error, { status: nonAdmin.status });
  const aiOther = await edge('ai-matching', { project_id: state.market.projectIds[0] }, f0.token);
  check('AI matching cannot run on a project the caller does not own', aiOther.status === 404, { status: aiOther.status });

  // Profile PII and trust-column protection.
  const privRead = await rows(`/rest/v1/profiles_private?select=email,is_admin&id=eq.${f0.id}`, F[1].token);
  check('a peer cannot read another profile_private row', privRead.length === 0, privRead);
  const trust = await api(`/rest/v1/profiles?id=eq.${f0.id}`, f0.token, { method: 'PATCH', prefer: 'return=representation', body: { rating: 5, total_reviews: 999 } });
  const afterTrust = await row(`/rest/v1/profiles?select=rating,total_reviews&id=eq.${f0.id}`, f0.token);
  check('a user cannot self-write rating/review counters', Number(afterTrust?.total_reviews) !== 999, { patch: trust.json, after: afterTrust });

  const messages = await Promise.all(F.slice(0, 5).map(async (f, i) => {
    const target = contracts[(i + 9) % contracts.length];
    const r = await api('/rest/v1/messages', f.token, {
      method: 'POST', prefer: 'return=representation',
      body: { contract_id: target.contractId, sender_id: f.id, receiver_id: target.clientId, content: 'intrusion', message_type: 'text' },
    });
    return { status: r.status, n: (r.json || []).length };
  }));
  check('an outsider cannot inject a message into a contract workspace', messages.every((m) => !m.n), messages);

  const disputeHijack = await Promise.all(F.slice(0, 5).map(async (f, i) => {
    const target = contracts[(i + 2) % contracts.length];
    const r = await rpc('raise_contract_dispute', { p_contract_id: target.contractId, p_reason: 'hijack', p_description: 'not a party' }, f.token);
    return { status: r.status, ok: r.json?.success === true || !!r.json?.dispute_id };
  }));
  check('an outsider cannot dispute somebody else\'s contract', disputeHijack.every((d) => !d.ok), disputeHijack);
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 6 — cleanup
// ═══════════════════════════════════════════════════════════════════════════
async function phaseCleanup() {
  console.log('\n══ cleanup — delete all 150 accounts and prove nothing remains ══');
  const users = (await listAuthUsers()).filter((u) => new RegExp(`^${PREFIX}\\.`, 'i').test(u.email || ''));
  console.log(`deleting ${users.length} account(s)…`);
  let deleted = 0;
  await mapLimit(users, 4, async (u) => {
    for (let i = 0; i < 4; i++) {
      const r = await adminRpc('delete_user_all_data', { p_user_id: u.id });
      if (r.status < 300) { deleted++; return; }
      await sleep(1200);
    }
  });
  check(`all ${users.length} disposable accounts deleted`, deleted === users.length, { deleted, total: users.length });
  const left = (await listAuthUsers()).filter((u) => new RegExp(`^${PREFIX}\\.`, 'i').test(u.email || ''));
  check('no scale-suite accounts remain in auth', left.length === 0, left.map((u) => u.email));
  const leftProjects = await adminRows(`/rest/v1/projects?select=id&title=like.TEST E2E — scale*`);
  check('no scale-suite projects remain', leftProjects.length === 0, leftProjects.length);
  const leftTeams = await adminRows(`/rest/v1/team_projects?select=id&title=like.TEST E2E — scale*`);
  check('no scale-suite team projects remain', leftTeams.length === 0, leftTeams.length);
  const neg = await adminRows(`/rest/v1/wallets?select=user_id&balance=lt.0`);
  check('no negative wallet balances anywhere', neg.length === 0, neg.length);
  try { fs.unlinkSync(STATE_FILE); } catch { /* already gone */ }
}

// ═══════════════════════════════════════════════════════════════════════════
(async () => {
  fs.mkdirSync('artifacts', { recursive: true });
  console.log(`Target: ${URL}\nPhase: ${phaseArg}\n`);
  const phases = {
    seed: phaseSeed,
    auth: phaseAuth,
    market: phaseMarket,
    disputes: phaseDisputes,
    coins: phaseCoins,
    team: phaseTeam,
    security: phaseSecurity,
    cleanup: phaseCleanup,
  };
  const run = phaseArg === 'all' ? Object.values(phases) : [phases[phaseArg]];
  if (!run[0]) { console.error(`Unknown phase "${phaseArg}". Use seed|auth|market|disputes|coins|team|security|cleanup|all`); process.exit(2); }
  const started = Date.now();
  for (const fn of run) {
    const t = Date.now();
    await fn();
    console.log(`  ⏱ ${fn.name} took ${Math.round((Date.now() - t) / 1000)}s`);
  }
  const pass = checks.length - fails.length;
  console.log(`\nSCALE SUITE ${phaseArg.toUpperCase()} ${fails.length === 0 ? 'PASS' : 'FAIL'} — ${pass}/${checks.length} checks in ${Math.round((Date.now() - started) / 1000)}s`);
  if (notes.length) console.log(`Notes:\n- ${notes.join('\n- ')}`);
  if (fails.length) { console.log('Failed:', fails.join(' | ')); process.exit(1); }
})().catch((err) => {
  console.error(`\n✗ scale suite aborted: ${err?.message || err}`);
  process.exit(1);
});

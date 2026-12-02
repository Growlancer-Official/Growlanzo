// ═══════════════════════════════════════════════════════════════════════════
// GROWLANZO — 300-USER END-TO-END SUITE (phased, resumable)
//
// Seeds 300 disposable, confirmed accounts (100 freelancers + 200 clients) on
// the LINKED Supabase project, then drives the real marketplace with real
// JWTs, the same RPCs and the same RLS the app uses:
//
//   seed     auth + profile + freelancer profile + wallet for all 200
//   market   16 projects, 32 proposals, 8 contracts funded/delivered/released,
//            invoices + platform revenue + both-direction reviews + 3 disputes
//   security cross-tenant reads/writes, anon probes, direct money writes,
//            privileged RPC escalation, edge-function authorization, PII
//   cleanup  delete all 200 accounts and prove nothing is left behind
//
// Run one phase at a time (the auth rate limit makes one-shot runs fragile):
//   node scripts/e2e/scale-200-suite.mjs --phase=seed
//   node scripts/e2e/scale-200-suite.mjs --phase=market
//   node scripts/e2e/scale-200-suite.mjs --phase=security
//   node scripts/e2e/scale-200-suite.mjs --phase=cleanup
//
// Env: VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY + SUPABASE_SERVICE_ROLE_KEY.
// Nothing secret is printed. Accounts are prefixed so cleanup can never touch a
// real user.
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
const PREFIX = 's300';
const FREELANCERS = 100;
const CLIENTS = 200;
const TOTAL = FREELANCERS + CLIENTS;
const STATE_FILE = path.join('artifacts', 'scale-300-state.json');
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
  console.log(`${cond ? '✓' : '✗'} ${name}${cond ? '' : ` — ${JSON.stringify(detail)?.slice(0, 700)}`}`);
}
const note = (m) => { notes.push(m); console.log(`· ${m}`); };

const svc = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };
/** fetch with a small retry — Supabase occasionally closes a keep-alive socket. */
async function fetchR(u, o, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fetch(u, o); } catch (e) { last = e; await sleep(400 * (i + 1)); }
  }
  throw last;
}
async function admin(p, { method = 'GET', body, prefer } = {}) {
  const headers = { ...svc };
  if (prefer) headers.Prefer = prefer;
  const r = await fetchR(`${URL}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch { /* empty */ }
  return { status: r.status, json };
}
async function api(p, token, { method = 'GET', body, prefer } = {}) {
  const headers = { apikey: ANON, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (prefer) headers.Prefer = prefer;
  const r = await fetchR(`${URL}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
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
  const r = await fetchR(`${URL}/functions/v1/${fn}`, {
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
  for (let page = 1; page <= 40; page++) {
    const r = await admin(`/auth/v1/admin/users?per_page=200&page=${page}`);
    const us = Array.isArray(r.json) ? r.json : r.json?.users || [];
    out.push(...us);
    if (us.length < 200) break;
  }
  return out;
}
async function ensureUser(email, role, name, existingByEmail) {
  // The seed pass hands in one listing for all 200 accounts: re-listing the whole
  // user table per account is O(n²) and made the 150-suite seed crawl.
  const existing = existingByEmail
    ? existingByEmail.get(email.toLowerCase())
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
  return { email, id, role, name };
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
  if (!res.ok) throw new Error(`${u.email} has no cached session and the auth rate limit is active — wait 5 minutes and re-run this phase`);
  saveState(state);
  return res.user;
}
/** Resolves tokens for a slice, paced under GoTrue's ~30 requests / 5 min rule. */
async function resolveTokens(list, limit = 4) {
  const out = [];
  for (const u of list) {
    out.push(await getToken(u));
    await sleep(220);
  }
  void limit;
  return out;
}
const walletOf = async (u) => {
  const r = await row(`/rest/v1/wallets?select=balance&user_id=eq.${u.id}`, u.token);
  return Number(r?.balance ?? 0);
};
const seedWallet = (u, balance) => admin(`/rest/v1/wallets?user_id=eq.${u.id}`, { method: 'PATCH', body: { balance, escrow_balance: 0 } });

async function openContract({ client, freelancer, amount, title, category = 'Development', skills = ['Testing'] }) {
  const proj = await api('/rest/v1/projects', client.token, {
    method: 'POST', prefer: 'return=representation',
    body: { client_id: client.id, title, description: 'Disposable scale-200 project.', budget_min: amount, budget_max: amount, skills_required: skills, category, status: 'open' },
  });
  const projectId = proj.json?.[0]?.id;
  if (!projectId) throw new Error(`project: HTTP ${proj.status} ${JSON.stringify(proj.json).slice(0, 200)}`);
  const prop = await api('/rest/v1/proposals', freelancer.token, {
    method: 'POST', prefer: 'return=representation',
    body: { project_id: projectId, freelancer_id: freelancer.id, message: 'Scale-200 proposal', proposed_rate: amount, rate_type: 'fixed', status: 'pending' },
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
// PHASE 1 — seed 200 accounts
// ═══════════════════════════════════════════════════════════════════════════
async function phaseSeed() {
  console.log(`\n══ seed — ${FREELANCERS} freelancers + ${CLIENTS} clients ══`);
  const stale = (await listAuthUsers()).filter((u) => new RegExp(`^${PREFIX}\\.`, 'i').test(u.email || ''));
  if (stale.length) {
    console.log(`Removing ${stale.length} leftover ${PREFIX} account(s)…`);
    await mapLimit(stale, 5, async (u) => { for (let i = 0; i < 3; i++) { const r = await adminRpc('delete_user_all_data', { p_user_id: u.id }); if (r.status < 300) break; } });
  }

  const existingByEmail = new Map((await listAuthUsers()).map((u) => [(u.email || '').toLowerCase(), u]));
  const freelancers = [];
  const clients = [];
  let done = 0;
  const fSpecs = Array.from({ length: FREELANCERS }, (_, i) => i + 1);
  for (const i of fSpecs) {
    const archIdx = (i - 1) % ARCH.length;
    const [title, skills, cat, rate] = ARCH[archIdx];
    const email = `${PREFIX}.f${String(i).padStart(3, '0')}@${DOMAIN}`;
    const u = await ensureUser(email, 'freelancer', `Scale ${title} ${i}`, existingByEmail);
    await admin(`/rest/v1/freelancer_profiles?user_id=eq.${u.id}`, { method: 'DELETE' });
    const fp = await admin('/rest/v1/freelancer_profiles', {
      method: 'POST', prefer: 'return=minimal',
      body: {
        user_id: u.id, title, skills, categories: [cat],
        experience: 1 + (i % 6), availability: i % 4 !== 0, hourly_rate: rate + (i % 5) * 25,
        completion_rate: 90 + (i % 11), bio: `${title} #${i} — scale-200 suite`, location: ['Remote', 'Mumbai', 'Delhi', 'Bengaluru'][i % 4],
        rating: 4 + (i % 10) / 10,
      },
    });
    if (fp.status >= 300) throw new Error(`freelancer_profile f${i}: HTTP ${fp.status} ${JSON.stringify(fp.json).slice(0, 200)}`);
    freelancers.push({ ...u, arch: archIdx });
    if (++done % 25 === 0) console.log(`  · ${done}/${FREELANCERS} freelancers`);
  }
  done = 0;
  for (let i = 1; i <= CLIENTS; i++) {
    const u = await ensureUser(`${PREFIX}.c${String(i).padStart(3, '0')}@${DOMAIN}`, 'client', `Scale Client ${i}`, existingByEmail);
    clients.push(u);
    if (++done % 25 === 0) console.log(`  · ${done}/${CLIENTS} clients`);
  }

  state = { target: URL, createdAt: new Date().toISOString(), freelancers, clients };
  saveState(state);
  check(`${TOTAL} accounts created (${FREELANCERS} freelancers + ${CLIENTS} clients)`, freelancers.length === FREELANCERS && clients.length === CLIENTS, { f: freelancers.length, c: clients.length });

  const authNow = (await listAuthUsers()).filter((u) => new RegExp(`^${PREFIX}\\.`, 'i').test(u.email || ''));
  check(`all ${TOTAL} auth rows exist and are confirmed`,
    authNow.length === TOTAL && authNow.every((u) => !!u.email_confirmed_at), { n: authNow.length });
  // GoTrue's admin LIST omits `identities` (verified: every listed row has none),
  // so identity proof has to come from the single-user GET on a sample, plus a
  // real password grant — the same exchange the app performs.
  const idSample = [authNow[0], authNow[Math.floor(authNow.length / 2)], authNow[authNow.length - 1]];
  const idDetails = [];
  for (const u of idSample) idDetails.push(await admin(`/auth/v1/admin/users/${u.id}`).then((r) => r.json));
  check('seeded accounts carry a real email identity (sampled directly)',
    idDetails.every((d) => (d?.identities || []).some((idn) => idn.provider === 'email')),
    idDetails.map((d) => (d?.identities || []).map((i) => i.provider)));
  const pwLogin = await api('/auth/v1/token?grant_type=password', null, { method: 'POST', body: { email: authNow[0].email, password: PW } });
  check('a seeded account can exchange its password for a real session', !!pwLogin.json?.access_token, { status: pwLogin.status, code: pwLogin.json?.error_code });

  const ids = authNow.map((u) => u.id);
  const profCount = (await adminRows(`/rest/v1/profiles?select=id&id=in.(${ids.join(',')})`)).length;
  check(`all ${TOTAL} profiles exist`, profCount === TOTAL, profCount);
  const fpRows = await adminRows(`/rest/v1/freelancer_profiles?select=user_id,skills&user_id=in.(${freelancers.map((f) => f.id).join(',')})`);
  check(`all ${FREELANCERS} freelancer profiles carry skills`, fpRows.length === 100 && fpRows.every((r) => (r.skills || []).length >= 2), fpRows.length);
  const wallets = await adminRows(`/rest/v1/wallets?select=user_id&user_id=in.(${ids.join(',')})`);
  check(`all ${TOTAL} wallets exist`, wallets.length === TOTAL, wallets.length);

  const codes = await adminRows(`/rest/v1/profiles_private?select=referral_code&id=in.(${ids.join(',')})`);
  const codeList = codes.map((c) => c.referral_code);
  check('every account has a unique GRW-XXXX-XXXX referral code',
    codeList.length === TOTAL && new Set(codeList).size === TOTAL && codeList.every((c) => /^GRW-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c || '')), codeList.slice(0, 5));

  const anonProfiles = await api('/rest/v1/profiles?select=id&id=in.(' + ids.join(',') + ')', null);
  check('public profiles are readable signed-out (browse works)', anonProfiles.status === 200 && (anonProfiles.json || []).length >= TOTAL, { status: anonProfiles.status, n: (anonProfiles.json || []).length });
  const priv = await api('/rest/v1/profiles_private?select=email&id=eq.' + ids[0], null);
  check('anonymous cannot read profiles_private', priv.status === 401 || (priv.json || []).length === 0, { status: priv.status });
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 2 — marketplace: projects → proposals → escrow → release → reviews
// ═══════════════════════════════════════════════════════════════════════════
async function phaseMarket() {
  console.log('\n══ market — 16 projects, 32 proposals, 8 funded contracts ══');
  if (!state.freelancers?.length) throw new Error('run --phase=seed first');
  const C = await resolveTokens(state.clients.slice(0, 8), 4);
  const F = await resolveTokens(state.freelancers.slice(0, 8), 4);
  await mapLimit(C, 8, (u) => seedWallet(u, 300000));

  const projects = [];
  for (let ci = 0; ci < C.length; ci++) {
    for (let k = 0; k < 2; k++) {
      const arch = ARCH[(ci * 2 + k) % ARCH.length];
      const amount = 2000 + ((ci * 2 + k) % 9) * 500;
      const r = await api('/rest/v1/projects', C[ci].token, {
        method: 'POST', prefer: 'return=representation',
        body: {
          client_id: C[ci].id, title: `TEST E2E — 200-user project ${projects.length + 1} ${arch[0]}`,
          description: `Scale-200 project needing ${arch[1].join(' + ')}.`, budget_min: amount, budget_max: amount,
          skills_required: arch[1], category: arch[2], status: 'open', experience_level: 'intermediate',
        },
      });
      projects.push({ client: C[ci], arch, amount, id: r.json?.[0]?.id, status: r.status });
    }
  }
  check('16 real projects posted across categories', projects.length === 16 && projects.every((p) => !!p.id && p.status === 201),
    projects.filter((p) => !p.id).map((p) => p.status));

  const matchTop = await mapLimit(projects, 4, async (p) => {
    const list = await until(
      () => adminRows(`/rest/v1/ai_matches?select=freelancer_id,match_score&project_id=eq.${p.id}&order=match_score.desc`),
      (r) => r.length > 0, 12, 300
    );
    if (!list.length) return { id: p.id, ok: false, reason: 'no matches' };
    return { id: p.id, ok: true, n: list.length, score: list[0].match_score };
  });
  check('every project got AI matches from the posting trigger', matchTop.every((m) => m.ok), matchTop.filter((m) => !m.ok).slice(0, 3));

  const proposals = [];
  for (let i = 0; i < projects.length; i++) {
    for (let k = 0; k < 2; k++) {
      const f = F[(i * 2 + k) % F.length];
      const p = projects[i];
      const r = await api('/rest/v1/proposals', f.token, {
        method: 'POST', prefer: 'return=representation',
        body: { project_id: p.id, freelancer_id: f.id, message: 'Scale-200 proposal', proposed_rate: p.amount, rate_type: 'fixed', status: 'pending' },
      });
      proposals.push({ project: p, freelancer: f, proposalId: r.json?.[0]?.id, status: r.status, amount: p.amount });
    }
  }
  check('32 proposals submitted (2 per project)', proposals.length === 32 && proposals.every((p) => !!p.proposalId && p.status === 201),
    { ok: proposals.filter((p) => p.proposalId).length });

  const dupe = await api('/rest/v1/proposals', proposals[0].freelancer.token, {
    method: 'POST', prefer: 'return=representation',
    body: { project_id: proposals[0].project.id, freelancer_id: proposals[0].freelancer.id, message: 'dupe', proposed_rate: 1000, rate_type: 'fixed', status: 'pending' },
  });
  check('a freelancer cannot submit twice to the same project', dupe.status >= 400 || !(dupe.json || []).length, { status: dupe.status });
  const spoof = await api('/rest/v1/proposals', C[1].token, {
    method: 'POST', prefer: 'return=representation',
    body: { project_id: proposals[1].project.id, freelancer_id: proposals[1].freelancer.id, message: 'spoof', proposed_rate: 1000, rate_type: 'fixed', status: 'pending' },
  });
  check('a client cannot submit a proposal as a freelancer', spoof.status >= 400 || !(spoof.json || []).length, { status: spoof.status });

  // 8 contracts, one per client, each from a proposal on that client's own project.
  const contracts = [];
  for (const c of C) {
    const p = proposals.find((x) => x.proposalId && x.project.client.id === c.id);
    if (!p) continue;
    const made = await rpc('create_contract_with_escrow', {
      p_project_id: p.project.id, p_freelancer_id: p.freelancer.id, p_proposal_id: p.proposalId, p_amount: p.amount, p_client_id: c.id,
    }, c.token);
    const id = typeof made.json === 'string' ? made.json : made.json?.contract_id || made.json?.id;
    contracts.push({ ...p, client: c, contractId: id, madeStatus: made.status });
  }
  check('8 contracts created from 8 different clients', contracts.length === 8 && contracts.every((c) => !!c.contractId), contracts.filter((c) => !c.contractId).slice(0, 3));

  const feeRows = await adminRows(`/rest/v1/contracts?select=id,amount,platform_fee,freelancer_amount&id=in.(${contracts.map((c) => c.contractId).join(',')})`);
  const feeOk = feeRows.length === 8 && feeRows.every((r) => Number(r.platform_fee) === Number(r.amount) * 0.05 && Number(r.freelancer_amount) === Number(r.amount) * 0.95);
  check('every contract has an exact server-derived 5% fee and 95% net', feeOk, feeRows.slice(0, 3));

  const clientBefore = new Map();
  for (const c of contracts) clientBefore.set(c.client.id, await walletOf(c.client));
  // One freelancer can hold several contracts in this pool, so the payout is
  // reconciled per person against the SUM of their nets — never per contract
  // against a single pre-snapshot (that reads the second payout as a mismatch).
  const expectedNet = new Map();
  for (const c of contracts) {
    expectedNet.set(c.freelancer.id, (expectedNet.get(c.freelancer.id) || 0) + Number(c.amount) * 0.95);
  }

  const settled = [];
  for (const c of contracts) {
    const fund = await rpc('fund_escrow_from_wallet', { p_contract_id: c.contractId, p_milestone_indices: null }, c.client.token);
    const deliver = await rpc('mark_contract_delivered', { p_contract_id: c.contractId }, c.freelancer.token);
    const release = await rpc('release_escrow', { p_contract_id: c.contractId, p_client_id: c.client.id }, c.client.token);
    settled.push({ id: c.contractId, fund: fund.json?.success, deliver: deliver.json?.success !== false, release: release.json === true || release.json?.success === true, raw: release.json });
  }
  check('all 8 contracts funded → delivered → released', settled.every((s) => s.fund && s.deliver && s.release), settled.filter((s) => !s.fund || !s.deliver || !s.release).slice(0, 3));

  let debitOk = true;
  for (const c of contracts) {
    const after = await walletOf(c.client);
    if (clientBefore.get(c.client.id) - after !== Number(c.amount)) debitOk = false;
  }
  check('each client was debited exactly the agreed amount (no fee on top)', debitOk);

  const payoutRows = await adminRows(`/rest/v1/wallets?select=user_id,balance&user_id=in.(${[...expectedNet.keys()].join(',')})`);
  const payoutByWorker = new Map(payoutRows.map((w) => [w.user_id, Number(w.balance)]));
  const payoutMismatch = [...expectedNet].filter(([id, net]) =>
    Math.round((payoutByWorker.get(id) ?? -1) * 100) / 100 !== Math.round(net * 100) / 100);
  check('each freelancer holds exactly 95% of every contract they delivered',
    payoutMismatch.length === 0,
    payoutMismatch.map(([id, net]) => ({ id, expected: Math.round(net * 100) / 100, wallet: payoutByWorker.get(id) })));

  const revenue = await adminRows(`/rest/v1/platform_revenue?select=contract_id,gross_amount,platform_fee&contract_id=in.(${contracts.map((c) => c.contractId).join(',')})`);
  check('platform revenue rows carry gross/fee for every contract', revenue.length === contracts.length && revenue.every((r) => Number(r.platform_fee) === Number(r.gross_amount) * 0.05), revenue.length);
  const invoices = await adminRows(`/rest/v1/invoices?select=contract_id&contract_id=in.(${contracts.map((c) => c.contractId).join(',')})`);
  check('every released contract has an invoice', new Set(invoices.map((i) => i.contract_id)).size === contracts.length, invoices.length);

  const doublePay = await rpc('release_escrow', { p_contract_id: contracts[0].contractId, p_client_id: contracts[0].client.id }, contracts[0].client.token);
  check('releasing the same escrow twice cannot pay twice', doublePay.json !== true, { released: doublePay.json });

  const reviewAttempts = [];
  for (const c of contracts) {
    const byClient = await edge('reviews', { contract_id: c.contractId, reviewee_id: c.freelancer.id, rating: 5, comment: 'Scale-200: great work' }, c.client.token);
    const byWorker = await edge('reviews', { contract_id: c.contractId, reviewee_id: c.client.id, rating: 4, comment: 'Scale-200: clear brief' }, c.freelancer.token);
    reviewAttempts.push({ a: byClient.status, b: byWorker.status, json: [byClient.json, byWorker.json] });
  }
  check('both-direction reviews accepted on all 8 contracts', reviewAttempts.every((r) => r.a === 200 && r.b === 200), reviewAttempts.filter((r) => r.a !== 200 || r.b !== 200).slice(0, 2));
  const dupReview = await edge('reviews', { contract_id: contracts[0].contractId, reviewee_id: contracts[0].freelancer.id, rating: 1, comment: 'dupe' }, contracts[0].client.token);
  check('a second review from the same party is refused', dupReview.status >= 400, dupReview.status);

  // 3 fresh funded contracts, frozen by a real dispute.
  const disputes = [];
  for (let i = 0; i < 3; i++) {
    const client = C[i];
    const freelancer = F[(i + 4) % F.length];
    const amount = 1500 + i * 100;
    const made = await openContract({ client, freelancer, amount, title: `TEST E2E — 200-user dispute ${i + 1}` });
    await rpc('fund_escrow_from_wallet', { p_contract_id: made.contractId, p_milestone_indices: null }, client.token);
    const d = await rpc('raise_contract_dispute', { p_contract_id: made.contractId, p_reason: 'Scale: scope', p_description: 'Automated scale-200 dispute.' }, client.token);
    const con = await row(`/rest/v1/contracts?select=status&id=eq.${made.contractId}`, client.token);
    const esc = await row(`/rest/v1/escrow?select=status&contract_id=eq.${made.contractId}`, client.token);
    disputes.push({ ...made, client, freelancer, amount, d: d.status, con: con?.status, esc: esc?.status });
  }
  check('3 disputes raise, mark the contract and freeze its escrow',
    disputes.every((d) => d.d === 200 && d.con === 'disputed' && d.esc !== 'released'), disputes.map((d) => ({ con: d.con, esc: d.esc })));
  const blockedRelease = await rpc('release_escrow', { p_contract_id: disputes[0].contractId, p_client_id: disputes[0].client.id }, disputes[0].client.token);
  check('a disputed escrow cannot be released', blockedRelease.json !== true && blockedRelease.status >= 400, { status: blockedRelease.status, body: blockedRelease.json });

  state.market = {
    projectIds: projects.map((p) => p.id),
    contractIds: contracts.map((c) => c.contractId),
    contracts: contracts.map((c) => ({ contractId: c.contractId, clientId: c.client.id, freelancerId: c.freelancer.id, amount: c.amount })),
    clientEmails: C.map((c) => c.email),
    freelancerEmails: F.map((f) => f.email),
    disputeContractIds: disputes.map((d) => d.contractId),
  };
  saveState(state);
  note(`projects: ${projects.length}, proposals: ${proposals.length}, contracts: ${contracts.length}, disputes: ${disputes.length}`);
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 3 — security: cross-tenant, anon, direct money writes, escalation
// ═══════════════════════════════════════════════════════════════════════════
async function phaseSecurity() {
  console.log('\n══ security — cross-tenant, anon, direct money writes, escalation ══');
  if (!state.market?.contracts?.length) throw new Error('run --phase=market first');
  const byEmail = new Map([...(state.freelancers || []), ...(state.clients || [])].map((u) => [u.email, u]));
  const F = await resolveTokens((state.market.freelancerEmails || []).map((e) => byEmail.get(e)), 4);
  const C = await resolveTokens((state.market.clientEmails || []).map((e) => byEmail.get(e)), 4);
  const contracts = state.market.contracts;

  const foreignContract = (callerId) => contracts.find((c) => c.clientId !== callerId && c.freelancerId !== callerId);
  const crossContract = [];
  for (let i = 0; i < Math.min(6, F.length); i++) {
    const f = F[i];
    // A contract this freelancer is NOT a party to — otherwise reading it is
    // legitimate and the probe would "prove" a leak that is just their own job.
    const target = foreignContract(f.id) || contracts[0];
    const reads = [
      await rows(`/rest/v1/contracts?select=id&id=eq.${target.contractId}`, f.token),
      await rows(`/rest/v1/escrow?select=id&contract_id=eq.${target.contractId}`, f.token),
      await rows(`/rest/v1/messages?select=id&contract_id=eq.${target.contractId}`, f.token),
    ];
    const writes = [
      await api(`/rest/v1/contracts?select=status&id=eq.${target.contractId}`, f.token, { method: 'PATCH', prefer: 'return=representation', body: { status: 'completed' } }),
      await api(`/rest/v1/proposals?select=id&id=eq.${contracts[0].contractId}`, f.token, { method: 'PATCH', prefer: 'return=representation', body: { proposed_rate: 1 } }),
    ];
    crossContract.push({
      leaked: reads.some((r) => r.length > 0),
      allowed: writes.some((w) => w.status === 200 && (w.json || []).length > 0),
    });
  }
  check('a freelancer cannot read another tenant contract/escrow/messages', crossContract.every((x) => !x.leaked), crossContract);
  check('a freelancer cannot rewrite another tenant contract/proposal', crossContract.every((x) => !x.allowed), crossContract);

  const crossClient = [];
  for (let i = 0; i < Math.min(6, C.length); i++) {
    const c = C[i];
    const target = foreignContract(c.id) || contracts[0];
    const read = await rows(`/rest/v1/contracts?select=id&id=eq.${target.contractId}`, c.token);
    const foreign = await adminRow(`/rest/v1/projects?select=id,title&client_id=neq.${c.id}&limit=1`);
    const write = await api(`/rest/v1/projects?select=title&id=eq.${foreign.id}`, c.token, { method: 'PATCH', prefer: 'return=representation', body: { title: 'HIJACK' } });
    const after = await adminRow(`/rest/v1/projects?select=title&id=eq.${foreign.id}`);
    crossClient.push({ readLen: read.length, wrote: (write.json || []).length, renamed: after?.title !== foreign.title });
  }
  check('a client cannot read a contract they are not party to', crossClient.every((x) => x.readLen === 0), crossClient.map((x) => x.readLen));
  check("a client cannot rename another client's project", crossClient.every((x) => x.wrote === 0 && !x.renamed), crossClient.filter((x) => x.wrote > 0 || x.renamed));

  const anonProbes = await Promise.all([
    api('/rest/v1/profiles_private?select=email&limit=5', null),
    api('/rest/v1/wallets?select=user_id,balance&limit=5', null),
    api('/rest/v1/contracts?select=id&limit=5', null),
    api('/rest/v1/escrow?select=id&limit=5', null),
    api('/rest/v1/transactions?select=id&limit=5', null),
    api('/rest/v1/messages?select=id&limit=5', null),
    api('/rest/v1/withdrawals?select=id&limit=5', null),
  ]);
  check('anonymous gets no private rows (7 tables)',
    anonProbes.every((r) => r.status === 401 || (Array.isArray(r.json) && r.json.length === 0)),
    anonProbes.map((r) => ({ s: r.status, n: Array.isArray(r.json) ? r.json.length : null })));

  const f0 = F[0];
  const walletBefore = await walletOf(f0);
  await api(`/rest/v1/wallets?user_id=eq.${f0.id}`, f0.token, { method: 'PATCH', prefer: 'return=representation', body: { balance: 1234567 } });
  check('a user cannot credit their own wallet directly', (await walletOf(f0)) === walletBefore, { before: walletBefore, after: await walletOf(f0) });
  const ledgerWrite = await api('/rest/v1/grow_coin_ledger', f0.token, { method: 'POST', prefer: 'return=representation', body: { user_id: f0.id, amount: 500, reason: 'admin_adjustment' } });
  check('a user cannot mint Grow Coins in the ledger', ledgerWrite.status >= 400 || !(ledgerWrite.json || []).length, { status: ledgerWrite.status });
  const subWrite = await api('/rest/v1/subscriptions', f0.token, { method: 'POST', prefer: 'return=representation', body: { user_id: f0.id, plan_id: 'premium', status: 'active' } });
  check('a user cannot grant themselves a subscription', subWrite.status >= 400 || !(subWrite.json || []).length, { status: subWrite.status });
  const txWrite = await api('/rest/v1/transactions', f0.token, { method: 'POST', prefer: 'return=representation', body: { user_id: f0.id, amount: 999999, type: 'credit', status: 'completed' } });
  check('a user cannot insert a fake completed transaction', txWrite.status >= 400 || !(txWrite.json || []).length, { status: txWrite.status });

  const payouts = await Promise.all([
    rpc('award_referral_project_reward', { p_contract_id: contracts[0].contractId }, f0.token),
    rpc('award_referral_bonus_if_eligible', { p_referred_user_id: f0.id }, f0.token),
    rpc('generate_project_matches', { p_project_id: state.market.projectIds[0] }, f0.token),
    rpc('delete_user_all_data', { p_user_id: f0.id }, f0.token),
    rpc('referral_coins_earned_this_month', { p_user_id: C[0].id }, f0.token),
    rpc('grant_admin_role', { p_user_id: f0.id }, f0.token),
  ]);
  check('money/award/admin RPCs cannot be called by a normal user',
    payouts.every((r) => r.status >= 400 || r.json?.success === false),
    payouts.map((r) => ({ s: r.status, j: r.json })));

  const nonAdmin = await edge('admin-data', { action: 'counts' }, f0.token);
  check('admin-data is closed to a normal freelancer', nonAdmin.status === 403 || nonAdmin.status === 401 || !!nonAdmin.json?.error, { status: nonAdmin.status });
  const aiOther = await edge('ai-matching', { project_id: state.market.projectIds[0] }, f0.token);
  check('AI matching cannot run on a project the caller does not own', aiOther.status === 404, { status: aiOther.status });

  const privRead = await rows(`/rest/v1/profiles_private?select=email,is_admin&id=eq.${f0.id}`, F[1].token);
  check('a peer cannot read another profile_private row', privRead.length === 0, privRead);
  const trust = await api(`/rest/v1/profiles?id=eq.${f0.id}`, f0.token, { method: 'PATCH', prefer: 'return=representation', body: { rating: 5, total_reviews: 999 } });
  const afterTrust = await row(`/rest/v1/profiles?select=rating,total_reviews&id=eq.${f0.id}`, f0.token);
  check('a user cannot self-write rating/review counters', Number(afterTrust?.total_reviews) !== 999, { patch: trust.json, after: afterTrust });

  const messages = [];
  for (let i = 0; i < Math.min(4, F.length); i++) {
    const f = F[i];
    const target = foreignContract(f.id) || contracts[0];
    const r = await api('/rest/v1/messages', f.token, {
      method: 'POST', prefer: 'return=representation',
      body: { contract_id: target.contractId, sender_id: f.id, receiver_id: target.clientId, content: 'intrusion', message_type: 'text' },
    });
    messages.push({ status: r.status, n: (r.json || []).length });
  }
  check('an outsider cannot inject a message into a contract workspace', messages.every((m) => !m.n), messages);

  const disputeHijack = [];
  for (let i = 0; i < Math.min(4, F.length); i++) {
    const f = F[i];
    const target = foreignContract(f.id) || contracts[0];
    const r = await rpc('raise_contract_dispute', { p_contract_id: target.contractId, p_reason: 'hijack', p_description: 'not a party' }, f.token);
    disputeHijack.push({ status: r.status, ok: r.json?.success === true || !!r.json?.dispute_id });
  }
  check("an outsider cannot dispute somebody else's contract", disputeHijack.every((d) => !d.ok), disputeHijack);

  // Wrong-party escrow actions: the freelancer must not be able to release, and
  // the client must not be able to mark delivered on somebody else's contract.
  const fRelease = await rpc('release_escrow', { p_contract_id: state.market.disputeContractIds?.[0] || contracts[0].contractId, p_client_id: f0.id }, f0.token);
  check('a freelancer cannot release escrow as the client', fRelease.json !== true, { status: fRelease.status, body: fRelease.json });
  const cDeliver = await rpc('mark_contract_delivered', { p_contract_id: contracts[contracts.length - 1].contractId }, C[0].token);
  check('a client cannot mark work delivered on the contract', cDeliver.json?.success === false || cDeliver.status >= 400, { status: cDeliver.status, body: cDeliver.json });
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 4 — cleanup: delete all 200 and prove nothing remains
// ═══════════════════════════════════════════════════════════════════════════
async function phaseCleanup() {
  console.log(`\n══ cleanup — delete all ${TOTAL} accounts and prove nothing remains ══`);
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
  check('no scale-200 accounts remain in auth', left.length === 0, left.map((u) => u.email));
  const leftProjects = await adminRows(`/rest/v1/projects?select=id&title=like.TEST E2E — 200-user*`);
  check('no scale-200 projects remain', leftProjects.length === 0, leftProjects.length);
  const neg = await adminRows(`/rest/v1/wallets?select=user_id&balance=lt.0`);
  check('no negative wallet balances anywhere', neg.length === 0, neg.length);
  try { fs.unlinkSync(STATE_FILE); } catch { /* already gone */ }
}

// ═══════════════════════════════════════════════════════════════════════════
(async () => {
  fs.mkdirSync('artifacts', { recursive: true });
  console.log(`Target: ${URL}\nPhase: ${phaseArg}\n`);
  const phases = { seed: phaseSeed, market: phaseMarket, security: phaseSecurity, cleanup: phaseCleanup };
  const run = phaseArg === 'all' ? Object.values(phases) : [phases[phaseArg]];
  if (!run[0]) { console.error(`Unknown phase "${phaseArg}". Use seed|market|security|cleanup|all`); process.exit(2); }
  const started = Date.now();
  for (const fn of run) {
    const t = Date.now();
    await fn();
    console.log(`  ⏱ ${fn.name} took ${Math.round((Date.now() - t) / 1000)}s`);
  }
  const report = { target: URL, phase: phaseArg, finishedAt: new Date().toISOString(), ms: Date.now() - started, checks, failed: fails, notes };
  fs.mkdirSync('artifacts', { recursive: true });
  fs.writeFileSync(`artifacts/scale-200-${phaseArg}.json`, JSON.stringify(report, null, 2));
  console.log(`\n── ${checks.filter((c) => c.pass).length}/${checks.length} checks passed in ${Math.round((Date.now() - started) / 1000)}s ──`);
  if (fails.length) { console.error(`✗ failed: ${fails.join(' | ')}`); process.exit(1); }
})();

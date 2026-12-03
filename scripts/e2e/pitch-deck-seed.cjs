// ═══════════════════════════════════════════════════════════════════════════
// GROWLANZO — PITCH DECK SEED (live production, throwaway accounts)
//
// Creates a small, realistic two-sided marketplace with DIFFERENT numbers per
// project (so the deck never shows the same ₹ figure and the same match score
// twice) by driving the real RPCs the app uses:
//   proposals → create_contract_with_escrow → fund_escrow_from_wallet →
//   mark_freelancer_started → mark_contract_delivered → release_escrow
//
// Every account is on the reserved `deck.*@growlanzo.test` domain so cleanup is
// unambiguous. Money is moved only through SECURITY DEFINER RPCs with each
// user's own JWT; the only service-role writes are profile content and the
// test-client wallet funding the journey suites already use.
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
        const k = line.slice(0, i).trim();
        if (!(k in out)) out[k] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
      }
    } catch { /* absent */ }
  }
  return out;
}
const ENV = readEnv();
const SUPABASE_URL = (process.env.VITE_SUPABASE_URL || ENV.VITE_SUPABASE_URL || '').trim();
const ANON = (process.env.VITE_SUPABASE_ANON_KEY || ENV.VITE_SUPABASE_ANON_KEY || '').trim();

const DOMAIN = 'growlanzo.test';
const EMAILS = {
  c1: `deck.c001@${DOMAIN}`,
  c2: `deck.c002@${DOMAIN}`,
  f1: `deck.f001@${DOMAIN}`,
  f2: `deck.f002@${DOMAIN}`,
  f3: `deck.f003@${DOMAIN}`,
  f4: `deck.f004@${DOMAIN}`,
};

const CLIENTS = {
  [EMAILS.c1]: { name: 'Nova Retail Studio', city: 'Pune' },
  [EMAILS.c2]: { name: 'Zenith Interiors Co.', city: 'Bengaluru' },
};

const FREELANCERS = {
  [EMAILS.f1]: {
    name: 'Aarav Mehta', title: 'Senior React Engineer', budget: 18000, exp: 6, rating: 4.9, reviews: 41,
    skills: ['React', 'TypeScript', 'PostgreSQL', 'Tailwind CSS'], location: 'Pune, India',
  },
  [EMAILS.f2]: {
    name: 'Priya Sharma', title: 'Product Designer (Figma)', budget: 22000, exp: 5, rating: 4.8, reviews: 33,
    skills: ['Figma', 'UI Design', 'Design Systems', 'Prototyping'], location: 'Bengaluru, India',
  },
  [EMAILS.f3]: {
    name: 'Rohan Verma', title: 'Backend Engineer', budget: 15000, exp: 7, rating: 4.7, reviews: 28,
    skills: ['Node.js', 'PostgreSQL', 'AWS', 'Docker'], location: 'Hyderabad, India',
  },
  [EMAILS.f4]: {
    name: 'Ananya Iyer', title: 'Frontend Developer', budget: 12000, exp: 3, rating: 4.6, reviews: 17,
    skills: ['React', 'Tailwind CSS', 'JavaScript'], location: 'Chennai, India',
  },
};

const PREFIX = 'DECK · ';

const PROJECTS = [
  {
    key: 'checkout',
    client: EMAILS.c1,
    title: `${PREFIX}Checkout redesign for 40k monthly shoppers`,
    description:
      'Nova Retail Studio is rebuilding checkout for 40,000 monthly shoppers. Rebuild the flow end to end, wire it to Supabase auth and Postgres, and cut drop-off on the payment step. Fixed budget, milestone-based escrow.',
    category: 'Web Development',
    skills: ['React', 'TypeScript', 'PostgreSQL'],
    budget: 60000,
    experience: 'expert',
    proposals: [
      { f: EMAILS.f1, rate: 58000, days: 21, message: 'I rebuilt a D2C checkout last quarter that lifted conversion 18%. Can start Monday with a 3-milestone plan.' },
      { f: EMAILS.f4, rate: 46000, days: 30, message: 'Strong React + Tailwind fit. I can deliver the new flow in 4 weeks with weekly demos.' },
      { f: EMAILS.f3, rate: 60000, days: 25, message: 'Happy to own the Supabase side (auth, RLS, order schema) alongside the UI.' },
    ],
    flow: 'released',
  },
  {
    key: 'campaign',
    client: EMAILS.c1,
    title: `${PREFIX}Diwali campaign landing page`,
    description:
      'A single high-conversion festive landing page: hero, offer grid, countdown, and a lead form. Figma file provided; needs responsive build and analytics events. Fixed ₹18,000 budget, 10 days.',
    category: 'Design',
    skills: ['Figma', 'Tailwind CSS', 'Landing Page'],
    budget: 18000,
    experience: 'intermediate',
    proposals: [
      { f: EMAILS.f2, rate: 18000, days: 9, message: 'I will refine the Figma handoff and build the page myself — one owner, no handoff loss.' },
      { f: EMAILS.f4, rate: 16500, days: 10, message: 'Comfortable with Tailwind and page-speed budgets. Can ship in 10 days.' },
    ],
    flow: 'in_progress',
  },
  {
    key: 'api',
    client: EMAILS.c2,
    title: `${PREFIX}Order API hardening + observability`,
    description:
      'Audit the order API, add idempotency keys, structured logs and alerting. Node.js on AWS Lambda with Postgres. Fixed ₹95,000 budget across three milestones.',
    category: 'Web Development',
    skills: ['Node.js', 'AWS', 'PostgreSQL'],
    budget: 95000,
    experience: 'expert',
    proposals: [
      { f: EMAILS.f3, rate: 92000, days: 28, message: 'I have hardened two order pipelines on Lambda. Will start with a failure-mode audit in week one.' },
    ],
    flow: 'proposals',
  },
];

function userFetch(token, pathname, body) {
  return fetch(`${SUPABASE_URL}/rest/v1/rpc/${pathname}`, {
    method: 'POST',
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(body || {}),
  });
}

async function rpc(token, name, body) {
  const res = await userFetch(token, name, body);
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* text */ }
  if (!res.ok) throw new Error(`${name} HTTP ${res.status}: ${text.slice(0, 240)}`);
  return json;
}

async function seed(J) {
  const I = J._internals;
  const known = new Map((await I.listAuthUsers()).map((u) => [(u.email || '').toLowerCase(), u]));
  const accounts = {};

  for (const [email, c] of Object.entries(CLIENTS)) {
    accounts[email] = await I.ensureAccount(email, 'client', c.name, null, known);
    await I.admin(`/rest/v1/profiles?id=eq.${accounts[email].id}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { name: c.name, country: 'India', updated_at: new Date().toISOString() },
    });
  }

  for (const [email, f] of Object.entries(FREELANCERS)) {
    accounts[email] = await I.ensureAccount(email, 'freelancer', f.name, { title: f.title, skills: f.skills, categories: ['Web Development'] }, known);
    await I.admin(`/rest/v1/profiles?id=eq.${accounts[email].id}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { name: f.name, country: 'India', updated_at: new Date().toISOString() },
    });
    await I.admin(`/rest/v1/freelancer_profiles?user_id=eq.${accounts[email].id}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: {
        title: f.title,
        bio: `${f.title} with ${f.exp} years of delivery experience across Indian D2C and SaaS teams. Fixed-scope projects, weekly demos, no hourly billing.`,
        skills: f.skills,
        categories: ['Web Development'],
        experience: f.exp,
        hourly_rate: f.budget,
        // rating / total_reviews / reputation_score / verification_status are
        // server-owned trust columns (a trigger refuses self-modification even
        // for the service role) — never seeded here.
        completion_rate: 92 + (f.reviews % 7),
        availability: true,
        location: f.location,
        languages: ['English', 'Hindi'],
        updated_at: new Date().toISOString(),
      },
    });
  }

  await I.setWallet(accounts[EMAILS.c1].id, 300000);
  await I.setWallet(accounts[EMAILS.c2].id, 200000);
  await I.setWallet(accounts[EMAILS.f1].id, 5000);
  await I.setWallet(accounts[EMAILS.f2].id, 0);
  await I.setWallet(accounts[EMAILS.f3].id, 0);
  await I.setWallet(accounts[EMAILS.f4].id, 0);

  const sessions = {};
  for (const email of Object.keys(accounts)) sessions[email] = await I.sessionFor(email, true);

  const existing = await I.adminRows(`/rest/v1/projects?select=id,title&title=like.${encodeURIComponent(PREFIX + '%')}`);
  const byTitle = new Map(existing.map((p) => [p.title, p.id]));

  const out = { accounts: {}, projects: [], runs: [] };

  for (const p of PROJECTS) {
    let projectId = byTitle.get(p.title);
    if (!projectId) {
      const created = await I.admin('/rest/v1/projects', {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          client_id: accounts[p.client].id,
          title: p.title,
          description: p.description,
          budget_min: p.budget,
          budget_max: p.budget,
          skills_required: p.skills,
          category: p.category,
          experience_level: p.experience,
          status: 'open',
        },
      });
      projectId = created.json?.[0]?.id;
    }
    if (!projectId) throw new Error(`project ${p.key} not created`);

    const proposalRows = await I.adminRows(`/rest/v1/proposals?select=id,freelancer_id,proposed_rate,status&project_id=eq.${projectId}`);
    const proposals = [];
    for (const spec of p.proposals) {
      let row = proposalRows.find((r) => r.freelancer_id === accounts[spec.f].id);
      if (!row) {
        const created = await I.admin('/rest/v1/proposals', {
          method: 'POST',
          prefer: 'return=representation',
          body: {
            project_id: projectId,
            freelancer_id: accounts[spec.f].id,
            message: spec.message,
            proposed_rate: spec.rate,
            estimated_duration: spec.days,
            rate_type: 'fixed',
            status: 'pending',
            application_type: 'standard',
          },
        });
        row = created.json?.[0];
      }
      if (row) proposals.push(row);
    }

    const chosen = proposals[0];
    let contractId = null;
    let contractAmount = null;
    if (p.flow !== 'proposals' && chosen) {
      const already = await I.adminRows(`/rest/v1/contracts?select=id&project_id=eq.${projectId}&limit=1`);
      if (already.length) {
        contractId = already[0].id;
        contractAmount = Number(chosen.proposed_rate);
        out.projects.push({ key: p.key, projectId, title: p.title, budget: p.budget, contractId, contractAmount, flow: p.flow, proposals: proposals.length, matchScores: [], matchesFor: 0, reused: true });
        continue;
      }
      // The server takes the authoritative amount from the proposal (a client
      // cannot send its own price), so the contract amount is the accepted bid.
      const contract = await rpc(sessions[p.client].access_token, 'create_contract_with_escrow', {
        p_project_id: projectId,
        p_freelancer_id: chosen.freelancer_id,
        p_proposal_id: chosen.id,
        p_amount: Number(chosen.proposed_rate),
        p_client_id: accounts[p.client].id,
      });
      contractId = Array.isArray(contract) ? contract[0] : contract;
      contractAmount = Number(chosen.proposed_rate);

      if (p.flow === 'released' || p.flow === 'in_progress') {
        await rpc(sessions[p.client].access_token, 'fund_escrow_from_wallet', { p_contract_id: contractId });
        const freelancerEmail = Object.keys(accounts).find((e) => accounts[e].id === chosen.freelancer_id);
        await rpc(sessions[freelancerEmail].access_token, 'mark_freelancer_started', { p_contract_id: contractId }).catch(() => {});
      }
      if (p.flow === 'released') {
        const freelancerEmail = Object.keys(accounts).find((e) => accounts[e].id === chosen.freelancer_id);
        await rpc(sessions[freelancerEmail].access_token, 'mark_contract_delivered', { p_contract_id: contractId }).catch(() => {});
        await rpc(sessions[p.client].access_token, 'release_escrow', {
          p_contract_id: contractId,
          p_client_id: accounts[p.client].id,
        });
      }
    }

    // Real server-side matching run for this brief.
    let matches = [];
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/ai-matching`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessions[p.client].access_token}`, apikey: ANON, 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: projectId }),
      });
      await res.text();
      matches = await I.adminRows(
        `/rest/v1/ai_matches?select=match_score,freelancer_id&project_id=eq.${projectId}&order=match_score.desc&limit=5`,
      );
    } catch { /* matching is best-effort for the deck */ }

    out.projects.push({
      key: p.key,
      projectId,
      title: p.title,
      budget: p.budget,
      contractId,
      contractAmount,
      flow: p.flow,
      proposals: proposals.length,
      matchScores: matches.map((m) => m.match_score),
      matchesFor: matches.length,
    });
  }

  out.accounts = Object.fromEntries(Object.entries(accounts).map(([e, a]) => [e, { id: a.id, role: a.role }]));
  const dir = path.join(ROOT, 'artifacts', 'pitch-deck');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(out, null, 2));
  return out;
}

module.exports = { seed, EMAILS, CLIENTS, FREELANCERS, PROJECTS, DOMAIN, PREFIX };

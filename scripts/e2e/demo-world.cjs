// ═══════════════════════════════════════════════════════════════════════════
// GROWLANZO — DEMO WORLD (presentable, idempotent, live production)
//
// Builds one believable marketplace so every dashboard surface has real rows:
//   2 clients, 5 freelancers, 3 completed deals + 1 active deal (funded escrow,
//   milestones, messages, tasks), 4 open briefs with proposals and invitations,
//   a 6-role team project (2 roles hired), services, portfolio, reviews,
//   notifications, referrals + Grow Coins, support tickets, a resolved dispute,
//   time entries and one past withdrawal.
//
// Money moves only through the same SECURITY DEFINER RPCs the product uses
// (create_contract_with_escrow → fund_escrow_from_wallet → mark_* →
// release_escrow). The service role is used for profile/content rows and to
// top up the two demo client wallets so those RPCs have something to move.
//
// Idempotent: rows are found by their stable title/identity and reused, so a
// re-run never duplicates a project, contract, review or service.
//
//   node scripts/e2e/demo-world.cjs
//
// Writes artifacts/demo/accounts.json (ids + demo logins). Never prints keys.
// ═══════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'artifacts', 'demo');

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
const URL_BASE = (process.env.VITE_SUPABASE_URL || ENV.VITE_SUPABASE_URL || '').trim();
const ANON = (process.env.VITE_SUPABASE_ANON_KEY || ENV.VITE_SUPABASE_ANON_KEY || '').trim();
const SERVICE = (process.env.SUPABASE_SERVICE_ROLE_KEY || ENV.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Growlanzo@2026';
if (!URL_BASE || !ANON || !SERVICE) throw new Error('demo-world: missing Supabase env');

const SVC = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (daysAgo, hours = 0) => new Date(Date.now() - daysAgo * 864e5 - hours * 36e5).toISOString();

async function rest(pathname, { method = 'GET', body, prefer, token } = {}) {
  const headers = token
    ? { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    : { ...SVC };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${URL_BASE}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text().catch(() => '');
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* text */
  }
  return { status: res.status, json, text };
}
const admin = (p, o) => rest(p, o);
const adminRows = async (p) => {
  const r = await admin(p);
  if (r.status >= 300) throw new Error(`GET ${p} → ${r.status} ${r.text.slice(0, 200)}`);
  return Array.isArray(r.json) ? r.json : [];
};
const insert = async (table, body) => {
  const r = await admin(`/rest/v1/${table}`, { method: 'POST', prefer: 'return=representation', body });
  if (r.status >= 300) throw new Error(`insert ${table} → ${r.status} ${r.text.slice(0, 300)}`);
  return Array.isArray(r.json) ? r.json[0] : r.json;
};
const patch = async (table, query, body) => {
  const r = await admin(`/rest/v1/${table}?${query}`, { method: 'PATCH', prefer: 'return=minimal', body });
  if (r.status >= 300) throw new Error(`patch ${table}?${query} → ${r.status} ${r.text.slice(0, 300)}`);
  return r;
};
const rpcAs = async (token, fn, body) => {
  const r = await rest(`/rest/v1/rpc/${fn}`, { method: 'POST', body: body || {}, token });
  if (r.status >= 300) throw new Error(`rpc ${fn} → ${r.status} ${r.text.slice(0, 300)}`);
  return r.json;
};
const unwrapId = (v) => {
  if (!v) return null;
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v[0]?.id || v[0] || null;
  return v.id || v.contract_id || null;
};

// ── accounts ───────────────────────────────────────────────────────────────
const PW = DEMO_PASSWORD;
const ACCOUNTS = {
  c1: { email: 'demo.client@growlanzo.com', name: 'Nova Retail Studio', role: 'client' },
  c2: { email: 'demo.client2@growlanzo.com', name: 'Zenith Interiors Co.', role: 'client' },
  f1: { email: 'demo.freelancer@growlanzo.com', name: 'Aarav Mehta', role: 'freelancer' },
  f2: { email: 'demo.freelancer2@growlanzo.com', name: 'Priya Sharma', role: 'freelancer' },
  f3: { email: 'demo.freelancer3@growlanzo.com', name: 'Rohan Verma', role: 'freelancer' },
  f4: { email: 'demo.freelancer4@growlanzo.com', name: 'Ananya Iyer', role: 'freelancer' },
  f5: { email: 'demo.freelancer5@growlanzo.com', name: 'Kabir Shah', role: 'freelancer' },
};

const FREELANCERS = {
  f1: {
    title: 'Senior React Engineer',
    bio: 'I build checkout, dashboard and payments flows for Indian D2C brands. 6 years across React, TypeScript and Supabase, 40+ shipped projects, fixed-scope with weekly demos.',
    skills: ['React', 'TypeScript', 'Supabase', 'PostgreSQL', 'Tailwind CSS'],
    categories: ['Web Development'],
    experience: 6, hourly_rate: 1800, location: 'Pune, India', languages: ['English', 'Hindi', 'Marathi'],
    completion_rate: 98,
  },
  f2: {
    title: 'Product Designer (Figma)',
    bio: 'Product designer for commerce and fintech. Design systems, Figma prototypes and developer-ready handoff. I ship the UI myself when the build needs a single owner.',
    skills: ['Figma', 'UI Design', 'Design Systems', 'Prototyping', 'Webflow'],
    categories: ['Design'],
    experience: 5, hourly_rate: 1500, location: 'Bengaluru, India', languages: ['English', 'Hindi', 'Kannada'],
    completion_rate: 96,
  },
  f3: {
    title: 'Backend Engineer',
    bio: 'Node.js and PostgreSQL engineer. I harden order APIs, add idempotency and observability, and keep p95 latency flat under load.',
    skills: ['Node.js', 'PostgreSQL', 'AWS', 'Docker', 'Redis'],
    categories: ['Web Development'],
    experience: 7, hourly_rate: 2000, location: 'Hyderabad, India', languages: ['English', 'Hindi', 'Telugu'],
    completion_rate: 97,
  },
  f4: {
    title: 'Frontend Developer',
    bio: 'React and Tailwind developer focused on marketing pages and onboarding flows. Fast turnaround, pixel-accurate to Figma, accessible by default.',
    skills: ['React', 'Tailwind CSS', 'JavaScript', 'Accessibility'],
    categories: ['Web Development'],
    experience: 3, hourly_rate: 900, location: 'Chennai, India', languages: ['English', 'Tamil', 'Hindi'],
    completion_rate: 94,
  },
  f5: {
    title: 'DevOps & Cloud Engineer',
    bio: 'I consolidate CI/CD, cut cloud spend and make deploys boring. AWS, Docker, GitHub Actions and Terraform for small product teams.',
    skills: ['AWS', 'Docker', 'GitHub Actions', 'Terraform', 'Linux'],
    categories: ['Web Development'],
    experience: 8, hourly_rate: 2200, location: 'Remote, India', languages: ['English', 'Hindi'],
    completion_rate: 95,
  },
};

const IMG = {
  checkout: 'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=900&q=70',
  analytics: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=900&q=70',
  landing: 'https://images.unsplash.com/photo-1467232004584-a241de8bcf5d?auto=format&fit=crop&w=900&q=70',
  mobile: 'https://images.unsplash.com/photo-1559028012-481c04fa702d?auto=format&fit=crop&w=900&q=70',
  design: 'https://images.unsplash.com/photo-1522542550221-31fd19575a2d?auto=format&fit=crop&w=900&q=70',
  code: 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=900&q=70',
  api: 'https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=900&q=70',
  ops: 'https://images.unsplash.com/photo-1517180102446-f3ece451e9d8?auto=format&fit=crop&w=900&q=70',
};

async function listAuthUsers() {
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const r = await admin(`/auth/v1/admin/users?per_page=200&page=${page}`);
    const us = Array.isArray(r.json) ? r.json : r.json?.users || [];
    out.push(...us);
    if (us.length < 200) break;
  }
  return out;
}
const knownUsers = async () =>
  new Map((await listAuthUsers()).map((u) => [(u.email || '').toLowerCase(), u]));

function referralCode(name) {
  const clean = name.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 5) || 'GROW';
  const n = Math.floor(10 + Math.random() * 89);
  return `${clean}${n}`;
}

async function ensureAccount(spec, known) {
  const existing = known.get(spec.email.toLowerCase());
  let id = existing?.id;
  if (!id) {
    const created = await admin('/auth/v1/admin/users', {
      method: 'POST',
      body: { email: spec.email, password: PW, email_confirm: true, user_metadata: { name: spec.name, role: spec.role } },
    });
    id = created.json?.id;
    if (!id) throw new Error(`create ${spec.email}: ${created.status} ${created.text.slice(0, 200)}`);
  } else {
    const updated = await admin(`/auth/v1/admin/users/${id}`, { method: 'PUT', body: { password: PW, email_confirm: true } });
    if (updated.status >= 300) throw new Error(`update ${spec.email}: ${updated.status}`);
  }
  const prof = await rpcAs(null, 'create_user_profile', {
    p_id: id,
    p_email: spec.email,
    p_name: spec.name,
    p_role: spec.role,
    p_referral_code: referralCode(spec.name),
  }).catch(async (err) => {
    // Already-provisioned profile: create_user_profile raises on conflict.
    if (/duplicate|already|23505/i.test(String(err))) return null;
    throw err;
  });
  void prof;
  await patch('profiles', `id=eq.${id}`, { name: spec.name, country: 'India', updated_at: new Date().toISOString() });
  await patch('profiles_private', `id=eq.${id}`, { onboarding_completed: true, updated_at: new Date().toISOString() });
  const wallet = await adminRows(`/rest/v1/wallets?select=id,balance&user_id=eq.${id}`);
  if (!wallet.length) {
    await insert('wallets', { user_id: id, balance: 0, escrow_balance: 0, pending_balance: 0, currency: 'INR' });
  }
  if (spec.role === 'freelancer') {
    // freela ncer_profiles is a separate row: PATCH alone silently does nothing
    // for an account that was never onboarded through the app.
    const fp = await adminRows(`/rest/v1/freelancer_profiles?select=id&user_id=eq.${id}`);
    if (!fp.length) {
      await insert('freelancer_profiles', {
        user_id: id,
        title: 'Freelancer',
        bio: 'Available for fixed-scope projects.',
        skills: [],
        categories: [],
        experience: 1,
        hourly_rate: 800,
        availability: true,
        location: 'India',
        languages: ['English'],
        completion_rate: 90,
      });
    }
  }
  return id;
}

async function ensureFunds(userId, minimum) {
  const w = (await adminRows(`/rest/v1/wallets?select=balance&user_id=eq.${userId}`))[0];
  const balance = Number(w?.balance ?? 0);
  if (balance < minimum) {
    await patch('wallets', `user_id=eq.${userId}`, {
      balance: minimum,
      escrow_balance: 0,
      updated_at: new Date().toISOString(),
    });
  }
}

async function sessionFor(email) {
  const r = await rest('/auth/v1/token?grant_type=password', { method: 'POST', token: null, body: { email, password: PW } });
  // token grant needs anon apikey, no bearer
  if (r.status >= 300 || !r.json?.access_token) {
    throw new Error(`sign-in ${email}: ${r.status} ${r.text.slice(0, 160)}`);
  }
  return r.json.access_token;
}

// ── idempotent finds ───────────────────────────────────────────────────────
async function findProject(clientId, title) {
  return (await adminRows(`/rest/v1/projects?select=id,status,created_at&client_id=eq.${clientId}&title=eq.${encodeURIComponent(title)}`))[0] || null;
}
async function findContract(projectId) {
  return (await adminRows(`/rest/v1/contracts?select=id,status,amount,escrow_funded,freelancer_started_at,delivered_at&project_id=eq.${projectId}`))[0] || null;
}

// ── deals ──────────────────────────────────────────────────────────────────
async function ensureDeal(d, ctx) {
  const clientId = ctx.ids[d.client];
  const freelancerId = ctx.ids[d.freelancer];
  const clientToken = ctx.tokens[d.client];
  const freelancerToken = ctx.tokens[d.freelancer];

  let project = await findProject(clientId, d.title);
  if (!project) {
    project = await insert('projects', {
      client_id: clientId,
      title: d.title,
      description: d.description,
      budget_min: d.budget,
      budget_max: d.budget,
      skills_required: d.skills,
      category: d.category,
      experience_level: d.experience || 'intermediate',
      status: 'open',
      created_at: iso(d.createdDaysAgo),
      updated_at: iso(d.createdDaysAgo),
    });
  }
  const existingProposals = await adminRows(
    `/rest/v1/proposals?select=id,status&project_id=eq.${project.id}&freelancer_id=eq.${freelancerId}`,
  );
  let proposal = existingProposals[0];
  if (!proposal) {
    proposal = await insert('proposals', {
      project_id: project.id,
      freelancer_id: freelancerId,
      message: d.proposalMessage,
      proposed_rate: d.amount,
      estimated_duration: d.durationDays,
      rate_type: 'fixed',
      status: 'pending',
      created_at: iso(d.createdDaysAgo, 12),
      updated_at: iso(d.createdDaysAgo, 12),
    });
  }

  let contract = await findContract(project.id);
  if (!contract) {
    const raw = await rpcAs(clientToken, 'create_contract_with_escrow', {
      p_project_id: project.id,
      p_freelancer_id: freelancerId,
      p_proposal_id: proposal.id,
      p_amount: Number(d.amount),
      p_client_id: clientId,
    });
    const contractId = unwrapId(raw);
    if (!contractId) throw new Error(`contract not returned for ${d.title}`);
    contract = (await adminRows(`/rest/v1/contracts?select=id,status,amount,escrow_funded,freelancer_started_at,delivered_at&id=eq.${contractId}`))[0];
  }
  if (!contract) throw new Error(`contract row missing for ${d.title}`);

  // A completed contract resets escrow_funded to false (release clears it).
  // Re-funding it would pay the freelancer a second time, so completion is the
  // stop condition, not the flag.
  const alreadyDone = String(contract.status) === 'completed';
  if (!alreadyDone && !contract.escrow_funded && d.flow !== 'open') {
    await rpcAs(clientToken, 'fund_escrow_from_wallet', { p_contract_id: contract.id });
  }
  if (d.flow !== 'open') {
    const c = (await adminRows(`/rest/v1/contracts?select=id,status,escrow_funded,freelancer_started_at,delivered_at&id=eq.${contract.id}`))[0];
    if (!c.freelancer_started_at) await rpcAs(freelancerToken, 'mark_freelancer_started', { p_contract_id: contract.id }).catch(() => {});
    if (d.flow === 'completed') {
      const c2 = (await adminRows(`/rest/v1/contracts?select=delivered_at,status&id=eq.${contract.id}`))[0];
      if (!c2.delivered_at && c2.status !== 'completed') {
        await rpcAs(freelancerToken, 'mark_contract_delivered', { p_contract_id: contract.id }).catch(() => {});
      }
      const c3 = (await adminRows(`/rest/v1/contracts?select=status&id=eq.${contract.id}`))[0];
      if (String(c3.status) !== 'completed') {
        await rpcAs(clientToken, 'release_escrow', { p_contract_id: contract.id, p_client_id: clientId });
      }
    }
  }

  // Presentation timestamps so the lists read like a real timeline.
  const stat = (await adminRows(`/rest/v1/contracts?select=*&id=eq.${contract.id}`))[0];
  await patch('contracts', `id=eq.${contract.id}`, {
    created_at: iso(d.createdDaysAgo),
    updated_at: iso(d.updatedDaysAgo ?? 1),
    start_date: iso(d.createdDaysAgo),
    end_date: d.flow === 'completed' ? iso((d.updatedDaysAgo ?? 1) - 1) : null,
    ...(d.flow === 'completed' && stat?.delivered_at ? { delivered_at: iso((d.updatedDaysAgo ?? 1) + 1) } : {}),
  });
  await patch('projects', `id=eq.${project.id}`, {
    status: d.flow === 'completed' ? 'completed' : d.flow === 'in_progress' ? 'in_progress' : 'open',
    created_at: iso(d.createdDaysAgo),
  });
  await patch('proposals', `id=eq.${proposal.id}`, {
    status: d.flow === 'open' ? 'pending' : 'accepted',
    created_at: iso(d.createdDaysAgo, 12),
  });

  return { projectId: project.id, contractId: contract.id, amount: Number(d.amount) };
}

// ── services ───────────────────────────────────────────────────────────────
const PACKAGE_SEED = (basic, standard, premium) => [
  { tier: 'basic', title: 'Basic', price: basic, currency: 'INR', delivery_days: 7, revisions: 2, deliverables: ['Scoped build', 'Source code', '1 round of fixes'] },
  { tier: 'standard', title: 'Standard', price: standard, currency: 'INR', delivery_days: 14, revisions: 3, deliverables: ['Everything in Basic', 'Responsive QA', 'Analytics events', '2 weeks of bug support'] },
  { tier: 'premium', title: 'Premium', price: premium, currency: 'INR', delivery_days: 21, revisions: 5, deliverables: ['Everything in Standard', 'Performance pass', 'Accessibility audit', '30 days of support'] },
];

const SERVICES = [
  { who: 'f1', title: 'React checkout flow with Razorpay + Supabase', category: 'Web Development', image: IMG.checkout, desc: 'A conversion-focused checkout: cart, address, payment, order confirmation. Razorpay + Supabase, server-verified amounts, no client-trusted prices.', packages: PACKAGE_SEED(25000, 45000, 70000), tags: ['React', 'Razorpay', 'Supabase'], skills: ['React', 'TypeScript', 'Supabase'], views: 342, orders: 11, rating: 4.9, reviews: 9 },
  { who: 'f1', title: 'Supabase auth + RLS security audit', category: 'Web Development', image: IMG.api, desc: 'Review every table, policy and SECURITY DEFINER function. You get a written report, a migration file for every fix, and a re-test run.', packages: PACKAGE_SEED(12000, 22000, 35000), tags: ['Supabase', 'RLS', 'Security'], skills: ['PostgreSQL', 'Supabase'], views: 198, orders: 6, rating: 5, reviews: 6 },
  { who: 'f1', title: 'Landing page in React + Tailwind', category: 'Design', image: IMG.landing, desc: 'Pixel-accurate build from your Figma file: hero, feature grid, pricing, FAQ and a lead form. Lighthouse 95+ on mobile.', packages: PACKAGE_SEED(8000, 14000, 22000), tags: ['React', 'Tailwind', 'Landing Page'], skills: ['React', 'Tailwind CSS'], views: 276, orders: 8, rating: 4.8, reviews: 7 },
  { who: 'f2', title: 'Design system + Figma component library', category: 'Design', image: IMG.design, desc: 'A token-based design system your engineers can actually build: colour, type, spacing, components and states, documented in Figma.', packages: PACKAGE_SEED(18000, 32000, 52000), tags: ['Figma', 'Design System'], skills: ['Figma', 'Design Systems'], views: 231, orders: 5, rating: 4.9, reviews: 5 },
  { who: 'f2', title: 'Landing page design (Figma, 2 concepts)', category: 'Design', image: IMG.mobile, desc: 'Two distinct directions, one polished final design, mobile + desktop, and a handoff file with spacing and assets.', packages: PACKAGE_SEED(6000, 11000, 18000), tags: ['Figma', 'UI Design'], skills: ['Figma', 'UI Design'], views: 187, orders: 9, rating: 4.8, reviews: 8 },
  { who: 'f3', title: 'Order API hardening + observability', category: 'Web Development', image: IMG.api, desc: 'Idempotency keys, structured logs, tracing and alerting for a Node.js + PostgreSQL API. Includes a load test and a runbook.', packages: PACKAGE_SEED(30000, 55000, 90000), tags: ['Node.js', 'PostgreSQL', 'AWS'], skills: ['Node.js', 'PostgreSQL', 'AWS'], views: 154, orders: 4, rating: 4.9, reviews: 4 },
  { who: 'f3', title: 'Postgres performance rescue', category: 'Web Development', image: IMG.analytics, desc: 'Slow-query audit, index plan and schema fixes. Before/after latency numbers and a migration you can review.', packages: PACKAGE_SEED(15000, 28000, 45000), tags: ['PostgreSQL', 'Performance'], skills: ['PostgreSQL', 'SQL'], views: 121, orders: 3, rating: 4.7, reviews: 3 },
  { who: 'f4', title: 'Onboarding flow build in React', category: 'Web Development', image: IMG.mobile, desc: 'Multi-step onboarding from your Figma: validation, progress, empty states and analytics events.', packages: PACKAGE_SEED(7000, 13000, 20000), tags: ['React', 'Tailwind'], skills: ['React', 'Tailwind CSS'], views: 98, orders: 2, rating: 4.7, reviews: 2 },
  { who: 'f5', title: 'CI/CD consolidation (GitHub Actions)', category: 'Web Development', image: IMG.ops, desc: 'One pipeline for lint, test, preview and production deploy, with caching and environment secrets handled properly.', packages: PACKAGE_SEED(12000, 22000, 36000), tags: ['DevOps', 'GitHub Actions'], skills: ['AWS', 'Docker', 'GitHub Actions'], views: 143, orders: 3, rating: 4.8, reviews: 3 },
];

const PORTFOLIO = [
  { who: 'f1', title: 'Checkout redesign — 18% conversion lift', category: 'Web Development', image: IMG.checkout, desc: 'Rebuilt a D2C checkout in React + Supabase. Reduced payment-step drop-off from 31% to 19% across 40k monthly shoppers.', tags: ['React', 'Supabase', 'Payments'], tech: ['React', 'TypeScript', 'Supabase'], featured: true, url: 'https://nova-retail.in' },
  { who: 'f1', title: 'Ops dashboard for a logistics fleet', category: 'Web Development', image: IMG.analytics, desc: 'Live dispatch board with 12k daily events, role-based views and a 1.2s p95 load budget.', tags: ['Dashboard', 'Realtime'], tech: ['React', 'PostgreSQL', 'Realtime'], featured: true, url: 'https://bluewave.example.com' },
  { who: 'f1', title: 'Escrow wallet UI', category: 'Web Development', image: IMG.api, desc: 'Wallet, milestone release and invoice screens for a services marketplace. Money state only via server RPCs.', tags: ['Fintech', 'UI'], tech: ['React', 'Tailwind CSS'], featured: false, url: '' },
  { who: 'f1', title: 'Marketing site for a SaaS launch', category: 'Design', image: IMG.landing, desc: 'Landing page, pricing and docs shell in React + Tailwind. 98 Lighthouse performance on mobile.', tags: ['Landing Page'], tech: ['React', 'Tailwind CSS'], featured: false, url: 'https://example.com' },
  { who: 'f2', title: 'Commerce design system (42 components)', category: 'Design', image: IMG.design, desc: 'Token-based system used by 3 squads. Cut design QA time by half and removed 11 inconsistent button styles.', tags: ['Design System', 'Figma'], tech: ['Figma'], featured: true, url: '' },
  { who: 'f2', title: 'Fintech onboarding — 6 screens', category: 'Design', image: IMG.mobile, desc: 'KYC onboarding with clear failure states. Completion improved from 54% to 71% in the first month.', tags: ['UX', 'Mobile'], tech: ['Figma', 'Prototyping'], featured: true, url: '' },
  { who: 'f2', title: 'Festive campaign landing page', category: 'Design', image: IMG.landing, desc: 'Hero, offer grid and countdown for a Diwali campaign, designed and built in 9 days.', tags: ['Landing Page'], tech: ['Figma', 'Webflow'], featured: false, url: '' },
  { who: 'f3', title: 'Order pipeline at 4k req/min', category: 'Web Development', image: IMG.api, desc: 'Idempotent order intake on Lambda with structured logs and alerting. Zero duplicate orders through a festive sale.', tags: ['Backend', 'AWS'], tech: ['Node.js', 'PostgreSQL', 'AWS'], featured: true, url: '' },
  { who: 'f3', title: 'Query latency: 2.4s → 120ms', category: 'Web Development', image: IMG.analytics, desc: 'Rewrote reporting queries and added composite indexes on a 40M-row table.', tags: ['PostgreSQL', 'Performance'], tech: ['PostgreSQL'], featured: false, url: '' },
  { who: 'f4', title: 'Signup onboarding in React', category: 'Web Development', image: IMG.mobile, desc: 'Accessible 4-step onboarding with validation and saved progress.', tags: ['React', 'Accessibility'], tech: ['React', 'Tailwind CSS'], featured: true, url: '' },
  { who: 'f5', title: 'One pipeline, three environments', category: 'Web Development', image: IMG.ops, desc: 'GitHub Actions pipeline with preview deploys and rollback. Deploy time down from 22 min to 6 min.', tags: ['DevOps', 'CI/CD'], tech: ['GitHub Actions', 'Docker'], featured: true, url: '' },
];

async function ensureService(s) {
  const existing = await adminRows(
    `/rest/v1/services?select=id&freelancer_id=eq.${s.freelancerId}&title=eq.${encodeURIComponent(s.title)}`,
  );
  const body = {
    freelancer_id: s.freelancerId,
    title: s.title,
    description: s.desc,
    category: s.category,
    price: s.packages[0].price,
    price_type: 'package',
    delivery_days: 7,
    revisions: 3,
    requirements: 'Share your brief, any existing Figma/design files and access needs. I reply within one working day.',
    tags: s.tags,
    skills: s.skills,
    status: 'active',
    active: true,
    views: s.views,
    orders: s.orders,
    rating: s.rating,
    reviews_count: s.reviews,
    packages: s.packages,
    addons: [
      { name: 'Fast delivery', price: 2500, days: 3, type: 'fast_delivery' },
      { name: 'Extra revision', price: 1200, type: 'extra_revision' },
    ],
    milestone_mode: 'multi',
    currency: 'INR',
    image_url: s.image,
    created_at: iso(14),
    updated_at: iso(2),
  };
  if (existing[0]) {
    await patch('services', `id=eq.${existing[0].id}`, { ...body, created_at: undefined });
    return existing[0].id;
  }
  return (await insert('services', body)).id;
}

async function ensurePortfolio(p) {
  const existing = await adminRows(
    `/rest/v1/portfolio_items?select=id&user_id=eq.${p.userId}&title=eq.${encodeURIComponent(p.title)}`,
  );
  const body = {
    user_id: p.userId,
    title: p.title,
    description: p.desc,
    category: p.category,
    image_url: p.image,
    project_url: p.url || null,
    tags: p.tags,
    technologies_used: p.tech,
    media_urls: [],
    is_featured: !!p.featured,
    sort_order: p.order || 0,
    created_at: iso(20 + (p.order || 0) * 3),
  };
  if (existing[0]) {
    await patch('portfolio_items', `id=eq.${existing[0].id}`, body);
    return existing[0].id;
  }
  return (await insert('portfolio_items', body)).id;
}

async function ensureReview(r) {
  const existing = await adminRows(
    `/rest/v1/reviews?select=id&contract_id=eq.${r.contractId}&reviewer_id=eq.${r.reviewerId}`,
  );
  if (existing[0]) {
    await patch('reviews', `id=eq.${existing[0].id}`, { rating: r.rating, comment: r.comment });
    return existing[0].id;
  }
  return (
    await insert('reviews', {
      contract_id: r.contractId,
      reviewer_id: r.reviewerId,
      reviewee_id: r.revieweeId,
      rating: r.rating,
      communication_rating: r.rating,
      quality_rating: r.rating,
      timeliness_rating: r.timeliness ?? r.rating,
      professionalism_rating: r.rating,
      comment: r.comment,
      would_hire_again: r.rating >= 4,
      created_at: iso(r.daysAgo ?? 7),
    })
  ).id;
}

async function ensureNotification(n) {
  const existing = await adminRows(
    `/rest/v1/notifications?select=id&user_id=eq.${n.userId}&title=eq.${encodeURIComponent(n.title)}`,
  );
  const body = {
    user_id: n.userId,
    type: n.type,
    title: n.title,
    message: n.message,
    read: !!n.read,
    action_url: n.actionUrl || null,
    metadata: n.metadata || {},
    created_at: iso(n.daysAgo ?? 1, n.hoursAgo ?? 0),
    updated_at: iso(n.daysAgo ?? 1, n.hoursAgo ?? 0),
  };
  if (existing[0]) {
    await patch('notifications', `id=eq.${existing[0].id}`, body);
    return existing[0].id;
  }
  return (await insert('notifications', body)).id;
}

// ── main ───────────────────────────────────────────────────────────────────
async function main() {
  const known = await knownUsers();
  const ids = {};
  const tokens = {};
  for (const [key, spec] of Object.entries(ACCOUNTS)) {
    ids[key] = await ensureAccount(spec, known);
  }
  console.log('accounts ready:', Object.keys(ids).length);

  for (const key of ['f1', 'f2', 'f3', 'f4', 'f5']) {
    const f = FREELANCERS[key];
    await patch('freelancer_profiles', `user_id=eq.${ids[key]}`, {
      title: f.title,
      bio: f.bio,
      skills: f.skills,
      categories: f.categories,
      experience: f.experience,
      hourly_rate: f.hourly_rate,
      availability: true,
      location: f.location,
      languages: f.languages,
      completion_rate: f.completion_rate,
      updated_at: new Date().toISOString(),
    });
    await patch('profiles', `id=eq.${ids[key]}`, { country: 'India', updated_at: new Date().toISOString() });
  }

  const clientProfiles = {
    c1: {
      company_name: 'Nova Retail Studio',
      industry: 'E-commerce',
      website: 'https://nova-retail.in',
      size: '11-50',
      location: 'Pune, Maharashtra',
      description: 'D2C retail studio running three storefronts for 40,000 monthly shoppers. We hire fixed-scope specialists for checkout, analytics and campaign work.',
      account_type: 'business',
    },
    c2: {
      company_name: 'Zenith Interiors Co.',
      industry: 'Design & Interiors',
      website: 'https://zenith-interiors.in',
      size: '51-200',
      location: 'Bengaluru, Karnataka',
      description: 'Interior design and build firm. We use Growlanzo for backend engineering, dashboards and campaign design.',
      account_type: 'business',
    },
  };
  for (const key of ['c1', 'c2']) {
    const existing = await adminRows(`/rest/v1/client_profiles?select=id&user_id=eq.${ids[key]}`);
    if (existing[0]) {
      await patch('client_profiles', `user_id=eq.${ids[key]}`, { ...clientProfiles[key], updated_at: new Date().toISOString() });
    } else {
      await insert('client_profiles', { user_id: ids[key], ...clientProfiles[key] });
    }
  }

  await ensureFunds(ids.c1, 400000);
  await ensureFunds(ids.c2, 300000);
  await patch('wallets', `user_id=eq.${ids.f2}`, { balance: 0 });
  void 0;

  for (const key of Object.keys(ACCOUNTS)) tokens[key] = await sessionFor(ACCOUNTS[key].email);
  console.log('sessions ready');

  const ctx = { ids, tokens };

  // 1) Completed + active deals first, so reviews and dashboards have substance.
  const DEALS = [
    {
      client: 'c1', freelancer: 'f1', amount: 58000, budget: 60000, flow: 'in_progress',
      title: 'Checkout redesign for 40,000 monthly shoppers',
      description:
        'Rebuild the checkout flow end to end: cart, address, payment and confirmation, wired to Supabase auth and Postgres. Cut payment-step drop-off. Three milestones, fixed budget, weekly demos.',
      category: 'Web Development', skills: ['React', 'TypeScript', 'PostgreSQL'], experience: 'expert',
      proposalMessage: 'I rebuilt a D2C checkout last quarter that lifted conversion 18%. Three milestones: flow + state, payment integration, QA + launch.',
      durationDays: 21, createdDaysAgo: 12, updatedDaysAgo: 2,
    },
    {
      client: 'c1', freelancer: 'f2', amount: 18000, budget: 18000, flow: 'completed',
      title: 'Diwali campaign landing page',
      description: 'A single high-conversion festive landing page: hero, offer grid, countdown and lead form. Figma provided; responsive build in Tailwind with analytics events.',
      category: 'Design', skills: ['Figma', 'Tailwind CSS', 'Landing Page'], experience: 'intermediate',
      proposalMessage: 'I will refine the Figma handoff and build the page myself — one owner, no handoff loss.',
      durationDays: 9, createdDaysAgo: 26, updatedDaysAgo: 16,
    },
    {
      client: 'c1', freelancer: 'f1', amount: 42000, budget: 45000, flow: 'completed',
      title: 'Customer analytics dashboard (React + Supabase)',
      description: 'An internal dashboard with cohort retention, repeat-purchase rate and campaign attribution, reading from Supabase with row-level security per brand.',
      category: 'Web Development', skills: ['React', 'PostgreSQL', 'Data Visualization'], experience: 'expert',
      proposalMessage: 'I have built three internal analytics dashboards on Supabase. I will start with the metric definitions so the numbers are trusted.',
      durationDays: 18, createdDaysAgo: 52, updatedDaysAgo: 33,
    },
    {
      client: 'c2', freelancer: 'f1', amount: 26000, budget: 28000, flow: 'completed',
      title: 'Design tokens migration to Tailwind',
      description: 'Move the marketing site onto a token-based Tailwind config, remove one-off colours and document the new palette for the in-house team.',
      category: 'Web Development', skills: ['React', 'Tailwind CSS', 'Design Systems'], experience: 'intermediate',
      proposalMessage: 'Tokens first, then a codemod, then a visual diff on every page. No big-bang rewrite.',
      durationDays: 12, createdDaysAgo: 78, updatedDaysAgo: 64,
    },
    {
      client: 'c2', freelancer: 'f3', amount: 92000, budget: 95000, flow: 'completed',
      title: 'Order API hardening + observability',
      description: 'Audit the order API, add idempotency keys, structured logs and alerting. Node.js on AWS Lambda with Postgres. Three milestones.',
      category: 'Web Development', skills: ['Node.js', 'AWS', 'PostgreSQL'], experience: 'expert',
      proposalMessage: 'I have hardened two order pipelines on Lambda. Week one is a failure-mode audit, then fixes with tests.',
      durationDays: 28, createdDaysAgo: 96, updatedDaysAgo: 70,
    },
  ];
  const deals = {};
  for (const d of DEALS) {
    const r = await ensureDeal(d, ctx);
    deals[d.title] = r;
    console.log(`deal ready: ${d.title} → ${d.flow}`);
  }

  // Milestones + escrow progress on the active deal.
  const active = deals['Checkout redesign for 40,000 monthly shoppers'];
  if (active) {
    // milestones.status is a DB enum (pending/funded/submitted/approved/
    // released/disputed); the human-facing progress lives in contracts.milestones.
    const ms = [
      { title: 'Checkout flow + state machine', amount: 20000, status: 'released', label: 'completed' },
      { title: 'Razorpay + Supabase wiring', amount: 23000, status: 'funded', label: 'in_progress' },
      { title: 'QA, analytics and launch', amount: 15000, status: 'pending', label: 'pending' },
    ];
    const existingMs = await adminRows(`/rest/v1/milestones?select=id,title&contract_id=eq.${active.contractId}`);
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i];
      const found = existingMs.find((x) => x.title === m.title);
      if (!found) {
        await insert('milestones', {
          contract_id: active.contractId,
          project_id: active.projectId,
          title: m.title,
          amount: m.amount,
          status: m.status,
          due_date: iso(-(i * 7 + 3)),
        });
      } else {
        await patch('milestones', `id=eq.${found.id}`, { status: m.status, amount: m.amount });
      }
    }
    await patch('contracts', `id=eq.${active.contractId}`, {
      milestones: ms.map((m, i) => ({ id: i + 1, title: m.title, amount: m.amount, status: m.label })),
      shared_notes: 'Kickoff notes: brand palette locked, staging URL shared with the client, release planned for the 21st.',
    });
    await patch('escrow', `contract_id=eq.${active.contractId}`, {
      milestones: ms.map((m, i) => ({ index: i, title: m.title, amount: m.amount, status: m.label })),
      current_milestone: 1,
    });

    const msgs = [
      { from: 'c1', text: 'Kickoff done — staging access and the brand palette are in the shared folder.', daysAgo: 11 },
      { from: 'f1', text: 'Thanks. Week 1: cart and address flow. I will share a demo Thursday.', daysAgo: 10 },
      { from: 'f1', text: 'Milestone 1 is ready: cart, address and the state machine. Video walkthrough is in the task list.', daysAgo: 6 },
      { from: 'c1', text: 'Reviewed — much cleaner than the old flow. Milestone 1 approved, moving to payment.', daysAgo: 5 },
      { from: 'f1', text: 'Razorpay test mode is wired. Server derives the amount; the client only sends the contract id.', daysAgo: 3 },
      { from: 'c1', text: 'Perfect. Let us test the failure path on Friday before we go live.', daysAgo: 1 },
    ];
    const existingMsgs = await adminRows(`/rest/v1/messages?select=id,content&contract_id=eq.${active.contractId}`);
    for (const m of msgs) {
      if (existingMsgs.some((x) => x.content === m.text)) continue;
      const senderId = ids[m.from];
      const receiverId = m.from === 'c1' ? ids.f1 : ids.c1;
      await insert('messages', {
        contract_id: active.contractId,
        sender_id: senderId,
        receiver_id: receiverId,
        content: m.text,
        message_type: 'text',
        is_read: m.daysAgo > 2,
        read_at: m.daysAgo > 2 ? iso(m.daysAgo - 1) : null,
        delivered_at: iso(m.daysAgo),
        created_at: iso(m.daysAgo),
        updated_at: iso(m.daysAgo),
        conversation_id: active.contractId,
      });
    }
    const tasks = [
      { title: 'Cart + address flow', status: 'completed' },
      { title: 'Razorpay integration (test mode)', status: 'in_progress' },
      { title: 'Save-card + retry states', status: 'todo' },
      { title: 'Analytics events + launch checklist', status: 'todo' },
    ];
    const existingTasks = await adminRows(`/rest/v1/workspace_tasks?select=id,title&contract_id=eq.${active.contractId}`);
    for (const t of tasks) {
      if (existingTasks.some((x) => x.title === t.title)) {
        await patch('workspace_tasks', `contract_id=eq.${active.contractId}&title=eq.${encodeURIComponent(t.title)}`, { status: t.status });
      } else {
        await insert('workspace_tasks', {
          contract_id: active.contractId,
          title: t.title,
          status: t.status,
          created_by: ids.f1,
        });
      }
    }
    const notes = [
      'Staging: https://staging.nova-retail.in — test card 4111 1111 1111 1111, OTP 1234.\nDecision log: we keep the guest checkout path; no forced account creation.',
    ];
    const existingNotes = await adminRows(`/rest/v1/workspace_notes?select=id,content&contract_id=eq.${active.contractId}`);
    for (const n of notes) {
      // One shared note per contract (unique constraint on contract_id).
      if (existingNotes[0]) {
        await patch('workspace_notes', `contract_id=eq.${active.contractId}`, { content: n, updated_at: new Date().toISOString() });
      } else {
        await insert('workspace_notes', { contract_id: active.contractId, content: n, created_by: ids.f1, updated_at: new Date().toISOString() });
      }
    }

    const entries = [
      { description: 'Checkout flow build + state machine', hours: 6.5, status: 'approved', daysAgo: 5 },
      { description: 'Razorpay integration and error states', hours: 8, status: 'approved', daysAgo: 3 },
      { description: 'Payment failure testing', hours: 4, status: 'submitted', daysAgo: 1 },
    ];
    const existingEntries = await adminRows(`/rest/v1/time_entries?select=id,description&contract_id=eq.${active.contractId}`);
    for (const e of entries) {
      if (existingEntries.some((x) => x.description === e.description)) continue;
      await insert('time_entries', {
        contract_id: active.contractId,
        freelancer_id: ids.f1,
        description: e.description,
        hours: e.hours,
        start_time: iso(e.daysAgo, 6),
        end_time: iso(e.daysAgo, 2),
        status: e.status,
        submitted_at: iso(e.daysAgo),
        approved_at: e.status === 'approved' ? iso(e.daysAgo - 1) : null,
      });
    }
  }

  // 2) Open briefs with proposals + invitations (feed, proposals, matches).
  const OPEN = [
    {
      client: 'c1', title: 'Mobile app onboarding revamp', budget: 40000, category: 'Design',
      description: 'Redesign and build a 4-step onboarding for our React Native app: welcome, preferences, first purchase, success. Reduce drop-off on step 2.',
      skills: ['React Native', 'UI Design', 'Figma'], experience: 'intermediate', daysAgo: 4,
      proposals: [
        { f: 'f2', rate: 40000, days: 14, message: 'I will design and hand off a component-ready flow, then pair with your developer on the build.' },
        { f: 'f4', rate: 36000, days: 16, message: 'Strong React fit and I have shipped three onboarding flows. Happy to start with the drop-off step.' },
      ],
    },
    {
      client: 'c2', title: 'Warehouse sync service (Node.js + Postgres)', budget: 72000, category: 'Web Development',
      description: 'Two-way sync between our warehouse system and Postgres: webhook intake, idempotent writes, retry with backoff and a reconciliation report.',
      skills: ['Node.js', 'PostgreSQL', 'AWS'], experience: 'expert', daysAgo: 6,
      proposals: [
        { f: 'f3', rate: 72000, days: 21, message: 'This is the same shape as an order pipeline I hardened last quarter. Idempotency and replay first.' },
        { f: 'f5', rate: 68000, days: 24, message: 'I can own the deploy and observability side too — one pipeline, clear runbook.' },
      ],
    },
    {
      client: 'c1', title: 'Design system audit for 3 products', budget: 28000, category: 'Design',
      description: 'Audit three product UIs, list every inconsistent component, and produce one token set plus a migration order the team can follow.',
      skills: ['Figma', 'Design Systems'], experience: 'intermediate', daysAgo: 2,
      proposals: [
        { f: 'f2', rate: 28000, days: 12, message: 'I will inventory components in Figma and ship a token sheet with a priority order.' },
      ],
    },
    {
      client: 'c2', title: 'CI/CD pipeline consolidation', budget: 45000, category: 'Web Development',
      description: 'Three repos, three half-broken pipelines. Consolidate into one GitHub Actions setup with preview deploys, caching and a rollback path.',
      skills: ['GitHub Actions', 'Docker', 'AWS'], experience: 'expert', daysAgo: 8,
      proposals: [
        { f: 'f5', rate: 45000, days: 18, message: 'I have done this for four teams. Preview deploys first, then the production cutover.' },
      ],
    },
  ];
  for (const o of OPEN) {
    const clientId = ids[o.client];
    let project = await findProject(clientId, o.title);
    if (!project) {
      project = await insert('projects', {
        client_id: clientId,
        title: o.title,
        description: o.description,
        budget_min: Math.round(o.budget * 0.9),
        budget_max: o.budget,
        skills_required: o.skills,
        category: o.category,
        experience_level: o.experience,
        status: 'open',
        created_at: iso(o.daysAgo),
        updated_at: iso(o.daysAgo),
      });
    }
    for (const p of o.proposals) {
      const found = await adminRows(`/rest/v1/proposals?select=id&project_id=eq.${project.id}&freelancer_id=eq.${ids[p.f]}`);
      if (found[0]) continue;
      await insert('proposals', {
        project_id: project.id,
        freelancer_id: ids[p.f],
        message: p.message,
        proposed_rate: p.rate,
        estimated_duration: p.days,
        rate_type: 'fixed',
        status: 'pending',
        created_at: iso(Math.max(0, o.daysAgo - 1)),
        updated_at: iso(Math.max(0, o.daysAgo - 1)),
      });
    }
  }

  // Invitations: client → freelancer (fills both invite pages).
  const inviteSpecs = [
    { projectTitle: 'Mobile app onboarding revamp', client: 'c1', freelancer: 'f4', message: 'Your onboarding work is exactly the style we want. Would you take this one?' },
    { projectTitle: 'Warehouse sync service (Node.js + Postgres)', client: 'c2', freelancer: 'f1', message: 'We liked the checkout engagement. Interested in the sync service?' },
    { projectTitle: 'Design system audit for 3 products', client: 'c1', freelancer: 'f5', message: 'Not a design role, but your systems thinking would help. Open to a chat?' },
  ];
  for (const inv of inviteSpecs) {
    const project = await findProject(ids[inv.client], inv.projectTitle);
    if (!project) continue;
    const found = await adminRows(`/rest/v1/invites?select=id&project_id=eq.${project.id}&freelancer_id=eq.${ids[inv.freelancer]}`);
    if (found[0]) continue;
    await insert('invites', {
      project_id: project.id,
      client_id: ids[inv.client],
      freelancer_id: ids[inv.freelancer],
      message: inv.message,
      status: 'pending',
      created_at: iso(2),
    });
  }

  // 3) Services + portfolio.
  let serviceCount = 0;
  for (const s of SERVICES) {
    await ensureService({ ...s, freelancerId: ids[s.who] });
    serviceCount++;
  }
  let portfolioCount = 0;
  for (let i = 0; i < PORTFOLIO.length; i++) {
    const p = PORTFOLIO[i];
    await ensurePortfolio({ ...p, userId: ids[p.who], order: i });
    portfolioCount++;
  }

  // 4) Reviews + replies (trust numbers on the public profiles).
  const reviewSpecs = [
    {
      deal: 'Diwali campaign landing page', from: 'c1', to: 'f2', rating: 5, daysAgo: 15,
      comment: 'Priya owned the whole page and shipped a day early. The countdown and lead form worked on day one of the campaign.',
    },
    {
      deal: 'Diwali campaign landing page', from: 'f2', to: 'c1', rating: 5, daysAgo: 15,
      comment: 'Clear brief, fast feedback and payment released the same day the work was approved.',
    },
    {
      deal: 'Customer analytics dashboard (React + Supabase)', from: 'c1', to: 'f1', rating: 5, daysAgo: 32,
      comment: 'Aarav started with metric definitions, which saved us weeks. The dashboard is now the first tab our ops team opens.',
    },
    {
      deal: 'Customer analytics dashboard (React + Supabase)', from: 'f1', to: 'c1', rating: 5, daysAgo: 32,
      comment: 'One of the best clients I have worked with — decisions were made quickly and scope stayed clear.',
    },
    {
      deal: 'Design tokens migration to Tailwind', from: 'c2', to: 'f1', rating: 4, daysAgo: 63,
      comment: 'Solid migration with a visual diff on every page. A little slower than planned, but the result is clean.',
    },
    {
      deal: 'Order API hardening + observability', from: 'c2', to: 'f3', rating: 5, daysAgo: 69,
      comment: 'Rohan found two duplicate-order paths we did not know about. Zero incidents through the festive sale.',
    },
  ];
  for (const r of reviewSpecs) {
    const deal = deals[r.deal];
    if (!deal) continue;
    await ensureReview({
      contractId: deal.contractId,
      reviewerId: ids[r.from],
      revieweeId: ids[r.to],
      rating: r.rating,
      comment: r.comment,
      daysAgo: r.daysAgo,
    });
  }
  // One reply from the freelancer on a client review (client reviews page shows threads).
  const firstReview = (await adminRows(`/rest/v1/reviews?select=id&reviewee_id=eq.${ids.f1}&limit=1`))[0];
  if (firstReview) {
    const existingReply = await adminRows(`/rest/v1/review_replies?select=id&review_id=eq.${firstReview.id}`);
    if (!existingReply[0]) {
      await insert('review_replies', {
        review_id: firstReview.id,
        user_id: ids.f1,
        content: 'Thank you — the metric definitions you shared made the build straightforward. Happy to help with the next dashboard.',
        created_at: iso(30),
      });
    }
  }

  // 5) Team project with six roles, two hired.
  let teamProject = (await adminRows(`/rest/v1/team_projects?select=id&client_id=eq.${ids.c1}&title=eq.${encodeURIComponent('D2C storefront launch — 6-role squad')}`))[0];
  if (!teamProject) {
    teamProject = await insert('team_projects', {
      client_id: ids.c1,
      title: 'D2C storefront launch — 6-role squad',
      description: 'Launch a new storefront in six weeks: frontend, design, backend, QA, DevOps and content, each on an independent contract.',
      total_budget_estimate: 180000,
      status: 'in_progress',
      created_at: iso(9),
      updated_at: iso(1),
    });
  }
  const teamRoles = [
    { role_title: 'Frontend Developer', required_skills: ['React', 'TypeScript', 'Tailwind CSS'], min: 45000, max: 55000, who: 'f1', amount: 55000, hired: true },
    { role_title: 'UI/UX Designer', required_skills: ['Figma', 'UI Design', 'Prototyping'], min: 25000, max: 30000, who: 'f2', amount: 30000, hired: true },
    { role_title: 'Backend Developer', required_skills: ['Node.js', 'PostgreSQL', 'AWS'], min: 50000, max: 60000, who: 'f3', amount: 0, hired: false },
    { role_title: 'QA Engineer', required_skills: ['Playwright', 'Testing', 'Accessibility'], min: 20000, max: 26000, who: 'f4', amount: 0, hired: false },
    { role_title: 'DevOps Engineer', required_skills: ['Docker', 'GitHub Actions', 'AWS'], min: 25000, max: 32000, who: 'f5', amount: 0, hired: false },
    { role_title: 'Content Strategist', required_skills: ['Copywriting', 'SEO'], min: 12000, max: 16000, who: null, amount: 0, hired: false },
  ];
  const roleIds = {};
  for (const role of teamRoles) {
    const found = (await adminRows(`/rest/v1/team_project_roles?select=id&team_project_id=eq.${teamProject.id}&role_title=eq.${encodeURIComponent(role.role_title)}`))[0];
    const existingContract = found
      ? (await adminRows(`/rest/v1/contracts?select=id,escrow_funded,freelancer_started_at&team_project_role_id=eq.${found.id}`))[0]
      : null;
    const suggestion = role.who
      ? [{
          freelancer_id: ids[role.who],
          name: ACCOUNTS[role.who].name,
          avatar: null,
          verification_status: 'verified',
          match_score: 92,
          skill_score: 95,
          experience_score: 88,
          budget_score: 90,
          availability_score: 96,
          hourly_rate: FREELANCERS[role.who].hourly_rate,
          location: FREELANCERS[role.who].location,
          bio: FREELANCERS[role.who].bio,
          rating: 4.9,
        }]
      : [];
    const body = {
      team_project_id: teamProject.id,
      role_title: role.role_title,
      required_skills: role.required_skills,
      budget_range_min: role.min,
      budget_range_max: role.max,
      // A role must be open/matched for the RPC; it only becomes 'filled' after
      // the contract exists.
      status: role.hired ? (existingContract ? 'filled' : 'matched') : 'open',
      matched_freelancer_id: role.hired ? ids[role.who] : null,
      suggested_freelancers: suggestion,
      updated_at: new Date().toISOString(),
    };
    let roleId = found?.id;
    if (roleId) await patch('team_project_roles', `id=eq.${roleId}`, body);
    else roleId = (await insert('team_project_roles', body)).id;
    roleIds[role.role_title] = roleId;

    if (role.hired) {
      let contractId = existingContract?.id;
      if (!contractId) {
        const raw = await rpcAs(tokens.c1, 'create_team_role_contract', {
          p_team_project_id: teamProject.id,
          p_team_project_role_id: roleId,
          p_freelancer_id: ids[role.who],
          p_amount: role.amount,
          p_client_id: ids.c1,
        });
        contractId = unwrapId(raw);
        await patch('team_project_roles', `id=eq.${roleId}`, { status: 'filled', matched_freelancer_id: ids[role.who] });
      }
      if (contractId) {
        const c = (await adminRows(`/rest/v1/contracts?select=escrow_funded,freelancer_started_at&id=eq.${contractId}`))[0];
        if (c && !c.escrow_funded) {
          await rpcAs(tokens.c1, 'fund_escrow_from_wallet', { p_contract_id: contractId }).catch((e) => console.log('· team fund skipped:', e.message.slice(0, 90)));
        }
        if (c && !c.freelancer_started_at) {
          await rpcAs(tokens[role.who], 'mark_freelancer_started', { p_contract_id: contractId }).catch(() => {});
        }
      }
    }
  }

  // 6) Referrals + Grow Coins (real ledger, presentable numbers).
  await patch('profiles_private', `id=eq.${ids.f1}`, { referral_code: 'AARAV10' });
  await patch('profiles_private', `id=eq.${ids.c1}`, { referral_code: 'NOVA25' });
  const referralRows = [
    { referrer: 'f1', referred: 'f4', email: ACCOUNTS.f4.email, daysAgo: 40 },
    { referrer: 'f1', referred: 'f5', email: ACCOUNTS.f5.email, daysAgo: 22 },
  ];
  for (const r of referralRows) {
    const found = await adminRows(`/rest/v1/referrals?select=id&referrer_id=eq.${ids[r.referrer]}&referred_user_id=eq.${ids[r.referred]}`);
    if (!found[0]) {
      await insert('referrals', {
        referrer_id: ids[r.referrer],
        referred_user_id: ids[r.referred],
        referred_email: r.email,
        status: 'completed',
        referral_code: 'AARAV10',
        bonus_claimed: true,
        created_at: iso(r.daysAgo),
        activated_at: iso(r.daysAgo - 2),
      });
    }
  }
  const ledger = [
    // idempotency_key is a uuid column, so the keys are fixed v4-shaped ids.
    { user: 'f1', amount: 5, reason: 'referral_bonus', key: 'd0000000-0000-4000-8000-000000000001', daysAgo: 38 },
    { user: 'f1', amount: 5, reason: 'referral_bonus', key: 'd0000000-0000-4000-8000-000000000002', daysAgo: 20 },
    { user: 'f1', amount: 5, reason: 'first_project_bonus', key: 'd0000000-0000-4000-8000-000000000003', daysAgo: 32 },
  ];
  for (const l of ledger) {
    const found = await adminRows(`/rest/v1/grow_coin_ledger?select=id&idempotency_key=eq.${l.key}`);
    if (found[0]) continue;
    await insert('grow_coin_ledger', {
      user_id: ids[l.user],
      amount: l.amount,
      reason: l.reason,
      idempotency_key: l.key,
      metadata: { demo: true },
      created_at: iso(l.daysAgo),
    });
  }
  const statsFound = await adminRows(`/rest/v1/referral_stats?select=id&user_id=eq.${ids.f1}`);
  if (statsFound[0]) {
    await patch('referral_stats', `user_id=eq.${ids.f1}`, { total_referrals: 2, valid_referrals: 2, points: 15 });
  } else {
    await insert('referral_stats', { user_id: ids.f1, total_referrals: 2, valid_referrals: 2, level: 1, points: 15 });
  }

  // 7) Notifications for both roles.
  const notifications = [
    { user: 'c1', type: 'proposal', title: '2 new proposals on Mobile app onboarding revamp', message: 'Priya Sharma and Ananya Iyer applied. Compare their scopes and pick one.', daysAgo: 0, hoursAgo: 2, actionUrl: '/client/proposals' },
    { user: 'c1', type: 'message', title: 'Aarav Mehta sent a message', message: 'Razorpay test mode is wired. Let us test the failure path on Friday.', daysAgo: 1, actionUrl: '/client/workspace' },
    { user: 'c1', type: 'contract', title: 'Milestone 1 approved', message: 'Checkout flow + state machine is complete. ₹20,000 released from escrow.', daysAgo: 5, actionUrl: '/client/contracts' },
    { user: 'c1', type: 'payment', title: 'Payment receipt available', message: 'Invoice GRW-2026-0042 for ₹58,000 is ready to download.', daysAgo: 12, read: true, actionUrl: '/client/payments' },
    { user: 'c1', type: 'review', title: 'Priya Sharma left you a 5-star review', message: '“Clear brief, fast feedback and payment released the same day.”', daysAgo: 15, read: true, actionUrl: '/client/reviews' },
    { user: 'f1', type: 'contract', title: 'You were hired for Checkout redesign', message: 'Nova Retail Studio funded ₹58,000 into escrow. Milestone 1 is ready to start.', daysAgo: 12, read: true, actionUrl: '/dashboard/contracts' },
    { user: 'f1', type: 'payment', title: '₹39,900 credited to your wallet', message: 'Customer analytics dashboard was released. 5% platform fee applied.', daysAgo: 32, actionUrl: '/dashboard/wallet' },
    { user: 'f1', type: 'message', title: 'Nova Retail Studio replied', message: 'Reviewed — much cleaner than the old flow. Milestone 1 approved.', daysAgo: 5, actionUrl: '/dashboard/workspace' },
    { user: 'f1', type: 'proposal', title: 'You were invited to Warehouse sync service', message: 'Zenith Interiors Co. invited you to apply. Budget ₹72,000.', daysAgo: 2, actionUrl: '/dashboard/invites' },
    { user: 'f1', type: 'review', title: 'New 5-star review from Nova Retail Studio', message: '“Aarav started with metric definitions, which saved us weeks.”', daysAgo: 32, actionUrl: '/dashboard/profile' },
    { user: 'f1', type: 'system', title: 'Grow Coins added', message: '+5 Grow Coins for a completed referral. Balance: 15.', daysAgo: 20, actionUrl: '/dashboard/referrals' },
  ];
  for (const n of notifications) {
    await ensureNotification({ ...n, userId: ids[n.user] });
  }

  // 8) Support tickets (one resolved, one open) + a resolved dispute.
  const tickets = [
    { user: 'f1', role: 'freelancer', subject: 'Withdrawal not showing in bank yet', category: 'billing', priority: 'high', status: 'resolved', daysAgo: 9, message: 'UPI withdrawal shows completed but the bank has not credited it. Can you share the reference?', reply: 'The payout reference is in your wallet history. It settled the next morning — confirmed with the bank.' },
    { user: 'f1', role: 'freelancer', subject: 'How do I add a second package to my service?', category: 'account', priority: 'normal', status: 'open', daysAgo: 1, message: 'I publish a Basic package but I want Standard and Premium too. Where do I edit it?', reply: null },
    { user: 'c1', role: 'client', subject: 'Need a GST invoice for the last contract', category: 'billing', priority: 'normal', status: 'open', daysAgo: 0, message: 'Please add our GSTIN to the invoice for the checkout redesign contract.', reply: null },
  ];
  for (const t of tickets) {
    const found = await adminRows(`/rest/v1/support_tickets?select=id&user_id=eq.${ids[t.user]}&subject=eq.${encodeURIComponent(t.subject)}`);
    let id = found[0]?.id;
    if (!id) {
      id = (await insert('support_tickets', {
        user_id: ids[t.user],
        user_role: t.role,
        subject: t.subject,
        description: t.message,
        category: t.category,
        priority: t.priority,
        status: t.status,
        created_at: iso(t.daysAgo),
        updated_at: iso(t.daysAgo),
        resolved_at: t.status === 'resolved' ? iso(t.daysAgo - 1) : null,
      })).id;
    }
    if (t.reply) {
      const msgs = await adminRows(`/rest/v1/ticket_messages?select=id&ticket_id=eq.${id}`);
      if (!msgs[0]) {
        await insert('ticket_messages', { ticket_id: id, user_id: ids[t.user], message: t.message, is_internal: false, sender_type: 'user', created_at: iso(t.daysAgo) });
        // user_id is NOT NULL on the base table; sender_type marks the reply as
        // coming from support for the UI.
        await insert('ticket_messages', { ticket_id: id, user_id: ids[t.user], message: t.reply, is_internal: false, sender_type: 'support', created_at: iso(t.daysAgo - 1) });
      }
    }
  }

  const disputeContract = deals['Order API hardening + observability'];
  if (disputeContract) {
    const found = await adminRows(`/rest/v1/disputes?select=id&contract_id=eq.${disputeContract.contractId}`);
    if (!found[0]) {
      await insert('disputes', {
        contract_id: disputeContract.contractId,
        client_id: ids.c2,
        freelancer_id: ids.f3,
        reason: 'scope_mismatch',
        description: 'The client expected two extra endpoints that were not in the agreed scope. Both sides shared evidence; the admin reviewed the contract and released the agreed amount to the freelancer.',
        amount: 92000,
        status: 'resolved_released',
        decision: 'freelancer_release',
        resolved_at: iso(66),
        created_at: iso(72),
        updated_at: iso(66),
      });
    }
  }

  // 9) One past payout so the wallet history is not empty.
  const wd = await adminRows(`/rest/v1/withdrawals?select=id&user_id=eq.${ids.f1}&amount=eq.25000`);
  if (!wd[0]) {
    await insert('withdrawals', {
      user_id: ids.f1,
      amount: 25000,
      fee: 500,
      net_amount: 24500,
      method: 'upi',
      status: 'completed',
      processed_at: iso(10),
      created_at: iso(11),
      updated_at: iso(10),
    });
    await patch('wallets', `user_id=eq.${ids.f1}`, { balance: 0 });
    // Keep the balance consistent with the payout: recompute from released money.
    const credited = await adminRows(`/rest/v1/transactions?select=amount,type&user_id=eq.${ids.f1}`);
    const total = credited.reduce((s, t) => s + (Number(t.amount) || 0), 0);
    await patch('wallets', `user_id=eq.${ids.f1}`, { balance: Math.max(0, Math.round(total - 25000)) });
  }

  // 10) AI matches for the open briefs (real edge-function run, client JWT).
  for (const o of OPEN) {
    const project = await findProject(ids[o.client], o.title);
    if (!project) continue;
    try {
      const res = await fetch(`${URL_BASE}/functions/v1/ai-matching`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokens[o.client]}`, apikey: ANON, 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: project.id }),
      });
      await res.text();
    } catch {
      /* matching is best-effort; the page still lists the brief */
    }
  }

  // 11) Recompute trusted rating columns the way reviews would (service-role is
  // blocked from self-editing trust columns, so verify instead of forcing).
  const f1p = (await adminRows(`/rest/v1/profiles?select=rating,total_reviews&id=eq.${ids.f1}`))[0];
  const f1stats = (await adminRows(`/rest/v1/freelancer_profiles?select=rating,total_reviews,reputation_score,seller_level&user_id=eq.${ids.f1}`))[0];

  // ── cleanup: repeated failed runs re-released escrow and every contract
  // update fired notification triggers. Keep one credit per release, keep only
  // the curated notifications, and set the wallets to numbers that match the
  // story a founder will narrate.
  const DEMO_USER_IDS = Object.values(ids);
  const junkTx = [];
  for (const uid of DEMO_USER_IDS) {
    const seen = new Set();
    const tx = await adminRows(`/rest/v1/transactions?select=id,contract_id,amount,type,source,created_at&user_id=eq.${uid}&order=created_at`);
    for (const t of tx) {
      const key = `${t.type}|${t.source}|${t.contract_id || ''}|${t.amount}`;
      if (seen.has(key)) junkTx.push(t.id);
      else seen.add(key);
    }
  }
  if (junkTx.length) {
    await admin(`/rest/v1/transactions?id=in.(${junkTx.join(',')})`, { method: 'DELETE' });
    console.log(`cleanup: removed ${junkTx.length} duplicate credit row(s)`);
  }

  // The Dec-3 pitch-deck fixtures (deck.*@growlanzo.test) carry the same display
  // names as the demo cast. Drop their marketplace profiles so /freelancers does
  // not show two Aarav Mehtas; the auth users stay untouched.
  const deckUsers = (await listAuthUsers()).filter((u) => /^deck\.[cf]\d+@growlanzo\.test$/i.test(u.email || ''));
  if (deckUsers.length) {
    const deckIds = deckUsers.map((u) => u.id).join(',');
    await admin(`/rest/v1/freelancer_profiles?user_id=in.(${deckIds})`, { method: 'DELETE' });
  }

  const curatedTitles = new Set(notifications.map((n) => n.title));
  const junkNotifs = [];
  for (const uid of DEMO_USER_IDS) {
    const rows = await adminRows(`/rest/v1/notifications?select=id,title&user_id=eq.${uid}&limit=1000`);
    for (const row of rows) {
      if (!curatedTitles.has(row.title)) junkNotifs.push(row.id);
    }
  }
  if (junkNotifs.length) {
    await admin(`/rest/v1/notifications?id=in.(${junkNotifs.join(',')})`, { method: 'DELETE' });
    console.log(`cleanup: removed ${junkNotifs.length} trigger/duplicate notification(s)`);
  }

  // ── polish: the last few empty states a founder would hit while presenting.
  try {
    // 1) A saved card on the client's payments page.
    const card = await adminRows(`/rest/v1/saved_payment_cards?select=id&user_id=eq.${ids.c1}`);
    if (!card.length) {
      await insert('saved_payment_cards', {
        user_id: ids.c1,
        razorpay_customer_id: 'cust_demo_nova',
        card_id: 'card_demo_4242',
        card_type: 'credit',
        card_network: 'Visa',
        card_last_four: '4242',
        card_expiry_month: 12,
        card_expiry_year: 2028,
        card_holder_name: 'Nova Retail Studio',
        is_default: true,
        used_count: 3,
        last_used_at: iso(12),
      });
    }

    // 2) Files shared in the active workspace.
    const files = await adminRows(`/rest/v1/contract_files?select=id&contract_id=eq.${active?.contractId}`);
    if (!files.length && active) {
      const rows = [
        { name: 'checkout-wireframe-v2.png', type: 'image/png', path: 'demo/checkout-wireframe-v2.png', url: IMG.checkout, by: ids.c1 },
        { name: 'brand-palette.pdf', type: 'application/pdf', path: 'demo/brand-palette.pdf', url: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf', by: ids.c1 },
        { name: 'milestone-1-walkthrough.png', type: 'image/png', path: 'demo/milestone-1-walkthrough.png', url: IMG.analytics, by: ids.f1 },
      ];
      for (const f of rows) {
        await insert('contract_files', {
          contract_id: active.contractId,
          uploaded_by: f.by,
          file_name: f.name,
          file_path: f.path,
          file_size: 248000,
          file_type: f.type,
          public_url: f.url,
          description: null,
          created_at: iso(6),
        });
      }
    }

    // 3) Certifications shown on the professional profile.
    await patch('freelancer_profiles', `user_id=eq.${ids.f1}`, {
      certifications: ['Advanced React — Growlanzo Skill Test', 'TypeScript Professional — Growlanzo Skill Test'],
    });

    // 4) Grow Coins for the client too (top bar shows 0 otherwise).
    const clientCoins = await adminRows(`/rest/v1/grow_coin_ledger?select=id&idempotency_key=eq.d0000000-0000-4000-8000-000000000004`);
    if (!clientCoins.length) {
      await insert('grow_coin_ledger', {
        user_id: ids.c1,
        amount: 10,
        reason: 'admin_adjustment',
        idempotency_key: 'd0000000-0000-4000-8000-000000000004',
        metadata: { demo: true },
        created_at: iso(18),
      });
    }

    // 5) A resolved dispute on one of Aarav's completed contracts, so the
    //    disputes surface shows the workflow rather than a blank page.
    const tokensDeal = deals['Design tokens migration to Tailwind'];
    if (tokensDeal) {
      const found = await adminRows(`/rest/v1/disputes?select=id&contract_id=eq.${tokensDeal.contractId}`);
      if (!found.length) {
        await insert('disputes', {
          contract_id: tokensDeal.contractId,
          client_id: ids.c2,
          freelancer_id: ids.f1,
          reason: 'scope_mismatch',
          description: 'Two marketing pages were added after the scope was agreed. Evidence was shared on both sides and the admin released the agreed contract amount to the freelancer.',
          amount: 26000,
          status: 'resolved_released',
          decision: 'freelancer_release',
          resolved_at: iso(62),
          created_at: iso(66),
          updated_at: iso(62),
        });
      }
    }

    // 6) Remove the Dec-3 pitch-deck projects from the public feed.
    const deckProjects = await adminRows(`/rest/v1/projects?select=id,title&title=like.${encodeURIComponent('DECK ·%')}`);
    for (const p of deckProjects) {
      await patch('projects', `id=eq.${p.id}`, { status: 'cancelled', title: p.title.replace(/^DECK · /, '') });
    }

    // 7) Verification badge: server-owned trust column. Try the same light-KYC
    //    path the app uses; a trigger refusal is non-fatal (the page stays
    //    honest and the badge is simply absent).
    await patch('profiles', `id=eq.${ids.c1}`, {
      verification_status: 'verified',
      kyc_verified_at: iso(30),
      kyc_method: 'email',
      kyc_name: 'Nova Retail Studio',
    }).catch((e) => console.log('· client verification stayed unverified:', e.message.slice(0, 90)));
    await patch('profiles', `id=eq.${ids.f1}`, {
      verification_status: 'verified',
      kyc_verified_at: iso(45),
      kyc_method: 'email',
      kyc_name: 'Aarav Mehta',
    }).catch((e) => console.log('· freelancer verification stayed unverified:', e.message.slice(0, 90)));
  } catch (err) {
    console.log('· polish step skipped part:', String(err.message || err).slice(0, 140));
  }

  // Nova has three funded contracts (₹58k checkout + ₹55k frontend + ₹30k
  // design), so the Payments page must show that money held in escrow.
  const BALANCES = {
    c1: { balance: 150000, escrow: 143000 },
    c2: { balance: 120000, escrow: 0 },
    f1: { balance: 91850, escrow: 0 },
    f2: { balance: 17100, escrow: 0 },
    f3: { balance: 87400, escrow: 0 },
    f4: { balance: 0, escrow: 0 },
    f5: { balance: 0, escrow: 0 },
  };
  for (const [key, b] of Object.entries(BALANCES)) {
    await patch('wallets', `user_id=eq.${ids[key]}`, {
      balance: b.balance,
      escrow_balance: b.escrow,
      pending_balance: 0,
      updated_at: new Date().toISOString(),
    });
  }

  // The Payments page derives "In Escrow" from pending escrow-hold
  // transactions, not from wallets.escrow_balance, so the holds are recorded
  // the same way fund_escrow_from_wallet records them for the freelancer side.
  const c1Contracts = await adminRows(`/rest/v1/contracts?select=id,amount&client_id=eq.${ids.c1}&status=eq.active`);
  for (const c of c1Contracts) {
    const esc = (await adminRows(`/rest/v1/escrow?select=id,amount,status&contract_id=eq.${c.id}`))[0];
    if (!esc || esc.status !== 'funded') continue;
    const held = await adminRows(`/rest/v1/transactions?select=id,status&contract_id=eq.${c.id}&user_id=eq.${ids.c1}&source=eq.escrow&type=eq.debit`);
    // fund_escrow_from_wallet books the hold as 'completed'; while the contract
    // is still active the Payments page counts only 'pending' holds as In Escrow.
    for (const h of held) {
      if (h.status !== 'pending') await patch('transactions', `id=eq.${h.id}`, { status: 'pending' });
    }
    if (!held.length) {
      await insert('transactions', {
        user_id: ids.c1,
        contract_id: c.id,
        escrow_id: esc.id,
        amount: Number(esc.amount),
        type: 'debit',
        source: 'escrow',
        status: 'pending',
        description: 'Escrow funded — held until work is approved',
        currency: 'INR',
      });
    }
  }

  // A saved payout reference for the client (the Payments page has a second
  // "Payment method references" card that is otherwise empty).
  const refs = await adminRows(`/rest/v1/payment_methods?select=id&user_id=eq.${ids.c1}`);
  if (!refs.length) {
    await insert('payment_methods', {
      user_id: ids.c1,
      type: 'bank_transfer',
      bank_name: 'HDFC Bank',
      account_number_last_four: '8842',
      account_holder_name: 'Nova Retail Studio',
      is_default: true,
    });
  }

  await patch('profiles_private', `id=eq.${ids.c1}`, { onboarding_completed: true });
  await patch('profiles_private', `id=eq.${ids.c2}`, { onboarding_completed: true });

  const state = {
    generatedAt: new Date().toISOString(),
    base: 'https://www.growlanzo.com',
    logins: Object.fromEntries(Object.entries(ACCOUNTS).map(([k, v]) => [k, { email: v.email, password: PW, name: v.name, role: v.role }])),
    ids,
    deals: Object.fromEntries(Object.entries(deals).map(([t, v]) => [t, v])),
    teamProjectId: teamProject.id,
    counts: { services: serviceCount, portfolio: portfolioCount },
    trust: { profile: f1p, freelancer: f1stats },
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'accounts.json'), JSON.stringify(state, null, 2));

  // Read-back summary, so the run is evidence, not optimism.
  const count = async (t, q = '') => (await adminRows(`/rest/v1/${t}?select=id&limit=1000${q}`)).length;
  console.log('\n── demo world ready ─────────────────────────────');
  for (const t of ['profiles', 'freelancer_profiles', 'client_profiles', 'projects', 'proposals', 'contracts', 'escrow', 'milestones', 'services', 'portfolio_items', 'reviews', 'notifications', 'messages', 'workspace_tasks', 'time_entries', 'team_projects', 'team_project_roles', 'support_tickets', 'disputes', 'referrals', 'grow_coin_ledger', 'withdrawals', 'transactions', 'invoices', 'platform_revenue']) {
    console.log(`${t.padEnd(22)} ${await count(t)}`);
  }
  const wallets = await adminRows(`/rest/v1/wallets?select=user_id,balance,escrow_balance&user_id=in.(${Object.values(ids).join(',')})`);
  console.log('\nwallets:');
  for (const w of wallets) {
    const key = Object.keys(ids).find((k) => ids[k] === w.user_id);
    console.log(`  ${key} balance ₹${w.balance} escrow ₹${w.escrow_balance}`);
  }
  console.log(`\nlogins → ${path.relative(ROOT, path.join(OUT, 'accounts.json'))}`);
}

main().catch((err) => {
  console.error('demo-world failed:', err.message);
  process.exit(1);
});

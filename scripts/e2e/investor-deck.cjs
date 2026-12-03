// ═══════════════════════════════════════════════════════════════════════════
// GROWLANZO — INVESTOR PITCH DECK CAPTURE
//
// Drives the REAL production product as a signed-in test client and test
// freelancer (the accounts the live journey suite already created and used),
// on a desktop 1600×900 viewport so every screenshot is exactly 16:9.
//
// Run from a browser session that has `browser` in scope:
//   const D = require('<workspace>/scripts/e2e/investor-deck.cjs');
//   await D.publicShots(browser);      // marketing + catalogue
//   await D.clientShotsA(browser);     // client dashboard → post → AI match
//   await D.clientShotsB(browser);     // proposals → escrow → payments → team
//   await D.freelancerShotsA(browser); // dashboard → feed → proposals
//   await D.freelancerShotsB(browser); // workspace → wallet → referral → notif
//   await D.presentable();             // rename the throwaway profiles
//
// Files land in investor-pitch-deck/screenshots/<NN>-<slug>.png.
// ═══════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const J = require('./both-users-journey.cjs');

// The Playwright runner does not inherit VITE_* vars, and the edge function
// call needs the project URL + anon key, so read the same .env the suite reads.
function readEnv() {
  const out = {};
  const root = path.resolve(__dirname, '..', '..');
  for (const f of ['.env', '.env.local']) {
    try {
      for (const line of fs.readFileSync(path.join(root, f), 'utf8').split(/\r?\n/)) {
        if (!line.includes('=') || line.trim().startsWith('#')) continue;
        const i = line.indexOf('=');
        const k = line.slice(0, i).trim();
        if (!(k in out)) out[k] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
      }
    } catch {
      /* file absent */
    }
  }
  return out;
}
const ENV = readEnv();
const SUPABASE_URL = (process.env.VITE_SUPABASE_URL || ENV.VITE_SUPABASE_URL || '').trim();
const ANON = (process.env.VITE_SUPABASE_ANON_KEY || ENV.VITE_SUPABASE_ANON_KEY || '').trim();

const { sessionFor, newPage, bootAuthed } = J._internals;
const OUT = path.resolve(__dirname, '..', '..', 'investor-pitch-deck', 'screenshots');
const VIEWPORT = { width: 1600, height: 900 }; // exactly 16:9
const CLIENT = 'j2.c001@growlancer-test.com';
const FREELANCER = 'j2.f001@growlancer-test.com';
const TEAM_CLIENT = 'j2.c002@growlancer-test.com';

function state() {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', 'artifacts', 'e2e-live', 'state.json'), 'utf8'));
  } catch {
    return {};
  }
}

async function shot(page, n, slug) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${String(n).padStart(2, '0')}-${slug}.png`);
  await page.screenshot({ path: file, fullPage: false });
  const { width, height } = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  return { file: path.basename(file), width, height };
}

// The consent notice is fixed and sits above the page (z-60); a shot that
// includes it hides the very action an investor should see.
async function dismissOverlays(page) {
  // The consent card renders in two shapes: the full preferences panel
  // ("Reject optional") and the collapsed notice (an × close button). Both sit
  // above the page at z-60 and would cover the action being showcased.
  await page
    .getByRole('button', { name: /Reject optional/i })
    .first()
    .click({ timeout: 2000 })
    .catch(() => {});
  await page
    .locator('[aria-label="Close cookie notice"], [aria-label="Close cookie preferences"]')
    .first()
    .click({ timeout: 2000 })
    .catch(() => {});
  await page.waitForTimeout(400);
  // Belt and braces: if a notice still paints, keep it out of the frame.
  await page
    .addStyleTag({ content: '.fixed.z-\\[60\\], [aria-label="Close cookie notice"] { display: none !important; }' })
    .catch(() => {});
}

// The AI Matches page lists the client's projects and only renders the ranked
// shortlist after one is chosen, so the shot has to click into the project.
async function visitMatches(page, title) {
  await bootAuthed(page, '/client/matches');
  await dismissOverlays(page);
  if (title) {
    await page.getByText(title, { exact: false }).first().click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(3500);
  }
  await dismissOverlays(page);
  await page.waitForTimeout(800);
}

async function visit(page, route, { auth = true } = {}) {
  if (auth) await bootAuthed(page, route);
  else {
    await page.goto(`${J.BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
  }
  await dismissOverlays(page);
  await page.waitForTimeout(900); // let charts / lists settle
}

async function withPage(browser, email, fn) {
  const session = await sessionFor(email, true);
  const { context, page } = await newPage(browser, session, VIEWPORT);
  try {
    return await fn(page);
  } finally {
    await context.close().catch(() => {});
  }
}

// ── 01–03 · public product ─────────────────────────────────────────────────
async function publicShots(browser) {
  const context = await browser.newContext({ viewport: VIEWPORT, locale: 'en-IN' });
  const page = await context.newPage();
  const out = [];
  try {
    await visit(page, '/', { auth: false });
    out.push(await shot(page, 1, 'homepage'));
    await visit(page, '/freelancers', { auth: false });
    out.push(await shot(page, 2, 'browse-freelancers'));
    await visit(page, '/services', { auth: false });
    out.push(await shot(page, 3, 'services-catalogue'));
  } finally {
    await context.close().catch(() => {});
  }
  return out;
}

// ── 04–07 · client: dashboard, post, AI matching ───────────────────────────
async function clientShotsA(browser) {
  const ds = deckState();
  return withPage(browser, CLIENT, async (page) => {
    const out = [];
    await visit(page, '/client');
    out.push(await shot(page, 4, 'client-dashboard'));
    await visit(page, '/client/post');
    out.push(await shot(page, 5, 'client-post-project'));
    await visitMatches(page, ds.showcaseTitle);
    out.push(await shot(page, 6, 'ai-matching'));
    await visit(page, '/client/projects');
    out.push(await shot(page, 7, 'client-projects'));
    return out;
  });
}

// ── 08–12 · client: proposals, contracts, escrow, payments, team ───────────
async function clientShotsB(browser) {
  const st = state();
  const teamId = st.team?.projectId;
  return withPage(browser, TEAM_CLIENT, async (page) => {
    const out = [];
    await visit(page, '/client/proposals');
    out.push(await shot(page, 8, 'client-proposals'));
    await visit(page, '/client/contracts');
    out.push(await shot(page, 9, 'client-contracts-escrow'));
    await visit(page, '/client/payments');
    out.push(await shot(page, 10, 'client-payments-invoices'));
    if (teamId) {
      await visit(page, `/client/team-projects/${teamId}`);
      out.push(await shot(page, 11, 'team-project-12-roles'));
    }
    await visit(page, '/client/team-projects');
    out.push(await shot(page, 12, 'client-team-projects-list'));
    return out;
  });
}

// ── 13–17 · freelancer: dashboard, feed, proposals ─────────────────────────
async function freelancerShotsA(browser) {
  return withPage(browser, FREELANCER, async (page) => {
    const out = [];
    await visit(page, '/dashboard');
    out.push(await shot(page, 13, 'freelancer-dashboard'));
    await visit(page, '/dashboard/feed');
    out.push(await shot(page, 14, 'freelancer-project-feed'));
    await visit(page, '/dashboard/proposals');
    out.push(await shot(page, 15, 'freelancer-proposals'));
    await visit(page, '/dashboard/contracts');
    out.push(await shot(page, 16, 'freelancer-contracts'));
    return out;
  });
}

// ── 17–22 · freelancer: workspace, wallet, referral, notifications ─────────
async function freelancerShotsB(browser) {
  const st = state();
  const contractId = st.market?.contractId;
  return withPage(browser, FREELANCER, async (page) => {
    const out = [];
    if (contractId) {
      await visit(page, `/dashboard/workspace?contract=${contractId}`);
      out.push(await shot(page, 17, 'freelancer-workspace-escrow'));
    }
    await visit(page, '/dashboard/wallet');
    out.push(await shot(page, 18, 'freelancer-wallet-payouts'));
    await visit(page, '/dashboard/referrals');
    out.push(await shot(page, 19, 'referral-coins'));
    await visit(page, '/dashboard/notifications');
    out.push(await shot(page, 20, 'notifications-realtime'));
    await visit(page, '/dashboard/services');
    out.push(await shot(page, 21, 'freelancer-services'));
    await visit(page, '/dashboard/portfolio');
    out.push(await shot(page, 22, 'freelancer-portfolio'));
    return out;
  });
}

// ── deck state ─────────────────────────────────────────────────────────────
const DECK_STATE = path.resolve(__dirname, '..', '..', 'artifacts', 'investor-deck', 'state.json');
function deckState() {
  try {
    return JSON.parse(fs.readFileSync(DECK_STATE, 'utf8'));
  } catch {
    return {};
  }
}
function saveDeck(s) {
  fs.mkdirSync(path.dirname(DECK_STATE), { recursive: true });
  fs.writeFileSync(DECK_STATE, JSON.stringify(s, null, 2));
}

// The journey suite's own project has no required skills, so the matching page
// had nothing to rank. This creates one presentation-quality brief and runs the
// real ai-matching edge function against it, so the screenshot shows real,
// server-computed scores rather than a fixture.
const SHOWCASE = {
  title: 'Marketplace checkout redesign (React + Supabase)',
  description:
    'Nova Retail Studio is rebuilding checkout for 40,000 monthly shoppers. We need a senior React engineer to rebuild the flow end to end, wire it to Supabase auth and Postgres, and cut drop-off on the payment step.',
  category: 'Web Development',
  skills: ['React', 'TypeScript', 'PostgreSQL', 'Tailwind CSS'],
  budget: 60000,
  experience: 'expert',
};

async function deckData() {
  const users = await J._internals.listAuthUsers();
  const idOf = (email) => users.find((u) => (u.email || '').toLowerCase() === email)?.id;
  const st = state();
  const patch = (table, id, body) =>
    J._internals.admin(`/rest/v1/${table}?id=eq.${id}`, { method: 'PATCH', body, prefer: 'return=minimal' });

  // Hero freelancer: a senior profile whose skills line up with the brief.
  const fam = idOf(FREELANCER);
  if (fam) {
    await J._internals.admin(`/rest/v1/freelancer_profiles?user_id=eq.${fam}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: {
        skills: ['React', 'TypeScript', 'Node.js', 'PostgreSQL', 'Tailwind CSS'],
        categories: ['Web Development'],
        hourly_rate: 1800,
        experience: 6,
        availability: true,
        completion_rate: 100,
        reputation_score: 98,
      },
    });
  }

  // The 12 team seats get varied, realistic profiles so the ranking is visibly
  // differentiated instead of twelve identical rows.
  const seatSkills = [
    ['React', 'TypeScript'],
    ['Node.js', 'PostgreSQL'],
    ['Figma', 'UI Design'],
    ['React', 'Tailwind CSS'],
    ['Python', 'Data Analysis'],
    ['AWS', 'Docker'],
  ];
  for (let i = 1; i <= 12; i++) {
    const seat = idOf(`j2.t${String(i).padStart(3, '0')}@growlancer-test.com`);
    if (!seat) continue;
    await J._internals.admin(`/rest/v1/freelancer_profiles?user_id=eq.${seat}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: {
        skills: seatSkills[(i - 1) % seatSkills.length],
        categories: i % 3 === 0 ? [] : ['Web Development'],
        hourly_rate: 900 + i * 120,
        experience: 2 + (i % 6),
        availability: i % 4 !== 0,
        completion_rate: 92 + (i % 9),
        reputation_score: 90 + (i % 10),
      },
    });
  }

  // The flows the live suite already recorded get presentable titles so the
  // list screenshots do not read like test fixtures.
  if (st.market?.projectId) await patch('projects', st.market.projectId, { title: 'Checkout redesign — earlier engagement' });
  if (st.team?.projectId) await patch('team_projects', st.team.projectId, { title: 'Diwali campaign — 12-role squad' });

  // Showcase brief + a real matching run.
  const existing = await J.adminRows(`/rest/v1/projects?select=id&title=eq.${encodeURIComponent(SHOWCASE.title)}`);
  let projectId = existing[0]?.id;
  if (!projectId) {
    const created = await J._internals.admin('/rest/v1/projects', {
      method: 'POST',
      prefer: 'return=representation',
      body: {
        client_id: idOf(CLIENT),
        title: SHOWCASE.title,
        description: SHOWCASE.description,
        budget_min: SHOWCASE.budget,
        budget_max: SHOWCASE.budget,
        skills_required: SHOWCASE.skills,
        category: SHOWCASE.category,
        experience_level: SHOWCASE.experience,
        status: 'open',
      },
    });
    projectId = created.json?.[0]?.id;
  }

  let matchInfo = { status: 0, body: '' };
  if (projectId) {
    const session = await sessionFor(CLIENT, true);
    const res = await fetch(`${SUPABASE_URL}/functions/v1/ai-matching`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}`, apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_id: projectId }),
    });
    matchInfo = { status: res.status, body: (await res.text()).slice(0, 200) };
  }

  const rows = projectId
    ? await J.adminRows(`/rest/v1/ai_matches?select=*&project_id=eq.${projectId}&order=match_score.desc&limit=5`)
    : [];
  saveDeck({ showcaseProjectId: projectId, showcaseTitle: SHOWCASE.title, matches: rows.length });
  return { projectId, matchInfo, matches: rows.length, top: rows.map((r) => r.match_score) };
}

// ── presentation names: the suite's throwaway accounts are renamed so the
// screenshots read like a real marketplace, not like a test fixture.
async function presentable() {
  const names = {
    'j2.c001@growlancer-test.com': 'Nova Retail Studio',
    'j2.c002@growlancer-test.com': 'Zenith Interiors Co.',
    'j2.c003@growlancer-test.com': 'Bluewave Logistics',
    'j2.f001@growlancer-test.com': 'Aarav Mehta',
    'j2.r001@growlancer-test.com': 'Ishita Rao',
    'j2.r002@growlancer-test.com': 'Kabir Shah',
  };
  const seats = [
    'Priya Sharma', 'Rohan Verma', 'Ananya Iyer', 'Aditya Nair', 'Meera Joshi', 'Karan Malhotra',
    'Sneha Kulkarni', 'Vikram Desai', 'Tara Menon', 'Arjun Kapoor', 'Nikhil Bose', 'Riya Sen',
  ];
  seats.forEach((name, i) => {
    names[`j2.t${String(i + 1).padStart(3, '0')}@growlancer-test.com`] = name;
  });

  const users = J._internals.adminRows
    ? await J.adminRows('/rest/v1/profiles?select=id,name')
    : [];
  const byName = new Map(users.map((u) => [u.id, u]));
  const authUsers = await J._internals.listAuthUsers?.();
  const list = authUsers || [];
  const updated = [];
  for (const [email, name] of Object.entries(names)) {
    const account = list.find((u) => (u.email || '').toLowerCase() === email);
    if (!account) continue;
    await J._internals.admin(`/rest/v1/profiles?id=eq.${account.id}`, {
      method: 'PATCH',
      body: { name },
      prefer: 'return=minimal',
    });
    updated.push({ email, name });
  }
  return { updated: updated.length, byName: byName.size };
}

module.exports = {
  publicShots,
  clientShotsA,
  clientShotsB,
  freelancerShotsA,
  freelancerShotsB,
  presentable,
  deckData,
  deckState,
  OUT,
};

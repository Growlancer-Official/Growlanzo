// ═══════════════════════════════════════════════════════════════════════════
// GROWLANZO — PITCH DECK CAPTURE (v2, live production)
//
// Screenshots of the real product signed in as the seeded presentation
// accounts from `pitch-deck-seed.cjs`. 1600×900 so every file is 16:9.
// ═══════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'investor-pitch-deck', 'screenshots-v2');
const VIEWPORT = { width: 1600, height: 900 };
const C1 = 'deck.c001@growlanzo.test';
const C2 = 'deck.c002@growlanzo.test';
const F1 = 'deck.f001@growlanzo.test';
const F2 = 'deck.f002@growlanzo.test';

function state() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'artifacts', 'pitch-deck', 'state.json'), 'utf8'));
  } catch {
    return { projects: [] };
  }
}

async function shot(page, n, slug) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${String(n).padStart(2, '0')}-${slug}.png`);
  await page.screenshot({ path: file });
  const { width, height } = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  return { file: path.basename(file), width, height };
}

async function dismiss(page) {
  await page.getByRole('button', { name: /Reject optional/i }).first().click({ timeout: 1500 }).catch(() => {});
  await page.locator('[aria-label="Close cookie notice"], [aria-label="Close cookie preferences"]').first()
    .click({ timeout: 1500 }).catch(() => {});
  await page.addStyleTag({ content: '.fixed.z-\\[60\\], [aria-label="Close cookie notice"] { display: none !important; }' }).catch(() => {});
  await page.waitForTimeout(300);
}

async function visit(page, route, { auth = true } = {}) {
  if (auth) await J.bootAuthed(page, route);
  else {
    await page.goto(`${J.BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2200);
  }
  await dismiss(page);
  await page.waitForTimeout(900);
}

let J;

async function withPage(browser, email, fn) {
  const session = await J.sessionFor(email, true);
  const { context, page } = await J.newPage(browser, session, VIEWPORT);
  try {
    return await fn(page);
  } finally {
    await context.close().catch(() => {});
  }
}

async function publicShots(browser, deck) {
  J = Object.assign({ BASE: deck.BASE }, deck._internals);
  const context = await browser.newContext({ viewport: VIEWPORT, locale: 'en-IN' });
  const page = await context.newPage();
  const out = [];
  try {
    await visit(page, '/', { auth: false });
    out.push(await shot(page, 1, 'homepage'));
    await page.evaluate(() => {
      const el = document.getElementById('why-growlanzo');
      if (el) window.scrollTo(0, el.offsetTop - 84);
    });
    await page.waitForTimeout(800);
    out.push(await shot(page, 2, 'india-value'));
    await visit(page, '/freelancers', { auth: false });
    out.push(await shot(page, 3, 'browse-freelancers'));
    await visit(page, '/pricing', { auth: false });
    out.push(await shot(page, 4, 'pricing'));
  } finally {
    await context.close().catch(() => {});
  }
  return out;
}

async function clientShots(browser, deck) {
  J = Object.assign({ BASE: deck.BASE }, deck._internals);
  const st = state();
  const checkoutId = st.projects.find((p) => p.key === 'checkout')?.projectId;
  const checkoutTitle = st.projects.find((p) => p.key === 'checkout')?.title;
  return withPage(browser, C1, async (page) => {
    const out = [];
    await visit(page, '/client');
    out.push(await shot(page, 5, 'client-dashboard'));
    await visit(page, '/client/post');
    out.push(await shot(page, 6, 'client-post-project'));
    await visit(page, '/client/matches');
    if (checkoutTitle) {
      await page.getByText(checkoutTitle, { exact: false }).first().click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(3500);
      await dismiss(page);
    }
    out.push(await shot(page, 7, 'ai-matching'));
    await visit(page, '/client/projects');
    out.push(await shot(page, 8, 'client-projects'));
    await visit(page, '/client/proposals');
    out.push(await shot(page, 9, 'client-proposals'));
    await visit(page, '/client/contracts');
    out.push(await shot(page, 10, 'client-contracts-escrow'));
    await visit(page, '/client/payments');
    out.push(await shot(page, 11, 'client-payments-invoices'));
    if (checkoutId) {
      await visit(page, `/client/workspace?contract=${checkoutId}`);
      out.push(await shot(page, 12, 'client-workspace'));
    }
    return out;
  });
}

async function freelancerShots(browser, deck) {
  J = Object.assign({ BASE: deck.BASE }, deck._internals);
  const st = state();
  const released = st.projects.find((p) => p.key === 'checkout');
  return withPage(browser, F1, async (page) => {
    const out = [];
    await visit(page, '/dashboard');
    out.push(await shot(page, 13, 'freelancer-dashboard'));
    await visit(page, '/dashboard/feed');
    out.push(await shot(page, 14, 'freelancer-project-feed'));
    await visit(page, '/dashboard/proposals');
    out.push(await shot(page, 15, 'freelancer-proposals'));
    await visit(page, '/dashboard/contracts');
    out.push(await shot(page, 16, 'freelancer-contracts'));
    if (released?.contractId) {
      await visit(page, `/dashboard/workspace?contract=${released.contractId}`);
      out.push(await shot(page, 17, 'freelancer-workspace-escrow'));
    }
    await visit(page, '/dashboard/wallet');
    out.push(await shot(page, 18, 'freelancer-wallet'));
    await visit(page, '/dashboard/notifications');
    out.push(await shot(page, 19, 'notifications-realtime'));
    await visit(page, '/dashboard/profile');
    out.push(await shot(page, 20, 'freelancer-profile-fixed-budget'));
    return out;
  });
}

async function secondClientShots(browser, deck) {
  J = Object.assign({ BASE: deck.BASE }, deck._internals);
  return withPage(browser, C2, async (page) => {
    const out = [];
    await visit(page, '/client/matches');
    out.push(await shot(page, 21, 'ai-matching-second-client'));
    return out;
  });
}

async function freelancerTwoShots(browser, deck) {
  J = Object.assign({ BASE: deck.BASE }, deck._internals);
  return withPage(browser, F2, async (page) => {
    const out = [];
    await visit(page, '/dashboard');
    out.push(await shot(page, 22, 'designer-dashboard'));
    return out;
  });
}

module.exports = { publicShots, clientShots, freelancerShots, secondClientShots, freelancerTwoShots, OUT };

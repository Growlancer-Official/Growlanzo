/**
 * Growlanzo — public web surface sweep (header → homepage → footer).
 *
 * Drives a REAL browser page (Playwright) against the live site and walks every
 * internal link in the header and the footer, plus the homepage's own sections.
 * For each page it records: HTTP status, <title>, the first <h1>, whether the
 * app rendered its "Page not found" screen, console/page errors, the rendered
 * text length, and whether the header and footer are still on the page.
 *
 * It also asserts the shell itself: the header carries nav links and the footer
 * carries its link groups, and no page scrolls horizontally at desktop width.
 *
 * Used from the cloud-browser Playwright session:
 *   const { runSurfaceSweep } = require('./scripts/e2e/web-surface-sweep.cjs');
 *   const report = await runSurfaceSweep(page, { base: 'https://www.growlanzo.com' });
 */

const INTERNAL = (href, base) => {
  try {
    const u = new URL(href, base);
    if (u.origin !== new URL(base).origin) return null;
    if (!/^https?:$/.test(u.protocol)) return null;
    return u.pathname + u.search;
  } catch {
    return null;
  }
};

async function collectLinks(page) {
  return page.evaluate(() => {
    const pick = (root) => {
      if (!root) return [];
      return Array.from(root.querySelectorAll('a[href]'))
        .map((a) => ({ href: a.getAttribute('href'), text: (a.textContent || '').trim().slice(0, 60), aria: a.getAttribute('aria-label') }))
        .filter((a) => a.href && !a.href.startsWith('#') && !a.href.startsWith('mailto:') && !a.href.startsWith('tel:'));
    };
    const header = document.querySelector('header') || document.querySelector('nav');
    const footer = document.querySelector('footer');
    return {
      headerLinks: pick(header),
      footerLinks: pick(footer),
      headerPresent: !!header,
      footerPresent: !!footer,
      h1: document.querySelector('h1')?.textContent?.trim().slice(0, 120) || '',
      title: document.title,
      textLen: (document.body?.innerText || '').length,
      hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });
}

/** Visit one path and collect the facts the assertions need. */
async function visit(page, base, path, { settleMs = 450 } = {}) {
  const errors = [];
  const onConsole = (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`); };
  const onPageError = (e) => errors.push(`pageerror: ${String(e.message || e).slice(0, 160)}`);
  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  let status = null;
  try {
    const resp = await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 30000 });
    status = resp ? resp.status() : null;
  } catch (e) {
    errors.push(`nav: ${String(e.message).slice(0, 120)}`);
  }
  await page.waitForFunction(() => !document.getElementById('boot-overlay'), { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(settleMs);
  const info = await page.evaluate(() => ({
    url: location.pathname + location.search,
    title: document.title,
    h1: document.querySelector('h1')?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 120) || '',
    textLen: (document.body?.innerText || '').length,
    notFound: /page not found/i.test(document.body?.innerText || ''),
    headerPresent: !!document.querySelector('header, nav'),
    footerPresent: !!document.querySelector('footer'),
    hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  })).catch(() => ({ url: path, title: '', h1: '', textLen: 0, notFound: false, headerPresent: false, footerPresent: false, hScroll: false }));
  page.off('console', onConsole);
  page.off('pageerror', onPageError);
  const ok = status !== null && status < 400 && !info.notFound && info.textLen > 200 && info.headerPresent;
  return { path, status, ...info, ok, errors };
}

async function runSurfaceSweep(page, { base = 'https://www.growlanzo.com', maxLinks = 40 } = {}) {
  const checks = [];
  const fails = [];
  const check = (name, cond, detail) => {
    checks.push({ name, pass: !!cond });
    if (!cond) fails.push(name);
    console.log(`${cond ? '✓' : '✗'} ${name}${cond ? '' : ` — ${JSON.stringify(detail).slice(0, 500)}`}`);
  };

  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => !document.getElementById('boot-overlay'), { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(700);

  const shell = await collectLinks(page);
  check('homepage renders a header with links', shell.headerPresent && shell.headerLinks.length >= 3, { n: shell.headerLinks.length });
  check('homepage renders a footer with links', shell.footerPresent && shell.footerLinks.length >= 5, { n: shell.footerLinks.length });
  check('homepage has a real <h1>', !!shell.h1, shell.h1);

  // Footer lives at the bottom: scroll there and prove it is reachable/visible.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(600);
  const footerVisible = await page.evaluate(() => {
    const f = document.querySelector('footer');
    if (!f) return false;
    const r = f.getBoundingClientRect();
    return r.height > 10 && r.top < window.innerHeight;
  });
  check('footer is reachable at the bottom of the page', footerVisible);

  const headerPaths = Array.from(new Set(shell.headerLinks.map((l) => INTERNAL(l.href, base)).filter(Boolean)));
  const footerPaths = Array.from(new Set(shell.footerLinks.map((l) => INTERNAL(l.href, base)).filter(Boolean)));
  const homepageAnchors = Array.from(new Set(shell.headerLinks.map((l) => l.href).filter((h) => h && h.startsWith('#')).map((h) => `/${h}`)));

  const toVisit = Array.from(new Set(['/', ...headerPaths, ...homepageAnchors, ...footerPaths])).slice(0, maxLinks);
  const pages = [];
  for (const p of toVisit) {
    pages.push(await visit(page, base, p));
    await page.waitForTimeout(120);
  }

  const headerPages = pages.filter((p) => headerPaths.includes(p.path));
  const footerPages = pages.filter((p) => footerPaths.includes(p.path));
  check(`every header link renders (${headerPaths.length})`, headerPages.every((p) => p.ok), headerPages.filter((p) => !p.ok).map((p) => ({ p: p.path, s: p.status, h1: p.h1 })));
  check(`every footer link renders (${footerPaths.length})`, footerPages.every((p) => p.ok), footerPages.filter((p) => !p.ok).map((p) => ({ p: p.path, s: p.status, h1: p.h1 })));
  check('no visited public page 404s or shows the not-found screen', pages.every((p) => !p.notFound && (p.status === null || p.status < 400)), pages.filter((p) => p.notFound).map((p) => p.path));
  check('no visited public page throws a console/page error', pages.every((p) => p.errors.length === 0), pages.filter((p) => p.errors.length).map((p) => ({ p: p.path, e: p.errors.slice(0, 2) })).slice(0, 5));
  check('every public page keeps the header and footer', pages.every((p) => p.headerPresent && p.footerPresent), pages.filter((p) => !p.headerPresent || !p.footerPresent).map((p) => p.path));
  check('no public page scrolls horizontally at 1280px', pages.every((p) => !p.hScroll), pages.filter((p) => p.hScroll).map((p) => p.path));

  return {
    base,
    shell: { headerLinks: headerPaths, footerLinks: footerPaths, h1: shell.h1, title: shell.title },
    pages: pages.map((p) => ({ path: p.path, status: p.status, title: p.title, h1: p.h1, ok: p.ok, errors: p.errors, textLen: p.textLen })),
    checks,
    failed: fails,
    passed: checks.filter((c) => c.pass).length,
    total: checks.length,
  };
}

module.exports = { runSurfaceSweep, visit, collectLinks };

// scripts/e2e/smoke-critical-flows.mjs
// Lightweight smoke test for critical public flows using playwright-core.
// Run: node scripts/e2e/smoke-critical-flows.mjs [--base=https://...]
// Exits 0 on success, 1 on any failure.
import { chromium } from 'playwright-core';

const base = process.argv.find(a => a.startsWith('--base='))?.split('=')[1]
  || process.env.SMOKE_BASE_URL
  || 'https://www.growlanzo.com';

const routes = ['/', '/pricing', '/how-it-works', '/freelancers', '/services'];

let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));

  let failed = 0;
  for (const r of routes) {
    const url = base.replace(/\/$/, '') + r;
    const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    const status = resp?.status() ?? 0;
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    const ok = status === 200 && !overflow;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${r} -> ${status}${overflow ? ' (overflow)' : ''}`);
    if (!ok) failed++;
  }
  if (errors.length) {
    console.log('Console errors:', errors.length);
    for (const e of errors.slice(0, 5)) console.log('  -', e.slice(0, 120));
    failed += errors.length > 0 ? 1 : 0;
  }
  await browser.close();
  process.exit(failed === 0 ? 0 : 1);
} catch (err) {
  console.error('Smoke test error:', err.message);
  if (browser) await browser.close().catch(() => {});
  process.exit(1);
}
"
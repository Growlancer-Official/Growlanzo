// scripts/e2e/smoke-critical-flows.mjs
// Lightweight smoke test for critical public flows using playwright-core.
// Run: node scripts/e2e/smoke-critical-flows.mjs [--base=https://...]
// Exits 0 on success, 1 on any failure.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const CHROME_CANDIDATES = [
  process.env.E2E_CHROME_PATH,
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    if (p && fs.existsSync(p)) return p;
  }
  return undefined;
}

const base = process.argv.find(a => a.startsWith('--base='))?.split('=')[1]
  || process.env.SMOKE_BASE_URL
  || 'https://www.growlanzo.com';

const routes = ['/', '/pricing', '/how-it-works', '/freelancers', '/services'];

const IGNORED_URL_RE = /supabase\.co|sentry|google-analytics|posthog|razorpay\.com\/v\/1\/checkout|fonts\.gstatic|gstatic\.com|\/_vercel\/(insights|speed-insights)/;
const isIgnored = (url) => IGNORED_URL_RE.test(url || '');

let browser;
try {
  const exec = findChrome();
  browser = await chromium.launch({ headless: true, ...(exec ? { executablePath: exec } : {}) });
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const errors = [];
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const loc = m.location()?.url || '';
    const text = m.text();
    if (isIgnored(loc) || isIgnored(text)) return;
    // The 404 probe's document is SUPPOSED to be 404; ignore that noise.
    if (/Failed to load resource.*404/i.test(text)) return;
    errors.push(text);
  });
  page.on('pageerror', e => {
    if (isIgnored(e.message)) return;
    errors.push(e.message);
  });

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
    for (const e of errors.slice(0, 5)) console.log('  -', String(e).slice(0, 120));
    failed += 1;
  }
  await browser.close();
  process.exit(failed === 0 ? 0 : 1);
} catch (err) {
  console.error('Smoke test error:', err.message);
  if (browser) await browser.close().catch(() => {});
  process.exit(1);
}

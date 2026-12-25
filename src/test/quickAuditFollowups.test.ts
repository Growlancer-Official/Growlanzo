import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { formatBadgeCount } from '../utils/badge';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

describe('sidebar badge label', () => {
  it('collapses counts above 9 to 9+ and hides zero', () => {
    expect(formatBadgeCount(0)).toBeNull();
    expect(formatBadgeCount(null)).toBeNull();
    expect(formatBadgeCount(1)).toBe('1');
    expect(formatBadgeCount(9)).toBe('9');
    expect(formatBadgeCount(10)).toBe('9+');
    expect(formatBadgeCount(240)).toBe('9+');
  });

  it('both dashboard sidebars render the capped label, never the raw count', () => {
    for (const file of ['src/layouts/DashboardLayout.tsx', 'src/layouts/ClientDashboardLayout.tsx']) {
      const src = read(file);
      expect(src).toContain("from '../utils/badge'");
      expect(src).toContain('formatBadgeCount(badgeCount)');
      expect(src).not.toMatch(/\{badgeCount\}\s*<\/span>/);
    }
  });
});

describe('dispute notifications are linked, role-aware and not duplicated', () => {
  const src = read('supabase/functions/email-outbox/index.ts');

  it('dispute_opened creates an in-app row linked to the dispute with the right role URL', () => {
    const fn = src.slice(src.indexOf('const mirrorDisputeOpened'));
    expect(fn.slice(0, fn.indexOf('// The app may have already sent'))).toMatch(
      /dispute_id: payload\.dispute_id/,
    );
    expect(fn.slice(0, fn.indexOf('// The app may have already sent'))).toMatch(
      /role === 'client' \? '\/client\/contracts' : '\/dashboard\/contracts'/,
    );
    // idempotent: one row per outbox row
    expect(fn.slice(0, fn.indexOf('// The app may have already sent'))).toMatch(
      /contains\('metadata', \{ outbox_id: row\.id \}\)/,
    );
  });

  it('a duplicate browser email still creates the in-app row', () => {
    const dup = src.slice(src.indexOf('if (duplicate) {'));
    expect(dup.slice(0, dup.indexOf('return json'))).toContain(
      "if (row.event === 'dispute_opened') await mirrorDisputeOpened();",
    );
  });

  it('dispute_opened is mirrored even when the email fails, and dispute_resolved is not mirrored twice', () => {
    expect(src).toContain("if (row.event === 'dispute_opened') {\n    await mirrorDisputeOpened();\n  } else if (outcome.ok");
    expect(src).toContain("row.event !== 'dispute_resolved'");
    // admin_decide_dispute already inserts the resolved in-app rows via _refund_notify
    expect(read('supabase/migrations/20270119000300_fix_admin_decide_dispute_wallet_credit.sql')).toContain(
      "PERFORM public._refund_notify(v_dispute.client_id, 'dispute'",
    );
  });
});

describe('About page escrow metric is honest', () => {
  it('public metrics RPC sums only released and refunded escrow (not pending/funded)', () => {
    const dir = path.join(root, 'supabase/migrations');
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const defining = files
      .map((f) => ({ f, sql: read(`supabase/migrations/${f}`) }))
      .filter(({ sql }) => sql.includes('CREATE OR REPLACE FUNCTION public.get_public_platform_metrics()'));
    const latest = defining[defining.length - 1];
    expect(latest?.f, 'no migration defines get_public_platform_metrics').toBeTruthy();
    const body = latest!.sql.slice(latest!.sql.indexOf('CREATE OR REPLACE FUNCTION public.get_public_platform_metrics()'));
    const start = body.indexOf('INTO v_total_escrow');
    const escrowQuery = body.slice(start, body.indexOf('v_total_reviews', start));
    expect(escrowQuery).toMatch(/FROM public\.escrow/);
    expect(escrowQuery).toMatch(/WHERE status IN \('released', 'refunded'\)/);
    expect(escrowQuery).not.toMatch(/\b(pending|funded|disputed)\b/);
  });

  it('About page shows a real zero as ₹0, not a dash', () => {
    const hook = read('src/hooks/useAboutPageMetrics.ts');
    expect(hook).toContain("return `₹${Math.round(Number(value)).toLocaleString('en-IN')}`;");
    expect(hook).toContain('Processed through escrow (live)');
  });
});

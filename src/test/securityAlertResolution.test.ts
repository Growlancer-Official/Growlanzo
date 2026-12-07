import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Locks the shape of 20271207010000_resolve_stale_security_alerts.sql.
 *
 * The drift monitor inserts a security_alerts row per finding and never closes
 * one when the finding is fixed, so production kept three critical/high alerts
 * open while anon_reachable_money_rpc() and self_writable_trust_columns()
 * returned zero rows. The fix may only resolve an alert after proving the
 * underlying detector is clean, and it must never delete alert history.
 *
 * This test is the guard against the tempting shortcut: a later "cleanup"
 * migration that closes (or deletes) alerts unconditionally would make every
 * future security alert disappear.
 */
const THIS_FILE = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(THIS_FILE), '../..');
const MIGRATION_PATH = path.join(
  ROOT,
  'supabase/migrations/20271207010000_resolve_stale_security_alerts.sql',
);

const SQL = fs.readFileSync(MIGRATION_PATH, 'utf8');

/** Position of a required anchor, failing with a useful message when absent. */
function at(needle: string): number {
  const index = SQL.indexOf(needle);
  expect(index, `migration lost its anchor: ${needle}`).toBeGreaterThan(-1);
  return index;
}

describe('stale security alerts are resolved only when the finding is proven gone', () => {
  it('checks the anon money-RPC detector before resolving anything', () => {
    expect(at('FROM public.anon_reachable_money_rpc()')).toBeLessThan(at('SET is_resolved = true'));
  });

  it('checks the self-writable trust-column detector before resolving anything', () => {
    expect(at('FROM public.self_writable_trust_columns()')).toBeLessThan(
      at('SET is_resolved = true'),
    );
  });

  it('requires the create_contract_with_escrow NULL-safe guard and no anon grant', () => {
    expect(SQL).toContain("p.prosrc LIKE '%auth.uid() IS NULL%'");
    expect(SQL).toContain("has_function_privilege(");
    expect(SQL).toContain("'EXECUTE'");
  });

  it('re-states the authoritative create_contract_with_escrow body before resolving', () => {
    // Production drifted back to the old `p_client_id <> auth.uid()` body while
    // its migration version stayed recorded. Checking prosrc without fixing the
    // body would either fail forever or hide the drift — the migration must
    // re-apply the authoritative definition first.
    const restated = SQL.indexOf('CREATE OR REPLACE FUNCTION public.create_contract_with_escrow(');
    expect(restated, 'migration no longer re-states create_contract_with_escrow').toBeGreaterThan(-1);
    expect(restated).toBeLessThan(at('FROM public.anon_reachable_money_rpc()'));
    expect(SQL).toContain('SET search_path = public');
    expect(SQL).toContain('IF auth.uid() IS NULL THEN');
  });

  it('raises instead of resolving when a detector still reports a finding', () => {
    const raises = SQL.match(/RAISE EXCEPTION/g) ?? [];
    expect(raises.length).toBeGreaterThanOrEqual(5);
  });

  it('matches alerts by category AND detail, never by category alone', () => {
    expect(SQL).toContain("category = 'anon_reachable_money_rpc'");
    expect(SQL).toContain("detail LIKE '%set_platform_review_fields%'");
    expect(SQL).toContain("category = 'self_writable_trust_column'");
    expect(SQL).toContain("detail LIKE '%platform_reviews.rating%'");
    expect(SQL).toContain("category = 'null_unsafe_auth_guard'");
    expect(SQL).toContain("detail LIKE '%create_contract_with_escrow%'");
  });

  it('never deletes alert history', () => {
    expect(SQL).not.toMatch(/DELETE\s+FROM\s+public\.security_alerts/i);
    expect(SQL).not.toMatch(/TRUNCATE\s+public\.security_alerts/i);
    expect(SQL).toContain('is_resolved = true');
    expect(SQL).toContain('resolved_at = now()');
  });

  it('fails the migration if an alert for a verified finding would stay open', () => {
    expect(SQL).toContain('v_remaining > 0');
    expect(SQL).toContain('refusing to commit');
    // The post-condition is scoped to the same three findings, not the whole
    // category: an unrelated alert of the same category must stay open.
    const post = SQL.slice(SQL.indexOf('SELECT count(*) INTO v_remaining'));
    expect(post).toContain("detail LIKE '%set_platform_review_fields%'");
    expect(post).toContain("detail LIKE '%platform_reviews.rating%'");
    expect(post).toContain("detail LIKE '%create_contract_with_escrow%'");
  });
});

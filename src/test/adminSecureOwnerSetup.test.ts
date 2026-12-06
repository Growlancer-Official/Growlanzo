/**
 * Admin authentication hardening guards.
 *
 * These read the shipped source as text so a future refactor cannot quietly:
 *   • bring back a client-side (localStorage) admin authorization path,
 *   • bring back the shared-secret admin signup door,
 *   • make owner creation reachable without the one-time server token,
 *   • allow a second owner or a replayed setup token.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const MIGRATION = read('supabase/migrations/20271206030000_admin_secure_owner_setup.sql');
const BOOTSTRAP = read('supabase/functions/admin-bootstrap/index.ts');
const LOGIN = read('src/pages/admin/AdminLoginPage.tsx');
const GUARD = read('src/components/AdminAuthGuard.tsx');
const SIGNUP = read('supabase/functions/admin-signup/index.ts');

describe('secure owner setup (server side, no verification code)', () => {
  it('allows exactly one platform owner', () => {
    expect(MIGRATION).toContain('CREATE UNIQUE INDEX IF NOT EXISTS profiles_private_single_super_admin');
    expect(MIGRATION).toMatch(/WHERE is_super_admin;/);
    expect(MIGRATION).toContain("IF EXISTS (SELECT 1 FROM public.profiles_private WHERE is_super_admin)");
  });

  it('stores only a hashed, expiring, single-use setup token', () => {
    expect(MIGRATION).toContain("encode(digest(v_token, 'sha256'), 'hex')");
    expect(MIGRATION).toContain('expires_at timestamptz NOT NULL');
    expect(MIGRATION).toContain('used_at timestamptz');
    // No client can read the token table.
    expect(MIGRATION).toContain('REVOKE ALL ON public.admin_setup_tokens FROM PUBLIC, anon, authenticated');
  });

  it('serialises the claim and re-checks both token and owner existence', () => {
    expect(MIGRATION).toContain("pg_advisory_xact_lock(hashtext('growlanzo-owner-bootstrap'))");
    expect(MIGRATION).toContain('FOR UPDATE');
    expect(MIGRATION).toContain("RETURN jsonb_build_object('success', false, 'error', 'An owner already exists')");
    expect(MIGRATION).toContain("SET used_at = now()");
  });

  it('keeps every admin mutation service-role only', () => {
    for (const fn of [
      'public.admin_issue_setup_token(integer)',
      'public.admin_check_setup_token(text)',
      'public.admin_claim_owner_setup(text, uuid, text)',
      'public.admin_reset_all_admins()',
    ]) {
      expect(MIGRATION).toContain(`REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC, anon, authenticated`);
      expect(MIGRATION).toContain(`GRANT EXECUTE ON FUNCTION ${fn} TO service_role`);
    }
  });

  it('retires the legacy credential store', () => {
    expect(MIGRATION).toContain('DROP TABLE IF EXISTS public.admin_credentials CASCADE');
  });
});

describe('admin-bootstrap edge function', () => {
  it('validates the setup token before creating any account', () => {
    const checkAt = BOOTSTRAP.indexOf("rpc('admin_check_setup_token'");
    const createAt = BOOTSTRAP.indexOf('admin.auth.admin.createUser');
    expect(checkAt).toBeGreaterThan(-1);
    expect(createAt).toBeGreaterThan(-1);
    expect(checkAt).toBeLessThan(createAt);
  });

  it('creates a confirmed account (no verification code) and rolls back on failure', () => {
    expect(BOOTSTRAP).toContain('email_confirm: true');
    expect(BOOTSTRAP).toContain("rpc('admin_claim_owner_setup'");
    expect(BOOTSTRAP).toContain('admin.auth.admin.deleteUser(userId)');
    expect(BOOTSTRAP).not.toContain('ADMIN_SIGNUP_SECRET');
  });

  it('never logs the password', () => {
    expect(BOOTSTRAP).not.toMatch(/console\.(log|error)\([^)]*password/i);
  });
});

describe('admin console authorization is server-side only', () => {
  it('the guard no longer authorizes from the localStorage cache', () => {
    expect(GUARD).not.toContain('if (loadAdminSession())');
    expect(GUARD).not.toMatch(/setAuthorized\(true\)[\s\S]{0,200}loadAdminSession/);
  });

  it('the guard no longer grants admin from an email fallback', () => {
    expect(GUARD).not.toContain(".eq('email', userEmail)");
  });

  it('the login page has no shared or demo credentials', () => {
    expect(LOGIN).not.toMatch(/@growlanzo\.com|@growlancer\.com/);
    expect(LOGIN).not.toMatch(/Demo@|Admin@123|password\s*=\s*['"][^'"]+['"]/i);
    expect(LOGIN).toContain('signInWithPassword');
  });

  it('owner creation is only reachable through the setup link', () => {
    expect(LOGIN).toContain(".get('setup')");
    expect(LOGIN).toContain('createOwnerAccount');
    expect(LOGIN).toContain('Admin password');
  });
});

describe('secret-code admin signup is retired', () => {
  it('refuses every request with 410 and no longer reads the secret', () => {
    expect(SIGNUP).toContain('410');
    expect(SIGNUP).not.toMatch(/Deno\.env\.get\(['"]ADMIN_SIGNUP_SECRET/);
    expect(SIGNUP).not.toContain('grant_admin_role');
  });
});

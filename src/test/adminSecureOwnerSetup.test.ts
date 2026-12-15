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
const FIRST_OWNER = read('supabase/migrations/20271206040000_admin_first_owner_signup.sql');
const BOOTSTRAP = read('supabase/functions/admin-bootstrap/index.ts');
const LOGIN = read('src/pages/admin/AdminLoginPage.tsx');
const BOOTSTRAP_CLIENT = read('src/lib/adminBootstrap.ts');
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

  it('never creates an owner without a one-time setup token (no public first-owner signup)', () => {
    expect(BOOTSTRAP).not.toContain('admin_claim_first_owner');
    const tokenGateAt = BOOTSTRAP.indexOf("if (!token)");
    const createAt = BOOTSTRAP.indexOf('admin.auth.admin.createUser');
    expect(tokenGateAt).toBeGreaterThan(-1);
    expect(tokenGateAt).toBeLessThan(createAt);
    const checkAt = BOOTSTRAP.indexOf("rpc('admin_check_setup_token'");
    expect(checkAt).toBeGreaterThan(tokenGateAt);
    expect(checkAt).toBeLessThan(createAt);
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

  it('the admin page offers sign in, sign up and an owner-only sub-admin form', () => {
    expect(LOGIN).toContain(".get('setup')");
    expect(LOGIN).toContain('createOwnerAccount');
    expect(LOGIN).toContain('Admin password');
    expect(LOGIN).toContain("'Sign in'");
    expect(LOGIN).toContain("'Sign up'");
    expect(LOGIN).toContain('Sub-admin account');
    expect(LOGIN).toContain('adminTeamService.create');
  });

  it('the setup page stays open for the new owner only through a session flag', () => {
    expect(GUARD).toContain('isAdminSignupFlowActive');
    expect(GUARD).toContain('if (isAdminSignupFlowActive()) return <AdminLoginPage />');
  });
});

describe('first-run owner signup (no setup link needed)', () => {
  it('claims the owner through a service-role-only RPC', () => {
    expect(FIRST_OWNER).toContain('admin_claim_first_owner');
    expect(FIRST_OWNER).toContain('REVOKE ALL ON FUNCTION public.admin_claim_first_owner(uuid, text) FROM PUBLIC, anon, authenticated');
    expect(FIRST_OWNER).toContain('GRANT EXECUTE ON FUNCTION public.admin_claim_first_owner(uuid, text) TO service_role');
  });

  it('keeps the single-owner advisory lock and existence check', () => {
    expect(FIRST_OWNER).toContain("pg_advisory_xact_lock(hashtext('growlanzo-owner-bootstrap'))");
    expect(FIRST_OWNER).toContain("RETURN jsonb_build_object('success', false, 'error', 'An owner already exists')");
    expect(FIRST_OWNER).toContain("set_config('app.bypass_privilege_check', 'true', true)");
  });

  it('refuses token-less signup even when no owner exists', () => {
    expect(BOOTSTRAP).toContain('Owner setup requires a one-time setup link.');
    expect(BOOTSTRAP).toContain('admin_check_setup_token');
    expect(BOOTSTRAP).not.toContain('admin_claim_first_owner');
    // The token gate happens before the account is created.
    const guardAt = BOOTSTRAP.indexOf('if (!token)');
    const createAt = BOOTSTRAP.indexOf('admin.auth.admin.createUser');
    expect(guardAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(createAt);
  });

  it('the client asks the server whether the signup form should open', () => {
    expect(BOOTSTRAP_CLIENT).toContain("action: 'status'");
    expect(BOOTSTRAP_CLIENT).toContain('fetchAdminSetupStatus');
  });
});

describe('secret-code admin signup is retired', () => {
  it('refuses every request with 410 and no longer reads the secret', () => {
    expect(SIGNUP).toContain('410');
    expect(SIGNUP).not.toMatch(/Deno\.env\.get\(['"]ADMIN_SIGNUP_SECRET/);
    expect(SIGNUP).not.toContain('grant_admin_role');
  });
});

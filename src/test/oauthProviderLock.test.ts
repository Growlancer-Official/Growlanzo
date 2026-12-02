import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectForeignProviderSignIn,
  isSupportedOAuthProvider,
} from '../lib/oauthProviderGuard';

const ROOT = resolve(__dirname, '../..');
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8');

/**
 * Live case this locks: a LinkedIn account (created 2026-10-14) where a GitHub
 * sign-in on the same verified email was silently linked on 2026-11-29 and let
 * the person straight in.
 */
describe('OAuth provider lock', () => {
  const linkedinFirst = {
    provider: 'linkedin_oidc',
    created_at: '2026-10-14T13:00:20.602491Z',
    last_sign_in_at: '2026-10-14T13:00:20.602415Z',
  };
  const githubLinkedLater = {
    provider: 'github',
    created_at: '2026-11-29T07:34:54.438150Z',
    last_sign_in_at: '2026-11-29T07:34:54.438108Z',
  };

  it('blocks the reported case: LinkedIn account signed in with GitHub', () => {
    expect(detectForeignProviderSignIn([linkedinFirst, githubLinkedLater])).toEqual({
      primaryProvider: 'linkedin_oidc',
      usedProvider: 'github',
    });
  });

  it('blocks the reverse direction too', () => {
    expect(detectForeignProviderSignIn([githubLinkedLater, linkedinFirst])).toEqual({
      primaryProvider: 'linkedin_oidc',
      usedProvider: 'github',
    });
    const githubFirst = {
      ...githubLinkedLater,
      created_at: '2026-10-01T00:00:00Z',
      last_sign_in_at: '2026-10-02T00:00:00Z',
    };
    const linkedinLater = {
      ...linkedinFirst,
      created_at: '2026-11-01T00:00:00Z',
      last_sign_in_at: '2026-11-29T00:00:00Z',
    };
    expect(detectForeignProviderSignIn([githubFirst, linkedinLater])).toEqual({
      primaryProvider: 'github',
      usedProvider: 'linkedin_oidc',
    });
  });

  it('lets the account owner back in on the provider it was created with', () => {
    expect(
      detectForeignProviderSignIn([
        { ...linkedinFirst, last_sign_in_at: '2026-11-29T08:00:00Z' },
        githubLinkedLater,
      ])
    ).toBeNull();
  });

  it('never blocks a single-identity account (every new signup)', () => {
    expect(detectForeignProviderSignIn([githubLinkedLater])).toBeNull();
    expect(detectForeignProviderSignIn([])).toBeNull();
    expect(detectForeignProviderSignIn(null)).toBeNull();
    expect(detectForeignProviderSignIn(undefined)).toBeNull();
  });

  it('fails open on data it cannot order, instead of locking someone out', () => {
    expect(
      detectForeignProviderSignIn([
        { provider: 'linkedin_oidc', created_at: null, last_sign_in_at: null },
        { provider: 'github', created_at: null, last_sign_in_at: '2026-11-29T00:00:00Z' },
      ])
    ).toBeNull();
    expect(
      detectForeignProviderSignIn([
        { provider: 'linkedin_oidc', created_at: 'not-a-date', last_sign_in_at: '2026-10-14T00:00:00Z' },
        { provider: 'github', created_at: '2026-11-29T00:00:00Z', last_sign_in_at: '2026-11-29T00:00:00Z' },
      ])
    ).toBeNull();
  });

  it('does not lock a legacy email account out of its only login path', () => {
    // Older accounts were created with an email identity. Email sign-in is
    // closed, so blocking their OAuth identity would lock them out for good.
    expect(
      detectForeignProviderSignIn([
        { provider: 'email', created_at: '2026-01-01T00:00:00Z', last_sign_in_at: '2026-01-01T00:00:00Z' },
        { provider: 'github', created_at: '2026-11-29T00:00:00Z', last_sign_in_at: '2026-11-29T00:00:00Z' },
      ])
    ).toBeNull();
  });

  it('ignores identities from providers this product does not offer', () => {
    expect(
      detectForeignProviderSignIn([
        { provider: 'google', created_at: '2026-01-01T00:00:00Z', last_sign_in_at: '2026-11-29T00:00:00Z' },
        { provider: 'github', created_at: '2026-11-29T00:00:00Z', last_sign_in_at: '2026-11-29T00:00:00Z' },
      ])
    ).toBeNull();
    expect(isSupportedOAuthProvider('github')).toBe(true);
    expect(isSupportedOAuthProvider('linkedin_oidc')).toBe(true);
    expect(isSupportedOAuthProvider('email')).toBe(false);
    expect(isSupportedOAuthProvider(null)).toBe(false);
  });
});

describe('the callback enforces the lock before anything else happens', () => {
  const CALLBACK = read('src/pages/AuthCallbackPage.tsx');

  it('imports and uses the guard', () => {
    expect(CALLBACK).toContain("from '../lib/oauthProviderGuard'");
    expect(CALLBACK).toContain('detectForeignProviderSignIn(signInIdentities, usedProviderHint)');
    // The provider that actually authenticated comes from the breadcrumb, NOT
    // from identity.last_sign_in_at (which GoTrue never updates per sign-in).
    expect(CALLBACK).toContain("readOAuthAttempt()?.provider ??");
    expect(CALLBACK).toContain("localStorage.getItem('growlancer_oauth_provider')");
    // An empty identity list must be re-read from /user, never trusted as
    // "one identity" (that would fail open on the exact case this fixes).
    expect(CALLBACK).toContain("signInIdentities = fullUser?.user?.identities ?? []");
  });

  it('ends the session and shows the provider screen instead of the dashboard', () => {
    expect(CALLBACK).toMatch(/setMismatch\(\{ kind: 'already_exists', existingProvider: foreign\.primaryProvider \}\)/);
    expect(CALLBACK).toMatch(/setStatus\('provider_mismatch'\)/);
    // A local sign-out is what actually makes the lock real for this browser.
    const guardIndex = CALLBACK.indexOf('detectForeignProviderSignIn(signInIdentities, usedProviderHint)');
    const signOutIndex = CALLBACK.indexOf("signOut({ scope: 'local' })", guardIndex);
    expect(guardIndex).toBeGreaterThan(-1);
    expect(signOutIndex).toBeGreaterThan(guardIndex);
  });

  it('runs before profile creation, role correction and the welcome emails', () => {
    const guardIndex = CALLBACK.indexOf('detectForeignProviderSignIn(signInIdentities, usedProviderHint)');
    for (const later of [
      'let profile = authUser?.id ? await fetchUserProfile',
      'detectSecondAccount(authUser.email)',
      'emailNotificationService.welcomeAccount(',
      'redirectAfterAuth(',
    ]) {
      const index = CALLBACK.indexOf(later);
      expect(index, `${later} should come after the provider lock`).toBeGreaterThan(guardIndex);
    }
  });

  it('tells the visitor that other providers are switched off, not that they were hacked', () => {
    expect(CALLBACK).toContain('Signing in with a different provider is switched off on Growlanzo');
    expect(CALLBACK).toContain('No second account was created');
    expect(CALLBACK).toContain('your profile, contracts and payouts are untouched');
    // GoTrue attaches the second identity BEFORE this page runs, so the screen
    // must never claim the account was untouched — that sentence was false in
    // the auto-link path and is now locked out.
    expect(CALLBACK).not.toContain('nothing on your account changed');
  });
});

describe('the lock trusts the provider that actually signed in', () => {
  // Live case (2026-12-02): mirankhan1542@gmail.com carries linkedin_oidc
  // (created 2026-10-14) plus a github identity auto-linked on 2026-11-30.
  // `identity.last_sign_in_at` is never updated by GoTrue, so it always points
  // at the newer identity — the GitHub link — no matter which provider the
  // person just used. Tapping LinkedIn therefore hit "your account is already
  // on LinkedIn" and could never get in.
  const linkedinPrimary = {
    provider: 'linkedin_oidc',
    created_at: '2026-10-14T13:00:20.602491Z',
    last_sign_in_at: '2026-10-14T13:00:20.602415Z',
  };
  const githubLinkedLater = {
    provider: 'github',
    created_at: '2026-11-30T10:42:17.570308Z',
    last_sign_in_at: '2026-11-30T10:42:17.570213Z',
  };

  it('lets the primary provider through even though the link looks newer', () => {
    expect(
      detectForeignProviderSignIn([linkedinPrimary, githubLinkedLater], 'linkedin_oidc')
    ).toBeNull();
  });

  it('still blocks the provider that was auto-linked', () => {
    expect(
      detectForeignProviderSignIn([linkedinPrimary, githubLinkedLater], 'github')
    ).toEqual({ primaryProvider: 'linkedin_oidc', usedProvider: 'github' });
  });

  it('ignores a hint for a provider this account does not have', () => {
    // A stray breadcrumb must not invent a provider, nor block on nothing.
    expect(
      detectForeignProviderSignIn([githubLinkedLater], 'linkedin_oidc')
    ).toBeNull();
    const allowed = detectForeignProviderSignIn(
      [{ ...linkedinPrimary, provider: 'linkedin_oidc' }, githubLinkedLater],
      'google' as never
    );
    expect(allowed).toEqual({ primaryProvider: 'linkedin_oidc', usedProvider: 'github' });
  });

  it('keeps the timestamp fallback for a callback without a breadcrumb', () => {
    expect(
      detectForeignProviderSignIn([linkedinPrimary, githubLinkedLater], null)
    ).toEqual({ primaryProvider: 'linkedin_oidc', usedProvider: 'github' });
  });
});

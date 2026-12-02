/**
 * OAuth provider lock.
 *
 * The bug this exists for (reported from live use): an account created with
 * LinkedIn could be entered by pressing "Continue with GitHub" on the same
 * verified email. The person expected to be told "your account is on LinkedIn"
 * — instead GoTrue silently attached the GitHub identity to the LinkedIn user
 * and signed them straight in.
 *
 * Supabase Auth links identities with the same verified email to one user by
 * design ("automatic linking", supabase.com/docs/guides/auth/auth-identity-linking),
 * and there is no hosted project setting that turns it off — confirmed by the
 * Supabase maintainers (github.com/orgs/supabase/discussions/53448 and #52241).
 * So the link is created server-side before this app sees the session; what the
 * app controls is whether that session is allowed to continue.
 *
 * Rules, and why each one is a rule:
 *
 *  - The PRIMARY provider is the identity created first for the user. That is
 *    the provider the account was actually created with, and the one the
 *    product promises to name in "your account is on X" screens.
 *  - The USED provider is the identity with the newest `last_sign_in_at` — the
 *    one that just authenticated. Reading it from the identities (not from
 *    `app_metadata.provider`, which can lag after a link) keeps this truthful.
 *  - Only the two OAuth providers Growlanzo offers can block. An account whose
 *    first identity is a legacy email identity is NOT blocked from OAuth: that
 *    person has no OAuth account of their own, and blocking would lock them
 *    out entirely now that email sign-in is closed.
 *  - No identities / unreadable data fails OPEN (no block). A guard that can
 *    lock a legitimate user out of their own account on a malformed response is
 *    worse than the silent link it prevents.
 *
 * Why this is a client-side guard: the identity is already linked by the time
 * the callback runs, and the only supported way to remove it needs the service
 * role. Blocking the session means no dashboard, no data, no actions. Someone
 * editing their own client could get past the screen, but only into their OWN
 * account — which they can already reach with the original provider. It is not
 * a privilege boundary, it is a "don't sign people into an account they did not
 * mean to use" boundary.
 */

export type OAuthProvider = 'github' | 'linkedin_oidc';

/** The subset of a GoTrue identity this guard reads. */
export interface SignInIdentity {
  provider?: string | null;
  created_at?: string | null;
  last_sign_in_at?: string | null;
}

export interface ForeignProviderSignIn {
  /** Provider the account was created with — the one to sign in with. */
  primaryProvider: OAuthProvider;
  /** Provider that just authenticated and must not be allowed in. */
  usedProvider: OAuthProvider;
}

/** The two providers Growlanzo offers, anything else is ignored. */
export function isSupportedOAuthProvider(
  provider: string | null | undefined
): provider is OAuthProvider {
  return provider === 'github' || provider === 'linkedin_oidc';
}

function time(value: string | null | undefined): number {
  if (!value) return Number.NaN;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function supported(identities: readonly SignInIdentity[]): { provider: OAuthProvider; created: number; used: number }[] {
  const rows: { provider: OAuthProvider; created: number; used: number }[] = [];
  for (const identity of identities) {
    if (!isSupportedOAuthProvider(identity.provider)) continue;
    rows.push({
      provider: identity.provider,
      created: time(identity.created_at),
      used: time(identity.last_sign_in_at),
    });
  }
  return rows;
}

/**
 * Returns the mismatch when the provider that just signed in is not the one the
 * account was created with. `null` means "let this session through".
 *
 * `usedProviderHint` is the provider the browser says it just used (the value
 * written immediately before leaving for the provider page). It is the truthful
 * answer to "which provider just authenticated", and it is REQUIRED here
 * because GoTrue does not maintain `identity.last_sign_in_at` per sign-in:
 *
 *   measured against the live project 2026-12-02 — created an email user,
 *   signed in with a password grant, re-read the admin user: `auth.users.
 *   last_sign_in_at` advanced, `auth.identities.last_sign_in_at` did not move
 *   (it stays at the identity's creation time). So sorting identities by it
 *   really answers "which identity was created most recently" — and after
 *   Supabase's automatic link that is the OTHER provider. That made the lock
 *   block the account's own provider forever (tap LinkedIn → "your account is
 *   on LinkedIn"), which is the live "LinkedIn se account nahi ban raha,
 *   already exists" report.
 *
 * The timestamp stays only as a fallback for a callback opened without the
 * breadcrumb (a direct hit on /auth/callback, a different browser).
 */
export function detectForeignProviderSignIn(
  identities: readonly SignInIdentity[] | null | undefined,
  usedProviderHint?: OAuthProvider | null
): ForeignProviderSignIn | null {
  if (!Array.isArray(identities) || identities.length < 2) return null;

  const rows = supported(identities);
  if (rows.length < 2) return null;

  // Primary = earliest identity. A missing/unparseable timestamp cannot order
  // anything, so it never wins and never blocks.
  const dated = rows.filter((row) => Number.isFinite(row.created));
  if (dated.length < 2) return null;
  dated.sort((a, b) => a.created - b.created || a.provider.localeCompare(b.provider));
  const primary = dated[0];

  // Used = the provider that just authenticated. The hint wins when it names an
  // identity this account actually has; otherwise fall back to the newest
  // timestamp (best effort, and never a reason to block on its own).
  const hinted =
    usedProviderHint && isSupportedOAuthProvider(usedProviderHint)
      ? rows.find((row) => row.provider === usedProviderHint)
      : undefined;
  let used: { provider: OAuthProvider; created: number; used: number };
  if (hinted) {
    used = hinted;
  } else {
    const usedRows = rows.filter((row) => Number.isFinite(row.used));
    if (usedRows.length < 1) return null;
    usedRows.sort((a, b) => b.used - a.used || a.provider.localeCompare(b.provider));
    used = usedRows[0];
  }

  if (primary.provider === used.provider) return null;
  return { primaryProvider: primary.provider, usedProvider: used.provider };
}

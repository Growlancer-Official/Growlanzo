import { useEffect, useState, ReactNode } from 'react';
import { supabase, clearSupabaseAuthStorage } from '../lib/supabase';
import { AdminLoginPage } from '../pages/admin/AdminLoginPage';
import { isAdminSignupFlowActive } from '../lib/adminSignupFlow';

interface AdminSession {
  id: string;
  email: string;
  name: string;
}

// ── localStorage helpers ─────────────────────────────────────────────────────

const ADMIN_SESSION_KEY = 'growlancer_admin_session';

function saveAdminSession(admin: AdminSession): void {
  try {
    localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(admin));
  } catch {
    // localStorage unavailable (private browsing, etc.)
  }
}

function loadAdminSession(): AdminSession | null {
  try {
    const raw = localStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminSession;
    if (parsed && parsed.id && parsed.email) return parsed;
    return null;
  } catch {
    return null;
  }
}

function clearAdminSession(): void {
  try {
    localStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    // noop
  }
}

// ── Profile row type (subset used by admin checks) ────────────────────────────

interface ProfileAdminRow {
  id: string;
  email: string | null;
  name: string | null;
  role: string | null;
  is_admin: boolean | null;
}

/**
 * AdminAuthGuard — server-side authorization only.
 *
 * Every console render is preceded by a Supabase session check plus a
 * profiles_private.is_admin / profiles.role read under RLS. The localStorage
 * copy of the admin session is display-only (the header name); it can never
 * authorize the console. Shows the login page otherwise.
 */
export function AdminAuthGuard({ children }: { children: ReactNode }) {
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let granted = false;
    let pendingTimer: number | undefined;

    // A hard reload starts before supabase-js has restored the persisted
    // session, so getSession() can answer null for a moment. The guard keeps
    // the cached admin session for the first paint and only signs out when a
    // check proves the account is not an admin, or no token exists at all.
    const hasStoredAuthToken = (): boolean => {
      try {
        // Supabase keeps an (empty) key after sign-out, so the key alone is not
        // proof of a session — require an actual access/refresh token inside.
        return Object.keys(localStorage).some((k) => {
          if (!k.startsWith('sb-') || !k.endsWith('-auth-token')) return false;
          const raw = localStorage.getItem(k);
          if (!raw) return false;
          try {
            const parsed = JSON.parse(raw);
            return Boolean(
              parsed?.access_token ||
              parsed?.refresh_token ||
              parsed?.currentSession?.access_token ||
              parsed?.session?.access_token,
            );
          } catch {
            return false;
          }
        });
      } catch {
        return false;
      }
    };

    const forceSignOut = (): void => {
      if (cancelled) return;
      setAuthorized(false);
      setChecking(false);
      clearAdminSession();
    };

    // Transient failures (offline, slow RLS) must not close a verified console.
    const softSignOut = (): void => {
      if (cancelled || granted) return;
      forceSignOut();
    };

    const checkAdminStatus = async (userId?: string, attempt = 0): Promise<void> => {
      try {
        if (!userId) {
          const authResult = await supabase.auth.getSession();
          const session = authResult.data?.session ?? null;
          if (!session?.user) {
            softSignOut();
            return;
          }
          userId = session.user.id;
        }

        // Admin accounts are email + password only. An OAuth (GitHub/LinkedIn)
        // session must never reach the console, even if its email happens to
        // match an admin row (identity linking). Send it back to the login page.
        try {
          const { data: authUserData } = await supabase.auth.getUser();
          const provider = authUserData?.user?.app_metadata?.provider;
          if (provider && provider !== 'email') {
            forceSignOut();
            return;
          }
        } catch {
          // Transient failure — do not lock out on a network blip.
        }

        // Check admin status — first by ID, then fallback to email (handles ID mismatch)
        let profile: ProfileAdminRow | null = null;

        const { data: pubProfile, error: pubErr } = await supabase
          .from('profiles')
          .select('id, name, role')
          .eq('id', userId)
          .maybeSingle();
        const { data: privProfile, error: privErr } = await supabase
          .from('profiles_private')
          .select('id, email, is_admin')
          .eq('id', userId)
          .maybeSingle();
        // A failed/aborted read during a reload is NOT proof of "not an admin".
        // Treat it as transient (retry, then keep any cached session) instead of
        // signing the console out on a 401/network blip.
        if (pubErr || privErr) {
          throw new Error(pubErr?.message || privErr?.message || 'Admin profile read failed');
        }
        const profileById = pubProfile && privProfile ? { ...pubProfile, email: privProfile.email, is_admin: privProfile.is_admin } : null;

        if (profileById) {
          profile = profileById as ProfileAdminRow;
        }

        const isLegacyAdmin = profile?.is_admin === true;
        const hasAdminRole = profile?.role === 'admin';
        const isAdmin = isLegacyAdmin || hasAdminRole;

        if (isAdmin && profile) {
          granted = true;
          window.clearTimeout(pendingTimer);
          const adminSession: AdminSession = {
            id: profile.id,
            email: profile.email || '',
            name: profile.name || 'Admin',
          };
          saveAdminSession(adminSession);
          if (!cancelled) { setAuthorized(true); setChecking(false); }
        } else if (profile) {
          // A real profile row that is not an admin — this is a definitive answer.
          forceSignOut();
        } else {
          // No row and no error: likely still restoring; never hang on it.
          softSignOut();
        }
      } catch {
        // Retry twice, then stop blocking the console on "Authenticating...".
        if (cancelled || granted) return;
        if (attempt < 2) {
          window.setTimeout(() => { if (!cancelled) void checkAdminStatus(userId, attempt + 1); }, 1200);
          return;
        }
        softSignOut();
      }
    };

    const waitForSessionRestore = (): void => {
      window.clearTimeout(pendingTimer);
      pendingTimer = window.setTimeout(() => softSignOut(), 4000);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        forceSignOut();
        return;
      }
      if (session?.user) {
        window.clearTimeout(pendingTimer);
        void checkAdminStatus(session.user.id);
        return;
      }
      if (event === 'INITIAL_SESSION') {
        if (hasStoredAuthToken()) waitForSessionRestore();
        else forceSignOut();
      }
    });

    // Resolve the session we may already have; never refresh it manually — the
    // client owns refresh-token rotation and a second refresh can revoke it.
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (data.session?.user) {
        window.clearTimeout(pendingTimer);
        await checkAdminStatus(data.session.user.id);
        return;
      }
      if (hasStoredAuthToken()) waitForSessionRestore();
      else forceSignOut();
    })();

    return () => { cancelled = true; window.clearTimeout(pendingTimer); subscription.unsubscribe(); };
  }, []);

  if (checking || authorized === null) {
    return (
      <div className="min-h-screen bg-[#0F172A] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#24BA35]" />
          <p className="text-[#6A716B] text-sm">Authenticating...</p>
        </div>
      </div>
    );
  }

  if (!authorized) return <AdminLoginPage />;

  // New owner onboarding: the signup page clears this flag when the owner
  // opens the console. Until then the account-setup page stays visible so the
  // owner can add the first sub-admins without leaving the flow.
  if (isAdminSignupFlowActive()) return <AdminLoginPage />;

  return <>{children}</>;
}

/** Check if admin is logged in (sync). */
// eslint-disable-next-line react-refresh/only-export-components
export function isAdminLoggedIn(): boolean {
  return loadAdminSession() !== null;
}

/** Get current admin user info. */
// eslint-disable-next-line react-refresh/only-export-components
export function getAdminSession(): { email: string; label: string } | null {
  const session = loadAdminSession();
  if (!session) return null;
  return { email: session.email, label: session.name };
}

/** Log out of admin session. */
// eslint-disable-next-line react-refresh/only-export-components
export async function adminLogout(): Promise<void> {
  await supabase.auth.signOut().catch(() => {});
  // 🔥 Force-clear the persisted Supabase session too — a stale/deleted-user
  // token would otherwise survive signOut and re-log the browser in.
  clearSupabaseAuthStorage();
  clearAdminSession();
  window.location.href = '/admin';
}

import { useEffect, useState, ReactNode } from 'react';
import { supabase, clearSupabaseAuthStorage } from '../lib/supabase';
import { AdminLoginPage } from '../pages/admin/AdminLoginPage';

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
 * AdminAuthGuard — Auth via Supabase session + profiles.role = 'admin'.
 * Shows login page if not authenticated, renders children if admin.
 */
export function AdminAuthGuard({ children }: { children: ReactNode }) {
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;

    // A hard reload starts before supabase-js has restored the persisted
    // session: getSession() can answer null for a moment and the guard would
    // flash the login form for an admin who is still signed in. Only give up
    // when no stored token exists at all; otherwise wait for the auth event.
    const hasStoredAuthToken = (): boolean => {
      try {
        return Object.keys(localStorage).some((k) => k.startsWith('sb-') && k.endsWith('-auth-token'));
      } catch {
        return false;
      }
    };

    let refreshStarted = false;
    // Once any concurrent check has granted access, a slower retry/refresh path
    // must never overwrite that with the login form.
    let granted = false;

    const checkAdminStatus = async (userId?: string, attempt = 0): Promise<void> => {
      try {
        if (!userId) {
          const authResult = await supabase.auth.getSession();
          const session = authResult.data?.session ?? null;
          if (!session?.user) {
            if (!cancelled) { setAuthorized(false); setChecking(false); clearAdminSession(); }
            return;
          }
          userId = session.user.id;
        }

        // Check admin status — first by ID, then fallback to email (handles ID mismatch)
        let profile: ProfileAdminRow | null = null;

        const { data: pubProfile } = await supabase
          .from('profiles')
          .select('id, name, role')
          .eq('id', userId)
          .maybeSingle();
        const { data: privProfile } = await supabase
          .from('profiles_private')
          .select('id, email, is_admin')
          .eq('id', userId)
          .maybeSingle();
        const profileById = pubProfile && privProfile ? { ...pubProfile, email: privProfile.email, is_admin: privProfile.is_admin } : null;

        if (profileById) {
          profile = profileById as ProfileAdminRow;
        }

        const isLegacyAdmin = profile?.is_admin === true;
        const hasAdminRole = profile?.role === 'admin';
        let isAdmin = isLegacyAdmin || hasAdminRole;

        // Fallback: check by email if not found by ID
        if (!isAdmin) {
          const { data: sessionData } = await supabase.auth.getSession();
          const userEmail = sessionData.session?.user?.email;
          if (userEmail) {
            const { data: privByEmail } = await supabase
              .from('profiles_private')
              .select('id, is_admin')
              .eq('email', userEmail)
              .maybeSingle();
          const profileByEmail = privByEmail ? { ...privByEmail, email: userEmail, name: '', role: '' as const } : null;

            if (profileByEmail) {
              const emailProfile = profileByEmail as ProfileAdminRow;
              const emailIsLegacyAdmin = emailProfile.is_admin === true;
              const emailHasAdminRole = emailProfile.role === 'admin';
              if (emailIsLegacyAdmin || emailHasAdminRole) {
                profile = emailProfile;
                isAdmin = true;
              }
            }
          }
        }

        if (isAdmin && profile) {
          granted = true;
          const adminSession: AdminSession = {
            id: profile.id,
            email: profile.email || '',
            name: profile.name || 'Admin',
          };
          saveAdminSession(adminSession);
          if (!cancelled) { setAuthorized(true); setChecking(false); }
        } else {
          clearAdminSession();
          if (!cancelled) { setAuthorized(false); setChecking(false); }
        }
      } catch {
        // A transient network/RLS failure must not hang the console on
        // "Authenticating...": retry twice, then fall back to the login form.
        if (cancelled || granted) return;
        if (attempt < 2 && hasStoredAuthToken()) {
          window.setTimeout(() => { if (!cancelled) void checkAdminStatus(userId, attempt + 1); }, 1200);
          return;
        }
        setAuthorized(false);
        setChecking(false);
        clearAdminSession();
      }
    };

    // Hard reloads can hand back a stored token before the session is usable.
    // Refresh it once instead of waiting forever for an event that already fired.
    const resolveStoredSession = async (): Promise<void> => {
      if (refreshStarted || granted) return;
      refreshStarted = true;
      try {
        const { data } = await supabase.auth.refreshSession();
        if (cancelled) return;
        if (data.session?.user) {
          await checkAdminStatus(data.session.user.id);
          return;
        }
      } catch {
        // fall through to the signed-out state
      }
      if (cancelled || granted) return;
      setAuthorized(false);
      setChecking(false);
      clearAdminSession();
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        if (session?.user) {
          void checkAdminStatus(session.user.id);
        } else if (event === 'INITIAL_SESSION' && !cancelled) {
          if (hasStoredAuthToken()) {
            void resolveStoredSession();
          } else {
            setAuthorized(false);
            setChecking(false);
            clearAdminSession();
          }
        }
      } else if (event === 'SIGNED_OUT') {
        if (!cancelled) { setAuthorized(false); setChecking(false); clearAdminSession(); }
      }
    });

    // Resolve the session we may already have; keep "Authenticating..." while a
    // stored token exists so the refresh/INITIAL_SESSION event can land.
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (data.session?.user) {
        await checkAdminStatus(data.session.user.id);
      } else if (hasStoredAuthToken()) {
        await resolveStoredSession();
      } else {
        setAuthorized(false);
        setChecking(false);
        clearAdminSession();
      }
    })();

    return () => { cancelled = true; subscription.unsubscribe(); };
  }, []);

  if (checking || authorized === null) {
    return (
      <div className="min-h-screen bg-[#0F172A] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-500" />
          <p className="text-slate-400 text-sm">Authenticating...</p>
        </div>
      </div>
    );
  }

  if (!authorized) return <AdminLoginPage />;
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

// ────────────────────────────────────────────────────────────────────────────
// admin-bootstrap — server-side creation of the platform owner
//
// Actions (POST):
//   status                        → { owner_exists } so /admin knows whether the
//                                   signup form should be offered.
//   { token, name, email, password } → one-time setup link path.
//   { name, email, password }        → first-run path: accepted only while no
//                                   owner exists at all.
//
// There is no verification code and no email step: the auth account is created
// already confirmed. The browser never sees the service-role key.
//
// Security:
//   • The token is validated BEFORE any account is created, and re-validated
//     atomically inside `admin_claim_owner_setup()` (advisory lock + burn).
//   • Without a token the server refuses as soon as an owner exists, and
//     `admin_claim_first_owner()` re-checks that under the same advisory lock.
//   • The RPC refuses if an owner already exists, so this path can never add a
//     second owner or be replayed after setup.
//   • A failed grant deletes the just-created auth user — no half-made account.
//   • Passwords are never logged or stored by this function; Supabase Auth hashes
//     them. The service-role key never leaves the server.
// ────────────────────────────────────────────────────────────────────────────

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getCorsHeaders } from '../_shared/cors.ts';

const json = (body: unknown, status: number, cors: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Abuse guard: 5 attempts per IP per hour. The token itself is the real gate. */
const WINDOW_MS = 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const attempts = new Map<string, number[]>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const hits = (attempts.get(ip) ?? []).filter((t) => t > now - WINDOW_MS);
  if (hits.length >= MAX_ATTEMPTS) return true;
  hits.push(now);
  attempts.set(ip, hits);
  return false;
}

function validatePassword(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 72) return 'Password must be 72 characters or fewer.';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const cors = getCorsHeaders(origin);

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ success: false, error: 'Method not allowed' }, 405, cors);

  const ip = (req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || 'unknown')
    .split(',')[0]
    .trim();

  try {
    let body: Record<string, unknown> = {};
    try { body = await req.json(); } catch { /* empty body */ }

    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    );

    // ── 0. Public setup status (not rate-limited; it creates nothing) ─────
    if (String(body?.action || '') === 'status') {
      const { count, error: countError } = await admin
        .from('profiles_private')
        .select('id', { count: 'exact', head: true })
        .eq('is_super_admin', true);
      if (countError) {
        console.error('[admin-bootstrap] status lookup failed:', countError.message);
        return json({ success: false, error: 'Could not check setup status' }, 500, cors);
      }
      return json({ success: true, owner_exists: (count ?? 0) > 0 }, 200, cors);
    }

    if (rateLimited(ip)) {
      return json({ success: false, error: 'Too many setup attempts. Try again later.' }, 429, cors);
    }

    const token = String(body?.token || '').trim();
    const name = String(body?.name || '').trim();
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');

    if (name.length < 2 || name.length > 80) {
      return json({ success: false, error: 'Enter your full name (2–80 characters).' }, 400, cors);
    }
    if (!EMAIL_RE.test(email)) {
      return json({ success: false, error: 'Enter a valid email address.' }, 400, cors);
    }
    const passwordError = validatePassword(password);
    if (passwordError) {
      return json({ success: false, error: passwordError }, 400, cors);
    }

    // 1. Gate the request before creating anything.
    if (token) {
      // Setup link path: reject a dead/used token.
      const { data: tokenValid, error: tokenError } = await admin
        .rpc('admin_check_setup_token', { p_token: token });
      if (tokenError) {
        console.error('[admin-bootstrap] token check failed:', tokenError.message);
        return json({ success: false, error: 'Could not verify the setup link' }, 500, cors);
      }
      if (tokenValid !== true) {
        return json({ success: false, error: 'This setup link is invalid or has expired.' }, 401, cors);
      }
    } else {
      // First-run path: only while no owner exists. The claim RPC re-checks it
      // under the advisory lock, so a race still produces exactly one owner.
      const { count, error: ownerError } = await admin
        .from('profiles_private')
        .select('id', { count: 'exact', head: true })
        .eq('is_super_admin', true);
      if (ownerError) {
        console.error('[admin-bootstrap] owner lookup failed:', ownerError.message);
        return json({ success: false, error: 'Could not check whether an owner exists' }, 500, cors);
      }
      if ((count ?? 0) > 0) {
        return json({
          success: false,
          error: 'An owner account already exists. Sign in instead, or use a setup link.',
        }, 409, cors);
      }
    }

    // 2. Create the confirmed auth account (no email verification step).
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name, full_name: name, role: 'admin' },
    });

    if (createError || !created?.user) {
      const message = createError?.message || 'Could not create the owner account';
      const alreadyExists = /already|registered|exists/i.test(message);
      console.error('[admin-bootstrap] createUser failed:', message);
      return json({
        success: false,
        error: alreadyExists
          ? 'An account with this email already exists. Sign in with it instead, or use a different email.'
          : message,
      }, alreadyExists ? 409 : 500, cors);
    }

    const userId = created.user.id;

    // 3. Atomic claim: grants exactly one owner (and burns the token if used).
    const { data: claim, error: claimError } = token
      ? await admin.rpc('admin_claim_owner_setup', {
          p_token: token,
          p_user_id: userId,
          p_name: name,
        })
      : await admin.rpc('admin_claim_first_owner', {
          p_user_id: userId,
          p_name: name,
        });

    const claimResult = claim as { success?: boolean; error?: string } | null;
    if (claimError || !claimResult?.success) {
      const { error: cleanupError } = await admin.auth.admin.deleteUser(userId);
      if (cleanupError) {
        console.error('[admin-bootstrap] rollback failed for', userId, cleanupError.message);
      }
      console.error('[admin-bootstrap] claim failed:', claimError?.message || claimResult?.error);
      return json({
        success: false,
        error: claimError?.message || claimResult?.error || 'Could not grant owner access',
      }, 400, cors);
    }

    return json({ success: true, user_id: userId }, 200, cors);
  } catch (error) {
    console.error('[admin-bootstrap] Error:', error);
    return json({
      success: false,
      error: error instanceof Error ? error.message : 'Internal server error',
    }, 500, cors);
  }
});

// ────────────────────────────────────────────────────────────────────────────
// admin-team — owner-only admin account management
//
// Actions (POST):
//   create  { name, email, password }  → creates a confirmed auth account and
//                                        grants the sub-admin tier
//   revoke  { userId }                 → removes admin access, restores the
//                                        account's previous role
//
// Authorization is decided server-side on every call (AGENTS §3.4):
//   1. the bearer token must resolve to a real auth user (auth.getUser());
//   2. profiles_private must say is_admin = true  (admins only);
//   3. profiles_private must say is_super_admin = true (the platform owner).
// A sub-admin can do everything an admin can, but cannot create or remove
// admins. The secret code path (admin-signup) is untouched and still grants a
// plain admin — never the owner tier.
//
// The caller never supplies a user id for `create`: the account is created from
// the email the owner typed, and its password is never stored or logged here.
// ────────────────────────────────────────────────────────────────────────────

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getCorsHeaders } from '../_shared/cors.ts';

const json = (body: unknown, status: number, cors: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Basic abuse guard: an owner cannot create an unbounded number of accounts. */
const CREATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_CREATES_PER_WINDOW = 20;
const createLog = new Map<string, number[]>();

function createRateLimited(userId: string): boolean {
  const now = Date.now();
  const hits = (createLog.get(userId) ?? []).filter((t) => t > now - CREATE_WINDOW_MS);
  if (hits.length >= MAX_CREATES_PER_WINDOW) return true;
  hits.push(now);
  createLog.set(userId, hits);
  return false;
}

function validatePassword(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters.';
  }
  if (password.length > 72) {
    return 'Password must be 72 characters or fewer.';
  }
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

  try {
    // ── 1. Real session ────────────────────────────────────────────────────
    const anonClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } },
    );
    const { data: { user }, error: authError } = await anonClient.auth.getUser();
    if (authError || !user) {
      return json({ success: false, error: 'Authentication required' }, 401, cors);
    }

    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    );

    // ── 2. Admin + owner gate (server-side) ────────────────────────────────
    const { data: caller, error: callerErr } = await admin
      .from('profiles_private')
      .select('is_admin, is_super_admin, email')
      .eq('id', user.id)
      .maybeSingle();

    if (callerErr) {
      console.error('[admin-team] caller lookup failed:', callerErr);
      return json({ success: false, error: 'Could not verify admin access' }, 500, cors);
    }
    if (caller?.is_admin !== true) {
      return json({ success: false, error: 'Admin access required' }, 403, cors);
    }
    if (caller?.is_super_admin !== true) {
      return json({
        success: false,
        error: 'Only the platform owner can manage admin accounts',
      }, 403, cors);
    }

    let body: Record<string, unknown> = {};
    try { body = await req.json(); } catch { /* empty body */ }

    const action = String(body?.action || '');

    // ── 3. Create a sub-admin ─────────────────────────────────────────────
    if (action === 'create') {
      if (createRateLimited(user.id)) {
        return json({ success: false, error: 'Too many admin accounts created recently. Try again later.' }, 429, cors);
      }

      const name = String(body?.name || '').trim();
      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');

      if (name.length < 2 || name.length > 80) {
        return json({ success: false, error: 'Enter the admin’s full name (2–80 characters).' }, 400, cors);
      }
      if (!EMAIL_RE.test(email)) {
        return json({ success: false, error: 'Enter a valid email address.' }, 400, cors);
      }
      const passwordError = validatePassword(password);
      if (passwordError) {
        return json({ success: false, error: passwordError }, 400, cors);
      }

      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { name, full_name: name, role: 'admin' },
      });

      if (createError || !created?.user) {
        const message = createError?.message || 'Could not create the admin account';
        const alreadyExists = /already|registered|exists/i.test(message);
        console.error('[admin-team] createUser failed:', message);
        return json({
          success: false,
          error: alreadyExists
            ? 'An account with this email already exists. Use a different email for the sub-admin.'
            : message,
        }, alreadyExists ? 409 : 500, cors);
      }

      const newUserId = created.user.id;

      // The auth.users trigger creates the profile rows; this grants the flag.
      const { data: grant, error: grantError } = await admin.rpc('admin_grant_sub_admin', {
        p_user_id: newUserId,
        p_created_by: user.id,
      });

      const grantResult = grant as { success?: boolean; error?: string } | null;
      if (grantError || !grantResult?.success) {
        // Never leave a half-created admin account behind.
        const { error: cleanupError } = await admin.auth.admin.deleteUser(newUserId);
        if (cleanupError) {
          console.error('[admin-team] rollback failed for', newUserId, cleanupError.message);
        }
        console.error('[admin-team] grant failed:', grantError?.message || grantResult?.error);
        return json({
          success: false,
          error: grantError?.message || grantResult?.error || 'Could not grant admin access',
        }, 500, cors);
      }

      const { error: eventError } = await admin.from('admin_team_events').insert({
        action: 'created',
        admin_id: newUserId,
        email,
        actor_id: user.id,
      });
      if (eventError) console.error('[admin-team] event insert failed:', eventError.message);

      return json({
        success: true,
        member: {
          id: newUserId,
          email,
          name,
          role: 'admin',
          is_super_admin: false,
        },
      }, 200, cors);
    }

    // ── 4. Revoke a sub-admin ─────────────────────────────────────────────
    if (action === 'revoke') {
      const userId = String(body?.userId || '').trim();
      if (!userId) {
        return json({ success: false, error: 'userId is required' }, 400, cors);
      }
      if (userId === user.id) {
        return json({ success: false, error: 'You cannot revoke your own owner access' }, 400, cors);
      }

      const { data: target } = await admin
        .from('profiles_private')
        .select('is_admin, is_super_admin, email')
        .eq('id', userId)
        .maybeSingle();

      const { data: revoke, error: revokeError } = await admin.rpc('admin_revoke_sub_admin', {
        p_user_id: userId,
      });

      const revokeResult = revoke as { success?: boolean; error?: string } | null;
      if (revokeError || !revokeResult?.success) {
        console.error('[admin-team] revoke failed:', revokeError?.message || revokeResult?.error);
        return json({
          success: false,
          error: revokeError?.message || revokeResult?.error || 'Could not revoke admin access',
        }, 400, cors);
      }

      const { error: eventError } = await admin.from('admin_team_events').insert({
        action: 'revoked',
        admin_id: userId,
        email: target?.email ?? null,
        actor_id: user.id,
      });
      if (eventError) console.error('[admin-team] event insert failed:', eventError.message);

      return json({ success: true }, 200, cors);
    }

    return json({ success: false, error: 'Invalid action' }, 400, cors);
  } catch (error) {
    console.error('[admin-team] Error:', error);
    return json({
      success: false,
      error: error instanceof Error ? error.message : 'Internal server error',
    }, 500, cors);
  }
});

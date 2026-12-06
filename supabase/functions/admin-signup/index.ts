// Admin Signup Edge Function — RETIRED
//
// This endpoint used to promote a signed-in account to admin when the caller
// supplied a shared secret code (ADMIN_SIGNUP_SECRET). That is a second,
// code-based door into the console and it is no longer wanted:
//
//   • The platform owner creates their own account once, through a single-use
//     setup link (supabase/functions/admin-bootstrap).
//   • The owner creates and revokes sub-admins with email + password from
//     Admin Signup → Team in the console (supabase/functions/admin-team).
//
// Both paths are owner-gated server-side and need no verification code. This
// function now refuses every request, so even a leaked old secret cannot grant
// admin. It still requires a real signed-in session so the endpoint never
// becomes an anonymous surface.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getCorsHeaders } from '../_shared/cors.ts';

const json = (body: unknown, status: number, cors: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const cors = getCorsHeaders(origin);

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ success: false, error: 'Method not allowed' }, 405, cors);

  try {
    const anonClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } },
    );
    const { data: { user }, error: authError } = await anonClient.auth.getUser();
    if (authError || !user) {
      return json({ success: false, error: 'Authentication required' }, 401, cors);
    }

    return json({
      success: false,
      error: 'Admin signup is retired. The platform owner manages admin accounts from the console.',
    }, 410, cors);
  } catch (error) {
    console.error('[admin-signup] Error:', error);
    return json({ success: false, error: 'Internal server error' }, 500, cors);
  }
});

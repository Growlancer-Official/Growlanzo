// ═══════════════════════════════════════════════════════════════════════════
// GROWLANZO — DEMO ADMIN ACCOUNT
//
// Creates (idempotently) a demo admin used only for admin-console screenshots.
// It carries the same password as the rest of the demo cast, lives under
// demo.*@growlanzo.com, and is flagged is_admin in profiles_private so the
// server-side admin guard sees it. Nothing else in production is touched.
//
//   node scripts/e2e/demo-admin.cjs
// ═══════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const STATE_FILE = path.join(ROOT, 'artifacts', 'demo', 'accounts.json');

function readEnv() {
  const out = {};
  for (const f of ['.env', '.env.local']) {
    try {
      for (const line of fs.readFileSync(path.join(ROOT, f), 'utf8').split(/\r?\n/)) {
        if (!line.includes('=') || line.trim().startsWith('#')) continue;
        const i = line.indexOf('=');
        const k = line.slice(0, i).trim();
        if (!(k in out)) out[k] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
      }
    } catch {
      /* absent */
    }
  }
  return out;
}
const ENV = readEnv();
const URL = ENV.VITE_SUPABASE_URL;
const SERVICE = ENV.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !SERVICE) throw new Error('missing Supabase URL / service role key in .env');
const H = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };

const STATE = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
const EMAIL = 'demo.admin@growlanzo.com';
const NAME = 'Growlanzo Ops';
const demoPassword = STATE.logins.c1.password;

async function rest(pathname, init = {}) {
  const r = await fetch(`${URL}/rest/v1/${pathname}`, { ...init, headers: { ...H, ...(init.headers || {}) } });
  const text = await r.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!r.ok) throw new Error(`${pathname} → ${r.status} ${String(text).slice(0, 200)}`);
  return json;
}

async function findAuthUser() {
  for (let page = 1; page <= 20; page++) {
    const r = await fetch(`${URL}/auth/v1/admin/users?page=${page}&per_page=200`, { headers: H });
    if (!r.ok) throw new Error(`list users → ${r.status}`);
    const body = await r.json();
    const users = body.users || body;
    if (!Array.isArray(users) || users.length === 0) return null;
    const hit = users.find((u) => (u.email || '').toLowerCase() === EMAIL);
    if (hit) return hit;
    if (users.length < 200) return null;
  }
  return null;
}

(async () => {
  let user = await findAuthUser();
  if (!user) {
    const r = await fetch(`${URL}/auth/v1/admin/users`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ email: EMAIL, password: demoPassword, email_confirm: true, user_metadata: { name: NAME, role: 'admin' } }),
    });
    const body = await r.json().catch(() => null);
    if (!r.ok || !body?.id) throw new Error(`create user → ${r.status} ${JSON.stringify(body).slice(0, 200)}`);
    user = body;
    console.log('created auth user', EMAIL);
  } else {
    const r = await fetch(`${URL}/auth/v1/admin/users/${user.id}`, {
      method: 'PUT',
      headers: H,
      body: JSON.stringify({ password: demoPassword, email_confirm: true, user_metadata: { name: NAME, role: 'admin' } }),
    });
    if (!r.ok) throw new Error(`update user → ${r.status}`);
    console.log('auth user exists', EMAIL);
  }

  const id = user.id;
  const profile = await rest(`profiles?select=id,role,name&id=eq.${id}`);
  if (profile.length && profile[0].name !== NAME) {
    await rest(`profiles?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ name: NAME }) });
  }

  // Browser/service-role writes cannot touch the privilege columns — the guard
  // trigger blocks them by design. Use the platform's own grant RPC, which runs
  // the bypass flag inside a SECURITY DEFINER function for service_role.
  const priv = await rest(`profiles_private?select=id,email,is_admin&id=eq.${id}`);
  if (!priv.length || priv[0].is_admin !== true) {
    const owner = (await rest('profiles_private?select=id,email&is_admin=eq.true')).find((r) => r.email === 'admin@growlancer.com');
    if (!owner) throw new Error('no owner admin row to attribute the grant to');
    const r = await fetch(`${URL}/rest/v1/rpc/admin_grant_sub_admin`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ p_user_id: id, p_created_by: owner.id }),
    });
    const body = await r.json().catch(() => null);
    if (!r.ok || body?.success !== true) throw new Error(`admin_grant_sub_admin → ${r.status} ${JSON.stringify(body).slice(0, 200)}`);
    console.log('granted sub-admin via admin_grant_sub_admin');
  } else if (priv[0].email !== EMAIL) {
    await rest(`profiles_private?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ email: EMAIL }) });
  }

  // Prove the credential works and that the row survived any trigger.
  const signIn = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ENV.VITE_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: demoPassword }),
  });
  const session = await signIn.json().catch(() => null);
  if (!session?.access_token) throw new Error(`sign-in failed → ${signIn.status} ${JSON.stringify(session).slice(0, 160)}`);
  const check = await rest(`profiles_private?select=is_admin&id=eq.${id}`);
  console.log('signed in ok; is_admin =', check[0]?.is_admin);

  STATE.logins.admin = { email: EMAIL, password: demoPassword, id, name: NAME };
  STATE.ids.admin = id;
  fs.writeFileSync(STATE_FILE, JSON.stringify(STATE, null, 2));
  console.log('wrote logins.admin to', path.relative(ROOT, STATE_FILE));
})().catch((e) => {
  console.error('✗', e.message);
  process.exit(1);
});

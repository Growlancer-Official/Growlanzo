// Read-only: what the seeded deck world actually holds right now.
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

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
    } catch { /* absent */ }
  }
  return out;
}
const ENV = readEnv();
const URL = ENV.VITE_SUPABASE_URL;
const SERVICE = ENV.SUPABASE_SERVICE_ROLE_KEY;

async function rows(q) {
  const res = await fetch(`${URL}/rest/v1/${q}`, {
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${q} → ${res.status} ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

(async () => {
  const state = JSON.parse(fs.readFileSync(path.join(ROOT, 'artifacts', 'pitch-deck', 'state.json'), 'utf8'));
  const ids = Object.fromEntries(Object.entries(state.accounts).map(([e, a]) => [e, a.id]));
  const list = Object.values(ids);
  const inList = `(${list.join(',')})`;
  const out = { ids, wallets: [], contracts: [], invoices: [], revenue: [], projects: [], proposals: [], aiMatches: [], notifications: [], messages: [], reviews: [] };
  out.wallets = await rows(`wallets?user_id=in.${inList}&select=user_id,balance,escrow_balance,currency`);
  out.projects = await rows(`projects?client_id=in.${inList}&select=id,title,budget_min,budget_max,status,client_id&order=created_at.desc`);
  const pids = out.projects.map((p) => p.id);
  if (pids.length) {
    out.proposals = await rows(`proposals?project_id=in.(${pids.join(',')})&select=project_id,freelancer_id,proposed_rate,status,estimated_duration,created_at&order=created_at.desc`);
  }
  out.contracts = await rows(`contracts?client_id=in.${inList}&select=id,project_id,freelancer_id,amount,status,created_at&order=created_at.desc`);
  out.invoices = await rows(`invoices?client_id=in.${inList}&select=invoice_number,contract_id,total,platform_fee,freelancer_amount,status,created_at&order=created_at.desc`);
  out.revenue = await rows(`platform_revenue?select=*&order=created_at.desc&limit=20`);
  if (pids.length) out.aiMatches = await rows(`ai_matches?project_id=in.(${pids.join(',')})&select=project_id,freelancer_id,match_score&order=match_score.desc`);
  out.notifications = await rows(`notifications?user_id=in.${inList}&select=user_id,title,type,read,created_at&order=created_at.desc&limit=80`);
  out.messages = await rows(`messages?sender_id=in.${inList}&select=id,contract_id,sender_id,content,created_at&order=created_at.desc&limit=40`).catch((e) => ({ error: String(e) }));
  out.reviews = await rows(`reviews?reviewee_id=in.${inList}&select=id,contract_id,rating,comment,created_at&order=created_at.desc&limit=20`).catch((e) => ({ error: String(e) }));
  // activity rows count per user, useful for "real time" claims
  out.userCounts = {};
  for (const [email, id] of Object.entries(ids)) {
    out.userCounts[email] = {
      proposals: out.proposals.filter((p) => p.freelancer_id === id).length,
      contracts: out.contracts.filter((c) => c.freelancer_id === id).length,
      notifications: out.notifications.filter((n) => n.user_id === id).length,
      messages: Array.isArray(out.messages) ? out.messages.filter((m) => m.sender_id === id).length : null,
    };
  }
  console.log(JSON.stringify(out, null, 2));
})().catch((e) => {
  console.error('INSPECT FAILED:', e.message);
  process.exit(1);
});

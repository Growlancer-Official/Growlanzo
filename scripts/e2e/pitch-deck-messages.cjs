// Seed a realistic contract conversation for the deck screenshots.
// Real `messages` rows on the seeded contracts (idempotent: skips a contract
// that already has messages). Service role only; no money, no trust columns.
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
const E = readEnv();
const URL = E.VITE_SUPABASE_URL;
const KEY = E.SUPABASE_SERVICE_ROLE_KEY;
const HEAD = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const state = JSON.parse(fs.readFileSync(path.join(ROOT, 'artifacts', 'pitch-deck', 'state.json'), 'utf8'));
const ID = (email) => state.accounts[email].id;
const C1 = ID('deck.c001@growlanzo.test');
const C2 = ID('deck.c002@growlanzo.test');
const F1 = ID('deck.f001@growlanzo.test');
const F2 = ID('deck.f002@growlanzo.test');

const THREADS = [
  {
    key: 'checkout',
    contractId: state.projects.find((p) => p.key === 'checkout').contractId,
    client: C1,
    freelancer: F1,
    messages: [
      [F1, C1, 'Milestone 3 is on staging: payment-step drop-off is down from 7.2% to 4.1% on the 40k-shopper cohort.'],
      [C1, F1, 'Verified on mobile and desktop. Releasing the milestone now — thanks for the clean handover.'],
      [F1, C1, 'Thank you. Invoice and the handover notes are in the Files tab; happy to support the rollout.'],
    ],
  },
  {
    key: 'campaign',
    contractId: state.projects.find((p) => p.key === 'campaign').contractId,
    client: C1,
    freelancer: F2,
    messages: [
      [C1, F2, 'Figma handoff is in the shared folder — hero, offer grid and the countdown states.'],
      [F2, C1, 'Received. I will push the responsive build to staging tonight and share the preview link.'],
      [C1, F2, 'Keep the lead-form events named exactly as in the analytics spec, please.'],
      [F2, C1, 'Done — form_submit and offer_click are wired. Sending the preview in an hour.'],
    ],
  },
];

(async () => {
  const out = [];
  for (const t of THREADS) {
    if (!t.contractId) { out.push({ key: t.key, skipped: 'no contract' }); continue; }
    const existing = await fetch(`${URL}/rest/v1/messages?contract_id=eq.${t.contractId}&select=id`, { headers: HEAD }).then((r) => r.json());
    if (Array.isArray(existing) && existing.length) { out.push({ key: t.key, skipped: 'already has messages', count: existing.length }); continue; }
    let minute = 0;
    for (const [sender, receiver, content] of t.messages) {
      minute += 7;
      const created = new Date(Date.now() - (t.messages.length - minute / 7) * 3600_000 * 5).toISOString();
      const res = await fetch(`${URL}/rest/v1/messages`, {
        method: 'POST',
        headers: { ...HEAD, Prefer: 'return=representation' },
        body: JSON.stringify({
          contract_id: t.contractId,
          sender_id: sender,
          receiver_id: receiver,
          content,
          is_read: true,
          created_at: created,
        }),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`message insert ${t.key} → ${res.status} ${text.slice(0, 300)}`);
    }
    out.push({ key: t.key, inserted: t.messages.length });
  }
  console.log(JSON.stringify(out, null, 2));
})().catch((e) => { console.error('MESSAGE SEED FAILED:', e.message); process.exit(1); });

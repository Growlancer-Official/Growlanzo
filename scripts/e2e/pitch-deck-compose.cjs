// Compose the deck's side-by-side client/freelancer visuals from live screenshots.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'investor-pitch-deck', 'screenshots-v3');
const OUT = path.join(SRC, 'composites');
const W = 1600;
const H = 900;
const PW = 750;
const PH = 422;
const LEFT = 38;
const RIGHT = 812;
const TOP = 96;

const PAIRS = [
  { out: 'c01-public.png', note1: 'Public site states the India-first deal before signup: ₹0 for clients, flat 5% only when a freelancer gets paid', note2: 'and escrow before any work starts — the same numbers the product enforces.', ls: ['5% flat commission','₹0 client fee'], rs: ['INR-first','Escrow protected'], l: '01-homepage.png', r: '03-india-value.png', lt: 'PUBLIC HOMEPAGE', rt: 'INDIA-FIRST VALUE' },
  { out: 'c02-overview.png', note1: 'Both dashboards are live: client sees ₹58,000 released and 2 contracts; freelancer sees ₹55,100 earned', note2: 'and ₹60,100 available — the same ledger, two roles.', ls: ['₹3,00,000 wallet','₹76,000 spent','2 active contracts'], rs: ['₹55,100 earned','₹60,100 available','5% fee only'], l: '10-client-overview.png', r: '30-freelancer-overview.png', lt: 'CLIENT OVERVIEW', rt: 'FREELANCER OVERVIEW' },
  { out: 'c03-brief.png', note1: 'Client posts a fixed ₹18,000 brief; the freelancer feed ranks open work by match to their skills —', note2: 'no hourly bidding war, no surprise scope.', ls: ['₹0 to post','Fixed ₹18,000 brief','AI scope hints'], rs: ['2 open projects','4 skills matched','₹60k & ₹95k briefs'], l: '11-client-post-project.png', r: '31-freelancer-feed.png', lt: 'CLIENT POSTS · FIXED BUDGET', rt: 'AI PROJECT FEED' },
  { out: 'c04-ai-match.png', note1: 'One AI engine, two briefs: 98/74/63/57 for checkout and 98/62/49/46 for the API brief —', note2: 'scores, reasons and budget fit are persisted per project and stream into both UIs.', ls: ['4 matches','98 / 74 / 63 / 57','8 fit signals'], rs: ['4 matches','98 / 62 / 49 / 46','different brief'], l: '12-client-ai-matching.png', r: '51-second-client-matching.png', lt: 'AI MATCHING · CHECKOUT BRIEF', rt: 'AI MATCHING · API BRIEF' },
  { out: 'c05-proposals.png', note1: 'Client reviews 5 proposals and has accepted 2; the freelancer sees the same status change (Hired)', note2: 'without a refresh.', ls: ['5 proposals','₹12k–₹60k bids','2 accepted'], rs: ['1 submitted','1 hired','0 pending'], l: '14-client-proposals.png', r: '33-freelancer-proposals.png', lt: 'PROPOSALS RECEIVED', rt: 'PROPOSALS SENT' },
  { out: 'c06-escrow.png', note1: 'Escrow is funded before work: ₹58,000 contract, ₹2,900 platform fee, ₹55,100 released to the freelancer —', note2: 'the exact split is visible on both sides.', ls: ['₹58,000 released','2 contracts','fee ₹2,900'], rs: ['₹58,000 contract','₹55,100 net','₹2,900 5% fee'], l: '15-client-contracts.png', r: '34-freelancer-contracts.png', lt: 'CONTRACTS · ESCROW FUNDED', rt: 'CONTRACT · FEE SPLIT' },
  { out: 'c07-money.png', note1: 'One ledger, two views: client wallet ₹3,00,000 with ₹76,000 spent; freelancer ₹60,100 available, ₹0 pending.', note2: 'Every figure is read from the database, not typed into the deck.', ls: ['₹3,00,000 balance','₹76,000 spent','₹18,000 in escrow'], rs: ['₹60,100 available','₹0 pending','INR wallet'], l: '16-client-payments.png', r: '35-freelancer-wallet.png', lt: 'CLIENT WALLET & SPEND', rt: 'FREELANCER WALLET' },
  { out: 'c08-workspace.png', note1: 'Both sides talk in the same contract thread — messages, files and escrow state stream over realtime channels', note2: 'while the contract is open.', ls: ['4 messages','realtime channel','contract thread'], rs: ['same thread','realtime + files','escrow visible'], l: '17-client-workspace.png', r: '36-freelancer-workspace.png', lt: 'CLIENT WORKSPACE', rt: 'FREELANCER WORKSPACE' },
  { out: 'c09-realtime.png', note1: 'Every money event fans out to both inboxes in real time: escrow funded, proposal received, milestone released —', note2: '12 unread for the client, 9 for the freelancer.', ls: ['12 unread','escrow events','realtime'], rs: ['9 unread','contract events','realtime'], l: '18-client-notifications.png', r: '37-freelancer-notifications.png', lt: 'CLIENT NOTIFICATIONS', rt: 'FREELANCER NOTIFICATIONS' },
  { out: 'c10-profile.png', note1: 'Flat 5% pricing and a fixed starting budget per project replace hourly ambiguity — ₹199 Pro stays optional', note2: 'and never affects ranking.', ls: ['5% flat','₹199 optional Pro','₹0 client fee'], rs: ['₹18,000 / project','starting budget','6 yrs · 4 skills'], l: '05-pricing.png', r: '38-freelancer-profile.png', lt: 'FLAT 5% PRICING', rt: 'FIXED BUDGET PROFILE' },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function rounded(w, h, r) {
  return Buffer.from(`<svg width="${w}" height="${h}"><rect x="0" y="0" width="${w}" height="${h}" rx="${r}" ry="${r}" fill="#fff"/></svg>`);
}

async function panel(file) {
  const img = sharp(path.join(SRC, file)).resize(PW - 4, PH - 4, { fit: 'contain', background: '#ffffff' });
  const body = await img.png().toBuffer();
  const mask = rounded(PW, PH, 16);
  return sharp({ create: { width: PW, height: PH, channels: 4, background: '#ffffff' } })
    .composite([
      { input: body, left: 2, top: 2 },
      { input: Buffer.from(`<svg width="${PW}" height="${PH}"><rect x="1" y="1" width="${PW - 2}" height="${PH - 2}" rx="16" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="2"/></svg>`), left: 0, top: 0 },
    ])
    .png()
    .toBuffer()
    .then((buf) => sharp(buf).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer());
}

async function statsBlock(items, side) {
  const x = side === 'left' ? LEFT : RIGHT;
  const y = 556;
  const w = PW;
  const parts = (items || []).map((v, i) => {
    const cx = x + i * (w / 3) + 12;
    return `<text x="${cx}" y="24" font-family="DejaVu Sans, Arial, sans-serif" font-size="21" font-weight="700" fill="#f8fafc">${esc(v)}</text>`;
  }).join('');
  const dividers = (items || []).slice(1).map((_, i) => `<rect x="${x + (i + 1) * (w / 3)}" y="4" width="1" height="34" fill="#1f4d3c"/>`).join('');
  const svg = `<svg width="${w}" height="42" xmlns="http://www.w3.org/2000/svg">${parts}${dividers}</svg>`;
  return { input: Buffer.from(svg), left: x, top: y };
}

async function label(text, x, y) {
  const svg = `<svg width="700" height="34" xmlns="http://www.w3.org/2000/svg">
    <circle cx="8" cy="17" r="5" fill="#22c55e"/>
    <text x="24" y="22" font-family="DejaVu Sans, Arial, sans-serif" font-size="14" font-weight="700" letter-spacing="2.4" fill="#d1fae5">${esc(text)}</text>
  </svg>`;
  return { input: Buffer.from(svg), left: x, top: y };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const made = [];
  for (const p of PAIRS) {
    const [left, right] = await Promise.all([panel(p.l), panel(p.r)]);
    const base = sharp({
      create: { width: W, height: H, channels: 4, background: '#06231a' },
    })
      .composite([
        { input: Buffer.from(`<svg width="${W}" height="${H}"><defs><radialGradient id="a" cx="12%" cy="0%" r="70%"><stop offset="0%" stop-color="#22c55e" stop-opacity="0.22"/><stop offset="100%" stop-color="#22c55e" stop-opacity="0"/></radialGradient><radialGradient id="b" cx="92%" cy="100%" r="70%"><stop offset="0%" stop-color="#10b981" stop-opacity="0.16"/><stop offset="100%" stop-color="#10b981" stop-opacity="0"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#a)"/><rect width="${W}" height="${H}" fill="url(#b)"/></svg>`), left: 0, top: 0 },
        await label(p.lt, LEFT, 54),
        await label(p.rt, RIGHT, 54),
        { input: left, left: LEFT, top: TOP },
        { input: right, left: RIGHT, top: TOP },
        { input: Buffer.from(`<svg width="${W}" height="60"><rect x="38" y="590" width="180" height="3" rx="1.5" fill="#22c55e"/></svg>`), left: 0, top: 0 },
        await statsBlock(p.ls, 'left'),
        await statsBlock(p.rs, 'right'),
        {
          input: Buffer.from(`<svg width="${W - 76}" height="70" xmlns="http://www.w3.org/2000/svg">
            <text x="0" y="26" font-family="DejaVu Sans, Arial, sans-serif" font-size="19" font-weight="700" fill="#e2e8f0">${esc(p.note1 || '')}</text>
            <text x="0" y="56" font-family="DejaVu Sans, Arial, sans-serif" font-size="19" fill="#94a3b8">${esc(p.note2 || '')}</text>
          </svg>`),
          left: 38,
          top: 620,
        },
        {
          input: Buffer.from(`<svg width="${W - 76}" height="70" xmlns="http://www.w3.org/2000/svg">
            <text x="0" y="24" font-family="DejaVu Sans, Arial, sans-serif" font-size="13" font-weight="700" letter-spacing="3" fill="#6ee7b7">GROWLANZO · LIVE PRODUCT · REAL ACCOUNTS, REAL DATABASE ROWS</text>
            <text x="0" y="52" font-family="DejaVu Sans, Arial, sans-serif" font-size="13" fill="#94a3b8">Captured 4 Dec 2026 · signed-in sessions · ₹ INR · no mock screens</text>
          </svg>`),
          left: 38,
          top: 806,
        },
      ])
      .png();
    const file = path.join(OUT, p.out);
    await base.toFile(file);
    made.push({ out: p.out, kb: Math.round(fs.statSync(file).size / 1024) });
  }
  console.log(JSON.stringify(made, null, 2));
})().catch((e) => { console.error('COMPOSE FAILED:', e.message); process.exit(1); });

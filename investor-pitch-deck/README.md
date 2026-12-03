# Growlanzo — Investor Demo Pack

Real product, real data. Every screenshot in `screenshots/` was captured from the **live production site** (`www.growlanzo.com`) by signing in as two genuine test accounts and walking the product — no mockups, no design comps, no fixtures. Desktop viewport 1600×900, so every file is exactly **16:9**.

Accounts used (seeded by the live E2E suite, disposable):

| Role | Account | Shown as |
| --- | --- | --- |
| Test client | `j2.c001@growlancer-test.com` | Nova Retail Studio |
| Test freelancer | `j2.f001@growlancer-test.com` | Aarav Mehta |
| Team client (12 seats) | `j2.c002@growlancer-test.com` | Zenith Interiors Co. |
| Referrer (6 referrals) | `j2.r001@growlancer-test.com` | Ishita Rao |

---

## Slide-by-slide map (10–15 slides)

| # | Slide | Screenshot(s) |
| --- | --- | --- |
| 1 | Title / one-liner: "Hire the right freelancer. Not the loudest proposal." | `01-homepage.png` |
| 2 | Two-sided marketplace — supply is browsable before signup | `02-browse-freelancers.png`, `03-services-catalogue.png` |
| 3 | Client control room (escrow status, spend, matches, 0 coins = no fee paid yet) | `04-client-dashboard.png` |
| 4 | Post a brief in one screen (title, budget, category, skills) | `05-client-post-project.png` |
| 5 | **AI matching** — ranked shortlist with score + reason + invite | `06-ai-matching.png` |
| 6 | Freelancer side — feed, proposals, contracts | `14-freelancer-project-feed.png`, `15-freelancer-proposals.png`, `16-freelancer-contracts.png` |
| 7 | Hire → escrow funded before work starts | `08-client-proposals.png`, `09-client-contracts-escrow.png` |
| 8 | Collaboration workspace (chat, assets, milestones, policy) | `17-freelancer-workspace-escrow.png` |
| 9 | Release → invoice → wallets (the 5% moment) | `10-client-payments-invoices.png`, `18-freelancer-wallet-payouts.png` |
| 10 | **Team projects** — one client, 12 roles, 12 independent escrows | `11-team-project-12-roles.png`, `12-client-team-projects-list.png` |
| 11 | **Referral engine** — 6 referrals, 30 coins, capped and honest | `19-referral-coins.png` |
| 12 | Realtime product surface (live notifications) | `20-notifications-realtime.png` |
| 13 | Freelancer storefront — services + portfolio | `21-freelancer-services.png`, `22-freelancer-portfolio.png` |
| 14 | Unit economics (table below) | — |
| 15 | Ask / roadmap | — |

---

## How the two-user workflow actually runs

Every write goes through a `SECURITY DEFINER` RPC; the client never sends an amount the server trusts. Identity comes from `auth.getUser()`, never from the request body.

| Step | What the UI does | What the database does |
| --- | --- | --- |
| Client posts a project | `projects` insert (owner = signed-in user) | AI match rows are generated for the new brief |
| Freelancer applies | `proposals` insert with rate + cover message | one pending proposal per freelancer/project |
| Client hires | `create_contract_with_escrow` | contract row, amount derived **server-side**, escrow row `pending` |
| Client funds | `fund_escrow_from_wallet` | wallet debited by the agreed amount, escrow `funded`, ledger entry |
| Freelancer starts | `mark_freelancer_started` | contract `in_progress` |
| Freelancer delivers | `mark_contract_delivered` | contract `delivered`, client notified |
| Client releases | `release_escrow(p_contract_id, p_client_id)` | escrow `released`, freelancer wallet credited **amount − 5%**, platform revenue row, invoice, both wallets updated |
| Either side disputes | dispute RPC | escrow frozen; release refused until resolved |

Measured on a real ₹20,000 contract: platform fee **₹1,000**, freelancer receives **₹19,000**, client wallet goes 100,000 → 80,000, invoice total ₹20,000 (the fee is withheld from the payout, never added at checkout).

## AI matching — the real algorithm

Deterministic pass first (always works, even with no AI key), then a semantic pass that can only refine the top candidates.

| Signal | Weight | Rule |
| --- | --- | --- |
| Category match | **35%** | project category ∈ freelancer categories → 100, else 0 |
| Skill overlap | **25%** | share of required skills matched (normalised, substring-tolerant) |
| Experience fit | **15%** | entry 0–2y, intermediate 2–5y, expert 5y+ → 100; overqualified 70; near 50; far 20 |
| Budget fit | **12%** | base rate ≤ budget → 100; ≤1.3× → 80; ≤1.67× → 50; above → 30 |
| Availability | **8%** | available → 100, else 40 |
| Completion + reputation | **5%** | average of both, 0–100 |

Qualification gate: with a category match a freelancer needs `match_score ≥ 40`; without one they need a real skill overlap (`skill_score ≥ 40` **and** `match_score ≥ 40`). The top 25 then go to the LLM semantic pass, which returns a 0–100 score and a one-line reason per candidate (`ai_score`, `match_reason`) — visible on the card as **AI Score** above the deterministic **% Match**.

Degradation is designed in: no key, gateway timeout (9s cap), or exhausted platform budget ⇒ the deterministic scores are used and matching still returns a shortlist. Abuse guards: 60 requests/min per project, 100 AI calls/user/day for clients — fair-use, never a paywall.

## Money and unit economics

| Item | Value |
| --- | --- |
| Platform commission | **5% flat**, withheld from the freelancer payout |
| Client checkout | exactly the agreed amount, ₹0 platform fee |
| Invoice | `platform_fee = 0` by design (the fee was already withheld) |
| Withdrawal fee | ~2%, the gateway's real transfer cost, shown separately |
| Freelancer Premium | ₹199/month, optional; packaging is free for everyone |
| Client AI | free for life, fair-use limited |
| Grow Coin | ₹1; 199 coins = 1 month Premium; cash withdrawal marked "coming soon" |

## Referral engine (as shipped)

- One side only: freelancers refer freelancers, clients refer clients.
- **No coins at signup.** Accepting an invite only creates a pending referral row.
- When the referred user's contract is completed **and payment settled**, both sides get **5 Grow Coins** — referee and referrer.
- One reward per contract per recipient (`UNIQUE (contract_id, recipient_id)`), so a replayed or reversed release cannot pay twice.
- Referrer earnings are capped per calendar month: **199 coins (freelancer) / 100 (client)**; the referee is never capped.
- Self-referral and expired referrals are refused; refunded, cancelled or unpaid work pays nothing.

## Team projects (one client → many freelancers)

A team project is a set of **roles**, not one big contract. Each role is filled by its own freelancer and becomes its **own contract with its own escrow**. Consequences, and why investors should care:

- 5% is charged **per seat**, so a 12-role project produces 12 revenue rows (measured: 12 × ₹50 on ₹1,000 seats).
- One member's dispute or refund cannot touch another member's escrow.
- The client sees the whole squad in one screen with per-role match % and "Open Workspace".

---

## Reproducing these screenshots

```bash
# in the cloud browser session (Playwright has `browser` in scope)
const D = require('<workspace>/scripts/e2e/investor-deck.cjs');
await D.presentable();          # presentation names for the throwaway accounts
await D.deckData();             # showcase brief + a real ai-matching run
await D.publicShots(browser);   # 01–03
await D.clientShotsA(browser);  # 04–07
await D.clientShotsB(browser);  # 08–12
await D.freelancerShotsA(browser); // 13–16
await D.freelancerShotsB(browser); // 17–22
```

The data behind the screenshots comes from the live two-user suite (`scripts/e2e/both-users-journey.cjs`), which asserts the same flows against the database: marketplace journey 21/21, 12-seat team 13/13, referral 12/12, notifications + support 3/3.

## Honest notes (say these before an investor asks)

- Accounts are disposable test accounts on the production project; their names were set for presentation, the data is real.
- "Withdraw to bank" for Grow Coins is shipped as **coming soon** on the referral page — do not present it as live.
- Contests and certifications are feature-flagged off for the early-access release; those routes render a "not part of this release" page.
- Live payment gateway capture (real card money) has not been run end to end; escrow here is wallet-funded. Payouts are the known launch blocker tracked in `GROWLANZO.md` §12.
- Screenshots are viewport captures (1600×900), not full-page scrolls, so they drop straight into 16:9 slides.

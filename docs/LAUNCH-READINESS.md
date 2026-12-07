# Growlanzo — Launch Readiness

**Last measured: 2026-12-07** (commit `da8f230` + the P1/P2 fix batch)
Source of truth: `npm run preflight` (read-only), `GROWLANZO.md` §12, live REST
probes, and the CI/Backend Deploy runs linked from GitHub Actions.

This file exists because several older audit documents referenced from
`CLAUDE.md` (MASTER TECHNICAL AUDIT, SECURITY AUDIT REPORT, SECURITY CHECKLIST,
DEPLOYMENT, KYC AUDIT, IMPLEMENTATION PLAN) are **not in this repository**. Where
those are cited, this file and `CLAUDE.md` are the current record.

## Verdict

| Posture | Status |
| --- | --- |
| Invite-only beta (money handled manually) | **Ready**, after the QA items below |
| Public paid launch | **No** — owner-side blockers only |

## Code gates (this commit)

| Gate | Result |
| --- | --- |
| `npm run typecheck` | 0 errors |
| `npm run lint` | 0 errors |
| `npm test` | 1069 passed / 1 skipped |
| `npm run build` | green |
| Backend Deploy (migrations → functions → pentest → surface audit) | green |
| `pentest-privileges.mjs` | 103 checks / 0 failures |
| `surface-audit.mjs` | 109 checks / 0 failures |
| Open `security_alerts` | 0 |

## Owner-side blockers (cannot be fixed in code)

| ID | Item | Why it blocks | Owner action |
| --- | --- | --- | --- |
| A1 | RazorpayX payouts | Money cannot leave the platform | Enable payouts, set `RAZORPAY_ACCOUNT_NUMBER` |
| A2 | One real payment end to end | The paid path has never run with real money | Make one live test-mode payment through webhook → escrow → 5% → invoice |
| A4 | KYC provider | Verification is in development mode | Move provider to production, set its token |
| A5 | PayPal | Disabled in the UI | Set live keys + `PAYPAL_SANDBOX=false`, then `VITE_PAYPAL_ENABLED=true` |
| A6 | `APP_URL` | Email links depend on it | Set `APP_URL=https://growlanzo.com` (single change covers all links) |
| A7 | Branch protection on `main` | Direct pushes bypass review | Enable repository branch protection |
| A8 | Real supply | Marketplace is empty | Publish real services + collect real reviews |
| A9 | Brevo delivery | SPF lacks `include:spf.brevo.com`; authorisation IPs can rotate | Fix DNS record and Authorised IPs |
| A10 | Legal identity / grievance / refund wording | Required for public commerce | Founder decision |
| A11 | Grow Coin deploy | Coin features need the deployed contract | Owner deploy |
| §5 | Custom-domain switch | `.com` cutover not executed | Follow `scripts/domain-switch.mjs` checklist in order |

## Data-state note (before beta)

Demo money data **cleaned 2026-12-07** (founder authorization): all 9 contracts,
9 escrow rows, 14 contract transactions, 3 milestones, 3 contract files,
13 contract messages, 5 invoices, 2 disputes, 8 reviews, 2 platform reviews +
their replies, 1 platform_revenue row deleted; 1 wallet's escrow_balance reset
to 0. Orphaned test-payment ledger rows (8) and user wallets left intact as
audit history — no real money was ever involved (A2 still open). Remaining
test/demo content (projects, proposals, services, contests, portfolio) is still
seeded and must be replaced with real supply before public traffic (A8).

## QA items addressed in this batch

- Admin login password placeholder caused the strict element audit to fail
  (`bad-placeholder: input#admin-login-password`, 51 flags / 51 admin loads).
- The client-side contract fallback was unreachable under RLS and hid real RPC
  failures; hire now has exactly one server-side path.
- `react-router-dom` was on a version with open-redirect and SSR constructor
  injection advisories; upgraded to 7.18.7.
- Razorpay's catch-all answered 500 + raw message for every error; it now maps
  authorization to 403, bad signatures / known refusals to 400, and everything
  else to a generic 500.

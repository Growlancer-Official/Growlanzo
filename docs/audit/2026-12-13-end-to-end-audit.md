# End-to-end audit — 2026-12-13

Signed-in browser audit of the whole product, plus the repository's own runtime
security proofs against the live Supabase project (`zttwsjehcgaicziqyxpq`).

Test accounts (throwaway, created for this audit only):
`qa.freelancer.*`, `qa.client.*`, `qa.admin.*` on `@growlanzo-test.com`.
The admin account has `profiles_private.is_admin = true`; `profiles.role` stays
`freelancer` because the database correctly refuses a self-promotion to admin.

## What ran

| Area | Pages / checks | Result |
| --- | --- | --- |
| Public site | 20 pages: `/`, how-it-works, features, categories, pricing, about, philosophy, internships, careers, contact, report, help-center, safety, guidelines, status, terms, privacy, escrow-policy, refund-policy, cookies | All render, correct titles, no crash, no horizontal overflow at 1280px |
| Public detail + auth | freelancers, services, contests, certificate, verify-certificate, waitlist, unsubscribe, unknown URL (404 page), `?modal=login`, signup, email-confirm, verify-email, auth callback | All render; unknown URL gives the 404 page; login dialog opens from the header |
| Freelancer dashboard | overview, feed, invites, proposals, contracts, workspace, wallet (Overview / Transactions / Withdraw / Payout Methods / Invoices), profile, referrals, premium, AI assistant, services, create service, portfolio, analytics, notifications, disputes, support, support tickets, verification, certifications, contests, courses, time tracking, help center | Every page renders with its heading; every wallet sub-tab switches; no console errors, no overflow |
| Client dashboard | overview, post project (empty submit is blocked by native required fields), projects, matches, invites, proposals, contracts, workspace, notifications, payments, settings, verification, support, support tickets, referrals, team projects, create team project, premium, analytics, AI assistant, find talent, reviews, contests, create contest, help center | Every page renders; no console errors, no overflow |
| Admin console | dashboard, users, projects, contracts, payments, finance, withdrawals, disputes, subscriptions, emails, reports, internships, certificates, identity verification, support tickets, user reports, waitlist, data isolation, team | Guard admits the flagged admin and shows the admin login gate to a non-admin; every page renders (empty tables on an empty platform) |
| Auth | header Login → email sign-in → `/dashboard`; sidebar Logout → `/` with the session removed | Works both ways |
| Route guards | guest → `/dashboard` and `/client` redirect to `/` with the login dialog; freelancer → `/client`, `/client/payments` redirect to `/dashboard`; freelancer → `/admin`, `/admin/users` get the admin login gate | All correct |

## Security proofs (live database)

- `scripts/e2e/pentest-privileges.mjs` — **103 checks, 40 escapes attempted,
  0 failures**. Admin flag, suspension, reputation, wallet credit, admin grant
  and the escrow lifecycle (fund → release → dispute → refund → withdraw) all
  refuse cross-party and anon actions, and legitimate owner paths still work.
- `scripts/e2e/surface-audit.mjs` — **109 checks, 1 failure, 3 vacuous**:
  23 anon-RPC probes, 22 cross-user table probes, 46 anon-table probes, 4
  cross-tenant probes and the money invariants passed. The single failure is
  data, not code: **one orphan profile with no signable auth account**
  (`MOHAMMAD MIRAN KHAN`, created 2026-12-13 05:22 UTC). Owner decision needed
  before deleting it.
- Known preview-only limitation: `admin-data`, `withdrawal` and `ai-assistant`
  edge functions reject the chat preview origin (their CORS allow-list is
  production-only), so admin counters and withdrawal data read as 0/empty in
  this audit. The same functions answered correctly when called directly
  (`ai-assistant` 200 SSE with a screenshot, 10.3s).

## Fixed during the audit

- `/admin/reports` showed a blank page when the metrics call failed. It now
  shows the heading, the real error and a Try again button (verified in the
  browser with the edge function blocked).

## Open items

1. Delete the orphan profile `2c3794e2-6bb9-482b-90ec-121225943454`
   (`MOHAMMAD MIRAN KHAN`) — needs the owner's approval.
2. Remove the three throwaway QA accounts after review, if they are not wanted.

## Cleanup (same day, owner-approved)

All test data was removed from the production database through the app's own
`delete_user_all_data` cascade and the storage API.

Deleted:

- 7 accounts: the 3 QA accounts, the leftover `surface.victim.*` audit account,
  and the 3 `*.test@mydomain.com` accounts from an earlier session.
- The one orphan profile with no auth account (`MOHAMMAD MIRAN KHAN`).
- 98 storage files owned by those deleted accounts, plus the test uploads
  (`test-upload/`, `legacy-docs/verify-test/`, `e2e_test.txt`). 25 real files
  remain.
- 269 e-mail delivery-log rows addressed to test domains. 4 real rows remain.
- 204 stale admin notifications that pointed at contracts and disputes that no
  longer exist.
- 2 QA bug reports and 4 test newsletter subscriptions.

Kept on purpose: the 4 real accounts (owner, `Ibnu`, `Test User`, admin), 2
waitlist entries, 1 real security report by a real user, 18 courses, and the
catalogue.

After cleanup: 4 auth users, 4 profiles, 0 orphans, 0 contracts, 0 projects,
0 disputes, 0 notifications, 25 storage files. `surface-audit.mjs` then ran at
**109 checks, 0 failures** (3 vacuous notes on empty tables). Public pages,
route guards and the production site were re-checked after the cleanup.

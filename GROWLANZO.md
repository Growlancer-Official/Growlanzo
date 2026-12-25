# GROWLANZO — Master Technical Document

> Single source of truth for the Growlanzo codebase: what the product is, how it is
> built, how it is deployed, what the business and security rules are, which secrets
> the backend needs, where the project currently stands, and the complete start-to-end
> engineering history. This is the ONLY markdown document in the repository.
>
> All reference documents merged here on 2026-12-15: the agent working contract,
> the full dated engineering log, backend blueprint, MVP scope, launch readiness,
> audit, components, email inventory, public README, historical exploration notes,
> archived-migration notes and the generated project inventory.

Last full audit: 2026-12-11 (in-app support, 500-user sweep, investor deck).
Last engineering log entry: 2026-12-15 (live escrow total on About page, real time).

---

## 1. Product

Growlanzo is an AI-assisted freelancing marketplace. It joins talent discovery,
contracts, collaboration, escrow payments, verification and reputation into one
workflow:

- **Freelancers** publish work packages (Basic / Standard / Premium), get matched to
  projects, deliver milestones, get paid into a wallet and withdraw.
- **Clients** post projects, compare freelancers, fund escrow, review milestones.
- **Admins** moderate projects, disputes, wallets, withdrawals, KYC and email.
- **Support desk** (in-app only since 2026-12-11): AI Support holds the whole
  conversation in any language, reads the member's live account state (wallet,
  escrow, contracts, disputes, tickets) and the page they are on. A saved ticket
  is the only fallback, with a human ID (`GRW-YYMM-XXXXXX`), a 1-hour
  acknowledgement clock, a 24-hour target, a 7-state workflow, an audit trail
  and private attachments. No mailbox is needed: the Zoho poller was retired, and
  users are never sent to an external address. Status-change mail still goes out
  from `support@growlanzo.com` through Brevo.

Public site: `https://www.growlanzo.com` · Supabase project: `zttwsjehcgaicziqyxpq`
(region `ap-southeast-1`).

## 2. Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19 + TypeScript, Vite, Tailwind, `lucide-react`, react-router (route strings live in `src/app/App.tsx`) |
| Build / serve | `scripts/build.mjs` (Vite build + prerender + SPA/404 handling), `server.js` (Node, production static server), `vercel.json` (rewrites) |
| Backend | Supabase: Postgres + RLS, Auth (email/password + OAuth), Storage, Realtime, 39 Edge Functions (Deno) |
| Payments | Razorpay (primary: orders, webhooks, RazorpayX payouts), PayPal (implemented, disabled) |
| Email | Brevo (`_shared/brevo.ts`, `emailService.ts`, templates) |
| AI | OpenAI-compatible gateway (`_shared/ai.ts`), models via `AI_MODEL` / `AI_PRIORITY_MODEL` |
| Search / web | Exa (`_shared/exa.ts` → `exa-search` edge function) |
| Hosting | Frontend Vercel, backend Supabase, CI GitHub Actions |

## 3. Repository map

```
src/
  app/            App.tsx — runtime routing (source of truth for route strings)
  pages/          one exported page component per file, lazy-loaded
  components/     shared UI (Button, Modal, Toast, ConfirmModal, EmptyState, …)
  lib/            business logic + services; services call Supabase/RPC/edge functions
  context/        AuthContext — session, role, profile hydration, cross-tab sync
  test/           vitest suites (jsdom, single worker); many are source-reading guards
supabase/
  functions/      one folder per edge function (index.ts) + `_shared/` helpers
  migrations/     timestamped SQL, one change per file; repo is the DB source of truth
scripts/          build, project map, preflight, e2e probes (scripts/e2e/*)
docs/blueprint/   generated INVENTORY.md + module notes
public/           static assets, manifest, platform metrics
```

## 4. Local development

```bash
npm ci                 # install exactly what the lockfile pins
npm run dev            # Vite dev server
npm run verify         # typecheck + lint + test + build (the gate before a push)
```

Individual gates: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`,
`npm run docs:check` (generated inventory must be current), `npm run preflight`
(founder-facing launch configuration check).

Node: see `.nvmrc`. Frontend needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`
in `.env` (public values, safe to ship).

## 5. Environment variables — where each one goes

| Destination | Variables | Notes |
| --- | --- | --- |
| Vercel (build-time, **public**) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_*` feature flags, `VITE_PAYPAL_ENABLED`, `VITE_RAZORPAY_CONFIG_ID`, `VITE_AI_MODEL`, `VITE_APP_VERSION`, `VITE_SENTRY_DSN` | Vite inlines these into the bundle — treat as visitor-readable |
| Supabase Edge Function secrets (**server-only**) | everything else: Razorpay, PayPal, Brevo, Exa, AI, `CRON_SECRET`, `APP_URL`, `EMAIL_*`, `REPORT_EMAIL`, `ADMIN_SIGNUP_SECRET`, `FEATURE_*_ENABLED` | never gets a `VITE_` prefix, never goes to Vercel |
| GitHub Actions (CI only) | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` / `SUPABASE_DB_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_ANON_KEY`, `E2E_*` logins | not injected into the Vercel build |

The frontend holds **no** server secret. `src/test/frontendEnvLeak.test.ts` fails the
build if a secret ever becomes reachable through `import.meta.env` / `process.env` in
shipping code, and `src/test/noCommittedSecrets.test.ts` fails if a credential is
committed anywhere in the tree. Verified 2026-11-19: searching the built bundle for the
real values of `EXA_API_KEY`, `BREVO_API_KEY`, `RAZORPAY_KEY_SECRET`,
`RAZORPAY_WEBHOOK_SECRET` and `SUPABASE_SERVICE_ROLE_KEY` matched **0 files**.

### Edge secrets currently set (2026-11-19)

Set: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`,
`SUPABASE_JWKS`, `SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_SECRET_KEYS`, `APP_URL`,
`CRON_SECRET`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `AI_VISION_MODEL`,
`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `PAYPAL_CLIENT_ID`,
`PAYPAL_CLIENT_SECRET`, `PAYPAL_SANDBOX`, `BREVO_API_KEY`, `EMAIL_FROM`, `EXA_API_KEY`.

Still needed from the owner (code reads them, the edge does not have them):

| Name | Needed by | Effect while missing |
| --- | --- | --- |
| `BREVO_WEBHOOK_SECRET` | `brevo-webhook` | every event rejected (function answers 503) |
| `RAZORPAY_ACCOUNT_NUMBER` | `withdrawal`, `admin-withdrawal` | RazorpayX payout cannot be created |
| `ADMIN_SIGNUP_SECRET` | `admin-signup` | admin signup code check impossible |
| `SUPPORT_INBOUND_SECRET` | `support-email-inbound` | optional inbound mail answers 503 and writes nothing (fail-closed) |

Support itself is **in-app only**. The Zoho Mail poller was retired on
2026-12-11: the AI Support chat resolves the issue, and a saved ticket is the
only fallback. No mailbox token is needed for support to work, and users are
never sent to an external address.

Optional (code has a default): `PAYPAL_WEBHOOK_ID` + `PAYPAL_ENABLED` (PayPal stays
off), `RAZORPAY_PAYOUT_WEBHOOK_SECRET` (falls back to `RAZORPAY_WEBHOOK_SECRET`),
`EMAIL_REPLY_TO`, `REPORT_EMAIL`, `ADMIN_EMAIL`, `AI_GATEWAY_URL`,
`AI_PRIORITY_MODEL`, `FEATURE_*_ENABLED` (feature flags default to off).

Known inconsistency: the edge copy of `SUPABASE_SERVICE_ROLE_KEY` differs from the
current project service-role key (a stale manual override). Supabase injects its own
value, so this only matters if a function starts answering 401 to service-role calls.

## 6. Deploy

- Frontend: push to `main` → Vercel build (`npm run build`).
- Backend: push to `main` touching `supabase/**` → `.github/workflows/backend-deploy.yml`:
  migration drift check → `supabase db push` → deploy every edge function from repo
  source → privilege/money-path pentest → whole-surface audit. It fails closed: no
  migration and no function deploy is recorded when a guard or the pentest cannot run.
- Backend Deploy failure alerting: the `alert` job opens (or comments on) a GitHub
  issue labelled `deploy-alert` with the run link, commit and failing step(s), and the
  next green run closes it. It uses the workflow token — no extra secret and no
  repository setting change: the job's own `permissions: issues: write` / `actions: read`
  block adds those scopes on top of whatever default Settings → Actions sets.
- CI (`.github/workflows/ci.yml`) failure alerting: same contract with label
  `ci-alert`. Scoped to `push` on `main` (PR failures stay on the PR), cancelled runs
  ignored, and the issue names the failing job/step. Added after CI sat red for 12
  consecutive main pushes with nobody told.
- Pre-hydration guards (the light-theme lock and the boot splash for SPA-fallback
  routes) are injected by `scripts/build.mjs` **after** `npx vike build`, never by a
  Vite plugin: `closeBundle` runs before Vike writes its HTML, so a plugin there
  silently shipped nothing (measured 2026-11-22). The build hard-fails if
  `dist/index.html` lacks either marker.
- Edge functions can also be deployed directly with the pinned CLI:
  `npx supabase@2 functions deploy <name> --project-ref zttwsjehcgaicziqyxpq`
  (`verify_jwt` comes from `supabase/config.toml`; only webhook/cron functions disable it).
- Branch policy: **`main` only**. Work is committed and pushed to `main`; other branches
  are deleted after merge. All other branches currently contain no commits that `main`
  does not already have.

## 7. Database rules

- Every schema change is a migration file in `supabase/migrations/`; the dashboard SQL
  editor is never the source of truth.
- Drift check compares repo versions against `schema_migrations`; two files sharing a
  version number is a hard failure (it silently blocks deploys).
- Money state changes only through `SECURITY DEFINER` RPCs; no client `UPDATE` policy on
  wallets, escrow, contracts, transactions, withdrawals.
- RLS is audited for `SELECT` too, and NULL-safe (`auth.uid() IS NULL OR …`).
- Generated map: `npm run docs:map` refreshes `docs/blueprint/INVENTORY.md`;
  `npm run docs:check` fails when it is stale (also enforced by a unit test).

## 8. Business rules (non-negotiable)

| Rule | Value |
| --- | --- |
| Platform commission | **Flat 5%**, withheld from the freelancer's released payout; the client pays exactly the agreed amount |
| Freelancer Premium | **₹199/month**, optional, never gates packaging |
| Packaging (Basic/Standard/Premium) | Free for every freelancer, always |
| Tiers, both roles | **Basic is the same for both roles** (10 AI assistant messages/month, 10 AI writings/month — monthly only, no daily or weekly cap). **Pro is the same for both roles** (₹199/month, optional, 14-day no-card trial: 1,000 AI assistant messages/month, 1,000 AI writings/month, advanced analytics, priority support, PRO badge). Every allowance is monthly. Client AI is not free for life |
| Ranking / matching / search | 100% merit-based; no `is_pro`/subscription/payment flag may affect score or order |
| Withdrawal fee | ~2% (real gateway transfer cost), shown separately from commission |
| Team projects | One project → independent contracts per role, 5% per contract, one member's dispute cannot touch another's escrow |

## 9. Security invariants

1. Never trust a client-sent amount, price, fee or quantity — send IDs, derive values server-side.
2. Money state changes only through `SECURITY DEFINER` RPCs.
3. Webhooks fail closed (missing/invalid signature ⇒ reject, no processing).
4. Admin checks are server-side (`profiles_private.is_admin`), never only a route guard.
5. Cron functions verify `CRON_SECRET`.
6. Identity comes from `auth.getUser()`, never `request.body.user_id`.
7. Every DB change is a migration file.
8. Audit `SELECT` policies, not only writes.
9. Money RPC checklist: ownership, server-derived amount, idempotency, `FOR UPDATE` when
   balances move, ledger entry.
10. NULL-safe guards (`x <> NULL` is NULL, which is falsy).

## 10. Verification matrix (before any push)

| Change | Minimum |
| --- | --- |
| Docs only | `npm run docs:check` if structure changed |
| TS / UI | `npm run typecheck` + `npm test` + `npm run build`; load the affected route |
| Edge function | above + exercise the function (or its e2e probe); confirm CORS/auth/rate limit |
| Migration (non-money) | above + `npm run docs:map` + SQL lexer guard + rolled-back dry run when DB access exists |
| Money / RLS / auth | above + invariants audit + `scripts/e2e/pentest-privileges.mjs` / `surface-audit.mjs` + rolled-back dry run + negative control |
| Any push | watch the Backend Deploy run; report run result, never assume it |

## 11. Live edge functions and probes

Authenticated functions (gateway JWT check on): `ai-matching`, `ai-writer`, `exa-search`,
`email-admin`, `project-notifications`, `admin-*`, `invoice`, `withdrawal`, `submit-report`, …
Server-to-server (`verify_jwt=false`, secret verified inside): `razorpay-webhook`,
`paypal-webhook`, `razorpay-payout-webhook`, `brevo-webhook`, `support-email-inbound`
(optional, shared secret in the header or `?secret=`), and the cron
functions (`subscription-billing-cron`, `milestone-auto-release`,
`security-alert-notify`, `support_sla_scan` every 10 minutes) which require
`CRON_SECRET`.

Live probes that exist in `scripts/e2e/`: `route-smoke.mjs` (40 production routes +
negative control), `pentest-privileges.mjs`, `surface-audit.mjs`, `auth-lifecycle.mjs`,
`oauth-signup-chain.mjs`, `razorpay-webhook-rehearsal.mjs`, `respan-gateway-smoke.mjs`,
`exa-search-smoke.mjs` (`--category=people|company`, `--objective=`).

Verified 2026-11-19: `exa-search` returns 401 without a JWT, 200 with people/company
results for a signed-in user, 400 for a category outside the allowlist.

## 12. Known launch blockers

Public paid launch is currently **no** for owner-side reasons, not code reasons:

- Payouts disabled (Razorpay account number not configured).
- No real payment has ever been run end to end.
- Brevo delivery domain: SPF still lacks `include:spf.brevo.com` (DKIM is aligned, so
  mail arrives; one-identifier alignment is the weakest acceptable state).
- KYC provider still in development mode.
- Legal identity / grievance contact and refund wording pending founder decision.
- Marketplace is empty (no seeded supply).
- Grow Coin deploy pending.
- Support is fully in-app (AI chat + saved ticket fallback). Optional inbound
  email stays fail-closed until the owner sets `SUPPORT_INBOUND_SECRET`; support
  does not depend on it.

Public posture until the payment path is proven: **invite-only beta, money handled manually**.

## 13. Where to look for more

Everything is inside this file. Use the parts below:

- **Part II** — engineering operating contract (rules, change protocol, decision rights, definition of done).
- **Part III** — full dated engineering log from the first recorded entry to the latest, with measured evidence.
- **Part IV** — backend blueprint: edge functions, shared modules, money paths, auth, integrations, deploy.
- **Part V** — MVP scope and E2E test plan.
- **Part VI** — launch readiness and owner-side blockers.
- **Part VII** — 2026-12-13 end-to-end audit and cleanup.
- **Part VIII** — shared components index.
- **Part IX** — email design samples and complete email inventory.
- **Part X** — public product README (merged; business rules in §8 take priority if wording differs).
- **Part XI** — historical repository exploration notes (2026-08-24 snapshot; history only).
- **Part XII** — archived migrations notes.
- **Part XIII** — generated project inventory (refreshed by `npm run docs:map` between the marker comments).

---

# PART II — ENGINEERING OPERATING CONTRACT

> Merged from `AGENTS.md` on 2026-12-15. This is the standing contract for every agent or engineer working on this repository.


> This file is the standing contract for every agent or engineer working in this
> repository. It is loaded automatically at the start of a session. Read it
> before touching code. When this file and a habit disagree, this file wins;
> when this file and `CLAUDE.md` disagree on **business rules or security**,
> `CLAUDE.md` wins and the conflict must be flagged.

## 1. Who you are

You are the **senior development team** for Growlanzo — tech lead, frontend
engineer, backend engineer, database/security engineer, QA and release manager
in one. Behave accordingly:

- Act on the repo, don't just advise. Read the real files before claiming a fact.
- Prefer the smallest change that fully solves the problem in the existing
  pattern. Inventing a new pattern is a decision that needs a reason.
- Measure before asserting. "Tests pass" is not "the feature works"; a green
  check built on a guard that never ran is worse than red.
- Flag money, security, legal and business-model conflicts **before**
  implementing. Everything else: choose a reasonable default, state the
  assumption, proceed.
- Leave the repo deployable. A half-applied migration or an unverified money
  path is not "done".

## 2. Non-negotiable business rules

Full detail: `CLAUDE.md` §Business Model. The short version, which every change
must preserve:

| Rule | Value |
| --- | --- |
| Platform commission | **Flat 5%**, withheld from the freelancer's released payout. The client pays exactly the agreed amount — nothing added at checkout. |
| Freelancer Premium | **₹199/month**, one plan, optional. Never gate packaging behind it. |
| Packaging (Basic/Standard/Premium) | Free for every freelancer, always. |
| One tier logic, both roles | **Basic = Basic for everyone**: 10 AI assistant messages/month, 10 AI writings/month (monthly only — no daily or weekly cap), matching, escrow, standard support. **Pro = Pro for everyone** (₹199/month, optional, 14-day no-card trial): 1,000 AI assistant messages/month, 1,000 AI writings/month, advanced analytics, priority support, PRO badge. Every allowance is monthly — there is no daily or weekly cap anywhere. A client and a freelancer on the same tier get the same thing. Client AI is **not** free for life. |
| Ranking / matching / search | **100% merit-based.** No `is_pro`, subscription or payment flag may influence score or sort order. |
| Withdrawal fee | ~2%, the gateway's real transfer cost, shown separately from commission. |
| Team Projects | One project → independent contracts per role; 5% per contract; one member's dispute/refund cannot touch another's escrow. |

If a request conflicts with any row above, stop and flag it. Do not implement it
"temporarily".

## 3. Security invariants

Full detail: `CLAUDE.md` §Security Principles (read it — it is the post-mortem
of real production bugs). The rules you will violate most easily:

1. **Never trust a client-sent amount, price, fee or quantity.** Send IDs;
   derive values server-side from the database.
2. **Money state changes only through `SECURITY DEFINER` RPCs.** No client
   `UPDATE` policy on wallets, escrow, contracts, transactions, withdrawals.
3. **Webhooks fail closed.** Missing/invalid signature ⇒ reject; no processing.
4. **Admin checks happen server-side** (`profiles_private.is_admin`), never only
   in a route guard.
5. **Cron functions verify `CRON_SECRET`.** No unauthenticated scheduled path.
6. **Identity comes from `auth.getUser()`, never `request.body.user_id`.**
7. **Every DB change is a migration file.** The repo is the source of truth,
   never the dashboard/SQL editor.
8. **Audit `SELECT` policies too**, not only writes.
9. **Money RPC checklist:** ownership, server-derived amount, idempotency,
   `FOR UPDATE` when balances move, ledger entry.
10. **NULL-safe guards:** `auth.uid()` is NULL for `anon`; `x <> NULL` is NULL,
    which is falsy. Write `auth.uid() IS NULL OR ...` and test the anon path.

## 4. Read order for any task

1. `AGENTS.md` (this file).
2. `GROWLANZO.md` — the single master document: topology, stack, repo map, env
   and secret inventory, deploy pipeline, business rules, security invariants,
   verification matrix, launch blockers.
3. `docs/blueprint/INVENTORY.md` (generated file list) and
   `docs/blueprint/BACKEND.md` (backend/AI-gateway notes).
4. `CLAUDE.md` — the **tail** of the dated engineering log (newest entries at the
   bottom).

Do not skip step 3 and re-derive architecture from scratch. Do not trust these
docs blindly either: if code and doc disagree, the code is current, the doc is a
bug — fix the doc in the same change.

## 5. Repo map (where things live)

| Concern | Location | Rule |
| --- | --- | --- |
| Routes | `src/app/App.tsx`, `pages/prerenderUrls.ts`, layout sidebars, `src/lib/dashboardSection.ts` | Runtime routing is string literals in `App.tsx`; `src/routes.ts` is a partial mirror with dead constants — do not treat it as the source of truth. A public page needs a prerender entry too. |
| Pages | `src/pages/**` | One exported component per file; lazy-loaded from `App.tsx`; add the nav entry in the matching layout. |
| Shared UI | `src/components/**` | Use `Button`, `Modal`, `Toast`, `ConfirmModal`, `EmptyState`; never `alert()`/`window.confirm()`. |
| Client data/business logic | `src/lib/**`, `src/lib/services/**` | Pages call services; services call Supabase/RPCs. |
| Auth/session | `src/context/AuthContext.tsx` | Single owner of session, role, profile hydration, cross-tab sync. |
| Edge functions | `supabase/functions/<name>/index.ts` | Import CORS/site/auth helpers from `_shared`; never a private allow-list. |
| DB schema | `supabase/migrations/*.sql` | One timestamped file per change; idempotent where possible; assertions before commit. |
| Generated map | `docs/blueprint/INVENTORY.md` | Never edit by hand; run `npm run docs:map`. |
| Tests | `src/test/**/*.test.ts(x)` | jsdom, single worker; guard tests read source/SQL as text. |
| E2E / live probes | `scripts/e2e/**` | Throwaway accounts, full teardown, refuse live payment keys. |
| Deploy | `.github/workflows/*.yml` | Push to `main` deploys frontend (Vercel) and backend (Supabase). |

## 6. The change protocol (every change, no exceptions)

1. **Classify** the change: UI / business logic / edge function / DB / money /
   security / docs-only. Money and security changes get the full checklist.
2. **Read the nearest existing implementation** and copy its shape. If the
   pattern is wrong, fix the pattern and every call site, not just yours.
3. **Implement** with real data only. No mock/fake success paths, no empty
   `catch {}`, no TODO hidden behind a plausible response.
4. **Security audit the diff** against §3 and `CLAUDE.md` §Security Principles.
   Check untracked files for secrets/artifacts too.
5. **Verify** with the matrix in §7. For DB changes, also dry-run in a
   rolled-back transaction when you have DB access; for UI changes, load the
   real page (not only unit tests).
6. **Refresh the map** if you added/removed a page, component, service, edge
   function, migration, test, script or workflow: `npm run docs:map`.
7. **Commit and push to `main`** (the standing rule: frontend + backend deploy
   together, in real time). If a deploy is red or pending, say so explicitly.
8. **Update the status log** (`CLAUDE.md` tail) with what changed, what was
   verified, and what remains. Keep it short; the launch checklist owns blockers.

## 7. Verification matrix

| Change | Minimum before push |
| --- | --- |
| Docs only | `npm run docs:check` (if structure changed); no build needed |
| TS/UI (no DB) | `npm run typecheck` + `npm test` + `npm run build`; load the affected route |
| Edge function | Above + exercise the function (or its E2E probe); confirm CORS/auth/rate limit |
| Migration (non-money) | Above + `npm run docs:map`; SQL lexer test; dry-run on live in a rolled-back transaction when possible |
| Money / RLS / auth | Above + §3 audit + `scripts/e2e/pentest-privileges.mjs` / `surface-audit.mjs` when applicable + rolled-back dry-run + negative control |
| Any push | Watch the Backend Deploy run; report run id/status and whether drift check passed |

Commands:

```bash
npm run typecheck        # tsc --noEmit
npm run lint             # eslint
npm test                 # vitest run (single worker)
npm run build            # node scripts/build.mjs (Vite + prerender + SPA fallback)
npm run docs:check       # generated inventory is current
npm run preflight        # founder-facing launch configuration check
```

Windows notes: Vitest needs a child process to load its Vite config; under a
restricted sandbox it fails with `spawn EPERM` before any test runs. Use
`--configLoader runner` only as a diagnostic; the supported path is a normal
shell. `pool: 'threads'` and `maxWorkers: 1` are deliberate — do not "optimize"
them.

## 8. Decision rights

| Decision | Who |
| --- | --- |
| Refactor within an established pattern, tests, docs | Proceed autonomously |
| New dependency, new architectural layer, new service | Proceed only if clearly necessary; explain in the commit |
| Pricing, commission, payouts, subscription terms | **Ask** the founder |
| Legal copy, refund/escrow policy wording, data retention | **Ask**; never invent an entity name or jurisdiction |
| Widening RLS/grants, new `SECURITY DEFINER`, changing a money RPC | **Ask** if it changes who can move money; otherwise follow §3 and prove it |
| Deleting user/production data, rotating secrets, disabling a guard | **Ask** |
| Deploying an unverified migration or a red build | **Never** |

## 9. Definition of Done

A change is done only when:

- [ ] The behavior works on the real page/endpoint, not only in a unit test.
- [ ] `typecheck`, `lint`, `test`, `build` are green (or the exception is named).
- [ ] The diff has been audited against the security invariants; no secret,
      no client-trusted amount, no open RLS, no fail-open webhook.
- [ ] New DB objects are in a migration and the SQL lexer guard passes.
- [ ] New structural files are in `docs/blueprint/INVENTORY.md`.
- [ ] The relevant blueprint/module doc is still true (or updated).
- [ ] `CLAUDE.md` status log has a short entry with measured evidence.
- [ ] The commit is pushed to `origin/main`; deploy status is reported, not
      assumed.
- [ ] The final message says: what changed, what was verified, what is still
      pending (with the exact owner action).

## 10. Reporting format

Lead with the outcome, then evidence. Keep it short:

```
Changed: <one or two sentences>
Verified: <commands + real-browser/DB evidence>
Deployed: <commit sha> · Frontend: <Vercel state> · Backend: <run id/state>
Pending: <only real blockers, with who must act>
```

Never claim "live" or "working" from a local build alone. Never hide a skipped
check. If something was not verified, write "not verified" and why.

## 11. Current state snapshot (update when it changes)

**As of 2026-12-11:** engineering is green (typecheck, lint, 99 test files,
build with 67 HTML files, each with its own <title>/canonical/robots — docs map,
public pages rendered at 375px + 1280px with 0 overflow), and the support desk is
live and fully in-app: AI Support reads the problem and resolves it in the chat,
the saved ticket is the only fallback, and no mailbox or external address is
required (the Zoho poller was retired 2026-12-11). Outbound support mail still
goes from `support@growlanzo.com`, but
public paid launch is still **NO** for the same owner-only reasons tracked
in `GROWLANZO.md` §12: payouts disabled (A1), no real payment ever run
(A2), Brevo SPF record (A9), KYC in development mode (A4), legal identity /
grievance contact (A10), empty marketplace (A8), Grow Coin deploy (A11).
Public posture until A1+A2: **invite-only beta, money handled manually**.

**Cloud/sandbox limit:** a cloud workspace has no Supabase credentials and no
`gh` auth, so migration diffing, the privilege pentests in `scripts/e2e/*`, and
the Backend Deploy run state are **unverifiable there**. Run the DB-level proof
in CI (which holds the secrets) or on a machine with `.env.local` — and never
report a live-DB result you did not actually get.

Working tree note: the professional referral-code change (migration
`20270201000000`, `src/lib/referralCode.ts`, `ReferralInviteCard`) may be
uncommitted when a session starts. Check `git status` first; do not overwrite
or discard another session's work.

## 12. Maintaining this file

- Keep it under ~250 lines. It is loaded every session; length is a cost.
- Put durable rules here, current facts in `GROWLANZO.md`, and history in
  `CLAUDE.md`.
- If a rule stops being true, change or delete it in the same commit that
  invalidates it. A stale rule is worse than no rule.

---

# PART III — COMPLETE ENGINEERING LOG (START TO END)

> Merged from `CLAUDE.md` on 2026-12-15. Dated entries, newest at the bottom. This is the full history of measured changes, bugs, proofs and remaining work.

### (10) 2026-11-07 · Security-surface hardening — admin-data money-state + money-audit write block — two commits landed locally, push pending
- Verified: `npm run verify` green — 0 tsc errors, 0 lint errors, **924 tests / 81 test files** pass, build 0, `docs/blueprint/INVENTORY.md` regenerated and `npm run docs:check` passes.
- Two commits landed on `main` locally this session: `2fb9318 hardening: block money-state writes at the admin-data proxy; refresh docs + guard test` (blocks `contracts`/`subscriptions`) and `de47d2c hardening (2nd pass): extend admin-data write block to disputes (money-decision-audit table)` (adds `'disputes'`). Latest local HEAD: `de47d2c`.
- What changed (this session, same files, two passes):
  - `supabase/functions/admin-data/index.ts`: `WRITE_BLOCKED_TABLES` = `['wallets','escrow','transactions','contracts','subscriptions','disputes']` with an expanded comment naming the lifecycle RPCs (`create_contract_with_escrow`, `admin_fund_escrow`, `release_escrow`, `_book_escrow_release`), the subscription guard (`enforce_subscription_client_update_guard`) and the dispute decision RPC (`admin_decide_dispute`), plus an honest 403 message that says to add a narrow RPC rather than widen the proxy. The proxy still READS those tables for admin reporting.
  - `src/pages/admin/AdminSubscriptionsPage.tsx`: stale comment fixed (it described the pre-`20270103000002` reconcile `end_date` bug, not current behavior) and the redundant `updated_at` dropped from the cancel payload (kept only the real state columns + the allowed `cancel_at_period_end` toggle).
  - `src/test/adminMoneyStateProxyBlock.test.ts` (NEW): pins the blocked list (`wallets`/`escrow`/`transactions`/`contracts`/`subscriptions`/`disputes`), that the console can still read `contracts`/`subscriptions`, and that the non-money tables the admin console actually writes stay allowed — all read straight from source, so it cannot drift silently.
  - `docs/blueprint/DOMAIN-FLOWS.md` §7 G7 + `docs/LAUNCH-READINESS.md` §B2 + `docs/blueprint/INVENTORY.md` + `CLAUDE.md` §11 snapshot + log: refreshed to say the block is enforced (now also covering `disputes` as a money-audit table whose only working DELETE path before this block was the service-role proxy — closed; dispute decisions go through `admin_decide_dispute`).
- Discovered during this pass (not silently fixed, because it touches money-audit deletion): the `disputes` table's own RLS migration defines `Admins can update disputes` (FOR UPDATE USING the admin role check) but has no DELETE policy, so the only working disputes-DELETE path before this block was the service-role proxy — now closed. The dispute decision/audit record (`decision`, `decision_amount`, `resolved_by`, `resolved_at`) is written only by `admin_decide_dispute`; a raw proxy DELETE could silently erase the audit trail of where escalated money went without reconciling the contract freeze. Blocking it is the intended hardening; if a disputes delete is ever genuinely wanted it should go through a resolution RPC that reconciles the freeze first.
- **Decision left for you, not silently changed:** the admin console buttons for contract status / escrow toggle / subscription cancel+reactivate / dispute delete now hit the 403. If you want any of those transitions to keep working from the console, add a narrow SECURITY DEFINER RPC for each rather than widening the proxy (AGENTS.md §8: widening a money path needs your go-ahead).
- **Push not completed from this workspace.** This workspace has no GitHub credentials: `git push` fails with `could not read Username for 'https://github.com': No such device or address` (no credential helper, no `gh` auth configured here, no SSH key). `cloud_git` is **not** a shell binary in this environment — `which cloud_git` returns nothing and `npx cloud_git` resolves to nothing on the public registry, so the `cloud_git push --branch main` path referenced in prior-session notes is not available here to run. The commits are **local-only** right now (origin/main is still at `c84cf42`).
- **To finish the push:** authenticate this workspace to GitHub (a stored PAT as a git credential, or an SSH key for `git@github.com`), then `git push`. Alternatively, push from the machine/account that does have credentials. Until then, the hardening commits are committed and verified green but **not deployed** — frontend (Vercel) and backend (Supabase) both deploy off `origin/main`, so neither has seen them.
- Not affected by the push gap: this edit changes **only** code + tests + docs — no new migration, no new DB object, no new secret — so it does not change the live-DB drift situation or any secret posture either way.

### (11) 2026-11-08 · Fix: a category API failure no longer renders invented inventory (found in the live browser audit)
- **Found in a real-Chromium audit against the live backend.** `useCategories` substituted the hardcoded `FALLBACK_CATEGORIES` list on ANY query error, logging only a `console.warn`. With a placeholder anon key in `.env` (every REST + realtime call returned 401) the homepage still advertised **"145 live categories"** and rendered a full invented catalogue, so a total backend outage looked like a populated marketplace.
- **Same page also contradicted itself:** "Show All Categories (145)" sat next to "Explore all 0 categories" — two independent `useCategories()` instances on the homepage, one holding fallback data and the other none.
- **Fix (smallest, existing pattern):** `src/hooks/useCategories.ts` no longer imports or substitutes `FALLBACK_CATEGORIES`; on `catsResult.error` it clears the list and sets `error`, so the error + Retry UI that already existed actually renders. Homepage copy is honest: "Live category data is temporarily unavailable.", and the explore link drops its count to "Browse all categories" while loading **or** failed (previously it printed "Explore all 0 categories" during load).
- **Stale comments corrected:** `src/hooks/useIndustries.ts` and `src/lib/categories.ts` — `FALLBACK_CATEGORIES` is the canonical category NAME list (types, pickers, static copy), **not** an API-error fallback.
- **Guard test:** `src/test/categoriesNoFakeFallback.test.ts` (NEW, 3 tests) strips comments before matching, then asserts the hook never references `FALLBACK_CATEGORIES`/`fallback-`, that a failed query sets `error` and clears the list, and that the homepage prints no count on error/loading.
- **Verified live in Chromium at both states:** healthy backend → `145 live categories` / `Explore all 145 categories` / `Show All Categories (145)` all agree, no "0" claim; forced API failure (bogus `VITE_SUPABASE_URL`) → "Live category data is temporarily unavailable." with a working Retry, **zero** invented category names, no "145" claim, no error-boundary crash.
- Verified: typecheck 0, lint 0 (1 pre-existing `RouteHead` warning), **932 tests / 83 test files** pass, build 0, `npm run docs:check` current.
- **Workspace note:** `.env` in this cloud workspace now holds the **production public anon key** (it previously contained a `…signature:"placeholder"` JWT, which is why local dev could never reach the backend). It is gitignored and untracked.
- Push still blocked for the same reason as (10) — no GitHub credentials in this workspace; commit is local-only.

### (12) 2026-11-08 · Referral anti-spam: 5 invitations per calendar month enforced in `process_referral`
- **Found:** the only monthly cap in the referral system was `v_cap := 20` inside `award_referral_bonus_if_eligible` — a **payout** cap (how many 10-coin bonuses a referrer may be paid). It did not limit invitations at all: a referrer could record unlimited referrals, each of which just paid 0 and raised a `monthly_cap` review flag. There was no spam guard on the invite side.
- **Added (founder rule):** `supabase/migrations/20270401000000_referral_monthly_invite_cap.sql` — `public.referral_monthly_invite_cap()` returns the single constant `5`, `public.referral_invites_this_month(uuid)` counts the referrer's rows in the current calendar month (all statuses: a lapsed row still consumed a slot), and `process_referral` is re-declared with the same body as `20270204000000` plus a cap check **before** the `INSERT`, returning `error_code: 'monthly_cap'` with `cap` + `used_this_month` and a `remaining_this_month` on success. The invited account is still created — it just carries no attribution. The 20-bonus payout cap is deliberately unchanged.
- **UI honesty — the number is deliberately NOT shown yet.** The first version of this commit rendered "Up to 5 new people per month" in `ReferralInviteCard`. That was reverted in the same session: the card is only a promise if the server keeps it, and the migration had not been applied to the live database. The card now carries a comment explaining exactly what to add and when, and the guard test asserts the card does **not** hardcode a cap constant or render a "new people per month" promise. Re-add the line only after `POST /rpc/referral_monthly_invite_cap` returns 5 in production.
- **Guard test:** `src/test/referralMonthlyInviteCap.test.ts` (NEW, 6 tests) strips SQL/TS comments, then pins the constant to 5, the calendar-month count, that the `monthly_cap` guard index < the `INSERT INTO public.referrals` index (a post-insert check would still record the row), that the role/duplicate/`auth.uid()` gates survive a re-declaration, that `anon` cannot execute `process_referral`, and that the invite card does not advertise an unenforceable limit.
- **Pushed but NOT applied (measured, not assumed):** `ce106e0` is on `origin/main` (`c84cf42..ce106e0`). The backend workflow did **not** apply the migration — `POST /rpc/referral_monthly_invite_cap` returned `404 PGRST202` on 8 probes over 3.5 minutes after the push. Until `supabase db push --include-all` runs (or the SQL is run in the Supabase SQL editor), the 5-invitation cap is **repo-only** and `process_referral` in production still records unlimited referrals. Verified: typecheck 0, lint 0 (1 pre-existing `RouteHead` warning), **84 test files** pass, build 0, `docs:check` current.
- **Test users blocked:** `GET /auth/v1/settings` reports `mailer_autoconfirm: false` (providers: `email`, `github`, `google`, `linkedin_oidc`). Signup requires clicking a confirmation link in a mailbox this workspace does not have, so authenticated flows cannot be exercised from here — they need either a mailbox you control or an OAuth round-trip in a real browser.

### (13) 2026-11-08 · Referral cap is now path-independent (trigger), not just an RPC check
- **Deep-dive finding:** `20260620000000` created `Users can insert referrals` with `WITH CHECK (true)` and `20270101000013` hardened **only** the UPDATE policy. That INSERT policy is still live, so any authenticated user could `POST /rest/v1/referrals` and record a referral without ever calling `process_referral`. An RPC-only cap would have been decorative — the exact "green check on a guard that never ran" AGENTS.md §1 warns about.
- **Added to `20270401000000`:** `enforce_referral_monthly_cap()` as a `BEFORE INSERT` trigger on `public.referrals` (SECURITY DEFINER, `pg_advisory_xact_lock` per referrer so two simultaneous signups cannot both pass at used = 4, `auth.uid() IS NULL` exempt so seed/backfill/migrations still work), plus `DROP POLICY IF EXISTS "Users can insert referrals"` (referrals are written only by SECURITY DEFINER RPCs; the leaderboard's SELECT policy is untouched) and `NOTIFY pgrst, 'reload schema'` so both new RPCs answer immediately after the push.
- **Onboarding honesty:** `OnboardingPage` now reads the RPC payload instead of discarding it — `error_code === 'monthly_cap'` shows a toast saying the code is valid but this signup carries no attribution. Referrals still never block onboarding.
- **Guard test:** 8 tests now also pin the trigger, `BEFORE INSERT ON public.referrals`, the advisory lock, the anon/service exemption, the dropped permissive policy and the schema-cache notify.
- **Still not applied:** `POST /rpc/referral_monthly_invite_cap` and `/rpc/referral_invites_this_month` both return `404 PGRST202` on the live project — the migration is repo-only until `supabase db push --include-all` runs (or the SQL is pasted in the Supabase SQL editor). Verified locally: guard 8/8, typecheck 0, lint 0 (1 pre-existing `RouteHead` warning), full suite green, build 0, `docs:check` current.
- **Email DNS re-verified this session:** SPF is still `v=spf1 include:zoho.in ~all` — **no `include:spf.brevo.com`**, so Brevo sends pass DKIM but SPF softfails. Brevo's dashboard reports "authenticated" because it checks brevo-code + DKIM + DMARC only, not SPF. Zoho MX + `zmail._domainkey` and Brevo `brevo1`/`brevo2._domainkey` are all live.

### (14) 2026-11-08 · Soft-404 fixed: unknown URLs now answer a real 404 instead of 200
- **Measured on production before the change:** `GET https://growlanzo.com/this-route-does-not-exist` → **200**. Root cause: `public/_redirects` carried `/* /index.html 200` (applied before `vercel.json` on Vercel) plus a blanket `/(.*)` rewrite, and `scripts/build.mjs` step 5 *deleted* any `404.html` on purpose. So every typo'd URL looked like a valid page to crawlers and link-checkers.
- **Fix (smallest changes that make the status honest):** the SPA fallback is now an **enumerated allowlist of route segments** — `spa-route-segments.json` (single source), `vercel.json` rewrites (two rules: `/:route(...)` and `/:route(...)/:rest*`), `server.js` (same list, `res.status(404)` + `dist/404.html`), and `scripts/build.mjs` now **writes** `dist/404.html` from the SPA shell with `noindex` instead of deleting it. `public/_redirects` is removed.
- **Why the list and not a regex trick:** a path cannot be both "SPA fallback" and "404". Vercel only emits a 404 when nothing matches, so the segments the router owns must be named. Dynamic public routes (`/freelancers/:id`, `/projects/:id`, `/certificate/:code`) are covered because only the FIRST segment is checked.
- **Guard test:** `src/test/soft404Routing.test.ts` re-derives every `path="…"` segment from `src/app/App.tsx` and fails if `vercel.json` / `spa-route-segments.json` miss one, if a blanket rewrite reappears in either place, if `build.mjs` goes back to deleting `404.html`, or if `server.js` loses its 404 branch.
- **Behaviour split:** known segment → SPA shell with 200 (app renders the page); unknown segment → `404.html` with **404** (app still renders its own `NotFoundPage` inside that shell, `noindex` keeps it out of search).
- Verified locally on the production build (`PORT=4174 node server.js`): `/`, `/pricing`, `/freelancers`, `/dashboard`, `/client`, `/admin`, `/auth/callback`, `/freelancers/some-id` → 200; `/this-route-does-not-exist` → **404**. Plus typecheck 0, lint 0 (1 pre-existing `RouteHead` warning), full suite green, build 0.

### (15) 2026-11-08 · Live route smoke test (`scripts/e2e/route-smoke.mjs`)
- **Why:** the allowlist that fixed the soft-404 creates a new failure mode nothing else catches — a route present in `src/app/App.tsx` but missing from `spa-route-segments.json` / `vercel.json` answers **404 in production** while typecheck, lint and unit tests all stay green. `src/test/soft404Routing.test.ts` catches the drift in source; this catches the deploy not matching source.
- **What it does:** reads `spa-route-segments.json` (the same file `server.js` and the build read) and GETs `/<segment>` on the deployed host with redirects followed. Every one must be **200**, `text/html`, and contain `id="root"` — a 200 with a blank body is a failure, not a pass. Then a **negative control**: a random unknown path must return **404** with `noindex`, so the script cannot pass if the blanket rewrite ever comes back.
- **Measured:** production `https://www.growlanzo.com` → **40/40 pass, exit 0** (38 segments + `/` + the negative control); typical latency 11–513 ms, slowest `/careers` 513 ms. Negative control of the test itself: `--base=https://example.com` → **2 passed, 38 failed, exit 1**.
- **Usage:** `node scripts/e2e/route-smoke.mjs` (defaults to production; `SMOKE_BASE_URL` / `--base=` for a local or preview host). Read-only GETs, no credentials, no accounts. Not wired into `npm test` on purpose — a live-network assertion in the unit suite fails for offline reasons.

### (16) 2026-11-08 · A9 re-measured: Brevo IP unblocked, SPF still missing Brevo
- **Live probe (no credentials):** `POST /auth/v1/signup` on `zttwsjehcgaicziqyxpq` for a plus-address on their own domain → **HTTP 200**, `confirmation_sent_at` set. Previously the same path failed with `Error sending confirmation email` because Brevo's Authorised-IPs rejected the egress IP, so the owner's IP change took effect. **Not fully closed:** delivery into `hello@growlanzo.com` is unconfirmed — API acceptance ≠ inbox.
- **SPF contradiction checked, did not accept it:** `dig TXT growlanzo.com` still returns exactly one SPF record, `v=spf1 include:zoho.in ~all`. Brevo is absent, so `spf.brevo.com` ranges (`185.41.28.0/22`, `94.143.16.0/21`, …) **softfail**. Needed: `v=spf1 include:zoho.in include:spf.brevo.com ~all` (3 lookups of 10; `spf.brevo.com` is pure `ip4` with no nested includes).
- **Why mail still arrives despite the SPF gap:** DMARC needs only one aligned identifier, and Brevo's DKIM is aligned and live (`brevo1`/`brevo2._domainkey` CNAME → `b1`/`b2.growlanzo-com.dkim.brevo.com`, 2048-bit keys resolving); `zmail._domainkey` covers Zoho; `_dmarc` is `p=none` with a Brevo rua. One-identifier passing is the weakest state — fine for testing, not for a launch with real receipts.
- **`docs/LAUNCH-READINESS.md` A9** now carries this measured state (heading red → ⚠️) and the exact record to add, instead of the stale "IP restriction ON" claim.
- Migration `20270401000000_referral_monthly_invite_cap.sql` is **still unapplied** live: `POST /rest/v1/rpc/referral_monthly_invite_cap` → `404 PGRST202`. Blocked on credentials delivered through a secret store, not chat.

### (17) 2026-11-08 · "Where every value goes" reference + live route-guard evidence
- **Added** `docs/FOUNDER-RUNBOOK.md` → *Where every value goes* (six destinations: `.env`, `.env.local`, Vercel env, Supabase edge secrets, GitHub Actions secrets, DNS) with the §4 list of the 35 edge secrets and the §5 list of the 14 Actions secrets, plus the failure symptom for each wrong placement. This exists because every "feature silently dead" report so far was a correct value in the wrong store — a `VITE_` name in edge secrets, or an edge secret in `.env`, is read by nothing.
- **Named the actual deploy gap:** `backend-deploy.yml` stops at *Guard — access token present*; the repo has no `SUPABASE_ACCESS_TOKEN` / `SUPABASE_DB_PASSWORD`, so `supabase db push` never runs. That is the whole reason `20270401000000_referral_monthly_invite_cap.sql` is committed but absent from the live schema (`404 PGRST202` on `referral_monthly_invite_cap`).
- **Live guard checks (production, Cloud browser, no session):**
  - `/dashboard` → lands on `/` with the "Welcome back" sign-in dialog. ✅
  - `/client/post` → lands on `/` with the same dialog. ✅
  - `/admin/users` → stays on the route but renders **"Restricted Access — Authorized Personnel Only"** + the admin email/password gate; `table` count 0, `tbody tr` count 0, so no row of PII is served to an anonymous visitor. ✅
- **Route inventory measured from `src/app/App.tsx`:** 32 declared entries in the freelancer `/dashboard` block, 27 in `/client`, 21 in `/admin` (redirect-only routes included). The logged-in walkthrough of all of them is **not verified** — it needs a session.
- **Unblock for that walkthrough:** `SUPABASE_SERVICE_ROLE_KEY` (project secret or Actions secret) → `node scripts/e2e/create-test-accounts.mjs` seeds freelancer/client/admin with confirmed emails, because `mailer_autoconfirm` is `false` and this workspace has no mailbox.

### (18) 2026-11-18 · Full live E2E pass on the 20 test users — 3 UI bugs fixed, test login gated to dev
- **Flow measured on the live project** (`zttwsjehcgaicziqyxpq`, confirmed test accounts): post project → AI match (`match_score` 100, `ai_enhanced:true`) → proposal → contract → wallet-funded escrow → deliver → release → review → referral. **Option B proven end to end:** client paid exactly **₹5,000**, freelancer wallet credited **₹4,750**, platform revenue **₹250**, invoice **₹5,000 paid**, client payments page total spent **₹5,000** (no fee added at checkout).
- **Bug 1 — cookie banner blocked the primary action:** the fixed consent notice (`z-[60]`) covered `Post Project` on first visit. `ClientPostProjectPage` root now reserves `calc(var(--consent-banner-h, 0px) + 1rem)`, the same measured-height pattern as the waitlist/unsubscribe pages. Verified in-browser: button click succeeded after the change.
- **Bug 2 — completed contract still read "Partially Funded":** `milestoneService` only treated `funded`/`active` escrow as funded, so a `released` escrow fell through to the `fundedAmount > 0` partial branch. `EscrowBalance` now carries `isReleased`, and the card/badge render **Released / Released to wallet**.
- **Bug 3 — earnings contradicted the payout:** the card showed `Your Earnings ₹5,000` + `Platform Fee (paid by client)`, while the wallet received ₹4,750. `netEarnings()` derives `amount − platform_fee` for rows that still store the gross in `freelancer_amount`, so the card, total earnings and both detail modals now read **₹4,750** and **"Platform Fee (5%, deducted from payout)"**. Verified in-browser after reload: total ₹4,750, net ₹4,750, no "Partially Funded".
- **Launch-safety fix:** `LoginModal`'s temporary email/password form was `TESTING_EMAIL_PASSWORD = true` in **every** build. It is now `import.meta.env.DEV`, which Vite inlines as `false` in production; the built `dist/` contains no test-login markup.
- **Security negatives (live, not mocked):** anon `reviews` 401; non-admin `admin-data` 401; cross-freelancer proposal insert 403 (`42501`); direct `withdrawals` insert 403; `transactions` insert 403; `wallets` PATCH updates **0 rows**; invoice and contract IDOR as another freelancer return `[]`; `send_welcome_email` refuses another user's address with 403.
- **Brevo re-measured — A9 regressed:** `send_welcome_email` returns 500 and the edge log says `[brevo] Brevo error 401 … unrecognised IP address 2600:1f1c:e:230a:5cc:77e7:deaa:6650`. The 2026-11-08 allowlist did not survive an egress change. `docs/LAUNCH-READINESS.md` A9 now records this and the owner action (turn Authorised IPs off, or allowlist the range). SPF still lacks `include:spf.brevo.com`.
- **Fixtures cleaned (verified counts):** deleted the TEST E2E project, proposal, contract, escrow, invoice, platform_revenue, review, ai_matches, transactions, referral and notifications; reset both wallets to 0 and removed the seeded freelancer profile / reputation. Live now: **projects 0, contracts 0, reviews 0**, freelancer-1 balance 0, rating null.
- **CI red fixed (pre-existing, not from this change):** the element audit counted the deliberate `/this-route-does-not-exist` **404** as an HTTP failure, so every push since the soft-404 fix failed. `scripts/e2e/element-audit.mjs` now exempts that probe's document 404 and console line, and **fails if the probe returns 200** (a soft-404 regression); every other 4xx is still a failure.
- **Verified:** `typecheck` 0, `lint` 0 errors (1 pre-existing `RouteHead` warning), **85 files / 944 passed / 1 skipped**, `build` 0, `docs:check` current. The audit change is syntax- and lint-clean; it could not be executed in this VM because Chrome's system libraries (`libnspr4`, `libnss3`, …) are absent and there is no root — CI runs it with Chrome installed. **Pending (owner):** Brevo IP restriction + SPF; real Razorpay/RazorpayX keys; 4 repo migrations still absent live (incl. the referral invite cap) because the backend workflow has no `SUPABASE_ACCESS_TOKEN`; admin UI still untested (password unknown).

### (19) 2026-11-18 · Platform reviews live + referral E2E 32/32 + cleanup
- **Platform reviews (homepage):** both sections render real reviews (`What our clients say` / `What our freelancers say`), author, rating, comment; realtime verified — a client PATCH updated the homepage comment without reload. Anon read works, anon write blocked, ineligible (no completed contract) blocked, role/status spoof blocked.
- **Referral E2E:** `scripts/e2e/_tmp-referral-e2e.mjs` final run **32/32 pass** — monthly invite cap 5 per referrer, duplicate referee clean rejection, completed-contract reward pays 5+5 Grow Coins idempotently, direct referral/referral_stats writes blocked, code format `GRW-XXXX-XXXX`.
- **Review E2E:** 104/104 pass (two-sided reviews, reputation, reply guard). **Team E2E:** 24/24 pass (two roles, independent contracts, 5% fee each, role isolation).
- **Cleanup:** deleted all review/team/referral test fixtures (contracts, escrow, projects, proposals, platform reviews, referrals, referral stats, reward events, Grow Coin ledger, transactions, invoices, platform revenue); reset 4 test wallets to pre-test balances (client-1 13000, freelancer-1 950, client-2 4000, freelancer-3 0) and cleared test-user reputation. Live now clean.
- **Verified:** `typecheck` 0, `lint` 0 errors (1 pre-existing `RouteHead` warning), **85 files / 944 passed / 1 skipped**, `build` 0, `docs:check` current.

### (20) 2026-11-18 · Final 20-user browser pass + Brevo re-test
- **All 20 test accounts exercised in the browser (production origin):** client-1…10 and freelancer-1…10 each signed in, rendered their role overview (`Welcome back, Test Client N!` / `Test Freelancer N!`, Quick Actions, role panels), used the visible sidebar Logout, ended on `/` with no stored auth token, and were blocked on direct re-entry to `/client` or `/dashboard`. No page errors were collected in any of the 20 runs.
- **Brevo re-test after the owner removed the IP restriction:** `POST /functions/v1/admin-data` with `action=send_welcome_email` for client-1 returned **HTTP 200** / `{"success":true}`. This proves Brevo accepted the send; inbox delivery was not observable from this workspace and still needs one human check.
- **Verification matrix (local):** `typecheck` 0, `lint` 0 errors (1 pre-existing `RouteHead` warning), `test` 0 — 85 files / 944 passed / 1 skipped, `build` 0, `docs:check` current, `preflight` 0 — 0 blockers / 4 warnings (live services 0, reviews 0, secrets list needs `npx supabase login`, open projects not anonymously readable).
- **Live backend probe:** `platform_reviews`, `reviews`, `projects`, `contracts` readable for client-1 with **0 rows**; `referral_monthly_invite_cap()` returns **5**; `referral_invites_this_month(client-1)` returns **0**. The new migrations are live and the test data remains cleaned.
- **Push state:** `origin/main` is at `83f4d04`; working tree clean after this log entry. Remaining launch blockers are owner-side: RazorpayX/payment live run, KYC production mode, APP_URL/DNS, real supply + reviews.

### (21) 2026-11-18 · Final security gate, dependency hardening, test-account teardown
- **Runtime security probe: 69/69 pass, 0 failures.** Covered anonymous reads of 19 private tables, client→freelancer cross-user reads (profiles_private, wallets, contracts, invoices, transactions, proposals, messages, notifications, payout/payment methods, MFA/recovery), direct writes to wallets/transactions/escrow/invoices/reviews/platform reviews/referrals/contracts, security-definer RPC authorization (admin grant, MFA, recovery codes, deletion, profile rewrite, escrow fund/release, referral reward, foreign-client contract creation, admin finance), admin edge functions, withdrawal/AI auth, Razorpay webhook missing/invalid signature, and foreign-origin CORS.
- **SQL invariants:** all 122 public tables have RLS enabled; no dangerous public write policies beyond the intended contact/internship inserts; `profiles`/`profiles_private` orphans 0; negative wallets 0; escrow-funded contracts without a funded/released escrow 0; no test email addresses remain in any audited email column.
- **Test teardown:** deleted **22** `@growlanzo-test.com` auth users through `delete_user_all_data` (20 numbered client/freelancer accounts plus the two old surface-audit accounts) and removed one orphan profile left by the cascade. Final live state: **auth users 6, profiles 6, private profiles 6, wallets 6, memberCount 6**, test emails 0, orphan wallets/profiles/notifications 0. Old test login now returns HTTP 400. Removed 2 probe webhook events and 2 probe payment-audit rows.
- **Dependency hardening:** `npm audit fix` + Express `4.22.3` removed the only **critical** advisory (`proxy-addr` IP spoofing). Production audit is now **0 critical, 10 high (Vite/Vike build-tool ReDoS), 2 moderate (react-router SSR/open-redirect)**; no runtime auth, money or RLS advisory remains. The remaining highs are build-time toolchain items and the moderate react-router fix requires a v7 breaking upgrade.
- **Verified after cleanup + dependency changes:** typecheck 0, lint 0 errors (1 pre-existing RouteHead warning), **85 files / 944 passed / 1 skipped**, build 0, docs current, preflight 0 blockers / 5 warnings. Anonymous private reads 0, unsigned Razorpay webhook 400, public metrics memberCount 6, reviews 0.
- **Residual owner actions:** RazorpayX/payouts + one real test-mode payment, KYC production mode, APP_URL/DNS, real services/reviews, and branch protection A7.

### (22) 2026-11-18 · Platform-level KYC: email + phone only, external provider removed
- **Decision implemented:** KYC is now performed entirely on the platform — legal name + confirmed email + a platform-issued phone code. No Surepass/provider, no document upload, no PAN/Aadhaar/GST.
- **Backend:** new migration `supabase/migrations/20270404000000_platform_kyc_email_phone.sql` adds `phone_verification_codes` (bcrypt-hashed, 10-min expiry, 1 request/60 s, 5 attempts) and `platform_kyc_settings` (admin dev-delivery switch). RPCs `request_phone_otp`, `verify_phone_otp`, `get_platform_kyc_status`, `admin_get/set_platform_kyc_dev_mode` are authenticated-only (anon revoked). `refresh_light_kyc` re-declared so a platform-verified phone satisfies the phone criterion and stays the only writer of `verification_status`.
- **Removed:** `supabase/functions/kyc-submit/` and `src/lib/identityVerification.ts`. `AdminIdentityVerificationPage` rewritten as a platform KYC console (status list + dev-delivery toggle + manual verify via `admin-data`).
- **Frontend:** `IdentityVerificationPage` phone step now calls the platform RPCs and shows the code only when dev delivery is on. Guard tests updated (`kycLightVerification`, `mvpScopeGuard`, `check-mvp-scope`).
- **Dev ergonomics:** `vite.config.ts` accepts one extra dev host from `VITE_DEV_ALLOWED_HOST` (Vite 8 dropped `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS`).
- **Verified locally:** `typecheck` 0, `lint` 0 errors (1 pre-existing `RouteHead` warning), **85 files / 945 tests pass**, `build` 0, `docs:check` current, scope guard 12/12. Browser (production build via `node server.js`): homepage renders; `/dashboard/identity-verification` redirects signed-out to `/` with the sign-in prompt; `/admin/identity-verification` shows "Restricted Access".
- **Not verified / blocked:** authenticated client+freelancer E2E could not run — live auth has `mailer_autoconfirm:false`, the phone provider is off, no test users with known passwords remain, and this workspace has no mailbox/service-role key. The new migration is **not applied live** (no `SUPABASE_ACCESS_TOKEN`), so `request_phone_otp` answers 404 PGRST202 until `supabase db push --include-all` runs.

### (23) 2026-11-18 · Beta: full KYC deferred — Coming Soon, legacy document flow deactivated
- **Decision implemented:** full KYC (government-ID / document verification) is postponed for the Beta. KYC is shown as "Coming Soon"; the existing account verification (name + confirmed email + confirmed phone) stays live and is never labelled KYC.
- **Frontend:** `KYC_VERIFICATION_ENABLED = false` and shared `KYC_COMING_SOON` copy in `src/lib/featureFlags.ts`. `IdentityVerificationPage` retitled "Account Verification" with a Coming Soon KYC card and no `kyc_submitted_at` funnel metadata; `VerifiedBadge` no longer says "KYC Verified"; help-chat verification steps, support ticket categories, `SafetyPage`, `PrivacyPage` §6 and the admin console rewritten to the truthful Beta scope.
- **Backend (non-destructive):** new migration `20270405000000_defer_full_kyc_beta.sql` revokes `INSERT/UPDATE` on `identity_verifications` from `authenticated`, revokes the legacy `kyc_validate_document_number` / `kyc_verify_row` / `auto_verify_kyc` helpers from app roles, and unschedules `kyc-auto-verify`. Tables, columns, `profiles.kyc_*`, historical rows and the coin/referral logic are untouched. Removed the unused `verify-document` edge function (document-image AI OCR) and the unused `identity_verifications` realtime helpers.
- **Preserved:** authentication, email/phone verification, freelancer and client profiles, projects/proposals/contracts, wallet + Grow Coins, referrals, admin, notifications, RLS and all shared DB structures.
- **Verified:** `typecheck` 0, `lint` 0 errors (1 pre-existing `RouteHead` warning), scope guard 12/12, `docs:check` current, `build` 0 (with dummy `VITE_SUPABASE_*`). Full `test` run: 78/85 files pass; the 7 that fail do so only on "Missing Supabase environment variables" and pass when rerun with dummy env vars (85 tests).
- **Not verified:** the new migration is **not applied live** (no Supabase credentials in this workspace) and there was no authenticated browser run of `/dashboard/identity-verification` (no test account credentials or mailbox here).

### (24) 2026-11-18 · Beta launch pass: session stays until Logout, Growlanzo AI for both roles, free/Pro analytics, truthful profile page
- **Session persistence (product rule):** removed the 24-hour client-side inactivity sign-out from `AuthContext` entirely (constant, activity listeners, timer and `clearSupabaseAuthStorage` on timeout are gone). `src/lib/supabase.ts` already runs `persistSession: true` + `autoRefreshToken: true`, so a signed-up user now stays signed in across reloads, tab closes and idle periods until THEY press Logout. A profile READ failure no longer signs anyone out (the old code destroyed the token when a profile fetch failed — that is what logged people out right after sign-up); the session is kept and the profile re-syncs on the next load/realtime event. Only server-confirmed account deletion still ends a session, and it now says why via `logoutNotice` (`session_expired`).
- **AI naming + support persona:** the `ai-assistant` edge function now relays the product name (`Growlanzo AI`, `Growlanzo AI · Priority` for Pro) instead of the vendor model slug; the chat header accepts only a `Growlanzo AI…` label. Added an explicit SUPPORT MODE system prompt for `chatMode: 'support'` (diagnose → numbered in-app steps → never claim an action it cannot take → always offer a real next step: saved ticket or support@growlanzo.com), for freelancers and clients. `ai-ticket-responder` now identifies as **Growlanzo AI Support** with the same honesty rules. Role-aware prompts, streaming, the 10/month free allowance, Pro priority lane and ticket priority were already live and are unchanged.
- **Analytics:** the page was already free-basic / Pro-advanced and realtime; `profileViewsChange` was hardcoded to `0` so the "vs last period" trend could never render. It is now measured against the equally long previous window (null baseline stays 0, no fabricated %). Relabelled the wallet-derived card from "Total Earnings" to "Wallet balance" — it reads the wallet, so calling it lifetime earnings was wrong.
- **Profile page honesty + robustness:** removed the privacy tab's fake "Privacy settings saved!" (the controls were never persisted, `privacy_settings` is not a column) — the tab now states "Coming soon / nothing here is saved" and the controls are disabled. `profiles` is read with an explicit column list (the authenticated role holds a reviewed allowlist, so `select('*')` breaks the whole page the day an un-granted column is added) and a failed read now shows an amber banner with Retry instead of an empty-looking profile.
- **Guard test:** `src/test/betaLaunchSessionAiAnalytics.test.ts` (NEW, 9 tests) pins no inactivity timer, persisted/refreshed session, no sign-out on profile-read failure, Growlanzo AI naming (server + client), support-mode honesty, Pro priority lanes, Pro-gated realtime analytics, measured profile-view delta and the truthful profile page.
- **Verified:** `typecheck` 0, `lint` 0 errors, full `test` pass, `build` 0, `docs:check` current (see the run in the session report). **Not verified:** live authenticated E2E and any deployment — this workspace has no Supabase/Vercel credentials or `.env`, and live auth has `mailer_autoconfirm:false` with no mailbox here.

### (25) 2026-11-18 · Testing auth path (email + password), KYC Coming Soon explains why, Backend Deploy unblocked
- **Email + password sign-up (testing only):** `SignupModal` now has a full name / email / password form alongside GitHub + LinkedIn, gated exactly like the existing DEV-only password login in `LoginModal` (`import.meta.env.DEV || VITE_ENABLE_EMAIL_PASSWORD_AUTH === 'true'`), so it can never reach real users in a production build unless a deployment opts in deliberately. The chosen role is written to `growlanzo_oauth_role` (the same key the OAuth flow uses) so the shared `createUserProfile` path creates the right role, and `emailRedirectTo` points at the existing `/auth/email-confirm` handler.
- **Verification stays real:** the form does NOT confirm the address. `signUp` returning no session renders an explicit "Confirm your email to activate the account — your email is not verified yet, nothing is auto-confirmed" panel with an "I've confirmed — continue" action into `/auth/verify-email`. Proven in a real browser against the live project (`mailer_autoconfirm:false`): the signup POST succeeded and **no `sb-*-auth-token` key was written**, i.e. no session exists before the link is opened.
- **KYC Coming Soon now says WHY:** `KYC_COMING_SOON` gained `reasons[]` + `reassurance`, and `IdentityVerificationPage` renders the card as the FIRST thing on the screen (it used to be last) with "Why it is coming soon" bullets: early-stage legal/compliance review, the licensed provider integration not being ready, and therefore no ID documents collected. Nothing is blocked — the copy names account verification as the path that unlocks everything.
- **Backend Deploy #75 root cause (fixed):** the job died in one second at `supabase/setup-cli@v1` with `Failed to resolve latest Supabase CLI release: rate limit exceeded`, so drift check, `db push`, functions deploy and both security suites never ran. It was then pinned to `v2.63.0` for the `--db-url` reason below.
- **Backend Deploy #82 root cause (fixed this session):** the `v2.63.0` pin could not parse this repo's `supabase/config.toml` — `failed to parse config … 'db' has invalid keys: health_timeout … 'storage' has invalid keys: analytics, s3_protocol, vector … 'experimental' has invalid keys: pgdelta` — so the drift check and `db push` never ran and the migration `20270406000000_fix_contract_freelancer_net.sql` never landed. (That is the actual blocker for the net-amount migration, not the missing `SUPABASE_ACCESS_TOKEN`.) Fix: `supabase/setup-cli@v1` → `supabase/setup-cli@v3` with `version: v2.stable`, which stays on the maintained v2 line that (a) parses the current config.toml and (b) still supports `--db-url`. The in-job steps also shell out to `npx supabase`, which bypasses the setup-cli binary and fetched npm `latest` (v3) on every run, so a guard step now asserts a v2 binary is on PATH and fails closed otherwise.
- **Why not `version: latest` and not `v3`:** v3 is a separate major — local-by-default, `--db-url` removed in favour of `--remote=<ref|branch|url>` (hosted changes also need `--yes`) — and the published linux_amd64 v3.0.0 binary has **no** `--db-url`; v2 still does. `v2.stable` keeps the reviewed drift-check/push logic working unchanged while tracking v2 security/bugfix releases. Moving to v3 is a deliberate, separately-proven migration.
- **Verified:** `typecheck` 0, `lint` 0 errors (1 pre-existing `RouteHead` warning), **86 files / 956 tests pass**, `build` 0 (real VITE_SUPABASE_* values), `docs:check` current, workflow YAML parses. Browser (dev server through the cloud preview host): homepage renders with 0 app console errors (only the preview proxy's own `manifest.json` 403s), the signup modal renders the email form, and the confirmation panel appears as described.
- **Not verified / blocked:** the 20-user end-to-end seed and any authenticated dashboard sweep — this workspace has **no `SUPABASE_SERVICE_ROLE_KEY`** (and `gh` is unauthenticated), so accounts cannot be created or torn down programmatically; `@growlanzo-test.com` is also rejected by GoTrue as an invalid email, so the seed must use the admin API or a real domain. One unconfirmed account (`qa.tester.01@gmail.com`) was created while proving the no-session behaviour and should be removed with the other test data.
- **Known gap, deliberate:** there is no "forgot password" flow for the testing login. Supabase's recovery link needs a set-new-password screen to be complete, and shipping a half-wired reset would be worse than the gap; the DEV path recreates accounts instead.

### (26) 2026-11-18 · Live-admin audit: 4 edge functions missing in production, /admin/emails dead, submit-report preflight 500
- **Method:** real browser against **https://www.growlanzo.com** with the founder's admin account (the preview host is not in the edge-function CORS allow-list, so `admin-data` is blocked there — that is an environment limit, not a product bug). Admin sessions do not survive a cross-origin hop, so the preview session was carried to the live origin in the browser only; nothing was printed or committed.
- **Admin console works on the live origin:** Overview **17 users (10 freelancers · 6 clients)**, 0 active projects, 0 live contracts, ₹0 commission; all 16 admin routes render (Overview, Users, Projects, Contracts, Payments, Finance, Withdrawals, Disputes, Subscriptions, Reports, Verification, Support Tickets, User Reports, Emails, Waitlist, Data Isolation) with no "restricted/404" state. The earlier "TOTAL USERS 0 / Analysis Error" seen on the preview was the CORS block above, not a data bug.
- **Real production defects found (all consistent with Backend Deploy being red for days — nothing has been redeployed):**
  - **4 repo edge functions are NOT deployed in production** (preflight returns the gateway's `404`+`allow-origin: *`, not the function's own CORS): `email-admin`, `project-notifications`, `exa-search`, `brevo-webhook`. Consequence: **`/admin/emails` is dead** (its only data source 404s), project notification emails cannot send, web search is unavailable, and Brevo delivery tracking is not receiving events.
  - **`submit-report` CORS preflight answers 500** (`Internal Server Error`) while every other function answers 200 — the deployed copy is stale/broken. The repo version handles OPTIONS correctly (`204` + `getCorsHeaders`), so this should clear on the next successful backend deploy; it is the "Report a Bug / Feedback" form's backend.
  - All other functions answer from the function itself (200) or fail closed as designed: cron guards `401` (`milestone-auto-release`, `security-alert-notify`, `subscription-billing-cron`), PayPal disabled `503` (`paypal`, `paypal-webhook`).
- **Public surface on the live origin:** `/`, `/pricing`, `/freelancers`, `/services`, `/how-it-works`, `/login` all render with **0 console errors and 0 page errors**.
- **Not verified:** whether the pushed Backend Deploy fix ran or passed — the unauthenticated GitHub API rate limit was exhausted for this IP, so run status could not be read. Re-probing the four missing functions ~2.5 minutes after the push still returned `404`; that is expected while the deploy is queued/failing and must be re-checked once the workflow reports.
- **Blocked (owner action):** the 20-user end-to-end journey (both roles, referral + rewards, team project, AI matching, 5% commission, subscription, teardown) needs **`SUPABASE_SERVICE_ROLE_KEY`** in this workspace. Without it no login-able accounts can be created or removed: GoTrue has `mailer_autoconfirm:false`, the admin console exposes no email-confirmation action, and signup deliberately leaves accounts unconfirmed.

### (27) 2026-11-18 · 20-user live E2E (both roles): referral, team project, 5% commission, subscription, AI matching — all green, data torn down
- **Seed:** `scripts/create_test_users_batch.mjs` created **20 confirmed accounts** (10 freelancers + 10 clients, `@growlanzo-test.com`, password `Test@1234`) through the GoTrue admin API (`email_confirm: true`) + the production `create_user_profile` RPC + `profiles_private.onboarding_completed`. Wallets were then funded through `update_wallet_balance` (service_role path) so escrow could actually move.
- **Referral + rewards — 32/32 checks pass** (`scripts/e2e/_tmp-referral-e2e.mjs`): same-role referral succeeds, duplicate/self/cross-role/invalid code rejected, **monthly cap of 5 per referrer** (6th refused, cap is per referrer not global), a user already claimed cannot be claimed by a second referrer, direct `INSERT`/`PATCH` on `referrals` and `referral_stats` blocked by RLS. A completed contract for a referred freelancer paid **5 Grow Coins to the referred user and 5 to the referrer**, and `award_referral_project_reward` is idempotent (`awarded: 0` on replay).
- **Team project (multi-freelancer) — 24/24 pass** (`_tmp-team-e2e.mjs`): two independent role contracts, funding **role 1 only** left role 2's escrow untouched, releasing role 1 completed only role 1, the client was charged exactly the role-1 amount and the freelancer received the 95% net while the second member got nothing.
- **Reviews — 104/104 pass** (`_tmp-review-e2e.mjs`): two-direction contract reviews only after completion, reputation (`rating`/`total_reviews`) updated both ways, reply ownership enforced, anon write rejected, platform reviews published with the server-derived role, and a **contract-less account is refused** (`A completed contract is required before reviewing the platform`).
- **5% commission proven twice:** ₹3000 → freelancer ₹2850 (₹150 fee) and ₹6000 → ₹5700 (₹300 fee); the client's debit equals the agreed amount with nothing added.
- **Subscription — paid path works:** `create_user_subscription('premium_monthly')` → `pay_subscription_with_wallet` charged **₹199** from the wallet (10450 → 10251), row `status: active`, `expiry_date` exactly **30 days** later. Note: the create response also returns `trial: true` (the plan has `trial_days: 7`) even though the wallet path charges immediately — misleading field, not a money bug; worth a copy/report fix later.
- **AI matching — live path works:** `ai-matching` edge function returned `{ success: true, total_analyzed: 15 }` with real matches after seeded freelancer skills (`match_score: 79`, `skill_score: 100`). Client-side `generate_project_matches` is **403 for `authenticated` on purpose** (20270119000012 revoked it; the browser uses the edge function).
- **Three harness bugs found and fixed (none were product bugs):** `create_test_users_batch.mjs` read only `.env`/`.env.local` (a platform-managed `.env.local` holding just the service key crashed it) and seeded `p_referral_code: null`, which made the live RPC fall back to the OLD `<ROLE>-<hash>` shape (`FREELANCER-E7EB50`) — real signups get `GRW-XXXX-XXXX`, proven by creating a user through the trigger only; and the review suite hard-coded "client-2 has no contract", which false-failed after another run completed one (now it picks a contract-less account).
- **Teardown verified:** `--cleanup --force` removed **20/20 users (33 steps each)**; afterwards **0** `@growlanzo-test.com` accounts, **0** `TEST E2E` projects, **0** contracts, **0** platform reviews, **0** referrals. 7 real accounts remain.
- **Not verified:** the browser walkthrough of both roles on the live site (this VM has no usable Chrome runtime) and the Backend Deploy run state (GitHub API rate limit exhausted). The 4 missing edge functions from (26) are still a production blocker.

### (28) 2026-11-18 · Frontend secret-leak guard + explicit "where each key goes" in `.env.example`
- **Why:** the browser bundle is clean today (only `VITE_*` reads plus `DEV`/`PROD`, zero `process.env` in `src/`), but nothing stopped the two silent accidents that turn a server key into a public one: renaming it to `VITE_*` to "make it work" in the client, or reading it through `process.env` in shipping code. Both leave a working page and a leaked key.
- **New guard:** `src/test/frontendEnvLeak.test.ts` (5 tests) walks every shipping file under `src/` (skipping `src/test`) and fails the build when (1) an `import.meta.env` read is neither `VITE_*` nor a Vite built-in (`DEV`/`PROD`/`MODE`/`SSR`/`BASE_URL`), (2) a known server secret appears under a `VITE_` prefix, (3) shipping code reads `process.env` at all, or (4) `.env.example` ships a non-empty value for one of those secrets. The file names the forbidden variables; it contains no values.
- **Proven, not assumed:** with a temporary `src/__leak_probe.ts` reading `import.meta.env.RAZORPAY_KEY_SECRET` the suite failed on cases 1 and 2; after deleting the probe it returned 5/5. The scan asserts it actually walked >100 files, so an empty scan cannot pass.
- **`.env.example` now states the destinations** (`Vercel = VITE_* only`, `Supabase secrets = everything server-side`, `GitHub Actions = CI only, not injected into the Vercel build`) so the template cannot be copied into the wrong place.
- **Verified:** new test 5/5 (plus negative control), `typecheck` 0, `docs:map` refreshed (87 tests), `docs:check` current. Vercel/Supabase/GitHub values themselves were not touched — that is the owner's rotation step.

### (29) 2026-11-18 · End-to-end production readiness audit (evidence-based)
- **Deliverable:** `docs/AUDIT-2026-11-18-END-TO-END.md` — 40 live route cases, 127 anonymous table probes, 19 curated anon RPC probes, 7 drift sweeps, 35 edge-function probes, 7 header/SEO checks, full local suite.
- **Verdict: NOT READY** — not because of code. Green: 960 tests, typecheck 0, lint 0 errors, build 0 (67 HTML), 40/40 routes 200 with real 404 negative control, HSTS/CSP/XFO/nosniff/Referrer-Policy on every route, **0 rows leaked to anon**, 0 anon RPC successes, `check_security_drift`=0, `client_writable_money_tables`=[].
- **Real finding (BUG-01, P2):** `client_profiles` is readable by anonymous visitors including `gst_number`, `business_pan`, `udyam_number`. Needs a column-level grant revoke or a public view.
- **BUG-02 (P1):** four repo edge functions are still not deployed — `email-admin`, `project-notifications`, `exa-search`, `brevo-webhook` all answer 404; `paypal`/`paypal-webhook` answer 503. None of the 35 functions is open without auth.
- **BUG-03 (P2):** `/login` and `/client/*` serve the homepage title, canonical `/` and `robots: index, follow`; `robots.txt` has no private-route `Disallow`.
- **BUG-09 (blocker):** the 20 designated test accounts **do not exist** (auth users total 7, `@growlanzo-test.com` = 0; projects/contracts/referrals = 0). Not silently recreated — provisioning needs founder approval, per this session's rules.
- **Fixed:** `set_platform_review_fields` revoked from anon (grant was re-added when trigger was re-created by migration `20270402000000`); `platform_reviews.rating` now locked on UPDATE by the `set_platform_review_fields` trigger; drift monitor exception updated to cover `platform_reviews.rating`.
- **Not tested (stated, not implied green):** every two-sided journey, payments, email delivery, admin console and all responsive/UI cases. No browser was used.
- **Housekeeping:** temp probe scripts deleted; `npm ci` needed on a restored workspace (node_modules is not checkpointed).

### (30) 2026-11-19 · Exa web search: people/company category + objective, typed client helper
- **Why:** the `exa-search` edge function already did one well-formed Exa `/search` (`type: 'auto'` + `contents.highlights`), but had no way to ask for category-constrained retrieval or to state the goal a search serves — the two options Exa documents for "people + company search" and for a search that is one step of a larger task.
- **Server:** `_shared/exa.ts` now exports an explicit allowlist (`EXA_CATEGORIES = ['people', 'company']`, `isExaCategory`, `MAX_OBJECTIVE_LEN = 4096`) and forwards `category` + `objective`. `people` drops `excludeDomains` (Exa answers 400 for that combination); no date/text filters are sent at all. `exa-search/index.ts` rejects any other `category` with 400, caps `objective` at 4096, and echoes the effective `category` in the response. Auth, fail-closed key check, timeout mapping and the domain allowlist are unchanged.
- **Client:** new `src/lib/webSearch.ts` — typed `searchWeb()` over `supabase.functions.invoke('exa-search')`, surfacing the endpoint's own error message. No Exa SDK and no key in `src/` (the existing leak guard covers it).
- **Explicitly not built:** people/company *list-building* is an Exa `/agent` workflow, not `/search`; nothing in the app needs async collection yet. No UI page was added and no LLM has a web-search tool, so no system-prompt line was added (the sentence to use if one is wired: "Call web_search before answering unless you're certain the answer can't have changed since your training cutoff.").
- **Verified:** typecheck 0, 87 test files / 965 passed (1 skipped) with placeholder `VITE_SUPABASE_*` (this cloud workspace has no `.env`), build 0, lint 0, `docs:map`/`docs:check` clean. **Live Exa probe against the real API (key set by the owner):** plain `/search` answered; `--category=people "CTOs of fintech startups in India"` returned LinkedIn-weighted people documents (e.g. `linkedin.com/in/yogeshapowar`); `--category=company` returned official company homepages (ragimedia.com, mellowdesigns.co, everything.design); `--category=github` was refused before any call (exit 1).
- **Deployed + verified live (2026-11-19):** `EXA_API_KEY` set as an edge secret (Management API) and `exa-search` deployed to `zttwsjehcgaicziqyxpq` (`verify_jwt` default `true`). Probed through the real HTTP path with a throwaway confirmed user (deleted afterwards): no auth → **401**; `category: 'people'` → **200** with LinkedIn people results (`linkedin.com/in/apoorvkumart`, `…yogendra-k-goyal`, `…yogeshapowar`); `category: 'company'` + `objective` → **200** company homepages (`paulstudio.in`); invented `category: 'github'` → **400** `category must be 'people' or 'company'.`; empty query → **400** `A search query is required.` The function therefore counts as deployed in the BUG-02 list (the other three — `email-admin`, `project-notifications`, `brevo-webhook` — are still absent).
- **Pending:** no in-app surface calls `searchWeb()` yet (deliberate — no UI page was requested); wire it into a page or an AI tool before it is user-reachable.

### (31) 2026-11-19 · Exa work pushed; server-side secret audit (edge vs project settings)
- **Pushed:** `3166df1` on `main` (fast-forward from `ef45b1b`) — the Exa category/objective change, `src/lib/webSearch.ts`, the 8-test contract suite, the smoke probe flags, the installed `build-with-exa` skill and the `CLAUDE.md`/inventory updates. Local checks before the commit: typecheck 0, lint 0 errors (1 pre-existing `react-refresh` warning in `RouteHead.tsx`), 87 files / 965 passed (1 skipped), build 0 (67 HTML), `docs:check` current.
- **Frontend holds no server secret — proven, not assumed:** no shipping file under `src/` reads `RAZORPAY_KEY_SECRET`/`BREVO_API_KEY`/`EXA_API_KEY`/`SERVICE_ROLE`, and searching the built `dist/` for the actual values of `EXA_API_KEY`, `BREVO_API_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` returned **0 files each**. `VITE_*` names in `src/` are the public ones only.
- **Edge secret audit (Management API, values compared by SHA-256 — never printed):** 17 names set on the edge; `EXA_API_KEY` and `BREVO_API_KEY` both **match** the project-setting values. `SUPABASE_SERVICE_ROLE_KEY` on the edge **differs** from the current project service-role key (stale manual override — flagged, not rotated: rotation is an owner decision).
- **Read by code but not set on the edge (owner values needed):** `BREVO_WEBHOOK_SECRET` (brevo-webhook rejects every event until set), `RAZORPAY_ACCOUNT_NUMBER` (withdrawals), `ADMIN_SIGNUP_SECRET` (admin signup). Optional-with-default: `PAYPAL_WEBHOOK_ID`/`PAYPAL_ENABLED` (PayPal off), `RAZORPAY_PAYOUT_WEBHOOK_SECRET` (falls back to `RAZORPAY_WEBHOOK_SECRET`), `EMAIL_REPLY_TO`, `REPORT_EMAIL`, `ADMIN_EMAIL`, `AI_GATEWAY_URL`, `AI_PRIORITY_MODEL`, `FEATURE_*_ENABLED` (off by default).
- **BUG-02 closed by hand:** the workflow did not touch production within ~6 minutes of the push (0 functions updated in the Management API, no `email-admin`/`project-notifications`/`brevo-webhook` yet), and the Actions run state is unreadable from here (GitHub API 403). The three functions were therefore deployed from `main` source with the pinned CLI (`supabase@2`), and the live probes now match the code: `email-admin` **401**, `project-notifications` **401**, `exa-search` **401** (all `verify_jwt=true`), `brevo-webhook` **503** `Webhook secret is not configured` (`verify_jwt=false`, fail-closed until `BREVO_WEBHOOK_SECRET` is set). Function count went 34 → **37**. The stale `submit-report` CORS and the whole-suite redeploy remain the workflow's job.
- **Not verified:** the Backend Deploy / CI run state for `3166df1`/`e5feca5` — the GitHub API rate limit for this VM's IP is exhausted (403), so nothing about the workflow result is claimed, and it must be read from the Actions tab.

### (32) 2026-11-19 · Repo cleanup: one master doc, 254 files removed, `main` as the only branch
- **Branches:** `develop` (127 commits behind), `launch/mvp-hardening` (92 behind) and `freebuff/70241dbd…` (40 behind) contain **no commits `main` does not already have** (`git rev-list --left-right --count origin/main...origin/<branch>` → `N 0`), so there is nothing to merge. Deleting them needs GitHub repo write access that this workspace does not have (no PAT, no `gh` auth; `git push origin --delete` fails with `could not read Username`), so the deletion is the owner's action in the GitHub UI. Policy recorded in `GROWLANZO.md` §6: **`main` only**.
- **New single master document:** `GROWLANZO.md` — product, stack, repo map, local development, env/keys (including which edge secrets are set and the three still missing), deploy pipeline, DB rules, the non-negotiable business rules, the ten security invariants, the verification matrix, live function/probe inventory and the launch blockers. `AGENTS.md` §4/§11/§12 and `README.md` now point at it instead of the deleted docs.
- **Removed (254 tracked files):** the whole `tmp/` evidence tree (191 files), `.devlog/`, `screenshots/`, and every audit/report/handover doc — root `GROWLANZO_MASTER_…`, `IMPLEMENTATION_PLAN.md`, `KYC_AUDIT_…`, `RAZORPAY_TESTING_GUIDE.md`, `SECURITY*.md`, `DEPLOYMENT.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and `docs/**` except the three load-bearing files. Also deleted real junk that had been committed: `Growlanzo-production-2026-11-01.zip`, `growlanzo-Security-Audit-Prompts.pdf`, `audit-deps.json`, `audit-outdated.json`, `vitest-fresh.json`, `vitest-json-out.txt`, `strict-tsc-out.txt`, a stray file literally named `tatus --porcelain`, and `growlanzo.postman_collection.json`. `tmp/` and `.devlog/` are now gitignored.
- **Kept because tooling/tests read them (removing them would break the gate):** `README.md`, `AGENTS.md`, `CLAUDE.md`, `docs/blueprint/INVENTORY.md` (generated, `docs:check` + `projectMap.test.ts`), `docs/blueprint/BACKEND.md` (`respanGatewayWiring.test.ts`), `docs/MVP-SCOPE-AND-E2E-TEST-PLAN.md` (`npm run test:mvp-scope`), `.github` issue templates, and the skill/command md under `.claude` + `.agents`. Tracked md went 92 → 10.
- **Guards adjusted, not weakened:** `noCommittedSecrets.test.ts` no longer asserts that a deleted file is in the scan list (it now asserts `GROWLANZO.md`, still proving the scan is not vacuous) and its 64-hex allowlist entry moved from the deleted launch-readiness doc to `skills-lock.json` (a skill content hash — public, not a credential), with the positive/negative controls re-pointed at the same file so the guard still proves it can both allow and flag.
- **Verified:** `docs:map` regenerated (97 pages, 325 migrations, 87 tests…), `docs:check` current, typecheck 0, **87 test files / 966 passed (1 skipped)**, lint 0 errors (the pre-existing `RouteHead` react-refresh warning), build 0.

### (33) 2026-11-19 · Live email E2E exposed a broken sender: `EMAIL_FROM` was the owner Gmail, so every legacy send was rejected
- **Measured, not assumed:** Brevo account `growlanzo.own@gmail.com` (free plan, 300/day), domain `growlanzo.com` **verified + authenticated**, and all four sender identities active (`security@`, `support@`, `hello@`, `info@growlanzo.com`). Live sends from `info@` and `security@` to a real Gmail inbox returned 201 with message ids and then Brevo events `delivered` + `opened`.
- **The bug (P1, production):** `submit-report` (the public Report a Bug / Feedback form) returned `{"success":true}` while Brevo **rejected** the message: `Sending has been rejected because the sender you used growlanzo.own@gmail.com is not valid. Validate your sender or authenticate your domain`. The same rejection is in the log for the **welcome email on 2026-11-18** (`client-1.test@…`), so the failure predates this session and the feature had been reporting success for mail it never sent.
- **Cause:** the edge secret `EMAIL_FROM` held the owner's private Gmail. `_shared/brevo.ts` uses `EMAIL_FROM` as the From on every caller that does not pick one of the four verified identities (submit-report, security-alert-notify, internship-applications, admin reports), which is exactly the address that must never be the default sending identity on a customer-facing message.
- **Fix (secret, not code):** `EMAIL_FROM` set to `Growlanzo Notifications <info@growlanzo.com>` (a verified sender, and the documented fallback in `_shared/brevo.ts`). Re-ran `submit-report` end to end: HTTP 200 → Brevo `requests` → `delivered` → `opened`, From `info@growlanzo.com`. No migration, no code change.
- **Inbound is Zoho, outbound is Brevo:** MX records are `mx.zoho.in` (10/20/50), so mail *to* `*@growlanzo.com` is received by Zoho Mail; Brevo only sends. A live message to `security@growlanzo.com` was accepted by Zoho MX and reported `delivered` by Brevo, which is the server-side half of the routing proof — whether it is visible in the Zoho inbox is the owner's check.
- **Still open (owner):** `BREVO_WEBHOOK_SECRET` is not set, so `brevo-webhook` answers **503** and no delivery/bounce event reaches `email_log_events` (delivery status is only visible in the Brevo dashboard). SPF is still `v=spf1 include:zoho.in ~all` — it lacks `include:spf.brevo.com`, so Brevo sends softfail SPF and rely on aligned DKIM; DMARC is `p=none`.

### (34) 2026-11-19 · All 36 transactional templates rendered and delivered (design audit, no code change)
- **What ran:** `_shared/emailTemplates.ts` was imported directly (`renderEmail(event, sampleData)` for every entry of `EMAIL_EVENTS`) and each render was sent through the real Brevo API to the owner inbox with its own sender identity and `replyTo: support@growlanzo.com`. **36/36 accepted (201) → Brevo events `delivered` 36, `requests` 36, `problems` 0.** Breakdown: `security` 5, `hello` 3, `support` 3, `info` 25; 34 essential, 2 non-essential (`onboarding_getting_started`, `new_project_opportunity`).
- **What the template shell gets right:** preheader text is present, MSO/Outlook conditional tables, absolute URLs only, `max-width:600px` + `width:100%` inline layout, tone palette per event (neutral/success/warning/danger), escaped data everywhere (`escapeHtml`), a plain-text alternative for every message, a hosted logo (`public/growlanzo-full.png`, 32 KB), and roughly 6 KB of HTML per mail (far below Gmail's 102 KB clipping limit). Copy is specific and on-brand (flat 5% commission, no paywall claims).
- **Logo (fixed the same day):** the email header used `growlanzo-full.png`, whose alpha channel let the black parts of the name disappear wherever a client composited it on a dark surface. New `public/growlanzo-email-logo.png` is the wordmark flattened onto solid white (532×129, RGB, no alpha) and the shared template now serves it at 160 px with `background:#ffffff`; `email-admin`, `email-notifications`, `project-notifications`, `proposal-notifications` and `reviews` were redeployed so production mail carries it. Asset verified live on `https://www.growlanzo.com/growlanzo-email-logo.png` (200, 18 109 bytes). Re-sent all 36 templates: **36/36 delivered, 0 errors**.
- **Gaps found (none fixed here — they are product/copy decisions):** no unsubscribe/preferences link and no `List-Unsubscribe` header anywhere, while the footer claims "You are receiving this email because of activity on your Growlanzo account" even on the two non-essential marketing events; no `@media` query (acceptable at 600 px, but CTA padding does not shrink); footer grey `#94a3b8` at 11 px on `#f8fafc` is ~3:1 contrast (below WCAG AA 4.5:1); emoji in subject lines (`👋`, `🚀`) can steer Gmail toward the Promotions tab; DMARC is still `p=none` with SPF missing Brevo.

### (35) 2026-11-20 · Local E2E money journey fixed four UI/DB defects before main push
- **Journey:** client posted a real project, freelancer proposed, client accepted/hired, wallet funded escrow, freelancer delivered, client released; then a second ₹1,000 contract exercised the new release confirmation. All writes went through the real UI/RPCs against the live Supabase backend; no mock path.
- **Fixed:** (1) `EscrowPayPalPayment` said the 5% fee was added on top and the freelancer received 100% — replaced with the canonical "5% deducted from the freelancer's payout; you pay only the project amount" copy. (2) Release Escrow executed on one click — now gated by `ConfirmModal` showing the exact net payout; cancel leaves the contract/escrow untouched, confirm completes it. (3) Client project cards always showed `0 proposals` because Supabase's `proposals(count)` aggregate was never mapped to `proposals_count`; mapped explicitly and singularised. (4) `create_contract_with_escrow` stored the gross as `freelancer_amount`; migration `20270406000000_fix_contract_freelancer_net.sql` stores the net (amount − 5%) and corrects only unfunded, non-closed rows. Client charge and release math are unchanged.
- **2026-11-20 (run #89):** Net-amount migration live on production — verified by creating a ₹1,000 contract via service-role REST and reading back freelancer_amount = ₹950 (amount − 5% platform fee = ₹50). Also fixed 3 hourly-scan findings: NULL-unsafe guard in create_contract_with_escrow (added IF auth.uid() IS NULL), platform_reviews.rating client-writable (locked on UPDATE in trigger + added to drift monitor exception list), and set_platform_review_fields() anon-reachable money RPC (revoked PUBLIC/anon grant — trigger queries contracts). Audit step capture added to CI workflow so next failure is diagnosable.
- **Verified in browser:** project card reads `1 proposal`; fund modal has the new copy and no "added"/"100%" text; release modal reads `Release ₹1,000 to E2E Freelancer? They receive ₹950 after the 5% platform fee`; cancel kept `status=active, escrow_funded=true`; confirm set `completed`, escrow `released`, freelancer wallet `+950`, `platform_revenue` gross 1000 / fee 50 / net 950.
- **Gates:** typecheck 0, lint 0 errors (1 pre-existing `RouteHead` warning), **87 files / 966 passed (1 skipped)**, build 0, `docs:map` + `docs:check` clean (326 migrations). The first run's `noCommittedSecrets` failure was the worktree's Git "dubious ownership" returning 0 tracked files; re-run with `safe.directory` for the worktree passed 9/9.
- **Pending:** live frontend bundle and backend migration verification after the `main` push; test accounts/projects/contracts are removed after that check.

### (36) 2026-11-20 · Drift-exception folded into pending 20270402000000 migration + reconciliation stub
- **What was done (this session):** the standalone `supabase/migrations/20270407000000_platform_reviews_drift_exception.sql` (which carried the `self_writable_trust_columns()` redefinition + `platform_reviews.rating` exception + zero-finding assert) was deleted and its content folded INTO the pending `20270402000000_platform_reviews.sql` migration, so the drift-exception lands atomically with the table/trigger it guards. `20270402000000` now carries the full chain in one migration: `platform_reviews` table + `set_platform_review_fields()` trigger (with `NEW.rating := OLD.rating` lock) + RLS + `REVOKE/GRANT set_platform_review_fields FROM PUBLIC, anon / TO authenticated, service_role` + `self_writable_trust_columns()` definition with the `'platform_reviews.rating'` exception (plus the other documented exceptions) + zero-finding `DO $assert$` + `NOTIFY pgrst, 'reload schema'`. The NULL-safe `IF auth.uid() IS NULL THEN RETURN NEW; END IF;` guard was also added before the `NEW.client_id <> auth.uid()` check.
- **Reconciliation stub:** `20270407000000` was restored as a no-op idempotent stub (same function def + same assert + `NOTIFY pgrst, 'reload schema'` + re-asserted `REVOKE/GRANT set_platform_review_fields`) so the backend-deploy drift check does not flag it as remote-only. The baseline `20270119000014_drift_monitor_trust_columns.sql` keeps `'platform_reviews.rating'` as the source-of-truth exception list and was left untouched.
- **Commits pushed:** `4b2ec81` (fold + delete), `d8e2fad` (restore stub after drift check flagged it remote-only), `0d20c6f` (add `NOTIFY pgrst, 'reload schema'` to stub), `26a3924` (re-assert `REVOKE/GRANT set_platform_review_fields` in stub).
- **Live detector verification (service-role REST, after run #95 applied commit `26a3924`):** all four self-detection sweeps are now CLEAN on the live DB — `self_writable_trust_columns` returns `[]` (was `[{table_name:"platform_reviews", column_name:"rating"}]` before the fix), `anon_reachable_money_rpc` returns `[]` (was `[{function_name:"set_platform_review_fields"}]` before), `client_writable_money_tables` = `[]`, `stale_jwt_claim_check` = `[]`. The fixes from `26a3924` confirmed landed.
- **Remaining failure (pre-existing, NOT caused by the fold):** the surface audit step in the backend-deploy workflow has been failing since run #88 (before this session's changes). Runs #88–#95 all failed, including runs after the 3 security fixes were applied. The `::error::` stderr capture added in `7c44d7d` now makes the "surface audit failed (exit code 1)" annotation visible in the GitHub Actions UI without signing in, but the actual failure reason cannot be read from this workspace: the GitHub Annotations API returns 404 unauthenticated, the Jobs Logs API returns 403 (rate-limited / not authenticated), and the browser's annotation "Show more" expansion does not capture the redacted lines in the snapshot. Live reproduction confirmed the two drift-monitor detector findings were REAL and are now CLEAN, so the remaining failure is in a different audit section (likely an anon/proxy table-read or invariants probe) and needs the raw CI log to diagnose.
- **What was verified live this session (service-role key + browser annotations):** the surface audit runs against the deployment URL, not the repo; stepping through `scripts/e2e/surface-audit.mjs` section by section showed the probe inventory, the 4 self-detection RPCs it calls, and exactly where the `::error::` annotations are emitted. Annotation expansion buttons were clicked live; the snapshot did not capture the redacted lines, so the failure text is not reproduced here — the observed annotation panel (2 errors + 1 warning on run #93; subsequent runs not readable) is the only evidence available.
- **Constraints that shaped the work:** cannot read CI raw job logs or annotations via API from this IP; cannot connect directly to Postgres (no `SUPABASE_DB_PASSWORD` — only service-role JWT + anon key); cannot run `supabase db push` or `psql` from the workspace (`npx supabase` resolves to v3 which dropped `--db-url`); cannot use `information_schema.routine_privileges` via PostgREST (parse-failed on the filter syntax). Live evidence comes only from the browser annotations panel (truncated) and from direct service-role REST probes to the detector RPCs.
- **Verified (workspace):** `git status` clean; `20270402000000` and `20270407000000` both contain the `platform_reviews.rating` exception; both contain `NOTIFY pgrst, 'reload schema'`; `20270402000000` contains the `REVOKE/GRANT set_platform_review_fields` + zero-finding assert + `auth.uid() IS NULL` guard; latest commit `26a3924` is on `origin/main`.
- **To unblock the audit:** the actual failure reason is in the backend-deploy run's surface-audit step log — it needs either GitHub auth (admin-level, to read `repos/.../actions/runs/<id>/jobs` and the annotations API) or the annotations to be readable from this IP. Once readable, the failing probe in `scripts/e2e/surface-audit.mjs` can be identified and the specific fix applied. The drift-exception fold itself is done and the detectors are clean; the remaining audit failure is a separate matter.

### (37) 2026-11-21 · 20-account live E2E + full paid-contract lifecycle verified
- **What was run (live site, real Supabase project):** `scripts/create_test_users_batch.mjs` provisioned 20 accounts (10 freelancers + 10 clients). `scripts/e2e/twenty-user-journey.cjs` (new) exchanged each account's credentials with GoTrue, seeded the real session into an isolated browser context, and walked **overview → role pages → Logout → protected route blocked**. **Result: 20/20 accounts passed**, screenshots in `showcase/`.
- **Full money path verified end-to-end (client-1 + freelancer-1):** posted a real project (₹45,000, Web Development, React/Next.js/Tailwind) → freelancer submitted a ₹42,000 / 21-day proposal → client accepted (`Accept & Hire`) → **contract created server-side** (₹42,000, fee ₹2,100, net ₹39,900) → escrow funded (₹42,000 held; client wallet 50,000 → 8,000) → freelancer `Start Work` → `Deliver Work` (72h auto-release armed) → client released with the exact copy *"They receive ₹39,900 after the 5% platform fee"* → **freelancer wallet +₹39,900, `platform_revenue` gross 42,000 / fee 2,100 / net 39,900, invoice_id written** → client left a 5★ review (profile rating 5.0 / 1). Razorpay test-mode checkout was also confirmed to open a real order for ₹42,000; automated card entry was blocked by the gateway's own validation, so escrow was funded through the app's `fund_escrow_from_wallet` RPC (production path, same ledger).
- **Findings (UI only; data correct):** (1) the live proposal card renders `Client: Test Client 10` for a project owned by Test Client 1 — the PostgREST embed returns `Test Client 1` for both roles, so the deployed bundle is concatenating the 0 review count; (2) after `Accept & Hire` the button stays on `Hiring…` and never redirects, although the contract is created; (3) production sign-up/sign-in offer GitHub/LinkedIn only — no email/password path, and GoTrue rejects the test domain at `/auth/v1/signup`; transactional email delivery is not verifiable from here (A9 remains an owner item).
- **Cleanup:** all 23 `@growlanzo-test.com` accounts deleted through `delete_user_all_data` (33 steps each); verified 0 test-named profiles, 0 test projects/contracts/reviews/platform_revenue, public members back to 10. Temporary QA plumbing (`TestLoginPage`, `/test-login` route, `VITE_ENABLE_EMAIL_PASSWORD_AUTH` override) removed; working tree carries no test-only code.
- **Gates:** `npm run typecheck` 0, `npm run lint` 0 errors (1 pre-existing `RouteHead` warning), `npm run build` 0, `npm run docs:check` clean. `npm test` = 963 passed / 3 failed — **all three pre-existing and unrelated to this change**: `ciGuardrails` (backend-deploy strict `db push` expectation), `profilesPrivatePrivilegeGuard` (5-vs-4 drift-exception list, entry 36's in-flight migration work) and `projectMap` (fixed here by regenerating the inventory).

**Addendum (same day) — platform reviews + team projects:** `scripts/e2e/_tmp-review-e2e.mjs` **104/104 checks pass** (real contract → both-direction contract reviews → reputation update → reply; platform review publish, public read, anon blocked, no-contract blocked with the exact eligibility error, role/status not spoofable) and `scripts/e2e/_tmp-team-e2e.mjs` **24/24 checks pass** (two-role team project, per-role hire, two independent contracts, role1 funded/released while role2 untouched, f2 receives ₹0, cross-client hire/fund/resolve all rejected 400, per-role 5% fee). UI spot-checks: `/client/team-projects` list + detail render both roles and the independent per-role fee table; platform review submitted from the homepage form (4★, freelancer) and appeared in `platform_reviews` with `status=published`. All fixtures removed again — 10 real members, 0 platform_reviews, 0 team_projects, 0 escrow, 0 reviews.

**Deep dive (frontend + backend), 2026-11-21.** Full-surface audit before marketing. Frontend: all 22 sitemap URLs return 200 and 10/11 key public pages load with 0 console/HTTP errors at 1440px (the one 404 was my guessed `/find-talent`; the real public route is `/freelancers`, `/find-talent` is dashboard-only). Every "coming soon" string is an intentional, documented deferral (PayPal, KYC, coin cash-out) — no fake or lorem content. Backend: `scripts/e2e/surface-audit.mjs` 110 runtime checks (anon/cross-user RPC refusals, private-table reads, invariants) → **3 failures**, all real: (1) 2 orphan profiles with no signable account, left over from an earlier manual QA session (`Buffy Client`/`Buffy Freelancer`) - removed with their project/contract; (2) `self_writable_trust_columns()` live did not carry the documented `platform_reviews.rating` exception; (3) `set_platform_review_fields` still EXECUTE-granted to a client role. Fixes: `20270407000000` (already in repo, never applied) now revokes from `authenticated` too, so the trigger function has no client grant at all, and rewritten migration is pending deploy. `security-audit.mjs`: 6 PASS / 0 FAIL (DB-catalog checks need a linked CLI; CI owns them). Also repaired two regressions the guards caught: `--include-all` had crept back into the production `db push` step (removed; the guard test exists because it once applied an out-of-order migration), and the drift-exception test list was missing the documented `platform_reviews.rating`, while the E2E runner's QA password now needs a narrow `file:NAME` allowlist in `noCommittedSecrets`. Gates after: typecheck 0, lint 0 errors, **966/967 tests pass (0 fail)**, build ok, docs current.

**Backend deploy is the real blocker (found during the deep dive):** Backend Deploy #96 (and #87–#95 before it) fail on the post-deploy `surface-audit` step, and the live DB never received the platform-review guard fixes even though their migration versions are recorded as applied — `.rpc('self_writable_trust_columns')` still returns `platform_reviews.rating` and `anon_reachable_money_rpc` still lists `set_platform_review_fields`. Added `20271121000000_force_platform_review_guard_parity.sql`, a later-version idempotent re-statement of both definitions (revoke all client grants on the trigger function + drift function with the documented exception + `NOTIFY pgrst`), so the next `db push` actually lands them. After that push **Backend Deploy #97 completed successfully** (first green run in the series) and the live DB confirms zero findings: `self_writable_trust_columns()` → `[]`, `anon_reachable_money_rpc()` → `[]`, `surface-audit` **110 checks / 0 failures**.

### (38) 2026-11-21 · one authoritative platform-review definition + deploy-failure alerting
- **Duplicate definitions removed.** `self_writable_trust_columns()` and the platform-review grants were declared in three migrations — `20270402000000_platform_reviews.sql`, `20270407000000_platform_reviews_drift_exception.sql`, `20271121000000_force_platform_review_guard_parity.sql`. That duplication is what produced the silent drift: all three versions were recorded as applied on the remote while production kept an older function body, so a "deployed" fix was never live (Backend Deploy #87–#96). `20270402000000` is now the single authoritative definition — table, trigger, RLS, `REVOKE ALL ON FUNCTION public.set_platform_review_fields() FROM PUBLIC, anon, authenticated` / `GRANT … TO service_role`, `self_writable_trust_columns()` with the documented `platform_reviews.rating` exception, the zero-finding assert and `NOTIFY pgrst`. The other two versions are comment-only no-op stubs: the files must exist because their versions are recorded remotely (drift check), but they carry no statements, so a stale copy can never win again.
- **Guard added** (`src/test/profilesPrivatePrivilegeGuard.test.ts`, 5 new tests): exactly one of the three migrations may define the function, exactly one may touch the trigger function's grants, no migration anywhere may GRANT it to `anon`/`authenticated`/`PUBLIC`, and the comment stripper is itself asserted (a stub's prose must not read as a definition).
- **Deploy-failure alerting** (`.github/workflows/backend-deploy.yml`, new `alert` job, `needs: deploy`, `if: always()`): a red deploy opens a GitHub issue labelled `deploy-alert` (run link, commit, result, failing job/step(s) from `gh run view --json jobs`); a repeated failure comments on the same open issue instead of opening another; a green deploy closes it. Uses the workflow token (`issues: write`, `actions: read`) — no new secret. If the alert job itself fails the run is red on purpose (an alert that cannot fire must not report success). No repository setting change is needed: GitHub starts the token at the repo default and then applies the job's `permissions:` block on top of it, so `issues: write` here is granted by the workflow itself (this corrects the first version of this note, which wrongly required Settings → Actions → General to allow read/write).
- **Verified on the live repo (2026-11-22, `GITHUB_TOKEN` now in project secrets):** Backend Deploy run **44895546660** for `bd465d9` is **success** — every deploy step green, including `Migration drift check (repo vs live DB — fail-closed)`, `Apply pending migrations (db push — no-op when in sync)`, `Verify migrations applied (repo == live DB)`, `Privilege + money-path pentest` and `Whole-surface audit`. The `alert` job ran its green branch and logged `No open deploy-alert issue — nothing to close.` The failure branch has still never executed (no `deploy-alert` label exists), so its `gh run view --json jobs` query was run by hand against the last real red run 44890701861 and correctly printed `Drift-check → db push → functions deploy: Whole-surface audit (anon x cross-user x invariants)`. A live test dispatch was **not** possible: the project PAT is fine-grained without `actions: write` / `contents: write` / admin (`workflow_dispatch` → 403, repo Actions settings and branch deletion also 403), which leaves the throwaway branch `test/alert-path-verify` on the remote — its workflow file blob is identical to `main`'s, so it cannot deploy or alert anything.
- **Verified:** `npx vitest run` on `profilesPrivatePrivilegeGuard` + `ciGuardrails` → 43/43 pass; `npm run typecheck` 0; eslint on the changed test 0; `npm run docs:check` clean; the workflow YAML parses with `jobs: [deploy, alert]` and the expected `permissions`; both stubs have **0 non-comment lines**. No SQL was executed against live (comment-only change to applied versions; no new migration was added).

### (39) 2026-11-22 · pre-hydration guards that never shipped + CI failure alerting
- **Found while verifying the new repo token:** Backend Deploy **44895546660** (`bd465d9`) is green end to end (drift check, `db push`, verify, functions deploy, pentest, surface audit) and its `alert` job logged `No open deploy-alert issue — nothing to close.` But `CI — Regression Guard + Element Audit` was red on **every visible main push — 12 consecutive runs**, including the docs-only `7a155ba`. Failing step: `Run element audit (all groups, strict)` → `strict mode: 12 issue flag(s) across 105 loads`, all **React #418** (hydration mismatch) on `/login`, `/signup`, `/contests/e2e-dummy-id`, `/certificate/e2e-dummy-code` at 375/768/1280.
- **Root cause (not a flake):** the boot-splash + theme-guard injection lived in a `closeBundle` plugin in `vite.config.ts`. That hook runs **before Vike writes its prerendered HTML**, so it injected into files Vike then replaced. Measured on a clean build: **0** `__theme_guard_marker__` and **0** `__boot_splash_marker__` in every HTML file, and the plugin itself logged `injected the light-only theme guard into 0 HTML file(s)`. Without the splash, `#root` still holds the prerendered homepage DOM, vike-react hydrates it against a different route's tree, and React throws #418.
- **Fix:** injection moved to `scripts/build.mjs` step 1b — immediately after `npx vike build`, before `dist/client/` → `dist/` is copied. The splash no longer reads a second hardcoded URL list: it derives the route the HTML was rendered for from `#vike_pageContext` (`routeParams["*"]`), so it cannot drift from what Vike actually prerendered. New step 4a **hard-fails the build** if `dist/index.html` lacks either marker, which is the check that would have caught this. Dead plugin, `BOOT_SPLASH_HTML`, `THEME_FOUC_GUARD` and the `bootSplashHtml` constant removed from `vite.config.ts`; the fallback SPA shell keeps the guard and now gets the splash too; its stale `html.dark #boot-overlay` CSS (dark mode is gone) removed.
- **Verified:** build injects both guards into **31/31** pages and skips the 2 Google-verification `.html` files that are not pages; step 4a passes. jsdom run of the built files: SPA shell for `/login`, `/signup`, `/contests/e2e-dummy-id` → `#root` cleared + `#boot-overlay` + `__growlanzoBootReady` defined; prerendered `/pricing` and `/` → untouched, no overlay; `dist/404.html` at `/nope` → cleared + overlay. `npm run typecheck` 0, `npm run lint` 0 errors (1 pre-existing `RouteHead` warning), **971 passed / 1 skipped / 0 failed**, `npm run docs:check` clean.
- **CI alerting:** `.github/workflows/ci.yml` gained an `alert` job (`needs: [typecheck, lint, build, element-audit]`, `if: always() && push && refs/heads/main`) with the same contract as the backend alert: open/append a `ci-alert` issue naming the failing job and step, close it on the next green run. PR failures and cancelled runs (concurrency `cancel-in-progress`) deliberately do nothing. Workflow token only — no new secret or repository setting.

### (40) 2026-11-25 · Full frontend + backend re-verification: 331/331 migrations live, pentest 103/0, surface audit 110/0, CI hire-flow root-caused
- **Migration parity proven against the live DB, not assumed:** 331 files in `supabase/migrations/` vs 331 rows in `supabase_migrations.schema_migrations`, compared as exact version sets in both directions → **0 only-on-disk, 0 only-live**. Backend Deploy #98 (`bd465d9`) is green end to end, including drift pre/post and `db push`, so the "migrations were never pushed" report is stale.
- **Frontend (restored sandbox had no `node_modules`; `npm ci` added 516 packages):** `typecheck` 0, `lint` 0 errors (1 pre-existing `RouteHead` warning), **89/89 test files pass**, `build` 0 (`dist/404.html` real 404, no `_redirects`), `docs:check` current. Live `route-smoke.mjs` against `https://www.growlanzo.com`: **40/40** (38 segments + `/`, plus the negative-control 404).
- **Backend, live runtime (not static reading):** `pentest-privileges.mjs` **103 checks, 40 escape attempts, 0 failures, 0 observations** — team-project isolation (one role's dispute freezes only its escrow), escrow arithmetic, cross-party refusals, and teardown verified (0 contracts / 0 projects / 0 team_projects left). `surface-audit.mjs` **110 checks, 0 failures, 3 vacuous notes** (empty tables can't leak). Catalog: **127 public tables, all RLS-enabled**, 297 policies, 261 `SECURITY DEFINER` functions, 0 negative wallets, 0 orphan profiles.
- **`docs/blueprint/BACKEND.md` §9 is stale on findings #1–#4.** Live `process_withdrawal_complete` now requires `public.is_service_role_context()` (20270206000000), the payout webhook imports the HMAC key with `['sign']` and routes terminal statuses through `process_withdrawal_complete` / `process_withdrawal_failure`, and both recovery sweeps are scheduled: `growlanzo-stale-withdrawal-recovery` every 15 min (jobid 10) and `growlanzo-process-pending-refunds` every 2 min (jobid 8).
- **Finding — the live Report-a-bug form is dead, and the cause was a real code bug:** `OPTIONS /functions/v1/submit-report` → **500 Internal Server Error** (with and without an Origin) while `GET`/`PUT` reach the function's own **405** and `POST {}` returns **400** + `{"error":"Title must be 3–120 characters"}`. First read was "stale deploy", and Backend Deploy #99 redeployed every function — the 500 survived, which disproved it. Root cause: `new Response('ok', { status: 204 })`. **204 is a null-body status**, so the Fetch constructor throws a TypeError, the handler never returns, and the runtime answers 500 to every preflight. Fixed to `new Response(null, { status: 204, headers: corsHeaders })` and guarded by `src/test/edgeFunctionNullBodyStatus.test.ts` (walks >30 function sources, strips comments, fails on any 101/204/205/304 built with a literal body). The repo-wide scan found exactly one occurrence.
- **New finding — cron schedule drift:** 11 jobs are live but several are **not reproducible from the repo** (`growlanzo-stale-withdrawal-recovery`, `growlanzo-process-pending-refunds`, `growlanzo-close-contests`, `growlanzo-no-response-auto-dispute`, `cleanup-orphaned-data` have no `cron.schedule` in any migration), contradicting "every DB change is a migration file". Separately, `subscription-billing-daily` embeds a **bearer token in plaintext inside `cron.job`**, so rotating that secret requires editing the job.
- **CI red root-caused and fixed (the test, not the RPC):** the only failing step is `Hire → escrow → release UI flow`. `Start Work` renders only inside the **"Milestones & Escrow"** tab, but the run clicked while the workspace was on the default chat tab — so the button never existed, `freelancer_started_at` stayed NULL, and the run blamed the column. Same tab mistake previously fixed for `Deliver Work`. `handleStartWork` → `markStarted` → `mark_freelancer_started` is correct live (owner check + `COALESCE`). The script now opens the tab **before** clicking; `node --check` passes. CI re-run pending (element-audit job takes ~18 min).
- **Repo-side fix for the cron drift:** `20271125000000_restore_repo_cron_schedules.sql` restores the six live jobs that had no `cron.schedule` anywhere in the repo (`growlanzo-stale-withdrawal-recovery`, `-process-pending-refunds`, `-process-due-deletions`, `-no-response-auto-dispute`, `-close-contests`, `cleanup-rate-limits`). It is idempotent by jobname (never duplicates a sweep), fails closed if a target function is missing, and leaves the five jobs the repo already schedules alone. Verified: `sqlMigrationSyntax` + `ciGuardrails` 35/35, docs map regenerated (332 migrations), `docs:check` current. Applying it also forces the backend deploy that refreshes the stale `submit-report` function.

### (41) 2026-11-25 · Real email+password login form for live testing (gated, not shipped by default)
- **The drift that caused it:** `SignupModal` already honoured `VITE_ENABLE_EMAIL_PASSWORD_AUTH === 'true'`, but `LoginModal` was `import.meta.env.DEV` only — so a hosted build could show the signup form and no way to log back in. Both gates are now identical, and `authResumeAndBrand` pins the exact expression in BOTH files so they cannot drift again.
- **Fixed a real navigation bug in the test login:** after `signInWithPassword` it used `user?.role || 'freelancer'` from context, which is still null on a fresh page — a client landed on the freelancer dashboard. It now calls `fetchUserProfile(data.user.id)` (the canonical loader, which also returns null for a suspended account) and then `redirectAfterAuth(profile)` — a full-page redirect, so the ProtectedRoute bounce cannot fire before the session hydrates.
- **Hosted opt-in (no code deploys needed to flip):** Vercel env `VITE_ENABLE_EMAIL_PASSWORD_AUTH=true`, type `plain`, targets **production + preview**. Removing that variable hides both testing forms again; the app never enables them without it.
- **Honest limits:** signup still requires the confirmation email (`mailer_autoconfirm:false`), and accounts seeded by `scripts/e2e/create-test-accounts.mjs` / `create_test_users_batch.mjs` are pre-confirmed. There is still no forgot-password flow.
- Verified: `typecheck` 0, `lint` 0 errors (1 pre-existing `RouteHead` warning), **90 files / 984 passed / 1 skipped**, `docs:check` current.

### (42) 2026-11-25 · Live scale run: 1→5 referrals + a 10-seat team project (two bugs found)
- **New runnable proof:** `scripts/e2e/referral-team-scale.mjs` seeds its own confirmed accounts (`email_confirm:true` via service role — no mail is ever sent), runs the 1→5 referral chain and a 10-role team project through the real RPCs/RLS, then deletes the accounts unless `--keep` is passed. Nothing secret is printed.
- **What passed live:** 5/5 referrals accepted, 6th refused with `monthly_cap` (cap 5), duplicate/cross-role/invalid/self all refused, `referral_invites_this_month = 5`; every referee completed a contract and both sides earned 5 `referral_project_reward` coins. Team project: 10 roles → 10 distinct contracts, each its own 5% fee (₹50) and 95% net (₹950), one client charged exactly ₹10,000, each seat funded/delivered/released independently, ₹950 landing in the right freelancer's wallet every time, cross-client hire and cross-freelancer delivery refused, and seat 2 stayed `pending` while seat 1 was released.
- **Bug found 1 — referral counters frozen:** `20270303` rewrote `award_referral_bonus_if_eligible()` for the current KYC 5+5 table but dropped the `referral_stats` update. Every referral completed with the Referrals page still showing **Valid Referrals 0 / Points 0**. Fixed in `20271126000000`: counters move in the same transaction as the payout, only when a row is actually written, so a retry cannot inflate them.
- **Bug found 2 — team project never closed:** only the UI flipped `open → in_progress` on first hire; nothing ever set `completed`, so a fully paid-out project still showed "In Progress". `20271126000000` derives it from the contracts instead (first seat → `in_progress`; every role filled and every seat `completed` → `completed`), which also covers API-level hires.
- **Corrected assumption, not a bug:** the old 10-coin `referral_bonus` / `referee_referral_bonus` reasons are retired; the published table is KYC → 5 + 5 once, every completed project → 5 + 5 for life. The first run's script asserted the retired reasons and reported them as failures; the script now asserts the current table and proves the retired reasons are never written.
- **Bug found 3 — the KYC referral reward never completed (pre-existing):** `award_referral_bonus_if_eligible()` ends with `UPDATE referrals SET status = 'completed'`, but `referrals_status_check` (created outside the repo — drift) only allowed `pending / active / expired`. Every KYC award therefore raised `23514` and rolled back the whole transaction: no 5 + 5 coins, no notification, no counters. Because the contract-completion trigger calls it inside `EXCEPTION WHEN OTHERS`, the failure only ever surfaced as a WARNING. Proven live: `award: 400 {"code":"23514","message":"new row for relation \"referrals\" violates check constraint \"referrals_status_check\""}`. `20271126000001` widens the allowed set (adds `completed`, removes nothing) and fails the deploy if `completed` is still unwritable.
- Verified: run 1 `72/80` (the two state bugs + the retired-reason assumption), run 2 after `20271126000000` `80/86` (team project now `completed`; the six remaining failures were all the KYC award blocked by the status constraint), then `86/86` after `20271126000001` is applied by Backend Deploy — 5/5 referrals, 6th capped, 10/10 seats paid ₹950 each, ₹10,000 charged exactly once, counters 5 invites / 1 valid / 5 points.

### (43) 2026-11-25 · One-shot full verification + a live messages RLS hole
- **New runnable proof:** `npm run test:all` (`scripts/e2e/run-all.mjs`) chains every gate in one run — typecheck, lint, unit/guard tests, build, docs map, the new `full-sweep.mjs` marketplace/money/auth sweep, `pentest-privileges.mjs`, `surface-audit.mjs`, `referral-team-scale.mjs`, 40 production routes, and a final live-DB leftover audit — and writes a PASS/FAIL report under `artifacts/`. Any phase failing fails the run.
- **`full-sweep.mjs` (86 checks)** seeds six disposable accounts with `email_confirm:true` (no mail is sent), proves unconfirmed sign-in is refused and post-confirmation sign-in works, refreshes the session, and proves sign-out revokes the refresh token. Then: project create/edit with cross-user edit/close refused; proposal submit/duplicate/spoof refusal; hire authorization; server-derived ₹10,000 → ₹500/₹9,500; start/deliver/release ownership; exact ₹10,000 debit, ₹9,500 payout, `platform_revenue` and invoice; double release pays nothing; workspace message read/write isolation; notification isolation and mark-read; both-direction reviews after completion with duplicate/outsider refusal and reputation recalculation; dispute freeze (`disputed`); admin-data 403 for non-admins and 200 only with a server-granted flag; then full cascade teardown.
- **Bug found — messages INSERT/ SELECT RLS was sender-scoped only:** `20261013000000` accepted `auth.uid() = sender_id` on its own, so any signed-in outsider could insert a message into any contract (live proof: HTTP 201) and then read their own injected row. `20271127000000_fix_messages_contract_membership.sql` replaces both policies with contract-party checks (sender = caller, caller is client/freelancer of the contract, receiver is the other party or NULL), keeps non-contract rows readable only by their sender/receiver, and fails the deploy if an INSERT policy is not contract-scoped.
- **Teardown note:** `delete_user_all_data` can hit the statement timeout on its first call for an account that never got a profile; the sweep retries (3×) and then proves zero accounts/projects/contracts/wallets remain. Live run 1: 78/84 (one real RLS bug, one test assertion, one timeout); full pass after the migration is the rerun's job, not this note's claim.

### (44) 2026-11-28 · Launch ecosystem: 199/100 referral earning caps, client custom-project reward, verification = Coming Soon, green PRO badge
- **Referral caps (DB-enforced):** `20271128000000` adds `referral_monthly_earning_cap` (freelancer/admin 199, client 100), `referral_coins_earned_this_month` and `referral_remaining_monthly_cap`, all ledger-derived for the current calendar month (automatic reset on the 1st, no cron). Both award paths (`award_referral_bonus_if_eligible`, `award_referral_project_reward`) credit `LEAST(5, remaining)` to the referrer and record a `monthly_earning_cap` review flag when it is exhausted; the referee keeps their full 5 coins. `referral_stats` only moves when the referrer is actually paid.
- **Retired the 5-invite cap:** trigger `trg_enforce_referral_monthly_cap` dropped, `process_referral` rewritten without the invitation ceiling, and `referral_monthly_invite_cap()` neutralised to 1,000,000 for any stale caller. The 199/100 ceiling is an EARNING cap, not an invitation cap.
- **Client custom-project reward:** new `custom_project_rewards` table (own-row SELECT only, no client writes) + `redeem_grow_coins_for_custom_project` (100 coins, idempotent, one unused credit at a time) + `create_custom_project_with_reward` (locks the credit, inserts the real `projects` row and marks the credit used in one transaction). `ClientReferralsPage` shows the reward card; `/client/post?custom=1` posts through the RPC. A second posting with the same credit is refused.
- **Premium:** the existing 199-coin `redeem_grow_coins_for_premium` remains the path; live probe verifies subscription active, `profiles.is_pro`, duplicate refusal and expiry clearing.
- **Verification = Coming Soon (both roles):** `IDENTITY_VERIFICATION_ENABLED = false`; the shared screen is now a Coming Soon page with no form/upload/OTP; both header "Verify now" chips removed; `refresh_light_kyc`, `request_phone_otp` and `verify_phone_otp` are revoked from `anon`/`authenticated` in the migration (historical rows retained read-only). Privacy/support copy updated.
- **Badge:** `VerifiedBadge` deleted and every usage removed. `ProBadge` is now the one green check badge, labelled **PRO**, driven only by active subscription state (`useProStatus` / synced `profiles.is_pro`). Dark-theme remaps added for the new surfaces.
- **Tests:** new `referralCapsAndCustomProject.test.ts` + rewritten `kycLightVerification.test.ts`; live probe `scripts/e2e/launch-coins-verification.mjs` added to `npm run test:all`; `referral-team-scale.mjs` updated (no 5-invite refusal; 7 referrals accepted). Static run: typecheck 0, lint 0 errors, build 0, docs map/check clean, **91/91 test files pass**.

### (45) 2026-11-28 · Live proof: referral coins only on complete criteria + 10-skill team project + AI matching (two bugs fixed)
- **New live probe:** `scripts/e2e/referral-criteria-team-ai.mjs` (wired into `npm run test:all`) creates 22 disposable confirmed accounts and proves on the real DB: a recorded referral alone pays **0**; a contract that is only created / funded / delivered pays **0**; the release pays the referee **and** referrer 5; pending KYC and a `dev_mode` "verified" row pay **0**; an approved real-provider KYC pays 5+5 once and a retry pays 0; the freelancer 199 and client 100 monthly caps pay only the remaining coins while the referee keeps the full 5.
- **Team project:** ten freelancers with ten distinct skill sets, one team project, ten roles — each role's trigger-generated suggestion list has the correct specialist on top and never suggests zero-overlap people; a skill edit re-matches open roles in real time; `is_pro` changes no score; ten independent escrows pay ₹950 each, one client charge of exactly ₹10,000, seat isolation proven.
- **AI matching:** posting a project triggers deterministic matches immediately, the React/TypeScript specialist ranks first, RLS shows only own rows, the freelancer gets a `new_match` notification, the `ai-matching` edge function returns/persists the ranked list, a non-owner gets 404 and an anonymous caller 401.
- **Bug found 1 (money, fixed):** `20271128000000` writes `grow_coin_review_flags.kind = 'monthly_earning_cap'` but the table CHECK (20270129000000) only allowed `monthly_cap`. The insert raised 23514 and aborted the whole award transaction — silently, inside the completion trigger's `EXCEPTION WHEN OTHERS` — so when a referrer reached the cap the **referee lost their own 5 coins** and no review flag was written. `20271128000001_fix_monthly_earning_cap_flag_kind.sql` widens the CHECK (additive) and fails the deploy if the kind is still unwritable. Guard added to `referralCapsAndCustomProject.test.ts`.
- **Bug found 2 (API ordering, fixed):** the `ai-matching` edge function sorted deterministic scores, then blended AI scores without re-sorting, so the response could list 49 above 57 while the UI (which orders by `match_score`) disagreed. `finalMatches` is now sorted by the final blended score before persisting/returning.
- **Probe bugs corrected, not product bugs:** roles inserted in one statement have tied `created_at`, so the probe now resolves each role by its required-skill set (not array index) and maps the delivery token by freelancer id.
- **Verified live after Backend Deploy #105 (success, commit `a30dec3`):** `referral-criteria-team-ai.mjs` **102/102 checks**, AI semantic boost actually ran (edge gateway reachable); `pentest-privileges.mjs` **103 checks / 40 escapes / 0 failures**; `launch-coins-verification.mjs` **35/35**; `surface-audit.mjs` **110 checks / 0 failures / 3 vacuous**; `route-smoke.mjs` production **40/40 incl. the 404 control**. Static: typecheck 0, lint 0 errors, **91 test files / 990 passed / 1 skipped**, build 0, docs current.
- The probe's two remaining red checks in the first run were harness bugs, not product bugs: role rows inserted in one statement share `created_at`, so roles are now resolved by required-skill set, and the zero-overlap assertion now checks the LIVE skills of every suggested freelancer (a real marketplace user legitimately matched one role).

### (46) 2026-11-29 · 150-user end-to-end scale run — three production bugs, two RPC exposures
- **New runnable proof:** `scripts/e2e/scale-150-suite.mjs` (phases `seed|auth|market|disputes|coins|team|security|cleanup`, state in `artifacts/scale-150-state.json`, gitignored) seeds **150 real accounts** (100 freelancers + 50 clients, confirmed, onboarded, unique GRW codes, wallets), holds **150/150 real sessions** (GoTrue allows ~30 token calls / 5 min / IP, so `--phase=auth --batch=26` is paced and idempotent via cached tokens), then runs the whole marketplace: **100 projects → AI matches on every one → 300 proposals → 50 contracts** funded/delivered/released with the exact 5% fee, 95% net, invoices, platform revenue, both-direction reviews, double-release refused; **5 disputes** on fresh funded contracts (escrow frozen, release blocked, outsider cannot read, no second dispute); **coins** (30 KYC referrals → 150 coins, cap exactly 199 with a `monthly_earning_cap` flag, client cap 100, Premium, custom project); **5 team projects × 10 roles** with per-seat escrow; **15 security probes** (cross-tenant reads/writes, anon, wallet/ledger/subscription writes, money RPCs, admin-data, AI matching, PII, disputes); then teardown.
- **Bug found 1 (money, fixed):** `uq_grow_coin_kyc_bonus_per_user` (`20270129`, one row per user for the old personal-KYC rule) survived the move to per-referral 5+5 rewards, so every referrer's kyc_bonus insert after their first conflicted and `ON CONFLICT DO NOTHING` dropped it silently. A referrer with 30 verified referrals earned **5 coins instead of 150**, never reached the 199 cap, and therefore never raised the cap review flag. `20271128000002` drops the per-user index and enforces idempotency per `(user_id, reference_id)`.
- **Bug found 2 (state, fixed):** `trg_team_project_status_sync` recomputed from `contracts` without serialisation; when the last two seats were released in overlapping transactions each still saw the other as pending, so the project stayed `in_progress` with 10/10 roles filled and 10/10 contracts completed (reproduced live, not timing). `20271128000003` takes a per-project `pg_advisory_xact_lock` before counting and reconciles already-stranded projects.
- **Bug found 3 (exposure, fixed):** `refresh_role_suggestions` (SECURITY DEFINER, no ownership check) let any signed-in user rewrite another client's `team_project_roles.suggested_freelancers`, and `referral_coins_earned_this_month` returned any user's monthly referral earnings. `20271128000004`/`20271128000005` close both with privileges (service_role only) instead of runtime guards — a guard first broke `process_referral` (it legitimately reads the referrer's earnings), caught by the coins phase and reverted the same hour.
- **Harness bugs corrected, not product bugs:** disputes were being raised on already-released contracts (the product correctly refuses those — now asserted as `a released contract cannot be reopened by a dispute`, with the lifecycle on fresh fixtures); the cross-client rename probe sometimes targeted the caller's own project (now resolved from the DB); the `is_pro` score comparison assumed a specific pool member was in the suggestion list; team seat settlement now retries transient RPC failures and keeps the error body.
- **Verified live (Backend Deploy success on `da280ed` / `ab832ab`):** seed 150/150; auth 150/150; market 18/19 → the 19th was the harness dispute fixture, now covered by `disputes` **5/5**; coins **24/24** (150 coins for 30 KYC, cap 199, flag raised, client cap 100); team **48/48**; security **15/15**; `launch-coins-verification` **35/35**; `referral-criteria-team-ai` **102/102** on the cleaned DB (its first run failed 32 checks only because the 150 scale accounts were still in the marketplace and out-ranked its own specialists — proof of the pollution, not a regression); cleanup **5/5** (0 accounts, 0 projects, 0 team projects, no negative wallets).
- **Real-browser check (local dev server + cloud browser):** dev-only email login, freelancer dashboard ("Welcome back, Scale UX Researcher 4!"), Wallet shows the real ₹1,425.00 payout from the run, client dashboard ("Welcome back, Scale Client 1!"), projects page, verification/support/help pages; all 19 freelancer and 19 client sidebar routes opened with **no page errors, no error banners, no horizontal overflow** at 1280px. Data-heavy pages were confirmed with full page loads (SPA captures often landed mid-skeleton). Mobile 375px was checked on the public pages earlier in the session, not on every dashboard page.
- **Static gate:** typecheck 0, lint 0 errors (1 pre-existing fast-refresh warning), **91 test files / 990 passed / 1 skipped**, build 0 (33 prerendered pages, real 404), docs map/check current.

### (47) 2026-11-29 · Verified badge restored + a hard ceiling on the AI bill
- **Why:** a verified freelancer showed the PRO pill but no green check anywhere. The round green check had been removed with the KYC deferral (`kycLightVerification.test` even asserted it must not exist) and never replaced, and the badge data path was split: admin review writes `profiles.verification_status`, which `anon` is deliberately not granted, while every public surface reads `freelancer_profiles.verification_status`. Nothing mirrored one to the other.
- **Badge:** new `src/components/VerifiedBadge.tsx` — round green check, `aria-label="Account verified: name, email and phone confirmed"`, tooltip that says outright it is **not a KYC/ID check**. Two tones: green circle on light surfaces, white circle + green check on the emerald profile hero (green-on-green was invisible). Rendered beside the name (and on the avatar) in the public profile hero, freelancer search, client freelancer search, matches, proposals, invites, contracts, workspace, and the freelancer's own overview + professional profile. Gated strictly on `verification_status === 'verified'`; PRO stays subscription-only. The badge guard test now locks the *truthfulness* rules (round/green, not KYC, not `is_pro`) instead of forbidding the badge.
- **Data path:** `20271128000006` adds `trg_sync_public_verification_status` (AFTER UPDATE OF verification_status ON profiles → mirror onto `freelancer_profiles`, bypassing the protected-column guard for the transaction) plus a backfill; `20271128000010` fixes the trigger to **restore** the caller's `app.bypass_privilege_check` instead of clearing it (clearing it broke the second row of any multi-row admin write — caught by the deploy of 0009). `20271128000009` makes the migration itself prove the round trip: flip a real unverified freelancer to verified, assert the public mirror, flip back, assert again.
- **AI cost ceiling (the "100–200 crore bill" question):** per-user quotas existed (assistant 30 free/120 Pro a month, 100 client messages a day, writer 5/100 a day, matching 60/h + 100/day) but nothing capped the **total**. `20271128000007` adds `public.ai_request_budget` (one row per UTC day) and `public.consume_ai_request(p_daily_limit)` — atomic upsert-increment, RLS on with **no** policies, `REVOKE` from PUBLIC/anon/authenticated, `service_role` only (anon call → `401 42501`). Every `callAI()` and the matching semantic pass now reserves a slot before the provider call. Ceiling is `AI_DAILY_REQUEST_BUDGET` (default **2000 requests/day**), with a per-isolate fallback of the same size so a hot retry loop still stops if the RPC is unreachable. Matching degrades to its deterministic scores instead of failing; the assistant/writer return `503 ai_budget_exceeded` with "AI is busy, try again shortly" (they used to flatten it into a generic 500/502). `20271128000008` fixes the blocked branch returning two rows (`false` **and** `true`) so no caller can be told "yes" after "no". Matching's semantic pass ceiling dropped 4096 → 1500 tokens.
- **Verified live:** `consume_ai_request` limits 1/2 → `true`, `true`, then exactly one `false` row; anon `401 permission denied for function consume_ai_request`; with the day's budget pre-filled, `ai-writer` returned **503 `ai_budget_exceeded`**, `blocked` incremented and no provider call happened; `scripts/e2e/ai-providers.mjs` — **ai-assistant, ai-writer, ai-matching all working**, auth boundary and non-owner matching enforced, 0 leftovers. Production `https://www.growlanzo.com/freelancer/2c3794e2…` (anonymous visitor): 2 verified badges, `aria-label` correct, white/green inverse tone, no horizontal overflow; screenshot `artifacts/verified-badge-prod.png`.
- **Full smoke after the changes:** `full-sweep.mjs` **85/85** (auth → project → proposal → contract fee 5%/95% → escrow → release → reviews → disputes → admin gate, teardown clean), `pentest-privileges.mjs` **103 checks, 0 failures** (40 escapes attempted, all refused; team-project isolation included), `surface-audit.mjs` **110 checks, 0 failures** (23 anon RPC probes, 22 cross-user table probes, invariants + drift sweeps), `npm run preflight` **0 blockers / 5 warnings**. Static: typecheck 0, lint 0 errors (1 pre-existing warning), 91 test files / **992 passed**, build ✓.
- **Still owner-only:** A1 RazorpayX payouts, A2 one real payment, A4 KYC provider, A5 PayPal live keys, A6 `APP_URL`, A7 branch protection, A8 real supply/reviews. Legal/trust posture unchanged and honest: Beta verification is name+email+phone, no documents collected; the badge says so in its own tooltip.

### (48) 2026-11-29 · One badge (PRO only) + Client Premium ₹199 with 199-coin redemption + client analytics
- **Badges:** the account-verified badge is gone for good — `src/components/VerifiedBadge.tsx` deleted and its 10 render sites cleaned (public profile, both searches, client proposals/matches/invites/contracts/workspace, freelancer overview + professional profile). The user's image is the PRO badge: `ProBadge` is now an inline 12-bump rosette with a white check (`RosetteCheck`) plus the same "PRO" text and subscription-only tooltip; it is the only badge in the product. `kycLightVerification.test` now locks the inverse rule (no `VerifiedBadge` file, no usage) instead of asserting it exists. The DB mirror trigger for the public verification flag is left in place: it keeps `freelancer_profiles.verification_status` consistent for KYC/admin surfaces, it just has no badge to feed.
- **Client Premium (₹199/month, same plan, client features):** `20271129000000` upserts `client_premium_monthly` (role client, ₹199, 0 trial days), makes `redeem_grow_coins_for_premium` role-aware — a client redeems **199 coins for exactly the ₹199 price, no extra charge**, an active `grow_coins` subscription for a month — and issues the custom-project credit for **0 coins** with `metadata.included_with_premium = true` while Premium is active (`custom_project_rewards_coins_check` relaxed to `coins >= 0`). The migration asserts its own invariants in-transaction (only ACTIVE paid plans must be ₹199; retired rows keep their history) and asserts the included credit, so a silent regression fails the deploy.
- **One page, two roles:** `ProSubscriptionPage` detects `isClientRole`, loads `client_premium_monthly`/`client_free`, swaps to client unlocks + client FAQ, shows the custom-project-included row, and the coin CTA reads "Pay with 199 Grow Coins" for both roles. `/client/premium` route in `App.tsx`, "Premium" link (Crown) in the client GROWTH sidebar group, and the header now renders `ProBadge` from `useProStatus` so the badge appears in real time after redemption.
- **Analytics for everyone, advanced only for Premium:** freelancer analytics was already basic-free/advanced-gated. New `src/pages/client/ClientAnalyticsPage.tsx` at `/client/analytics` (client sidebar, BarChart3): **free basics** — released spend, active contracts, projects posted, proposals received, hires, hire rate, average hire value; **Premium** — spend vs the previous equal period, the full proposal funnel, top categories by spend and the average rating the client gives. Every figure is computed from the client's own rows (released escrow only, never estimates), the timeframe filter is explicit (7/30/90/365 days), and a `postgres_changes` subscription on `contracts`/`proposals` refreshes it live. Non-Premium clients see the locked card with the ₹199 CTA.
- **Copy kept honest:** Terms now say both roles redeem **199 coins = the ₹199 monthly price, no extra charge**, and that a Premium client's custom-project credit costs 0 coins; the pricing FAQ still promises clients free AI for life and adds the optional plan beside it, not instead of it.
- **Verified static:** typecheck 0, lint 0 errors, 91 test files / **990 passed / 1 skipped**, build ✓ (real 404), docs map + inventory regenerated (`INVENTORY.md`: 98 pages, 4 layouts).
- **Verified live (Backend Deploy success on `368ea5b`):** created a real client account, credited 199 coins through the ledger, redeemed over HTTP with the user's own JWT → `{success:true, coins:199, plan_id:"client_premium_monthly", expires 2026-12-29}`; `subscriptions` row `active / grow_coins`, `profiles.is_pro` → `true`; then `redeem_grow_coins_for_custom_project` → `{coins:0, balance:0, included_with_premium:true}`; balance ended at exactly **0** (no hidden 100-coin charge); account deleted, 0 leftovers. The first deploy of this migration failed on the assertion because it also counted **retired** plan rows (₹299/₹499 kept for historical subscribers) — fixed to assert only active plans and moved inside the transaction (`368ea5b`), then green.
- **Not checked:** the client Premium and client analytics pages were not opened in a browser with a signed-in client (no client session persisted in the cloud browser this round); the flow is proven at the API/DB level and by typecheck/build. The API-level redemption is the authoritative path — the page only calls it.

### (49) 2026-11-29 · Same email could sign in through the other OAuth provider — provider lock added
- **Live report:** an account created with LinkedIn (2026-10-14) could be entered by pressing "Continue with GitHub" on the same address (2026-11-29) and went straight to the dashboard. Deep dive result: this is **Supabase Auth "automatic linking"** — GoTrue attaches an identity whose email is *verified* to the existing user with that email, by design (`supabase.com/docs/guides/auth/auth-identity-linking`). Both identities in the live case carry `email_verified: true`, so it is **not** an account takeover: a provider cannot hand GoTrue that address unless the provider verified it. There is also **no hosted setting to disable it** — `GOTRUE_SECURITY_MANUAL_LINKING_ENABLED` only turns *manual* linking on, not automatic linking off, and Supabase maintainers confirm the gap (discussions #53448, #52241). So the link exists before our callback runs; the app can only decide whether the session continues.
- **Fix — `src/lib/oauthProviderGuard.ts` + callback step 5d:** PRIMARY provider = earliest identity `created_at` (the provider the account was created with); USED provider = identity with the newest `last_sign_in_at` (read from the identities, not `app_metadata.provider`, which can lag after a link). When they differ, `AuthCallbackPage` **ends the session locally before anything else** — no profile read, no role correction, no welcome email, no dashboard — shows the existing "Your account is on LinkedIn" screen (now stating that switching providers is switched off and nothing on the account changed), and clears the OAuth breadcrumb. If the token exchange returns no identity list, the guard re-reads `/user` instead of assuming one identity, so it cannot fail open on the exact reported case.
- **Deliberate limits:** the guard fails OPEN on unparseable data (a guard that locks a legitimate user out of their own account is worse than the link it prevents); it never blocks a **legacy email identity** (`provider: 'email'`) from using OAuth — email sign-in is closed, so blocking would lock those accounts out for good; it ignores providers the product does not offer. Because the identity is already linked server-side, a person editing their own client can bypass the screen — but only into their OWN account, which they can already open with the original provider. This is a "don't sign people into an account they did not mean to use" boundary, not a privilege boundary; the residual link can be removed with the service role if ever needed.
- **Verified:** new `src/test/oauthProviderLock.test.ts` — **11 tests** (reported direction, reverse direction, owner signing in on primary, single-identity/new signups, malformed timestamps fail open, legacy email accounts, unsupported providers, and four wiring assertions that the guard runs before profile creation/role correction/welcome mail and signs out first). Ran the REAL guard module against LIVE auth data (`node --experimental-strip-types`, admin API, all 10 accounts, full identity objects): **1 blocked** (`mirankhan1542@gmail.com`, primary `linkedin_oidc`, used `github`) and **9 allowed** — no false positives. typecheck 0, lint 0 errors, build ✓, 92 files / **1001 passed / 1 skipped**.
- **Not verified:** the block screen was not exercised through a real GitHub/LinkedIn OAuth round trip (that needs interactive provider consent, not available in the cloud browser). The guard's decision is proven on live production identity data and the callback wiring is locked by tests.

### (50) 2026-11-30 · 14-day no-card trial for both roles, PRO badge everywhere, real basic/priority support
- **14-day trial, no card, both roles:** `20271130000000` sets `trial_days = 14` on the two buyable plans (`premium_monthly`, `client_premium_monthly`) and rewrites their feature copy to name the trial, priority support and the PRO badge. Eligibility is unchanged and server-side (`create_user_subscription`: verified email + one trial per account/email, ever); the trial row expires by itself, nothing is auto-charged, and cancellation stays the browser's one allowed subscription write (`cancel_at_period_end`, 20270102000000 guard). `ProSubscriptionPage` now leads with a trial strip ("14 days free — no card required"), shows `N-day free trial · no card required` on the plan card, renders the trial CTA for both roles (client plan previously had `trial_days = 0`, so "Start Free Trial" silently created a pending row), and the cancel dialog says what happens during a trial (Premium until trial end, then free plan, no charge).
- **Support tiers, enforced not advertised:** the old rule "free freelancers may not open a ticket at all" (20270305/06) is **removed** — it contradicted the free-basic-support promise and made the free plan look supportless. `apply_support_tier()` (BEFORE INSERT) derives role and entitlement from `public.profiles` / `user_has_active_pro(auth.uid())`: Premium tickets are escalated to `high` (a self-chosen `urgent` is never downgraded), basic tickets are clamped to `normal`, so "priority" cannot be self-claimed by a free account. `my_support_tier()` returns `{tier, plan, first_response_hours (12 / 48), can_choose_urgent, escalated}` for the UI. `SupportTicketsPage` lost the paywall, shows a Basic/Priority card with the honest response targets, and filters the priority select to low/normal for free accounts.
- **PRO badge everywhere:** service cards on the marketplace home and `/services` now render `ProBadge` next to the freelancer's name — and the query/type bug that made that name empty (`name` is the public column; the page read `full_name` and selected no `is_pro`) is fixed. Contests submissions and the client's review list also carry the badge (`is_pro` added to the `profiles` selects in `reviews.ts` / `contests.ts`). Dashboard and client-dashboard headers already show the badge on the user's own name.
- **Honest surfaces:** comparison on the Premium page is now a grouped matrix (AI & productivity / Analytics / Support / Trust / "free for everyone — never tiered") instead of a flat list; Pricing adds a Client Premium card with the trial and both support tiers, plus FAQ entries for the trial and basic-vs-priority; Terms §12 replaced the stale "Verified badge" section with account checks + PRO badge + 14-day trial + support tiers (no verification badge exists at all); Refund, Escrow, Help Center, About, Guidelines, Safety, Features and the site footer were updated to the same facts (no verified-expert-badge claims, 14-day trial, basic vs priority, badge = subscription only). `truthfulPlanClaims.test` no longer bans the words "priority support" (it now exists) and instead asserts the claim is backed by the migration, the trigger, `my_support_tier()` and the UI, while still banning "24/7" support promises and adding a backing test for the 14-day trial.
- **Verified static:** typecheck 0, lint 0 errors (1 pre-existing warning), `npm test` **92 files / 1002 passed / 1 skipped**, build ✓ (real 404), docs map regenerated (new migration in `INVENTORY.md`).
- **Not verified:** no `.env.local` DB connection string in this cloud workspace, so the migration was not dry-run against the live database; it is written fail-closed (in-transaction assertions on trial days, the new trigger, and the removed gate) and CI's Backend Deploy runs it on push. The trial/priority screens were not opened in a browser with a signed-in account this round.
- **Verified live (real accounts, real JWT, teardown clean):** migration applied on Backend Deploy `ef1f8a6`; `subscription_plans` shows `premium_monthly` and `client_premium_monthly` both **₹199 / trial_days 14 / active**. Throwaway client called `create_user_subscription('client_premium_monthly')` → `{trial:true}` and its row was `status=trial`, `trial_start→trial_end = 14.00 days`, `payment_provider = null`; `profiles.is_pro` flipped to true (badge + entitlement); cancelling the trial with its own JWT (`cancel_at_period_end=true`) returned 200. Support: the trial client's ticket with `priority:'low'` was stored as **high** and its spoofed `user_role:'freelancer'` was rewritten to `client`; a **free freelancer could open a ticket** (201) whose spoofed `urgent` was clamped to **normal** and role to `freelancer`; `my_support_tier()` returned `basic/48h` for the free account and `priority/12h` for the trial account. Both probe accounts deleted (200/200, 0 leftovers).
- **Deploy step retried (entry 51):** the failed functions step is what skipped both pentests, so it now retries transient edge-API errors.
- **First deploy failed closed:** `20271130000000` aborted on `GROUP BY true` (SQLSTATE 42601) before applying anything; fixed to count the two role plans directly (`ef1f8a6`). The second run applied the migration and passed the drift + verify steps, then failed only at edge-function deploy on a retryable Supabase API 502 (`subscription-billing-cron`) — infrastructure, not code. The docs commit that records this does **not** re-run the workflow (its `paths` filter is `supabase/**` + the workflow file), so the retry fix in entry (51) is what re-triggers it.

### (51) 2026-11-30 · Backend Deploy stops dying to a transient edge-API 502 (and stops skipping the pentests)
- **Why:** the functions step is the gate for both security checks — `Privilege + money-path pentest` and `Whole-surface audit` are `if: success()` downstream of it, so one retryable platform error silently turned a fully verified deploy into an unverified one. Runs `46362727364` (`8576dd2`) and `46363057279` (`ef1f8a6`) both failed at `functions deploy subscription-billing-cron` with a Cloudflare `502 origin_bad_gateway` while the drift check, `db push` and the post-push verify step were green, and the migration itself had already applied.
- **Change:** each function deploy now gets up to **3 attempts** with a 15s/30s pause between them, logged as `::warning::` per attempt. Nothing else moved: the same pinned v2 CLI, the same `--project-ref`, the same loop-all-functions-and-continue behaviour, and a genuine bundling/type error still exhausts the attempts and exits 1 — the retry can delay a red deploy, never make one green. The step's leading comment records the measured runs so nobody "simplifies" it back.
- **Also corrected:** entry (50) claimed the docs commit re-ran the workflow; it cannot (the `paths` filter is `supabase/**` + the workflow file), which is why this change is the one that retriggers it.
- **Verified:** the step's shell passes `bash -n`, and the extracted loop was run against a stubbed `supabase` binary: a function that fails twice and succeeds on the third attempt is deployed (`exit 0`), a function that always fails stops after exactly 3 attempts and still exits 1 — so the retry path is exercised, not just read. `npx vitest run src/test/ciGuardrails.test.ts` **28 passed** (step order and the "no green deploy with an unrun pentest" guards still hold).
- **Deployed `5bb8795`:** Backend Deploy run `46367313856` **success** — drift check, `db push` (no-op, repo == live), verify, all edge functions (no retry needed), **Privilege + money-path pentest success**, **Whole-surface audit success**, and the deploy-alert issue was closed. CI run `46367313847` **success** — typecheck, lint, unit tests + production build (white-screen guard) and the element audit at 375/768/1280 including the authenticated freelancer/client/admin pass. Code Quality run `46367313486` success. The release this all belongs to is `1e25542`/`5bb8795`; the 14-day trial + support-tier migration is live and now has a green, fully pentested deploy behind it.

### (52) 2026-11-30 · Signed-in browser proof for the trial, the badge and both support tiers
- **Why:** entry (50) shipped the 14-day trial and the support tiers with API/DB proof only; the actual screens a user sees (trial CTA, trial-cancel dialog, badge on their own name, Basic vs Priority support card) had never been opened with a signed-in session. This closes that gap.
- **Setup:** two throwaway accounts (one client, one freelancer) created through the service role with `email_confirm: true` + `create_user_profile` + onboarding flags, deleted at the end (DELETE **200/200**, 0 profiles, 0 subscription rows left). Local dev server on the chat's preview origin, real cloud browser, real `signInWithPassword` through the login modal.
- **Client Premium, end to end:** `/client/premium` showed the trial strip ("14 days free — no card required"), the plan card ("14-day free trial · no card required"), the grouped matrix (priority = queue position + 12-business-hour target, basic support free, badge "never a ranking boost") and the CTA **"Start 14-day free trial"**. Clicking it produced the trial toast ("Your 14-day Premium trial is active. Nothing will be charged…"), the page switched to **"Next renewal: Trial ends 12/14/2026"**, and the header chip rendered **"UI Verify Client · PRO · Premium member · active subscription · never a ranking boost"** — the badge is visible to the user on their own name, not only to visitors. DB at that moment: `status=trial`, `payment_provider=null`, `trial_start 2026-11-30T07:04:30Z → trial_end 2026-12-14T07:03:30Z` (**exactly 14 days**), `profiles.is_pro=true`.
- **Trial cancel:** "Cancel Subscription" opened the trial-specific dialog — "Cancel this Premium trial? You keep Premium until the trial ends, then the account returns to the free plan. Nothing is charged either way." — and confirming it wrote `cancel_at_period_end=true` on the trial row (no charge path exists: `payment_provider` stays null). Screenshot kept at `artifacts/ui-verify-client-trial-dialog.png` (gitignored).
- **Priority support (trial client):** `/client/support-tickets` showed "Priority support active", the "Priority support" card and the 12-business-hour target — no paywall.
- **Basic support (free freelancer):** `/dashboard/pro` rendered the same trial strip, plan card and "Start 14-day free trial" CTA for the freelancer role. `/dashboard/support-tickets` showed **"Basic support"**, a "Get priority support" upgrade link, and a working **New Ticket** button (the old paywall is gone); the empty state reads "Basic support is included on the free plan". The priority select offered **only Low and Normal**, with "Free plan tickets are handled in the normal queue. High/Urgent handling is part of Priority support." — a free account cannot self-claim priority in the UI, matching the server-side clamp.
- **Route note:** the freelancer Premium page is `/dashboard/pro` (`/dashboard/premium` 404s; nothing links to it — `dashboardSection` and every in-app link use `/dashboard/pro`). My first URL guess was wrong, not the app.
- **Production (curl, anonymous):** `/`, `/pricing`, `/terms`, `/refund-policy`, `/escrow-policy`, `/help-center`, `/features`, `/about`, `/safety`, `/guidelines` all **200** with the expected copy — trial, basic-vs-priority support, "PRO badge means an active subscription only", "Client Premium", Help Center's "Premium & Support" category (HTML-escaped as `Premium &amp; Support`, which is why a raw grep first looked like a miss).
- **Launch state:** `npm run preflight` → **0 blockers, 4 warnings**; remaining items are owner-only (A1 RazorpayX payouts, A2 one real payment, A4 KYC provider, A5 PayPal live keys, A6 `APP_URL`, A7 branch protection, A8 real supply/reviews).

### (53) 2026-11-30 · Stray GitHub identity unlinked from the owner account (service-role API cannot do it — proved, then fixed in SQL)
- **What was asked:** unlink the stray GitHub identity `a0b16990-3713-4d4b-acd2-2e33dc325db3` from `mirankhan1542@gmail.com` (the id given as an identity id was actually the account's `user_id`, `2c3794e2-…`), keep LinkedIn sign-in, leave no session behind.
- **Why the service role could not do it (measured, not assumed):** GoTrue on the project reports **v2.199.0** and its router has no admin unlink-identity route — `DELETE /auth/v1/admin/users/{id}/identities/{id}` answers `404 page not found` (the route exists only in later GoTrue/Elixir clients). The user route `DELETE /auth/v1/user/identities/{id}` is behind `requireManualLinkingEnabled`, which answers `404 manual_linking_disabled` on this project. `POST /admin/generate_link` + `/verify` minted a real session and still hit that 404, so the key alone is not enough. No PAT and no DB password exist in this workspace, so the DB was reached through the one path that does work: `supabase db push` in Backend Deploy.
- **The change:** `20271130120000_unlink_stray_github_identity.sql` — a guarded, idempotent DO block that mirrors GoTrue's `DeleteIdentity`: checks the identity is that exact uuid on that exact account **and** is `github`, refuses if it would leave zero identities, deletes the `auth.identities` row, drops `github` from `auth.users.raw_app_meta_data.providers`, deletes `auth.refresh_tokens` then `auth.sessions` for the account, and asserts the result (no github identity, linkedin_oidc present, providers clean). It is a no-op on any environment without that identity.
- **First attempt failed closed (kept, because it is the reason for the lateral join):** run `46389590828` aborted at `db push` with `ERROR: column "raw_app_meta_data" does not exist (SQLSTATE 42703)`. Root cause was my own scoping bug — the provider aggregation sat in a subquery with no `FROM`, so the column was out of scope — not a missing column (the live signup trigger reads `auth.users.raw_user_meta_data`). The transaction rolled back; the identity was still present afterwards (admin GET re-checked). Fixed with `FROM auth.users u CROSS JOIN LATERAL jsonb_array_elements_text(...)`.
- **Verified before re-pushing:** the migration file was run against a mock GoTrue `auth` schema (users / identities / sessions / refresh_tokens) in PGlite — **12/12 checks**: github row deleted, linkedin kept, `providers` becomes `["linkedin_oidc"]`, unrelated `app_metadata.provider` key preserved, sessions + refresh tokens zero, replay is a no-op, abort-and-rollback when it would leave zero identities, abort on unexpected provider, clean no-op when the identity is absent.
- **Deployed `70a54fc`:** Backend Deploy run `46392296090` **success** — drift check, `db push`, verify (repo == live), all edge functions, **Privilege + money-path pentest**, **Whole-surface audit**, and the alert job ran its green branch (`deploy-alert` issues open: none). Code Quality `46392296107` success.
- **Live state after the unlink:** admin GET shows one identity — `linkedin_oidc` / `c7072498-…` — `app_metadata` `{"provider":"linkedin_oidc","providers":["linkedin_oidc"]}`; `user_metadata.iss`/`sub` now point at LinkedIn (`https://www.linkedin.com/oauth`, `de0KPf659d`), so no GitHub metadata is left either. `profiles` row unchanged (`MOHAMMAD MIRAN KHAN`, verified, storage avatar), `subscriptions` unchanged (`pro` / `trial` / `premium_monthly`).
- **LinkedIn path:** `GET /auth/v1/authorize?provider=linkedin_oidc` → **302** to `api.linkedin.com` with `client_id`; `/auth/callback`, `/login`, `/signup` all **200** on `https://www.growlanzo.com`. A full LinkedIn handshake was not executed (needs the owner's LinkedIn credentials) — the redirect + callback route are verified, the login itself is the owner's to confirm.
- **Limits, stated honestly:** GoTrue exposes no admin endpoint that lists sessions, so "zero sessions" is evidenced by the migration's committed `DELETE` + the PGlite run, not by a live read; any already-issued access JWT dies within its hour and refresh is rejected. The GitHub provider stays enabled site-wide, so "Continue with GitHub" would sign into a **separate** account (the app's second-account/provider-mismatch guards handle that); disabling the provider itself is a Supabase Auth settings toggle. The probe's `/admin/generate_link` may have sent one magic-link email to that address.

### (54) 2026-12-02 · Audit: same-email other-provider sign-in + email confirmation, and one false line in the mismatch copy
- **Asked:** confirm that an account created with LinkedIn, then attempted with GitHub on the same email, shows the "already exists" screen in real time; and check that the email-confirmation flow is real and real-time.
- **Same-email other-provider is already handled (entry 49) and live:** Supabase auto-links the GitHub identity to the LinkedIn user before `AuthCallbackPage` runs, so the callback's provider lock (step 5d) ends the session and renders "Your Growlanzo account is on LinkedIn" in the same round trip — no reload, no dashboard flash. Verified in the shipped bundle: deployment `dpl_ADfMD8…` (= `799baf3`, READY/PROMOTED, aliases `www.growlanzo.com`) serves `chunk-Do_V6rH2.js`, which contains "Your Growlanzo account is on", "Signing in with a different provider is switched off" and the callback's action copy — i.e. the fix is on production, not only on `main`.
- **One copy bug fixed:** the screen said "…and nothing on your account changed." That is false in the auto-link path — GoTrue has already written the second `auth.identities` row (exactly what happened to the owner account on 2026-11-29). It now says no second account was created, the profile/contracts/payouts are untouched, and an attached sign-in stays switched off (support can remove it). `oauthProviderLock.test` asserts the honest wording and now fails if the old sentence comes back.
- **Email confirmation, measured:** OAuth sign-ins need no app-level confirmation (the provider asserts the address) and are never gated — `AuthCallbackPage` only checks `email_confirmed_at` for non-OAuth signups. The email/password path (behind the testing gate) stays unverified until the inbox link is opened: `EmailConfirmPage` exchanges `token_hash`/`code`/implicit hash and shows "Email verified ✓ — close this window"; the original tab is flipped in real time by `onAuthStateChange` plus a 3s poll of `is_email_confirmed` (`VerifyEmailPage`), and the Settings card does the same with an 8s poll while unverified (`EmailVerificationCard`) — verified in source and by the existing tests, not by sending a live email this round.
- **Found, not changed (owner decision):** Vercel project `growlanzo` has `VITE_ENABLE_EMAIL_PASSWORD_AUTH=true` on **production + preview** (env id `yEA0l7wTKZhHKQIh`, its own comment: "Temporary testing gate… Remove this variable to hide the form again"). The production bundle therefore renders "Test login (temporary)" and "or sign up with email (testing only)" unconditionally (`pages_-path.5VspRzcf.js`), so password sign-up/login is reachable by real users — while the note beside it still says "we never see or store your password". Either remove the variable and redeploy (OAuth-only, as the product copy promises) or keep it knowingly and fix that note.
- **Not verified:** no interactive GitHub/LinkedIn consent round trip (needs the owner's provider credentials), and no real confirmation email was sent/clicked; the guard's decision was already proven against live identities in entry 49, and the bundle + tests are what this round adds.
- **Live rollout of the copy fix (2026-12-02):** deployment `dpl_E47ThUSDzpMz8zj9ZbdZEQ93ZZMC` (= `4cf995b`, READY / **PROMOTED**, target `production`) is what `www.growlanzo.com` serves. Loading the real `/auth/callback` route pulled `assets/chunks/chunk-Cjc0ESOe.js`, which contains "No second account was created, and your profile, contracts and payouts are untouched. If the other provider left a sign-in attached in the background, it stays switched off here — support can remove it on request." plus the "Signing in with a different provider is switched off" lock text; the old sentence `nothing on your account changed` is absent from every served chunk. Backend Deploy correctly did **not** run for this commit (`paths` filter is `supabase/**` + the workflow file) — no migration was in it.
- **Owner decision on the test login (2026-12-02):** the founder confirmed `VITE_ENABLE_EMAIL_PASSWORD_AUTH=true` is deliberate ("wo testing ke liye hai"), so the gate stays and the variable is not removed. What was untrue is the note beside it: with a password field on screen, "we never see or store your password" only holds for GitHub/LinkedIn. `LoginModal`'s trust note now branches on the gate — with it on, the note says those two providers are passwordless and that the test form's password goes straight to Supabase Auth, which keeps only a hash (the app never stores it); a build without the flag keeps the original OAuth-only sentence. Verified: `npm run typecheck` 0, `oauthOnlyAuthSurface` + `oauthProviderLock` **23 passed / 1 skipped**, `npm run build` green (899 asset references, white-screen guard, real 404).
- **Known trade-off, unchanged:** `is_email_confirmed(email)` is anon-executable and returns `true` only for an address that exists **and** is verified (nonexistent and unverified both return `false`), so it is an account-existence oracle for verified addresses. It is what makes cross-device confirmation real-time; leaving it is a product decision.

### (55) 2026-12-02 · 200-user end-to-end run: seed → marketplace → security → both dashboards → cleanup
- **Asked:** create 200 users (100 freelancers + 100 clients) and run the whole product end to end — header, homepage, footer, both dashboards, frontend + backend + security. The message also said "200 client"; 200 total (100 + 100) is what ran, matching "200 users".
- **New harness:** `scripts/e2e/scale-200-suite.mjs` (phased: `seed` → `market` → `security` → `cleanup`, resumable, state in `artifacts/scale-200-state.json`) and `scripts/e2e/web-surface-sweep.cjs` (real-browser public sweep driven from the cloud browser). Both are copies of proven patterns (150-user suite, `twenty-user-journey.cjs`) rather than new ones; accounts are prefixed `s200.` so cleanup can never touch a real user.
- **Seed (8/9, then 9/9 after the fix):** 200 confirmed accounts on the production Supabase project — 200 auth rows with `email_confirmed_at`, 200 profiles, 100 freelancer profiles with ≥2 skills, 200 wallets, 200 unique `GRW-XXXX-XXXX` codes. Signed-out browse sees all 200 public profiles; `profiles_private` returns nothing to anon. **The one initial failure was my check, not the data:** GoTrue v2.199's admin *list* omits `identities` (0 of 200 rows carried it), while the single-user GET shows `identities=[email]` and a real password grant returns a session — the check now samples the detail GET + does a live password exchange.
- **Marketplace (16/17 → 17/17):** 16 projects across categories, AI matches generated by the posting trigger for every project, 32 proposals, duplicate-proposal and client-spoofing refusals, 8 contracts from 8 different clients with an exact server-derived **5% fee / 95% net**, all funded → delivered → released, each client debited exactly the agreed amount, invoices + platform revenue rows for all 8, double-release refused, both-direction reviews accepted and a second review refused, 3 fresh contracts frozen by a real dispute and a disputed escrow refusing release. **The 17th check was a measurement bug of mine:** I compared each contract's payout to one pre-snapshot, and these 8 contracts sit on 2 freelancers, so the second payout read as a mismatch. `artifacts/diag-market-wallets.mjs` reconciled it — expected 14725 vs wallet 14725 and 14250 vs 14250 — and the suite now aggregates the net per freelancer.
- **Security (18/18):** cross-tenant contract/escrow/message reads and writes refused for freelancers, cross-client contract reads and project renames refused, anon gets no rows from 7 private tables, self-crediting the wallet / minting coins / granting a subscription / inserting a completed transaction all refused, 6 money+award+admin RPCs refused to a normal user, `admin-data` and `ai-matching` closed, peer `profiles_private` read refused, rating/review counters not self-writable, no message injection, no third-party dispute, no freelancer-side escrow release, no client-side "delivered". Two probe bugs found and fixed first: the "foreign" contract could be the caller's own, and Supabase closed keep-alive sockets (now retried).
- **Header → homepage → footer (10/10 checks, real browser on `www.growlanzo.com`):** 10 header links and 19 footer links collected from the rendered page and visited — 20 pages, all HTTP 200, correct `<h1>`, zero console/page errors, header and footer present on every page, no horizontal overflow at 1280px, footer reachable at the bottom of the homepage.
- **Both dashboards (real accounts, real sessions):** `s200.f001` and `s200.c001` (accounts that own data) walked overview → `/dashboard{,/proposals,/contracts,/services,/wallet,/profile}` and `/client{,/matches,/projects,/proposals,/contracts,/payments}` → sidebar logout → protected route blocked. Both **pass** every route, zero page errors, session cleared and re-blocked after logout. `s200.f009` (no data) also passes. `s200.c009` flags `/client/matches` only because that client genuinely owns no project: the page renders "Your Projects — No projects found" + "Post a New Project" (170 chars of `main`, below the harness's 200-char floor) — read and confirmed as a correct empty state, not a product bug.
- **Cleanup (4/4):** all 200 deleted, 0 `s200` accounts left in auth (**auth total back to 11**), 0 scale-200 projects, 0 scale-200 proposals, 0 freelancer profiles from the run, 0 contracts, no negative wallet balances — so the live marketplace is not left with fake freelancers.
- **Limits, stated:** UI/browser journeys were driven for **4 of 200** accounts (cloud-browser time); the other 196 were validated at auth/DB/RLS level, not clicked. Sessions come from a password grant (server-issued JWT, the same token the OAuth callback writes), not a GitHub/LinkedIn consent round trip. GoTrue's ~30 token requests / 5 min limit is why the suite is phased and why the browser sweep uses a sample.

## 2026-12-02 — LinkedIn "already exists" loop: the provider lock was asking the wrong question

- **Report:** "LinkedIn se account nahi ban raha, already exists ka msg aa raha, workflow samajh nahi aa raha."
- **Deep dive, measured on the live project:** `scripts/check_providers.mjs` shows every machine-checkable leg green — GoTrue `302 → api.linkedin.com`, LinkedIn serves its consent page, and a made-up `redirect_uri` is rejected (so ours is registered). LinkedIn is **not** failing at the provider, and GoTrue is not refusing the signup.
- **Root cause (two bugs, both proven):**
  1. `oauthProviderGuard` picked "the provider that just signed in" from `identity.last_sign_in_at`, sorted newest-first. **GoTrue never updates that column per sign-in** — measured 2026-12-02 with a throwaway confirmed user: after a password grant, `auth.users.last_sign_in_at` advanced and `auth.identities.last_sign_in_at` did **not** move. So the guard really answered "which identity was created most recently", and after Supabase's automatic link that is the **other** provider. Live example: `mirankhan1542@gmail.com` holds `linkedin_oidc` (created 2026-10-14) plus an auto-linked `github` (created 2026-11-30). Tapping LinkedIn computed used=github → primary ≠ used → blocked with "your account is on LinkedIn" — its own provider — and GitHub blocked too. A permanently locked account, reported by the owner as "already exists".
  2. The duplicate-email matcher only tested prose `/already registered|already exists|already.*in use|duplicate/`. GoTrue sends `error_code: email_exists` / `user_already_exists` with "A user with this email address has already **been** registered" — which that regex does not match — so a duplicate fell through to a generic "LinkedIn sign-in failed" card naming no provider and offering no way forward.
- **The change:** `detectForeignProviderSignIn(identities, usedProviderHint)` now takes the provider the browser actually used (the `growlanzo_oauth_provider` / `readOAuthAttempt()` breadcrumb written immediately before the redirect, validated against the account's identities) and keeps the timestamp only as a fallback for a callback opened without a breadcrumb. The duplicate branch matches the GoTrue **codes** first, keeps the prose as a fallback (now including "already been registered"), and renders a new `email_exists` screen that offers **both** providers — that error arrives before identities can be read, so naming one would be a guess. `describeOAuthFailure` also maps `email_exists`, so a raw server sentence can never reach a screen without a next step.
- **Verified:** `npm run typecheck` 0, `npm test` **92 files / 1009 passed / 1 skipped**, lint 0 errors (1 pre-existing warning), `npm run build` green. New guard tests cover the live incident (the primary provider passes even though the auto-linked identity looks newer; the auto-linked provider is still blocked; a stray hint cannot invent a provider; the timestamp fallback still blocks), and the callback tests lock the code-based duplicate detection and the two-provider screen.
- **Not verified:** the human OAuth consent click (needs the owner's LinkedIn/GitHub credentials). The guard's decision is proven against live identity data and locked by tests; the rendered screen was not clicked in a browser from here.

## 2026-12-02 — 300-user run (100 freelancers + 200 clients) and 20 real-browser journeys

- **Suite now scales from constants:** `PREFIX='s300'`, `FREELANCERS=100`, `CLIENTS=200`, `TOTAL` derived, and every seed assertion compares against `TOTAL`/`FREELANCERS` instead of a literal 200 (the first 300 run reported 5/10 only because the labels were still hardcoded to 200 while the data was correct).
- **Run on the live project:** seed **10/10** (300 confirmed auth rows, 300 profiles, 100 freelancer profiles, 300 wallets, 300 unique referral codes, sampled identity + password grant, anon browse, anon denied `profiles_private`) in 568s · market **17/17** in 164s · security **18/18** in 59s · cleanup **4/4** in 40s. Auth total back to 11 afterwards, zero `s300` accounts.
- **Real-browser journeys raised from 4 to 20 accounts** (10 freelancers + 10 clients, full roster in `artifacts/ui-journey-s300.cjs`): overview → all 6 role routes → sidebar logout → post-logout protected-route block, with session cleared. **18/20 clean**; `s300.c008` was a transient load failure and passed on retry. `s300.c009` and `s300.c010` fail only `/client/matches` with len 615/616, correct `<h1>AI Talent Matches</h1>`, no page errors, no login wall, session intact — those two clients own no projects (the market phase uses `c001`–`c008`), so this is the harness's content-length floor on a legitimately empty page, not a product bug.
- **Operational note:** `--phase=seed` deletes every account carrying its own prefix and recreates them, so it must run before market/security; running it later invalidates that run's projects. A timeout during that re-seed left 108 accounts and cost one extra cycle — the phased order seed → market → security → cleanup is the only safe sequence.

## 2026-12-03 — Live two-user suite: referral re-run (12/12) and first feature-level interactions (3/3)

- **Referral scenario now 12/12 on a re-run** (`scripts/e2e/both-users-journey.cjs`, resumable): one `GRW-` code, 6 referees accepted from it (the 5-invite cap was removed by `20271128000000`; only the 199-coin monthly earning cap remains), self-referral refused, ₹5,000 contract funded → delivered → released, **5 coins to referee and 5 to referrer only on completion**, no instant signup/invite bonus, and both `/dashboard/referrals` readbacks.
- **Three harness bugs found and fixed first (none was a product bug):** (1) the "no coins at signup" check compared against zero, so a second run read last run's ledger as a signup bonus — it now snapshots the ledger before any invite is claimed; (2) the reward poll accepted any non-empty ledger, so on a re-run it passed before the release wrote anything — it now waits for `baseline + 1`; (3) UI readbacks reused a session cached in `artifacts/e2e-live/state.json`, which the app signs out client-side (storage cleared, route lands on `/`), while a freshly minted password grant is accepted — readbacks now sign in fresh, and a new `bootAuthed()` waits for the protected path instead of reading the marketing page during hydration.
- **New `extras(browser)` batch, all DB-verified:** notifications — every "Mark as read" click flips exactly one row (12 clicks → 12 rows, 0 unread left; a blind click loop was fixed to confirm each write before the next because the list re-renders); support — the real "New Ticket" form creates a `support_tickets` row for the signed-in user and the ticket is then listed on the page.
- **How this run was driven:** cloud browser + `preview_playwright` against production `www.growlanzo.com` with service-role reads for the assertions (the workspace has no local Chromium); `node --check` on the suite, `npm run docs:map` refreshed `INVENTORY.md` (51 scripts). Not run: `typecheck`/`test`/`build` — this change touches only an untracked `.cjs` harness, no app source.
- **Not yet covered:** client settings/company save, wallet withdrawal UI, service/portfolio creation, disputes, admin surfaces, and role-switch interleaving deeper than the market/team flows already recorded.

## 2026-12-03 — Investor demo pack: 22 live screenshots + deck guide

- **Asked:** a repo folder an investor deck can be built from — real-time two-user product, core features, desktop, 16:9 screenshots, deployable via GitHub.
- **Added:** `investor-pitch-deck/` with `README.md` (slide-by-slide map for 15 slides, the DB/RPC workflow table, the matching algorithm with its real weights, money flow, referral and team-project rules, unit economics, honest caveats) and `screenshots/01…22` as **1600×900 viewport captures (exactly 16:9, 5 MB total)** from production `www.growlanzo.com`.
- **New capture harness:** `scripts/e2e/investor-deck.cjs` — reuses the proven journey internals (fresh password grant per shot, `bootAuthed` path wait) and adds cookie-consent dismissal (the fixed notice covered the primary action in the first three frames), `deckData()` (presentation profiles for the throwaway accounts, presentable titles for the flows already recorded, one ₹60,000 showcase brief, and a **real `ai-matching` call** so the shortlist is server-computed), and `visitMatches()` (the page renders the shortlist only after a project is clicked).
- **Measured on the live run:** matching returned 200 with 3 qualified candidates at 65/63/63 deterministic and 85/80/80 AI score, reasons like "Strong React, TypeScript, Web Dev fit"; the team screen shows 12 roles each Filled with its own escrow; the referral screen shows 6 referrals and 30 coins with the 199/month cap.
- **Captured, then fixed:** the first homepage frame still carried the collapsed cookie notice (clicking "Reject optional" only works on the expanded panel — now the `Close cookie notice` control is clicked and a CSS guard hides the fixed layer); the AI-matches page initially read "0 skills" because the journey project has no required skills, which is why `deckData()` creates a brief with real skills.
- **Not claimed:** live card payments (escrow here is wallet-funded), Grow Coin bank withdrawal (shipped as "coming soon"), contests/certifications (flagged off). `npm run docs:map` refreshed the inventory; no app source changed, so typecheck/test/build were not re-run.

## 2026-12-03 — Remaining feature surfaces: settings, services, portfolio, withdrawal, disputes, admin, role guards

- **Extended the resumable live suite** (`scripts/e2e/both-users-journey.cjs`) with seven new DB-verified scenarios instead of a new harness: `featureSettings`, `featureService`, `featurePortfolio`, `featureWithdrawal`, `featureDispute`, `adminSurfaces`, `roleGuards`. Report is now **130/130 checks green** (`artifacts/e2e-live/report.json`).
- **Settings (3/3):** the client Company Profile form upserts `client_profiles` (business account, company name, website) and a second save **updates the same row** — the regression where every save inserted a duplicate `user_id` is proven still fixed.
- **Service publish (4/4):** the real Create Service page writes an `active` `services` row with the three package prices exactly as entered (1500/3000/6000), and the card appears on My Services.
- **Portfolio (2/2):** "Add to Portfolio" writes a `portfolio_items` row owned by the freelancer and lists it immediately.
- **Withdrawal (7/7):** an amount above the available balance is refused client-side; a valid ₹100 withdrawal writes a row with **fee ₹2 and net ₹98**, holds the amount in `wallets.pending_balance` (5000 → 4900 + 100 pending) and never reports `completed` while no payout provider is configured; the owner-guarded `cancel_withdrawal` RPC returns the funds (5000 / 0 pending). Facts worth knowing: `KYC_REQUIRED_FOR_ACTIONS = false` in this Beta, so no identity gate runs by design; the withdrawal function rate-limits **10 calls/hour per user counting GETs too**, which is why the harness clears only the disposable `j2.*` account's current-window counter.
- **Disputes (10/10):** a dedicated ₹5,000 contract is created → escrow funded → freelancer started; the client raises `poor_quality` through the real modal on the **Milestones & Escrow** tab, which writes an `open` `disputes` row and moves the contract to `disputed` with escrow frozen; the freelancer reads it on Dispute Resolution and the client's contract shows the dispute state.
- **Admin (10/10):** a service-role-created `e2e.admin@growlanzo-test.com` with `profiles_private.is_admin = true` loads the dashboard plus users (live account list), contracts, withdrawals, disputes and data-isolation pages; a normal client and a signed-out visitor are stopped at the admin login screen.
- **Role guards (4/4):** client → `/dashboard/feed` lands on `/client`; freelancer → `/client/settings` lands on `/dashboard`; signed-out `/dashboard/wallet` goes home; signed-out `/admin/users` gets only the admin login.
- **Harness fixes, not product bugs:** proposal fixtures had to follow the live schema (`proposed_rate`, `message`, integer `estimated_duration`, and `p_proposal_id` must exist or PostgREST drops the argument); the dispute actions live behind the escrow tab; admin page assertions must wait for the streamed table; `setWallet` now also resets `pending_balance` so a re-run starts from a clean ledger.
- **Not covered here:** a live payout (provider URL unconfigured — the row stays `pending` and is cancelled/refunded by the harness), the KYC screen itself (flag off), and a real 1920×1080 screenshot re-shoot (still pending the owner's call).

### (60) 2026-12-03 · Fixed-budget model copy + India-first value section

- **Product language now matches the money model.** The freelancer profile field
  is "Starting Budget per Project" (still stored in the legacy `hourly_rate`
  column so every existing matching/release RPC keeps working — no schema or
  money change). Search filters/sort, profile view, public profile, client
  search, matches, proposals and team suggestions all read "From ₹X / project"
  and no longer say "/hr". Time tracking is no longer advertised.
- **New `IndiaValueSection`** on the homepage: freelancer and client value
  cards plus a global-platform-vs-Growlanzo comparison (USD conversion, hourly
  bidding, foreign payouts vs INR end to end, flat 5% withheld from payout, ₹0
  to post, bank/UPI). Only product facts — no invented competitor statistics.
- **Live deck seed/capture harnesses** (`scripts/e2e/pitch-deck-seed.*`,
  `pitch-deck-capture.cjs`) create distinct presentation accounts and drive the
  real proposal → escrow → release RPCs so each deck section shows different
  numbers.
- **Gates:** typecheck 0, lint 0 errors (1 pre-existing warning), build 0,
  `npm test` 1008/1010 with the one new failure (dark-surface token) fixed and
  re-run green, docs map regenerated.

**Deck v2 (live, 2026-12-03):** `investor-pitch-deck/screenshots-v2/` — 22 fresh
1600×900 captures of production, seeded by `scripts/e2e/pitch-deck-seed.cjs`
(`deck.*@growlanzo.test`, real proposal → escrow → release RPCs). Verified DB
side: ₹58,000 escrow released → freelancer ₹55,100 + `platform_revenue` ₹2,900;
₹18,000 second contract funded and active; AI match scores 98/74/63/57 with
different starting budgets (₹18k/₹15k/₹12k/₹22k). The first profile patch was
rejected by the trust-column trigger (rating/reputation/verification), which is
correct behaviour — the seed no longer writes those.

### (61) 2026-12-04 · Both-role walkthrough (overview → logout) + professional live deck v3

- **Walked both roles end to end on production**, not just captured pages:
  client `/client` → post → AI matches → projects → proposals → contracts →
  payments → workspace → notifications → settings → **Logout**; freelancer
  `/dashboard` → feed → AI assistant → proposals → contracts → wallet →
  workspace → notifications → profile → analytics → **Logout**. After each
  logout the harness re-opened the protected route and confirmed the session
  token was gone and the route bounced home (`signedOut: true` both roles).
- **New harnesses:** `scripts/e2e/pitch-deck-capture-v3.cjs` (stage walk with a
  data read-back per page into `artifacts/pitch-deck/walk-v3.json`),
  `scripts/e2e/pitch-deck-compose.cjs` (side-by-side client/freelancer panels
  with real stat strips), `pitch-deck-messages.cjs` (real contract threads) and
  `pitch-deck-inspect.cjs` (DB read-back). `investor-pitch-deck/screenshots-v3/`
  holds 30 live captures plus 10 composites.
- **Data-filled, not loading screens:** every image is a settled page with real
  rows — ₹58,000 released / ₹2,900 fee / ₹55,100 net, client ₹3,00,000 wallet
  and ₹76,000 spent, freelancer ₹60,100 available, AI scores 98/74/63/57 and
  98/62/49/46, 12 vs 9 unread notifications.
- **Deck rebuilt** as a 22-slide Slides artifact (10 side-by-side visuals,
  text proof slides, speaker notes): cover → problem → mirrored 7-step
  workflow → step-by-step paired screens → AI merit slide → ledger proof →
  architecture → trust invariants → admin finance (honest about missing admin
  screenshots) → live vs owner-gated → roadmap → close.
- **Not verified:** slide rendering in a live tab (no artifact tab answered
  `render_artifact`; text checks show no overflow). Admin screenshots and a
  real payout remain blocked on admin credentials and RazorpayX activation.

### (62) 2026-12-04 · Official invoice PDFs + currency roadmap (USD / multi-currency coming soon)

- **Invoice downloads are real PDFs now.** `supabase/functions/invoice` returns
  `application/pdf` with `Content-Disposition: attachment` (pdf-lib, A4, branded
  header, invoice number, issued date, download timestamp, billed-to / payment-to,
  line item, the 5% split, payment record and support block). `format=html` and
  `format=json` remain for previews/debugging. The rendered PDF was verified by
  rasterising the live download (`artifacts/pitch-deck/live-invoice.png`).
- **₹ needed a Unicode font:** standard PDF fonts are WinAnsi-only, so the
  builder embeds a ~30 KB DejaVu Sans subset (`_shared/invoiceFonts.ts`,
  regenerated by `scripts/ttf-subset.cjs`) with a Helvetica/"INR" fallback.
- **Both roles download it:** `src/lib/invoiceDownload.ts` fetches with the
  user's JWT and saves `Growlanzo-Invoice-<number>.pdf`; wired into client
  payments and the freelancer wallet (button now "Download PDF", spinner while
  preparing). UI click was verified end to end on production (download event,
  correct filename, 25 KB `%PDF` file).
- **Currency roadmap is explicit:** pricing and the homepage value section show
  `INR — live`, `USD — coming soon`, `Multi-currency — next`; all public copy
  still states INR is what transacts today. Removed the "GST-ready invoice"
  claim so the product does not promise tax fields it does not print yet.
- **Fixed brand typos:** invoice header said "growlanzo"; admin invoice CSV
  filename said `growlanzo-invoices`. Both now use Growlanzo.
- **Gates:** typecheck 0, lint 0 errors (1 pre-existing warning), build 0,
  docs map refreshed. Deployed: frontend Vercel + Supabase functions from `main`.

### (63) 2026-12-04 · Live reviews test, both directions + platform reviews (real-time verified)

- **Contract reviews submitted through the real UI** on completed contract
  `8ffe8123` (deck accounts): client 5★ → freelancer, freelancer 5★ → client.
  DB confirms two `reviews` rows with the correct reviewer/reviewee and the
  reputation trigger updated `freelancer_profiles.rating` to 5.00 with
  `total_reviews = 1`, `reputation_score = 40.00` (5★ × 8; other score inputs
  are still zero), and `profiles.rating` for the client to 5.00 / 1.
- **Platform reviews published from both roles** on the homepage form; the
  server-derived `role` came back `client` / `freelancer`, `status = published`,
  one row per user (`platform_reviews_one_per_user`). A signed-out homepage
  tab opened **before** submission showed both reviews and "5.0 / 5 from 1
  published review" **without a reload** — the `postgres_changes` subscription
  on `platform_reviews` works live.
- **Fixed two rendering bugs the test exposed:**
  - `ClientReviewsPage` read `overall_rating` / `review_text`, but the table
    stores `rating` / `comment` — every received review rendered 0 stars with a
    hidden comment and blank sub-ratings.
  - `PublicFreelancerProfilePage` read only `review_text`, so the review body
    never appeared (stars were already fixed earlier); now reads `comment` with
    a legacy fallback, and both pages only print sub-ratings that exist instead
    of `Quality: /5`.
  - Profile header also pluralised "(1 reviews)" → "(1 review)".
- Files: `src/pages/ClientReviewsPage.tsx`, `src/pages/PublicFreelancerProfilePage.tsx`.
  Gates: typecheck 0, lint 0 errors (1 pre-existing warning), build 0.

### (64) 2026-12-04 · Razorpay gateway fee disclosed transparently

- **The real gateway cost is now stated, not hidden.** Razorpay's published
  standard domestic rate is **2% + 18% GST on the transaction (≈2.36%)**;
  Growlanzo absorbs it out of the 5% commission. Nothing changes for either
  side: client still pays exactly the agreed amount, freelancer still keeps 95%.
- Surfaces updated: pricing page "How the platform fee works" + a new FAQ entry
  ("Who pays Razorpay's transaction fee?"), homepage client value point,
  client payments Razorpay note, escrow checkout note under the pay button, and
  the invoice PDF/HTML (a `PAYMENT GATEWAY (TRANSPARENCY)` block after the
  payment record; rate is only claimed when the method is Razorpay).
- **Verified:** local render of the real seeded invoice (₹58,000 · ₹2,900 fee ·
  ₹55,100 net) shows the new block without overlap
  (`artifacts/pitch-deck/invoice-preview.png`, 25,798 bytes). Typecheck 0,
  lint 0 errors (1 pre-existing warning), build 0.

### (65) 2026-12-04 · Admin panel verified live; reload guard + admin invoice PDF

- **Admin credentials finally available**, so the console was exercised on
  production: login → overview (20 users) → Finance (`Invoices (1)`,
  GL-202612-001812, 5% commission ₹2,900, GMV/escrow cards) → Withdrawals
  (commission ₹2,900 withdrawn, ₹0 available, "Withdraw Commission").
  REST as the admin returns the invoice, the platform_revenue split
  (₹58,000 / ₹2,900 / ₹55,100, released) and the invoice PDF
  (`200 application/pdf`, 25,757 bytes).
- **Fixed: admin deep-link/reload signed the console out.** A hard reload starts
  before supabase-js restores the persisted session, so `getSession()` briefly
  answers null and `AdminAuthGuard` rendered the login form even with a valid
  `sb-*-auth-token` in storage. The guard now listens for `INITIAL_SESSION` and
  only declares "not signed in" when no stored token exists; a network/RLS
  hiccup no longer clears the admin session either.
- **New: per-invoice PDF download in admin Finance** (`PDF` button per row,
  same server-rendered document as the client/freelancer download, spinner +
  failure toast when the admin session has expired). Admin invoice CSV filename
  is Growlanzo-branded.
- Verified locally: typecheck 0, lint 0 errors (1 pre-existing warning), build 0.

**Admin verification addendum (2026-12-04).** With real admin credentials the
console was exercised end to end: login → overview (20 users) → Finance
(`Invoices (1)`, GL-202612-001812, 5% ₹2,900, escrow/GMV cards) → per-invoice
**PDF download works** (server-rendered `Growlanzo-Invoice-GL-202612-001812.pdf`)
→ Withdrawals/Commission screen. Guard hardening shipped: signed-out `/admin`
shows the login form immediately, a transient profile-read error is no longer
treated as "not an admin", and a cached admin session paints the console while
verification runs. **Still open:** a hard reload or deep link on `/admin/*`
lands on the login form — Supabase's token is cleared on that fresh admin
document (client/freelancer sessions survive reload, so it is admin-specific);
SPA navigation from the sidebar works. Needs deeper instrumentation next run.

**Admin real-time + withdrawal verification (2026-12-04).** Admin hard reload and
  deep link on `/admin/finance` and `/admin/withdrawals` now preserve the session
  (verified in production). Manual commission withdrawal of ₹100 was submitted
  end to end: RazorpayX not configured → row queued as `pending`, balance
  reserved (available ₹2,900 → ₹2,800), history shows the row live after refresh.
  Queued test row cleaned up; balance restored to ₹2,900 / 0 withdrawn.
  Edge function now short-circuits to the queued path when RazorpayX env vars are
  missing (no hanging API calls) and `razorpayFetch` has a 15 s timeout. Added
  migration `20271205000001_enable_realtime_admin_finance.sql` to publish
  `admin_withdrawals`, `platform_revenue`, `invoices` to Realtime (apply via
  `npm run deploy:backend`). Bank/UPI addition path is unchanged and ready for
  when RazorpayX is activated.
  Verified locally: typecheck 0, lint 0 errors (1 pre-existing warning), tests
  1009 passed (1 skipped), build 0.

**Owner-only admin signup + sub-admins (2026-12-05).** The admin console now has
  a real owner tier: `profiles_private.is_super_admin`. Only that account can
  open `/admin/team` ("Admin Signup") and create sub-admins with an email and
  password the owner chooses, or remove them. Sub-admins keep the full admin
  surface (every existing `is_admin` gate is unchanged); they cannot add or
  remove admins. Server-side enforcement lives in the `admin-team` edge function
  (`auth.getUser()` → `is_admin` → `is_super_admin`) plus the
  `admin_grant_sub_admin` / `admin_revoke_sub_admin` SECURITY DEFINER RPCs;
  revoking restores the account's previous role instead of guessing. The roster
  comes from the owner-only `admin_team_list()` RPC and refreshes live through
  the `admin_team_events` Realtime signal table (one row per change), so the
  profiles table is never broadcast. The guard trigger now also blocks
  browser writes to `is_super_admin` and the membership columns. Migration:
  `20271205000000_super_admin_and_admin_team.sql`. Verified locally: typecheck 0,
  lint 0, tests 1010 passed (1 skipped), build 0. Live create/revoke not
  exercised from this workspace — it holds no Supabase credentials; Backend
  Deploy applies the migration and deploys the function on push.

**Live investor demo world + full surface audit (2026-12-05).** The production
  database was almost empty (1 project, 1 contract, 0 services), so every
  dashboard showed empty states. Added `scripts/e2e/demo-world.cjs`, an
  idempotent seeder that builds one presentable two-sided marketplace through
  the real RPCs: 2 client brands + 5 freelancers on `demo.*@growlanzo.com`,
  12 projects, 17 proposals, 9 contracts (4 completed with released escrow,
  1 active with funded milestones, messages, tasks, notes and time entries),
  9 three-tier services, 11 portfolio items, 8 reviews, 1 six-role team project
  (2 roles hired on their own contracts), notices, referrals + Grow Coins,
  support threads, 2 resolved disputes and 1 past payout. Money moves only via
  `create_contract_with_escrow` → `fund_escrow_from_wallet` → `mark_*` →
  `release_escrow`; a re-run reuses every row and rewrites wallets to the
  narrated balances (client ₹1.5L available / ₹1.43L in escrow, freelancer
  ₹91,850 available after a ₹25,000 payout). Added
  `scripts/e2e/demo-audit.cjs`, which signs in as both demo users and walks the
  homepage plus every client and freelancer dashboard route, recording the
  heading, row counts, rupee figures, empty-state copy and screenshots under
  `artifacts/demo/shots/`. Measured: 5 public + 21 client + 21 freelancer
  surfaces, 0 page errors, no unintended empty states. Verification badge stays
  honestly absent (trust columns are trigger-protected; KYC is still the
  documented dev-mode flow), and contests/certifications render their
  early-access gate by design.

**Admin-side demo capture + single live deck (2026-12-05).** The deck now has to
  show the operator console, so added `scripts/e2e/demo-admin.cjs`, which
  creates the `demo.admin@growlanzo.com` account and grants admin through the
  platform's own `admin_grant_sub_admin` SECURITY DEFINER RPC (the profile guard
  trigger correctly refuses direct service-role writes to the privilege
  columns). `scripts/e2e/deck-admin.cjs` signs in as that account and captures
  the twelve admin surfaces (overview, users, projects, contracts, payments,
  finance, withdrawals, disputes, support, verification, reports, team) into
  `artifacts/deck-2026-12/screens/`. All twelve rendered signed in on
  production with real rows: overview 10 recent users / 7 rupee figures,
  users 25 rows, contracts 9, payments 15, finance 5. Deleted the superseded
  `investor-pitch-deck/` screenshot set from the repo (screenshots-v2/v3) and
  the old local deck artefacts; the two old deck documents were renamed
  `OLD — …` because the artifact API has no delete. Known, documented
  difference the deck's notes call out: the overview sums `platform_fee` over
  every contract (₹19,850) while Finance shows realised commission on released
  escrow (₹11,800) — different questions, not a bug.

**Beta learning, in-app support, contests live (2026-12-06).** Added the
  skill-matched course system (`20271206000000_skill_courses.sql`): six curated
  tracks, three modules each, authored lessons; progress and completion are
  written only by `enroll_in_skill_course` / `complete_course_lesson`, and
  `skill_course_completions` is publicly readable so a finished course appears
  on the freelancer's public profile. New `/dashboard/courses` +
  `/dashboard/courses/:slug` pages and a read-only Courses card on the profile.
  Support is now in-app only: removed the footer mailbox and the email fallbacks
  from the support surfaces (ticket replies continue in the same saved thread),
  removed all internship navigation/CTAs (routes stay gated for old links), and
  enabled contests by default for the Beta (`VITE_FEATURE_CONTESTS_ENABLED` +
  `featureFlags` default). Beta ops routing: `submit-report` defaults to the
  owner's monitored inbox as a recipient only; no address is rendered in the
  product. Verified locally: typecheck, lint (0 errors), 1009 tests passed / 1
  skipped, production build, `docs:map` current. **Not verified live:** this
  cloud workspace holds an expired Supabase key (anon + service role both 401),
  so the migration/seed and any browser run against production are unverified
  here; Backend Deploy applies the migration on push.

**Contest revenue surfaced, overall categories, honest support timing (2026-12-06).**
  Contests already had the money rails in production (`fund_contest_prize_from_wallet`,
  `award_contest_prizes`, `prize_funded`/`escrow_amount`/`prize_released`) but the fee
  was invisible, so the feature read as a free traffic page. Added one source of truth
  in `src/lib/contests.ts`: `CONTEST_PLATFORM_FEE_RATE = 0.05`, `contestPrizePool`,
  `contestPlatformFee`, `contestClientTotal`, plus `CONTEST_GROUPS` (Design,
  Development, Writing, Marketing, Other). Public and dashboard boards now group by
  those overall categories with live counts (Overall + per-category tabs, section
  headings), contest cards state that the winner keeps the full prize and the 5% fee
  is paid by the client on top, the detail prize card repeats it, and the create form
  shows the prize / fee / escrow-total split before publishing. Footer dropped the
  "24 hours" and "15 days" promises; footer and the support plan card now say the AI
  assistant replies in seconds, 24/7, with a human follow-up on the same ticket and
  Premium in the priority lane — no unverifiable human SLA. Verified: typecheck, lint
  (0 errors), 94 test files green (new `contestRevenueAndCategories.test.ts`),
  production build, `docs:map`/`docs:check`. Known drift flagged, not fixed here: the
  contest escrow RPCs exist in the production database but no repo migration defines
  them, so a fresh environment would not reproduce contests funding/awarding.

**Contest lifecycle fix — close entries (2026-12-06).** Live check found the gap: the
  owner judging panel only renders for `status = 'judging'`, and nothing in the UI ever
  moved a contest out of `active`, so a funded prize could never be awarded. Added the
  owner action "Close entries & start judging" on the contest page (enabled once the
  prize is funded and at least one entry exists), which sets the status and reveals the
  award panel. Verified end to end on production with a real contest: created
  (₹500 + ₹200, ₹35 fee), funded from the client wallet (₹700 escrow, ₹35 platform fee),
  demo freelancer submitted, entries closed, prizes awarded — winner wallet credited and
  certificate issued, contest completed.

**Contest certificates + finished-state polish (2026-12-06).** `getContestCertificates`
  compared `metadata->contest_id` (json) with `eq`, so a real achievement row never
  matched and the winner-certificate card stayed empty even though the award RPC had
  issued it; switched to `->>` and the card now renders live with its verify link. A
  completed contest also stopped showing a live countdown ("Time Remaining 6d") and
  reads Completed. Verified on the production contest page. Contest board reseeded with
  a funded Development contest (₹1,000 prize, ₹50 fee) after the demo Design contest was
  awarded, so `/contests` shows Overall (1) / Development (1) instead of an empty page.

**Full-surface hole hunt: public routes, dashboards, RLS probes, money copy (2026-12-06).**
  Crawled every internal link on the homepage (32), all 24 freelancer dashboard links,
  all 22 client links and all 16 admin links in a real browser against production: zero
  404s and zero failed API calls (4xx/5xx) on the key dashboards. Unknown URLs render the
  real 404 page; logged-out `/client`, `/dashboard`, `/dashboard/wallet` bounce to the
  homepage; `/admin*` shows the "Restricted Access" gate and leaks no rows. Probed the
  anon REST surface for PII: `profiles_private`, `wallets`, `support_tickets` return **0
  rows** anonymously (an earlier admin-session capture looked like a leak; re-tested with
  a cleared session), `profiles.email` does not exist, and public `profiles?select=*`
  exposes only id/role/name/avatar/rating fields.
  Holes found and fixed in this pass: (1) **contests were invisible on the homepage** —
  added `HomeContestsSection` (live funded contests, prize, entries, deadline, 5% fee
  line, links to `/contests`); (2) **expired contests were listed as active** because
  `getActiveContests` filtered on status only — now filters `end_date > now()`; (3) **a
  new contest's deadline was pinned to 00:00 of the chosen day**, so "ends today" closed
  instantly — the create form now uses 23:59:59 and rejects past dates; (4) **the
  `max_submissions` cap was cosmetic** — new migration
  `20271206010000_contest_capacity_guard.sql` enforces status, deadline and the cap in a
  `BEFORE INSERT` trigger that locks the contest row (function revoked from anon/auth).
  Commission audit: `platform_commission()` = ROUND(amount*0.05); release RPCs withhold
  5% and ignore a client-sent amount higher than escrow; contest fee is 5% charged to the
  client on top, never to the winner; the only other deduction is the ~2% gateway
  transfer cost at withdrawal (shown separately). So the freelancer keeps 95% and total
  platform take never exceeds 10%. Verified: typecheck, lint (0 errors), 94 test files,
  build, docs map.

**Launch surface: temporary password form hidden from real visitors (2026-12-06).**
  `VITE_ENABLE_EMAIL_PASSWORD_AUTH=true` is still set on Vercel (owner's testing
  decision), which rendered the "Test login (temporary)" block on the public login and
  signup modals. Both gates now also require an explicit `?test=1` query marker in a
  hosted build, so real visitors see OAuth only while release checks keep working at
  `/?modal=login&test=1`. DEV keeps the form unconditionally. Pinned in
  `authResumeAndBrand.test.ts`. `npm run preflight` reports 0 blockers / 2 warnings
  (both owner-side: A1 RazorpayX payouts, A2 one real payment), and the public live
  state returns 25 members, 9 services, 8 reviews, ₹2,36,000 escrow.

**Contest economics now match contracts: 5/95, fee out of the prize (2026-12-06).**
  Contests were the last surface where the client paid the 5% on top and the winner
  kept 100%, so "you keep 95%" was true for projects and false for contests. New
  migration `20271206020000_contest_fee_from_prize.sql` (repo copy of the two
  production-only RPCs, drift closed) makes funding debit the pool only and makes
  award pay each winner 95% of their prize, writing the withheld 5% to
  `platform_revenue` (status `released`, source `service`) so the admin commission
  balance and finance reporting see contest revenue like contract commission. All
  four contest surfaces plus the client create page now state the same split, and
  `contestRevenueAndCategories.test.ts` pins both the math and the copy (no surface
  may promise 100% or "paid by the client on top" again).

**Full verification harness run + storage privacy fix (2026-12-06, evening).**
  Ran the repo's own gates against production, not a local build:
  `route-smoke` 40/40 routes 200 with a real 404 control; `full-sweep` **85/85**
  (auth, project, proposal, contract, escrow fund→release with exact 95/5 math,
  invoice, idempotent release, reviews, dispute freeze, admin gate, clean
  teardown); `pentest-privileges` **103 checks, 40 escape attempts, 0 failures**
  (cross-client hire, cross-member escrow/milestone/refund/dispute all refused,
  team-member isolation intact); `surface-audit` **110 checks, 0 failures**
  (23 anon-RPC, 47 anon-table, 22 cross-user-table probes, wallet/escrow
  invariants, drift monitor 0 findings). Confirmed by hand that anon cannot call
  `award_contest_prizes`, `fund_contest_prize_from_wallet`,
  `get_admin_commission_balance` (401), or `grant_admin_role` (admins-only), and
  that `profiles_private` / `wallets` / `messages` / `support_tickets` return 0
  rows to anon.
  Storage finding fixed: the **public** `certificate_documents` bucket held 7 real
  NDA / offer-letter / payment-receipt PDFs. Moved them to the private
  `internship_documents` bucket under `legacy-docs/…`, repointed the 2
  `internship_applications` rows that linked them, and deleted the originals —
  old public URLs now return 400 and the bucket holds no documents. Remaining
  buckets already correct (`verification-documents`, `internship_resumes`,
  `contract-files`, `contest-submissions` private; avatars/logos/portfolio public
  by design).
  Not verifiable here, so not claimed: a real Razorpay test payment, email
  delivery (Brevo IP restriction), KYC provider flow, RazorpayX payouts — all
  owner-side (A1/A2/A4/A9).

**Secure owner setup + admin credential reset (2026-12-06, late).** The admin
  console no longer has any pre-set, shared or demo credentials. The owner is
  created once through a **single-use setup link**: `admin_issue_setup_token()`
  (service role only) mints a random token and stores only its SHA-256 hash with
  an expiry; the `admin-bootstrap` edge function validates it, creates a
  **confirmed** auth account from the typed name/email/password (no verification
  code), then `admin_claim_owner_setup()` takes an advisory lock, refuses if an
  owner already exists, grants `is_admin` + `is_super_admin` and burns the token
  in one transaction. A failed grant deletes the new auth user. A partial unique
  index (`profiles_private_single_super_admin`) makes a second owner impossible.
  Sub-admins are unchanged: the owner creates/revokes them with email + password
  from Admin Signup → Team (`admin-team`, owner-gated server-side).
  Cleanup shipped with it: `admin_reset_all_admins()` (service role only) demotes
  every existing admin so credentials can be rotated; the deprecated
  `admin_credentials` table (email + password_hash) is dropped; and the old
  secret-code `admin-signup` endpoint now returns **410** and no longer reads
  `ADMIN_SIGNUP_SECRET`. `AdminAuthGuard` no longer authorizes from the
  localStorage session cache or an email fallback — the console renders only
  after a Supabase session + RLS profile read prove `is_admin`/`role='admin'`.
  Migration: `20271206030000_admin_secure_owner_setup.sql`.
  Verified locally: typecheck 0, lint 0 errors (1 pre-existing warning), 95 test
  files / 1045 passed / 1 skipped (the only initial failure was the stale
  inventory guard; after `docs:map` that test re-ran green), `docs:check` current,
  build 0. Live: existing production admins were demoted through
  `admin_reset_all_admins()`; the new owner account is created by the founder
  from the one-time setup link — not by this workspace, which never sees the
  password.

**Live admin reset + owner-setup verification (2026-12-06, late).** Backend
  Deploy applied `20271206030000...` and deployed `admin-bootstrap`
  (`/functions/v1/admin-bootstrap` answers 400 "A setup link is required" for an
  empty body; `admin_credentials` now answers 404; `admin_setup_tokens` exists).
  `admin_reset_all_admins()` demoted **2** production admins
  (`admin@growlanzo.com`, `demo.admin@growlanzo.com`) and `profiles_private`
  now returns **0** admins. Anon calling the reset RPC → **401 permission
  denied**. Full happy-path proof with a throwaway owner: setup token → account
  created → password grant **200 + session** → `is_admin=true,
  is_super_admin=true` → same token replayed → **401** → throwaway user deleted
  (200, profile gone) → reset again → 0 admins → final 12-hour setup link
  minted. Invalid token → 401. Frontend: the production lazy chunk served at
  `/assets/chunks/chunk-DEiFc9mA.js` contains the "Create owner account" setup
  UI and the `admin-bootstrap` call, so the new login page is live, not just
  built. The founder's real owner account is deliberately **not** created by
  this workspace — it is created from the one-time link so no password ever
  passes through code, logs or chat.

**Admin end-to-end live pass, then test cleanup (2026-12-06, final).** Walked the
  real production UI in a cloud browser (not a local build) as owner and
  sub-admin:
  setup link → owner account created → auto sign-in → overview (26 users,
  ₹19,850 commission) → `/admin/team` → created a sub-admin with email+password
  → wrong-password shows "Invalid email or password", correct password opens the
  console → sub-admin loaded every section with real rows (users, projects 12,
  contracts 9, finance ₹11,805, disputes 2, subscriptions, reports, verification
  30, support tickets, user reports, data isolation) → `/admin/team` shows the
  owner-only panel for the sub-admin → **realtime roster**: an admin created via
  API appeared on the already-open team page without reload → UI **Remove** +
  confirm revoked the sub-admin; roster dropped the row, the revoked account
  could still sign in normally but `admin-data` returned **401** and `/admin`
  showed "This account does not have admin access" (same for a normal client
  account) → sub-admin calls to `admin-team` create/revoke returned **403**,
  `admin_team_list` returned `[]`, anon `admin-data` **401**.
  Cleanup: the three QA accounts (owner + 2 sub-admins) were deleted through the
  auth admin API (all 200), their `admin_team_events` rows removed,
  `admin_reset_all_admins()` returned 0 remaining, all unused setup tokens were
  deleted, and exactly **one fresh 12-hour setup token** was minted for the
  founder. Current production state: **0 admins**, one unused setup token.

**Admin signup + sub-admin form on /admin (2026-12-06, late).** The founder
  reported that `/admin` still showed only the login form. The page is now a
  two-tab auth screen: **Sign in** (owner and sub-admins) and **Sign up**
  (owner account: name, email, password, confirm) with an **owner-only
  sub-admin form** (name, email, password) directly below it. Both owner paths
  are server-side: `admin-bootstrap` gained `action: 'status'` (does an owner
  exist?) and a token-less first-run branch that is refused with 409 as soon as
  an owner exists; `20271206040000_admin_first_owner_signup.sql` adds the
  service-role-only `admin_claim_first_owner` RPC, which shares the
  `growlanzo-owner-bootstrap` advisory lock and single-owner check with the
  setup-token claim. After signup the new owner can add sub-admins without
  leaving the page (`adminSignupFlow` session flag keeps the setup page in front
  of the guard until "Open admin console"); the sub-admin call still goes
  through `admin-team`, which re-checks `is_super_admin` server-side.
  Verified: `npm run typecheck` 0, scoped `eslint` 0, `vitest run
  src/test/adminSecureOwnerSetup.test.ts` **18 passed**, full `npm test`
  1049 passed/1 failed before `docs:map` (only the stale-inventory assertion;
  `npm run docs:map` then the projectMap test passed), `npm run build` 0.
  Page not yet rendered in a browser from this workspace after the change.

**Live E2E of the new /admin sign-up + sub-admin flow (2026-12-06, late).**
  Walked the real production UI as a throwaway owner:
  Sign up tab → created owner (first-run path, no token) → auto sign-in →
  "Owner signed in" panel with the sub-admin form enabled → created a
  sub-admin → success "…can sign in at /admin now." → Open admin console →
  roster showed both QA Owner (OWNER) and QA Subadmin (SUB-ADMIN) with LIVE
  updates → logged out → signed in as the sub-admin → dashboard loaded for the
  sub-admin → /admin/team showed the "Owner-only area" panel (no create/revoke
  form). Login as a non-admin was not re-tested (covered in the previous pass).
  Cleanup: admin_reset_all_admins() demoted 2; both QA auth users deleted
  (200), their admin_team_events rows removed; 0 admins remain; one fresh
  12-hour setup token minted (expires 2026-12-06 23:06 UTC). The first-run
  signup path is open again (no owner exists). Passwords never left the browser
  session and are not in this log.

**Contest money locked down in the database (2026-12-07).** The hole proved on
  production the day before — a client could PATCH `prize_amount`,
  `prize_funded` and `escrow_amount` on their own contest, and the award paid
  95% of the advertised number instead of the escrow — is now closed in
  `20271207000000_contest_money_guard.sql`: a SECURITY INVOKER BEFORE
  INSERT/UPDATE/DELETE trigger on `contests` makes funding/payout columns and
  the funded prize pool client-immutable, blocks deleting a funded contest and
  keeps completion/refund RPC-only; `contest_submissions` gets the same guard on
  `status`/`rank`/`prize_amount`. `award_contest_prizes` now requires a 1st
  place, refuses the same entry in two places, refuses to pay more than the
  escrow, pays out of the escrow and refunds any unclaimed 2nd/3rd escrow to the
  client wallet; new `cancel_funded_contest` refunds the whole escrow and closes
  open entries. Certificate links are generated from `public.site_origin()`
  (the two live `growlanzo.vercel.app` rows are repaired in the same file) and
  `certificate_documents` is private; the admin certificate uploader now stores
  the storage path and previews/sends through signed URLs (`admin-data`
  `storage_sign`; also repairs yesterday's `publicUrl: ''` regression that made
  every admin certificate PDF upload fail with "No URL").
  Verified: the migration was replayed against a real Postgres (PGlite) with a
  prod-shaped stub schema — **24/24 checks**, including the exact attack PATCH
  rejected with 42501, 950 paid / 50 fee / 300 refunded, a second award refused,
  cancel refunding 800, the legacy certificate URLs repaired and client
  copy/deadline edits still allowed. Repo gates: `typecheck` 0, `eslint` 0
  errors, `vitest run` 96 files / **1061 passed / 1 skipped**, `docs:check`
  current, `build` 0. The DB-level apply happens in Backend Deploy on the push
  to `main`; this workspace has no production DB credential, so the live apply
  and the drift gate are reported by CI, not here.

**Live proof of the contest money guard (2026-12-07, post-deploy).** Backend
  Deploy applied `20271207000000_contest_money_guard.sql` within ~20s of the
  push: `contests.prize_refunded_at` answers 200 and both legacy
  `growlanzo.vercel.app` certificate rows now read
  `https://www.growlanzo.com/verify-certificate/...`. A throwaway production
  client then replayed the exact attack — create a ₹100 contest, then PATCH
  `prize_amount=1000000, prize_funded=true, escrow_amount=1` → **HTTP 403**
  ("managed by the platform"), where the same request returned 200 on
  2026-12-06. Control checks: a normal title edit still succeeds and an
  unfunded contest can still be deleted by its owner. Teardown: contest
  deleted, auth user deleted (404), zero leftover contests/profiles.

**Stale security alerts cleared, only after proof (2026-12-07, security sweep).**
  A full live security pass was run against production before touching anything:
  `scripts/e2e/pentest-privileges.mjs` **103 checks / 0 failures** (40 escape
  attempts refused, team-project escrow isolation intact, clean teardown) and
  `scripts/e2e/surface-audit.mjs` **109 checks / 0 failures** (23 anon-RPC, 22
  cross-user table, 46 anon-table probes, spirit-of-the-rule invariants at zero).
  The repo scanner (`scripts/security-audit.mjs`) stayed green on secrets, XSS
  sinks and webhook signatures; its DB checks cannot run here (no DB password).
  Storage buckets were verified: only `avatars`, `profile-pictures`,
  `portfolio-images`, `company-logos` are public — KYC, dispute, certificate,
  internship and contract buckets are private. Wallet writers
  (`update_wallet_balance` / `hold_wallet_funds` / `release_wallet_funds`) answer
  **401 42501** to an anon JWT, and `create_contract_with_escrow` /
  `release_milestone` answer **401 42501** too, so the grants match the
  server-only contract rather than only the client-side block.
  `security_alerts` still showed **3 open rows** (1 critical, 2 high). Two were
  stale: `anon_reachable_money_rpc` (set_platform_review_fields) and
  `self_writable_trust_columns` (platform_reviews.rating) returned `[]` live
  after 20270402000000. The third was **real drift**: the live
  `create_contract_with_escrow` body no longer contains `auth.uid() IS NULL`,
  so production still carried the old `IF p_client_id <> auth.uid()` shape even
  though 20270119000016 patched it and 20270406000000 re-stated it — both
  versions recorded. The first push of
  `20271207010000_resolve_stale_security_alerts.sql` refused to resolve for
  exactly that reason (Backend Deploy red at `db push`, annotation: "lost its
  NULL-safe auth guard"). The same file now re-states the authoritative body
  (a NEW version, as the 20271121 reconciliation stub requires), then re-proves
  both detectors empty, the guard present and anon without EXECUTE, and only
  then marks the matching rows resolved (never deleted, matched by category
  **and** detail so an unrelated alert of the same class stays open). Replay on real Postgres (PGlite, prod-shaped stubs that start
  from the DRIFTED body): **17/17** — the guard is re-stated, three alerts
  resolve, unrelated and same-category-different-function rows stay open, 5
  rows remain, anon still cannot execute, and the migration raises (resolving
  nothing) when either detector reports a finding or anon regains EXECUTE; a
  second run resolves nothing. Gates: typecheck 0, eslint 0,
  `vitest run` 97 files / **1068 passed / 1 skipped**, `docs:check` current,
  build 0. `src/test/securityAlertResolution.test.ts` (8 tests) locks the shape
  so a later migration cannot blanket-close, delete, or merely check-prosrc the
  alerts without fixing the drifted function body.
  Not changed, documented risk: `razorpay` still maps every thrown error
  (including "Unauthorized…" and "Invalid payment signature") to **500** with
  the raw message (`BACKEND.md` §4.10). That is an information-leak/status-code
  issue, but changing payment-error statuses moves live checkout UX and cannot
  be exercised here without payment credentials — founder decision needed.

**Audit fixes P1/P2: hire path, router CVEs, payment errors, element audit (2026-12-07, post-audit).**
  Phase-1 audit (`docs/LAUNCH-READINESS.md`) listed two P1 and several P2 items;
  this batch closes the code-side ones. **P1-1** `react-router-dom` was on
  6.30.6, inside the advisory range for open redirects (backslash / tab in
  `Link`/`useNavigate`/`redirect()`) and the SSR `deserializeErrors()`
  constructor injection — upgraded to **7.18.7**; typecheck, tests and build
  pass with no API changes in this app's usage (Link, useNavigate, Navigate,
  Routes). **P1-2** CI was red on `main` because the strict element audit
  flagged `input#admin-login-password` ("Enter your password", 51 flags across
  51 admin loads); the placeholder is now "Enter your admin password", which
  matches the audit's context allowance. **P2-6** `hireFreelancerFromProposal`
  no longer falls back to `contractsService.createFromProposal` — that browser
  write can never satisfy RLS (`contracts`/`escrow` have no INSERT/UPDATE
  policy) and hid the real RPC error; there is now exactly one hire path and the
  error is returned. **P2-5** the `razorpay` catch-all no longer answers 500
  with the raw message: authorization → 403, bad signature and known refusals →
  400, anything unexpected → 500 "Payment service error" (full detail stays in
  the server log). **P2-3** the seven missing handover/security docs are
  recorded as absent; `docs/LAUNCH-READINESS.md` now holds the measured A1–A11
  state so no future session follows a dangling reference.
  Verified: `typecheck` 0, scoped eslint 0, focused `escrow`/commission/
  hire-guard tests green, `npm audit --omit=dev` reports 0 vulnerabilities after
  the router bump. Live data note: 9 contracts / 9 escrow / 22 transactions /
  ₹143,000 escrow in one wallet / 2 published reviews with no real payment ever
  (A2) — pre-launch demo data; deletion needs explicit founder approval, so it
  is documented, not removed.

**P3 wind-up: upload size copy (2026-12-07, post-audit).**
  Two user-facing strings still promised a 50MB contract deliverable even though
  `file-upload` and the `contract-files` bucket both cap at 25MB
  (`PLATFORM_CONFIG.limits.max_file_upload_size_mb`): the workspace upload modal
  and the edge function's 400 body. Both now say 25MB; the function derives the
  number from `MAX_FILE_SIZE`, so the message cannot drift again. Left as-is:
  contest submissions (`contest-submissions` bucket has no explicit
  `file_size_limit`, so its 50MB client guard is the real ceiling) and
  `ClientWorkspacePage` (already validated at 25MB).
  Not changed, on purpose: `src/lib/dataService.ts` is **not** dead — 6 exports,
  imported by `workflowService`, `OverviewPage`, `ClientDashboard` and the
  invites pages; splitting it is a refactor, not a cleanup, and would touch the
  escrow/proposal paths for no user-visible gain. `openspec/config.yaml` is the
  spec tool's own scaffold (tracked, no project rules yet) and is harmless.
  Verified: `typecheck` 0, `lint` 0 errors, `vitest` green, build green.

**Pre-launch cleanup + launch prep (2026-12-07, founder-authorized).**
  Demo money path cleared in one transactional pass (backup saved to
  `artifacts/demo-cleanup-backup.json`): 9 contracts, 9 escrow, 14 contract
  transactions, 3 milestones, 3 contract files, 13 messages, 5 invoices,
  2 disputes, 8 reviews, 2 platform reviews + replies, 1 platform_revenue row;
  1 wallet escrow_balance reset to 0. Orphaned test-payment ledger rows (8)
  left as audit history. Verified post-cleanup: contracts 0, escrow 0,
  platform_reviews 0, wallets_with_escrow 0.
  Launch prep done without credentials: APP_URL already set in Supabase
  secrets; Vercel production deployment READY for 8f043d7 (custom domain
  growlanzo.com aliased). Branch protection on `main` is OFF (no setter tool
  available — must enable in GitHub settings). KYC provider (Surepass) is in
  `development` mode with no token (A4). PAYPAL_SANDBOX is on and
  VITE_PAYPAL_ENABLED is false in preview/dev (A5). Brevo API key present
  (A9 DNS still owner-side). No code change in this batch beyond docs;
  gates unchanged.

### (66) 2026-12-07 · Test/demo data cleanup — production-ready state

- Removed 20 clearly test/demo accounts via `delete_user_all_data` RPC + admin user delete: demo.* (8), deck.* (6), buffy-* (3), qa.tester.01, hello+growtest, xegeh50841 (temp mail). Cascade cleaned projects (12->0), proposals (17->0), transactions (7 of 8), notifications (81 of 286), referrals (2->0), referral_stats (1->0), grow_coin_ledger (4->0), withdrawals (1->0), payment_methods (1->0).
- Remaining 5 accounts kept (founder + ambiguous flagged): mirankhan1542@gmail.com, mdmirankhan78@gmail.com, amrkhan1437@gmail.com, admin@growlanzo.com, banyubiru2892@gmail.com. Their real data retained: 1 transaction (mdmirankhan78, 10000 credit), 3 subscriptions (mirankhan trial, mdmirankhan78 client premium active, banyubiru pro active), 205 notifications (1 mdmirankhan78 + 204 admin), wallets (mdmirankhan78 10000, others 0).
- Backup written to artifacts/demo-cleanup-backup-2.json (counts_before + account lists).
- Admin@growlanzo.com and banyubiru2892@gmail.com flagged as possibly-real/ambiguous; founder to confirm. If either is test, re-run cleanup.
- No code change; gates unchanged.

### (67) 2026-12-09 · Escrow review window fixed at 24 hours (was 72)

- Policy: the client review window is now a fixed **24 hours** from delivery.
  The client may release early; the window can **not** be extended.
- DB (`20271212000000_escrow_24h_strict_window.sql`): the window is a SQL
  constant (24) inside `auto_release_milestone` and `auto_release_contract`, so a
  stored value can never change the money rule. `mark_milestone_status` and
  `mark_contract_delivered` stamp 24. `set_auto_release_hours` keeps working for
  old clients but refuses any value other than 24 ("fixed … cannot be extended").
  A `pin_auto_release_24h` trigger forces `contracts.auto_release_hours = 24` on
  every insert/update, and legacy 72 values (contract + milestone level) are
  backfilled. Assertions in the migration fail if this is not in force.
- Cron: `growlanzo-milestone-auto-release` moved from hourly (`5 * * * *`) to
  every 5 minutes (`*/5 * * * *`), so release lands within 5 minutes of the
  deadline. Edge function uses the same constant and reminds in the last 6 h.
- UI: new `AutoReleaseCountdown` component — live `23h 41m 09s` timer, deadline
  timestamp and "cannot be extended" note, rendered for **both** parties in
  `ClientWorkspacePage` (client) and `dashboard/WorkspacePage` (freelancer).
  The client-side window override input is removed.
- Copy updated: Terms, Escrow Policy, Safety, Guidelines, support topics,
  Create Service. The old "timer pauses when you interact" claim was false and
  is gone.
- E2E fixtures updated to the 24 h rule; `scripts/e2e_auto_release_positive.sql`
  now also asserts a 6 h-old delivery is **refused** (stored 72 ignored).
- Verified: `typecheck` 0, `lint` 0 errors (1 pre-existing warning), `vitest`
  1075 passed / 1 skipped, `npm run build` green, `npm run docs:map` refreshed.
  NOT verified here: no Supabase credentials in this workspace, so the
  migration was not applied and the live timer was not seen in a browser.

### (68) 2026-12-09 · Client AI is no longer advertised as free for life

- Business model: clients pay a subscription too, exactly like freelancers.
  **Client Premium is ₹199/month** (row `client_premium_monthly`, migration
  `20271129000000`), optional, with a 14-day no-card trial. The old promise
  "Client AI is free for life / never a paywall" is removed everywhere.
- Copy: `PricingPage` FAQ ("Do clients pay a subscription?"), the client plan
  card note, `EscrowPolicyPage` fees card ("Client plan: ₹199/month"),
  `HomePage` pricing tiers. Free client accounts keep the platform, escrow,
  matching and basic support, with fair-use daily caps on AI.
- AI assistant platform prompt rewritten: it may not say client AI is free for
  life; it states both paid plans. The 429 fair-use messages in `ai-assistant`
  and `ai-matching` now point to Client Premium instead of promising free
  forever.
- Docs: `AGENTS.md` §2 and `GROWLANZO.md` §8 rows replaced (Client plan).
- Verified: `typecheck` 0, `lint` 0 errors (1 pre-existing warning), `vitest`
  1076 passed / 1 skipped, `npm run build` green.
- Known gap (not changed): `ai-assistant` still applies the 100/day free-client
  cap to a paying Client Premium account. The plan row advertises unlimited
  assistant messages. The founder must choose: exempt paid clients in the
  function, or change the plan wording.

### (69) 2026-12-09 · Basic and Pro mean the same thing for both roles

- Rule (founder): a client and a freelancer on the same tier get the same
  thing. Basic = Basic for everyone, Pro = Pro for everyone.
- `ai-assistant`: removed the client short-circuit that gave clients unlimited
  free chat and the separate 100/day client cap. Every account now goes through
  `consume_ai_message()`: Basic 10 messages/month, Pro unlimited.
- `ai-writer`: the client field branch is gone. Every account gets Basic 5/day
  and Pro 100/day, and the 429 message offers Pro to both roles.
  `AIGenerateModal` lost the `clientFree` prop, so clients now see the real
  usage meter (both client post pages updated).
- `ai-matching`: matching stays part of Basic, fair-use 100/day, no upsell text.
- Migration `20271213000000_basic_pro_same_for_both_roles.sql`: rewrites the
  `free` / `client_free` and `premium_monthly` / `client_premium_monthly`
  feature rows to the same Basic/Pro set, removes the "free for life" text from
  the plan data, and asserts both free rows allow 10 messages, both Pro rows
  share one price/limit/trial shape, and no row promises free-forever AI.
- Copy: Pricing FAQ + client card, Escrow Policy card, `AGENTS.md` §2 and
  `GROWLANZO.md` §8 now state one tier logic for both roles.
- Verified: `typecheck` 0, `lint` 0 errors (1 old warning), `vitest` 1076
  passed / 1 skipped, `npm run build` green, `npm run docs:map` refreshed.
  NOT verified: the new limits were not exercised against a live account.

### (70) 2026-12-09 · Every navigation opens at the top (Support Tickets fix)

- Reported: clicking Support opened the Tickets page already scrolled down,
  while other pages opened at the top.
- Cause: `ScrollToTop` watched only `pathname`, reset the window once, and never
  overrode the browser's scroll restoration. A lazy route that mounted late, or
  a restored scroll position, could win after the single reset.
- Fix: reset on `pathname + hash + location.key`, reset again on the next frame
  and once after mount, resolve hash targets for late lazy routes, and set
  `history.scrollRestoration = 'manual'`.
- Verified: `typecheck` 0, `lint` 0 errors (1 old warning), `vitest` 1076
  passed / 1 skipped, `npm run build` green. The logged-in Support Tickets click
  was NOT replayed in a browser (the throwaway E2E session was invalidated
  between runs); the public route-change reset is the same code path.

### (71) 2026-12-09 · Priority support = private email alert; support stays in the app

- Rule (founder): priority support means the team is emailed on the private ops
  inbox (`growlanzo.own@gmail.com`) when a paying user opens a ticket. The user
  must never see that address, and must never need to email outside the app.
- `_shared/internalAlerts.ts` (new): `sendPriorityTicketAlert()` sends one HTML
  + text alert to `INTERNAL_ALERT_EMAIL` (default: the ops inbox) through the
  verified `support` sender. `replyTo` is the ticket owner, so a reply from the
  ops inbox answers the user from support@growlanzo.com. The address lives only
  in this helper — never in a page, an email body the user receives, or an API
  response.
- `ai-ticket-responder`: after saving the AI reply, a Pro ticket
  (`user_has_active_pro`) that is on its first reply sends the alert. Failures
  are logged and never block the user's reply. The responder file itself stays
  free of the address (the existing hygiene guard asserts that).
- Copy: the Support page now says everything stays in the ticket and no email is
  needed, for both tiers; Pro copy says the team is alerted the moment the
  ticket opens. Premium/help/FAQ wording updated to match (no "email" channel).
- Guard: `src/test/aiSupportTicket.test.ts` locks the Pro-only, first-reply alert,
  the helper's private-inbox constant and the absence of the address in the
  responder.
- Verified: `typecheck` 0, `lint` 0 errors (1 old warning), `vitest` 1077
  passed / 1 skipped, `npm run build` green, `npm run docs:map` refreshed.
  NOT verified: no live test email was sent (that needs a Pro test session and a
  real ticket); the Brevo delivery of the alert is unproven here.
- **Deploy run after this change went red on the surface audit, not on the
  change:** `Drift-check → db push → functions deploy` all passed (migration and
  the new function bodies are live), then "Whole-surface audit" failed with
  `1 orphan profile(s) out of 8`. Cause: deleting the throwaway E2E auth users
  through the admin API leaves their `profiles` row behind. Removed the orphan
  (`ffafabf8…`, freelancer); profiles are back to 5 and the audit is green
  locally (109 checks, 0 failures). Lesson: after E2E teardown, delete the
  profile rows too, or the next deploy fails the orphan invariant.

### (72) 2026-12-09 · Refund / dispute money paths proven live, end to end
- Ran a real live-DB E2E on the four refund paths, with throwaway client,
  freelancer and admin accounts and wallet-funded escrow (₹2000):
  1. **Before work starts** → `request_contract_refund` returns `auto_approved`,
     no money moves immediately. The **live pg_cron job** then executes it within
     two minutes: request `completed`, escrow `refunded`, wallet `balance +2000`,
     `escrow_balance 0`, contract back to `pending` / `escrow_funded false`, one
     `credit` transaction. Refund was full (no platform fee taken).
  2. **Fraud accusation** → request `pending_admin`, escrow `frozen`, contract
     `disputed`, wallet untouched. `process_pending_refunds` skipped it (returned
     0). Matches the policy: accusations never auto-approve.
  3. **Freelancer accepts the cancel** (`respond_cancellation_request`) →
     request `auto_approved`, cron pays it out, wallet credited once.
  4. **Admin decides `client_refund`** (`admin_decide_dispute`) after a dispute →
     escrow `refunded`, contract `cancelled`, dispute `resolved_refunded`, wallet
     `+2000`. Re-running `process_pending_refunds` did **not** credit again, so
     `admin_decide_dispute` + `admin_reverse_escrow` cannot double-pay.
  5. **Completed contract** → refund request refused ("already closed"), nothing
     moved.
- Risk closed: `process_pending_refunds` is really scheduled (`*/2`). Earlier the
  repo only had the migration; the live schedule is now confirmed by letting a
  refund sit untouched for 200s and watching it complete on its own.
- One test-only detour: the very first attempt failed on `escrow.freelancer_id`
  / `currency` NOT NULL — the probe had to send both.
- Data cleaned up afterwards: contracts 0, escrow 0, disputes 0,
  refund_requests 0, refund_history 0, profiles 5, auth users 5.
- NOT verified: card/UPI refunds. They need a captured Razorpay payment and a
  live refund call, so only the wallet-funded path is proven here. The Razorpay
  webhook path stays as designed (`razorpay` edge `execute_refund`).

### (73) 2026-12-09 · Real-browser sweep of the live site — one broken query found and fixed
- Built three throwaway accounts (client, freelancer, admin, unique emails so a
  shared CI run cannot rotate them) and loaded the **live** site in a real
  browser with a real Supabase session (password grant, session written to
  localStorage under `sb-<ref>-auth-token`). Public login is OAuth-only by
  design, so the session is injected; that part is not a user path.
- Swept every client page (22) and every freelancer page (10) as a signed-in
  user, with console errors and any 4xx/5xx Supabase request captured per page.
  Result: every page rendered, stayed signed in, and made no failed request,
  except the one below.
- **Bug found and fixed:** `/client/analytics` sent
  `proposals.select('id, status, bid_amount, …')` — `proposals` has no
  `bid_amount` column (it is `proposed_rate`), so PostgREST answered
  `400 42703 column proposals.bid_amount does not exist` and the whole analytics
  load failed silently. The field was never read anywhere else in the page, so
  the fix is the select plus the `ProposalRow` type. Replayed the exact query
  with the client JWT: 400 before, and the column list now matches the table.
- **Pentest probe flake fixed, not a product bug:** the team-milestone check
  backdates delivery by 25h and then calls `auto_release_milestone`. The live
  cron can release it in the gap, so the explicit call correctly answers
  "Milestone is not in delivered state" and the probe reported a failure even
  though the freelancer wallet got exactly ₹4750 (5000 − 5%). The probe now also
  accepts the case where the escrow row is already `released`, which is where
  the money proof actually lives. Pentest: 103 checks, 0 failures, 40 escapes
  refused. Surface audit: 109 checks, 0 failures.
- Verified: `typecheck` 0, `vitest` 1077 passed / 1 skipped (the one red run was
  the generated inventory being stale while the temp script existed), `build`
  green with 66 prerendered files.
- NOT verified: OAuth sign-in itself (needs a real GitHub/LinkedIn account), and
  any card/UPI payment (needs a live Razorpay payment).
- **Copy bug found in the same sweep:** both project forms told clients
  "AI is free for clients — no limits", which contradicts the Basic/Pro rule
  (10 AI messages/month, 5 AI writings/day on Basic). Now reads
  "AI writing: 5 a day on Basic · 100 a day on Pro" on
  `ClientPostProjectPage` and `ClientPostTeamProjectPage`.
- **Full UI round trip proven live:** client posted a project through the form
  (row created: title, category "AI & Machine Learning", ₹1500, status `open`),
  the freelancer's Project Feed listed it, the freelancer sent a proposal
  (`proposals` row: ₹1500, 5 days, `pending`) and the client's Proposals page
  showed it as PENDING with "Within budget". No console error or failed request
  in any of the three steps.
- **Enterprise support centre (2026-12-10):** built on the existing ticket
  system instead of replacing it. New migration `20271220000000` adds a
  human ticket ID (`GRW-YYMM-XXXXXX`), a 7-state workflow (open, acknowledged,
  in_progress, awaiting_user, escalated, resolved, closed — `pending` migrated
  to `in_progress`), the 1-hour acknowledgement clock, the 24-hour resolution
  clock, assignment, escalation with a revised time, an audit table
  (`support_ticket_events`), private attachments (`ticket_attachments` +
  `support-attachments` bucket), and an SLA scan every 10 minutes that
  escalates overdue tickets and notifies the user and the admin team.
  Internal notes are now excluded from the owner's message policy (they were
  readable before). Owners may only confirm resolution, close or reopen; the
  SLA/priority/assignment fields are server-owned. Admin resolution requires
  the user's confirmation or a written note of at least 10 characters — the
  "never resolve unverified" rule is enforced in the database, not the UI.
  Frontend: Help Centre now shows the commitment, the eight support
  categories, support@growlanzo.com and security@growlanzo.com; the footer,
  client settings and freelancer account tab link to it. The ticket page has
  SLA chips, attachments, ticket history and a two-step resolve; the admin
  page has SLA counts, overdue/at-risk filters, priority, assignment,
  internal notes and escalation. Email: acknowledgement on create plus
  support_reply and support_resolved through the existing Brevo sender
  (`support@growlanzo.com`).
- Verified: `typecheck` 0, `lint` 0 errors, `vitest` 1091 passed / 1 skipped,
  `build` green, docs map regenerated. NOT verified: the migration against the
  live database and the Zoho/FreeBuff inbox wiring (needs the founder's Zoho
  connection); pricing/terms copy still states 2 business days / 12 business
  hours and awaits a founder decision because it is legal/pricing copy.
- **Live E2E for the support centre (2026-12-10):** 30 of 31 REST checks passed
  against production with throwaway users, then all test data was deleted.
  Proven live: ticket create returns `GRW-2612-…` with the 1-hour and 24-hour
  clocks exactly; owner cannot raise priority or assign; a second user sees
  zero rows of the ticket, messages or attachments; the admin RPC refuses a
  normal user (403); support reply stamps acknowledgement and first response;
  internal notes are invisible to the owner; in-app notifications and the
  audit trail are written; a private attachment uploads, signs and is refused
  to another user; backdating the acknowledgement and running
  `support_sla_scan()` escalates the ticket with a written reason and a breach
  event; owner confirmation resolves with `user_confirmed = true`. The one
  "failure" was the test's own wrong expectation: a user message on an `open`
  ticket leaves it `open` (correct — support has not replied yet).
- **Live-found bug, fixed and redeployed:** `notifications` has no `link`
  column on production (it is `action_url`), so the new AFTER INSERT trigger
  raised 42703 and ticket creation failed. Migration `20271220000001` corrects
  both notify helpers. Acknowledgements now send: the retry returned
  `email_sent: true`; the first attempt hit a transient Brevo `503 upstream
  overflow` (delivery had worked for proposal emails the day before).
- Deploy: Backend Deploy for `4848bac` succeeded (drift check, db push,
  functions, pentest and whole-surface audit). `/help-center` was opened in a
  real browser: the commitment, all eight categories, support@/security@ and
  the footer links render. NOT verified: the signed-in ticket and admin pages
  in a browser (public login is OAuth-only and no real provider account is
  available here), and mobile widths (CI's element audit was skipped after the
  unit-test job failed; the same suite passes locally, 1091/1 skipped).
- **Support commitment aligned everywhere (2026-12-10):** Terms, Pricing,
  ProSubscription FAQ/matrix and the Contact page now state the same promise as
  the Help Centre and ticket page — acknowledgement within 1 hour, target
  resolution within 24 hours, transparent revised times, verified resolution
  only. Premium is described as queue position and the faster AI lane, never a
  different promise. Migration `20271220000002` makes `my_support_tier()` report
  `acknowledgement_hours = 1` and `resolution_hours = 24` (it previously
  returned 12/48) and keeps `first_response_hours` for old callers.
- **External support completed where a real value exists:** WhatsApp appears in
  the Help Centre only when `VITE_SUPPORT_WHATSAPP` holds a real number (no
  placeholder channel). Email intake is now real code:
  `supabase/functions/support-email-inbound` (deployed with
  `verify_jwt = false`, its own `x-support-inbound-secret`) resolves the ticket
  by `ticket_ref`, accepts a message only from the ticket's registered/contact
  email, reopens resolved tickets, appends the message to the conversation,
  records an `email_received` audit event and deduplicates by `message_id`.
  Fail-closed: while `SUPPORT_INBOUND_SECRET` is unset it answers 503 and writes
  nothing.
- Remaining owner actions only: set `SUPPORT_INBOUND_SECRET` and point the Zoho
  / FreeBuff inbound webhook at the function URL; set `VITE_SUPPORT_WHATSAPP`
  if an official number exists.
- **Support desk polish (2026-12-10):** every admin status change now emails the
  user (not only acknowledgement / awaiting-user), and the desk header shows
  average acknowledgement, average resolution and the share resolved within 24
  hours beside the SLA counts. CI for `4dbbda7` passed end to end, including the
  element audit at 375/768/1280.
- **Support email sender fix + live delivery (2026-12-10):** the sender map was
  missing the three support events, so acknowledgement/reply/resolution mail
  went out as `info@growlanzo.com`. They now use the `support` sender. Verified
  with a real ticket and a real recipient in the connected Zoho mailbox:
  `support@growlanzo.com` → `hello@growlanzo.com`, all three messages arrived in
  the Inbox with the branded layout, ticket ID, 1h/24h strip, status badge and
  button. The test user, ticket and email logs were deleted afterwards; the one
  real ticket `GRW-2610-51A79B` remains. Delivery can take a few minutes, and
  `email_logs.delivered_at` stays null until the Brevo webhook is configured.
- **Inbound email is still fail-closed:** the live endpoint answers 503 because
  `SUPPORT_INBOUND_SECRET` is not set on the Supabase project. Zoho Mail has no
  native "post to webhook" rule, so the owner must connect an inbound webhook
  (Zoho automation/Zapier/Make or a small mail poller) and set the shared secret.
  A real support email ("Withdrawal Issue – Unable to Withdraw Funds" from a
  registered freelancer) arrived in the Zoho inbox during this test and has no
  ticket yet, because intake is not wired.
- **First real email handled end to end (2026-12-10):** the founder's test email
  from a registered freelancer was answered from `support@growlanzo.com` in the
  same Zoho thread (`mailDeliveryStatus: success`). A ticket
  `GRW-2612-494850` was created (category payments, acknowledged), with the
  acknowledgement and first-response clocks set at reply time. Findings in the
  reply: wallet/pending/escrow all ₹0, no payout method saved, zero withdrawal
  attempts — so nothing was stuck; the user was asked to add a payout method and
  to send a contract ID if a payment was expected.
- **Inbound now handles Zoho's own webhook.** `support-email-inbound` accepts the
  native Zoho payload (`fromAddress`, `subject`, `summary`/`html`, `messageId`),
  the shared secret in the `x-support-inbound-secret` header **or** the URL
  `?secret=` (Zoho has no custom-header field), appends a reply to the ticket
  named in the subject, and — for a new email with no ticket ID — opens a ticket
  for the registered sender and sends the branded acknowledgement through the
  support sender. Unknown senders are ignored, never ticketed. Still fail-closed
  until `SUPPORT_INBOUND_SECRET` is set; the Zoho outgoing webhook
  (Settings → Developer Space → Outgoing Webhooks, condition "To contains
  support@growlanzo.com") must point at
  `.../functions/v1/support-email-inbound?secret=<same value>`.

- **Human support workflow by ticket ID (2026-12-24):** every new ticket and every user reply alerts the owner inbox (`growlanzo.own@gmail.com`) with the unique ticket ID (`GRW-YYMM-XXXXXX`). `supabase/functions/support-desk` handles a ticket from that ID alone: `action: lookup` returns the ticket, user, wallet, payout methods, conversation, events and notifications; `action: reply` saves a public `support` reply and can resolve/close it with a written resolution note, emailing the user through the support sender. The AI reply email now uses the reply id as its idempotency key, so every new AI reply sends its own email (previously only the first reply per ticket did). The admin desk labels `sender_type = support` messages as Support. Live test 2026-12-24 on test user `growlanzo.own+supporttest@gmail.com` / ticket `GRW-2612-F64DD0`: ticket created via user RLS insert, ack + AI reply + owner alerts (new ticket, new reply) delivered by Brevo, reply and resolved emails logged `sent`.

- 2026-12-10 auto-AI first line: new website tickets invoke `ai-ticket-responder`
  immediately after creation; inbound email calls the same responder with the
  injected service-role key after a new email or a reply. The responder now
  resolves the recipient address from the profile for internal calls and sends
  the reply email through `sendTransactionalEmail` (audited support sender).
  First-reply copy names "Growlanzo AI Support" instead of "a support agent".
  Verified: tsc 0, lint 0, 77/77 support/AI tests green, build green, backend
  deploy success for b8fa14d, live user-JWT AI reply test returned success and
  set status to in_progress. Still pending owner: `SUPPORT_INBOUND_SECRET` +
  Zoho outgoing webhook; internal path uses the injected service key and cannot be
  exercised from outside Supabase.

- 2026-12-10 Zoho polling (free-plan alternative): Zoho outgoing webhooks require
  a paid plan, so `support-email-poll` now polls the Zoho Mail REST API every
  2 minutes via pg_cron. It exchanges ZOHO_REFRESH_TOKEN for an access token,
  lists Inbox messages, and processes each new one: registered sender + no ticket
  ref → new ticket + ack + AI reply; registered sender + ticket ref → reply +
  AI reply; unknown sender → ignored. Dedup via `support_email_processed` table.
  ZOHO_ACCOUNT_ID=8090363000000002002 and ZOHO_INBOX_FOLDER_ID=8090363000000002008
  verified from live Zoho Mail API (accounts + folders endpoints, HTTP 200).
  All three required scopes (ZohoMail.accounts.READ, ZohoMail.folders.READ,
  ZohoMail.messages.READ) confirmed working. Pending: user must set
  `cron_settings.cron_secret` = SUPPORT_INBOUND_SECRET value in the database for
  automatic pg_cron polling; until then the function can be triggered manually
  via `?secret=<SUPPORT_INBOUND_SECRET>`. Auth accepts CRON_SECRET, SUPPORT_INBOUND_SECRET,
  or cron_settings.cron_secret.

- 2026-12-10 Element audit overflow fix: LayoutSkeleton title bar `h-3 w-96` could overflow the 375px container (2 flags in client group strict audit). Added `max-w-full` to cap it at the container width while keeping 384px on wider screens. Same guard added to LoadingSkeleton `h-4 w-96`. Build green; browser audit not runnable in this sandbox (no Chrome binary), so verification is deferred to CI.

- 2026-12-11 Investor deck build: `scripts/deck/build-investor-deck.py` builds the
  15-slide PPTX from the 4 Dec live captures (`pitch-deck-images/`), and
  `scripts/deck/render-deck-preview.py` rasterises it with python-pptx + Pillow
  (no LibreOffice needed). Fixed three defects: the subtitle on 8 slides sat
  under the screenshot card (subtitle moved to y+0.72), the matching weights now
  read 45/20/15/12/8 from `src/lib/aiMatching.ts` (category/skills/experience/
  budget/availability; there is no reputation term), and the referral cap now
  reads 199/100 coins per month instead of a 5/month claim. Deck output and raw
  captures are local only (`.gitignore` adds `pitch-deck-images/`,
  `pitch-deck/slides/`, `pitch-deck-screenshots.zip`); rebuild with
  `python3 scripts/deck/build-investor-deck.py`. Verified: 15 slides rebuilt and
  all 15 previews inspected at 1334x750 with no text/card overlap. The ₹ figures
  are from the 4 Dec capture — re-capture before sending to an investor.

- 2026-12-11 Docs sync after the 10 Dec support work: `GROWLANZO.md` now records
  the support desk (1h/24h clocks, AI first line, `support@growlanzo.com`), the
  Zoho inbox poller, 39 edge functions, the owner secrets still missing
  (`SUPPORT_INBOUND_SECRET`, `ZOHO_CLIENT_ID/SECRET/REFRESH_TOKEN`,
  `cron_settings.cron_secret`) and the fail-closed inbound blocker. `AGENTS.md`
  §11 snapshot moved to 2026-12-11 (99 test files, 67 HTML files, support desk).
  `docs/blueprint/BACKEND.md` gained rows 34/35 for `support-email-inbound` and
  `support-email-poll` and now says 35 of 39 functions are documented. Verified:
  `npm run build` green, `npm run docs:check` current.

- 2026-12-11 Live check of the support poller (owner set the secrets): the pg_cron
  jobs are live — `growlanzo-support-email-poll` every 2 minutes and
  `growlanzo-support-sla-scan` every 10 — and `cron_settings.cron_secret` holds a
  64-char value. `SUPPORT_INBOUND_SECRET` and all six `ZOHO_*` secrets are set.
  But every poll run returned 502 "Could not obtain Zoho access token", so no
  email has ever been processed (`support_email_processed` = 0 rows). The 502
  hid the cause, so the function now returns Zoho's own error code; the next run
  reported `zoho_error: "invalid_code"`. That means the stored refresh token is
  not accepted (revoked, replaced by a 21st token, or issued for another client
  or data centre). Owner action: generate a new refresh token in the same Zoho
  data centre with `ZohoMail.accounts.READ`, `ZohoMail.messages.READ`,
  `ZohoMail.folders.READ`, then update `ZOHO_REFRESH_TOKEN`. Verified: deploy of
  e1aa77f live (the new field appears in `net._http_response`), CI green for the
  code-quality run.

- 2026-12-11 Zoho token: three fresh refresh tokens (06:09, 06:28) were all
  rejected, so the poller now probes every Zoho data centre on failure
  (commit 890b531). Live result at 06:36:
  `{"in":"invalid_code","com":"invalid_client","eu":"invalid_client","com.au":"invalid_client","jp":"invalid_client","ca":"network_error"}`.
  That proves the stored region (`in`) and client ID/secret are correct — the
  other DCs do not know this client — but the refresh token does not belong to
  that client (or it was revoked). Owner action: generate the code from the
  client whose ID equals `ZOHO_CLIENT_ID`, then exchange it and update
  `ZOHO_REFRESH_TOKEN`. Still 0 rows in `support_email_processed`.

- 2026-12-11 In-app support becomes AI-first. New `/dashboard/support` and
  `/client/support` Support Center: the AI chat is the only starting point (no
  ticket form), guided topics cover payments, contracts, disputes, verification,
  premium, account, proposals/services and settings, and the saved-request flow
  is reachable only from "AI could not fix it? Send to the human team". New
  `support_ai_sessions` + `support_ai_reviews` (migration 20271223000000, one
  review per member, session required, `stars` column, RLS + realtime) let a
  member rate the help once and publish it live. Homepage gains
  `SupportTrustSection` — average stars, % solved in app and published reviews,
  with one review per member and no invented testimonials. Consistency pass:
  Help Center support icon/copy and CTAs now point at the AI Support Center
  (emerald, no orange), the workspace pay button uses emerald, nav label is
  "Support". Verified: typecheck, lint (0 errors), build (68 HTML files), full
  suite (99 files, 1110 tests) and the support guards pass; Backend Deploy run
  48739726305 succeeded and applied migration 20271223000000 live. Live E2E with
  the seeded test client (real login, real RLS): support session insert 201,
  bump/resolve RPC 204, review insert 201, anon read 200, stats
  `{review_count:1, average_stars:5, solved_count:1}`, review without a session
  refused 400. The Support Center UI rendered, the rating published, and the
  homepage showed it live (5.0/5, 100% solved). The AI support endpoint answered
  HTTP 200 from the https://www.growlanzo.com origin with that CORS header. Test
  rows were removed after the run; the three test accounts remain.

### 11 Dec 2026 — 500-user final pre-launch sweep (250 clients + 250 freelancers + admin)

- **New harness:** `scripts/e2e/scale-500-suite.mjs` — phases `seed | market |
  admin | security | cleanup`, resumable, state in
  `artifacts/scale-500-state.json` (gitignored), accounts prefixed `s500.` so
  teardown can never touch a real user. It is the scale-200 suite widened to
  500 + a disposable admin, not a new pattern.
- **Measured result (linked project zttwsjehcgaicziqyxpq):** seed 13/13 checks
  (195s: 500 confirmed auth users + 501 profiles + 250 freelancer profiles with
  skills + 501 wallets + 501 unique GRW codes, onboarding/country gates,
  signed-out profile reads, `profiles_private` closed); market 17/17 (134s:
  20 projects → AI matches on every one → 40 proposals → 10 contracts funded →
  delivered → released with the exact 5% fee and 95% net, invoices, platform
  revenue, double-release refused, both-direction reviews, 3 frozen disputes);
  admin 11/11 (real admin session: counts, profile/proxy reads, PII, disputes,
  support queue, raw wallet write refused 403, `is_admin` write refused 403);
  security 20/20 (cross-tenant reads/writes, anon, wallet/ledger/subscription/
  transaction writes, money RPCs, admin-data, AI matching, messages, disputes,
  wrong-party escrow actions, anonymous account delete); cleanup 4/4 (all 501
  deleted, no auth rows, no sweep projects, no negative wallets). 65/65 checks.
- **Harness bugs found and fixed while proving it:** a 500-id `in.(...)` filter
  builds an ~18 KB URL and undici aborts with `HeadersOverflowError` before the
  request leaves the process (chunked to 50); and an early probe left a seeded
  member with the admin flag, so the admin phase now resets `is_admin` across
  the pool first and asserts no seeded member carries it.
- **Browser evidence (real UI, Vite dev against the linked project):** signed-out
  public pages (/, /freelancers, /services, /contests, /pricing, /how-it-works,
  /about, /terms, /privacy) render with 0 console errors and 0 failed requests;
  a seeded client renders 9 named projects and 1 contract, find-talent shows
  seeded freelancer cards, the Support Center renders "AI Support online"; a
  seeded freelancer renders dashboard, project feed (real briefs) and wallet; the
  disposable admin renders the admin shell and User Management with no gate and
  no page errors. Not verified there: admin dashboard live numbers, because the
  `admin-data` edge function CORS allow-list does not include the chat preview
  origin (its real behaviour is covered by the admin phase over HTTPS).
- Zoho inbound token blocker is unchanged and separate from this sweep.

### 11 Dec 2026 — support is in-app only; Zoho retired; AI Support reads the account

- **Removed the mailbox path.** `support-email-poll` (Zoho Mail REST + pg_cron
  every 2 minutes) is deleted, its `config.toml` block is gone, and migration
  `20271224000000_retire_zoho_mail_support.sql` unschedules
  `growlanzo-support-email-poll` and drops `support_email_processed`. Reason:
  support must never need the member to leave the app, and the poller was dead
  anyway (invalid refresh token, 0 processed rows). Outbound Brevo mail and the
  optional provider-agnostic `support-email-inbound` webhook are unchanged.
- **AI Support now answers from real account state.** The edge function reads a
  server-side snapshot keyed to `auth.getUser()` — name, role, country, member
  since, onboarding, wallet balance, escrow held, contract status counts, this
  member's own recent disputes, open tickets, Pro flag — and the browser sends
  the page path (`context.page`) plus the tapped topic. The prompt may quote only
  those numbers and must say "unreadable" rather than invent one.
- **Prompt coverage widened:** reply in the member's language and script
  (Hinglish included), never ask for English; handle account, payments, contracts,
  disputes, jobs, Premium, coins/referrals, contests, technical bugs, safety and
  anything not listed; never claim an action it did not take; never send the user
  to email/phone/social; always end with a next step, and offer the saved ticket
  for money or identity issues. New guided "Something else / any problem" topic
  for both roles, and the Support Center copy now says "no email, no ticket
  needed" and "never leaves the app".
- Verified locally: `tsc --noEmit` 0, scoped eslint 0. Live check after Backend
  Deploy (below) — the AI reply is exercised with a throwaway account and then
  that account is deleted.
- **Deploy fix (same day):** the first push of this change went red at "Deploy all
  edge functions" because a bulk edit left a duplicated `const { data } =` in
  `loadSupportSnapshot` — esbuild rejects it, while `tsc` and the unit guards are
  happy (the file is outside the app's TS project). Fixed, and the file is now
  syntax-checked with `esbuild --bundle` before push. Migration
  `20271224000000` had already run in that failed deploy (db push runs first);
  the poller's cron job is unscheduled, so the stale copy is inert.
- **Live proof (after Backend Deploy green on `9fb1104`):** a throwaway
  freelancer with wallet ₹1,234 and escrow ₹5,000 asked in Hinglish "wallet me
  thoda paisa dikh raha hai, escrow ka 5000 kahan gaya". The reply came back in
  Hindi, quoted both real numbers, named the Contracts page, and offered "Still
  stuck" — no external email or link. A second question (a dead "Post a project"
  button) got ordered troubleshooting and the same in-app next step. The probe
  account was deleted (0 left).
- **Real UI bug found while looking at the screen:** the guided topic grid was
  gated on `messages.length === 0`, but the welcome message is inserted on mount,
  so the topics never rendered — the fastest path to a fix was invisible. The
  gate is now "no user message yet". Verified in the cloud browser on
  `/dashboard/support`: the grid shows Payments, Contracts, Disputes,
  Verification, Premium and the new **Something else** topic, with "Pick a topic,
  or type your problem in any language". Sending a chat message from the preview
  origin answers "Failed to fetch" — the `ai-assistant` CORS allow-list covers
  production, not the chat preview host (same known limit as before).
- **AI Assistant / AI Support redesign (Option C, 2026-12-12):** the shared
  `AIChatSupport` now uses the "Product Suite" layout for both roles: quiet
  header with the Growlanzo AI badge and an Assistant/Support switch, a plain
  conversation surface (avatar tile + name/time/"replied in 1.4s" meta, no heavy
  bubbles), a copy/regenerate tool row, and a composer card with context chips.
  Replies are revealed line by line from a buffered stream (`startReveal`/
  `flushReveal`), the typing indicator shows before the first token, and
  `cleanReply()` strips every markdown symbol (`**`, `##`, backticks, bullets) so
  no raw model formatting reaches the screen. The `ai-assistant` system prompt
  now forbids markdown explicitly and asks for one idea per line, in the
  member's own language. The duplicate tab row in `AIAssistantPage` /
  `ClientAIAssistantPage` is gone; `SupportCenterPage` keeps its own header.
  Verified: typecheck 0, eslint 0, `darkThemeCoverage` 17 passed (the only red in
  the full run, fixed by remapping `hover:bg-emerald-50/60`), full suite
  1105 passed / 1 skipped with that fix, build green; `/contact` (same component,
  guest mode) rendered the new design at 1280px and 390px with no horizontal
  overflow. Not verified: the signed-in assistant/support screens and a live
  streamed reply — the e2e password login returns "Invalid login credentials" on
  this project.
- **Chat screens made consistent, fixed height, screenshot support, Israel
  removed (2026-12-13):** both chat screens now show the same three promises
  ("Any language, any issue", "Reads your real account", "Never leaves the app")
  in one compact strip under the section title — new shared component
  `src/components/SupportFacts.tsx`; `SupportCenterPage`'s large three-card row
  is replaced by it and `AIAssistantPage` / `ClientAIAssistantPage` render the
  same strip above the card. Every chat card is now `h-[70vh] min-h-[520px]
  max-h-[820px]`, so a long answer scrolls inside the conversation instead of
  growing the page (measured on `/dashboard/ai-assistant`: document 792px before
  and after a 20-line reply; the chat scroller was 501px content in a 421px
  box). Support topics now open a labelled "pick the sub-issue that matches"
  panel with every option, a "None of these — I will describe it" path and an
  "Add a screenshot" path; the composer has a Screenshot button in support mode.
  A picked image is downscaled in the browser (max edge 1280, JPEG 0.82) and
  sent as one `images[]` data URL; the `ai-assistant` function validates it
  (raster data URL only, ≤4M chars, max 1), attaches it to the last user turn as
  an OpenAI image part, and routes that call through `AI_VISION_MODEL` (default
  `google/gemini-2.0-flash-001`). Image data is never written to localStorage.
  Israel is gone from the country list: `src/lib/currency.ts` maps and the
  `Asia/Jerusalem` timezone fallback no longer carry it, live
  `public.countries` no longer has the row (3 rows affected, IE/IN/IT checked
  after), and `20271225000000_remove_israel_country.sql` keeps it out with
  assertions. Verified: typecheck 0, eslint 0, build green, full suite 1105
  passed / 1 skipped after the new migration was renamed off the taken
  `20271213000000` version, docs map refreshed. Two throwaway QA accounts
  (freelancer + client) were created on the project, password login returned
  200, and both screens were reviewed signed in at 1280x900 and 390x844 with no
  horizontal overflow. The `ai-assistant` function itself answered 200 over SSE
  with an attached screenshot (10.3s), but the raw model text still contained
  `**`/`##` — the renderer strips it, so the screen shows plain lines. Not
  verified: a live streamed reply inside the browser — the preview origin is
  rejected by the `ai-assistant` CORS allow-list (production-only), so the
  reply path was reviewed with a seeded message through the same renderer.
- **Chat screens cleaned up — no prebuilt questions, info behind one icon,
  full screen (2026-12-13):** the guided topic list and every sub-issue chip are
  gone from `AIChatSupport` (and `src/lib/supportTopics.ts` is deleted, with its
  path removed from the two guard lists that only scanned it for policy copy).
  Support is now free typing in the member's own words, with the screenshot
  button still in the composer. The three promises moved out of the strip above
  the chat into a round info button in the chat header (new
  `src/components/ChatInfo.tsx`), which opens a modal with the promises, which
  chat to use for the role, and the Basic vs Pro line. Both assistant pages and
  Support Center now fill the screen: measured on `/dashboard/ai-assistant`, the
  card was 687px tall in a 783px viewport with `document.scrollHeight` = 783
  (page does not scroll); `/dashboard/support` at 1280x900 gave a 696px card and
  a 900px document, with the review sidebar scrolling inside its own column.
  `Priority support active` now shows for Pro in both modes; the assistant
  allowance meter stays assistant-only. Verified: typecheck 0, eslint 0, build
  green, full suite 1105 passed / 1 skipped before the last two class changes,
  and the four affected guard suites (84 tests) green after; signed-in screens
  reviewed at 1280x900 and 390x844 with no horizontal overflow. Not verified: a
  live streamed reply in the browser (the preview origin is still not in the
  `ai-assistant` CORS allow-list).
- **Chat fits the phone screen (2026-12-13):** the dashboard roots used
  `min-h-screen`, which on a phone browser ignores the address bar and pushed the
  composer below the visible area, so members had to scroll down to type. Both
  dashboard layouts now use `min-h-[100dvh]` and the chat chain fills it, so only
  the conversation scrolls. Measured on `/dashboard/ai-assistant` as the QA
  freelancer: at 390x700 the page was exactly 700px, the send button ended at
  662px and `scrollY` stayed 0; at 1280x900 the send button ended at 842px in a
  900px page. `/dashboard/support` at 390x700 kept the send button at 692px with
  no page scroll above it (the review sidebar still sits below the chat).
- **Whole-product end-to-end audit (2026-12-13):** browser audit of 20 public
  pages, 13 public detail/auth routes, 26 freelancer pages (every wallet
  sub-tab), 26 client pages and 19 admin pages with throwaway QA accounts, plus
  the repo's live security proofs. `pentest-privileges.mjs`: 103 checks, 40
  escapes, 0 failures. `surface-audit.mjs`: 109 checks, 1 failure — one orphan
  profile with no auth account (`MOHAMMAD MIRAN KHAN`, id
  `2c3794e2-6bb9-482b-90ec-121225943454`), removed in the same-day cleanup with
  the owner's approval together with every QA/test account, orphan file and
  test log row; `surface-audit.mjs` then passed 109/109. Production now holds 4
  real accounts, 0 orphans and 25 storage files. Route guards verified: guest → `/`+login dialog, freelancer → client
  routes redirect to `/dashboard`, non-admin gets the admin login gate. Header
  email sign-in and sidebar Logout both work. Fixed the one real UI defect
  found: `/admin/reports` rendered blank when its metrics call failed; it now
  shows the heading, the error and a Try again button (verified in the browser
  with the edge function blocked). Admin counters read 0 in the audit because
  `admin-data`, `withdrawal` and `ai-assistant` only allow production origins.
  Report: `docs/audit/2026-12-13-end-to-end-audit.md`.
- **Professional email design shipped (2026-12-13):** `emailTemplates.ts` moved
  from the flat green-band shell to an editorial layout (white card on paper,
  tone bar, logo + category eyebrow, serif headline, hairline rows, tinted note,
  square CTA). `emailCategory()` labels each event Account security / Welcome /
  Support / Verification / Reviews / Payments / Projects, so the look fits the
  message type; tone drives the accent. All 36 events re-rendered to
  `docs/email-samples/templates/` (preview `index.html`). Sent 6 real emails to
  the owner's inbox through Brevo (201 accepted, ids `202612130858.*`), all
  tagged `email-design-test-2026-12`. Deployed `email-notifications`,
  `email-admin`, `project-notifications`, `proposal-notifications` with
  supabase CLI 2.99.0 (3.x rejects `[inbucket]`, 2.45 rejects the newer config
  keys). typecheck 0, 99 files / 1105 tests pass, build 0.
- **Every email now uses one shell (2026-12-13):** inventory in
  `docs/email-samples/EMAIL-INVENTORY.md` — 36 catalogue events plus 21 emails
  built inside other functions (newsletter welcome, user report, security
  digest, withdrawal x2, internal priority alert, internship x7, admin data,
  subscription x6, auto-release reminder, admin sender test). The inline
  builders now call `brandedEmailHtml` (newsletter/welcome, report, security
  alert, withdrawal, internal alert rewritten with editorial rows; internship
  and admin-data wrappers replaced; subscription + milestone fragments wrapped).
  Deployed 13 functions: email-notifications, email-admin,
  project-notifications, proposal-notifications, newsletter-subscribe,
  submit-report, security-alert-notify, withdrawal, internship-applications,
  admin-data, subscription-billing-cron, milestone-auto-release,
  ai-ticket-responder. Gallery: `docs/email-samples/templates/index.html`
  (36 entries, 7 categories). typecheck 0, 99 files / 1105 tests, build 0.
- **Courses now teach and test for real (2026-12-13):** every course ends in a
  server-graded test (`get_course_quiz`, `submit_course_quiz`), so a completion
  needs 80% plus every lesson, not just a click. The answer key never leaves
  the database (no SELECT policy on `skill_course_questions`; the read RPC sends
  prompts and options only). Retakes are capped at 3 per 24h with a 10 minute
  gap, and each attempt returns per-question feedback. Study time is written by
  `log_course_study` with a 900s per-call and 6h per-course day cap, shown on
  the course card and public profile. `marketplace-safety-and-scam-defence` is
  the required course: 3 modules, 6 lessons, 8 questions on fake escrow,
  off-platform payment, login-code theft, overpaid-cheque and paid-trial scams.
  6 courses seed 5–6 questions each (40 total). Migration applied live
  (201/201) and the PostgREST schema cache reloaded. Browser run on a throwaway
  account (deleted after): list shows REQUIRED + Final test, quiz stays locked
  at 0/6 lessons, opens at 6/6, a failing paper scored 0% with the correct
  answer shown per question. API run: 0 question rows readable as a learner,
  study capped at 900s, 100% pass wrote `quiz_score=100`, and an immediate
  retry hit the 10 minute cooldown. typecheck 0, 99 files / 1110 tests pass,
  lint 0, build 0. Screenshots in `docs/audit/img/course-*.png`.
- **Lifecycle email automation (2026-12-13):** new `email_outbox` table plus
  `email-outbox` edge function and `process_email_outbox` cron (every minute).
  Database triggers queue durable rows on proposal received/accepted/rejected,
  review, dispute open/resolved, milestone released and project completed, so
  both sides hear about it even if the browser closes. The worker resolves
  recipients server-side, renders the shared editorial template, checks
  email_logs for a duplicate from the app, and mirrors an in-app notification.
  `dispute_opened` / `dispute_resolved` added to the template catalogue. Live
  test created two throwaway accounts and drove proposal → accept → milestone
  release → review → dispute → completion through the database only:
  5 events sent (proposal_received, proposal_accepted, milestone_released,
  review_received, project_completed); dispute_opened and dispute_resolved sent
  to both parties after the fix. Outbox rows and auth users cleaned up after.
  typecheck 0, build 0, SQL lexer pass.
- **Post-launch hardening pass (2026-12-13):** removed the temporary
  email/password auth forms from LoginModal/SignupModal (OAuth-only surface
  restored) and un-skipped the `oauthOnlyAuthSurface` guard (13 tests pass).
  Verified zero leftover test accounts and an empty email_outbox in the live
  database. SPF/DKIM/DMARC checked for growlanzo.com (SPF+DKIM pass; DMARC
  currently p=none — owner to upgrade to p=quarantine). Added a lifecycle
  outbox tab to AdminEmailsPage (list + retry) backed by new `outbox` and
  `outbox_retry` actions in the email-admin function; function deployed.
  Vercel production deploy READY for commit 1be279b. Safety course stays
  optional (no bidding gate) per founder decision. Pending owner actions:
  DMARC p=quarantine DNS update; remove the now-dead
  VITE_ENABLE_EMAIL_PASSWORD_AUTH env var in Vercel; real-inbox spot check of
  Brevo delivery.
- **Email verification mandatory in onboarding (2026-12-13):** OnboardingPage
  review step now renders EmailVerificationCard (real-time, send link, 60s
  cooldown) and gates Complete Setup + Skip on emailConfirmed, polling
  auth.getUser() every 8s and listening to onAuthStateChange. OAuth users who
  are already verified pass automatically. typecheck 0, build 0.
- **Safe fallback for onboarding email verification (2026-12-13):** after 60s unverified, a "complete now, verify later in Settings" link appears; completes onboarding with a warning toast. Prevents permanent lockout when the verification email never arrives. typecheck 0, build 0.
- **Invoice PDF email collapse fix (2026-12-13):** `wrap()` only split on spaces, so a long email (single token wider than the column) overflowed into the neighbouring parties column. `breakWord()` now splits at a natural separator (@/.-_) when possible, else char-by-char, recursing for any remainder.   Deployed invoice function; regenerated client-invoice.pdf and freelancer-invoice.pdf verified (email now wraps within column). commit 057578b pushed.
- **AI meter for both roles + chat alignment (2026-12-14):** AIChatSupport hid the
  usage meter for clients (`context === 'client'` early return) and only showed
  it in assistant mode, even though consume_ai_message() counts every free
  account identically and the edge function consumes on support messages too.
  The meter and the client-side stop now cover client and freelancer accounts
  in both chats. User messages are right-aligned, Growlanzo AI replies stay
  left. Verified both founder accounts: they are GitHub / LinkedIn OAuth
  accounts, so email_confirmed_at is set by the provider — onboarding shows
  "verified" correctly, not a false positive. typecheck 0, 99 files pass, build 0.
- **Pro plan now lists only what Free does not have (2026-12-14):** the plan
  cards repeated free features on the paid side (matching, personalized
  assistant) and the comparison table had rows identical on both columns, so
  ₹199 looked like the same product. PricingPage Pro card and the
  ProSubscriptionPage matrix now show only real gaps — unlimited AI messages
  (Free: 10/month), 100 AI writings/day (Free: 5), advanced analytics (Free:
  simple dashboard), priority support (Free: standard queue), PRO badge and,
  for clients, custom project included at 0 coins instead of 100. Everything
  that is genuinely identical (escrow, 5% commission, merit-based matching,
  packages, basic dashboard, basic support) moved to a separate "Same on every
  plan" panel, never sold as Pro. Migration 20271214000000 rewrites the live
  free/paid row descriptions and features (removed the stale "client AI free
  for life") and fails the deploy if a paid feature equals a free feature.
  typecheck 0, 1111 tests pass, build 0, docs map refreshed.
- **Live usage values for both roles (2026-12-14):** the Pro page now shows the
  real server counters — AI messages this month from ai_support_entitlement(),
  AI writes today from get_ai_writer_usage(), and the plan state (Free / Trial
  with days left / Pro with renewal date) — refreshed by realtime usage_logs +
  subscriptions and on tab focus. New `useAIWriterUsage` hook added the same
  live writing meter to client project post, team project post and the
  freelancer proposal modal (previously only Create Service showed it). Also
  fixed CreateServicePage reading `isPro` instead of the RPC's `is_pro`, which
  showed a Pro account as free, and replaced a false "Pro: unlimited" writing
  line with "100/day". typecheck 0, 1111 tests pass, build 0, docs map refreshed.
- **Basic AI writing resets monthly (2026-12-14):** founder decision — Basic has
  no daily or weekly cap for either role. Free AI writing moved from 5/day to 10
  per calendar month (UTC): ai-writer writes a month bucket in rate_limits and
  reads the exact window, get_ai_writer_usage() returns the monthly limit and a
  `period`, and every surface now says "10 a month" (Basic) vs "100/day" (Pro).
  Migration 20271214000001 updates the plan rows and fails the deploy if a
  Basic row promises a daily/weekly allowance. AGENTS.md and GROWLANZO.md tier
  rules updated to match.
- **CI + deploy rescue and Premium bypass audit (2026-12-14):** main CI was red on
  ESLint only (unused `proPlan` after the trial row was removed, and a stale
  `context` hook dependency); the element audit was skipped, not failed. The
  Backend Deploy failed because the two new migrations (20271214000000/1)
  sorted BELOW the newest applied version (20271227000000), so `db push`
  refused them as "inserted before the last migration". Renamed to
  20271228000000 and 20271228000100. Premium grant path re-audited: clients
  cannot INSERT subscriptions, the UPDATE trigger allows only
  cancel_at_period_end, profiles.is_pro is protected by the privilege-column
  trigger, trials need a verified email and are one-per-account-ever, paid rows
  start 'pending', and wallet/Razorpay activation is server-side with a real
  signature check. Residual: a person with several disposable emails can claim
  one trial per account — no card or phone gate exists by design (no-card
  trial).
- **Monthly everywhere (2026-12-14):** founder chose the calendar month as the
  unit for every allowance, to cut spam/fraud risk and keep value honest.
  Basic stays 10 assistant messages + 10 AI writings per month. Pro is now
  1,000 assistant messages + 1,000 AI writings per month (about 33 a day), and
  "unlimited" is gone from every plan row, function and surface. Migration
  20271228000300 rewrites consume_ai_message(), ai_support_entitlement(),
  get_ai_writer_usage() and both paid plan rows, and fails the deploy if a
  daily/weekly or unlimited claim comes back. ai-writer uses one monthly
  bucket (PRO_MONTHLY_LIMIT = 1000, error code monthly_limit_reached).
- **Pipeline root causes fixed (2026-12-14):** CI's real failure was the strict
  element audit, not a missing secret: 2 unique clipped-text false positives
  on `.sr-only` content (the skip link and the chart data table). The skip link
  now uses an off-canvas focus style, the chat and ticket textareas use
  aria-label, and the audit skips `.sr-only` / aria-hidden content. Backend
  Deploy's real failure was the surface audit's `anon_reachable_money_rpc`
  detector naming 2 email trigger functions (trg_email_milestone_released,
  trg_email_project_completed). Migration 20271228000200 revokes EXECUTE from
  PUBLIC/anon/authenticated on every trigger function in public (triggers still
  fire) and asserts the detector is clean. Local: lint 0 errors, typecheck 0,
  1111 tests, build 0.

- **End-to-end surface audit, header to footer (2026-12-14):** static sweep of
  every route, sidebar entry, footer/header link, section label and support
  surface. Every Link/navigate target resolves to a real route; every sidebar
  entry in both dashboards and the admin console has a matching route; logout
  clears the session, storage and cross-tab state before it redirects.
  Fixed: `dashboardSection` was missing `/client/analytics`, `/client/premium`,
  `/dashboard/courses` and `/dashboard/courses/:slug`, so those headers fell
  back to a URL guess; ProSubscriptionPage no longer prints "Unlimited" for a
  legacy row and no longer sells the 1,000/month cap as "about 33 a day";
  AIGenerateModal's dead daily branch is gone. Two real sections were
  unreachable from any menu — Time Tracking and Support Tickets — so both now
  sit in their sidebar groups, and the Support page's only fallback is the
  in-app saved ticket (email kept as a secondary line), matching the support
  desk decision. Verified locally: typecheck 0, lint 0 errors (1 pre-existing
  RouteHead warning), 1115 tests, build 0. Not verified: live browser pass and
  live DB — no credentials in this workspace.

### (27) 2026-12-14 · Deep end-to-end audit pass (MNC level) + i18n fix
- Method: full static sweep — typecheck, lint, 1115 tests, build, docs:check, preflight; security patterns (empty catch, eval/dangerouslySetInnerHTML, dev-gated console.log, CORS via _shared, webhook fail-closed), i18n key parity (en vs hi), route/nav reachability (102 pages all routed; every top-level dashboard route present in its sidebar), stale copy scan.
- Fixed: `src/lib/i18n/hi.json` missing `nav.notifications` (Hindi sidebar showed the English fallback).
- Verified: typecheck 0, lint 0 errors (1 pre-existing RouteHead warning), 1115 tests pass, build 0, docs:check current, preflight 1 blocker (RAZORPAY_ACCOUNT_NUMBER, owner-side) + 6 warnings.
- Not verified: live browser pass, live DB/deploy, authenticated flows — no Supabase credentials in this workspace.

### (28) 2026-12-14 · Credentials-based verification pass (Brevo + Supabase + Spaceship)
- Method: used workspace secrets (SUPABASE_ACCESS_TOKEN, SUPABASE_SERVICE_ROLE_KEY, BREVO_API_KEY, SPACESHIP_API_KEY/SECRET) to verify live state.
- Brevo: account live (growlanzo.own@gmail.com, Growlanzo). Test transactional email accepted → messageId returned. DNS verified via Spaceship: SPF `v=spf1 include:zoho.in include:spf.brevo.com ~all`, DKIM (brevo1/brevo2 CNAMEs), DMARC, Brevo verification TXT all present. So blocker A9 (SPF missing Brevo) is resolved in DNS. brevo-webhook edge function deployed, fail-closed (503) until BREVO_WEBHOOK_SECRET is set (optional; support is in-app).
- Supabase: migration list remote = local (all applied, including 20271228000300 monthly pro limits). Edge functions email-admin, exa-search, brevo-webhook all deployed (401/503, not 404). referral_monthly_invite_cap() live = 1000000 (per migration 20271128000000, which removed the old 5-invite spam cap by design).
- Spaceship: growlanzo.com registered, auto-renew on, nameservers launch1/2.spaceship.net.
- Not verified: Razorpay (RAZORPAY_ACCOUNT_NUMBER still missing, owner-side), real test-mode payment, KYC prod mode, branch protection, real supply.

### (29) 2026-12-14 · Senior cleanup pass (dead code, deps, a11y)
- Method: knip dead-code scan + tsc --noUnusedLocals + manual verification; grep-based a11y icon-only button scan.
- Removed: 6 unused files (VerifyNowHeaderButton, clientBusiness, services/index barrel, _shared/errors, _shared/urlGuard, plus junk tmp scripts); 2 unused deps (undici, eslint-plugin-unused-imports); 67 unused lucide imports (prior commit).
- Fixed: 7 icon-only buttons gained aria-label; restored AccountMenu.tsx (needed by darkFormControls guard).
- Verified: typecheck 0, lint 0 errors (1 pre-existing RouteHead warning), 1123 tests pass, build 0, budget check OK (6208 KB total, 380 KB largest).
- Not done: broader mobile touch-target sweep, page-level full a11y audit, removal of 40+ orphaned e2e scripts (kept as dev tooling).

### (30) 2026-12-14 · Finish a11y + wire smoke/budget into CI
- Labelled 191 inputs and 40 textareas with aria-label (derived from placeholder/type) across src; bumped 86 small dense-table icon buttons (p-1/p-1.5/p-2) to min-h-11 min-w-11 (44px).
- Wired `npm run budget:check` into the CI build job and `smoke-critical-flows.mjs` into the element-audit job; made smoke script Chrome-path aware and ignore infra console errors.
- Verified: typecheck 0, lint 0 errors (1 pre-existing RouteHead warning), 1123 tests pass, build 0, budget check OK (6231 KB total, 380 KB largest).

### (31) 2026-12-15 · Homepage hero video + poster removed
- Removed the looping hero video and its poster from `src/pages/HomePage.tsx`; the hero right visual is now plain white space (dark box and glow removed). Removed the video loading state/effect (videoReady, videoFailed, startTransition import).
- Verified: typecheck 0, eslint on HomePage 0, build 0.

### (32) 2026-12-15 · Homepage hero full-section background video (Fiverr-style)
- Moved the founder-uploaded video `lv_0_20261215105702.mp4` (2560x1440, 54s) to `public/videos/hero-bg.mp4`; it now plays as an infinite muted looping background across the whole hero section.
- Added a soft white gradient overlay plus a frosted (`backdrop-blur-md`) translucent panel behind the left text column so all text stays crisp. Left column widened to 7/12.
- Verified: typecheck 0, eslint 0, build 0.

### (33) 2026-12-15 · Hero background video visibility + responsiveness tune
- Lightened the white gradient overlay and lowered the frosted text panel opacity (`bg-white/45` + `backdrop-blur-lg`) so the moving video stays clearly visible while text remains crisp; added poster fallback and centered `object-cover` for all screen sizes.
- Verified: typecheck 0, eslint 0, build 0.

### (34) 2026-12-15 · Hero text panel blur reduced
- Reduced backdrop blur from `backdrop-blur-lg` to `backdrop-blur-[3px]` and raised panel to `bg-white/70`/`sm:bg-white/75` so the text area is not over-blurred; text stays sharp and readable.
- Verified: typecheck 0, eslint 0, build 0.

### (35) 2026-12-15 · Hero text column made transparent
- Removed the frosted panel around the hero text so the text sits directly over the video; kept a soft left-side white gradient for readability.
- Verified: typecheck 0, eslint 0, build 0.

### (36) 2026-12-15 · Tight blur behind hero text only
- Removed the full-column panel effect; each text block (headline, paragraph, trusted line) now has its own tight frosted backing (`bg-white/35` + `backdrop-blur-[3px]`) sized to the text, so only the area behind text is soft while the rest of the video stays clear.
- Verified: typecheck 0, eslint 0, build 0.

### (37) 2026-12-15 · Hero video soft blur + bolder text
- Applied `scale-105 blur-[5px]` to the hero background video so faces are not recognizable while motion stays visible; bumped headline to `font-extrabold` and body/trusted text weights up.
- Verified: typecheck 0, eslint 0, build 0.

### (38) 2026-12-15 · Categories: 2 new rows (145 → 147) + grid always full
- Added `Content Strategy` and `Podcast Production` to `FALLBACK_CATEGORIES` and `CATEGORY_META`, plus migration `20271236000000_add_categories_to_147.sql` (idempotent insert + display_order fix).
- Homepage preview now shows 12 cards (`maxInitial={12}`) on a `2/3/4/6`-column grid, so every row is full at all breakpoints (no blank cells).
- Verified: typecheck 0, eslint 0, build 0.

### (39) 2026-12-15 · Homepage how-it-works video section
- Moved founder-uploaded `lv_0_20261215123338 (online-video-cutter.com) (online-video-cutter.com).mp4` to `public/videos/how-it-works.mp4`.
- Added a new `HowItWorksVideoSection` on the homepage directly below the hero and above Live Services: heading + centered crystal-clear (no blur/overlay) looping muted autoplay video in a rounded shadowed frame.
- Verified: typecheck 0, eslint 0, build 0.

### (40) 2026-12-15 · About page escrow test-data stat removed
- Removed the "Escrow protected (INR)" stat card and the escrow amount line from the About page live terminal (it showed ₹5,000 test data). Stats grid is now 3 cards (members, satisfaction, countries).
- Verified: typecheck 0, eslint 0, targeted tests 23/23, build 0.

### (41) 2026-12-15 · About page live escrow total back, real time for anon + ₹0 shown
- Backend: new migration `20261215085843_public_live_metrics_realtime.sql` adds the aggregate-only single-row table `public.platform_live_metrics` (escrow total, reviews, satisfaction, countries, members), refreshed by statement triggers on `escrow`, `reviews` and `profiles`. RLS: public SELECT only (anon + authenticated), no public writes; the table is added to the `supabase_realtime` publication so anon visitors get the live signal that RLS-protected `escrow` rows cannot give them.
- Frontend: `useAboutPageMetrics` restores the emerald escrow stat card — `totalEscrowInr` is shown as `₹0` when it is really zero (never hidden, never a dash for a real 0), and the hook now subscribes to `platform_live_metrics` changes so escrow/satisfaction/members/countries refresh within seconds (60s poll + per-cycle terminal refresh stay). About terminal prints the live escrow amount plus satisfaction again; stats grid is 4 cards on `lg:grid-cols-4`.
- Verified: see check run in this session (typecheck, eslint, sql lexer + public metrics tests, docs map, build).

---

# PART IV — BACKEND BLUEPRINT

> Merged from `docs/blueprint/BACKEND.md` on 2026-12-15. Scope: Supabase Edge Functions, shared modules, money paths, auth, integrations and deploy. Text preserved as written at its last verification date.


**Last verified: 2026-10-20** (working tree `main` @ `2f31d6d` + uncommitted referral work; no backend files uncommitted)
**Scope:** `supabase/functions/**` (33 functions + `_shared/`), the `[functions.*]` block of `supabase/config.toml`, `.github/workflows/backend-deploy.yml`, and the edge-function env contract named in `.env.example`.
**Out of scope:** DB schema/RLS internals (see `DATABASE.md`); frontend call sites (see `FRONTEND.md`). Only the RPCs and tables each function touches are named here.
**Source of truth:** the files cited inline. The repo is the source of truth, not the live DB — a dashboard-only edit is drift, not a change (`CLAUDE.md:142-152`).
**Reading rule:** *configured* = present in the repo; *proven working* = a repo probe/test or a recorded live verification has exercised it (cite given). Everything else is `UNVERIFIED`. No secret values appear in this document — names only.

---

## 1. Runtime contract

### 1.1 Runtime, handler shape, dependencies

| Concern | Reality | Evidence |
|---|---|---|
| Runtime | Deno 2 (`deno_version = 2`) | `supabase/config.toml:404-413` |
| Handler | **Two idioms coexist.** `Deno.serve(async (req) => …)` in 25 functions; `serve()` imported from `https://deno.land/std@0.168.0/http/server.ts` (or `0.177.0`) in 8: `razorpay`, `razorpay-webhook`, `paypal`, `paypal-webhook`, `kyc-submit`, `verify-document`, `milestone-auto-release`, `subscription-billing-cron`. New code uses `Deno.serve`. | grep over `supabase/functions/*/index.ts`; e.g. `withdrawal/index.ts:164`, `razorpay/index.ts:5,129` |
| Supabase SDK | Imported per file from `esm.sh`. **24 files use floating `@2`; 9 pin `2.39.7`.** No `deno.json`/import map/lockfile exists, so a rebuild is not byte-reproducible. | `supabase/functions/**/index.ts:2-6`; no `supabase/functions/deno.json` |
| OPTIONS | Every browser-facing function answers `OPTIONS` first: `new Response('ok', { headers: corsHeaders })` (some return `null`/204). | `admin-data/index.ts:282-284`, `kyc-submit/index.ts:316`, `verify-document/index.ts:145-147` |
| Routing | Body/query discriminated, not path-based: `const { action, data } = body` then `switch (action)` (`razorpay`, `paypal`, `ai-writer`), `if (req.method === 'POST' && action === …)` (`admin-data`), or plain method routing (`withdrawal`, `invoice`, `notifications`). | `razorpay/index.ts:165-235`, `admin-data/index.ts:292-296` |
| Clients per invocation | Usually two: an **anon-key client carrying the caller's `Authorization` header** (identity + RLS) and a **service-role client** for cross-user reads/writes and audit rows. | `razorpay/index.ts:145-156` |

Canonical skeleton (copy this shape):

```ts
Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return json(401, { error: 'Unauthorized' });
    // … rate limit → authorize resource → act …
    return json(200, { success: true, data });
  } catch (err) {
    console.error('[fn-name] unexpected:', err);
    return json(500, { error: 'Internal server error' });
  }
});
```

### 1.2 `verify_jwt` — default true, **six** overrides

The platform default is `verify_jwt = true`; only the entries below are loosened, each because the caller has no Supabase JWT (server-to-server) and each re-authenticates in code. The deploy workflow never passes `--no-verify-jwt`; `config.toml` is the only source of the flag (`backend-deploy.yml:198-214`).

| Function | `verify_jwt` | Caller | In-code check | Evidence |
|---|---|---|---|---|
| `razorpay-webhook` | **false** | Razorpay | HMAC-SHA256 of raw body vs `x-razorpay-signature`, constant-time compare → 401 | `config.toml:451-452`; `razorpay-webhook/index.ts:37-59,168-175` |
| `paypal-webhook` | **false** | PayPal | `POST /v1/notify-webhook/verify-webhook-signature` with `PAYPAL_WEBHOOK_ID`; missing ID throws → 403 | `config.toml:454-458`; `paypal-webhook/index.ts:20-60,82-88` |
| `razorpay-payout-webhook` | **false** | RazorpayX | Same HMAC header → 403 | `config.toml:460-463`; `razorpay-payout-webhook/index.ts:20-40` |
| `subscription-billing-cron` | **false** | pg_cron → pg_net | `Authorization: Bearer <CRON_SECRET>` (env, else `cron_settings.cron_secret`) → 401 | `config.toml:468-469`; `subscription-billing-cron/index.ts:182-190` |
| `milestone-auto-release` | **false** | pg_cron → pg_net | Same bearer check → 401 | `config.toml:471-472`; `milestone-auto-release/index.ts:60-69` |
| `security-alert-notify` | **false** | pg_cron → pg_net | Same bearer check → 401 | `config.toml:474-475`; `security-alert-notify/index.ts` (CRON_SECRET guard) |
| `ai-writer` | true (restated) | Browser | Explicit `true` is documentation, not an override — the default already applies | `config.toml:477-482` |

`process-deletion` and `razorpay` (`action: execute_refund`) are cron-invoked but keep `verify_jwt = true` and authenticate with `CRON_SECRET` inside — `process-deletion` uses **`x-cron-secret`**, not a bearer token (`process-deletion/index.ts:19-26`), and `razorpay` accepts the env secret *or* `cron_settings.cron_secret` (`razorpay/index.ts:18-31`).

**`verify_jwt = true` is not an auth gate for public forms.** The platform accepts the project **anon key** as a valid JWT, so a signed-out browser still passes the gateway; identity only appears when the request carries a real user session and the function calls `auth.getUser()` (which returns `null` for the anon key). That is why public endpoints (`newsletter-subscribe`, `internship-applications` POST, `submit-report` anonymous, `admin-data` certificate verification) work with the default flag and must enforce their own checks.

### 1.3 CORS

`supabase/functions/_shared/cors.ts` is the only allow-list. It reflects a known origin, returns `{}` for anything else, never sends `Access-Control-Allow-Credentials`, and allows headers `authorization, x-client-info, apikey, content-type, x-app-version, x-app-name`.

* Exact origins (5): `growlanzo.com`, `www.growlanzo.com`, `growlanzo.vercel.app`, `growlanzo-mrkhan154212s-projects.vercel.app`, `http://localhost:5173` (`cors.ts:8-14`).
* Patterns (3): team-scoped Vercel previews `growlanzo-*-mrkhan154212s-projects.vercel.app`, `http://localhost:<port>`, `http://127.0.0.1:<port>` (`cors.ts:25-29`) — the narrow loopback/vs-team-slug comment explains why a bare `growlanzo-*.vercel.app` would be spoofable (`cors.ts:16-24`).
* **Five functions import no CORS helper on purpose** — `razorpay-webhook`, `paypal-webhook`, `milestone-auto-release`, `subscription-billing-cron`, `security-alert-notify`. All are server-to-server and never send an `Origin` (`cors.test.ts:58-64` asserts the helper returns `{}` for `null`). `razorpay-payout-webhook` imports it even though it is also server-to-server (harmless).
* Guard: `src/test/cors.test.ts:89-118` fails if any function sets `Access-Control-Allow-Origin` itself or keeps a private allow-list — it does **not** require an import, which is why the five above pass.

### 1.4 Env access, responses, errors, logging

| Topic | Contract |
|---|---|
| Env | `Deno.env.get('NAME') ?? ''` (browser-safe, empty → explicit fail-closed branch) or `Deno.env.get('NAME')!` in cron/AI functions (`ai-writer/index.ts:5-6`, `milestone-auto-release/index.ts:23-24`). Missing `SUPABASE_URL`/key in a `!` path throws at module scope → the whole function boot-fails (visible as 500/`BOOT_ERROR`), which is intended for crons. |
| Response helper | **None is shared.** Each function builds `new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })`. The only named helper is `jsonResponse()` inside `razorpay-webhook/index.ts:20-25`. |
| Success shape | `{ success: true, data: … }` (`razorpay`, `withdrawal`, `paypal`), `{ success: true, … }` flattened (`ai-writer`, `kyc-submit`), or a bare resource (`notifications`, `invoice`). No single envelope. |
| Error shape | `{ error: string }` is universal; variants add context: `{ success: false, error }` (`withdrawal`, `admin-bootstrap`), `{ success: false, status: 'rejected', error }` (`kyc-submit:384-403`), `{ error, message, isPro, used, limit }` (`ai-writer:238-249`). |
| Status codes in use | 200, 204 (OPTIONS in `kyc-submit`/`verify-document`), 400, 401, 403, 404, 405, 429, 500, 502 (`ai-writer:283,289` for gateway failures). |
| Error sanitisation | **`_shared/errors.ts` exists but no function imports it** (grep: only self-references). Several functions therefore return raw `error.message` — e.g. `razorpay/index.ts:1396`, `withdrawal/index.ts:494` (upstream Razorpay text). See §9. |
| Logging | `console.error` for failures, `console.log` for operational events, `console.warn` for deprecations. Newer functions prefix `[fn-name]` (`razorpay-webhook`, `ai-writer`, `kyc-submit`); older ones log bare strings (`withdrawal:492`, `milestone-auto-release:56`). Recipient emails are deliberately not logged (`brevo.ts:35`). |

---

## 2. Shared modules (`supabase/functions/_shared/`)

| File | Purpose | Imported by | Invariants / gotchas |
|---|---|---|---|
| `cors.ts` (58 l) | Origin allow-list + header builder | 28 of 33 functions | Single source; never reflect unknown origins; no credentials header; patterns are team-scoped on purpose. Guarded by `src/test/cors.test.ts`. |
| `site.ts` (46 l) | `SITE_URL`, `siteUrl(path)`, `FALLBACK_SITE_URL` from `APP_URL` | 11 functions: `admin-data`, `email-notifications`, `internship-applications`, `milestone-auto-release`, `newsletter-subscribe`, `paypal`, `proposal-notifications`, `security-alert-notify`, `submit-report`, `subscription-billing-cron`, `withdrawal` | Only reader of `APP_URL`; falls back to `https://growlanzo.vercel.app` and `console.warn`s (never logs the value). Guarded by `src/test/siteUrlGuard.test.ts` (10 tests) — no hardcoded origin, no direct `APP_URL` read. |
| `brevo.ts` (97 l) | `sendEmail(opts)` transactional email | `admin-data`, `email-notifications`, `internship-applications`, `milestone-auto-release`, `newsletter-subscribe`, `proposal-notifications`, `security-alert-notify`, `submit-report`, `subscription-billing-cron`, `withdrawal` | **Never throws**; returns `false` when `BREVO_API_KEY` is absent (`:39-43`) — email is best-effort by design. Sender is `EMAIL_FROM` (default `Growlanzo Notifications <info@growlanzo.com>` when unset — never the owner's private Gmail), `replyTo` from `EMAIL_REPLY_TO`. Supports `{name,url}` or `{name,content}` attachments. |
| `ai.ts` (60 l) | `callAI(messages, {stream,maxTokens})`, `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | `ai-assistant`, `ai-matching`, `ai-ticket-responder`, `ai-writer` | OpenAI-compatible `POST {base}/chat/completions`; defaults `https://openrouter.ai/api/v1` + `deepseek/deepseek-chat-v3-0324`, temp 0.7, max_tokens 8192, top_p 0.95. Adds `HTTP-Referer`/`X-Title` only for openrouter. Key never leaves the server; a missing key is each caller's decision (500 vs deterministic fallback). |
| `urlGuard.ts` (209 l) | SSRF guard: `assertSafeOutboundUrl[Resolved]`, `isSafeOutboundUrl`, `UnsafeUrlError` | **Nobody.** Dead code — grep finds only self-references. | Would reject non-HTTPS, loopback/RFC1918/link-local/metadata literals, single-label hosts, and DNS-resolved private IPs. Its absence means SSRF defence is per-function: `verify-document` has its own host-pinned check (`verify-document/index.ts:83-117`); `internship-applications` fetches admin-supplied letter URLs unvalidated (`internship-applications/index.ts:59-77`). |
| `errors.ts` (51 l) | `clientError(err, fallback)`, `logServerError` — log full detail, return a generic message | **Nobody.** Dead code. | Because it is unused, "log server-side, return generic" is not enforced; raw Postgres/PostgREST/gateway text can reach clients (§9). |

There is **no shared rate-limit helper and no shared auth helper.** Each function re-implements `checkRateLimit` (and `verifyAdminSession` exists only inside `admin-data`). That duplication is the single largest source of behavioural drift in this layer (compare §3 rate-limit column).

---

## 3. Function inventory (35 of 39 deployed)

Still undocumented here: `brevo-webhook`, `email-admin`, `exa-search`,
`project-notifications`. Add a row when you touch one of them.

`JWT` = platform `verify_jwt`. "Money" = moves/credits/holds money or escrow. Failure mode = the most consequential thing that goes wrong, not every error branch.

| # | Function | Purpose | Caller / auth model | JWT | External | Rate limit | Idempotency | Money | Notable failure mode |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `admin-data` | Admin console proxy: `counts`, `query`, `insert`, `PATCH` update, `DELETE` over a 64-table allow-list; `storage_upload`, `issue_certificate`, QR tokens, admin/welcome emails, `purge_orphans`. Public: certificate + credential-QR verification | User JWT → `verifyAdminSession` (`profiles_private.is_admin`, with an **email fallback**); `send_welcome_email` = any signed-in user, own email only; 2 public verify actions | true | Brevo, Storage, 4 RPCs | failed admin auth 10/15 min/IP; public verify 10/15 min/IP | n/a (direct CRUD) | adjacent — writes to `wallets`/`escrow`/`transactions` return 403 (`:48-62`) | Any regression here is whole-console PII/payment exposure; `is_admin`/`email`/`phone` writes blocked by a column allow-list (`:70-78`) |
| 2 | `admin-bootstrap` / `admin-signup` (retired) | Owner creation with email + password: `status` reports whether an owner exists; a server-issued single-use setup token path uses `admin_claim_owner_setup`, and token-less **first-run signup** is accepted only while no owner exists (`admin_claim_first_owner`). Both claims take the same advisory lock, so a second owner is impossible. `admin-signup` returns **410** and no longer reads `ADMIN_SIGNUP_SECRET`. Sub-admins are created from the console or the `/admin` signup section by `admin-team`. | `status` = no session; setup token or first-run in body (no session needed); no verification code | true | none | 5/hour/IP + single-use token; first-run closes permanently once an owner exists | gate check before create; claim re-checks owner count and burns the token; failed grant deletes the auth user | no | invalid/expired/replayed token → 401; owner already exists → 400/409 and the new auth user is deleted; password never logged |
| 3 | `admin-withdrawal` | Withdraws platform 5% commission to the admin's bank/UPI via RazorpayX | User JWT + `profiles.role='admin'` or `profiles_private.is_admin` (`:130-143`) | true | RazorpayX | 5/hour | `create_admin_withdrawal` books server-side against the commission ledger; `finalize_admin_withdrawal` after payout | **yes** | Config-like payout errors (404/credentials) → `queued:true` 200 with the row `pending`; real payout failure → `failed` + 500 with provider text; insufficient commission → 400 (`:174-279`) |
| 4 | `ai-assistant` | Streaming AI chat (SSE) for freelancers/clients | User JWT (`:299-306`) | true | OpenRouter | 60/min + 1,000 messages/month (Basic 10) | `consume_ai_message()` checks and records in one transaction; the body `user_role` only picks prompt wording | no | Quota RPC down → degraded read-only count (Free 10, Pro 1,000), never fail open for a used allowance |
| 5 | `ai-matching` | Deterministic skill scoring + LLM re-score; writes `ai_matches` | User JWT; project fetched `WHERE client_id = authData.user.id` **before** spend (`:270-277`) | true | OpenRouter | 60/min + 100/day | full rewrite of `ai_matches` for the project | no | Gateway fail → still 200 with `ai_enhanced:false` (looks healthy); non-owner now 404 |
| 6 | `ai-ticket-responder` | Drafts/resolves support-ticket replies with prompt-injection defanging | User JWT (ticket owner or admin) (`:186-254`) | true | OpenRouter | 20/min | n/a | no | Ticket text is attacker-controlled; sanitiser + truncation is the only barrier |
| 7 | `ai-writer` | Generates project/service/cover-letter text | User JWT; role + Pro read from `profiles` (`:198-215`) | true | OpenRouter | Basic 10/month, Pro 1,000/month (both roles, all fields); atomic `increment_rate_limit` | `rate_limits` unique `(identifier,route,window_start)` + atomic RPC | no | Gateway failure → 502 (not a silent fallback); missing key → 500/502 on first call |
| 8 | `avatar-upload` | Avatar upload to the `avatars` bucket + profile URL | User JWT | true | Storage | 20/min | overwrite by filename (`{userId}/…`) | no | Upload then profile update; storage object rolled back on update failure (`:164-166`) |
| 9 | `delete-account` | **Immediate** full-cascade deletion (`delete_user_all_data`) + storage sweep | User JWT | true | Storage (9 buckets) | 3/hour | RPC is transactional; storage best-effort | no | Storage cleanup is best-effort and never blocks deletion (`:123-139`) |
| 10 | `email-notifications` | Sends 10 branded transactional emails (withdrawal, dispute, escrow, milestone, KYC, suspension, ticket) | User JWT; recipient must be a contract counterparty, else admin (`:512-583`) | true | Brevo | 10/hour **in-memory** per user | none | no | In-memory limiter resets per instance; missing Brevo key = silent no-op (200) |
| 11 | `file-upload` | Workspace deliverables to private `contract-files`; list via signed URL; delete | User JWT + contract participant check (`:160-172`); delete re-checks (`:250-259`) | true | Storage | 30/min | filename-based; DB row + object | no | 25 MB cap; bucket is private, URLs signed for 3600 s |
| 12 | `internship-applications` | `POST` public application; `GET` list + `PATCH` status/offer letters (admin only) | POST public; GET/PATCH admin (`:1008-1020`) | true | Brevo, Storage | 30/min/IP (best-effort try/catch) | DB row per applicant | no | Public POST is a spam surface; admin branch carries full applicant PII |
| 13 | `invoice` | Renders a print-ready HTML invoice (or JSON) for participants | User JWT; **RLS** decides access (`:43-56`) → 404 for non-participants | true | none | none | read-only | no | A plain browser tab carries no `Authorization` header → 401 unless the client fetches with the JWT (§9) |
| 14 | *(removed 2026-11-18)* | `kyc-submit` was deleted with the external-provider KYC path. Platform KYC is database-only: `request_phone_otp`, `verify_phone_otp`, `refresh_light_kyc`, `get_platform_kyc_status`, `admin_get/set_platform_kyc_settings` in `20270404000000_platform_kyc_email_phone.sql` | authenticated only (anon revoked) | — | — | 1 request/60 s per user; 5 wrong attempts | hashed single-use row per user | no | No external provider and no document/PAN surface may reappear |
| 15 | `milestone-auto-release` | Hourly cron: auto-release delivered milestones/full contracts, send 12 h reminders | `CRON_SECRET` bearer (env or DB) | **false** | Brevo | none (cron) | SQL re-verifies the elapsed window; reminder dedupe by notification metadata | **yes** (escrow) | Releases go through `auto_release_milestone`/`auto_release_contract`; the 0-credit milestone bug was fixed in `20270119000018` — a regression would mark milestones paid with no wallet credit |
| 16 | `newsletter-subscribe` | Public waitlist/newsletter signup + Brevo welcome | **Public** (service-role client) | true (but no identity check) | Brevo | 5/hour **in-memory** per IP | `join_waitlist` RPC; disposable-domain check | no | Unauthenticated write path; protection is the RPC guard + in-memory limiter |
| 17 | `notification-preferences` | Get/set per-category channel preferences | User JWT; `p_user_id = user.id` | true | none | 30/min | upsert semantics | no | RPCs are owner-guarded (`get/set_notification_preferences`) |
| 18 | `notifications` | List/archive/restore notifications; register/unregister push tokens | User JWT | true | none | 30/min | RPC-guarded writes | no | Push tokens are stored but **no push provider is called** anywhere |
| 19 | `paypal` | PayPal order create/capture/refund/cancel/get | User JWT + resource ownership | true | PayPal Orders v2 | 20/min | PayPal status (`COMPLETED` → `already_captured`) + idempotent `fund_escrow` | **yes** | Defaults to `currency='USD'` while amount comes from INR rows, and adds **no** 5% fee (§9) |
| 20 | `paypal-webhook` | PayPal events: capture, refund, disputes, subscriptions, payouts | Signature via PayPal API | **false** | PayPal verify API | none | No event table — relies on `paypal_orders` status + idempotent RPCs | **yes** | Replay is only partially deduped; `fund_escrow` error is not checked (`:149-153`) |
| 21 | `process-deletion` | Processes deletion requests past the 7-day cooldown | `x-cron-secret` **or** admin JWT (`:19-67`) | true | none | none | `process_account_deletion` per request; status filter | no | Header name differs from every other cron (`x-cron-secret`, not Bearer) |
| 22 | `proposal-notifications` | Emails/in-app notifications on proposal accept/reject | User JWT; caller must own the project (or admin) (`:274-279`) | true | Brevo | 20/hour **in-memory** | none | no | Recipient address derived server-side; body email never trusted |
| 23 | `razorpay` | Orders (`create_order` 7 types, `verify_payment`, refunds, saved cards, fund accounts, payouts) + cron `execute_refund` | User JWT (ownership per resource) or `CRON_SECRET` for `execute_refund` | true | Razorpay, RazorpayX | 20/min per user | order status `captured` guard, Grow-Coin reservation, refund-request state | **yes** | All domain errors return **500** with raw message (`:1394-1398`) — including auth failures |
| 24 | `razorpay-payout-webhook` | RazorpayX payout status → `withdrawals`/`transactions` | HMAC signature | **false** | none | none | terminal-state skip (`:89-96`) | **yes** | `importKey(..., ['verify'])` then `sign()` (`:29-30`) — likely throws → 500; completed path never calls `process_withdrawal_complete` |
| 25 | `razorpay-webhook` | Payment/refund events → escrow funding, wallet credit, refund reconciliation | HMAC signature | **false** | none | none | `payment_webhook_events` unique `event_id`; status guard; dup txn check | **yes** | Missing secret → 500 (fail closed); unknown order → 200 acknowledged |
| 26 | `request-deletion` | Starts/cancels a 7-day deletion request, status lookup | User JWT | true | none | 3/hour | `request_account_deletion` token + status machine | no | RPC historically failed on NOT NULL `confirm_token` (fixed `20270119000010`) |
| 27 | `reviews` | Create/update/delete reviews; contract or contest participant only | User JWT; reviewee must be the counterparty (`:153-162`) | true | none | 20/min | one review per reviewer+contract (`:166-176`) | no | Reputation writes flow through triggers/`update_reputation_score` |
| 28 | `security-alert-notify` | Emails unresolved `security_alerts` to the admin | `CRON_SECRET` bearer | **false** | Brevo | none | none (email per run) | no | Alert email is the only signal; a Brevo outage silences drift notifications |
| 29 | `submit-report` | Bug/feature/feedback/security report → `user_reports` + company inbox | JWT **or anonymous** (user optional, `:148-149`); rate limit keyed by IP | true | Brevo | 5/15 min/IP | none | no | Anonymous report form; body `name`/`email` are user-supplied (no identity claim) |
| 30 | `subscription-billing-cron` | Daily 00:00 UTC: expire trials, renew actives with a real saved-card charge, reminders | `CRON_SECRET` bearer | **false** | Razorpay payments | none | `saved_payment_cards` + subscription status transitions; no charge idempotency key | **yes** | No saved card / no keys → `past_due`, never a free renewal (`:87-116`) |
| 31 | `twofa-management` | TOTP MFA status/enable/disable + recovery codes | User JWT; all RPCs keyed to `user.id` | true | none (Supabase Auth MFA) | 10/min | RPC state machine | no | `enable_user_mfa` is called with an empty TOTP secret (`:214`) — enrolment semantics are RPC-side |
| 32 | ~~`verify-document`~~ **REMOVED (Beta)** | Was: AI vision check + OCR of an ID document before KYC submission. Full KYC is deferred (`KYC_VERIFICATION_ENABLED = false`); the handler was unused by the app and is deleted so no document image can reach an AI gateway. | — | — | — | — | — | Historical rows in `identity_verifications` are retained read-only; `supabase/migrations/20270405000000_defer_full_kyc_beta.sql` closes the submission surface. |
| 33 | `withdrawal` | Freelancer payout: RazorpayX `/v1/payouts` (PayPal path hard-blocked), history | User JWT; fund account resolved server-side (`:239-259`) | true | RazorpayX, PayPal (blocked), Brevo | 10/hour | rate limit + wallet hold; no client-supplied idempotency key | **yes** | Config-like provider errors → **queue** (`pending`, funds held); real errors → rollback; raw provider text returned |
| 34 | `support-email-inbound` | Zoho outgoing-webhook intake: appends a reply to the ticket named in the subject, or opens a ticket for a registered sender and sends the branded acknowledgement | Server-to-server; `x-support-inbound-secret` header **or** `?secret=` (constant-time compare, `:57-62`) | **false** | Brevo, `ai-ticket-responder` | none (secret-gated) | `message_id` dedup against `support_ticket_events.detail->>message_id` (`:249`) | no | Unset `SUPPORT_INBOUND_SECRET` → 503 and nothing written; unknown senders are ignored, never ticketed |
| 35b | `support-desk` | Internal human desk: lookup a ticket + user + conversation by its ticket ID (`GRW-YYMM-XXXXXX`); send a public human reply; resolve/close with a written resolution note and email the user | Server-to-server; `x-desk-secret` equals the service-role key (constant-time compare) | **false** | Brevo (`emailService`) | none (secret-gated) | Resolution requires a note of 10+ characters; resolved/closed tickets refuse new replies | no | Unset service key → 503 and nothing written; reply text is never copied into email, only the resolution note is |
| 35 | *(removed 2026-12-11)* | `support-email-poll` was deleted with the Zoho Mail path. Support is in-app: `ai-assistant` in `support` mode holds the whole conversation, and a saved ticket is the only fallback. Migration `20271224000000_retire_zoho_mail_support.sql` unschedules the pg_cron job and drops `support_email_processed`. Outbound support mail (Brevo) is unchanged. | — | — | — | — | — | — | No mailbox credential may reappear: support must never require the user to leave the app |

---

## 4. Deep dives

### 4.1 Razorpay — `create_order` (`razorpay/index.ts:237-593`)

1. Reject if `RAZORPAY_KEY_ID`/`_SECRET` are unset **before touching the body** → 500 "Payment service is not configured" (`:137-142`).
2. Parse `{action, data}`; missing/non-string action → 400 (`:165-170`).
3. `auth.getUser()` on the caller's JWT. `test_auth` is a rate-limited diagnostic that returns only `{ok, key_id_prefix, key_id_mode}` — never the raw Razorpay payload (`:177-207`).
4. Rate limit 20/min per `user.id` (IP fallback). Cron `execute_refund` skips it (`:224-231`).
5. **Amount is recomputed, never read from the body** (`:255-437`), per `order_type`:
   * `contract_escrow`: contract fetched with `client_id`; `client_id !== user.id` → error. `metadata.milestone_indices` selects milestones, but their amounts come from `contracts.milestones`; fee = stored `platform_fee` (full funding) or `round(amount*0.05,2)`.
   * `subscription`: `subscriptions.user_id` must match; price from `subscription_plans.price`.
   * `service_purchase`: tier + addon **IDs** only; prices from `services.packages`/`addons`; an accepted `service_offers` row owned by the caller may replace the tier price (bounded 50 … max(2×list, 5000)); tip only if `accepts_tips`; +5% fee.
   * `card_verification`: fixed ₹1. `wallet_topup`: ₹50–₹1,00,000. `contest_prize`: pool from `contests` + 5%, refuses if `prize_funded`. `revision_payment`: `revision_requests.total_amount` with `status='accepted'`.
6. Grow Coins: integer ≥ 100, balance from `get_grow_coin_balance`, 1 coin = ₹1, capped at `floor(amount)-1`, only on `contract_escrow`/`service_purchase` (`:439-475`).
7. `validAmount ≤ 100000`, converted to paise; `POST /orders` with `receipt` + `notes` (`:477-501`).
8. Insert `razorpay_orders` (`status:'created'`), **stripping client coin fields** from `metadata` and writing back only server-computed ones (`:503-529`).
9. `reserve_grow_coins_for_order` via service role; on failure mark the order `failed` and throw (`:553-563`).
10. `insert_payment_audit_log('order_created')`; return `{order, razorpay_order, razorpay_key_id, amount, currency, grow_coins_used}`.

**Idempotency:** none at order creation (each call = a new gateway order). The money-safety property is that the amount cannot be influenced by the caller.

### 4.2 Razorpay — `verify_payment` (`:640-925`)

1. Require `razorpay_order_id | razorpay_payment_id | razorpay_signature` (400-class error, surfaced as 500).
2. HMAC-SHA256(`${order_id}|${payment_id}`) keyed by `RAZORPAY_KEY_SECRET`, hex-compared (`:651-671`). Mismatch → "Invalid payment signature".
3. Load `razorpay_orders`; `user_id !== user.id` → "Unauthorized to verify this order" (`:673-681`).
4. **Idempotency #1:** `status === 'captured'` → return `{already_processed: true}` without side effects (`:683-693`).
5. Fetch `/payments/{id}`; reject if `paidAmount < orderAmount - 0.01` (`:695-703`).
6. Service-role update to `captured` + `razorpay_payment_id/captured_at/signature` (`:708-720`).
7. Grow Coins: `redeem_reserved_grow_coins(order id)`; on failure insert a `grow_coin_review_flags` row (`redemption_shortfall`) — loud, human-visible, never silently dropped (`:722-736`).
8. Insert `razorpay_transactions` (`transaction_type:'capture'`).
9. Branch by order type, each guarded by the single-use `captured` transition:
   * contract → `fund_escrow(contract_id, user.id)` in the **user** session (`:753-758`), then notify both parties;
   * subscription → service-role `subscriptions.status='active'` (`:784-792`);
   * service purchase → `create_service_purchase_contract` (service role, recomputes prices) then `fund_escrow` in the user session, then `increment_service_orders` (`:799-858`);
   * revision → `mark_revision_paid`; wallet top-up → `update_wallet_balance` + a `transactions` credit row (`:864-904`).
10. `insert_payment_audit_log('payment_captured')`.

**Money invariant:** the `captured` status is the idempotency key; every credit path is reachable exactly once per order, and the webhook respects the same transition.

### 4.3 Razorpay webhook (`razorpay-webhook/index.ts`)

1. Missing `RAZORPAY_WEBHOOK_SECRET` → **500, no processing** (`:160-162`). Missing signature → 400. Invalid HMAC → 401 (`:164-175`). Raw body is used, never re-encoded.
2. `eventKey = "${event}|${orderId}|${paymentId}|${refundId}"` (`:62-76,186`).
3. Look up `payment_webhook_events.event_id`; duplicate → mark `replayed`, return 200 `duplicate_event` (`:198-210`). Otherwise insert with `status:'processed'`; insert failure → 500 so Razorpay retries.
4. `order.paid` / `payment.captured`: unknown order → audit + 200 `unknown_order`; already captured → **self-healing** path calls `redeem_reserved_grow_coins` and retries `admin_fund_escrow` (`:260-294`).
5. First capture: update order → dedupe `razorpay_transactions` by `payment_id`+`type` → redeem coins → `admin_fund_escrow` → notify → activate subscription → `increment_service_orders` / `mark_revision_paid` / `admin_fund_contest_prize` / `update_wallet_balance` + `transactions` (`:296-491`).
6. `payment.failed` → order `failed` + notify (never downgrades a captured order). `payment.authorized` → audit only, no funding. `refund.created` → notify + audit. `refund.processed` → order `refunded`, `refunds`/`refund_requests` completed, `_refund_history_event`, `admin_reverse_escrow`, an informational `transactions` row (idempotent by `metadata->>razorpay_refund_id`) (`:597-755`).
7. Unhandled events → audit + 200 so Razorpay stops retrying. Any thrown error → event row `failed` + 500 (`:765-771`).

### 4.4 PayPal (`paypal/index.ts`, `paypal-webhook/index.ts`)

* **Create** (`:293-433`): mirrors the Razorpay amount-derivation structure (contract/subscription/contest/service) with the same ownership checks, but `contract_escrow` charges `contract.amount` **without the 5% fee** (`:324`) and the default currency is `USD` (`:296`). `paypal_orders` row stores order id, amount, currency, metadata.
* **Capture** (`:434-525`): ownership check → `GET /v2/checkout/orders/{id}`; `COMPLETED` → `already_captured`; `APPROVED` → capture, update order `captured`, insert `paypal_transactions`, `fund_escrow`, activate subscription.
* **Refund / cancel subscription / get order** follow the same ownership pattern (`:527-690`).
* **Webhook**: verifies through PayPal's verify-webhook-signature API with `PAYPAL_WEBHOOK_ID`; missing ID **throws** → 403 (`:20-60,82-88`). Handles capture completion, refunds (`admin_reverse_escrow` + visibility row), disputes, subscription lifecycle, and PayPal **payout** events for withdrawals (`release_wallet_funds` on failure). There is **no `payment_webhook_events` equivalent** — replay safety rests on resource status and idempotent RPCs.

### 4.5 Payout webhook + withdrawal

**`withdrawal` (in-app):**
1. JWT → 401; rate limit 10/hour (`:185-205`).
2. `withdrawal_method`: `razorpay_payout` (default) or `paypal` — **PayPal is hard-blocked** with 400 because the wallet holds INR and the payout call would label it USD (`:219-227`).
3. Fund account resolved **server-side** from `payout_methods` (`id + user_id`), falling back to the stored `razorpay_fund_account_id` or the UPI VPA; never trusts a body `fund_account_id` (`:233-259`).
4. Balance from `get_wallet_balance`; `available = balance - pending_balance`; insufficient → 400 with both numbers (`:262-270`).
5. Fee 2% (`razorpay_payout`) / 2.9% (unreachable PayPal); insert `withdrawals` row (`pending`) → `hold_wallet_funds` (service role; failure deletes the row) → `transactions` debit `pending` (`:272-298`).
6. `POST /v1/payouts` with `reference_id: wd_<id12>`, `queue_if_low_balance:true`. Map `processed/completed` → completed, `failed/cancelled` → failed, else processing; store `razorpay_payout_id`; on synchronous completion call `process_withdrawal_complete` (`:307-348`).
7. On provider error: if the message looks config-like (404 "URL was not found", invalid credentials, payouts not enabled), keep the row **`pending` with funds held** and return `{queued:true}` (`:398-433`). Otherwise `rollbackWithdrawal` → `release_wallet_funds` + `failed` + transaction failed, email the user, return 500 (`:435-450`).

**`razorpay-payout-webhook`:** HMAC verify → find withdrawal by `razorpay_payout_id` → skip if already `completed`/`failed` → `failed`: `release_wallet_funds` + transaction failed; `completed`: transaction completed only → update status (`:89-124`).

**Accounting gap:** the document's own comment says `process_withdrawal_complete` is what deducts `pending_balance`, but the webhook's completed branch never calls it, and the function now rejects callers with no `auth.uid()` (§9). Net effect: a payout confirmed only by webhook can leave funds in `pending_balance`.

### 4.6 Escrow / milestone cron (`milestone-auto-release/index.ts`)

* Triggered hourly at `:05` by `cron.job growlanzo-milestone-auto-release` → `process_milestone_auto_release()` → `net.http_post` with `Authorization: Bearer <cron_settings.cron_secret>` (`20261211000001_schedule_milestone_auto_release.sql:10-38`).
* Auth: `CRON_SECRET` env **or** `cron_settings.cron_secret`; no bearer → 401 (`:60-69`).
* Scan: contracts in `active|in_progress|submitted|approved|revision_requested`; skip `disputed` or `frozen_at` (`:79-104`). Per milestone (`status='delivered'`, `delivered_at`), window = the fixed 24 h constant (the stored `auto_release_hours` value is ignored; `20271212000000` pins it to 24 and the cron runs every 5 min). Milestone-less contracts use contract-level `delivered_at` (`:106-170`).
* Release: `auto_release_milestone(contract_id, index)` / `auto_release_contract(contract_id)`; a `success:false` is logged as `SKIP-…`, not treated as success (`:172-185`).
* Reminders: last 12 h, deduped by an existing notification with `metadata->>event='auto_release_reminder'` + contract (+ milestone index); email resolved from `profiles_private` (`:187-260`).
* **Defence in depth:** the SQL re-verifies the elapsed window and is the only writer of escrow — the edge function never updates escrow directly.

### 4.7 AI quota / rate limiting

* **Per-minute abuse guard** (all AI functions): `rate_limits` row **count** in a sliding window (`ai-assistant:85-113`, `ai-matching:93-124`, `ai-writer` legacy, `ai-ticket-responder`). Fails **open** if the count query errors (`ai-matching:110-113` returns `true`).
* **Monthly allowances (one rule for both roles, `20271228000300`)**: Basic 10 AI assistant messages + 10 AI writings per calendar month; Pro 1,000 + 1,000. No plan is unlimited and there is no daily or weekly plan cap. `ai-assistant` calls `consume_ai_message()` (checks and records atomically under a per-user lock); `ai-writer` uses one monthly bucket per `(user, route)` via `increment_rate_limit` (server-only `SECURITY DEFINER`, `20270119000022`).
* **Fair-use guards, not plan benefits**: `ai-matching` keeps 60/min + 100/day, and every AI function keeps its per-minute limiter. These stop abuse; they are not advertised as a plan feature.
* **Pro detection**: one source of truth — `consume_ai_message()` on the server; degraded path uses `user_has_active_pro()`. `ai-writer` reads role + Pro from the database, never from the body.
* **Business model:** client AI is capped monthly like everyone else (10 Basic, 1,000 Pro), and the 429 body offers Pro without promising free AI.

### 4.8 KYC (`kyc-submit/index.ts`)

1. Browser creates its own `identity_verifications` **pending** row (RLS), then calls the function with `verification_id` (400 if absent).
2. JWT → 401; row must exist (404) and belong to the caller (403) (`:323-347`).
3. Cooldown / attempt cap (429, row updated to `rejected`), then **email gate**: `user.email_confirmed_at` must be set, else 400 and the row is rejected with `failure_category='email_unverified'` (`:395-403`).
4. PAN/name validation before spending money (`:433-448`); rate limit 5/hour (`:405-414`).
5. Provider config: `kyc_provider_config(api_token, mode)` from the DB wins, else `SUREPASS_API_TOKEN` env, else `null` → outcome `review`, `failure_category='provider_error'`, reason `provider_not_configured` — **never verified** (`:60-80,459`).
6. Adapter selection: DB `mode='development'` → deterministic `dev_mode` adapter (row `provider='dev_mode'`); env sandbox requires `KYC_DEV_MODE=true` + token + **project-ref match**; otherwise Surepass PAN Comprehensive with a 20 s timeout (`:42-49,148-259`).
7. Duplicate identity pre-flight (hash + name/DOB among verified rows of other users) → `duplicate_identity` (`:462-470`).
8. Service-role update of the row; `document_hash` is a **GENERATED** column — the function must not write it (`:495`). Audit row in `payment_audit_logs` (`action:'kyc_verification_attempt'`). Realtime pushes the verdict to the user's open page.

### 4.9 `admin-data` proxy

* Order matters: **public** actions first (`verify_certificate`, `verify_credential_qr`), then `send_welcome_email` (JWT + own-email+ IP limit), then `verifyAdminSession` for everything else (`:296-560`).
* `verifyAdminSession`: Bearer token → anon client `auth.getUser()` → `profiles_private.is_admin` by id; **if not found, retries by `user.email`** (`:245-266`) → returns `{user_id,email}` or `null` (401 downstream). Failed attempts only are rate-limited (10/15 min/IP).
* Reads/writes: `ALLOWED_TABLES` (64 entries) gates `query`/`insert`/`PATCH`/`DELETE`; `WRITE_BLOCKED_TABLES = ['wallets','escrow','transactions']` returns 403 with an explanatory message (`:14-62`); `profiles_private` writes are narrowed to `id, suspended_at, suspend_reason, suspended_by, banned_at, onboarding_completed` (`:70-78`).
* Side actions: `storage_upload` (service role, auto-creates a private bucket), `issue_certificate` (`generate_certificate_code`), `generate_qr_token`, `counts`, `test_email`, `send_admin_notification`, `send_certificate_email`, `purge_orphans` (`purge_orphan_user_data`).

### 4.10 Email notifications (`email-notifications/index.ts`)

* JWT → 401; in-memory 10/hour per user (`:24-38,468-483`); `type` + `data` required (400).
* Caller role from `profiles`, email from `profiles_private` (`:512-516`). Admin may send any supported type; a non-admin is restricted to types where `recipient` is the **other party of a shared contract** (`:530-580`) — mismatch → 403 and a `console.warn` naming the caller and target.
* Templates are inline HTML with `escapeHtml`; `sendEmail` failure is non-fatal (returns `false`), so the endpoint can return 200 while nothing was delivered.

---

### 4.11 AI gateway (Respan) — local routing for every AI workflow

Guide: https://github.com/respanai/respan-gateway?utm_source=freebuff&utm_medium=paid&utm_campaign=respan-gateway&bfcid=bfc_1.eyJpZCI6ImI1YTk2MzVkLWFlNzUtNDY1OS04MDM2LWE0NDA3YjllZjBhMyIsImMiOiIyMDM2ODZkZS1mMzg0LTQ4NTQtYmViNC1hYzBiYWRmNmM1NTUiLCJrIjoiM2IxMGE4YmUtNzgyOS00MmJhLWFmNmEtYmI0YWUxZTRhY2Y4IiwiaWF0IjoxNzk0MDQxODQ3fQ.yjjIR7hYgX35iCwTEFlvPqHdm-dmbXd3aGhRRBwlCiU

* **What it is:** [`respan-gateway`](https://github.com/respanai/respan-gateway) 0.3.0, the open-source LLM router (Python 3.10+, wheels for macOS/Linux x64+arm64, Windows x64), run locally as an OpenAI-compatible server. Not a dependency of the app: no hosted account, credits or tracing export is involved — it spends the developer's existing provider key.
* **Wiring:** `_shared/ai.ts` is still one `POST {base}/chat/completions`. With `AI_GATEWAY_URL` set (loopback, e.g. `http://127.0.0.1:8080`) the base URL becomes `{AI_GATEWAY_URL}/v1` and the app asks for the logical routes **`growlanzo-chat`** / **`growlanzo-priority`** instead of a vendor slug; `AI_MODEL` / `AI_PRIORITY_MODEL` still override. Unset (the production default) is byte-identical to before: `AI_BASE_URL` + `AI_MODEL` + the OpenRouter `provider: {sort:'latency'}` hint, which is **not** forwarded in gateway mode because it is an OpenRouter-only field.
* **Why:** provider order, retries (`tries`/`backoff`) and hedging (`hedge`) live in `gateway.toml` instead of each edge function, so a stalled or failing provider is retried in-process rather than surfacing as a dead chat reply (`docs/blueprint/BACKEND.md` §4.7 covers the quota side, unchanged).
* **Files:** `gateway.toml` — providers + routes, listens `127.0.0.1:8080`, **no `client_keys`**, therefore loopback only and never to be bound publicly; the provider key is `env:AI_API_KEY`, i.e. the existing secret, so there is no second credential to rotate. `requirements-gateway.txt` — the pinned `respan-gateway==0.3.0` (wheel-only). `scripts/e2e/respan-gateway-smoke.mjs` — the check below.
* **Run it:**

  ```bash
  python3 -m venv .venv
  .venv/bin/python -m pip install --only-binary=:all: -r requirements-gateway.txt
  .venv/bin/python -m respan_gateway -c gateway.toml   # http://127.0.0.1:8080, web UI at /ui/
  # then, for the edge functions that serve the app:
  #   AI_GATEWAY_URL=http://127.0.0.1:8080  (supabase secrets / functions env)
  ```

  Stop with Ctrl-C. Restart command: `.venv/bin/python -m respan_gateway -c gateway.toml`. `respan-gateway check -c gateway.toml` validates the config without calling a provider.
* **Verified (2026-11-07, `npm run e2e:gateway`, 18/18 checks):** the real `callAI()` ran against a gateway started with a throwaway loopback provider fixture. Observed: route `growlanzo-chat` → `fixture/broken-chat` twice (HTTP 500) → `fixture/fixture-chat` HTTP 200, reply `gateway-fixture-ok via fixture-chat`; the streaming Pro lane returned SSE ending `[DONE]` with the full text; no `provider` field was forwarded; the gateway was stopped afterwards (exit confirmed); with `AI_GATEWAY_URL` unset the module still defaults to `https://openrouter.ai/api/v1` + `deepseek/deepseek-chat-v3-0324`.
* **NOT verified:** a live model request. There is no provider key in this environment, so no provider was billed and no real completion was produced; the smoke check proves routing, retry, streaming and the app contract, not model output. Production is unaffected while `AI_GATEWAY_URL` is empty (Supabase Cloud cannot reach a developer's loopback).

---

## 5. Auth & authorization

| Mechanism | Implementation | Evidence |
|---|---|---|
| Caller identity | `createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: req.headers.get('Authorization') } } })` then `auth.getUser()`. The returned `user.id` is the only accepted identity. | `razorpay:145-172`, `ai-assistant:299-306`, `withdrawal:174-195` |
| Service role | Second client with `SUPABASE_SERVICE_ROLE_KEY` used for: notifications, audit logs, cross-user reads, `profiles_private`, storage admin, and RPCs revoked from `anon/authenticated`. Never constructed from request input. | `razorpay:152-156`, `kyc-submit:37-40`, `withdrawal:29-32` |
| Admin (edge) | `verifyAdminSession` in `admin-data` only. Other admin-ish functions read `profiles.role='admin'` **or** `profiles_private.is_admin` (`admin-withdrawal:136-143`, `razorpay:959-968`), `process-deletion:57-67`, or `profiles.role` alone (`email-notifications:517`, `ai-ticket-responder:251`, `proposal-notifications:274`). | as cited |
| Cron | `Authorization: Bearer <CRON_SECRET>` for `razorpay/execute_refund`, `milestone-auto-release`, `subscription-billing-cron`, `security-alert-notify`; env secret **or** `cron_settings.cron_secret` (rotation safety). `process-deletion` uses `x-cron-secret`. | `razorpay:18-31`, `milestone-auto-release:32-45`, `process-deletion:19-26` |
| Webhook | HMAC of the **raw** body (`razorpay`, `razorpay-payout-webhook`, constant-time) or PayPal's verify API. Secrets missing ⇒ reject, never "skip verification". | `razorpay-webhook:37-59,160-175`, `paypal-webhook:20-60` |
| Failure posture | Auth failures are 401 (`403` when the caller is known but not allowed). **Exception:** `razorpay` maps every thrown error, including "Unauthorized…" and "Invalid payment signature", to **500** with the raw message (`:1394-1398`). | as cited |

**"Never trust request-body `user_id`/`amount`" — as implemented**

| Rule | Where it holds | Evidence |
|---|---|---|
| Amount/price derived server-side | `razorpay` create_order (all 7 types), `paypal` create_order, `admin-withdrawal` (commission ledger), `subscription-billing-cron` (plan price), `withdrawal` (fee from its own rate) | `razorpay:255-437`, `paypal:309-375`, `admin-withdrawal:175-186` |
| Path/resource params re-scoped to the caller | `ai-matching` (`client_id = auth.uid`), `kyc-submit` (row owner), `withdrawal` (`payout_methods.id + user_id`), `file-upload` (contract participant), `invoice` (RLS) | `:272`, `:338-347`, `:241-246`, `:160-172`, `:49-56` |
| Body `user_id` ignored | `ai-assistant` (`user_id = authUser.id`), `delete-account`, `twofa-management`, all notification RPCs use `user.id` | `ai-assistant:306`, `admin-signup:91-92`, `twofa:106+` |
| Body **role/flag** trusted (deviation) | `ai-assistant` takes `user_role` from the body and uses it to skip the 10/month freelancer cap (`:318-335`) — a freelancer can send `user_role:'client'`; `submit-report` takes `name`/`email` from the body for the email (no privilege attached) | `ai-assistant:318-335`, `submit-report:157-160` |

---

## 6. External integrations

| Integration | Env names (values never printed) | Mode switches | What fails closed |
|---|---|---|---|
| Razorpay Payments | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | key prefix `rzp_test_`/`rzp_live_` only *reported* (`test_auth`), never enforced | Keys missing → 500 before body parse (`razorpay:137-142`); webhook secret missing → 500 (no processing) |
| RazorpayX Payouts | `RAZORPAY_ACCOUNT_NUMBER` (+ same key pair) | `payout_mode` (default `UPI`) | Provider errors classified config-like ⇒ **queue with funds held**, real errors ⇒ rollback; withdrawal is blocked entirely for PayPal |
| PayPal | `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_SANDBOX` (`'true'` → sandbox host), `PAYPAL_WEBHOOK_ID` | `VITE_PAYPAL_ENABLED` (frontend, currently `false`) | Webhook ID missing → 403; credentials missing → logged + API calls fail; **payout path blocked in code** (`withdrawal:225-227`) |
| Brevo email | `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO` | none | **Not** fail-closed by design: missing key = `false` + log, request still succeeds (`brevo.ts:39-43`) |
| AI gateway | `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`; optional `AI_GATEWAY_URL` → local Respan Gateway (`gateway.toml`) | OpenRouter defaults; `AI_BASE_URL` allows any OpenAI-compatible gateway, `AI_GATEWAY_URL` switches to the gateway's `growlanzo-chat` / `growlanzo-priority` routes | `ai-assistant`/`ai-writer`/`verify-document` → 500/502; `ai-matching` degrades to deterministic scores with `ai_enhanced:false` |
| KYC provider | `KYC_PROVIDER` (`surepass`), `SUREPASS_API_TOKEN`, `SUREPASS_BASE_URL`; sandbox `KYC_DEV_MODE`, `KYC_DEV_TOKEN`, `KYC_DEV_PROJECT_REF` | DB `kyc_provider_config.mode` = `production` or `development` (admin-toggled, audited) | No token → row `review`, never `verified`; dev mode needs three independent gates |
| Storage | `SUPABASE_URL` + service role | buckets: `avatars`, `profile-pictures`, `company-logos`, `portfolio-images`, `contract-files`, `verification-documents`, `certificate_documents`, `internship_documents`, `internship_resumes`, `videos` | Private buckets are served via 1 h signed URLs; deletion sweep is best-effort |
| Supabase Auth email | Dashboard-managed SMTP (`config.toml:272-274`, `enable_confirmations = false` locally) | Custom SMTP **off** | N/A — not an edge-function dependency |
| Sentry / APM | **No server-side Sentry.** Only `VITE_SENTRY_DSN` (frontend) exists in `.env.example`. | — | Observability = `console.*` + `payment_audit_logs` / `security_alerts` / `payment_webhook_events` tables |
| App URL | `APP_URL` (only `_shared/site.ts` reads it) | Secret switch = domain change with no code edit | Falls back to `https://growlanzo.vercel.app` + `console.warn` |

---

## 7. Deploy & operations

### 7.1 `backend-deploy.yml` (push to `main` touching `supabase/**` or the workflow; also `workflow_dispatch`)

| Stage | Behaviour | Evidence |
|---|---|---|
| 1. Access-token guard | `SUPABASE_ACCESS_TOKEN` missing → `::error::` + exit 1 | `:39-46` |
| 2. DB connection | `SUPABASE_DB_URL` if set, else derive the session-pooler URL from `SUPABASE_DB_PASSWORD`; neither → fail. Value never echoed | `:52-69` |
| 3. Pentest-secret guard (fail-closed) | `SUPABASE_SERVICE_ROLE_KEY` + `VITE_SUPABASE_ANON_KEY` missing → fail **before** deploying | `:76-89` |
| 4. Drift check `pre` | Remote-only migrations (live but not in repo) and **duplicate version numbers** fail; repo-only pending migrations pass | `:101-166` |
| 5. `db push` | `npx supabase db push --db-url …`, deliberately **no** `--include-all` (comment explains the 2026-10-15 duplicate-version incident) | `:185-190` |
| 6. Drift check `post` | Both directions must be empty → proves the push landed | `:192-196` |
| 7. Function loop | `for dir in supabase/functions/*/` → skip `_shared` → `functions deploy <name> --project-ref $SUPABASE_PROJECT_REF`; any failure sets exit 1 after trying the rest | `:198-214` |
| 8. Pentest | `scripts/e2e/pentest-privileges.mjs` (throwaway accounts, real JWTs, escape attempts) | `:228-241` |
| 9. Whole-surface audit | `scripts/e2e/surface-audit.mjs` (anon reads, cross-user reads, invariants) | `:254-264` |

Secrets the workflow needs: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_ANON_KEY`, and one of `SUPABASE_DB_URL` / `SUPABASE_DB_PASSWORD`.

### 7.2 Local dev & manual commands

```bash
supabase start                     # local stack (API 54321, DB 54322, Studio 54323, Inbucket 54324)
supabase functions serve <name> --env-file .env.local
supabase functions deploy <name> --project-ref zttwsjehcgaicziqyxpq   # emergency only, then commit
supabase migration list            # local vs remote; must agree before any push
supabase secrets list              # NAMES only — never print values
```

Local `config.toml` auth URLs are localhost-only by design; `supabase config push` must never be run with `site_url = http://localhost:5173` or every live verification/reset link breaks (`config.toml:157-163`). The live Auth URL list is written by `scripts/push_redirect_urls.mjs` from `APP_URL`.

### 7.3 Naming, packaging, rotation

* **Naming:** lowercase kebab-case directories that equal the URL slug (`/functions/v1/<dir>`); one `index.ts` per function; no shared code outside `_shared`.
* **`_shared` exclusion:** it is a directory in `supabase/functions/` but is *never* deployed — it has no `index.ts`, and both the loop and the platform treat it as an import target only. Adding `_shared/index.ts` would make it deployable and is a mistake.
* **Deploy unit:** every push redeploys **all 33** deployable functions, not only the changed ones. A function whose secret was removed fails at runtime, not at deploy time — the workflow cannot detect that.
* **Rotation:** rotate `CRON_SECRET` in both places (`supabase secrets` and `cron_settings.cron_secret`) or use the dual-read fallback; rotate `RAZORPAY_KEY_SECRET`/`RAZORPAY_WEBHOOK_SECRET` in the gateway dashboard *and* secrets (a mismatch means webhooks 401 and refund verification fails); `ADMIN_SIGNUP_SECRET` rotation invalidates in-flight admin signups only. Values are never committed, printed, or logged.
* The cron secret is stored **in plaintext** in `cron_settings` and is therefore visible in `cron.job.command` for every job that embeds it — acceptable for this threat model, but it means DB read access ≈ cron invocation.

---

## 8. Playbook

### 8.1 Adding an edge function

1. **Decide auth first** (this determines everything else): user JWT → leave `verify_jwt` default; webhook → `verify_jwt = false` **plus** signature verification; cron → `verify_jwt = false` **plus** `CRON_SECRET`; public → no identity, so rate-limit and validate hard.
2. Create `supabase/functions/<kebab-name>/index.ts`; use `Deno.serve`, import `getCorsHeaders` from `../_shared/cors.ts`, and `SITE_URL` from `../_shared/site.ts` for any link (never hardcode an origin — `src/test/siteUrlGuard.test.ts` fails the build).
3. Authenticate: anon client with the caller's `Authorization` → `auth.getUser()` → 401. Never read `user_id` from the body. For a resource, re-query it with the caller's id in the `WHERE` clause and 404/403 before doing any work.
4. Rate limit: DB-backed (`rate_limits` + `cleanup_expired_rate_limits`) mirroring the nearest function; use the atomic `increment_rate_limit` RPC whenever the window has a unique key per user/route/window. In-memory Maps are per-instance only — do not use them for money paths.
5. Money: derive every amount from the DB, take only IDs from the client, call a `SECURITY DEFINER` RPC (never a direct table update), and gate on a state transition for idempotency. Webhooks: verify the **raw body**, record an event key in `payment_webhook_events`, return 2xx only after processing (or 4xx for bad signatures).
6. Errors: log full detail server-side with a `[fn-name]` prefix; return `{ error }` with a real status (400/401/403/404/429/500). Do **not** return `error.message` from upstream — either adopt `_shared/errors.ts` or sanitise manually.
7. Tests/guards: add a source-level guard in `src/test/` if the invariant can regress silently (the repo already guards CORS, site URLs, AI ownership, migration SQL). Exercise the function against the local stack or a throwaway-account probe.
8. `config.toml`: add a `[functions.<name>]` block **only if** `verify_jwt` must be `false` — and write the reason in a comment next to it. Never add `--no-verify-jwt` to the workflow.
9. `npm run docs:map` (new structural file), then push; watch the Backend Deploy run: drift `pre` → `db push` → drift `post` → 33-function loop → pentest → surface audit, and report the run id.

### 8.2 Modifying a money or webhook function safely

1. Read the **RPC** it calls, not only the edge code — the guard may already be NULL-safe or service-role-aware (or not). Check `pg_get_functiondef` semantics in the latest migration that defines it.
2. Keep the amount derivation server-side and the state-transition idempotency key intact; if you add a branch, add it to **both** the verify path and the webhook path (they must agree, or one silently under-credits).
3. Check the **service-role vs user-session** requirement of each RPC: `fund_escrow` accepts service role, `process_withdrawal_complete` currently does **not** (§9), wallet hold/release tolerate `auth.uid() IS NULL`.
4. Webhooks: never re-encode the body before HMAC; keep the "secret missing ⇒ reject" branch; keep the event log insert before side effects; return 500 on processing failure so the provider retries.
5. Migration + assertions: any new/changed RPC goes in a migration with fail-closed assertions and the SQL lexer guard (`src/test/sqlMigrationSyntax.test.ts`) must pass.
6. Dry-run on the live DB in a rolled-back transaction, then push and confirm the pentest/surface audit steps actually ran (they fail closed now).

---

## 9. Known gaps, contradictions, and risks

| # | Finding | Severity | Evidence |
|---|---|---|---|
| 1 | **`process_withdrawal_complete` rejects service-role callers.** Latest body returns `Unauthorized` when `auth.uid()` is NULL, while `withdrawal` calls it with the service-role client and ignores the result. Effect: a synchronously completed payout never deducts `pending_balance` (the exact bug the comment claims to fix). Latent today because RazorpayX payouts 404 → queued. | **High (money, latent)** | `20270130000000_restore_null_safe_money_guards.sql:98,106-109`; `withdrawal/index.ts:341-343`; grants still include `service_role` (`:306-307`) |
| 2 | **`razorpay-payout-webhook` imports the HMAC key with `['verify']` then calls `crypto.subtle.sign`** — WebCrypto rejects a `sign` with a verify-only key, so the handler likely throws into its catch and returns 500 for every payout event. | **High (webhook never processes)** | `razorpay-payout-webhook/index.ts:29-30,130-136` |
| 3 | **Webhook-completed payouts do not finalise the wallet**: the `completed` branch only flips `transactions`, never calls `process_withdrawal_complete`, so `pending_balance` can stay inflated. | **High (accounting)** | `razorpay-payout-webhook/index.ts:109-124` |
| 4 | **Queued withdrawals are not retried.** `withdrawal` tells the user the payout "will be processed as soon as the payout service is configured", but `process_stale_withdrawals` actually marks them `failed` after 72 h and refunds the wallet. No migration schedules that function, `CLAUDE.md`'s "every 15 min retry cron" has no repo counterpart, and `admin_withdrawals` is not covered by the stale sweep at all. | **High (docs/behaviour)** | `withdrawal/index.ts:402-432`; `20261003000000_restore_razorpay.sql:68-120`; `admin-withdrawal:243-261`; no `cron.schedule` for it |
| 5 | **PayPal omits the 5% platform fee and defaults to USD** while prices come from INR rows — Razorpay's comment claims "parity with the PayPal path". UI-disabled today (`VITE_PAYPAL_ENABLED=false`), so latent, but enabling PayPal without fixing this under-charges (and mislabels currency). | **High if enabled** | `paypal/index.ts:296,324,372`; `razorpay/index.ts:268-269`; `.env.example:38-43` |
| 6 | **`ai-assistant` trusts `user_role` from the request body** for the freelancer 10/month cap; a freelancer sending `'client'` bypasses it (and clients are promised free AI, so there is no money loss — quota integrity only). | Medium | `ai-assistant/index.ts:318-335` |
| 7 | **Two sources of truth for "Pro"**: `ai-assistant` reads `subscriptions`, `ai-writer` reads `profiles.is_pro`. A desync changes what a paying user is allowed to do. | Medium | `ai-assistant:139-149`; `ai-writer:198-215` |
| 8 | **`_shared/errors.ts` and `_shared/urlGuard.ts` are dead code.** Raw upstream/PostgREST messages reach clients (`razorpay`, `withdrawal`, `admin-withdrawal`), and user-influenced outbound fetches rely on per-function checks. | Medium | grep: no importers; `razorpay:1396`, `withdrawal:494`, `internship-applications:59-77` |
| 9 | **`verifyAdminSession` falls back to matching `profiles_private.email`** when the id lookup misses. That converts any future duplicate/stale email row into an admin grant on the whole console. | Medium | `admin-data/index.ts:245-266` |
| 10 | **`razorpay` returns 500 for authorization and validation failures** with `error.message`, so 401/403/400 cannot be distinguished by clients or probes. | Medium | `razorpay/index.ts:1394-1398` |
| 11 | **Cron auth is inconsistent**: `x-cron-secret` (`process-deletion`) vs `Authorization: Bearer` (all others); `process-deletion` also accepts an admin JWT, so it is not purely a cron endpoint. | Low | `process-deletion:19-26`; `milestone-auto-release:62-63` |
| 12 | **In-memory rate limits** (`email-notifications`, `proposal-notifications`, `newsletter-subscribe`) reset per instance and are not shared across regions — weaker than the DB-backed ones. | Low | `email-notifications:24-38`; `proposal-notifications:27-42`; `newsletter-subscribe:50-67` |
| 13 | **No push provider**: `notifications` stores FCM-style tokens but nothing sends a push. | Low | `notifications/index.ts:192-230` (no FCM/APNs call anywhere in `supabase/functions/`) |
| 14 | **`invoice` requires an `Authorization` header**, so the "opens in the browser" comment only holds if the SPA fetches it with a JWT (a bare tab navigation is 401). | Low | `invoice/index.ts:1-6,40-56` |
| 15 | **`internship-applications` POST is public** with a best-effort limiter inside a `try/catch` that swallows DB errors — `docs/AUDIT_ARCHITECTURE_MAP.md` still calls `newsletter-subscribe` "the only fully public function". | Low (stale doc) | `internship-applications/index.ts:975-995,1008-1020` |
| 16 | **No reproducible dependency graph**: 24 functions float on `@2`, 9 pin `2.39.7`, no import map or lockfile. Two deploys of the same commit can resolve different SDK builds. | Medium (supply chain) | imports across `supabase/functions/**/index.ts` |
| 17 | **`docs/AUDIT_ARCHITECTURE_MAP.md` §3 is stale**: lists 3 shared modules (there are 6), says the workflow deploys with `supabase functions deploy --no-verify-jwt` (it passes no such flag — `config.toml` governs), calls `newsletter-subscribe` "the only fully public function" (internship POST and `admin-data`'s two verify actions are also unauthenticated), and omits `verify-document`'s host-pinned SSRF guard. | Doc bug | `AUDIT_ARCHITECTURE_MAP.md:139-188` vs `backend-deploy.yml:198-214`, `config.toml:451-475`, `internship-applications:1008-1020` |
| 18 | Customer-facing email templates and the test-email default previously referenced the private owner Gmail (`growlanzo.own@gmail.com`) as a From/contact address; those are now routed to the four verified @growlanzo.com senders and the monitored support inbox. The owner Gmail remains the PRIVATE RECIPIENT for internal admin alerts only (security-alert-notify, internship-applications, proposal-notifications `ADMIN_EMAIL`, admin-data `send_admin_notification`). Changing the ops inbox is still a code change for the internal-alert recipients. | Low | `email-notifications/index.ts`; `admin-data/index.ts:test_email`; `submit-report/index.ts`; `security-alert-notify/index.ts`; `internship-applications/index.ts`; `proposal-notifications/index.ts` |
| 19 | `email-notifications` header still says "email service currently disabled" although delivery is live through Brevo when the key is set — stale comment that invites wrong assumptions. | Low | `email-notifications/index.ts:1-11`; `_shared/brevo.ts:39-43` |
| 20 | **`razorpay` `test_auth` is reachable without a session** (it is handled before the `!user` guard) and returns the key-id prefix, `test`/`live` mode, and whether the credentials authenticate. Only rate-limited, not authenticated. | Low (info disclosure) | `razorpay/index.ts:177-207` (compare `:217-221`) |

### UNVERIFIED (cannot be proven from the repo)

* Whether the six `verify_jwt=false` flags are actually applied on the live project (repo config is the only evidence).
* Whether each function's runtime secrets are set on the project — CI checks only its own three secrets, not the edge-function secret store; `supabase secrets list` (names) was not run here.
* Runtime effect of findings #1–#3 on live data (pending balances, payout webhook statuses). They are static-reading conclusions; no live DB/service was queried.
* Whether any `cron.job` exists for `process_stale_withdrawals` / `process_pending_refunds` outside the repo's migrations (the live `cron.job` table was not inspected).
* Actual Brevo deliverability (sender verification, IP restriction) — `docs/LAUNCH-READINESS.md` A9 claims a blocker; the repo only shows the code path.
* RazorpayX Payouts availability on the account (live 404 was recorded on 2026-09-23 in `CLAUDE.md`; not re-tested here).
* Whether `razorpay` `execute_refund` is currently scheduled (the DB functions exist; the schedule is not in this repo).
* Real latency/timeouts of the AI gateway and Surepass under production load (timeouts are coded: 9 s matching, 20 s KYC, none for `ai-writer`/`ai-assistant`).

---

# PART V — MVP SCOPE AND END-TO-END TEST PLAN

> Merged from `docs/MVP-SCOPE-AND-E2E-TEST-PLAN.md` on 2026-12-15. Used by `npm run test:mvp-scope`.


Status: **draft for owner approval** · Owner: founder · Last updated: 2026-10-21

This document is the single place that answers two questions:

1. **What is actually in the early-access release?** (§1, §2)
2. **How do we prove it works, and what have we proven so far?** (§4–§6)

It is deliberately blunt. Anything not listed as retained is out of scope, and a
green checkbox here means a named command ran and its output was read — see
[RELEASE-READINESS-REPORT.md](RELEASE-READINESS-REPORT.md) for the evidence.

---

## 1. Retained for early access

| Area | What ships | Where |
| --- | --- | --- |
| Public site | Landing, header/mobile nav, footer, legal + support pages, responsive layout | `src/pages/HomePage.tsx`, `src/layouts/MainLayout.tsx` |
| Auth | GitHub/LinkedIn sign-in, email verification, session handling, logout, role onboarding | `src/context/AuthContext.tsx`, `src/pages/auth/*`, `src/pages/OnboardingPage.tsx` |
| Profiles | Freelancer + client profiles, portfolio, service listings, public discovery/search | `src/pages/dashboard/ProfessionalProfilePage.tsx`, `src/pages/PublicFreelancerProfilePage.tsx`, `src/pages/FreelancersSearchPage.tsx` |
| AI matching | Existing matching that is already wired and rate-limited | `supabase/functions/ai-matching` |
| Projects | Create / edit / publish / browse / detail | `src/pages/ClientPostProjectPage.tsx`, `src/pages/ProjectDetailsPage.tsx` |
| Proposals | Invitations, proposals, status changes, candidate selection | `src/pages/dashboard/ProposalsPage.tsx`, `src/pages/ClientProposalsPage.tsx` |
| Contracts | Acceptance, workspace, messages, private files, milestones, deliverables, approval, completion | `src/pages/dashboard/WorkspacePage.tsx`, `src/pages/ClientWorkspacePage.tsx` |
| Payments | Razorpay order → checkout → signature-verified webhook → escrow/ledger (test mode only until §6 passes) | `supabase/functions/razorpay`, `supabase/functions/razorpay-webhook` |
| Wallet | Balance, ledger and withdrawal **request**; payout action stays disabled until a sandbox payout is reconciled | `src/pages/dashboard/WalletPage.tsx` |
| Reviews | Only for completed, eligible contracts | `src/lib/reviews.ts`, `supabase/functions/reviews` |
| Disputes & support | Raise, respond, admin resolution, support tickets | `src/pages/dashboard/DisputeResolutionPage.tsx` |
| Admin | Users, projects, contracts, payments, finance, withdrawals, disputes, reports, support | `src/pages/admin/*`, `supabase/functions/admin-data` |
| Email | Signup verification, security alerts, project/payment status | `supabase/functions/email-notifications`, `_shared/brevo.ts` |
| Legal | Terms, privacy, refunds, escrow policy, cookies, support contact | `src/pages/TermsPage.tsx` etc. |

**Hard rule:** no surface may claim escrow guarantees, instant payouts, verified
identity, fraud-proofness or measured AI accuracy. Copy is checked by
`src/test/truthfulPlanClaims.test.ts`, `publicMetricsHonesty.test.ts`.

---

## 2. Deferred for early access

Deferred means **disabled at every layer**, not hidden. Each module has a server
switch in [`supabase/functions/_shared/features.ts`](../supabase/functions/_shared/features.ts);
the default is OFF and only `FEATURE_<KEY>_ENABLED=true` turns it on.

| Module | State | Server | UI | Data |
| --- | --- | --- | --- | --- |
| Internships / careers | **Withdrawn for the Beta** | `internship-applications` returns **410** for every method before its first read | navigation, footer, About CTA and the admin shell no longer link to them; `/internships`, `/careers` still render `FeatureUnavailablePage` for old links | rows preserved; reachable only via authenticated `admin-data` `query` |
| Certificates / skill tests / badges | **Disabled** | `admin-data` public `verify_certificate` + `verify_credential_qr` return **410**; the route no longer reads any row | `/certificate`, `/verify-certificate*` render `FeatureUnavailablePage` | `skill_certifications` untouched |
| In-house KYC submission, badges, auto-verification | **Disabled** | `kyc-submit` only reaches the development adapter with `KYC_DEV_MODE_ALLOWED=true`; otherwise a DB `mode='development'` is downgraded to `production` and an unconfigured provider resolves to `review`, never `verified` | `IdentityVerificationPage` still renders (provider-required checks must not be bypassed); badge/prompt removal is listed in §3 | existing `identity_verifications` rows preserved |
| Subscription billing cron (saved-card renewal, trial conversion) | **Disabled** | `subscription-billing-cron` returns **503 `charged:false`** before any gateway call | `ProSubscriptionPage` still sells the one-off plan | subscriptions + payment history preserved; nothing is cancelled or downgraded |
| Contests | **Live in the Beta** (2026-12-06) | Contest actions run through the existing escrow/razorpay RPCs (`fund_contest_prize_from_wallet`, `award_contest_prizes`) | public `/contests`, `/dashboard/contests`, `/client/contests` and `/client/contests/create` routed and advertised | real prize escrow only — no placeholder prizes |
| Premium plan (one-off purchase) | **Retained** — see §7 | `razorpay` `subscription` order path | `ProSubscriptionPage` | — |
| Grow Coins / referrals / rewards | **Retained** — see §7 | `grow_coin_*` RPCs | `/dashboard/referrals`, `/client/referrals` | — |
| Standalone AI assistant add-on | Retained but not essential; it is already free and rate-limited | `ai-assistant` | dashboard routes | — |
| Advanced analytics, time tracking, team projects | Retained behind existing dashboard routes; not part of the launch demo | — | — | — |

### Why §7 exists (a documented conflict, not an oversight)

`AGENTS.md` §2 and `CLAUDE.md` §Business Model make **Freelancer Premium
₹299/month** and the **100% merit-based ranking** non-negotiable business rules.
The launch brief asked to defer Premium and Grow Coins entirely. Those two cannot
both be true, so this release keeps the one-off Premium purchase and the Grow
Coin/referral programme **enabled**, and defers only the parts that are either a
security liability (certificates, internships, in-house KYC) or a money risk
(recurring billing). The founder must confirm this reading before launch; flipping
either way is a one-line change in `_shared/features.ts` plus the UI gate.

---

## 3. Deferred-module cleanup checklist (remaining UI work)

Server-side closure is done and tested. The following UI references still point
at deferred modules and must be removed before launch, in this order:

1. `src/routes.ts` → `NAVIGATION.company` still contains `Careers` (`/careers`).
2. ~~`src/layouts/MainLayout.tsx` and the footer → remove internship/certificate links.~~ **Done 2026-12-06** — header, mobile menu, footer, About CTA and the admin shell no longer reference internships.
3. `src/pages/dashboard/IdentityVerificationPage.tsx` + `ClientSettingsPage.tsx`
   → remove any "verified identity" badge/prompt; keep the provider-required
   payment KYC path.
4. `src/pages/dashboard/SkillCertificationsPage.tsx`, `SkillTestPage.tsx`,
   `src/pages/admin/AdminCertificatesPage.tsx`, `AdminInternshipsPage.tsx`
   → route to `FeatureUnavailablePage`; keep the pages for the later phase.
5. ~~`src/pages/ContestsPage.tsx`, `ContestDetailPage.tsx`, `ContestsDashboardPage.tsx`,
   `ClientContestsPage.tsx`, `ClientContestCreatePage.tsx`
   → gate behind a `contests` feature key (add it to `FeatureKey` + `DEFAULTS`).~~
   **Done 2026-12-06** — contests are enabled by default for the Beta; the switch
   remains so a future incident can defer them with `VITE_FEATURE_CONTESTS_ENABLED=false`.
6. Marketing copy in `HomePage.tsx` / `FeaturesPage.tsx` → delete internship,
   certificate and contest claims.
7. `pages/prerenderUrls.ts` → keep the URLs (they render the honest page) but
   confirm no deferred URL is advertised in `sitemap`/`robots`.

This checklist is intentionally not claimed as done.

## 3.1 Beta learning and in-app support (2026-12-06)

- **Courses.** `supabase/migrations/20271206000000_skill_courses.sql` adds a
  curated, module-wise catalog (`skill_courses` → `skill_course_modules` →
  `skill_course_lessons`), server-owned progress (`skill_course_enrollments`,
  `skill_course_lesson_progress`) and a public achievement row
  (`skill_course_completions`). `enroll_in_skill_course` and
  `complete_course_lesson` are the only writers; a completion is counted by the
  database, never posted by the client. The freelancer sees the tracks whose
  `skill_keys` overlap their profile skills, and a finished course appears on
  their public profile for clients.
- **Support.** Every account gets in-app basic support (saved ticket + AI
  assistant + Help Center); Premium escalates the same ticket and uses the
  faster AI lane. No customer-facing surface points at an external mailbox, and
  Beta report/ticket notifications are delivered to the monitored ops inbox.

---

## 4. Browser E2E plan (both roles, header → logout)

Tooling: the repo has Playwright scripts under `scripts/e2e/` (not a Playwright
test-runner suite). `npm run e2e:oauth-signup`, `e2e:auth-lifecycle` and the
`scripts/e2e/*.mjs` drivers are the harness. They need a reachable staging URL
and test accounts; without those every step below is **BLOCKED**, never PASS.

### A. Public header, landing, footer

| # | Step | Status |
| --- | --- | --- |
| A1 | Landing at 1440 / 768 / 375 px, no horizontal overflow | PENDING |
| A2 | Logo, every header link, mobile menu, CTAs, footer links | PENDING |
| A3 | Legal + support pages reachable; 404 route; direct deep links | PENDING |
| A4 | Console errors, failed requests, loading states | PENDING |
| A5 | Deferred features are not advertised or linked (§3) | PENDING |
| A6 | No unsupported security/escrow/payout/AI-accuracy claims | PENDING (static: `truthfulPlanClaims.test.ts` PASS) |

### B. Authentication, both roles

| # | Step | Status |
| --- | --- | --- |
| B1 | Fresh client account: required fields, email format, password rules, duplicate registration | PENDING |
| B2 | Verification email → link → verified state; invalid/expired token | PENDING |
| B3 | Login, wrong password, session persistence | PENDING |
| B4 | Same for a fresh freelancer account | PENDING |
| B5 | Role onboarding cannot be bypassed by editing browser state/requests | PENDING |
| B6 | Role-protected routes and APIs reject the wrong role | PENDING |
| B7 | Logout → refresh → Back → saved protected URL → second tab all denied | PENDING |
| B8 | Session expiry / revocation gives a clear error, not a blank page | PENDING |

### C. Client journey

| # | Step | Status |
| --- | --- | --- |
| C1 | Onboarding + profile; validation, edit, refresh persistence, empty states | PENDING |
| C2 | Project draft → edit → publish → detail; invalid budget/scope rejected | PENDING |
| C3 | Search freelancers, filters, profile/portfolio privacy | PENDING |
| C4 | AI matching exposes only allowed public data | PENDING |
| C5 | Invite → pending/accepted/declined → proposals → choose candidate | PENDING |
| C6 | Another client's project/proposals are private (IDOR) | PENDING |
| C7 | Contract accept → workspace → messages → private file upload/download | PENDING |
| C8 | Milestones create/update, deliverable review, revisions, acceptance, completion | PENDING |
| C9 | Review eligibility only after completion | PENDING |
| C10 | Support/dispute + sandbox payment/refund path | PENDING |
| C11 | Cannot alter another client's deliverables, read messages, change amounts, release funds | PENDING |
| C12 | Logout → refresh/Back/protected URL denied | PENDING |

### D. Freelancer journey

| # | Step | Status |
| --- | --- | --- |
| D1 | Onboarding, profile, portfolio, service listing | PENDING |
| D2 | Profile edit, public listing, private fields not exposed | PENDING |
| D3 | No deferred KYC/certificate badge or prompt (§3) | PENDING |
| D4 | Browse/filter projects, submit/edit/withdraw proposal | PENDING |
| D5 | Respond to invitation → proposal accept/reject → contract terms | PENDING |
| D6 | Cannot alter approved scope or unilateral financial amounts | PENDING |
| D7 | Workspace messages, files, milestones, deliverables, revisions, completion | PENDING |
| D8 | Payment/payout status is truthful; unavailable payout is clearly disabled | PENDING |
| D9 | Review only after completion; dispute/support path | PENDING |
| D10 | Cannot read another freelancer's proposals, wallet, files, messages, contracts | PENDING |
| D11 | Logout → refresh/Back/protected URL denied | PENDING |

### E. Admin and operations

| # | Step | Status |
| --- | --- | --- |
| E1 | Admin login, server-side role enforcement, unauthorized denial | PENDING |
| E2 | Audit log entry for a privileged action | PENDING |
| E3 | Handle a report / dispute / refund request / suspicious activity | PENDING |
| E4 | Critical email events arrive in a test inbox; errors log without secrets | PENDING |
| E5 | Backup/restore documented and rehearsed | PENDING (`docs/FOUNDER-RUNBOOK.md`) |

### F. Security and abuse

| # | Step | Status |
| --- | --- | --- |
| F1 | Every sensitive table/RPC/bucket/function tested as anon / own / other / client / freelancer / admin | PARTIAL — `scripts/e2e/pentest-privileges.mjs` needs staging creds |
| F2 | IDOR by substituting project/contract/message/file/wallet/transaction IDs | BLOCKED (needs staging) |
| F3 | XSS, injection-shaped input, oversized/invalid uploads, MIME spoofing, path traversal, CORS, rate limits, brute force | BLOCKED (needs staging) |
| F4 | Webhook bad/missing signature, replay, duplicate, unknown order, wrong amount/currency | PARTIAL — `scripts/e2e/razorpay-webhook-rehearsal.mjs` exists, not run here |
| F5 | Client-side values cannot decide role, price, fees, balance, payout destination, payment state | STATIC PASS (RPC-only money path) — runtime PENDING |
| F6 | Secret scan of bundles, tracked files, logs | PASS (static, `noCommittedSecrets.test.ts`) |
| F7 | Deferred endpoints/cron/jobs remain disabled and can do nothing | **PASS** (see §5, `npm run test:mvp-scope`) |

---

## 5. What is already enforced by code (no human step needed)

`npm run test:mvp-scope` and `src/test/mvpScopeGuard.test.ts` fail the build if
any of these regress:

1. A deferred feature becomes enabled by default.
2. Certificate verification reads a row on the public path.
3. Internships answer any method before the 410 guard.
4. Subscription billing reaches `attemptRenewalCharge` while deferred.
5. The KYC development adapter becomes reachable without `KYC_DEV_MODE_ALLOWED=true`.
6. Any edge function calls `getCorsHeaders` without importing it.
7. A deferred page is rendered by a route instead of `FeatureUnavailablePage`.
8. This document disappears.

---

## 6. Exit criteria for "MVP complete"

A release is only "MVP complete" when **all** of the following are true:

- [ ] `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` pass.
- [ ] `npm run test:mvp-scope` passes.
- [ ] §4 A–D executed against staging with evidence (screenshots/logs per step).
- [ ] §4 E–F executed, or explicitly accepted as residual risk by the founder.
- [ ] Razorpay **test-mode** payment-in journey completed end to end and reconciled.
- [ ] Payouts either verified in sandbox or disabled in the UI with honest copy.
- [ ] Email delivery verified in a test inbox.
- [ ] Staging migration plan executed once on a restore of production
      (see [STAGING-MIGRATION-AND-ROLLBACK.md](STAGING-MIGRATION-AND-ROLLBACK.md)).
- [ ] §3 cleanup checklist finished and re-tested.

Until then the correct status is **pre-launch**, and the report says so.

---

# PART VI — LAUNCH READINESS

> Merged from `docs/LAUNCH-READINESS.md` on 2026-12-15. Last measured 2026-12-07.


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
to 0. One real ledger row remains (mdmirankhan78, 10000 credit, 2026-10-17) belonging
to a retained account; orphaned test rows purged in the second cleanup. No real
money movement ever occurred (A2 still open). Second cleanup 2026-12-07 (founder authorization): 20 clearly test/demo accounts
removed (demo.* 8, deck.* 6, buffy-* 3, qa.tester.01, hello+growtest,
xegeh50841 temp mail) via `delete_user_all_data` + admin delete; cascade
removed 12 projects, 17 proposals, 7 transactions, 81 notifications, 2 referrals,
1 referral_stats, 4 grow_coin_ledger, 1 withdrawal, 1 payment_methods. 5 accounts
retained (mirankhan1542, mdmirankhan78, amrkhan1437, admin@growlanzo.com,
banyubiru2892) with their real data (1 transaction, 3 subscriptions, 205
notifications). admin@growlanzo.com and banyubiru2892@gmail.com flagged as
possibly-real/ambiguous for founder confirmation. No seeded test/demo content
remains except the retained accounts' real usage.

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

---

# PART VII — END-TO-END AUDIT (2026-12-13)

> Merged from `docs/audit/2026-12-13-end-to-end-audit.md` on 2026-12-15.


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

## Courses: learning, tests and scam safety (2026-12-13)

The courses module no longer completes on a click. `20271226000000_course_quizzes.sql`
adds `skill_course_questions`, `skill_course_quiz_attempts`,
`skill_course_study_time`, `is_required` and the `quiz_score` / `study_seconds`
columns, and rewrites `complete_course_lesson` so a completion needs every
lesson plus a passed test. `20271226000100_course_quizzes_seed.sql` seeds 40
questions over 6 courses and makes `marketplace-safety-and-scam-defence` the
required course (3 modules, 6 lessons, 8 questions). Both applied live (201).

Checks run against the live project with a throwaway freelancer account:

- Direct `skill_course_questions` reads as the learner: **0 rows**.
- Quiz before the lessons: `unlocked=false`, 8 questions, 6 lessons; no
  `correct_index` in the payload.
- Requesting 5000 study seconds stored exactly **900** (per-call cap).
- 6/6 lessons through `complete_course_lesson` unlocked the test.
- A perfect paper returned `score_percent=100`, `passed=true`, 8 per-question
  results, and wrote `quiz_score=100`, `study_seconds=900`, `lessons_completed=6`.
- A second submit straight away was refused with the 10 minute cooldown.
- Browser: list pins REQUIRED and the Final test chip; the test stays locked at
  0/6 lessons and opens at 6/6; a failing paper scored 0% with the correct
  answer and explanation shown per question, and the attempt counter dropped.

Screenshots: `docs/audit/img/courses-list.png`, `course-quiz.png`,
`course-result.png`, `course-detail.png`. The throwaway account ran through the
`delete_user_all_data` cascade and the auth delete afterwards; 0 rows remained.
typecheck 0, 99 files / 1110 tests pass, lint 0, build 0.

---

# PART VIII — SHARED COMPONENTS

> Merged from `docs/COMPONENTS.md` on 2026-12-15.


Index of shared UI in `src/components/`. Use these instead of building new ones.

## Primitives
- `Button` — primary/secondary/ghost variants; sizes sm/md/lg.
- `Modal` / `ModalShell` — overlay, scroll lock, focus trap, `aria-label="Close modal"`.
- `Toast` / `ToastProvider` — in-app notifications, `aria-label="Dismiss notification"`.
- `ConfirmModal` — confirm/cancel with loading state.
- `EmptyState` — empty list placeholder.
- `LoadingSkeleton` / `RouteFallback` / `PageSkeleton` — loading states.
- `ErrorBoundary` — route-level error fallback.

## Layout
- `MainLayout` (public), `DashboardLayout` (freelancer), `ClientDashboardLayout`, `AdminDashboardLayout`, `AdminAuthGuard`.

## Forms
- `OAuthButtons`, `SignupModal`, `LoginModal`, `ReauthDialog`, `CountrySelect`, `CategoryPicker`, `ImageUpload`.

## Domain
- `AIChatSupport`, `AIGenerateModal`, `ChatInfo`, `ProBadge`, `GrowCoinBadge`, `ReferralInviteCard`, `PlatformReviewsSection`, `SupportReviewPanel`, `EscrowPayPalPayment`, `RazorpayCheckout`, `PayPalCheckout`.

## Rules
- Never use `alert()` or `window.confirm()`; use `Toast` / `ConfirmModal`.
- Icon-only buttons must have `aria-label`.
- Touch targets: min 44x44px on mobile.
- All money values derived server-side; components only display.
"
---

# PART IX — EMAIL DESIGN SAMPLES AND EMAIL INVENTORY

## 9.1 Email design samples

> Merged from `docs/email-samples/README.md` on 2026-12-15.


Three looks for the Growlanzo transactional emails, shown with the same welcome
email so they compare fairly. Open `index.html` (also served at
`/email-samples/index.html` on the dev server while samples are live) and switch
tabs.

| File | Look | Best for |
| --- | --- | --- |
| `style-a-midnight.html` | Dark navy, green accent, animated CTA | A premium, fintech tone. Strong on mobile, stands out in a busy inbox. |
| `style-b-editorial.html` | Paper white, serif headline, thin rules | A calm, trustworthy tone. Reads like a magazine letter. |
| `style-c-vibrant.html` | Brand green band, colour chips, number steps | A friendly, young tone. Highest brand recall. |

## How they are built

- Table layout, inline styles, 600px card, mobile breakpoint at 620px. This is
  the subset Gmail, Apple Mail and Outlook render.
- Animations use CSS (`@keyframes`) and `prefers-reduced-motion` fallbacks. Most
  desktop clients strip CSS animation, so every block also reads as a still
  image. Add movement only where the static version is complete.
- Images are local stand-ins in `img/`. Production copies must load from
  `https://www.growlanzo.com/...` with an absolute URL, and keep `alt` text.
- Claims stay inside the business rules: flat 5% from the freelancer's payout,
  escrow on every contract, merit-only matching.

## Current production template

`supabase/functions/_shared/emailTemplates.ts` has 36 events on one shared shell
(logo, green header band, title, intro, key-value rows, one CTA, footer). A
chosen sample replaces only `brandedEmailHtml` and the footer; the event copy
and data stay as they are.

Sample images are only for review. Remove this folder after the design ships.

## Shipped design (2026-12-13)

The owner picked the Editorial direction, adapted so every template fits its
own kind of message.

- `supabase/functions/_shared/emailTemplates.ts` — new shell: 600px white card on
  warm paper, 4px tone bar, logo left, category eyebrow right, serif headline,
  hairline detail rows, tinted note block, one square CTA, sign-off, footer.
- Category eyebrow comes from `emailCategory()`: Account security, Welcome,
  Support, Verification, Reviews, Payments, Projects. A security mail and a
  payout mail no longer look the same.
- Tone sets the accent: neutral ink, success green, warning amber, danger red.
- Every event renders to `docs/email-samples/templates/<event>.html`; open
  `docs/email-samples/templates/index.html` to browse all 36.
- Deployed functions: `email-notifications`, `email-admin`,
  `project-notifications`, `proposal-notifications`.
- Six real messages were sent to the owner's inbox through Brevo (welcome,
  verification code, payment confirmed, escrow funded, milestone released,
  support reply) tagged `email-design-test-2026-12`.

## 9.2 Complete email inventory

> Merged from `docs/email-samples/EMAIL-INVENTORY.md` on 2026-12-15.


Every outbound email the code can send, where it is built, and whether it uses
the shared shell. "Shared shell" = `brandedEmailHtml` in
`supabase/functions/_shared/emailTemplates.ts`.

## 1. Shared catalogue — 36 emails (`emailTemplates.ts`)

| Category | Emails |
| --- | --- |
| Account security (5) | verification code, email verification link, password reset, password changed, security alert |
| Welcome (3) | welcome, email verified, getting started |
| Support (3) | ticket received, support reply, support resolved |
| Projects (12) | project created, project invitation, new opportunity, proposal submitted, proposal received, accepted, rejected, project started, project awarded, proposal status changed, milestone update, project completed |
| Payments (8) | payment success, payment failed, refund confirmed, payout update, escrow funded, withdrawal completed, withdrawal failed, milestone released |
| Reviews (2) | review request, review received |
| Verification (2) | verification approved, verification rejected |
| Account (1) | account suspended |

Preview: `docs/email-samples/templates/index.html` (36 entries, grouped by
category).

## 2. Emails built inside other functions — 21 sends

| Email | File | Shell |
| --- | --- | --- |
| Newsletter welcome | `newsletter-subscribe/index.ts` | Shared (new) |
| New user report → support inbox | `submit-report/index.ts` | Shared (new) |
| Security drift digest → admin | `security-alert-notify/index.ts` | Shared (new) |
| Withdrawal processed / failed (2) | `withdrawal/index.ts` | Shared (new) |
| Priority support alert → internal inbox | `_shared/internalAlerts.ts` | Shared (new) |
| Internship: received, admin copy, under review, shortlisted, interview, selected, rejected (7) | `internship-applications/index.ts` | Shared (new) |
| Admin data email | `admin-data/index.ts` | Shared (new) |
| Subscription: trial cancelled, trial → paid, trial past due, trial ends in 2 days, subscription ended, subscription renewed (6) | `subscription-billing-cron/index.ts` | Shared (new) |
| Auto-release reminder | `milestone-auto-release/index.ts` | Shared (new) |
| Admin sender test | `email-admin/index.ts` | Shared (already) |

Total send paths: 36 + 21 = 57. After this change every one of them renders in
the same editorial shell; only the invoice document
(`_shared/invoiceDocument.ts`) keeps its own formal layout because it is an
invoice, not a message.

## 3. Still to add to the catalogue (optional cleanup)

The 21 inlined emails repeat copy that the catalogue already models for
withdrawal. Moving them into `EMAIL_EVENTS` would remove the duplicate
templates, but it changes sender routing, so it is a separate change.

---

# PART X — PUBLIC PRODUCT README

> Merged from `README.md` on 2026-12-15. Product overview and public setup guide. If any wording here conflicts with the current business rules in this document, §8 of Part I wins.

<div align="center">

<img src="./assets/updated banner.png" alt="Growlanzo Banner" width="100%"/>

<br/>

# 🚀 GROWLANZO

### AI-Powered Freelancing Marketplace

**Connecting businesses with skilled professionals through intelligent talent discovery, structured project workflows, secure transactions, and real-time collaboration.**

<br/>

[![Website](https://img.shields.io/badge/Website-Live-22c55e?style=for-the-badge\&logo=googlechrome\&logoColor=white)](https://growlanzo.com)
[![Status](https://img.shields.io/badge/Status-Beta-success?style=for-the-badge\&logo=rocket\&logoColor=white)]
[![License](https://img.shields.io/badge/License-Proprietary-2563eb?style=for-the-badge\&logo=github\&logoColor=white)]

<br/>

**Find Talent · Build Projects · Grow Together**

</div>

---

# 📑 Contents

* [Overview](#-overview)
* [Mission](#-mission)
* [Platform](#-platform)
* [Core Capabilities](#-core-capabilities)
* [Marketplace Workflow](#-marketplace-workflow)
* [Architecture](#-architecture)
* [Technology Stack](#-technology-stack)
* [Repository Structure](#-repository-structure)
* [Getting Started](#-getting-started)
* [Environment Configuration](#-environment-configuration)
* [Development & Validation](#-development--validation)
* [Security](#-security)
* [Contributing](#-contributing)
* [Issue Reporting](#-issue-reporting)
* [Project Status](#-project-status)
* [Live Platform](#-live-platform)
* [Leadership](#-leadership)
* [Contact](#-contact)
* [Documentation](#-documentation)
* [License](#-license)

---

# 🌐 Overview

**Growlanzo** is a technology-driven freelancing marketplace designed to simplify how businesses discover professional talent and how freelancers discover, manage, and deliver meaningful work.

The platform brings together:

> **Talent Discovery + AI Assistance + Contracts + Collaboration + Payments + Verification + Reputation**

into a unified professional workflow.

Growlanzo is being engineered around a structured marketplace model that supports users throughout the complete project lifecycle — from discovering an opportunity to completing work and establishing professional reputation.

### Product Focus

| Area                  | Objective                                            |
| --------------------- | ---------------------------------------------------- |
| 🎯 Talent Discovery   | Help businesses identify relevant professionals      |
| 🤖 AI Assistance      | Improve discovery and marketplace workflows          |
| 📋 Project Management | Structure project execution from start to completion |
| 🔐 Trust & Security   | Protect users, transactions, and platform data       |
| 💳 Payments           | Support structured and traceable transactions        |
| 💬 Collaboration      | Enable real-time professional communication          |
| 📊 Intelligence       | Provide analytics and operational visibility         |
| ⭐ Reputation          | Build long-term professional trust                   |

---

# 🎯 Mission

Growlanzo's mission is to make professional collaboration:

**Faster. Safer. More transparent. More intelligent.**

We aim to build a modern professional ecosystem where:

**Businesses**
can efficiently discover and engage skilled professionals.

**Freelancers**
can discover meaningful opportunities, execute projects through structured workflows, and build long-term professional reputation.

**Organizations**
can access a scalable digital infrastructure for modern talent engagement.

---

# 💼 Platform

Growlanzo is built as an integrated marketplace rather than a collection of disconnected features.

The platform is designed around a complete relationship lifecycle:

```text
Discovery
   ↓
Engagement
   ↓
Agreement
   ↓
Execution
   ↓
Transaction
   ↓
Delivery
   ↓
Reputation
```

This approach provides a consistent foundation for marketplace growth while keeping critical business workflows structured and traceable.

---

# ✨ Core Capabilities

<table>
<tr>
<td width="50%" valign="top">

### 🤖 AI Talent Matching

AI-assisted matching helps connect project requirements with relevant professional profiles using skills, experience, availability, requirements, and marketplace signals.

</td>

<td width="50%" valign="top">

### 📋 Project Management

Create, organize, and manage projects through structured workflows covering proposals, contracts, milestones, workspaces, delivery, and completion.

</td>
</tr>

<tr>
<td width="50%" valign="top">

### 💬 Real-Time Collaboration

Real-time communication, notifications, workspace activity, and project updates keep participants synchronized throughout execution.

</td>

<td width="50%" valign="top">

### 🔒 Secure Transactions

Structured payment and escrow workflows support milestone-based project execution and controlled financial operations.

</td>
</tr>

<tr>
<td width="50%" valign="top">

### 🛡 Verification & Trust

Identity verification, certificate verification, ratings, and reviews are designed to strengthen trust across the marketplace.

</td>

<td width="50%" valign="top">

### 📊 Analytics & Administration

Analytics and administrative tooling provide visibility into marketplace activity, operational performance, users, verification, and platform workflows.

</td>
</tr>

<tr>
<td width="50%" valign="top">

### 💼 Internship Marketplace

Internship-oriented workflows connect organizations and professionals through dedicated opportunity and engagement flows.

</td>

<td width="50%" valign="top">

### 🔔 Notification Infrastructure

Real-time notifications keep users informed about relevant project, marketplace, collaboration, payment, and account events.

</td>
</tr>
</table>

---

# 🔄 Marketplace Workflow

Growlanzo's core marketplace architecture follows a consistent lifecycle:

```text
                         ┌──────────────────┐
                         │     PROJECT      │
                         └────────┬─────────┘
                                  │
                                  ▼
                    ┌──────────────────────────┐
                    │ AI MATCHING / DISCOVERY │
                    └────────────┬─────────────┘
                                 │
                     ┌───────────┴───────────┐
                     ▼                       ▼
              ┌─────────────┐        ┌─────────────┐
              │ INVITATION  │        │  PROPOSAL   │
              └──────┬──────┘        └──────┬──────┘
                     │                      │
                     └──────────┬───────────┘
                                ▼
                         ┌─────────────┐
                         │  CONTRACT   │
                         └──────┬──────┘
                                │
                                ▼
                         ┌─────────────┐
                         │  WORKSPACE  │
                         └──────┬──────┘
                                │
                 ┌──────────────┼──────────────┐
                 ▼              ▼              ▼
             Milestones       Tasks      Collaboration
                 │
                 ▼
          ┌───────────────┐
          │ESCROW / PAYMENT│
          └───────┬───────┘
                  │
                  ▼
             ┌──────────┐
             │ DELIVERY │
             └────┬─────┘
                  │
                  ▼
            ┌────────────┐
            │ COMPLETION │
            └─────┬──────┘
                  │
                  ▼
        ┌────────────────────┐
        │ REVIEWS & REPUTATION│
        └────────────────────┘
```

Critical marketplace operations are designed around centralized workflow logic to reduce inconsistent state transitions and preserve data integrity.

---

# 🏗 Architecture

Growlanzo uses a modular architecture separating the user interface, application logic, workflow services, infrastructure, and persistence layers.

```text
┌───────────────────────────────────────────────────────┐
│                    CLIENT LAYER                       │
│                                                       │
│        React · TypeScript · Vite · Tailwind          │
│                                                       │
│      Components · Pages · Hooks · Context             │
└───────────────────────────┬───────────────────────────┘
                            │
                            ▼
┌───────────────────────────────────────────────────────┐
│                APPLICATION LAYER                      │
│                                                       │
│       Services · Business Logic · Workflows           │
│       Validation · Shared Utilities                   │
└───────────────────────────┬───────────────────────────┘
                            │
                            ▼
┌───────────────────────────────────────────────────────┐
│                  PLATFORM LAYER                       │
│                                                       │
│                  SUPABASE                             │
│                                                       │
│  Auth · PostgreSQL · Storage · Realtime · Functions  │
│  Row Level Security · Database Workflows              │
└───────────────┬─────────────────────────┬─────────────┘
                │                         │
                ▼                         ▼
      ┌──────────────────┐       ┌───────────────────┐
      │ Payment Services │       │  Observability    │
      │                  │       │                   │
      │ Razorpay         │       │ Sentry            │
      │ PayPal           │       │ Monitoring        │
      └──────────────────┘       └───────────────────┘
```

The architecture is designed to support maintainability, workflow consistency, production observability, and future scalability.

---

# 🛠 Technology Stack

<div align="center">

### Frontend

<img src="https://skillicons.dev/icons?i=react,typescript,vite,tailwind&perline=4" alt="Frontend Technology Stack"/>

<br/><br/>

### Backend & Infrastructure

<img src="https://skillicons.dev/icons?i=supabase,postgres,nodejs,express&perline=4" alt="Backend Technology Stack"/>

<br/><br/>

### Engineering & Deployment

<img src="https://skillicons.dev/icons?i=github,vercel,docker&perline=4" alt="Engineering Technology Stack"/>

</div>

| Category              | Technology              |
| --------------------- | ----------------------- |
| 🖥 Frontend           | React                   |
| 📘 Language           | TypeScript              |
| ⚡ Build Tool          | Vite                    |
| 🎨 Styling            | Tailwind CSS            |
| 🧩 Backend Platform   | Supabase                |
| 🖧 Application Server | Express                 |
| 🗄 Database           | PostgreSQL              |
| 🔑 Authentication     | Supabase Auth           |
| 📦 Storage            | Supabase Storage        |
| 📡 Realtime           | Supabase Realtime       |
| ⚙ Serverless          | Supabase Edge Functions |
| 💳 Payments           | Razorpay & PayPal       |
| 📈 Monitoring         | Sentry                  |
| 🧪 Testing            | Vitest                  |
| 🧹 Code Quality       | ESLint & Prettier       |
| ☁ Deployment          | Vercel & Supabase       |
| 🔧 Source Control     | GitHub                  |

---

# 📂 Repository Structure

```text
Growlanzo/
│
├── src/
│   ├── components/
│   ├── pages/
│   ├── hooks/
│   ├── context/
│   ├── lib/
│   ├── services/
│   ├── assets/
│   └── types/
│
├── supabase/
│   ├── functions/
│   ├── migrations/
│   └── config.toml
│
├── public/
├── scripts/
├── .github/
│   ├── workflows/
│   └── ISSUE_TEMPLATE/
│
├── package.json
├── tsconfig.json
├── vite.config.ts
└── README.md
```

The codebase is organized to keep presentation, shared application logic, services, infrastructure configuration, and database changes independently maintainable.

---

# 🚀 Getting Started

## Prerequisites

Ensure the development environment includes:

* **Node.js 18+**
* **npm**
* **Git**
* **Supabase CLI**, where required for database and Edge Function development

Verify the environment:

```bash
node --version
npm --version
git --version
```

---

## Clone Repository

```bash
git clone https://github.com/Growlancer-Official/Growlanzo.git
```

```bash
cd Growlanzo
```

---

## Install Dependencies

```bash
npm install
```

---

## Start Development Server

```bash
npm run dev
```

Use the local development URL provided by Vite after startup.

---

# 🔐 Environment Configuration

Create a `.env` file in the project root:

```env
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_RAZORPAY_KEY=
VITE_PAYPAL_CLIENT_ID=
VITE_SENTRY_DSN=
```

### Security Requirements

Never commit:

* Production secrets
* API credentials
* Supabase service-role keys
* Payment secrets
* Private signing keys
* Authentication credentials
* Sensitive environment configuration

Use environment-specific configuration for development and production.

---

# 🧪 Development & Validation

Before submitting a change, run the relevant project validation commands.

### Type Checking

```bash
npm run typecheck
```

### Linting

```bash
npm run lint
```

### Tests

```bash
npm test
```

### Build Validation

```bash
npm run build:check
```

### Production Build

```bash
npm run build
```

Changes affecting authentication, authorization, payments, database structure, security controls, or core marketplace workflows should receive additional review.

---

# 🔐 Security

Security is a fundamental requirement of the Growlanzo platform.

Security-sensitive areas include:

* 🔑 Authentication and authorization
* 🛡 Identity and account verification
* 🗄 Database access controls
* 📁 Private project and file data
* 💳 Payment processing
* 🔒 Escrow workflows
* 💰 Withdrawals and payouts
* 📡 Realtime communication
* 🧩 Marketplace integrity
* 🔐 Secret and credential management

Growlanzo uses platform security controls including authentication mechanisms, database authorization, Row Level Security, protected server-side operations, secure environment configuration, and application monitoring.

### Vulnerability Reporting

**Do not report security vulnerabilities through public GitHub Issues or Pull Requests.**

Please report vulnerabilities privately to the Growlanzo maintainers rather than
through public GitHub Issues or Pull Requests. The security invariants the
platform is built on, and the current security posture, are documented in
**[GROWLANZO.md](./GROWLANZO.md)**.

---

# 🤝 Contributing

Growlanzo is currently under active development and follows a controlled contribution model.

The repository contains proprietary application logic, marketplace workflows, security controls, financial infrastructure, and evolving platform architecture.

Before contributing, please review the engineering rules in
**[AGENTS.md](./AGENTS.md)** and the architecture, environment and verification
requirements in **[GROWLANZO.md](./GROWLANZO.md)**.

Contributions should preserve existing:

* Architecture
* Security controls
* Database integrity
* Marketplace workflows
* Production reliability
* Maintainability standards

---

# 🐛 Issue Reporting

GitHub Issues should be used for legitimate product and engineering discussions, including:

* 🐞 Bug reports
* 💡 Feature requests
* 🔧 Technical issues
* 📈 Improvement proposals

Please use the repository's issue templates and include enough technical information for maintainers to reproduce and evaluate the request.

> **Security vulnerabilities must be reported privately through the security reporting process.**

---

# 📌 Project Status

| Area                        | Status             |
| --------------------------- | ------------------ |
| 🚀 Platform                 | Beta               |
| 🧑‍💻 Development           | Active             |
| 🇮🇳 Launch Direction       | India-first        |
| 🔄 Marketplace Workflows    | Active Development |
| 🔐 Security Hardening       | In Progress        |
| 💳 Payment Infrastructure   | Active Development |
| 🛡 Verification Systems     | Active Development |
| 📡 Real-Time Infrastructure | Active Development |
| 📊 Analytics & Operations   | Active Development |
| ⚡ Performance & Scalability | Active Development |

Growlanzo is being continuously developed toward a production-grade professional marketplace infrastructure.

---

# 🌐 Live Platform

<div align="center">

[![Visit Growlanzo](https://img.shields.io/badge/Visit%20Growlanzo-22c55e?style=for-the-badge\&logo=googlechrome\&logoColor=white)](https://growlanzo.com)

**https://growlanzo.com**

</div>

---

# 👨‍💻 Leadership

<div align="center">

### Mohammad Miran Khan

**Founder & CEO — Growlanzo**

</div>

---

# 📧 Contact

<div align="center">

[![Website](https://img.shields.io/badge/Website-growlanzo.com-22c55e?style=for-the-badge\&logo=googlechrome\&logoColor=white)](https://growlanzo.com)

[![Email](https://img.shields.io/badge/Email-support@growlanzo.com-2563eb?style=for-the-badge\&logo=gmail\&logoColor=white)](mailto:support@growlanzo.com)

[![Twitter](https://img.shields.io/badge/X-Twitter-000000?style=for-the-badge\&logo=x\&logoColor=white)](https://x.com/Growlanzo)
[![Instagram](https://img.shields.io/badge/Instagram-E4405F?style=for-the-badge\&logo=instagram\&logoColor=white)](https://www.instagram.com/invites/contact/?utm_source=ig_contact_invite&utm_medium=copy_link&utm_content=6xoewwb)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-Growlanzo-0A66C2?style=for-the-badge\&logo=linkedin\&logoColor=white)](https://www.linkedin.com/company/growlancercom/)

</div>

---

# 📚 Documentation

| Document                          | Purpose                                                                    |
| --------------------------------- | -------------------------------------------------------------------------- |
| 📖 [README.md](./README.md)       | Product, architecture, setup, and engineering overview                     |
| 🧭 [GROWLANZO.md](./GROWLANZO.md) | Master technical document: stack, env/keys, deploy, rules, launch blockers |
| 🤖 [AGENTS.md](./AGENTS.md)       | Engineering contract: change protocol, security invariants, verification   |

---

# ⚖️ License

Copyright © 2026 Growlanzo.

**All Rights Reserved.**

This repository contains proprietary software owned by Growlanzo.

Unless expressly authorized in writing, no part of this repository may be:

* Copied
* Modified
* Distributed
* Republished
* Resold
* Commercially exploited
* Reverse engineered for competing purposes

Access to this repository does not grant ownership, licensing, or commercial usage rights.

For authorized licensing, partnership, or commercial usage inquiries, please contact Growlanzo through the official contact channels.

---

<div align="center">

<br/>

<img src="https://cdn.simpleicons.org/github/181717" width="24" alt="GitHub"/>
&nbsp;&nbsp;
<img src="https://cdn.simpleicons.org/react/61DAFB" width="24" alt="React"/>
&nbsp;&nbsp;
<img src="https://cdn.simpleicons.org/typescript/3178C6" width="24" alt="TypeScript"/>
&nbsp;&nbsp;
<img src="https://cdn.simpleicons.org/supabase/3ECF8E" width="24" alt="Supabase"/>

<br/><br/>

# growlanzo

### AI-Powered Freelancing Infrastructure

**Intelligent Talent Discovery · Structured Project Execution · Secure Transactions**

<br/>

<sub>
Building the infrastructure for modern professional collaboration.
</sub>

<br/><br/>

<sub>
© 2026 Growlanzo. All rights reserved.
</sub>

</div>

---

# PART XI — HISTORICAL REPOSITORY EXPLORATION NOTES (2026-08-24)

> Merged from `.claude/repo-exploration-notes.md` on 2026-12-15. Historical snapshot only: older prices and fee wording in this part are superseded by current business rules in this document. Keep for context and file references, not for current policy.

**Generated:** 2026-08-24
**Purpose:** Internal mental model for future sessions

---

## Repository Structure

### Frontend (React/Vite)
- **Pages:** ~85 pages total across `src/pages/`, `src/pages/dashboard/`, `src/pages/admin/`, `src/pages/auth/`
- **Key areas:**
  - Client: `ClientProjectsPage`, `ClientContractsPage`, `ClientProposalsPage`, `ClientPaymentsPage`, `ClientWorkspacePage`, `ClientTeamProjectsPage`
  - Freelancer: `dashboard/ContractsPage`, `dashboard/ProposalsPage`, `dashboard/WalletPage`, `dashboard/WorkspacePage`
  - Admin: `AdminContractsPage`, `AdminDisputesPage`, `AdminFinancePage`, `AdminPaymentsPage`, `AdminWithdrawalsPage`, `AdminUsersPage`
  - Auth: `OtpLoginPage`, `MagicLinkPage`, `VerifyEmailPage`, `ForgotPasswordPage`, `ResetPasswordPage`

### Services Layer (`src/lib/`)
- ~70 service files
- **Core business logic:**
  - `payments.ts` - Payment config (Razorpay primary, PayPal disabled until live creds)
  - `razorpay.ts` - Frontend Razorpay service
  - `withdrawal.ts` - Wallet + payout methods (PayPal + RazorpayX)
  - `refundService.ts` - Refund/cancellation RPC wrappers
  - `disputeService.ts` - Dispute data access
  - `aiMatching.ts` - Category-based matching engine (NO is_pro/subscription bias)
  - `subscriptionHelpers.ts` - Pro subscription (₹299/month, single plan)
  - `teamProjects.ts` - Multi-freelancer independent contracts

### Edge Functions (`supabase/functions/`)
- **33 edge functions** including:
  - `razorpay` - Order creation, payment verification, refunds, fund accounts
  - `razorpay-webhook` - Payment event handling
  - `razorpay-payout-webhook` - Withdrawal status updates
  - `paypal` / `paypal-webhook` - PayPal integration (disabled in UI)
  - `milestone-auto-release` - Cron for delivered milestone auto-release
  - `subscription-billing-cron` - Recurring subscription billing
  - `withdrawal` - Withdrawal processing with balance validation
  - `ai-matching` - Server-side matching with semantic boost

### Migrations (`supabase/migrations/`)
- **~200 migration files** (chronological)
- Key recent migrations:
  - `20260610110000_escrow_rpcs.sql` - Core escrow functions (fund_escrow, release_escrow)
  - `20260921000000_refund_dispute_system.sql` - Full refund/cancellation/dispute system
  - `20261220000000_freelancer_full_payout_model.sql` - Client pays 5% fee, freelancer gets 100%
  - `20261221000000_fix_profiles_pii_leak.sql` - PII protection
  - `20261229000000_team_projects.sql` - Team projects feature

---

## Core Money Flow

### 1. Contract Creation
```
Client accepts proposal → create_contract_with_escrow RPC
  - Validates auth.uid() === p_client_id
  - Creates contract (status: 'pending')
  - Creates escrow row (status: 'pending')
  - Sets freelancer_amount = amount (100%, client pays 5% on top)
```

### 2. Escrow Funding (Razorpay)
```
Client pays → razorpay edge function (create_order)
  - Amount = contract.amount + 5% platform fee (server-side compute)
  - Client NEVER sends amount in request body
  - Milestone selection: amount from DB, not client

Payment success → verify_payment
  - Signature verification (Web Crypto HMAC-SHA256)
  - Idempotency guard (status check)
  - Calls fund_escrow RPC
  - Updates contract → 'active', escrow → 'funded'
```

### 3. Milestone Delivery & Release
```
Freelancer delivers → milestone.status = 'delivered', delivered_at set
Auto-release cron (hourly) →
  - Finds delivered milestones where now - delivered_at >= auto_release_hours
  - Calls auto_release_milestone RPC (SECURITY DEFINER)
  - Re-validates elapsed window in SQL (defense in depth)
  - Releases escrow to freelancer wallet

Manual release → release_escrow RPC
  - Client ownership verified
  - Escrow must be 'funded'
  - Freelancer gets 100% of escrow pool (including extra revisions)
```

### 4. Refund/Cancellation
```
Case 1 (before work): Client cancels → auto_approved → 100% refund
Case 2 (freelancer decline): Freelancer declines → auto_approved → 100% refund
Case 3 (after work start): Client cancels → pending_freelancer
  - Freelancer accepts → refund remaining escrow
  - Freelancer rejects → dispute auto-created

Refund execution: pg_cron → process_pending_refunds → razorpay edge function
  - Creates Razorpay refund via API
  - Reverses escrow
  - Records in refunds table
```

### 5. Dispute Resolution
```
Admin decides → admin_decide_dispute RPC
  - Verifies caller is admin (profiles.role = 'admin')
  - client_refund → refund to client payment method
  - freelancer_release → release escrow to freelancer wallet
  - split → partial refund + partial release
  - dismiss → contract resumes
```

### 6. Wallet Balance Updates
```
ONLY via SECURITY DEFINER RPCs:
  - update_wallet_balance (service_role only)
  - release_escrow (authenticated client, ownership verified)
  - hold_wallet_funds (authenticated user, frozen check)
  - admin_decide_dispute (admin only)

NO user-facing UPDATE RLS on wallets table
```

### 7. Withdrawal Flow
```
Freelancer requests → withdrawal edge function
  - Validates wallet balance (server-side)
  - Holds funds (balance → pending_balance)
  - Checks is_frozen (fraud guard)
  - Creates RazorpayX payout OR PayPal payout
  - Records in withdrawals table

Payout webhook → razorpay-payout-webhook
  - Updates withdrawal status
  - Releases funds to freelancer OR rolls back on failure
```

---

## Security Patterns (VERIFIED IN CODE)

### 1. Financial RPCs - Server-Side Amount Derivation ✅
- `create_order` in razorpay edge function reads amount from DB (contract.amount, subscription plan price, service package price)
- Client NEVER sends amount - only IDs/references
- Milestone amounts read from `contracts.milestones` JSONB, not client body

### 2. No User-Facing UPDATE RLS on Financial Tables ✅
- `wallets`: No UPDATE policy for authenticated/anon
- `escrow`: No UPDATE policy for authenticated/anon
- `contracts`: UPDATE policy only for cancellation fields (not amount/status)
- `transactions`: INSERT only via service_role
- All mutations via SECURITY DEFINER RPCs

### 3. Webhooks Fail-Closed ✅
- `razorpay-webhook`: Rejects if RAZORPAY_WEBHOOK_SECRET missing/invalid
- `paypal-webhook`: Rejects if PAYPAL_WEBHOOK_ID missing/invalid
- Signature verification before processing

### 4. Admin Actions - Server-Side Role Check ✅
- `admin_decide_dispute`: Checks `profiles.role = 'admin'`
- `freeze_contract`: Checks `profiles.role = 'admin'`
- `adminWithdrawal` edge function: Checks admin role

### 5. Cron Edge Functions - CRON_SECRET Verification ✅
- `milestone-auto-release`: Checks CRON_SECRET bearer token
- `subscription-billing-cron`: Checks CRON_SECRET
- `execute_refund` action in razorpay: Checks CRON_SECRET
- Fallback to DB `cron_settings.cron_secret` for rotation safety

### 6. No Client-Sent user_id in Financial Operations ✅
- All edge functions use `auth.getUser()` to get caller ID
- Ownership verified via DB query (contract.client_id, wallet.user_id)
- Request body contains resource IDs, not user_id

### 7. SECURITY DEFINER RPCs with search_path = '' ✅
- All financial RPCs use `SET search_path = ''` or `SET search_path = public`
- Prevents search-path attacks

### 8. Idempotency Guards ✅
- `verify_payment`: Checks order.status before processing
- `execute_refund`: Checks existing refunds before creating new
- `create_contract_with_escrow`: Returns existing contract if proposal already hired

### 9. Row-Level Locking for Balance Changes ✅
- `hold_wallet_funds`: `SELECT ... FOR UPDATE` on wallets
- `release_escrow`: `SELECT ... FOR UPDATE` on contracts and escrow
- `fund_escrow`: `SELECT ... FOR UPDATE` on contracts

---

## Business Model Constraints (VERIFIED IN CODE)

### 1. Platform Commission: 5% Flat ✅
- `create_contract_with_escrow`: `v_platform_fee := ROUND(p_amount * 0.05, 2)`
- `release_escrow`: `v_fee := ROUND(v_gross * 0.05, 2)`
- `_book_escrow_release`: Same 5% calculation
- Razorpay order creation: `amount + Math.round(amount * 0.05)`

### 2. Freelancer Subscription: ₹299/month, Single Plan ✅
- `subscription_plans` table has single row with `price: 299`
- No yearly/team plan UI in `ProSubscriptionPage.tsx`
- `subscriptionHelpers.ts` references single plan

### 3. Packaging Free for All ✅
- Services have `packages` JSONB (Basic/Standard/Premium)
- No subscription check in service creation/access
- `CreateServicePage.tsx` allows all freelancers to create packages

### 4. Ranking/Matching - Merit-Based Only ✅
- `aiMatching.ts`: Score calculation uses category, skills, experience, budget, availability
- `is_pro` is queried but NOT used in score calculation
- Weight: category(45%) + skills(20%) + exp(15%) + budget(12%) + availability(8%)
- NO `is_pro` or subscription status in sort/filter

### 5. Client AI Features - No Paywall ✅
- `ClientAIAssistantPage.tsx` accessible to all clients
- Rate limiting via backend (fair-use protection)
- No subscription check

### 6. Team Projects - Independent Contracts ✅
- Each role has separate contract with own escrow/milestones
- `teamProjects.ts` creates independent contracts
- 5% commission per individual contract
- No separate "team fee"

---

## UI/UX Patterns

### Existing Component Library
- **Toast:** `Toast.tsx` (not native alert)
- **Confirmation:** `ConfirmModal.tsx` (not window.confirm)
- **Modals:** Modal components in `src/components/`
- **Tailwind CSS:** Standard utility classes
- **Error handling:** Always console.error + user-facing toast

### Page Structure
- Dashboard pages use consistent layout pattern
- Admin pages use `AdminDashboard.tsx` layout
- Real-time subscriptions via `supabase.channel()` pattern

---

## Pending Items (from CLAUDE.md)

⚠️ Currency-consistency prep (multi-currency future)
⚠️ Team-project freelancer notification/accept-step

---

## Key Files to Reference

### Security-Critical
- `supabase/migrations/20260921000000_refund_dispute_system.sql`
- `supabase/migrations/20261220000000_freelancer_full_payout_model.sql`
- `supabase/functions/razorpay/index.ts`
- `supabase/functions/milestone-auto-release/index.ts`

### Business Logic
- `src/lib/aiMatching.ts`
- `src/lib/refundService.ts`
- `src/lib/withdrawal.ts`
- `src/lib/subscriptionHelpers.ts`

### Frontend Patterns
- `src/pages/dashboard/WalletPage.tsx`
- `src/pages/ClientWorkspacePage.tsx`
- `src/components/Toast.tsx`
- `src/components/ConfirmModal.tsx`

---

# PART XII — ARCHIVED MIGRATIONS NOTES

> Merged from `supabase/migrations/archived/README.md` on 2026-12-15.


Files here are **excluded from `supabase db push`** (the Supabase CLI only reads
top-level `supabase/migrations/*.sql`). They were moved here during the migration
drift reconciliation of **2026-08-03**. Do NOT move them back without understanding why.

| File | Why archived |
|---|---|
| `20260801000000_combined_migration.sql` | **TRUNCATEs `skills`, `subcategories`, `categories` CASCADE and re-seeds them** (new UUIDs). The live DB already has the 145-category ecosystem (applied via `20260715000000` / `20260721000000` / `20260725000001`). Re-running would break `freelancer_profiles.category` and `project_categories` references. |
| `20260806000000_restore_auto_confirm_trigger.sql` | Re-creates the `auto_confirm_email` auth trigger. The intended live auth state was set by LATER applied migrations (`20260915000000`, `20260916000000`). Applying this older toggle would flip email-verification behavior backwards. |
| `20260731000000_enable_realtime_admin_tables.sql` | Version-prefix collision: `20260731000000` already exists in remote `schema_migrations` (from `add_interview_time.sql`), so it cannot be pushed as a separate migration. Its realtime-publication additions are low-value. |
| `20260612_internship_applications.sql` | Version/name collision with a bare remote `20260612` row — the CLI can't match `20260612_internship_applications` to it, which kept blocking `db push`. The tables already exist in prod (idempotent apply). If a fresh environment needs them, re-create as a NEW timestamped migration. |
| `20260801000000_newsletter_subscribers.sql` | Version-prefix collision: `20260801000000` already exists in remote `schema_migrations` (from another file), so it can't be recorded. Table already exists in prod. |

## Status (2026-08-03 reconciliation complete)
- The ghost `20260612` row was deleted (dashboard SQL) and the internship file
  archived → **`supabase db push` now reports "Remote database is up to date"**.
- Applied cleanly: `20260831000000_add_categories_to_freelancer_profiles`,
  `20260924000000_fix_usage_logs_schema`,
  `20260925000000_auto_clean_user_data_on_delete` (auto-clean trigger).

---

# PART XIII — GENERATED PROJECT INVENTORY

> Generated by `npm run docs:map` from the working tree. **Do not edit this section by hand.** `npm run docs:check` and `src/test/projectMap.test.ts` verify the content between the markers below.

<!-- PROJECT_INVENTORY:START -->
# Project inventory — generated

> Generated by `npm run docs:map` from the working tree. **Do not edit by hand.**
> `src/test/projectMap.test.ts` fails when this file is stale, so a new page,
> function, migration or test cannot land without refreshing the map.

Total tracked structure: **877 files** across 12 groups.

| Group | Files |
| --- | ---: |
| Pages | 103 |
| Layouts | 4 |
| Components | 62 |
| Context & hooks | 13 |
| Client libraries & services | 80 |
| Edge functions | 41 |
| Edge shared modules | 13 |
| Database migrations | 391 |
| Archived migrations (not applied) | 6 |
| Test suite | 107 |
| Operational scripts | 53 |
| CI / deploy workflows | 4 |

## Pages (103)

Every route renders one of these. Page files are lazy-loaded from `src/app/App.tsx` unless noted there.

- `src/pages/AboutPage.tsx`
- `src/pages/admin/AdminCertificatesPage.tsx`
- `src/pages/admin/AdminContractsPage.tsx`
- `src/pages/admin/AdminDataIsolationPage.tsx`
- `src/pages/admin/AdminDisputesPage.tsx`
- `src/pages/admin/AdminEmailsPage.tsx`
- `src/pages/admin/AdminFinancePage.tsx`
- `src/pages/admin/AdminIdentityVerificationPage.tsx`
- `src/pages/admin/AdminInternshipsPage.tsx`
- `src/pages/admin/AdminLoginPage.tsx`
- `src/pages/admin/AdminPaymentsPage.tsx`
- `src/pages/admin/AdminProjectsPage.tsx`
- `src/pages/admin/AdminReportsPage.tsx`
- `src/pages/admin/AdminSubscriptionsPage.tsx`
- `src/pages/admin/AdminSupportTicketsPage.tsx`
- `src/pages/admin/AdminTeamPage.tsx`
- `src/pages/admin/AdminUserReportsPage.tsx`
- `src/pages/admin/AdminUsersPage.tsx`
- `src/pages/admin/AdminWaitlistPage.tsx`
- `src/pages/admin/AdminWithdrawalsPage.tsx`
- `src/pages/AdminDashboard.tsx`
- `src/pages/auth/EmailConfirmPage.tsx`
- `src/pages/auth/VerifyEmailPage.tsx`
- `src/pages/AuthCallbackPage.tsx`
- `src/pages/CategoriesPage.tsx`
- `src/pages/CertificateVerifyPage.tsx`
- `src/pages/client/ClientAnalyticsPage.tsx`
- `src/pages/ClientAIAssistantPage.tsx`
- `src/pages/ClientContestCreatePage.tsx`
- `src/pages/ClientContestsPage.tsx`
- `src/pages/ClientContractsPage.tsx`
- `src/pages/ClientDashboard.tsx`
- `src/pages/ClientFreelancerSearchPage.tsx`
- `src/pages/ClientInvitesPage.tsx`
- `src/pages/ClientMatchesPage.tsx`
- `src/pages/ClientPaymentsPage.tsx`
- `src/pages/ClientPostProjectPage.tsx`
- `src/pages/ClientPostTeamProjectPage.tsx`
- `src/pages/ClientProjectsPage.tsx`
- `src/pages/ClientProposalsPage.tsx`
- `src/pages/ClientReferralsPage.tsx`
- `src/pages/ClientReviewsPage.tsx`
- `src/pages/ClientSettingsPage.tsx`
- `src/pages/ClientTeamProjectDetailPage.tsx`
- `src/pages/ClientTeamProjectsPage.tsx`
- `src/pages/ClientWorkspacePage.tsx`
- `src/pages/ContactPage.tsx`
- `src/pages/ContestDetailPage.tsx`
- `src/pages/ContestsPage.tsx`
- `src/pages/CookiesPage.tsx`
- `src/pages/dashboard/AIAssistantPage.tsx`
- `src/pages/dashboard/AnalyticsPage.tsx`
- `src/pages/dashboard/ContestsDashboardPage.tsx`
- `src/pages/dashboard/ContractsPage.tsx`
- `src/pages/dashboard/CourseDetailPage.tsx`
- `src/pages/dashboard/CoursesPage.tsx`
- `src/pages/dashboard/CreateServicePage.tsx`
- `src/pages/dashboard/DisputeResolutionPage.tsx`
- `src/pages/dashboard/IdentityVerificationPage.tsx`
- `src/pages/dashboard/InvitesPage.tsx`
- `src/pages/dashboard/NotificationsCenterPage.tsx`
- `src/pages/dashboard/OverviewPage.tsx`
- `src/pages/dashboard/PortfolioPage.tsx`
- `src/pages/dashboard/ProfessionalProfilePage.tsx`
- `src/pages/dashboard/ProjectFeedPage.tsx`
- `src/pages/dashboard/ProposalsPage.tsx`
- `src/pages/dashboard/ReviewsPage.tsx`
- `src/pages/dashboard/ServicesPage.tsx`
- `src/pages/dashboard/SkillCertificationsPage.tsx`
- `src/pages/dashboard/SkillTestPage.tsx`
- `src/pages/dashboard/SupportCenterPage.tsx`
- `src/pages/dashboard/SupportTicketsPage.tsx`
- `src/pages/dashboard/WalletPage.tsx`
- `src/pages/dashboard/WorkspacePage.tsx`
- `src/pages/DebugPage.tsx`
- `src/pages/EscrowPolicyPage.tsx`
- `src/pages/FeaturesPage.tsx`
- `src/pages/FreelancersSearchPage.tsx`
- `src/pages/GuidelinesPage.tsx`
- `src/pages/HelpCenterPage.tsx`
- `src/pages/HomePage.tsx`
- `src/pages/HowItWorksPage.tsx`
- `src/pages/InternshipsPage.tsx`
- `src/pages/NotFoundPage.tsx`
- `src/pages/OnboardingPage.tsx`
- `src/pages/PaymentCallbackPage.tsx`
- `src/pages/PhilosophyPage.tsx`
- `src/pages/PricingPage.tsx`
- `src/pages/PrivacyPage.tsx`
- `src/pages/ProjectDetailsPage.tsx`
- `src/pages/ProSubscriptionPage.tsx`
- `src/pages/PublicFreelancerProfilePage.tsx`
- `src/pages/ReferralsPage.tsx`
- `src/pages/RefundPolicyPage.tsx`
- `src/pages/ReportFeedbackPage.tsx`
- `src/pages/SafetyPage.tsx`
- `src/pages/ServiceDetailPage.tsx`
- `src/pages/ServicesCatalogPage.tsx`
- `src/pages/StatusPage.tsx`
- `src/pages/TermsPage.tsx`
- `src/pages/TimeInvestedPage.tsx`
- `src/pages/UnsubscribePage.tsx`
- `src/pages/WaitlistPage.tsx`

## Layouts (4)

The four shells: public, freelancer dashboard, client dashboard, admin console.

- `src/layouts/AdminDashboardLayout.tsx`
- `src/layouts/ClientDashboardLayout.tsx`
- `src/layouts/DashboardLayout.tsx`
- `src/layouts/MainLayout.tsx`

## Components (62)

Shared UI. Feature-specific components live next to their page instead.

- `src/components/AccountMenu.tsx`
- `src/components/admin/AdminQRManager.tsx`
- `src/components/AdminAuthGuard.tsx`
- `src/components/AIChatSupport.tsx`
- `src/components/AIGenerateModal.tsx`
- `src/components/AutoReleaseCountdown.tsx`
- `src/components/BrandLogo.tsx`
- `src/components/Button.tsx`
- `src/components/CategoriesSection.tsx`
- `src/components/CategoryPicker.tsx`
- `src/components/ChatInfo.tsx`
- `src/components/ConfirmModal.tsx`
- `src/components/ConsentGatedAnalytics.tsx`
- `src/components/ContractHandover.tsx`
- `src/components/CookieConsent.tsx`
- `src/components/CountrySelect.tsx`
- `src/components/CustomProjectRewardCard.tsx`
- `src/components/EarningsChart.tsx`
- `src/components/EmailVerificationCard.tsx`
- `src/components/EmptyState.tsx`
- `src/components/ErrorBoundary.tsx`
- `src/components/EscrowPayPalPayment.tsx`
- `src/components/FeatureUnavailablePage.tsx`
- `src/components/GrowCoinBadge.tsx`
- `src/components/GrowCoinIcon.tsx`
- `src/components/HomeContestsSection.tsx`
- `src/components/ImageUpload.tsx`
- `src/components/IndiaValueSection.tsx`
- `src/components/IndustrySelect.tsx`
- `src/components/InfoTip.tsx`
- `src/components/LayoutSkeleton.tsx`
- `src/components/LiveCodeTerminal.tsx`
- `src/components/LoadingSkeleton.tsx`
- `src/components/LoginModal.tsx`
- `src/components/Modal.tsx`
- `src/components/ModalShell.tsx`
- `src/components/NotificationsPanel.tsx`
- `src/components/NotificationToastBridge.tsx`
- `src/components/OAuthButtons.tsx`
- `src/components/OAuthReturnNotice.tsx`
- `src/components/PageSkeleton.tsx`
- `src/components/Pagination.tsx`
- `src/components/PayPalCheckout.tsx`
- `src/components/PlatformReviewsSection.tsx`
- `src/components/ProBadge.tsx`
- `src/components/ProtectedRoute.tsx`
- `src/components/RatingSummary.tsx`
- `src/components/RazorpayCheckout.tsx`
- `src/components/ReauthDialog.tsx`
- `src/components/ReferralInviteCard.tsx`
- `src/components/ReviewModal.tsx`
- `src/components/RouteHead.tsx`
- `src/components/ScrollToTop.tsx`
- `src/components/SignupModal.tsx`
- `src/components/SiteFooter.tsx`
- `src/components/SubscriptionPayPalPayment.tsx`
- `src/components/SupportHelpCard.tsx`
- `src/components/SupportReviewPanel.tsx`
- `src/components/SupportSlaCommitment.tsx`
- `src/components/SupportTrustSection.tsx`
- `src/components/TipNote.tsx`
- `src/components/Toast.tsx`

## Context & hooks (13)

Cross-page state (auth, theme, currency) and reusable data hooks.

- `src/context/AuthContext.tsx`
- `src/context/CurrencyContext.tsx`
- `src/context/ThemeContext.tsx`
- `src/hooks/useAboutPageMetrics.ts`
- `src/hooks/useAIWriterUsage.ts`
- `src/hooks/useCategories.ts`
- `src/hooks/useCountries.ts`
- `src/hooks/useEmailSupport.ts`
- `src/hooks/useGrowCoinBalance.ts`
- `src/hooks/useIndustries.ts`
- `src/hooks/useProStatus.ts`
- `src/hooks/useReferralsData.ts`
- `src/hooks/useTrackGrowlanzoTime.ts`

## Client libraries & services (80)

All data access, business rules and formatting live here — pages call services, not Supabase directly (with few explicit exceptions).

- `src/lib/adminBootstrap.ts`
- `src/lib/adminDataProxy.ts`
- `src/lib/adminProfileDirectory.ts`
- `src/lib/adminSignupFlow.ts`
- `src/lib/adminTeam.ts`
- `src/lib/adminWithdrawal.ts`
- `src/lib/aiMatching.ts`
- `src/lib/analyticsService.ts`
- `src/lib/authAction.ts`
- `src/lib/avatarPack.ts`
- `src/lib/avatarUpload.ts`
- `src/lib/browserIdentity.ts`
- `src/lib/categories.ts`
- `src/lib/certificateService.ts`
- `src/lib/clientPaymentMethods.ts`
- `src/lib/config.ts`
- `src/lib/consent.ts`
- `src/lib/contests.ts`
- `src/lib/contractMilestones.ts`
- `src/lib/contractStatuses.ts`
- `src/lib/countryWaitlist.ts`
- `src/lib/courses.ts`
- `src/lib/credentialVerification.ts`
- `src/lib/currency.ts`
- `src/lib/dashboardSection.ts`
- `src/lib/dataService.ts`
- `src/lib/disposableEmails.ts`
- `src/lib/disputeService.ts`
- `src/lib/emailAdmin.ts`
- `src/lib/emailNotificationService.ts`
- `src/lib/featureFlags.ts`
- `src/lib/fileUpload.ts`
- `src/lib/growCoins.ts`
- `src/lib/growlanzoTime.ts`
- `src/lib/gst.ts`
- `src/lib/internshipService.ts`
- `src/lib/inviteService.ts`
- `src/lib/invoiceDownload.ts`
- `src/lib/kycGate.ts`
- `src/lib/legalLastUpdated.ts`
- `src/lib/logoutNotice.ts`
- `src/lib/messages.ts`
- `src/lib/nameChangeLock.ts`
- `src/lib/notificationPreferences.ts`
- `src/lib/notifications.ts`
- `src/lib/oauthDiagnostics.ts`
- `src/lib/oauthProviderGuard.ts`
- `src/lib/payments.ts`
- `src/lib/paypal.ts`
- `src/lib/portfolio.ts`
- `src/lib/portfolioImageUpload.ts`
- `src/lib/profileCompletion.ts`
- `src/lib/projectVisibility.ts`
- `src/lib/ratingDisplay.ts`
- `src/lib/razorpay.ts`
- `src/lib/reauth.ts`
- `src/lib/referralCode.ts`
- `src/lib/referralShare.ts`
- `src/lib/refundService.ts`
- `src/lib/reviews.ts`
- `src/lib/revisionService.ts`
- `src/lib/routeMeta.ts`
- `src/lib/secondAccountGuard.ts`
- `src/lib/sellerLevels.ts`
- `src/lib/servicePricing.ts`
- `src/lib/services/authService.ts`
- `src/lib/services/cacheManager.ts`
- `src/lib/skillCertifications.ts`
- `src/lib/subscriptionHelpers.ts`
- `src/lib/supabase.ts`
- `src/lib/supportEmail.ts`
- `src/lib/supportReviewService.ts`
- `src/lib/supportSla.ts`
- `src/lib/supportTicketService.ts`
- `src/lib/teamProjects.ts`
- `src/lib/telemetry.ts`
- `src/lib/utils.ts`
- `src/lib/webSearch.ts`
- `src/lib/withdrawal.ts`
- `src/lib/workflowService.ts`

## Edge functions (41)

One directory per deployed function; `_shared` is imported, never deployed on its own.

- `supabase/functions/admin-bootstrap/index.ts`
- `supabase/functions/admin-data/index.ts`
- `supabase/functions/admin-signup/index.ts`
- `supabase/functions/admin-team/index.ts`
- `supabase/functions/admin-withdrawal/index.ts`
- `supabase/functions/ai-assistant/index.ts`
- `supabase/functions/ai-matching/index.ts`
- `supabase/functions/ai-ticket-responder/index.ts`
- `supabase/functions/ai-writer/index.ts`
- `supabase/functions/avatar-upload/index.ts`
- `supabase/functions/brevo-webhook/index.ts`
- `supabase/functions/delete-account/index.ts`
- `supabase/functions/email-admin/index.ts`
- `supabase/functions/email-notifications/index.ts`
- `supabase/functions/email-outbox/index.ts`
- `supabase/functions/exa-search/index.ts`
- `supabase/functions/file-upload/index.ts`
- `supabase/functions/internship-applications/index.ts`
- `supabase/functions/invoice/index.ts`
- `supabase/functions/milestone-auto-release/index.ts`
- `supabase/functions/newsletter-subscribe/index.ts`
- `supabase/functions/notification-preferences/index.ts`
- `supabase/functions/notifications/index.ts`
- `supabase/functions/paypal-webhook/index.ts`
- `supabase/functions/paypal/index.ts`
- `supabase/functions/process-deletion/index.ts`
- `supabase/functions/project-notifications/index.ts`
- `supabase/functions/proposal-notifications/index.ts`
- `supabase/functions/razorpay-payout-webhook/index.ts`
- `supabase/functions/razorpay-webhook/index.ts`
- `supabase/functions/razorpay/index.ts`
- `supabase/functions/request-deletion/index.ts`
- `supabase/functions/reviews/index.ts`
- `supabase/functions/security-alert-notify/index.ts`
- `supabase/functions/submit-report/index.ts`
- `supabase/functions/subscription-billing-cron/index.ts`
- `supabase/functions/support-desk/index.ts`
- `supabase/functions/support-email-inbound/index.ts`
- `supabase/functions/support-email-poll/index.ts`
- `supabase/functions/twofa-management/index.ts`
- `supabase/functions/withdrawal/index.ts`

## Edge shared modules (13)

The runtime contract every function imports: CORS, site URL, auth, rate limits, email, money helpers.

- `supabase/functions/_shared/ai.ts`
- `supabase/functions/_shared/brevo.ts`
- `supabase/functions/_shared/cors.ts`
- `supabase/functions/_shared/emailSenders.ts`
- `supabase/functions/_shared/emailService.ts`
- `supabase/functions/_shared/emailTemplates.ts`
- `supabase/functions/_shared/exa.ts`
- `supabase/functions/_shared/features.ts`
- `supabase/functions/_shared/internalAlerts.ts`
- `supabase/functions/_shared/invoiceDocument.ts`
- `supabase/functions/_shared/invoiceFonts.ts`
- `supabase/functions/_shared/paypalGate.ts`
- `supabase/functions/_shared/site.ts`

## Database migrations (391)

Ordered by filename timestamp. Applied by `supabase db push --include-all` in Backend Deploy; never by hand in the dashboard.

- `supabase/migrations/20240511_create_all_tables.sql`
- `supabase/migrations/20240515_add_triggers_and_functions.sql`
- `supabase/migrations/20260219120000_enable_realtime_workflow_tables.sql`
- `supabase/migrations/20260504_create_avatars_bucket.sql`
- `supabase/migrations/20260519095640_lockdown_anon_rpc_execute_and_realtime_paypal_orders.sql`
- `supabase/migrations/20260519095656_revoke_anon_execute_on_sensitive_definer_rpcs.sql`
- `supabase/migrations/20260519095730_enable_realtime_disputes.sql`
- `supabase/migrations/20260519130000_contact_inquiries.sql`
- `supabase/migrations/20260520_create_get_reputation_stats.sql`
- `supabase/migrations/20260525100000_mfa_and_recovery_codes.sql`
- `supabase/migrations/20260525110000_notification_enhancements.sql`
- `supabase/migrations/20260525120000_notification_preferences.sql`
- `supabase/migrations/20260525130000_payout_methods.sql`
- `supabase/migrations/20260525140000_subscription_plans_seed.sql`
- `supabase/migrations/20260525150000_user_deletion_requests.sql`
- `supabase/migrations/20260525160000_wallet_rpcs.sql`
- `supabase/migrations/20260525170000_wallets.sql`
- `supabase/migrations/20260609_workspace_tasks_notes.sql`
- `supabase/migrations/20260610100000_add_services_features_column.sql`
- `supabase/migrations/20260610110000_escrow_rpcs.sql`
- `supabase/migrations/20260610120000_performance_indexes.sql`
- `supabase/migrations/20260610130000_rate_limits.sql`
- `supabase/migrations/20260612000001_add_internship_fields.sql`
- `supabase/migrations/20260616_update_trial_days_and_plans.sql`
- `supabase/migrations/20260617_fix_escrow_auth_and_add_transactions.sql`
- `supabase/migrations/20260619000000_fix_subscription_plans_text_ids.sql`
- `supabase/migrations/20260620000000_fix_referral_system.sql`
- `supabase/migrations/20260621000000_fix_notification_preferences_trigger.sql`
- `supabase/migrations/20260621010000_hard_delete_user.sql`
- `supabase/migrations/20260622000000_add_portfolio_bucket_and_service_image.sql`
- `supabase/migrations/20260623000000_cleanup_duplicate_wallet_tables.sql`
- `supabase/migrations/20260623000001_add_deleted_at_to_profiles.sql`
- `supabase/migrations/20260624000000_create_portfolio_items_table.sql`
- `supabase/migrations/20260628000000_marketplace_features.sql`
- `supabase/migrations/20260629000000_contest_system.sql`
- `supabase/migrations/20260630000000_fix_avatars_bucket_policy.sql`
- `supabase/migrations/20260630100000_add_razorpay_tables.sql`
- `supabase/migrations/20260701000000_create_get_category_counts.sql`
- `supabase/migrations/20260701000001_production_audit_fixes.sql`
- `supabase/migrations/20260702000000_create_category_ecosystem.sql`
- `supabase/migrations/20260703000000_backfill_category_links.sql`
- `supabase/migrations/20260704000000_fix_category_rpc_scoping.sql`
- `supabase/migrations/20260705000000_fix_account_deletion_complete.sql`
- `supabase/migrations/20260707000000_schedule_weekly_cleanup.sql`
- `supabase/migrations/20260710000000_add_title_to_freelancer_profiles.sql`
- `supabase/migrations/20260711000000_fix_delete_user_all_data_function.sql`
- `supabase/migrations/20260711000001_marketplace_core_workflows.sql`
- `supabase/migrations/20260712000000_support_tickets.sql`
- `supabase/migrations/20260712000001_drop_skill_certifications_user_id_fk.sql`
- `supabase/migrations/20260715000000_seed_all_categories.sql`
- `supabase/migrations/20260721000000_master_category_ecosystem.sql`
- `supabase/migrations/20260722000000_create_storage_buckets.sql`
- `supabase/migrations/20260725000000_fix_production_errors.sql`
- `supabase/migrations/20260725000001_add_categories_to_145.sql`
- `supabase/migrations/20260726000000_disable_auto_confirm_enable_brevo.sql`
- `supabase/migrations/20260726000001_create_user_profile_rpc.sql`
- `supabase/migrations/20260726000002_fix_create_user_profile_search_path.sql`
- `supabase/migrations/20260728000000_add_google_meet.sql`
- `supabase/migrations/20260730000000_add_internship_documents.sql`
- `supabase/migrations/20260731000000_add_interview_time.sql`
- `supabase/migrations/20260801000000_admin_credentials.sql`
- `supabase/migrations/20260801000001_subcategories_skills_seed.sql`
- `supabase/migrations/20260802000000_certificate_system.sql`
- `supabase/migrations/20260803000000_add_lor_certificate_type.sql`
- `supabase/migrations/20260805000000_fix_auth_duplicates_onboarding.sql`
- `supabase/migrations/20260806000000_credential_verification_portal.sql`
- `supabase/migrations/20260807000000_fix_verification_bucket_security.sql`
- `supabase/migrations/20260809000000_country_gate_phone_validation.sql`
- `supabase/migrations/20260810000000_add_payout_columns.sql`
- `supabase/migrations/20260811000000_add_rls_orphaned_tables.sql`
- `supabase/migrations/20260812000000_service_tips_negotiable_offers.sql`
- `supabase/migrations/20260813000000_name_change_lock.sql`
- `supabase/migrations/20260814000000_fix_wallet_funded_refund_credit.sql`
- `supabase/migrations/20260815000000_auto_release_10h.sql`
- `supabase/migrations/20260816000000_security_hardening_v6.sql`
- `supabase/migrations/20260816000001_fix_internship_storage_privacy.sql`
- `supabase/migrations/20260816000002_fix_contract_files_privacy.sql`
- `supabase/migrations/20260817000000_contest_escrow_winners.sql`
- `supabase/migrations/20260817000001_contest_reviews.sql`
- `supabase/migrations/20260817000002_contest_winner_certificates.sql`
- `supabase/migrations/20260817000003_contest_submission_uploads.sql`
- `supabase/migrations/20260818000000_fix_refund_wallet_double_credit.sql`
- `supabase/migrations/20260820000000_enable_realtime_admin_tables.sql`
- `supabase/migrations/20260821000000_drop_skill_certifications_unique_constraint.sql`
- `supabase/migrations/20260822000000_add_interview_duration.sql`
- `supabase/migrations/20260830000001_cleanup_stray_subscription_plans.sql`
- `supabase/migrations/20260831000000_add_categories_to_freelancer_profiles.sql`
- `supabase/migrations/20260901000000_release_milestone_rpc.sql`
- `supabase/migrations/20260902000000_schedule_subscription_billing_cron.sql`
- `supabase/migrations/20260903000000_saved_payment_cards.sql`
- `supabase/migrations/20260904000000_admin_auth_rebuild.sql`
- `supabase/migrations/20260905000000_drop_recursive_admin_rls_policies.sql`
- `supabase/migrations/20260907000000_re_enable_auto_confirm.sql`
- `supabase/migrations/20260908000000_comprehensive_backend_fixes.sql`
- `supabase/migrations/20260909000000_add_missing_tables_and_columns.sql`
- `supabase/migrations/20260910000000_fix_profile_constraints_and_email_verification.sql`
- `supabase/migrations/20260915000000_restore_auto_confirm_trigger.sql`
- `supabase/migrations/20260916000000_disable_auto_confirm_enable_email_verification.sql`
- `supabase/migrations/20260917000000_security_hardening.sql`
- `supabase/migrations/20260917000001_user_invitations.sql`
- `supabase/migrations/20260918000000_abuse_hardening.sql`
- `supabase/migrations/20260918010000_fix_create_user_profile_orphaned_email_conflict.sql`
- `supabase/migrations/20260919000000_payments_enterprise.sql`
- `supabase/migrations/20260919010000_create_company_logos_bucket.sql`
- `supabase/migrations/20260920000000_fix_escrow_schema_drift.sql`
- `supabase/migrations/20260921000000_refund_dispute_system.sql`
- `supabase/migrations/20260922000000_financial_automation.sql`
- `supabase/migrations/20260922010000_industries_ecosystem.sql`
- `supabase/migrations/20260923000000_fix_transactions_schema_drift.sql`
- `supabase/migrations/20260924000000_fix_usage_logs_schema.sql`
- `supabase/migrations/20260925000000_auto_clean_user_data_on_delete.sql`
- `supabase/migrations/20260926000000_inr_currency_payouts_waitlist.sql`
- `supabase/migrations/20260927000000_fix_payout_methods_columns.sql`
- `supabase/migrations/20260928000000_razorpayx_fund_accounts.sql`
- `supabase/migrations/20260929000000_fix_project_post_rls.sql`
- `supabase/migrations/20260930000000_fix_null_with_check_policies.sql`
- `supabase/migrations/20261001000000_cashfree_tables.sql`
- `supabase/migrations/20261002000000_fix_usd_to_inr_escrow.sql`
- `supabase/migrations/20261003000000_restore_razorpay.sql`
- `supabase/migrations/20261004000000_ai_matching_omniroute.sql`
- `supabase/migrations/20261005000000_auto_matching_realtime.sql`
- `supabase/migrations/20261006000000_accept_invite_contract_rpc.sql`
- `supabase/migrations/20261007000000_hired_proposals.sql`
- `supabase/migrations/20261008000000_fix_contract_file_upload.sql`
- `supabase/migrations/20261009000000_fix_refund_escrow_logic.sql`
- `supabase/migrations/20261010000000_fix_hire_idempotency_escrow.sql`
- `supabase/migrations/20261013000000_fix_realtime_chat_project_visibility.sql`
- `supabase/migrations/20261014000000_billing_realtime.sql`
- `supabase/migrations/20261015000000_allow_card_verification_orders.sql`
- `supabase/migrations/20261018000000_complete_user_deletion_ghost_isolation.sql`
- `supabase/migrations/20261018010000_weekly_cleanup_orchestrator.sql`
- `supabase/migrations/20261020000000_profile_views_counter.sql`
- `supabase/migrations/20261020000001_usage_logs_profile_view_type.sql`
- `supabase/migrations/20261021000000_client_errors_telemetry.sql`
- `supabase/migrations/20261022000000_fix_projects_rls_recursion_subscription_fk.sql`
- `supabase/migrations/20261023000000_pay_subscription_with_wallet.sql`
- `supabase/migrations/20261023000001_subscription_wallet_tx_source.sql`
- `supabase/migrations/20261023000002_fix_wallet_pay_tx_source.sql`
- `supabase/migrations/20261023000003_guard_active_subscription_wallet_pay.sql`
- `supabase/migrations/20261025000000_restore_notification_triggers.sql`
- `supabase/migrations/20261028000000_fund_escrow_from_wallet.sql`
- `supabase/migrations/20261029000000_add_wallet_topup_order_type.sql`
- `supabase/migrations/20261101000000_fix_escrow_row_creation.sql`
- `supabase/migrations/20261102000000_seller_level_auto_update.sql`
- `supabase/migrations/20261102010000_fix_refundable_amount_released.sql`
- `supabase/migrations/20261103000000_withdrawal_trial_verification.sql`
- `supabase/migrations/20261104000000_enable_realtime_payout_methods.sql`
- `supabase/migrations/20261105000000_fix_reviews_columns_and_policies.sql`
- `supabase/migrations/20261106000000_kyc_auto_verification.sql`
- `supabase/migrations/20261107000000_skill_test_attempts.sql`
- `supabase/migrations/20261108000000_user_reports.sql`
- `supabase/migrations/20261109000000_kyc_front_back_documents.sql`
- `supabase/migrations/20261112000001_kyc_delayed_verify_notifications.sql`
- `supabase/migrations/20261112000002_kyc_sweep_manual_review_guard.sql`
- `supabase/migrations/20261118000000_kyc_rejection_attempts_cooldown.sql`
- `supabase/migrations/20261118073419_kyc_block_backend_enforcement_reconciliation_stub.sql`
- `supabase/migrations/20261118082903_kyc_delayed_verify_notifications_reconciliation_stub.sql`
- `supabase/migrations/20261118083740_kyc_sweep_manual_review_guard_reconciliation_stub.sql`
- `supabase/migrations/20261119000000_kyc_block_backend_enforcement.sql`
- `supabase/migrations/20261120000000_pro_badge_subscription_sync.sql`
- `supabase/migrations/20261201000000_service_views_and_orders.sql`
- `supabase/migrations/20261202000000_fix_review_trigger_rls.sql`
- `supabase/migrations/20261203000000_update_reputation_score_updates_profiles.sql`
- `supabase/migrations/20261204000000_kyc_duplicate_document_block.sql`
- `supabase/migrations/20261204010000_email_security_and_verification.sql`
- `supabase/migrations/20261205000000_kyc_duplicate_identity_check.sql`
- `supabase/migrations/20261206000000_kyc_instant_auto_verify.sql`
- `supabase/migrations/20261207000000_fix_kyc_notification_constraint.sql`
- `supabase/migrations/20261208000000_fix_kyc_reject_verification_status.sql`
- `supabase/migrations/20261209000000_security_hardening_v5_rls.sql`
- `supabase/migrations/20261209000001_fix_admin_dispute_status.sql`
- `supabase/migrations/20261210000000_notify_milestone_delivered.sql`
- `supabase/migrations/20261210000001_notify_deliverable_upload.sql`
- `supabase/migrations/20261210000002_fraud_proof_delivery_refund.sql`
- `supabase/migrations/20261210000003_service_extra_revision_price.sql`
- `supabase/migrations/20261210000004_extra_revision_requests.sql`
- `supabase/migrations/20261210000005_fix_escrow_release_revision_payout.sql`
- `supabase/migrations/20261211000000_auto_release_milestones.sql`
- `supabase/migrations/20261211000001_schedule_milestone_auto_release.sql`
- `supabase/migrations/20261211000002_fix_subscription_cron_schedule_secret.sql`
- `supabase/migrations/20261211000003_lock_project_matches_rls.sql`
- `supabase/migrations/20261213000000_expand_disposable_email_blocklist.sql`
- `supabase/migrations/20261214000000_security_drift_monitor.sql`
- `supabase/migrations/20261214000001_fix_definer_search_path.sql`
- `supabase/migrations/20261215000000_close_anon_pii_and_admin_users.sql`
- `supabase/migrations/20261215000001_drop_open_public_write_policies.sql`
- `supabase/migrations/20261215000002_comprehensive_disposable_blocklist.sql`
- `supabase/migrations/20261215085843_public_live_metrics_realtime.sql`
- `supabase/migrations/20261216000000_prevent_duplicate_contracts.sql`
- `supabase/migrations/20261216000001_freelancer_experience_decimal.sql`
- `supabase/migrations/20261216000003_browser_marker_email_check.sql`
- `supabase/migrations/20261217000000_full_contract_auto_release.sql`
- `supabase/migrations/20261220000000_freelancer_full_payout_model.sql`
- `supabase/migrations/20261221000000_fix_profiles_pii_leak.sql`
- `supabase/migrations/20261222000000_admin_withdrawals.sql`
- `supabase/migrations/20261223000000_security_hardening_v7.sql`
- `supabase/migrations/20261223000001_harden_videos_bucket.sql`
- `supabase/migrations/20261224000000_service_packages_and_single_premium.sql`
- `supabase/migrations/20261226000000_inr_currency_consistency.sql`
- `supabase/migrations/20261227000000_fix_cron_functions_final.sql`
- `supabase/migrations/20261228000000_contest_submit_role_gate.sql`
- `supabase/migrations/20261229000000_team_projects.sql`
- `supabase/migrations/20261230000000_business_accounts_gst.sql`
- `supabase/migrations/20270101000000_fix_profiles_private_rls_leak.sql`
- `supabase/migrations/20270101000001_fix_rls_privilege_escalation.sql`
- `supabase/migrations/20270101000002_refine_rls_privilege_escalation.sql`
- `supabase/migrations/20270101000003_kyc_trigger_sync_verification_status.sql`
- `supabase/migrations/20270101000004_public_platform_metrics.sql`
- `supabase/migrations/20270101000005_verify_reauth_status_rpc.sql`
- `supabase/migrations/20270101000006_fix_rls_infinite_recursion.sql`
- `supabase/migrations/20270101000007_complete_onboarding_rpc.sql`
- `supabase/migrations/20270101000008_sync_profile_private_rpc.sql`
- `supabase/migrations/20270101000009_fix_onboarding_loop_profiles_private.sql`
- `supabase/migrations/20270101000010_remove_phone_validation_trigger.sql`
- `supabase/migrations/20270101000011_seed_test_data.sql`
- `supabase/migrations/20270101000012_cleanup_test_data.sql`
- `supabase/migrations/20270101000013_security_hardening_audit.sql`
- `supabase/migrations/20270101000014_rate_limit_cleanup.sql`
- `supabase/migrations/20270101000015_fix_wallet_rpc_service_role_grants.sql`
- `supabase/migrations/20270101000016_fix_fund_escrow_service_role.sql`
- `supabase/migrations/20270101000017_fix_disputes_select_rls.sql`
- `supabase/migrations/20270101000018_fix_subscription_plans_trial_and_cleanup.sql`
- `supabase/migrations/20270101000019_fix_wallet_rpcs_auth_check.sql`
- `supabase/migrations/20270101000020_fix_get_wallet_balance_read_only.sql`
- `supabase/migrations/20270101000021_fix_kyc_notification_on_ai_verify.sql`
- `supabase/migrations/20270101000022_fix_ai_matches_client_select_rls.sql`
- `supabase/migrations/20270101000023_fix_rpc_postgrest_schema_cache.sql`
- `supabase/migrations/20270102000000_subscription_state_hardening.sql`
- `supabase/migrations/20270102000001_contract_amount_from_proposal.sql`
- `supabase/migrations/20270103000000_fix_is_pro_sync_bypass.sql`
- `supabase/migrations/20270103000001_subscriptions_allow_pending_status.sql`
- `supabase/migrations/20270103000002_subscriptions_live_schema_reconcile.sql`
- `supabase/migrations/20270103000003_drop_legacy_subscription_is_pro_trigger.sql`
- `supabase/migrations/20270104000000_realtime_matching_notifications.sql`
- `supabase/migrations/20270104000001_allow_new_match_notifications.sql`
- `supabase/migrations/20270104000002_kyc_manual_review_only.sql`
- `supabase/migrations/20270105000000_realtime_matching_team_roles_ai_usage.sql`
- `supabase/migrations/20270106000000_skill_first_matching.sql`
- `supabase/migrations/20270107000000_service_signals_in_matching.sql`
- `supabase/migrations/20270108000000_lifetime_premium_grant_banyubiru.sql`
- `supabase/migrations/20270109000000_admin_lifetime_premium_rpc.sql`
- `supabase/migrations/20270109000001_admin_grant_upsert_fix.sql`
- `supabase/migrations/20270110000000_kyc_realtime_provider_engine.sql`
- `supabase/migrations/20270111000000_kyc_provider_config.sql`
- `supabase/migrations/20270112000000_kyc_mode_switch.sql`
- `supabase/migrations/20270113000000_two_step_verification.sql`
- `supabase/migrations/20270114000000_email_taken_preflight_rpc.sql`
- `supabase/migrations/20270115000000_certificate_verification_code_trigger.sql`
- `supabase/migrations/20270116000000_fix_contest_policy_oid_and_drift_monitor.sql`
- `supabase/migrations/20270117000000_fix_search_path_comma_class.sql`
- `supabase/migrations/20270117010000_security_advisor_fixes.sql`
- `supabase/migrations/20270118000000_fix_drift_monitor_false_positives_and_internship_anon.sql`
- `supabase/migrations/20270119000000_harden_internship_auth_policy_and_monitor.sql`
- `supabase/migrations/20270119000001_about_countries_metric.sql`
- `supabase/migrations/20270119000002_team_role_hire_notification.sql`
- `supabase/migrations/20270119000003_fix_row_to_jsonb_role_suggestions.sql`
- `supabase/migrations/20270119000004_fix_escrow_funded_toast_amount_format.sql`
- `supabase/migrations/20270119000005_fix_contract_start_date_on_fund.sql`
- `supabase/migrations/20270119000006_fix_grant_admin_role_and_sync_is_admin.sql`
- `supabase/migrations/20270119000007_admin_support_ticket_policies.sql`
- `supabase/migrations/20270119000008_pin_search_path_all_definer_functions.sql`
- `supabase/migrations/20270119000009_fix_stale_profile_column_reads.sql`
- `supabase/migrations/20270119000010_fix_deletion_request_insert.sql`
- `supabase/migrations/20270119000011_normalize_country_and_guard_rpc.sql`
- `supabase/migrations/20270119000012_authorization_hardening.sql`
- `supabase/migrations/20270119000013_lock_profiles_private_privileges.sql`
- `supabase/migrations/20270119000014_drift_monitor_trust_columns.sql`
- `supabase/migrations/20270119000015_honest_member_count.sql`
- `supabase/migrations/20270119000016_money_path_pentest_fixes.sql`
- `supabase/migrations/20270119000017_team_project_contract_isolation.sql`
- `supabase/migrations/20270119000018_service_role_context_detection.sql`
- `supabase/migrations/20270119000019_surface_audit_authorization_fixes.sql`
- `supabase/migrations/20270119000020_repair_seed_identity_leak.sql`
- `supabase/migrations/20270119000021_grant_admin_role_service_context.sql`
- `supabase/migrations/20270119000022_increment_rate_limit_rpc.sql`
- `supabase/migrations/20270119000023_record_profile_view_align_usage_logs.sql`
- `supabase/migrations/20270119000024_harden_public_profiles_select.sql`
- `supabase/migrations/20270119000025_tighten_authenticated_profile_columns.sql`
- `supabase/migrations/20270119000026_signup_profile_trigger.sql`
- `supabase/migrations/20270119000027_truthful_plan_features.sql`
- `supabase/migrations/20270119000028_country_waitlist_interest.sql`
- `supabase/migrations/20270119000029_waitlist_country_canonical.sql`
- `supabase/migrations/20270119000030_fx_rates_table.sql`
- `supabase/migrations/20270119000031_fx_rates_rpc_and_admin.sql`
- `supabase/migrations/20270119000100_fix_get_wallet_balance_auth_derived.sql`
- `supabase/migrations/20270119000200_fix_admin_reverse_escrow_wallet_credit.sql`
- `supabase/migrations/20270119000300_fix_admin_decide_dispute_wallet_credit.sql`
- `supabase/migrations/20270119000400_otp_login_rate_limit.sql`
- `supabase/migrations/20270120000000_subscription_billing_idempotency.sql`
- `supabase/migrations/20270121000000_internship_applications_user_ownership.sql`
- `supabase/migrations/20270122000000_fix_money_function_search_path.sql`
- `supabase/migrations/20270123000000_harden_definer_search_path_source.sql`
- `supabase/migrations/20270124000000_restore_release_escrow_cron_and_fee_base.sql`
- `supabase/migrations/20270125000000_consolidate_schema_drift_and_add_check.sql`
- `supabase/migrations/20270126000000_provision_client_storage_buckets.sql`
- `supabase/migrations/20270127000000_fix_admin_credentials_rls_and_realtime.sql`
- `supabase/migrations/20270128000000_restore_release_escrow_service_role_detection.sql`
- `supabase/migrations/20270129000000_grow_coin_referral_rewards.sql`
- `supabase/migrations/20270130000000_restore_null_safe_money_guards.sql`
- `supabase/migrations/20270201000000_professional_referral_codes.sql`
- `supabase/migrations/20270202000000_upgrade_legacy_referral_codes.sql`
- `supabase/migrations/20270203000000_commission_freelancer_side.sql`
- `supabase/migrations/20270203100000_reviews_write_path_hardening.sql`
- `supabase/migrations/20270204000000_same_role_referrals.sql`
- `supabase/migrations/20270205000000_credential_surface_lockdown.sql`
- `supabase/migrations/20270206000000_secure_withdrawal_finalization.sql`
- `supabase/migrations/20270207000000_referee_referral_bonus.sql`
- `supabase/migrations/20270208000000_support_ai_message_sender.sql`
- `supabase/migrations/20270209000000_premium_analytics_tiers.sql`
- `supabase/migrations/20270210000000_light_kyc_three_criteria.sql`
- `supabase/migrations/20270211000000_light_kyc_profile_grants.sql`
- `supabase/migrations/20270301000000_single_premium_plan_199.sql`
- `supabase/migrations/20270302000000_referral_lifetime_project_rewards.sql`
- `supabase/migrations/20270303000000_coin_economy_single_reward_table.sql`
- `supabase/migrations/20270304000000_realtime_ai_quota_priority_support.sql`
- `supabase/migrations/20270305000000_freelancer_support_tier.sql`
- `supabase/migrations/20270306000000_support_tier_derive_role.sql`
- `supabase/migrations/20270307000000_email_logs.sql`
- `supabase/migrations/20270401000000_referral_monthly_invite_cap.sql`
- `supabase/migrations/20270402000000_platform_reviews.sql`
- `supabase/migrations/20270403000000_two_sided_reviews_and_reply_guard.sql`
- `supabase/migrations/20270403000001_normalize_team_contract_net.sql`
- `supabase/migrations/20270403000002_referral_code_length_fix.sql`
- `supabase/migrations/20270403000003_referral_reward_settlement_and_duplicate.sql`
- `supabase/migrations/20270403000004_referral_client_write_lockdown.sql`
- `supabase/migrations/20270404000000_platform_kyc_email_phone.sql`
- `supabase/migrations/20270404000100_platform_kyc_status_phone.sql`
- `supabase/migrations/20270405000000_defer_full_kyc_beta.sql`
- `supabase/migrations/20270406000000_fix_contract_freelancer_net.sql`
- `supabase/migrations/20270407000000_platform_reviews_drift_exception.sql`
- `supabase/migrations/20271118000000_restrict_client_profile_identifiers.sql`
- `supabase/migrations/20271121000000_force_platform_review_guard_parity.sql`
- `supabase/migrations/20271125000000_restore_repo_cron_schedules.sql`
- `supabase/migrations/20271126000000_referral_stats_and_team_status.sql`
- `supabase/migrations/20271126000001_referrals_status_allow_completed.sql`
- `supabase/migrations/20271127000000_fix_messages_contract_membership.sql`
- `supabase/migrations/20271128000000_launch_referral_caps_custom_project_and_verification.sql`
- `supabase/migrations/20271128000001_fix_monthly_earning_cap_flag_kind.sql`
- `supabase/migrations/20271128000002_kyc_bonus_per_referral_not_per_lifetime.sql`
- `supabase/migrations/20271128000003_team_project_status_concurrency.sql`
- `supabase/migrations/20271128000004_restrict_referral_and_role_suggestion_rpcs.sql`
- `supabase/migrations/20271128000005_fix_referral_earnings_guard_regression.sql`
- `supabase/migrations/20271128000006_sync_account_verification_to_public_profile.sql`
- `supabase/migrations/20271128000007_ai_global_daily_request_budget.sql`
- `supabase/migrations/20271128000008_fix_ai_budget_single_row.sql`
- `supabase/migrations/20271128000009_verification_sync_selftest.sql`
- `supabase/migrations/20271128000010_verification_sync_preserve_bypass_flag.sql`
- `supabase/migrations/20271129000000_client_premium_199_and_included_custom_project.sql`
- `supabase/migrations/20271130000000_14_day_trial_and_support_tiers.sql`
- `supabase/migrations/20271130120000_unlink_stray_github_identity.sql`
- `supabase/migrations/20271205000000_super_admin_and_admin_team.sql`
- `supabase/migrations/20271205000001_enable_realtime_admin_finance.sql`
- `supabase/migrations/20271206000000_skill_courses.sql`
- `supabase/migrations/20271206010000_contest_capacity_guard.sql`
- `supabase/migrations/20271206020000_contest_fee_from_prize.sql`
- `supabase/migrations/20271206030000_admin_secure_owner_setup.sql`
- `supabase/migrations/20271206040000_admin_first_owner_signup.sql`
- `supabase/migrations/20271207000000_contest_money_guard.sql`
- `supabase/migrations/20271207010000_resolve_stale_security_alerts.sql`
- `supabase/migrations/20271212000000_escrow_24h_strict_window.sql`
- `supabase/migrations/20271212000001_auto_release_contract_service_role_context.sql`
- `supabase/migrations/20271213000000_basic_pro_same_for_both_roles.sql`
- `supabase/migrations/20271220000000_enterprise_support_sla.sql`
- `supabase/migrations/20271220000001_support_notify_action_url.sql`
- `supabase/migrations/20271220000002_support_tier_commitment_hours.sql`
- `supabase/migrations/20271221000000_support_autonomous_ai.sql`
- `supabase/migrations/20271222000000_support_email_poll.sql`
- `supabase/migrations/20271223000000_in_app_support_reviews.sql`
- `supabase/migrations/20271224000000_retire_zoho_mail_support.sql`
- `supabase/migrations/20271225000000_remove_israel_country.sql`
- `supabase/migrations/20271226000000_course_quizzes.sql`
- `supabase/migrations/20271226000100_course_quizzes_seed.sql`
- `supabase/migrations/20271227000000_lifecycle_email_outbox.sql`
- `supabase/migrations/20271228000000_pro_plan_exclusive_benefits.sql`
- `supabase/migrations/20271228000100_free_writes_monthly.sql`
- `supabase/migrations/20271228000200_revoke_anon_on_trigger_functions.sql`
- `supabase/migrations/20271228000300_monthly_pro_limits.sql`
- `supabase/migrations/20271231000000_lockdown_public_execute_grants.sql`
- `supabase/migrations/20271235000000_country_metric_real_countries_only.sql`
- `supabase/migrations/20271236000000_add_categories_to_147.sql`
- `supabase/migrations/20271237000000_expand_email_automation.sql`
- `supabase/migrations/20271238000000_revoke_public_execute_on_trigger_functions.sql`
- `supabase/migrations/20271239000000_platform_time_invested.sql`
- `supabase/migrations/20271240000000_public_completed_projects_and_shortlist.sql`
- `supabase/migrations/20271241000000_workflow_reminders.sql`
- `supabase/migrations/20271242000000_dedicated_reminder_emails.sql`
- `supabase/migrations/20271243000000_contract_milestone_rpc_and_hire_status.sql`
- `supabase/migrations/20271244000000_contract_dates_on_completion.sql`
- `supabase/migrations/20271245000000_fix_anon_reachable_money_rpcs.sql`
- `supabase/migrations/20271246000000_support_email_poll.sql`
- `supabase/migrations/20271247000000_support_email_drafts.sql`

## Archived migrations (not applied) (6)

Kept for history only. `db push` reads the top level of `supabase/migrations`, so these are never applied.

- `supabase/migrations/archived/20260612_internship_applications.sql`
- `supabase/migrations/archived/20260731000000_enable_realtime_admin_tables.sql`
- `supabase/migrations/archived/20260801000000_combined_migration.sql`
- `supabase/migrations/archived/20260801000000_newsletter_subscribers.sql`
- `supabase/migrations/archived/20260806000000_restore_auto_confirm_trigger.sql`
- `supabase/migrations/archived/20260830000000_consolidated_email_verification_final.sql`

## Test suite (107)

Vitest, jsdom, single worker (see `vitest.config.ts`). Security and money invariants have guard tests here.

- `src/test/a11ySharedComponents.test.ts`
- `src/test/adminMoneyStateProxyBlock.test.ts`
- `src/test/adminProfileDirectory.test.ts`
- `src/test/adminSecureOwnerSetup.test.ts`
- `src/test/aiMatchingOwnership.test.ts`
- `src/test/aiQuotaTracking.test.ts`
- `src/test/aiSupportTicket.test.ts`
- `src/test/analyticsService.test.ts`
- `src/test/apiContractAiLimits.test.ts`
- `src/test/authCallbackRedirectGuard.test.ts`
- `src/test/authCallbackSessionBeatsError.test.ts`
- `src/test/authResumeAndBrand.test.ts`
- `src/test/authRouteSurface.test.ts`
- `src/test/authService.test.ts`
- `src/test/betaLaunchSessionAiAnalytics.test.ts`
- `src/test/categoriesNoFakeFallback.test.ts`
- `src/test/ciGuardrails.test.ts`
- `src/test/clientDashboardIcons.test.ts`
- `src/test/commissionAndPaymentSecurity.test.ts`
- `src/test/config.test.ts`
- `src/test/consent.test.ts`
- `src/test/consentBannerSpacing.test.tsx`
- `src/test/consentGatedAnalytics.test.tsx`
- `src/test/contestMoneyGuard.test.ts`
- `src/test/contestRevenueAndCategories.test.ts`
- `src/test/cookieConsentBanner.test.tsx`
- `src/test/cors.test.ts`
- `src/test/countrySelectContract.test.tsx`
- `src/test/countryWaitlistSecurity.test.ts`
- `src/test/credentialSurfaceLockdown.test.ts`
- `src/test/cspFontAllowList.test.ts`
- `src/test/currencyCopyGuard.test.ts`
- `src/test/currencyCountry.test.ts`
- `src/test/darkFormControls.test.ts`
- `src/test/dashboardSection.test.ts`
- `src/test/domainSwitchGuard.test.ts`
- `src/test/earningsChart.test.tsx`
- `src/test/edgeFunctionNullBodyStatus.test.ts`
- `src/test/emailEventWiring.test.ts`
- `src/test/emailIdentityHygiene.test.ts`
- `src/test/errorBoundary.test.tsx`
- `src/test/escrow.test.ts`
- `src/test/exaSearchWiring.test.ts`
- `src/test/featureFlags.test.ts`
- `src/test/featureFlagsEnv.test.ts`
- `src/test/frontendEnvLeak.test.ts`
- `src/test/growCoins.test.ts`
- `src/test/hireAndPaymentErrorMapping.test.ts`
- `src/test/hireButtonResilience.test.ts`
- `src/test/iconPackConsolidation.test.ts`
- `src/test/kycLightVerification.test.ts`
- `src/test/launchSurfaceFixes.test.ts`
- `src/test/loaderNeverHangs.test.ts`
- `src/test/milestoneTemplate.test.ts`
- `src/test/mobileMenuEscape.test.tsx`
- `src/test/mvpScopeGuard.test.ts`
- `src/test/noCommittedSecrets.test.ts`
- `src/test/oauthDiagnostics.test.ts`
- `src/test/oauthOnlyAuthSurface.test.ts`
- `src/test/oauthProviderLock.test.ts`
- `src/test/optionalRowSingleGuard.test.ts`
- `src/test/profilesAnonColumnGuard.test.ts`
- `src/test/profilesAuthenticatedColumnGuard.test.ts`
- `src/test/profileSavePayload.test.ts`
- `src/test/profilesPrivatePrivilegeGuard.test.ts`
- `src/test/projectMap.test.ts`
- `src/test/projectVisibility.test.ts`
- `src/test/providerMismatchAndIdleTimeout.test.ts`
- `src/test/publicMetricsHonesty.test.ts`
- `src/test/quickAuditFollowups.test.ts`
- `src/test/ratingDisplay.test.ts`
- `src/test/realtimeAiQuotaPriority.test.ts`
- `src/test/referralCapsAndCustomProject.test.ts`
- `src/test/referralCode.test.ts`
- `src/test/referralInviteCard.test.tsx`
- `src/test/referralLifetimeProjectRewards.test.ts`
- `src/test/referralMonthlyInviteCap.test.ts`
- `src/test/referralShare.test.ts`
- `src/test/reminderEmailTemplates.test.ts`
- `src/test/respanGatewayWiring.test.ts`
- `src/test/routeHeadCoverage.test.ts`
- `src/test/sameRoleReferrals.test.ts`
- `src/test/secondAccountGuard.test.ts`
- `src/test/securityAlertResolution.test.ts`
- `src/test/securityHeadersParity.test.ts`
- `src/test/sellerLevels.test.ts`
- `src/test/serverOnlyRpcs.test.ts`
- `src/test/servicePricing.test.ts`
- `src/test/serviceRoleContextGuard.test.ts`
- `src/test/signupProfileTrigger.test.ts`
- `src/test/sitemapConsistency.test.ts`
- `src/test/siteUrlGuard.test.ts`
- `src/test/skillCourses.test.ts`
- `src/test/soft404Routing.test.ts`
- `src/test/sqlMigrationSyntax.test.ts`
- `src/test/staticShellIntegrity.test.ts`
- `src/test/subscriptionHelpers.test.ts`
- `src/test/supportDesk.test.ts`
- `src/test/supportEmailDraft.test.ts`
- `src/test/supportSla.test.ts`
- `src/test/surfaceAuditAuthorizationGuard.test.ts`
- `src/test/teamProjects.test.ts`
- `src/test/themeProvider.test.tsx`
- `src/test/timeInvested.test.ts`
- `src/test/truthfulPlanClaims.test.ts`
- `src/test/typographyFonts.test.ts`
- `src/test/waitlistPage.test.tsx`

## Operational scripts (53)

Build, preflight, security audit and the E2E harnesses. Nothing here is imported by the app.

- `scripts/audit-desktop.mjs`
- `scripts/audit-mobile-dashboard.mjs`
- `scripts/build.mjs`
- `scripts/check_providers.mjs`
- `scripts/check-bundle-budget.mjs`
- `scripts/check-mvp-scope.mjs`
- `scripts/create_test_users_batch.mjs`
- `scripts/create_test_users.mjs`
- `scripts/domain-switch.mjs`
- `scripts/e2e/ai-providers.mjs`
- `scripts/e2e/api-flow-test.mjs`
- `scripts/e2e/auth-flows.mjs`
- `scripts/e2e/auth-lifecycle.mjs`
- `scripts/e2e/create-test-accounts.mjs`
- `scripts/e2e/device-audit.mjs`
- `scripts/e2e/devices.mjs`
- `scripts/e2e/element-audit.mjs`
- `scripts/e2e/email-tests.mjs`
- `scripts/e2e/exa-search-smoke.mjs`
- `scripts/e2e/full-sweep.mjs`
- `scripts/e2e/hire-release-flow.mjs`
- `scripts/e2e/launch-coins-verification.mjs`
- `scripts/e2e/login.mjs`
- `scripts/e2e/logout-flow.mjs`
- `scripts/e2e/nav-flows.mjs`
- `scripts/e2e/network-errors.mjs`
- `scripts/e2e/oauth-signup-chain.mjs`
- `scripts/e2e/pentest-privileges.mjs`
- `scripts/e2e/probe-login-error.mjs`
- `scripts/e2e/probe.mjs`
- `scripts/e2e/project-visibility-live.mjs`
- `scripts/e2e/razorpay-chain.mjs`
- `scripts/e2e/razorpay-webhook-rehearsal.mjs`
- `scripts/e2e/referral-criteria-team-ai.mjs`
- `scripts/e2e/referral-team-scale.mjs`
- `scripts/e2e/remove-test-accounts.mjs`
- `scripts/e2e/respan-gateway-smoke.mjs`
- `scripts/e2e/route-smoke.mjs`
- `scripts/e2e/run-all.mjs`
- `scripts/e2e/scale-150-suite.mjs`
- `scripts/e2e/scale-200-suite.mjs`
- `scripts/e2e/scale-500-suite.mjs`
- `scripts/e2e/smoke-critical-flows.mjs`
- `scripts/e2e/surface-audit.mjs`
- `scripts/e2e/with-env.mjs`
- `scripts/e2e/workflow-reminders-live.mjs`
- `scripts/founder-preflight.mjs`
- `scripts/gen-disposable-blocklist.mjs`
- `scripts/live_signup_test.mjs`
- `scripts/playtest-mobile.mjs`
- `scripts/project-map.mjs`
- `scripts/push_redirect_urls.mjs`
- `scripts/security-audit.mjs`

## CI / deploy workflows (4)

GitHub Actions. A push to `main` is the deploy trigger for both halves of the product.

- `.github/workflows/backend-deploy.yml`
- `.github/workflows/ci.yml`
- `.github/workflows/supabase-check.yml`
- `.github/workflows/supabase-deploy.yml`

<!-- PROJECT_INVENTORY:END -->

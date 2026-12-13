# Email inventory — 2026-12-13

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

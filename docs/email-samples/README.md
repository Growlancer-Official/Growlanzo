# Email design samples (2026-12-13)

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

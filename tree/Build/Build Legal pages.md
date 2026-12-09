---
type: page
leg: Build
lane: build
owner: build
model: fable
routes: ["/operator-agreement", "/privacy", "/sms-consent", "/terms"]
tags: ["page", "leg/build"]
generated: true
---
# Legal pages

Leg: [[Build]] · Rules: `lanes/build.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/operator-agreement` | `src/app/operator-agreement/page.tsx` | public |  |
| `/privacy` | `src/app/privacy/page.tsx` | public |  |
| `/sms-consent` | `src/app/sms-consent/page.tsx` | public |  |
| `/terms` | `src/app/terms/page.tsx` | public |  |

## Source files

- `src/app/operator-agreement/page.tsx`
- `src/app/privacy/_legal/LegalPage.tsx`
- `src/app/privacy/page.tsx`
- `src/app/sms-consent/page.tsx`
- `src/app/terms/page.tsx`
- `src/components/home/MarketingHeader.tsx`
- `src/components/home/features.ts`

## API routes it calls

- none found in its code

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreements.ts`, `seo.ts`, `terms.ts`
- [[Email & SMS]]: `contact.ts`, `sms-consent-copy.ts`, `sms-copy.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `LEGAL-PLAIN` — defined under "Payment flow"
- `SHOP-FEE-1` — defined under "Payment flow"
- `SMS-1` — defined under "Booking status flow"

## Who does the work

- **Owned by:** [[Build]] (no page lane owns this path); Build plans it on the root session [[GreenReserve]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Mechanical UI edits from an exact plan:** [[builder]] (Sonnet), on files that send no write (POST/PATCH/PUT/DELETE) to an API route unless the plan clears it.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]]; [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

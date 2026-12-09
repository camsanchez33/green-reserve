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

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/operator-agreement` | `src/app/operator-agreement/page.tsx` | public |  |
| `/privacy` | `src/app/privacy/page.tsx` | public |  |
| `/sms-consent` | `src/app/sms-consent/page.tsx` | public |  |
| `/terms` | `src/app/terms/page.tsx` | public |  |

## Source files

- `src/app/operator-agreement/page.tsx` (46 lines)
- `src/app/privacy/_legal/LegalPage.tsx` (89 lines)
- `src/app/privacy/page.tsx` (162 lines)
- `src/app/sms-consent/page.tsx` (58 lines)
- `src/app/terms/page.tsx` (156 lines)
- `src/components/home/MarketingHeader.tsx` (104 lines)
- `src/components/home/features.ts` (39 lines)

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

- `LEGAL-PLAIN` — defined under "Payment flow" (line 30)
- `SHOP-FEE-1` — defined under "Payment flow" (line 29)
- `SMS-1` — defined under "Booking status flow" (line 65)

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

---
type: page
leg: Build
lane: build
owner: build
model: fable
routes: ["/setup"]
tags: ["page", "leg/build"]
generated: true
---
# Setup link

Leg: [[Build]] · Rules: `lanes/build.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/setup` | `src/app/setup/page.tsx` | public |  |

## Source files

- `src/app/not-found.tsx`
- `src/app/setup/page.tsx`
- `src/components/dashboard/setup/SetupPassword.tsx`
- `src/components/dashboard/setup/SetupRail.tsx`
- `src/components/dashboard/setup/setup-pages.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/setup/code` | POST | public · public | `src/app/api/setup/code/route.ts` | [[Build]] |
| `/api/setup/open` | POST | public · public | `src/app/api/setup/open/route.ts` | [[Build]] [[Schema]] |
| `/api/setup/use` | POST | public · token | `src/app/api/setup/use/route.ts` | [[Build]] [[Sign-in]] |
| `/api/setup/verify` | POST | public · public | `src/app/api/setup/verify/route.ts` | [[Build]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `onboarding-switch.ts`, `setup-counters.ts`, `setup-link-code.ts`, `setup-link.ts`, `setup-steps.ts`, `staff-fonts.ts`
- [[Money]]: `reader-catalog.ts`
- [[Sign-in]]: `auth.ts`, `code-input.ts`, `operator-device.ts`, `password.ts`, `session.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `contact.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `CODE-AUTOFILL` — defined under "Operator onboarding pipeline"
- `COUNTER-MODE` — defined under "Postgres on 5499"
- `READER-1` — defined under "Operator onboarding pipeline"
- `READER-LEND` — defined under "Operator onboarding pipeline"
- `SETUP-COUNTERS-FORMS` — defined under "Operator onboarding pipeline"
- `SETUP-LINK-CODE` — defined under "Operator onboarding pipeline"
- `SETUP-ORDER` — defined under "Operator onboarding pipeline"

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

---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/settings"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Settings

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/settings-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/settings` | `src/app/dashboard/settings/page.tsx` | operator (middleware) |  |

## Tabs and areas

- [[Dashboard Settings Account|Account]]
- [[Dashboard Settings Assistant|Assistant]]
- [[Dashboard Settings Booking|Booking]]
- [[Dashboard Settings Course|Course]]
- [[Dashboard Settings Payments|Payments]]

## Source files

- `src/app/dashboard/settings/page.tsx`
- `src/components/dashboard/PageSkeletons.tsx`
- `src/components/dashboard/StaffNotice.tsx`
- `src/components/dashboard/settings/BookingArea.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/profile` | GET, PATCH | operator · file | `src/app/api/operator/profile/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/settings` | GET, PATCH | operator · file | `src/app/api/operator/settings/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `course-identity-db.ts`, `course-identity.ts`, `course-wire.ts`, `dashboard-fetch.ts`, `facilities.ts`, `settings-validation.ts`, `setup-landing.ts`, `setup-missing.ts`, `use-dashboard-access.ts`
- [[Money]]: `cancel-policy.ts`, `statement-name-sync.ts`
- [[Sign-in]]: `actor.ts`, `session.ts`, `staff-permissions.ts`
- [[Booking engine]]: `booking-look.ts`, `starter-sheet.ts`, `window-generation.ts`
- [[Schema]]: `prisma.ts`
- [[Caddie]]: `birdie/ask.ts`

## Data its API routes write

[[Schema]]: `CourseOperator`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ASSIST-1` — defined under "Postgres on 5499"
- `SD-8` — mentioned under "Operator onboarding pipeline"
- `SP-A` — defined under "Staff permissions"

## Who does the work

- **Plans and splits the work:** [[dashboard-lead]] (Opus), from `lanes/dashboard.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself for `src/app/dashboard/settings/**` (on [[builder]]'s excluded list); [[builder]] (Sonnet) for the other files from an exact plan.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]], [[admin-ux-auditor]] (no silent failures); [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]] (both looks, LIGHT-PARITY).

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

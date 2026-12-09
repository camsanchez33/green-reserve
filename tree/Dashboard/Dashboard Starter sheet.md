---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/starter"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Starter sheet

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/starter` | `src/app/dashboard/starter/page.tsx` | operator (middleware) |  |

## Source files

- `src/app/dashboard/starter/page.tsx`
- `src/components/dashboard/carts/starter-data.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/cart-numbers` | GET, PATCH | operator · file | `src/app/api/operator/cart-numbers/route.ts` | [[Booking engine]] [[Schema]] [[Sign-in]] |
| `/api/operator/tee-times` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/tee-times/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `dashboard-fetch.ts`, `golfer-key.ts`
- [[Money]]: `cancel-policy.ts`, `money.ts`
- [[Sign-in]]: `session.ts`
- [[Booking engine]]: `booking-events.ts`, `course-time.ts`, `day-fill.ts`, `range-buckets.ts`, `schedule-service.ts`, `schedule-wire.ts`, `starter-sheet.ts`, `tee-time-alerts.ts`, `tee-time-close.ts`, `tee-time-seats.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

[[Schema]]: `Booking`, `TeeTime`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- none named in its code

## Who does the work

- **Plans and splits the work:** [[dashboard-lead]] (Opus), from `lanes/dashboard.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Mechanical UI edits from an exact plan:** [[builder]] (Sonnet), on files that send no write (POST/PATCH/PUT/DELETE) to an API route unless the plan clears it.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]], [[admin-ux-auditor]] (no silent failures); [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]] (both looks, LIGHT-PARITY).

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/schedules"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Schedule

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/schedule-mockup.html`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/schedules` | `src/app/dashboard/schedules/page.tsx` | operator (middleware) |  |

## Source files

- `src/app/dashboard/schedules/page.tsx` (9 lines)
- `src/components/dashboard/LastMinuteDeals.tsx` (78 lines)
- `src/components/dashboard/LoadError.tsx` (16 lines)
- `src/components/dashboard/PageSkeletons.tsx` (453 lines)
- `src/components/dashboard/SlidingTabs.tsx` (47 lines)
- `src/components/dashboard/StaffNotice.tsx` (30 lines)
- `src/components/dashboard/schedule/BookableRounds.tsx` (196 lines)
- `src/components/dashboard/schedule/ClosedDays.tsx` (139 lines)
- `src/components/dashboard/schedule/DemandLocked.tsx` (79 lines)
- `src/components/dashboard/schedule/HoursPrices.tsx` (331 lines)
- `src/components/dashboard/schedule/Promotions.tsx` (168 lines)
- `src/components/dashboard/schedule/ScheduleEditor.tsx` (340 lines)
- `src/components/dashboard/schedule/ui.tsx` (132 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/blackouts` | DELETE, GET, POST | operator · file | `src/app/api/operator/blackouts/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/course-products` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/course-products/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/demand-pricing` | GET, PATCH, POST | operator · file | `src/app/api/operator/demand-pricing/route.ts` | [[Booking engine]] [[Schema]] [[Sign-in]] |
| `/api/operator/last-minute` | GET, PATCH | operator · file | `src/app/api/operator/last-minute/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/operator/nines` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/nines/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/promo-codes` | GET, PATCH, POST | operator · file | `src/app/api/operator/promo-codes/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/round-rules` | PUT | operator · file | `src/app/api/operator/round-rules/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/schedule/preview` | POST | operator · file | `src/app/api/operator/schedule/preview/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/operator/schedule` | DELETE, GET, PATCH, POST, PUT | operator · file | `src/app/api/operator/schedule/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/operator/settings` | GET, PATCH | operator · file | `src/app/api/operator/settings/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `course-identity-db.ts`, `course-identity.ts`, `course-plan.ts`, `course-wire.ts`, `dashboard-fetch.ts`, `facilities.ts`, `format.ts`, `settings-validation.ts`, `use-dashboard-access.ts`
- [[Money]]: `promo-codes.ts`, `statement-name-sync.ts`
- [[Sign-in]]: `actor.ts`, `session.ts`, `staff-permissions.ts`
- [[Booking engine]]: `blackouts.ts`, `booking-look.ts`, `booking-rules.ts`, `demand-pricing.ts`, `schedule-conflict.ts`, `schedule-preview.ts`, `schedule-service.ts`, `tee-sheet-engine.ts`, `window-generation.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

[[Schema]]: `Course`, `CourseOperator`, `CourseProduct`, `DemandPrice`, `Nine`, `PromoCode`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `POS-7` — mentioned under "Design system — ONE look for every page" (line 444)
- `SAVE-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `SP-A` — defined under "Staff permissions" (line 285)
- `TIME-PRICE-ROUNDS` — defined under "Postgres on 5499" (line 790)
- `UI-KIT-4` — defined under "Postgres on 5499" (line 786)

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

---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/home"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Home

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/home-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/home` | `src/app/dashboard/home/page.tsx` | operator (middleware) |  |

## Source files

- `src/app/dashboard/home/page.tsx`
- `src/components/dashboard/DeclinedCardList.tsx`
- `src/components/dashboard/LoadError.tsx`
- `src/components/dashboard/PageSkeletons.tsx`
- `src/components/dashboard/home/HomeBoard.tsx`
- `src/components/dashboard/money/PayoutsTable.tsx`
- `src/components/dashboard/settings/FinishSetup.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/bookings` | GET, PATCH, POST | operator · file | `src/app/api/operator/bookings/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/conditions` | PATCH | operator · file | `src/app/api/operator/conditions/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/declined` | POST | operator · file | `src/app/api/operator/declined/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/operator/goals` | PUT | operator · file | `src/app/api/operator/goals/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/home` | GET | operator · file | `src/app/api/operator/home/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/shift-notes` | GET, PATCH, POST | operator · file | `src/app/api/operator/shift-notes/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/stripe/payouts` | GET | operator · file | `src/app/api/operator/stripe/payouts/route.ts` | [[Money]] [[Sign-in]] |
| `/api/operator/weather` | GET | operator · file | `src/app/api/operator/weather/route.ts` | [[Booking engine]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `analytics-terms.ts`, `course-conditions.ts`, `course-goals.ts`, `dashboard-fetch.ts`, `format.ts`, `goal-pace.ts`, `home-board.ts`, `home-today.ts`, `operator-home.ts`, `setup-missing.ts`, `shop.ts`, `short-links.ts`, `use-dashboard-access.ts`
- [[Money]]: `access-fee.ts`, `cancel-booking.ts`, `cancel-fee-reason.ts`, `checkin-booking.ts`, `checkout-extras.ts`, `counter-pay.ts`, `no-show-fee.ts`, `payouts-read.ts`, `register-drawer.ts`, `register-open.ts`, `register.ts`, `split-booking-db.ts`, `staff-refund.ts`, `takes-cash.ts`
- [[Sign-in]]: `actor.ts`, `counter-approval.ts`, `golfer-otp.ts`, `session.ts`, `staff-permissions.ts`
- [[Booking engine]]: `booking-events.ts`, `booking-residents.ts`, `change-party.ts`, `course-time.ts`, `move-booking.ts`, `weather.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`, `send-caps.ts`, `sms-consent-copy.ts`, `sms-consent.ts`, `sms-copy.ts`, `twilio.ts`

## Data its API routes write

[[Schema]]: `Booking`, `Course`, `CourseGoal`, `ShiftNote`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `DASH-C` — defined under "Staff-page type scale"
- `DASH-D` — defined under "Design system — ONE look for every page"
- `GOAL-PACE` — defined under "Design system — ONE look for every page"
- `HOME-2` — defined under "Rules"
- `HOME-3` — defined under "Design system — ONE look for every page"
- `POS-7` — mentioned under "Design system — ONE look for every page"
- `SAVE-1` — mentioned under "Design system — ONE look for every page"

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

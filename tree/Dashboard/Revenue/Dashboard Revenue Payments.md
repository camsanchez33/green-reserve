---
type: tab
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
parent: Dashboard Revenue
tags: ["leg/dashboard", "money", "tab"]
generated: true
---
# Revenue — Payments

Leg: [[Dashboard]] · Part of: [[Dashboard Revenue|Revenue]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Source files

- `src/components/dashboard/DateRangeButton.tsx`
- `src/components/dashboard/SlidingTabs.tsx`
- `src/components/dashboard/money/PaymentsPanel.tsx`
- `src/components/dashboard/money/RefundForm.tsx`
- `src/components/dashboard/money/revenue/PaymentsTab.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/bookings` | GET, PATCH, POST | operator · file | `src/app/api/operator/bookings/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `dashboard-fetch.ts`, `format.ts`, `shop.ts`, `short-links.ts`
- [[Money]]: `access-fee.ts`, `cancel-booking.ts`, `cancel-fee-reason.ts`, `checkin-booking.ts`, `checkout-extras.ts`, `counter-pay.ts`, `no-show-fee.ts`, `register-drawer.ts`, `register-open.ts`, `register.ts`, `split-booking-db.ts`, `staff-refund.ts`, `takes-cash.ts`
- [[Sign-in]]: `actor.ts`, `counter-approval.ts`, `golfer-otp.ts`, `session.ts`, `staff-permissions.ts`
- [[Booking engine]]: `booking-events.ts`, `booking-residents.ts`, `change-party.ts`, `course-time.ts`, `move-booking.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`, `send-caps.ts`, `sms-consent-copy.ts`, `sms-consent.ts`, `sms-copy.ts`, `twilio.ts`

## Data its API routes write

[[Schema]]: `Booking`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `COUNTER-MODE` — defined under "Postgres on 5499"
- `HOLD-AFTER-NOSHOW` — defined under "Booking status flow"
- `POS-7` — mentioned under "Design system — ONE look for every page"
- `REVENUE-1` — mentioned under "Design system — ONE look for every page"
- `UI-KIT-4` — defined under "Postgres on 5499"

## Who does the work

- **Plans and splits the work:** [[dashboard-lead]] (Opus), from `lanes/dashboard.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself, never a cheaper model (money page; [[builder]] never touches payment pages).
- **Review before push:** [[final-reviewer]] (Fable, high), every change.
- **Audits:** [[security-auditor]] (Opus) after a change to its routes; [[design-auditor]] for the look.
- **Rules:** [[Reviewers]] · [[Design system]] (both looks, LIGHT-PARITY).

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

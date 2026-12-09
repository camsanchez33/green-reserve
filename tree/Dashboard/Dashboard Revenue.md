---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/cancellations", "/dashboard/money", "/dashboard/payments"]
tags: ["page", "leg/dashboard", "money"]
generated: true
---
# Revenue

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/money-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/cancellations` | `src/app/dashboard/cancellations/page.tsx` | operator (middleware) | redirects to `/dashboard/money` |
| `/dashboard/money` | `src/app/dashboard/money/page.tsx` | operator (middleware) |  |
| `/dashboard/payments` | `src/app/dashboard/payments/page.tsx` | operator (middleware) | redirects to `/dashboard/money` |

## Tabs and areas

- [[Dashboard Revenue Cancellations|Cancellations]]
- [[Dashboard Revenue Ledger|Ledger]]
- [[Dashboard Revenue Payments|Payments]]
- [[Dashboard Revenue Payouts|Payouts]]

## Source files

- `src/app/dashboard/cancellations/page.tsx`
- `src/app/dashboard/money/page.tsx`
- `src/app/dashboard/payments/page.tsx`
- `src/components/dashboard/LoadError.tsx`
- `src/components/dashboard/PageSkeletons.tsx`
- `src/components/dashboard/money/revenue/PendingPayments.tsx`
- `src/components/dashboard/money/revenue/RefundFields.tsx`
- `src/components/dashboard/money/revenue/Top.tsx`
- `src/components/dashboard/money/revenue/data.ts`
- `src/components/dashboard/money/revenue/ui.tsx`
- `src/components/dashboard/money/types.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/bookings` | GET, PATCH, POST | operator · file | `src/app/api/operator/bookings/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/courses` | GET, PATCH | operator · file | `src/app/api/operator/courses/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/declined` | POST | operator · file | `src/app/api/operator/declined/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/operator/money/overview` | GET | operator · file | `src/app/api/operator/money/overview/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/money/sales` | GET | operator · file | `src/app/api/operator/money/sales/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/stripe/dashboard-link` | POST | operator · file | `src/app/api/operator/stripe/dashboard-link/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/stripe/payouts` | GET | operator · file | `src/app/api/operator/stripe/payouts/route.ts` | [[Money]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `analytics-page.ts`, `analytics.ts`, `approval-state.ts`, `change-requests.ts`, `course-wire.ts`, `dashboard-fetch.ts`, `format.ts`, `operator-home.ts`, `settings-validation.ts`, `shop.ts`, `short-links.ts`, `use-dashboard-access.ts`
- [[Money]]: `access-fee.ts`, `cancel-booking.ts`, `cancel-fee-reason.ts`, `checkin-booking.ts`, `checkout-extras.ts`, `counter-pay.ts`, `ledger-view.ts`, `no-show-fee.ts`, `payouts-read.ts`, `register-close.ts`, `register-drawer.ts`, `register-open.ts`, `register.ts`, `revenue-extras.ts`, `split-booking-db.ts`, `staff-refund.ts`, `stripe.ts`, `takes-cash.ts`
- [[Sign-in]]: `actor.ts`, `counter-approval.ts`, `golfer-otp.ts`, `session.ts`, `staff-permissions.ts`
- [[Booking engine]]: `booking-events.ts`, `booking-look.ts`, `booking-residents.ts`, `change-party.ts`, `course-time.ts`, `move-booking.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`, `send-caps.ts`, `sms-consent-copy.ts`, `sms-consent.ts`, `sms-copy.ts`, `twilio.ts`

## Data its API routes write

[[Schema]]: `Booking`, `Course`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `HOLD-AFTER-NOSHOW` — defined under "Booking status flow"
- `HOLDS-NOT-REVENUE` — defined under "Money ledger"
- `RANGE-1` — defined under "Payment flow"
- `REVENUE-1` — mentioned under "Design system — ONE look for every page"
- `SD-8` — mentioned under "Operator onboarding pipeline"
- `SP-A` — defined under "Staff permissions"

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

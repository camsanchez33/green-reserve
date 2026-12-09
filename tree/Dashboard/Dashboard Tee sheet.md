---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Tee sheet

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/home-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard` | `src/app/dashboard/page.tsx` | operator (middleware) |  |

## Source files

- `src/app/dashboard/page.tsx`
- `src/components/dashboard/AccountPicker.tsx`
- `src/components/dashboard/ChangeAccount.tsx`
- `src/components/dashboard/ChargeToAccount.tsx`
- `src/components/dashboard/CheckoutExtras.tsx`
- `src/components/dashboard/CheckoutScreen.tsx`
- `src/components/dashboard/GettingStartedChecklist.tsx`
- `src/components/dashboard/GolferMessageModal.tsx`
- `src/components/dashboard/GroupTicket.tsx`
- `src/components/dashboard/LoadError.tsx`
- `src/components/dashboard/MoveGroupModal.tsx`
- `src/components/dashboard/PageSkeletons.tsx`
- `src/components/dashboard/RegisterClosedNotice.tsx`
- `src/components/dashboard/RegisterPacks.tsx`
- `src/components/dashboard/ShopItemsForGroup.tsx`
- `src/components/dashboard/SlidingTabs.tsx`
- `src/components/dashboard/SmsConsentAsk.tsx`
- `src/components/dashboard/TeeSheetCalendar.tsx`
- `src/components/dashboard/TeeSheetList.tsx`
- `src/components/dashboard/TeeSheetRows.tsx`
- `src/components/dashboard/counter/ManagerPin.tsx`
- `src/components/dashboard/day-money-reads.ts`
- `src/components/dashboard/money/RefundForm.tsx`
- `src/components/dashboard/useJustCheckedIn.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/counter/approve` | POST | operator · file | `src/app/api/counter/approve/route.ts` | [[Sign-in]] |
| `/api/operator/agreement` | GET, POST | operator · file | `src/app/api/operator/agreement/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/approve-page` | POST | operator · file | `src/app/api/operator/approve-page/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/operator/bookings` | GET, PATCH, POST | operator · file | `src/app/api/operator/bookings/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/bookings/shop` | DELETE, POST | operator · file | `src/app/api/operator/bookings/shop/route.ts` | [[Build]] [[Money]] [[Sign-in]] |
| `/api/operator/card-readers` | DELETE, GET, POST | operator · file | `src/app/api/operator/card-readers/route.ts` | [[Money]] [[Sign-in]] |
| `/api/operator/cart-numbers` | GET, PATCH | operator · file | `src/app/api/operator/cart-numbers/route.ts` | [[Booking engine]] [[Schema]] [[Sign-in]] |
| `/api/operator/checkout-options` | GET | operator · file | `src/app/api/operator/checkout-options/route.ts` | [[Booking engine]] [[Schema]] [[Sign-in]] |
| `/api/operator/conditions` | PATCH | operator · file | `src/app/api/operator/conditions/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/counter-members` | GET | operator · file | `src/app/api/operator/counter-members/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/courses` | GET, PATCH | operator · file | `src/app/api/operator/courses/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/events` | GET, POST | operator · file | `src/app/api/operator/events/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/frost-delay` | POST | operator · file | `src/app/api/operator/frost-delay/route.ts` | [[Booking engine]] [[Schema]] [[Sign-in]] |
| `/api/operator/golfer-messages/draft` | POST | operator · file | `src/app/api/operator/golfer-messages/draft/route.ts` | [[Caddie]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/operator/golfer-messages` | GET, POST | operator · file | `src/app/api/operator/golfer-messages/route.ts` | [[Build]] [[Caddie]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/operator/member-accounts` | GET, POST | operator · file | `src/app/api/operator/member-accounts/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/preview-link` | GET | operator · file | `src/app/api/operator/preview-link/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/operator/profile` | GET, PATCH | operator · file | `src/app/api/operator/profile/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/reader-rounds` | PATCH, POST | operator · file | `src/app/api/operator/reader-rounds/route.ts` | [[Build]] [[Money]] [[Sign-in]] |
| `/api/operator/register-drawer` | GET, POST | operator · file | `src/app/api/operator/register-drawer/route.ts` | [[Booking engine]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/request-changes` | POST | operator · file | `src/app/api/operator/request-changes/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/round-packs` | GET, PATCH, POST | operator · NONE FOUND for POST/PATCH | `src/app/api/operator/round-packs/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/sheet-money` | GET | operator · file | `src/app/api/operator/sheet-money/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/shop-items` | DELETE, GET, PATCH, POST | operator · NONE FOUND for POST/PATCH/DELETE | `src/app/api/operator/shop-items/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/sign` | GET, POST | operator · file | `src/app/api/operator/sign/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/stripe/connect` | GET | operator · file | `src/app/api/operator/stripe/connect/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/tee-times` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/tee-times/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/weather-cancel` | POST | operator · file | `src/app/api/operator/weather-cancel/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-gate.ts`, `agreement-required.ts`, `agreement-sign.ts`, `agreements.ts`, `analytics.ts`, `approval-state.ts`, `change-requests.ts`, `course-conditions.ts`, `course-events.ts`, `course-wire.ts`, `dashboard-fetch.ts`, `dashboard-visits.ts`, `drawer-words.ts`, `format.ts`, `golfer-key.ts`, `like-exact.ts`, `member-account.ts`, `on-course.ts`, `settings-validation.ts`, `setup-landing.ts`, `setup-missing.ts`, `shop-catalog.ts`, `shop-lines.ts`, `shop.ts`, `short-links.ts`, `submit-change-request.ts`, `use-dashboard-access.ts`
- [[Money]]: `access-fee.ts`, `booking-fees.ts`, `cancel-booking.ts`, `cancel-confirm.ts`, `cancel-fee-reason.ts`, `cancel-policy.ts`, `card-reader.ts`, `checkin-booking.ts`, `checkout-extras.ts`, `counter-pay.ts`, `event-payments.ts`, `member-statements.ts`, `money.ts`, `no-show-fee.ts`, `reader-rounds.ts`, `register-drawer.ts`, `register-open.ts`, `register.ts`, `round-shop-tax.ts`, `setup-stripe-step.ts`, `split-booking-db.ts`, `split-booking.ts`, `staff-refund.ts`, `statement-name-sync.ts`, `stripe-return.ts`, `stripe.ts`, `takes-cash.ts`
- [[Sign-in]]: `actor.ts`, `counter-approval.ts`, `counter-session.ts`, `golfer-otp.ts`, `preview-token.ts`, `rate-limit.ts`, `security-events.ts`, `session.ts`, `staff-permissions.ts`
- [[Booking engine]]: `booking-events.ts`, `booking-look.ts`, `booking-residents.ts`, `booking-status.ts`, `calendar-days.ts`, `cart-pricing.ts`, `change-party.ts`, `course-time.ts`, `course-timeline.ts`, `day-fill.ts`, `frost-delay.ts`, `late-add.ts`, `member-rates.ts`, `move-booking.ts`, `pricing-switch.ts`, `range-buckets.ts`, `round-packs-switch.ts`, `round-packs.ts`, `schedule-service.ts`, `schedule-wire.ts`, `starter-sheet.ts`, `tee-rounds.ts`, `tee-time-alerts.ts`, `tee-time-close.ts`, `tee-time-fit.ts`, `tee-time-seats.ts`, `weather-cancel.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`, `golfer-messages.ts`, `notice-draft.ts`, `notice-templates.ts`, `send-caps.ts`, `sms-consent-copy.ts`, `sms-consent.ts`, `sms-copy.ts`, `twilio.ts`
- [[Caddie]]: `birdie/guardrails.ts`

## Data its API routes write

[[Schema]]: `AgreementAcceptance`, `Booking`, `Course`, `CourseOperator`, `InquiryStatusEvent`, `RoundPack`, `ShopItem`, `TeeTime`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ACT-1` — defined under "Booking status flow"
- `AN-1` — defined under "Design system — ONE look for every page"
- `AUDIT-1` — mentioned under "Payment flow"
- `CART-1` — mentioned under "Operator onboarding pipeline"
- `CART-3` — mentioned under "Payment flow"
- `CASH-1` — defined under "Check-in"
- `CHECKOUT-FS` — defined under "Full-screen checkout"
- `COUNTER-MODE` — defined under "Postgres on 5499"
- `DASH-C` — defined under "Staff-page type scale"
- `DASH-D` — defined under "Design system — ONE look for every page"
- `DENSE-4` — defined under "Design system — ONE look for every page"
- `DRAWER-1` — defined under "Payment flow"
- `DUPLICATE-GUARD` — mentioned under "Check-in"
- `FILL-1` — defined under "Design system — ONE look for every page"
- `FLOW-1` — defined under "Design system — ONE look for every page"
- `FOCUS-1` — mentioned under "Design system — ONE look for every page"
- `LATE-ADD` — defined under "Design system — ONE look for every page"
- `PARTIAL-1` — defined under "Money ledger"
- `PAY-1` — defined under "Check-in"
- `PAY-2` — defined under "Check-in"
- `POS-3` — defined under "Operator onboarding pipeline"
- `POS-7` — mentioned under "Design system — ONE look for every page"
- `RANGE-1` — defined under "Payment flow"
- `RES-1` — defined under "Payment flow"
- `SAVE-1` — mentioned under "Design system — ONE look for every page"
- `SD-5` — mentioned under "Check-in"
- `SHEET-2` — mentioned under "Design system — ONE look for every page"
- `SHOP-FEE-1` — defined under "Payment flow"
- `SMS-1` — defined under "Booking status flow"
- `SP-A` — defined under "Staff permissions"
- `SP-B` — defined under "Payment flow"
- `SPLIT-1` — defined under "Check-in"
- `TEES-1` — defined under "Design system — ONE look for every page"
- `TT-CARD` — defined under "Design system — ONE look for every page"
- `TT-CLOSE` — defined under "Design system — ONE look for every page"
- `UI-KIT-4` — defined under "Postgres on 5499"
- `VIEWS-1` — defined under "Design system — ONE look for every page"

## Who does the work

- **Plans and splits the work:** [[dashboard-lead]] (Opus), from `lanes/dashboard.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself for `src/app/dashboard/page.tsx` (on [[builder]]'s excluded list); [[builder]] (Sonnet) for the other files from an exact plan.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]], [[admin-ux-auditor]] (no silent failures); [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]] (both looks, LIGHT-PARITY).

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

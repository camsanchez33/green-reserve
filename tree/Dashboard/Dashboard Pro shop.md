---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/shop"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Pro shop

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/shop-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/shop` | `src/app/dashboard/shop/page.tsx` | operator (middleware) |  |

## Tabs and areas

- [[Dashboard Pro shop Stock|Stock]]

## Source files

- `src/app/dashboard/shop/page.tsx`
- `src/components/dashboard/AccountPicker.tsx`
- `src/components/dashboard/CheckoutScreen.tsx`
- `src/components/dashboard/RegisterClosedNotice.tsx`
- `src/components/dashboard/SlidingTabs.tsx`
- `src/components/dashboard/SmsConsentAsk.tsx`
- `src/components/dashboard/StaffNotice.tsx`
- `src/components/dashboard/counter/ManagerPin.tsx`
- `src/components/dashboard/shop/SaleReceiptPanel.tsx`
- `src/components/dashboard/shop/ShopReceiptBody.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/counter/approve` | POST | operator · file | `src/app/api/counter/approve/route.ts` | [[Sign-in]] |
| `/api/operator/card-readers` | DELETE, GET, POST | operator · file | `src/app/api/operator/card-readers/route.ts` | [[Money]] [[Sign-in]] |
| `/api/operator/member-accounts` | GET, POST | operator · file | `src/app/api/operator/member-accounts/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/register-drawer` | GET, POST | operator · file | `src/app/api/operator/register-drawer/route.ts` | [[Booking engine]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/register-open` | GET, POST | operator · file | `src/app/api/operator/register-open/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/shop-items` | DELETE, GET, PATCH, POST | operator · NONE FOUND for POST/PATCH/DELETE | `src/app/api/operator/shop-items/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/shop-sales/quote` | POST | operator · file | `src/app/api/operator/shop-sales/quote/route.ts` | [[Money]] [[Sign-in]] |
| `/api/operator/shop-sales` | GET, PATCH, POST | operator · file | `src/app/api/operator/shop-sales/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `dashboard-fetch.ts`, `drawer-words.ts`, `member-account.ts`, `shop-catalog.ts`, `shop-receipt.ts`, `shop-tree.ts`, `short-links.ts`, `use-dashboard-access.ts`
- [[Money]]: `booking-fees.ts`, `card-reader.ts`, `member-statements.ts`, `register-drawer.ts`, `register-open.ts`, `register-submit.ts`, `register.ts`, `shop-sales.ts`, `takes-cash.ts`
- [[Sign-in]]: `actor.ts`, `counter-approval.ts`, `counter-session.ts`, `golfer-otp.ts`, `rate-limit.ts`, `security-events.ts`, `session.ts`, `staff-permissions.ts`
- [[Booking engine]]: `course-time.ts`, `tee-time-utils.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`, `sms-consent-copy.ts`, `sms-consent.ts`, `sms-copy.ts`, `twilio.ts`

## Data its API routes write

[[Schema]]: `ShopItem`, `ShopSale`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `CASH-1` — defined under "Check-in"
- `CASH-OFF-REGISTER` — defined under "Postgres on 5499"
- `CHECKOUT-FS` — defined under "Full-screen checkout"
- `COUNTER-MODE` — defined under "Postgres on 5499"
- `DASH-D` — defined under "Design system — ONE look for every page"
- `DRAWER-1` — defined under "Payment flow"
- `DUPLICATE-GUARD` — mentioned under "Check-in"
- `FOCUS-1` — mentioned under "Design system — ONE look for every page"
- `POS-2` — defined under "Payment flow"
- `POS-3` — defined under "Operator onboarding pipeline"
- `POS-4` — defined under "Postgres on 5499"
- `POS-7` — mentioned under "Design system — ONE look for every page"
- `REGISTER-FIX` — mentioned under "Design system — ONE look for every page"
- `SHOP-FEE-1` — defined under "Payment flow"
- `SMS-1` — defined under "Booking status flow"
- `SP-A` — defined under "Staff permissions"
- `UI-KIT-4` — defined under "Postgres on 5499"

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

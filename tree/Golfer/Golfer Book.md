---
type: page
leg: Golfer
lane: golfer
owner: golfer-lead
model: opus
routes: ["/book"]
tags: ["page", "leg/golfer", "money"]
generated: true
---
# Book

Leg: [[Golfer]] · Lead: [[golfer-lead]] · Rules: `lanes/golfer.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/book` | `src/app/book/page.tsx` | public |  |

## Source files

- `src/app/book/BookClient.tsx`
- `src/app/book/page.tsx`
- `src/app/courses/[slug]/login/login-helpers.ts`
- `src/components/golfer/look.ts`
- `src/components/golfer/useLookBackground.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/bookings/resident-rate` | GET | public · public | `src/app/api/bookings/resident-rate/route.ts` | [[Booking engine]] [[Schema]] [[Sign-in]] |
| `/api/bookings` | POST | public · public | `src/app/api/bookings/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/bookings/setup-intent` | POST | public · public | `src/app/api/bookings/setup-intent/route.ts` | [[Build]] [[Money]] [[Sign-in]] |
| `/api/courses/[slug]` | GET | public · public | `src/app/api/courses/[slug]/route.ts` | [[Build]] |
| `/api/courses/[slug]/tee-times` | GET | public · public | `src/app/api/courses/[slug]/tee-times/route.ts` | [[Booking engine]] |
| `/api/member/[courseSlug]/logout` | POST | member · entry | `src/app/api/member/[courseSlug]/logout/route.ts` | — |
| `/api/member/[courseSlug]/session` | GET | member · NONE FOUND | `src/app/api/member/[courseSlug]/session/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/promo/check` | POST | public · public | `src/app/api/promo/check/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `confirmation-parts.ts`, `golfer-record.ts`, `like-exact.ts`, `member-home.ts`, `public-course.ts`, `terms.ts`
- [[Money]]: `booking-fee.ts`, `booking-fees.ts`, `cancel-policy.ts`, `membership-autorenew.ts`, `money.ts`, `promo-codes.ts`, `stripe.ts`
- [[Sign-in]]: `member-session.ts`, `rate-limit.ts`
- [[Booking engine]]: `booking-look.ts`, `booking-open.ts`, `booking-rules.ts`, `booking-window.ts`, `cart-pricing.ts`, `claim-tee-time.ts`, `course-time.ts`, `demand-pricing.ts`, `last-minute.ts`, `member-rates.ts`, `pricing-switch.ts`, `public-tee-times.ts`, `range-buckets.ts`, `residents.ts`, `round-packs.ts`, `tee-time-utils.ts`, `tier-rates.ts`, `two-groups.ts`
- [[Schema]]: `demo-courses.ts`, `prisma.ts`
- [[Email & SMS]]: `contact.ts`, `email.ts`, `sms-consent-copy.ts`, `sms-consent.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `AMENITIES-2` — defined under "Operator onboarding pipeline"
- `BOOKING-LOOK-1` — defined under "Postgres on 5499"
- `CART-1` — mentioned under "Operator onboarding pipeline"
- `FOCUS-1` — mentioned under "Design system — ONE look for every page"
- `LQ-2` — mentioned under "Payment flow"
- `PAY-2` — defined under "Check-in"
- `PERF-1` — mentioned under "Security"
- `PERS-1` — defined under "Rules"
- `RANGE-1` — defined under "Payment flow"
- `RES-1` — defined under "Payment flow"
- `SEC-1` — defined under "Security"
- `SMS-1` — defined under "Booking status flow"
- `SP-B` — defined under "Payment flow"
- `UI-KIT-4` — defined under "Postgres on 5499"

## Who does the work

- **Plans and splits the work:** [[golfer-lead]] (Opus), from `lanes/golfer.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself, never a cheaper model (money page; [[builder]] never touches payment pages).
- **Review before push:** [[final-reviewer]] (Fable, high), every change.
- **Audits:** [[security-auditor]] (Opus) after a change to its routes; [[design-auditor]] for the look.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

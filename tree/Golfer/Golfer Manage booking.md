---
type: page
leg: Golfer
lane: golfer
owner: golfer-lead
model: opus
routes: ["/manage/[bookingId]"]
tags: ["page", "leg/golfer", "money"]
generated: true
---
# Manage booking

Leg: [[Golfer]] · Lead: [[golfer-lead]] · Rules: `lanes/golfer.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/manage/[bookingId]` | `src/app/manage/[bookingId]/page.tsx` | golfer (token) |  |

## Source files

- `src/app/manage/[bookingId]/page.tsx`
- `src/components/CourseHeaderBar.tsx`
- `src/components/GolferExitLinks.tsx`
- `src/components/golfer/LookFooter.tsx`
- `src/components/golfer/look.ts`
- `src/components/golfer/useLookBackground.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/bookings/cancel` | POST | public · public | `src/app/api/bookings/cancel/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/manage/[bookingId]/available-times` | GET | public · token | `src/app/api/manage/[bookingId]/available-times/route.ts` | [[Booking engine]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/manage/[bookingId]/change-players` | POST | public · public | `src/app/api/manage/[bookingId]/change-players/route.ts` | [[Booking engine]] [[Sign-in]] |
| `/api/manage/[bookingId]` | GET | public · token | `src/app/api/manage/[bookingId]/route.ts` | [[Booking engine]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/manage/[bookingId]/send-modified-email` | POST | public · public | `src/app/api/manage/[bookingId]/send-modified-email/route.ts` | [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/manage/[bookingId]/swap-time` | POST | public · public | `src/app/api/manage/[bookingId]/swap-time/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `terms.ts`
- [[Money]]: `cancel-booking.ts`, `cancel-policy.ts`, `money.ts`, `no-show-fee.ts`
- [[Sign-in]]: `manage-access.ts`, `member-session.ts`, `rate-limit.ts`
- [[Booking engine]]: `booking-look.ts`, `booking-ref.ts`, `cart-pricing.ts`, `change-party.ts`, `demand-pricing.ts`, `last-minute.ts`, `member-rates.ts`, `move-booking.ts`, `pricing-switch.ts`, `tee-time-utils.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `contact.ts`, `email.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `BOOKING-LOOK-1` — defined under "Postgres on 5499"
- `FOCUS-1` — mentioned under "Design system — ONE look for every page"
- `PERS-1` — defined under "Rules"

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

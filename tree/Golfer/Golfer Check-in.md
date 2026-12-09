---
type: page
leg: Golfer
lane: golfer
owner: golfer-lead
model: opus
routes: ["/checkin/[bookingId]", "/checkin/* (layout)"]
tags: ["page", "leg/golfer", "money"]
generated: true
---
# Check-in

Leg: [[Golfer]] · Lead: [[golfer-lead]] · Rules: `lanes/golfer.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/checkin/[bookingId]` | `src/app/checkin/[bookingId]/page.tsx` | golfer (token) |  |
| `/checkin/* (layout)` | `src/app/checkin/layout.tsx` | — | layout: wraps every page under it |

## Source files

- `src/app/checkin/[bookingId]/page.tsx`
- `src/app/checkin/layout.tsx`
- `src/components/CourseHeaderBar.tsx`
- `src/components/GolferExitLinks.tsx`
- `src/components/golfer/LookFooter.tsx`
- `src/components/golfer/look.ts`
- `src/components/golfer/useLookBackground.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/checkin/[bookingId]` | GET, POST | public · token | `src/app/api/checkin/[bookingId]/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `checkin-errors.ts`, `shop.ts`
- [[Money]]: `booking-fees.ts`, `checkin-booking.ts`, `round-shop-tax.ts`
- [[Sign-in]]: `rate-limit.ts`
- [[Booking engine]]: `booking-look.ts`, `course-time.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `contact.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `BOOKING-LOOK-1` — defined under "Postgres on 5499"
- `FOCUS-1` — mentioned under "Design system — ONE look for every page"
- `PAY-1` — defined under "Check-in"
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

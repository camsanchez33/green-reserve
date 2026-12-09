---
type: page
leg: Golfer
lane: golfer
owner: golfer-lead
model: opus
routes: ["/pay/event/[id]", "/pay/shop/[id]"]
tags: ["page", "leg/golfer", "money"]
generated: true
---
# Pay

Leg: [[Golfer]] · Lead: [[golfer-lead]] · Rules: `lanes/golfer.md`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/pay/event/[id]` | `src/app/pay/event/[id]/page.tsx` | public (token) |  |
| `/pay/shop/[id]` | `src/app/pay/shop/[id]/page.tsx` | public (token) |  |

## Source files

- `src/app/pay/event/[id]/page.tsx` (176 lines)
- `src/app/pay/shop/[id]/page.tsx` (188 lines)
- `src/components/CourseHeaderBar.tsx` (46 lines)
- `src/components/golfer/LookFooter.tsx` (25 lines)
- `src/components/golfer/look.ts` (142 lines)
- `src/components/golfer/useLookBackground.ts` (42 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/event-payment/[id]` | GET, POST | public · token | `src/app/api/event-payment/[id]/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/shop-sale/[id]` | GET, POST | public · token | `src/app/api/shop-sale/[id]/route.ts` | [[Booking engine]] [[Money]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `event-signup.ts`, `format.ts`
- [[Money]]: `booking-fees.ts`, `event-payments.ts`, `shop-sales.ts`
- [[Sign-in]]: `rate-limit.ts`
- [[Booking engine]]: `booking-look.ts`, `round-packs.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `contact.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `BOOKING-LOOK-1` — defined under "Postgres on 5499" (line 771)
- `FOCUS-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `PERS-1` — defined under "Rules" (line 496)
- `POS-2` — defined under "Payment flow" (line 28)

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

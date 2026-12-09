---
type: page
leg: Golfer
lane: golfer
owner: golfer-lead
model: opus
routes: ["/events/[id]"]
tags: ["page", "leg/golfer"]
generated: true
---
# Events

Leg: [[Golfer]] · Lead: [[golfer-lead]] · Rules: `lanes/golfer.md`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/events/[id]` | `src/app/events/[id]/page.tsx` | public |  |

## Source files

- `src/app/events/[id]/SignupForm.tsx` (98 lines)
- `src/app/events/[id]/page.tsx` (67 lines)
- `src/components/CourseHeaderBar.tsx` (46 lines)
- `src/components/golfer/look.ts` (142 lines)
- `src/components/golfer/useLookBackground.ts` (42 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/event-signup/[id]` | POST | public · public | `src/app/api/event-signup/[id]/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `event-signup.ts`, `format.ts`
- [[Sign-in]]: `rate-limit.ts`
- [[Booking engine]]: `booking-look.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `sms-consent-copy.ts`, `sms-consent.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `BOOKING-LOOK-1` — defined under "Postgres on 5499" (line 771)
- `FOCUS-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `PERS-1` — defined under "Rules" (line 496)
- `SMS-1` — defined under "Booking status flow" (line 65)

## Who does the work

- **Plans and splits the work:** [[golfer-lead]] (Opus), from `lanes/golfer.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Mechanical UI edits from an exact plan:** [[builder]] (Sonnet), on files that send no write (POST/PATCH/PUT/DELETE) to an API route unless the plan clears it.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]]; [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

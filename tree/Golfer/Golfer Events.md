---
type: page
leg: Golfer
lane: golfer
owner: golfer-lead
model: opus
routes: ["/events/[id]", "/events/[id]/organizer", "/events/[id]/pay"]
tags: ["page", "leg/golfer"]
generated: true
---
# Events

Leg: [[Golfer]] · Lead: [[golfer-lead]] · Rules: `lanes/golfer.md`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/events/[id]` | `src/app/events/[id]/page.tsx` | public |  |
| `/events/[id]/organizer` | `src/app/events/[id]/organizer/page.tsx` | public |  |
| `/events/[id]/pay` | `src/app/events/[id]/pay/page.tsx` | public |  |

## Source files

- `src/app/events/[id]/SignupForm.tsx`
- `src/app/events/[id]/organizer/OrganizerPanel.tsx`
- `src/app/events/[id]/organizer/page.tsx`
- `src/app/events/[id]/page.tsx`
- `src/app/events/[id]/pay/FindMe.tsx`
- `src/app/events/[id]/pay/page.tsx`
- `src/components/CourseHeaderBar.tsx`
- `src/components/golfer/AnswerInput.tsx`
- `src/components/golfer/look.ts`
- `src/components/golfer/useLookBackground.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/event-organizer/[id]` | GET, POST | public · token | `src/app/api/event-organizer/[id]/route.ts` | [[Build]] [[Sign-in]] |
| `/api/event-players-pay/[id]` | GET, POST | public · token | `src/app/api/event-players-pay/[id]/route.ts` | [[Build]] [[Sign-in]] |
| `/api/event-signup/[id]` | POST | public · public | `src/app/api/event-signup/[id]/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `event-organizer.ts`, `event-players-pay.ts`, `event-signup.ts`, `format.ts`
- [[Sign-in]]: `rate-limit.ts`
- [[Booking engine]]: `booking-look.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `sms-consent-copy.ts`, `sms-consent.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `BOOKING-LOOK-1` — defined under "Postgres on 5499"
- `FOCUS-1` — mentioned under "Design system — ONE look for every page"
- `PERS-1` — defined under "Rules"
- `SMS-1` — defined under "Booking status flow"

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

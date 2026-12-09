---
type: page
leg: Golfer
lane: golfer
owner: golfer-lead
model: opus
routes: ["/g/[slug]"]
tags: ["page", "leg/golfer"]
generated: true
---
# Course group page

Leg: [[Golfer]] · Lead: [[golfer-lead]] · Rules: `lanes/golfer.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/g/[slug]` | `src/app/g/[slug]/page.tsx` | public |  |

## Source files

- `src/app/g/[slug]/page.tsx`

## API routes it calls

- none found in its code

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `format.ts`
- [[Booking engine]]: `booking-open.ts`, `course-time.ts`, `public-tee-times.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `GRP-1` — defined under "Key models"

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

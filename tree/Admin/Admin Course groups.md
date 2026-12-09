---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/groups"]
tags: ["page", "leg/admin"]
generated: true
---
# Course groups

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/groups` | `src/app/admin/groups/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/groups/page.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/course-groups` | DELETE, GET, PATCH, POST | admin · file | `src/app/api/admin/course-groups/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/courses` | GET | admin · file | `src/app/api/admin/courses/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`, `admin-fetch.ts`, `agreement-gate.ts`, `agreement-required.ts`, `approval-state.ts`, `change-requests.ts`, `course-metrics.ts`, `course-setup.ts`, `go-live-preflight.ts`
- [[Money]]: `course-checkin.ts`
- [[Sign-in]]: `admin-areas.ts`, `admin-roles.ts`, `admin-session-context.tsx`, `admin-session.ts`
- [[Booking engine]]: `course-timeline.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

[[Schema]]: `Course`, `CourseGroup`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `GRP-1` — defined under "Key models"

## Who does the work

- **Plans and splits the work:** [[admin-lead]] (Opus), from `lanes/admin.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Mechanical UI edits from an exact plan:** [[builder]] (Sonnet), on files that send no write (POST/PATCH/PUT/DELETE) to an API route unless the plan clears it.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]], [[admin-ux-auditor]] (no silent failures); [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

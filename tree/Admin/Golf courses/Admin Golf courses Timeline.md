---
type: tab
leg: Admin
lane: admin
owner: admin-lead
model: opus
parent: Admin Golf courses
tags: ["leg/admin", "tab"]
generated: true
---
# Golf courses — Timeline

Leg: [[Admin]] · Part of: [[Admin Golf courses|Golf courses]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Source files

- `src/app/admin/courses/[id]/_parts/TimelineTab.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/course-feed` | GET | admin · file | `src/app/api/admin/course-feed/route.ts` | [[Booking engine]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-fetch.ts`
- [[Sign-in]]: `admin-areas.ts`, `admin-session.ts`
- [[Booking engine]]: `course-timeline-groups.ts`, `course-timeline.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- none named in its code

## Who does the work

- **Plans and splits the work:** [[admin-lead]] (Opus), from `lanes/admin.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself for `src/app/admin/courses/[id]/_parts/**` (on [[builder]]'s excluded list); [[builder]] (Sonnet) for the other files from an exact plan.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]], [[admin-ux-auditor]] (no silent failures); [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

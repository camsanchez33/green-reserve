---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/goals"]
tags: ["page", "leg/admin"]
generated: true
---
# Goals

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/goals-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/goals` | `src/app/admin/goals/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/employees/TeamDialogs.tsx`
- `src/app/admin/employees/logic.ts`
- `src/app/admin/goals/logic.ts`
- `src/app/admin/goals/page.tsx`
- `src/app/admin/goals/terms.ts`
- `src/components/admin/AdminSkeletons.tsx`
- `src/components/admin/ProfileCard.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/employees` | GET, PATCH, POST | admin · file | `src/app/api/admin/employees/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/goals` | DELETE, GET, POST | admin · file | `src/app/api/admin/goals/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`, `admin-day.ts`, `admin-fetch.ts`, `admin-goals.ts`, `goal-pace.ts`
- [[Sign-in]]: `admin-areas.ts`, `admin-password.ts`, `admin-session-context.tsx`, `admin-session.ts`, `step-up-client.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

[[Schema]]: `AdminGoal`, `AdminUser`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `GOAL-PACE` — defined under "Design system — ONE look for every page"
- `SAVE-1` — mentioned under "Design system — ONE look for every page"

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

---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/messages", "/dashboard/support"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Help

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/messages-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/messages` | `src/app/dashboard/messages/page.tsx` | operator (middleware) | redirects to `/dashboard/support` |
| `/dashboard/support` | `src/app/dashboard/support/page.tsx` | operator (middleware) |  |

## Source files

- `src/app/dashboard/messages/page.tsx`
- `src/app/dashboard/support/page.tsx`
- `src/components/dashboard/LoadError.tsx`
- `src/components/dashboard/PageSkeletons.tsx`
- `src/components/dashboard/StaffNotice.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/profile` | GET, PATCH | operator · file | `src/app/api/operator/profile/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/support/[id]` | GET, POST | operator · file | `src/app/api/operator/support/[id]/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/support` | GET, POST | operator · file | `src/app/api/operator/support/route.ts` | [[Build]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `dashboard-fetch.ts`, `format.ts`, `setup-landing.ts`, `support-chats.ts`, `use-dashboard-access.ts`
- [[Sign-in]]: `session.ts`, `staff-permissions.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

[[Schema]]: `CourseOperator`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `SP-A` — defined under "Staff permissions"
- `W2-1` — defined under "Rules"

## Who does the work

- **Plans and splits the work:** [[dashboard-lead]] (Opus), from `lanes/dashboard.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Mechanical UI edits from an exact plan:** [[builder]] (Sonnet), on files that send no write (POST/PATCH/PUT/DELETE) to an API route unless the plan clears it.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]], [[admin-ux-auditor]] (no silent failures); [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]] (both looks, LIGHT-PARITY).

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

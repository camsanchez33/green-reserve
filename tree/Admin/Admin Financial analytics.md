---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/finance"]
tags: ["page", "leg/admin"]
generated: true
---
# Financial analytics

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/finance-mockup.html`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/finance` | `src/app/admin/finance/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/finance/logic.ts` (101 lines)
- `src/app/admin/finance/page.tsx` (295 lines)
- `src/app/admin/finance/terms.ts` (27 lines)
- `src/components/admin/AdminSkeletons.tsx` (191 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/finance` | GET | admin · file | `src/app/api/admin/finance/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-day.ts`, `expenses.ts`, `finance-period.ts`
- [[Money]]: `money-ledger.ts`
- [[Sign-in]]: `admin-session-context.tsx`, `admin-session.ts`
- [[Schema]]: `prisma.ts`, `real-courses.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ADMIN-REDO` — defined under "Staff-page type scale" (line 483)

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

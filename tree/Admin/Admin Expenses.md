---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/expenses"]
tags: ["page", "leg/admin"]
generated: true
---
# Expenses

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/expenses-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/expenses` | `src/app/admin/expenses/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/expenses/logic.ts`
- `src/app/admin/expenses/page.tsx`
- `src/app/admin/expenses/terms.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/expenses/[id]/history` | GET | admin · file | `src/app/api/admin/expenses/[id]/history/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/expenses/[id]` | DELETE, PATCH | admin · file | `src/app/api/admin/expenses/[id]/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/expenses/budget` | PUT | admin · file | `src/app/api/admin/expenses/budget/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/expenses` | GET, POST | admin · file | `src/app/api/admin/expenses/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`, `admin-day.ts`, `expense-history.ts`, `expenses.ts`, `goal-pace.ts`
- [[Sign-in]]: `admin-session.ts`, `step-up-client.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

[[Schema]]: `Expense`, `ExpenseBudget`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ADMIN-REDO` — defined under "Staff-page type scale"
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

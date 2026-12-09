---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/revenue"]
tags: ["page", "leg/admin"]
generated: true
---
# Revenue

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/revenue-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/revenue` | `src/app/admin/revenue/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/revenue/GoalCard.tsx`
- `src/app/admin/revenue/logic.ts`
- `src/app/admin/revenue/page.tsx`
- `src/app/admin/revenue/terms.ts`
- `src/components/admin/AdminSkeletons.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/course-payouts` | GET | admin · file | `src/app/api/admin/course-payouts/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/platform-stripe` | GET | admin · file | `src/app/api/admin/platform-stripe/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/revenue-goal` | PUT | admin · file | `src/app/api/admin/revenue-goal/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/revenue` | GET | admin · file | `src/app/api/admin/revenue/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/stripe-match` | GET | admin · file | `src/app/api/admin/stripe-match/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/transactions/export` | GET | admin · file | `src/app/api/admin/transactions/export/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`, `admin-day.ts`, `course-metrics.ts`, `expenses.ts`, `goal-pace.ts`, `shop.ts`
- [[Money]]: `access-fee.ts`, `card-reader.ts`, `fees-by-day.ts`, `ledger-view.ts`, `money-problems.ts`, `no-show-def.ts`, `platform-fees.ts`, `platform-stripe.ts`, `revenue-period.ts`, `stripe-errors.ts`, `stripe-match.ts`, `stripe.ts`
- [[Sign-in]]: `admin-roles.ts`, `admin-session-context.tsx`, `admin-session.ts`, `step-up-client.ts`
- [[Booking engine]]: `course-time.ts`
- [[Schema]]: `prisma.ts`, `real-courses.ts`

## Data its API routes write

[[Schema]]: `AdminMonthGoal`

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

---
type: tab
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
parent: Dashboard Revenue
tags: ["leg/dashboard", "money", "tab"]
generated: true
---
# Revenue — Ledger

Leg: [[Dashboard]] · Part of: [[Dashboard Revenue|Revenue]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Source files

- `src/components/dashboard/money/revenue/LedgerTab.tsx`
- `src/components/dashboard/money/revenue/totals.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/money/ledger` | GET | operator · file | `src/app/api/operator/money/ledger/route.ts` | [[Booking engine]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `dashboard-fetch.ts`
- [[Money]]: `ledger-labels.ts`, `ledger-view.ts`, `revenue-extras.ts`
- [[Sign-in]]: `session.ts`
- [[Booking engine]]: `course-time.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `EARNED-1` — defined under "Money ledger"
- `HOLDS-NOT-REVENUE` — defined under "Money ledger"
- `RANGE-1` — defined under "Payment flow"
- `REVENUE-1` — mentioned under "Design system — ONE look for every page"

## Who does the work

- **Plans and splits the work:** [[dashboard-lead]] (Opus), from `lanes/dashboard.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself, never a cheaper model (money page; [[builder]] never touches payment pages).
- **Review before push:** [[final-reviewer]] (Fable, high), every change.
- **Audits:** [[security-auditor]] (Opus) after a change to its routes; [[design-auditor]] for the look.
- **Rules:** [[Reviewers]] · [[Design system]] (both looks, LIGHT-PARITY).

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

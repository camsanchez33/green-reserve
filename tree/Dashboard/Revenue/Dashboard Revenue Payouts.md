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
# Revenue — Payouts

Leg: [[Dashboard]] · Part of: [[Dashboard Revenue|Revenue]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md`

## Source files

- `src/components/dashboard/money/PayoutsPanel.tsx` (96 lines)
- `src/components/dashboard/money/PayoutsTable.tsx` (78 lines)
- `src/components/dashboard/money/revenue/PayoutsTab.tsx` (91 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/stripe/connect` | GET | operator · file | `src/app/api/operator/stripe/connect/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/stripe/payouts` | GET | operator · file | `src/app/api/operator/stripe/payouts/route.ts` | [[Money]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `dashboard-fetch.ts`
- [[Money]]: `payouts-read.ts`, `setup-stripe-step.ts`, `statement-name-sync.ts`, `stripe-return.ts`, `stripe.ts`
- [[Sign-in]]: `session.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

[[Schema]]: `Course`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `REVENUE-1` — mentioned under "Design system — ONE look for every page" (line 444)
- `SD-8` — mentioned under "Operator onboarding pipeline" (line 159)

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

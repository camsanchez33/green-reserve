---
type: tab
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
parent: Dashboard Analytics
tags: ["leg/dashboard", "tab"]
generated: true
---
# Analytics — Shop

Leg: [[Dashboard]] · Part of: [[Dashboard Analytics|Analytics]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Source files

- `src/components/dashboard/LoadError.tsx`
- `src/components/dashboard/analytics/ShopTab.tsx`
- `src/components/dashboard/analytics/data.ts`
- `src/components/dashboard/analytics/parts.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/analytics/shop` | GET | operator · file | `src/app/api/operator/analytics/shop/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `analytics-page.ts`, `analytics.ts`, `dashboard-fetch.ts`, `shop-report.ts`
- [[Sign-in]]: `session.ts`
- [[Booking engine]]: `course-time.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `BI-1` — mentioned under "Cron jobs"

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

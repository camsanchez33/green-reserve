---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/analytics"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Analytics

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/analytics-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/analytics` | `src/app/dashboard/analytics/page.tsx` | operator (middleware) |  |

## Tabs and areas

- [[Dashboard Analytics Shop|Shop]]

## Source files

- `src/app/dashboard/analytics/page.tsx`
- `src/components/dashboard/PageSkeletons.tsx`
- `src/components/dashboard/SlidingTabs.tsx`
- `src/components/dashboard/analytics/Head.tsx`
- `src/components/dashboard/analytics/Tabs.tsx`
- `src/components/dashboard/money/revenue/ui.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/analytics/no-shows` | GET | operator · file | `src/app/api/operator/analytics/no-shows/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/analytics/projections` | GET | operator · file | `src/app/api/operator/analytics/projections/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/analytics` | GET | operator · file | `src/app/api/operator/analytics/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/money/sales` | GET | operator · file | `src/app/api/operator/money/sales/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/monthly-reviews/[month]/pdf` | GET | operator · file | `src/app/api/operator/monthly-reviews/[month]/pdf/route.ts` | [[Build]] [[Crons]] [[Schema]] [[Sign-in]] |
| `/api/operator/monthly-reviews` | GET | operator · file | `src/app/api/operator/monthly-reviews/route.ts` | [[Crons]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `analytics-page.ts`, `analytics.ts`, `dashboard-fetch.ts`, `golfer-segments.ts`, `monthly-report-pdf.tsx`, `use-dashboard-access.ts`
- [[Money]]: `register-close.ts`, `revenue-extras.ts`
- [[Sign-in]]: `session.ts`
- [[Booking engine]]: `course-time.ts`
- [[Schema]]: `prisma.ts`
- [[Crons]]: `monthly-review.ts`
- [[Caddie]]: `birdie/ask.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `AN-1` — defined under "Design system — ONE look for every page"
- `BI-1` — mentioned under "Cron jobs"
- `POS-7` — mentioned under "Design system — ONE look for every page"
- `REVENUE-1` — mentioned under "Design system — ONE look for every page"
- `SEG-1` — defined under "Golfer groups"
- `UI-KIT-4` — defined under "Postgres on 5499"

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

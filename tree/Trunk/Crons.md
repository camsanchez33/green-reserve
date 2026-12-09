---
type: trunk
owner: build
model: fable
tags: [trunk]
---
# Crons

Scheduled jobs under `src/app/api/cron/`, listed in `vercel.json`. Charging crons are never delegated. Part of [[Build]].

- A new cron uses `cronRoute()` (`src/lib/cron-log.ts`) and goes in `vercel.json`.
- `hourly` charges cancellation-window holds the moment a cutoff passes; `cancellation-cutoff` (daily) is the safety net ([[Money]]).
- `generate-tee-times` keeps the booking window filled ([[Booking engine]]); `send-reminders`, `admin-digest`, `chase-onboarding` and `monthly-review` send mail ([[Email & SMS]]).

## Libs and routes
<!-- generated -->
| Lib | Lines | Imported by |
|---|---|---|
| `src/lib/admin-digest.ts` | 296 | 2 |
| `src/lib/cron-auth.ts` | 41 | 8 |
| `src/lib/cron-log.ts` | 141 | 12 |
| `src/lib/cron-windows.ts` | 42 | 3 |
| `src/lib/monthly-review.ts` | 301 | 6 |
| `src/lib/reminder-cadence.ts` | 76 | 4 |

| Cron route | Source |
|---|---|
| `/api/cron/admin-digest` | `src/app/api/cron/admin-digest/route.ts` |
| `/api/cron/cancellation-cutoff` | `src/app/api/cron/cancellation-cutoff/route.ts` |
| `/api/cron/chase-onboarding` | `src/app/api/cron/chase-onboarding/route.ts` |
| `/api/cron/generate-tee-times` | `src/app/api/cron/generate-tee-times/route.ts` |
| `/api/cron/hourly` | `src/app/api/cron/hourly/route.ts` |
| `/api/cron/monthly-review` | `src/app/api/cron/monthly-review/route.ts` |
| `/api/cron/send-reminders` | `src/app/api/cron/send-reminders/route.ts` |
<!-- /generated -->

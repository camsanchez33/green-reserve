---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/counter"]
tags: ["page", "leg/dashboard", "money"]
generated: true
---
# Counter

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/counter-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/counter` | `src/app/dashboard/counter/page.tsx` | operator (middleware) |  |

## Source files

- `src/app/dashboard/counter/page.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/counter/lock` | POST | public · public | `src/app/api/counter/lock/route.ts` | [[Sign-in]] |
| `/api/counter/pad` | GET | public · public | `src/app/api/counter/pad/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/counter/pin` | POST | public · public | `src/app/api/counter/pin/route.ts` | [[Money]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Money]]: `counter-register.ts`
- [[Sign-in]]: `counter-device.ts`, `counter-pin.ts`, `counter-session.ts`, `rate-limit.ts`, `security-events.ts`, `session.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `COUNTER-MODE` — defined under "Postgres on 5499"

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

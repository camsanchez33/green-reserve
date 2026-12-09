---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/team"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Team

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/team-mockup.html`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/team` | `src/app/dashboard/team/page.tsx` | operator (middleware) |  |

## Source files

- `src/app/dashboard/team/page.tsx` (223 lines)
- `src/components/dashboard/LoadError.tsx` (16 lines)
- `src/components/dashboard/PageSkeletons.tsx` (453 lines)
- `src/components/dashboard/SlidingTabs.tsx` (47 lines)
- `src/components/dashboard/team/CounterPopups.tsx` (145 lines)
- `src/components/dashboard/team/CountersCard.tsx` (117 lines)
- `src/components/dashboard/team/DevicesCard.tsx` (94 lines)
- `src/components/dashboard/team/InvitePopup.tsx` (109 lines)
- `src/components/dashboard/team/PersonPopup.tsx` (145 lines)
- `src/components/dashboard/team/RolePopup.tsx` (113 lines)
- `src/components/dashboard/team/shared.tsx` (242 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/counter/pair` | POST | operator · file | `src/app/api/counter/pair/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/counters` | GET, POST | operator · file | `src/app/api/operator/counters/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/devices/[id]` | DELETE, PATCH | operator · file | `src/app/api/operator/devices/[id]/route.ts` | [[Sign-in]] |
| `/api/operator/devices` | GET | operator · file | `src/app/api/operator/devices/route.ts` | [[Sign-in]] |
| `/api/operator/staff/invite/preview` | GET | operator · NONE FOUND | `src/app/api/operator/staff/invite/preview/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/staff/invite/resend` | POST | operator · NONE FOUND | `src/app/api/operator/staff/invite/resend/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/staff/invite` | POST | operator · NONE FOUND | `src/app/api/operator/staff/invite/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/staff/reset-link` | POST | operator · NONE FOUND | `src/app/api/operator/staff/reset-link/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/staff` | DELETE, GET, PATCH | operator · NONE FOUND | `src/app/api/operator/staff/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/team/roles` | DELETE, PATCH, POST | operator · NONE FOUND | `src/app/api/operator/team/roles/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/team` | GET | operator · NONE FOUND | `src/app/api/operator/team/route.ts` | [[Build]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `counter-admin.ts`, `dashboard-fetch.ts`, `format.ts`, `team.ts`, `use-dashboard-access.ts`
- [[Sign-in]]: `counter-device.ts`, `counter-pin.ts`, `counter-session.ts`, `operator-device.ts`, `session.ts`, `staff-permissions.ts`, `team-access.ts`, `team-route.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `COUNTER-DEVICES-OWNER` — defined under "Postgres on 5499" (line 793)
- `COUNTER-MODE` — defined under "Postgres on 5499" (line 791)
- `COUNTER-PINS` — defined under "Operator onboarding pipeline" (line 146)
- `DEVICE-NAMES` — defined under "Session policy" (line 315)
- `NAV-TRIM` — defined under "Staff-page type scale" (line 482)
- `POS-7` — mentioned under "Design system — ONE look for every page" (line 444)
- `SAVE-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `UI-KIT-4` — defined under "Postgres on 5499" (line 786)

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

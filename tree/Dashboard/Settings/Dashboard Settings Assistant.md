---
type: tab
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
parent: Dashboard Settings
tags: ["leg/dashboard", "tab"]
generated: true
---
# Settings — Assistant

Leg: [[Dashboard]] · Part of: [[Dashboard Settings|Settings]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Source files

- `src/components/dashboard/LoadError.tsx`
- `src/components/dashboard/settings/AssistantArea.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/assistant/notes/[id]` | DELETE, PATCH | operator · file | `src/app/api/operator/assistant/notes/[id]/route.ts` | [[Build]] [[Caddie]] [[Sign-in]] |
| `/api/operator/assistant/notes` | POST | operator · file | `src/app/api/operator/assistant/notes/route.ts` | [[Build]] [[Caddie]] [[Sign-in]] |
| `/api/operator/assistant/refresh` | POST | operator · file | `src/app/api/operator/assistant/refresh/route.ts` | [[Caddie]] [[Sign-in]] |
| `/api/operator/assistant` | GET, PATCH | operator · file | `src/app/api/operator/assistant/route.ts` | [[Build]] [[Caddie]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `dashboard-fetch.ts`
- [[Sign-in]]: `session.ts`
- [[Schema]]: `prisma.ts`
- [[Caddie]]: `assistant/brief.ts`, `assistant/caps.ts`, `assistant/save.ts`, `assistant/settings.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ASSIST-1` — defined under "Postgres on 5499"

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

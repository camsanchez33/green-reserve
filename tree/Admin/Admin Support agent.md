---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/support-agent"]
tags: ["page", "leg/admin"]
generated: true
---
# Support agent

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/support-agent` | `src/app/admin/support-agent/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/support-agent/logic.tsx`
- `src/app/admin/support-agent/page.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/support-agent` | DELETE, GET, POST | admin · file | `src/app/api/admin/support-agent/route.ts` | [[Build]] [[Caddie]] [[Sign-in]] |
| `/api/admin/support-agent/turn` | GET, POST | admin · file | `src/app/api/admin/support-agent/turn/route.ts` | [[Caddie]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`
- [[Sign-in]]: `admin-session.ts`, `rate-limit.ts`
- [[Caddie]]: `support-agent.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `SUPPORT-AGENT` — defined under "Security"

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

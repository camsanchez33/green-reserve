---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/security"]
tags: ["page", "leg/admin"]
generated: true
---
# Security

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/security-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/security` | `src/app/admin/security/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/security/Checker.tsx`
- `src/app/admin/security/Dialog.tsx`
- `src/app/admin/security/logic.ts`
- `src/app/admin/security/page.tsx`
- `src/app/admin/security/terms.ts`
- `src/components/admin/ProfileCard.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/security` | GET | admin · file | `src/app/api/admin/security/route.ts` | [[Build]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-fetch.ts`, `sentry-issues.ts`
- [[Sign-in]]: `admin-session.ts`, `security-checklist.ts`, `security-events.ts`, `step-up-client.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `SEC-3` — defined under "Security"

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

---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/announcements"]
tags: ["page", "leg/admin"]
generated: true
---
# Announcements

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/announcements-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/announcements` | `src/app/admin/announcements/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/announcements/logic.ts`
- `src/app/admin/announcements/page.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/broadcasts` | GET, POST | admin · file | `src/app/api/admin/broadcasts/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`, `admin-fetch.ts`, `format.ts`
- [[Sign-in]]: `admin-session-context.tsx`, `admin-session.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`

## Data its API routes write

[[Schema]]: `Announcement`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ADMIN-REDO` — defined under "Staff-page type scale"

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

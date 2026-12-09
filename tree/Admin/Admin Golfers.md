---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/golfers"]
tags: ["page", "leg/admin"]
generated: true
---
# Golfers

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/golfers-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/golfers` | `src/app/admin/golfers/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/golfers/page.tsx`
- `src/app/admin/security/Dialog.tsx`
- `src/components/admin/AdminSkeletons.tsx`
- `src/components/admin/ProfileCard.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/golfers` | GET, POST | admin · file | `src/app/api/admin/golfers/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`, `admin-fetch.ts`, `confirmation-parts.ts`, `format.ts`, `like-exact.ts`, `shop.ts`
- [[Money]]: `money-problems.ts`, `no-show-def.ts`
- [[Sign-in]]: `admin-areas.ts`, `admin-session-context.tsx`, `admin-session.ts`
- [[Booking engine]]: `booking-events.ts`, `booking-ref.ts`, `course-time.ts`
- [[Schema]]: `prisma.ts`, `real-courses.ts`
- [[Email & SMS]]: `email.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `MONEY-VIEW-1` — defined under "Postgres on 5499"
- `NS-DEF` — defined under "Money ledger"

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

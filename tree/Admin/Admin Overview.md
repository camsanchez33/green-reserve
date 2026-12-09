---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin", "/admin/activity", "/admin/problems"]
tags: ["page", "leg/admin"]
generated: true
---
# Overview

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/overview-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin` | `src/app/admin/page.tsx` | admin (client-side) |  |
| `/admin/activity` | `src/app/admin/activity/page.tsx` | admin (client-side) | redirects to `/admin/audit` |
| `/admin/problems` | `src/app/admin/problems/page.tsx` | admin (client-side) | redirects to `/admin` |

## Source files

- `src/app/admin/ProblemRow.tsx`
- `src/app/admin/activity/page.tsx`
- `src/app/admin/page.tsx`
- `src/app/admin/problems/page.tsx`
- `src/components/admin/AdminSkeletons.tsx`
- `src/components/admin/DigestNow.tsx`
- `src/components/admin/OwnerAssistant.tsx`
- `src/components/admin/admin-href.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/assistant` | GET, POST | admin · file | `src/app/api/admin/assistant/route.ts` | [[Build]] [[Caddie]] [[Sign-in]] |
| `/api/admin/digest-now` | POST | admin · file | `src/app/api/admin/digest-now/route.ts` | [[Build]] [[Crons]] [[Email & SMS]] [[Sign-in]] |
| `/api/admin/today/overview` | GET | admin · file | `src/app/api/admin/today/overview/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-action-queue.ts`, `admin-audit.ts`, `admin-day.ts`, `admin-today.ts`, `expenses.ts`, `problems.ts`
- [[Money]]: `access-fee.ts`, `platform-fees.ts`
- [[Sign-in]]: `admin-areas.ts`, `admin-roles.ts`, `admin-session-context.tsx`, `admin-session.ts`, `rate-limit.ts`
- [[Booking engine]]: `course-time.ts`
- [[Schema]]: `prisma.ts`, `real-courses.ts`
- [[Crons]]: `admin-digest.ts`
- [[Email & SMS]]: `email.ts`
- [[Caddie]]: `admin-ask.ts`, `assistant/admin.ts`, `assistant/caps.ts`, `assistant/prompt.ts`, `birdie/guardrails.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ADMIN-DAILY-DIGEST` — defined under "Cron jobs"
- `ADMIN-REDO` — defined under "Staff-page type scale"
- `ASSIST-4` — mentioned under "Postgres on 5499"
- `AW-11` — defined under "Admin areas"
- `AW-12` — defined under "Staff-page type scale"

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

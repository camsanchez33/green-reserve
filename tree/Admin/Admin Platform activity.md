---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/system"]
tags: ["page", "leg/admin"]
generated: true
---
# Platform activity

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/system-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/system` | `src/app/admin/system/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/system/InquiryClear.tsx`
- `src/app/admin/system/page.tsx`
- `src/app/admin/system/services.ts`
- `src/components/admin/AdminSkeletons.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/agreement-versions` | GET, POST | admin · file | `src/app/api/admin/agreement-versions/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/data-reset/inquiries` | GET, POST | admin · file | `src/app/api/admin/data-reset/inquiries/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/data-reset` | GET, POST | admin · file | `src/app/api/admin/data-reset/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/orphan-sweep` | GET, POST | admin · file | `src/app/api/admin/orphan-sweep/route.ts` | [[Build]] [[Sign-in]] |
| `/api/admin/platform-stripe` | GET | admin · file | `src/app/api/admin/platform-stripe/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/sentry-test` | POST | admin · file | `src/app/api/admin/sentry-test/route.ts` | [[Build]] [[Sign-in]] |
| `/api/admin/system/rerun-job` | POST | admin · file | `src/app/api/admin/system/rerun-job/route.ts` | [[Build]] [[Crons]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`, `admin-fetch.ts`, `agreement-publish.ts`, `format.ts`, `lifecycle.ts`, `platform-status.ts`
- [[Money]]: `platform-stripe.ts`, `stripe.ts`
- [[Sign-in]]: `admin-session-context.tsx`, `admin-session.ts`
- [[Schema]]: `data-reset.ts`, `prisma.ts`
- [[Crons]]: `cron-log.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `KEEP-OUTREACH` — defined under "Test data"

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

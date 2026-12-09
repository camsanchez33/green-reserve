---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/company-documents"]
tags: ["page", "leg/admin"]
generated: true
---
# Company docs

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/company-docs-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/company-documents` | `src/app/admin/company-documents/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/company-documents/Dialogs.tsx`
- `src/app/admin/company-documents/logic.ts`
- `src/app/admin/company-documents/page.tsx`
- `src/app/admin/company-documents/terms.ts`
- `src/components/admin/AdminSkeletons.tsx`
- `src/components/admin/ProfileCard.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/company-documents/download` | GET | admin · file | `src/app/api/admin/company-documents/download/route.ts` | [[Build]] [[Sign-in]] |
| `/api/admin/company-documents/history` | GET | admin · NONE FOUND | `src/app/api/admin/company-documents/history/route.ts` | [[Build]] |
| `/api/admin/company-documents/labels` | DELETE, GET, PATCH, POST | admin · NONE FOUND | `src/app/api/admin/company-documents/labels/route.ts` | [[Build]] [[Schema]] |
| `/api/admin/company-documents` | DELETE, GET, PATCH, POST | admin · NONE FOUND | `src/app/api/admin/company-documents/route.ts` | [[Build]] [[Sign-in]] |
| `/api/admin/company-documents/upload` | POST | admin · file | `src/app/api/admin/company-documents/upload/route.ts` | [[Build]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`, `admin-fetch.ts`, `company-documents-data.ts`, `company-documents-ops.ts`, `company-documents.ts`, `private-blob.ts`
- [[Sign-in]]: `admin-session-context.tsx`, `admin-session.ts`
- [[Schema]]: `prisma.ts`

## Data its API routes write

[[Schema]]: `CompanyDocLabel`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ADMIN-C` — defined under "Staff-page type scale"
- `SAVE-1` — mentioned under "Design system — ONE look for every page"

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

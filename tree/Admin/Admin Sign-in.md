---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/forgot-password", "/admin/login", "/admin/set-password"]
tags: ["page", "leg/admin", "sign-in"]
generated: true
---
# Sign-in

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/forgot-password` | `src/app/admin/forgot-password/page.tsx` | admin (client-side) |  |
| `/admin/login` | `src/app/admin/login/page.tsx` | admin (client-side) |  |
| `/admin/set-password` | `src/app/admin/set-password/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/forgot-password/page.tsx`
- `src/app/admin/login/page.tsx`
- `src/app/admin/set-password/page.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/forgot-password` | POST | admin · entry | `src/app/api/admin/forgot-password/route.ts` | [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/admin/login` | POST | admin · entry | `src/app/api/admin/login/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/admin/set-password` | POST | admin · entry | `src/app/api/admin/set-password/route.ts` | [[Email & SMS]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Sign-in]]: `admin-password.ts`, `admin-session.ts`, `login-guard.ts`, `owner-session.ts`, `password.ts`, `rate-limit.ts`, `security-events.ts`, `token-hash.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`

## Data its API routes write

[[Schema]]: `AdminUser`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- none named in its code

## Who does the work

- **Plans and splits the work:** [[admin-lead]] (Opus), from `lanes/admin.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself, never a cheaper model (sign-in page; [[builder]] never touches sign-in pages).
- **Review before push:** [[final-reviewer]] (Fable, high), every change.
- **Audits:** [[security-auditor]] (Opus) after a change to its routes; [[design-auditor]] for the look.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

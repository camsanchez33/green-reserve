---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/cam", "/admin/cam/approve", "/admin/cam/* (layout)"]
tags: ["page", "leg/admin", "sign-in"]
generated: true
---
# Owner door

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/cam` | `src/app/admin/cam/page.tsx` | admin (client-side) |  |
| `/admin/cam/approve` | `src/app/admin/cam/approve/page.tsx` | admin (client-side) |  |
| `/admin/cam/* (layout)` | `src/app/admin/cam/layout.tsx` | — | layout: wraps every page under it |

## Source files

- `src/app/admin/cam/CamSignIn.tsx` (162 lines)
- `src/app/admin/cam/approve/page.tsx` (64 lines)
- `src/app/admin/cam/layout.tsx` (10 lines)
- `src/app/admin/cam/page.tsx` (8 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/cam/device` | GET, POST | public · token | `src/app/api/cam/device/route.ts` | [[Sign-in]] |
| `/api/cam/login` | POST | public · entry | `src/app/api/cam/login/route.ts` | [[Email & SMS]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Sign-in]]: `admin-session.ts`, `login-guard.ts`, `owner-passkey.ts`, `owner-session.ts`, `owner-totp.ts`, `rate-limit.ts`, `security-events.ts`, `token-hash.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`

## Data its API routes write

[[Schema]]: `AdminUser`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `AW-1` — defined under "Session policy" (line 308)
- `OPEN-SMOOTH` — defined under "PWA-INSTALL — the dashboard and admin are installable web apps" (line 384)
- `OWNER-DOOR-IN-APP` — defined under "Session policy" (line 308)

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

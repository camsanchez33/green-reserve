---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/profile"]
tags: ["page", "leg/admin"]
generated: true
---
# My profile

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/profile-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/profile` | `src/app/admin/profile/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/profile/logic.ts`
- `src/app/admin/profile/page.tsx`
- `src/components/admin/OwnerDevicesCard.tsx`
- `src/components/admin/OwnerPasskeysCard.tsx`
- `src/components/admin/OwnerSignOutEverywhere.tsx`
- `src/components/admin/OwnerTwoFactorCard.tsx`
- `src/components/admin/ProfileCard.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/change-password` | POST | admin · file | `src/app/api/admin/change-password/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/logout` | POST | admin · entry | `src/app/api/admin/logout/route.ts` | [[Sign-in]] |
| `/api/admin/owner-devices` | DELETE, GET | admin · file | `src/app/api/admin/owner-devices/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/passkeys` | DELETE, GET, POST | admin · file | `src/app/api/admin/passkeys/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/admin/two-factor` | GET, POST | admin · file | `src/app/api/admin/two-factor/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`
- [[Sign-in]]: `admin-password.ts`, `admin-session-context.tsx`, `admin-session.ts`, `owner-passkey.ts`, `owner-session.ts`, `owner-totp.ts`, `password-change-guard.ts`, `rate-limit.ts`, `security-events.ts`, `step-up-client.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`

## Data its API routes write

[[Schema]]: `AdminUser`, `OwnerDevice`, `OwnerPasskey`, `OwnerSession`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `AW-1` — defined under "Session policy"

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

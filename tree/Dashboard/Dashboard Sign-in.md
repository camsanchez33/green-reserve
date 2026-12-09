---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/2fa", "/dashboard/forgot-password", "/dashboard/login", "/dashboard/reset-password", "/dashboard/verify"]
tags: ["page", "leg/dashboard", "sign-in"]
generated: true
---
# Sign-in

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/2fa` | `src/app/dashboard/2fa/page.tsx` | operator (entry) |  |
| `/dashboard/forgot-password` | `src/app/dashboard/forgot-password/page.tsx` | operator (entry) |  |
| `/dashboard/login` | `src/app/dashboard/login/page.tsx` | operator (entry) |  |
| `/dashboard/reset-password` | `src/app/dashboard/reset-password/page.tsx` | operator (entry) |  |
| `/dashboard/verify` | `src/app/dashboard/verify/page.tsx` | operator (token) |  |

## Source files

- `src/app/dashboard/2fa/page.tsx`
- `src/app/dashboard/forgot-password/page.tsx`
- `src/app/dashboard/login/page.tsx`
- `src/app/dashboard/reset-password/page.tsx`
- `src/app/dashboard/verify/page.tsx`
- `src/components/AuthPhotoShell.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/auth/2fa/resend` | POST | public · token | `src/app/api/auth/2fa/resend/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/auth/2fa/status` | GET | public · token | `src/app/api/auth/2fa/status/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/auth/2fa/verify` | POST | public · token | `src/app/api/auth/2fa/verify/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/auth/forgot-password` | POST | public · entry | `src/app/api/auth/forgot-password/route.ts` | [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/auth/login` | POST | public · entry | `src/app/api/auth/login/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/auth/resend-verification` | POST | public · public | `src/app/api/auth/resend-verification/route.ts` | [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/auth/reset-password` | GET, POST | public · entry | `src/app/api/auth/reset-password/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/auth/verify` | POST | public · public | `src/app/api/auth/verify/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/operator/courses` | GET, PATCH | operator · file | `src/app/api/operator/courses/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/profile` | GET, PATCH | operator · file | `src/app/api/operator/profile/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `approval-state.ts`, `change-requests.ts`, `course-wire.ts`, `operator-setup.ts`, `settings-validation.ts`, `setup-landing.ts`, `setup-link.ts`
- [[Sign-in]]: `auth.ts`, `login-guard.ts`, `operator-device.ts`, `password.ts`, `rate-limit.ts`, `security-events.ts`, `session.ts`, `token-hash.ts`, `two-factor.ts`
- [[Booking engine]]: `booking-look.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `contact.ts`, `email.ts`

## Data its API routes write

[[Schema]]: `Course`, `CourseOperator`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `SETUP-LINK-CODE` — defined under "Operator onboarding pipeline"

## Who does the work

- **Plans and splits the work:** [[dashboard-lead]] (Opus), from `lanes/dashboard.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself, never a cheaper model (sign-in page; [[builder]] never touches sign-in pages).
- **Review before push:** [[final-reviewer]] (Fable, high), every change.
- **Audits:** [[security-auditor]] (Opus) after a change to its routes; [[design-auditor]] for the look.
- **Rules:** [[Reviewers]] · [[Design system]] (both looks, LIGHT-PARITY).

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

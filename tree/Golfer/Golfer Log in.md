---
type: page
leg: Golfer
lane: golfer
owner: golfer-lead
model: opus
routes: ["/courses/[slug]/account", "/courses/[slug]/account/accept-invite", "/courses/[slug]/login", "/courses/[slug]/member"]
tags: ["page", "leg/golfer", "sign-in"]
generated: true
---
# Log in

Leg: [[Golfer]] · Lead: [[golfer-lead]] · Rules: `lanes/golfer.md`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/courses/[slug]/account` | `src/app/courses/[slug]/account/page.tsx` | golfer (NONE FOUND) | redirects to `/courses/` |
| `/courses/[slug]/account/accept-invite` | `src/app/courses/[slug]/account/accept-invite/page.tsx` | golfer (entry) | redirects to `/courses/` |
| `/courses/[slug]/login` | `src/app/courses/[slug]/login/page.tsx` | public (entry) |  |
| `/courses/[slug]/member` | `src/app/courses/[slug]/member/page.tsx` | member (NONE FOUND) |  |

## Source files

- `src/app/courses/[slug]/account/accept-invite/page.tsx` (9 lines)
- `src/app/courses/[slug]/account/page.tsx` (10 lines)
- `src/app/courses/[slug]/login/LoginClient.tsx` (185 lines)
- `src/app/courses/[slug]/login/login-helpers.ts` (37 lines)
- `src/app/courses/[slug]/login/page.tsx` (23 lines)
- `src/app/courses/[slug]/member/YourCourseClient.tsx` (153 lines)
- `src/app/courses/[slug]/member/page.tsx` (23 lines)
- `src/app/courses/[slug]/member/your-course-helpers.ts` (163 lines)
- `src/components/golfer/CourseFrame.tsx` (158 lines)
- `src/components/golfer/look.ts` (142 lines)
- `src/components/golfer/useLookBackground.ts` (42 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/member/[courseSlug]/logout` | POST | member · entry | `src/app/api/member/[courseSlug]/logout/route.ts` | — |
| `/api/member/[courseSlug]/send-code` | POST | member · entry | `src/app/api/member/[courseSlug]/send-code/route.ts` | [[Booking engine]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/member/[courseSlug]/session` | GET | member · NONE FOUND | `src/app/api/member/[courseSlug]/session/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/member/[courseSlug]/verify-code` | POST | member · NONE FOUND | `src/app/api/member/[courseSlug]/verify-code/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `member-home.ts`, `public-course.ts`, `terms.ts`
- [[Money]]: `cancel-policy.ts`, `membership-autorenew.ts`, `money.ts`
- [[Sign-in]]: `member-login-code.ts`, `member-session.ts`, `rate-limit.ts`, `security-events.ts`
- [[Booking engine]]: `booking-look.ts`, `booking-open.ts`, `booking-window.ts`, `course-time.ts`, `member-rates.ts`, `pricing-switch.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`

## Data its API routes write

- nothing (read-only)

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `BOOKING-LOOK-1` — defined under "Postgres on 5499" (line 771)
- `FOCUS-1` — mentioned under "Design system — ONE look for every page" (line 464)

## Who does the work

- **Plans and splits the work:** [[golfer-lead]] (Opus), from `lanes/golfer.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself, never a cheaper model (sign-in page; [[builder]] never touches sign-in pages).
- **Review before push:** [[final-reviewer]] (Fable, high), every change.
- **Audits:** [[security-auditor]] (Opus) after a change to its routes; [[design-auditor]] for the look.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

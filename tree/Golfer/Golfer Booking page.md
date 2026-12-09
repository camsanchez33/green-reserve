---
type: page
leg: Golfer
lane: golfer
owner: golfer-lead
model: opus
routes: ["/courses/[slug]", "/courses/[slug]/info"]
tags: ["page", "leg/golfer"]
generated: true
---
# Booking page

Leg: [[Golfer]] · Lead: [[golfer-lead]] · Rules: `lanes/golfer.md` · Mockup: `lanes/golfer/booking-page-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/courses/[slug]` | `src/app/courses/[slug]/page.tsx` | public |  |
| `/courses/[slug]/info` | `src/app/courses/[slug]/info/page.tsx` | public |  |

## Source files

- `src/app/courses/[slug]/CourseBookingClient.tsx`
- `src/app/courses/[slug]/info/page.tsx`
- `src/app/courses/[slug]/login/login-helpers.ts`
- `src/app/courses/[slug]/page.tsx`
- `src/components/golfer/AlertSheet.tsx`
- `src/components/golfer/CourseFrame.tsx`
- `src/components/golfer/GolferAsk.tsx`
- `src/components/golfer/look.ts`
- `src/components/golfer/useLookBackground.ts`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/alerts` | POST | public · public | `src/app/api/alerts/route.ts` | [[Booking engine]] [[Email & SMS]] [[Sign-in]] |
| `/api/assistant/golfer` | GET, POST | public · public | `src/app/api/assistant/golfer/route.ts` | [[Booking engine]] [[Caddie]] [[Schema]] [[Sign-in]] |
| `/api/courses/[slug]` | GET | public · public | `src/app/api/courses/[slug]/route.ts` | [[Build]] |
| `/api/courses/[slug]/tee-times` | GET | public · public | `src/app/api/courses/[slug]/tee-times/route.ts` | [[Booking engine]] |
| `/api/member/[courseSlug]/logout` | POST | member · entry | `src/app/api/member/[courseSlug]/logout/route.ts` | — |
| `/api/member/[courseSlug]/session` | GET | member · NONE FOUND | `src/app/api/member/[courseSlug]/session/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/member/[courseSlug]/tee-times` | GET | member · NONE FOUND | `src/app/api/member/[courseSlug]/tee-times/route.ts` | [[Booking engine]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/preview/[courseId]/approve` | POST | public · token | `src/app/api/preview/[courseId]/approve/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/preview/[courseId]/request-changes` | POST | public · token | `src/app/api/preview/[courseId]/request-changes/route.ts` | [[Build]] [[Sign-in]] |
| `/api/preview/[courseId]` | GET | public · token | `src/app/api/preview/[courseId]/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/preview/[courseId]/tee-times` | GET | public · token | `src/app/api/preview/[courseId]/tee-times/route.ts` | [[Booking engine]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `approval-state.ts`, `change-requests.ts`, `courses-data.ts`, `member-home.ts`, `normalize-course.ts`, `public-course.ts`, `seo.ts`, `submit-change-request.ts`
- [[Money]]: `cancel-policy.ts`, `membership-autorenew.ts`, `money.ts`
- [[Sign-in]]: `member-session.ts`, `preview-token.ts`, `rate-limit.ts`
- [[Booking engine]]: `booking-look.ts`, `booking-open.ts`, `booking-rules.ts`, `booking-window.ts`, `cart-pricing.ts`, `course-time.ts`, `demand-pricing.ts`, `last-minute.ts`, `member-rates.ts`, `pricing-switch.ts`, `public-tee-times.ts`, `tee-colour.ts`, `tee-time-alerts.ts`, `tier-rates.ts`, `two-groups.ts`, `walking.ts`
- [[Schema]]: `demo-courses.ts`, `prisma.ts`
- [[Email & SMS]]: `contact.ts`, `email.ts`, `sms-consent-copy.ts`
- [[Caddie]]: `assistant/brief.ts`, `assistant/caps.ts`, `assistant/golfer.ts`, `assistant/prompt.ts`, `assistant/settings.ts`

## Data its API routes write

[[Schema]]: `InquiryStatusEvent`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `AMENITIES-2` — defined under "Operator onboarding pipeline"
- `BOOKING-LOOK-1` — defined under "Postgres on 5499"
- `DASH-D` — defined under "Design system — ONE look for every page"
- `FOCUS-1` — mentioned under "Design system — ONE look for every page"
- `GRP-1` — defined under "Key models"
- `OPENS-LATER` — defined under "Operator onboarding pipeline"
- `PERF-1` — mentioned under "Security"
- `SP-B` — defined under "Payment flow"
- `TEST-2` — defined under "Test data"

## Who does the work

- **Plans and splits the work:** [[golfer-lead]] (Opus), from `lanes/golfer.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Mechanical UI edits from an exact plan:** [[builder]] (Sonnet), on files that send no write (POST/PATCH/PUT/DELETE) to an API route unless the plan clears it.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]]; [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

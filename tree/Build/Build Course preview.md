---
type: page
leg: Build
lane: build
owner: build
model: fable
routes: ["/preview/[courseId]"]
tags: ["page", "leg/build"]
generated: true
---
# Course preview

Leg: [[Build]] · Rules: `lanes/build.md`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/preview/[courseId]` | `src/app/preview/[courseId]/page.tsx` | public (token) |  |

## Source files

- `src/app/courses/[slug]/CourseBookingClient.tsx` (1249 lines)
- `src/app/courses/[slug]/login/login-helpers.ts` (37 lines)
- `src/app/preview/[courseId]/page.tsx` (60 lines)
- `src/components/golfer/AlertSheet.tsx` (259 lines)
- `src/components/golfer/CourseFrame.tsx` (158 lines)
- `src/components/golfer/GolferAsk.tsx` (98 lines)
- `src/components/golfer/look.ts` (142 lines)
- `src/components/golfer/useLookBackground.ts` (42 lines)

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

- [[Build]]: `approval-state.ts`, `change-requests.ts`, `courses-data.ts`, `member-home.ts`, `normalize-course.ts`, `public-course.ts`, `submit-change-request.ts`
- [[Money]]: `cancel-policy.ts`, `membership-autorenew.ts`, `money.ts`
- [[Sign-in]]: `member-session.ts`, `preview-token.ts`, `rate-limit.ts`
- [[Booking engine]]: `booking-look.ts`, `booking-open.ts`, `booking-rules.ts`, `booking-window.ts`, `cart-pricing.ts`, `course-time.ts`, `demand-pricing.ts`, `last-minute.ts`, `member-rates.ts`, `pricing-switch.ts`, `public-tee-times.ts`, `tee-time-alerts.ts`, `tier-rates.ts`, `two-groups.ts`
- [[Schema]]: `demo-courses.ts`, `prisma.ts`
- [[Email & SMS]]: `contact.ts`, `email.ts`, `sms-consent-copy.ts`
- [[Caddie]]: `assistant/brief.ts`, `assistant/caps.ts`, `assistant/golfer.ts`, `assistant/prompt.ts`, `assistant/settings.ts`

## Data its API routes write

[[Schema]]: `InquiryStatusEvent`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `BOOKING-LOOK-1` — defined under "Postgres on 5499" (line 771)
- `DASH-D` — defined under "Design system — ONE look for every page" (line 438)
- `FOCUS-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `GRP-1` — defined under "Key models" (line 203)
- `OPENS-LATER` — defined under "Operator onboarding pipeline" (line 167)
- `PERF-1` — mentioned under "Security" (line 391)
- `SP-B` — defined under "Payment flow" (line 21)

## Who does the work

- **Owned by:** [[Build]] (no page lane owns this path); Build plans it on the root session [[GreenReserve]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** Build itself for `src/app/preview/**` (on [[builder]]'s excluded list); [[builder]] (Sonnet) for the other files from an exact plan.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]]; [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

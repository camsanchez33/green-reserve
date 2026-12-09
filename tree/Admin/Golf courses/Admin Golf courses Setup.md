---
type: tab
leg: Admin
lane: admin
owner: admin-lead
model: opus
parent: Admin Golf courses
tags: ["leg/admin", "tab"]
generated: true
---
# Golf courses — Setup

Leg: [[Admin]] · Part of: [[Admin Golf courses|Golf courses]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Source files

- `src/app/admin/courses/[id]/_parts/OperateTab.tsx`
- `src/app/admin/courses/[id]/_parts/SetupSections.tsx`
- `src/app/admin/courses/[id]/_parts/SetupTab.tsx`
- `src/app/admin/courses/[id]/_parts/SetupV2Tracker.tsx`
- `src/app/admin/courses/terms.ts`
- `src/app/admin/onboarding/CourseDetails.tsx`
- `src/app/admin/onboarding/GoLiveReview.tsx`
- `src/app/admin/onboarding/SetupAnswers.tsx`
- `src/app/admin/onboarding/SetupCourse.tsx`
- `src/app/admin/onboarding/SetupDialogs.tsx`
- `src/app/admin/onboarding/answers-terms.ts`
- `src/app/admin/onboarding/launch.ts`
- `src/app/admin/onboarding/setup-page.ts`
- `src/app/admin/onboarding/setup-terms.ts`
- `src/app/admin/onboarding/terms.ts`
- `src/components/admin/AdminReaderRequest.tsx`
- `src/components/admin/ReadersToOrder.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/course-detail` | GET, PATCH | admin · file | `src/app/api/admin/course-detail/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/course-documents/download` | GET | admin · file | `src/app/api/admin/course-documents/download/route.ts` | [[Build]] [[Sign-in]] |
| `/api/admin/course-look` | GET | admin · file | `src/app/api/admin/course-look/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/admin/course-reminders` | PATCH | admin · file | `src/app/api/admin/course-reminders/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/admin/course-settings` | GET, PATCH | admin · file | `src/app/api/admin/course-settings/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/inquiries` | DELETE, GET, PATCH, POST | admin · file | `src/app/api/admin/inquiries/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/admin/reader-orders` | GET, POST | admin · file | `src/app/api/admin/reader-orders/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/setup-answers` | GET | admin · file | `src/app/api/admin/setup-answers/route.ts` | [[Build]] [[Money]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`, `admin-course-page.ts`, `agreement-gate.ts`, `approval-state.ts`, `calcom.ts`, `call-invite.ts`, `change-requests.ts`, `course-feed.ts`, `course-golive.ts`, `course-identity-db.ts`, `course-identity.ts`, `course-metrics.ts`, `course-setup.ts`, `course-wire.ts`, `format.ts`, `inquiry-call.ts`, `inquiry-needs.ts`, `inquiry-status.ts`, `lifecycle.ts`, `like-exact.ts`, `new-setup.ts`, `old-golive.ts`, `operator-setup.ts`, `private-blob.ts`, `settings-validation.ts`, `setup-answers.ts`, `setup-steps.ts`
- [[Money]]: `card-reader.ts`, `platform-fees.ts`, `reader-orders.ts`, `reader-switch.ts`, `statement-name-sync.ts`, `stripe.ts`
- [[Sign-in]]: `admin-areas.ts`, `admin-roles.ts`, `admin-session-context.tsx`, `admin-session.ts`, `preview-token.ts`, `step-up-client.ts`, `team-access.ts`
- [[Booking engine]]: `booking-open.ts`, `course-closure.ts`, `course-time.ts`, `course-timeline.ts`, `sheet-vs-live.ts`, `window-generation.ts`
- [[Schema]]: `prisma.ts`
- [[Crons]]: `reminder-cadence.ts`
- [[Email & SMS]]: `email-failed-notice.ts`, `email.ts`

## Data its API routes write

[[Schema]]: `Course`, `CourseInquiry`, `InquiryStatusEvent`, `OutreachTouch`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ADMIN-REDO` — defined under "Staff-page type scale"
- `COURSE-IDENTITY` — defined under "Operator onboarding pipeline"
- `OPENS-LATER` — defined under "Operator onboarding pipeline"
- `READER-1` — defined under "Operator onboarding pipeline"
- `READER-LEND` — defined under "Operator onboarding pipeline"
- `SAVE-1` — mentioned under "Design system — ONE look for every page"
- `SETUP-ANSWERS` — defined under "Operator onboarding pipeline"

## Who does the work

- **Plans and splits the work:** [[admin-lead]] (Opus), from `lanes/admin.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Edits:** the lead itself for `src/app/admin/courses/[id]/_parts/**` (on [[builder]]'s excluded list); [[builder]] (Sonnet) for the other files from an exact plan.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]], [[admin-ux-auditor]] (no silent failures); [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]].

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/courses", "/admin/courses/[id]"]
tags: ["page", "leg/admin"]
generated: true
---
# Golf courses

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/courses-mockup.html`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/courses` | `src/app/admin/courses/page.tsx` | admin (client-side) |  |
| `/admin/courses/[id]` | `src/app/admin/courses/[id]/page.tsx` | admin (client-side) |  |

## Tabs and areas

- [[Admin Golf courses Bookings|Bookings]]
- [[Admin Golf courses Contact|Contact]]
- [[Admin Golf courses Money|Money]]
- [[Admin Golf courses Setup|Setup]]
- [[Admin Golf courses Timeline|Timeline]]

## Source files

- `src/app/admin/courses/[id]/_parts/CourseDialogs.tsx` (208 lines)
- `src/app/admin/courses/[id]/_parts/context.ts` (21 lines)
- `src/app/admin/courses/[id]/_parts/shared.tsx` (255 lines)
- `src/app/admin/courses/[id]/_parts/useCourseDetail.tsx` (1076 lines)
- `src/app/admin/courses/[id]/_parts/useSetupV2.ts` (66 lines)
- `src/app/admin/courses/[id]/page.tsx` (335 lines)
- `src/app/admin/courses/page.tsx` (329 lines)
- `src/app/admin/setup-v2.ts` (189 lines)
- `src/components/admin/AdminSkeletons.tsx` (191 lines)
- `src/components/admin/CourseCheckInCard.tsx` (364 lines)
- `src/components/admin/TestDataTools.tsx` (185 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/archive-course` | POST | admin · file | `src/app/api/admin/archive-course/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/admin/course-calls` | POST | admin · file | `src/app/api/admin/course-calls/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/course-detail` | GET, PATCH | admin · file | `src/app/api/admin/course-detail/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/course-documents/record` | POST | admin · file | `src/app/api/admin/course-documents/record/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/admin/course-documents` | GET, POST | admin · file | `src/app/api/admin/course-documents/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/course-documents/upload` | POST | admin · file | `src/app/api/admin/course-documents/upload/route.ts` | [[Build]] [[Sign-in]] |
| `/api/admin/course-members` | GET | admin · file | `src/app/api/admin/course-members/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/course-reminders` | PATCH | admin · file | `src/app/api/admin/course-reminders/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/admin/course-settings` | GET, PATCH | admin · file | `src/app/api/admin/course-settings/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/course-setup` | GET, POST | admin · file | `src/app/api/admin/course-setup/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/admin/courses/directory` | GET | admin · file | `src/app/api/admin/courses/directory/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/courses` | GET | admin · file | `src/app/api/admin/courses/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/data-reset` | GET, POST | admin · file | `src/app/api/admin/data-reset/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/messages` | GET, PATCH, POST | admin · file | `src/app/api/admin/messages/route.ts` | [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/refund` | POST | admin · file | `src/app/api/admin/refund/route.ts` | [[Build]] [[Money]] [[Sign-in]] |
| `/api/admin/request-re-review` | POST | admin · file | `src/app/api/admin/request-re-review/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/resend-staff-setup` | POST | admin · file | `src/app/api/admin/resend-staff-setup/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/admin/schedule` | DELETE, GET, PATCH, POST | admin · file | `src/app/api/admin/schedule/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/send-golive-reminder` | POST | admin · file | `src/app/api/admin/send-golive-reminder/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/admin/tee-sheet` | GET, PATCH, POST | admin · file | `src/app/api/admin/tee-sheet/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/test-course` | GET, PATCH, POST, PUT | admin · file | `src/app/api/admin/test-course/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/transactions` | GET | admin · file | `src/app/api/admin/transactions/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/verify-operator` | POST | admin · file | `src/app/api/admin/verify-operator/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/preview/send` | POST | admin · file | `src/app/api/preview/send/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`, `admin-course-page.ts`, `admin-course-tabs.ts`, `admin-day.ts`, `admin-fetch.ts`, `agreement-gate.ts`, `agreement-required.ts`, `agreements.ts`, `approval-state.ts`, `call-form-server.ts`, `call-form.ts`, `change-requests.ts`, `course-create.ts`, `course-feed.ts`, `course-golive.ts`, `course-identity-db.ts`, `course-identity.ts`, `course-metrics.ts`, `course-setup.ts`, `course-wire.ts`, `format.ts`, `go-live-preflight.ts`, `inquiry-call.ts`, `inquiry-status.ts`, `lifecycle.ts`, `like-exact.ts`, `onboarding-switch.ts`, `operator-setup.ts`, `private-blob.ts`, `settings-validation.ts`, `setup-answers.ts`, `setup-index.ts`, `setup-link.ts`, `setup-remind.ts`, `setup-steps.ts`, `shop.ts`, `terms.ts`, `thread-signal.ts`, `use-resource.ts`
- [[Money]]: `course-checkin.ts`, `money-problems.ts`, `money.ts`, `platform-fees.ts`, `refund-booking.ts`, `statement-name-sync.ts`, `stripe.ts`
- [[Sign-in]]: `admin-areas.ts`, `admin-session-context.tsx`, `admin-session.ts`, `owner-email-change.ts`, `preview-token.ts`, `security-events.ts`, `step-up-client.ts`, `team-access.ts`
- [[Booking engine]]: `booking-open.ts`, `cart-pricing.ts`, `claim-tee-time.ts`, `course-closure.ts`, `course-time.ts`, `course-timeline.ts`, `schedule-service.ts`, `sheet-vs-live.ts`, `tee-time-close.ts`, `window-generation.ts`
- [[Schema]]: `data-reset.ts`, `prisma.ts`, `sample-data.ts`
- [[Email & SMS]]: `email-failed-notice.ts`, `email.ts`

## Data its API routes write

[[Schema]]: `Call`, `Course`, `CourseInquiry`, `CourseOperator`, `InquiryStatusEvent`, `Message`, `MessageThread`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ADMIN-REDO` — defined under "Staff-page type scale" (line 483)
- `AW-11` — defined under "Admin areas" (line 291)
- `MONEY-VIEW-1` — defined under "Postgres on 5499" (line 781)
- `OPENS-LATER` — defined under "Operator onboarding pipeline" (line 167)
- `READER-1` — defined under "Operator onboarding pipeline" (line 148)
- `REMINDER-HISTORY` — defined under "Operator onboarding pipeline" (line 156)
- `SETUP-COUNTERS-FORMS` — defined under "Operator onboarding pipeline" (line 147)
- `TEST-1` — defined under "Test data" (line 111)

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

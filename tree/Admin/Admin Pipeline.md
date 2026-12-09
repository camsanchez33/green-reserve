---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/inquiries", "/admin/inquiries/[id]", "/admin/inquiries/all", "/admin/inquiries/calls", "/admin/inquiries/calls/[id]"]
tags: ["page", "leg/admin"]
generated: true
---
# Pipeline

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md` · Mockup: `lanes/admin/inquiries-mockup.html`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/inquiries` | `src/app/admin/inquiries/page.tsx` | admin (client-side) |  |
| `/admin/inquiries/[id]` | `src/app/admin/inquiries/[id]/page.tsx` | admin (client-side) |  |
| `/admin/inquiries/all` | `src/app/admin/inquiries/all/page.tsx` | admin (client-side) |  |
| `/admin/inquiries/calls` | `src/app/admin/inquiries/calls/page.tsx` | admin (client-side) | redirects to `/admin/inquiries` |
| `/admin/inquiries/calls/[id]` | `src/app/admin/inquiries/calls/[id]/page.tsx` | admin (client-side) |  |

## Source files

- `src/app/admin/courses/terms.ts` (20 lines)
- `src/app/admin/inquiries/AddCourse.tsx` (196 lines)
- `src/app/admin/inquiries/[id]/CallForm.tsx` (363 lines)
- `src/app/admin/inquiries/[id]/CoursePath.tsx` (266 lines)
- `src/app/admin/inquiries/[id]/OldSetup.tsx` (209 lines)
- `src/app/admin/inquiries/[id]/OutreachCourse.tsx` (438 lines)
- `src/app/admin/inquiries/[id]/PathWork.tsx` (158 lines)
- `src/app/admin/inquiries/[id]/Resubmit.tsx` (47 lines)
- `src/app/admin/inquiries/[id]/focus.ts` (30 lines)
- `src/app/admin/inquiries/[id]/labels.ts` (6 lines)
- `src/app/admin/inquiries/[id]/old-terms.ts` (38 lines)
- `src/app/admin/inquiries/[id]/page.tsx` (30 lines)
- `src/app/admin/inquiries/[id]/path-terms.ts` (60 lines)
- `src/app/admin/inquiries/all/page.tsx` (943 lines)
- `src/app/admin/inquiries/calls/[id]/page.tsx` (45 lines)
- `src/app/admin/inquiries/calls/page.tsx` (8 lines)
- `src/app/admin/inquiries/dates.ts` (28 lines)
- `src/app/admin/inquiries/open-list.ts` (24 lines)
- `src/app/admin/inquiries/page.tsx` (250 lines)
- `src/app/admin/inquiries/pipeline-terms.ts` (18 lines)
- `src/app/admin/inquiries/pipeline.ts` (95 lines)
- `src/app/admin/inquiries/shared.tsx` (66 lines)
- `src/app/admin/onboarding/CourseDetails.tsx` (121 lines)
- `src/app/admin/onboarding/GoLiveReview.tsx` (199 lines)
- `src/app/admin/onboarding/SetupAnswers.tsx` (162 lines)
- `src/app/admin/onboarding/SetupCourse.tsx` (340 lines)
- `src/app/admin/onboarding/SetupDialogs.tsx` (202 lines)
- `src/app/admin/onboarding/answers-terms.ts` (38 lines)
- `src/app/admin/onboarding/launch.ts` (20 lines)
- `src/app/admin/onboarding/setup-page.ts` (245 lines)
- `src/app/admin/onboarding/setup-terms.ts` (92 lines)
- `src/app/admin/onboarding/terms.ts` (13 lines)
- `src/app/admin/security/Dialog.tsx` (34 lines)
- `src/app/admin/setup-v2.ts` (189 lines)
- `src/components/EmptyState.tsx` (22 lines)
- `src/components/admin/AdminSkeletons.tsx` (191 lines)
- `src/components/admin/InquiryBoard.tsx` (110 lines)
- `src/components/admin/LeadDialogs.tsx` (129 lines)
- `src/components/admin/ProfileCard.tsx` (86 lines)
- `src/components/admin/ReadersToOrder.tsx` (104 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/archive-course` | POST | admin · file | `src/app/api/admin/archive-course/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/admin/backfill-orphaned-inquiries` | POST | admin · file | `src/app/api/admin/backfill-orphaned-inquiries/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/course-detail` | GET, PATCH | admin · file | `src/app/api/admin/course-detail/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/course-look` | GET | admin · file | `src/app/api/admin/course-look/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/admin/course-path` | GET, POST | admin · file | `src/app/api/admin/course-path/route.ts` | [[Build]] [[Sign-in]] |
| `/api/admin/course-reminders` | PATCH | admin · file | `src/app/api/admin/course-reminders/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/admin/course-settings` | GET, PATCH | admin · file | `src/app/api/admin/course-settings/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/course-setup` | GET, POST | admin · file | `src/app/api/admin/course-setup/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/admin/inquiries` | DELETE, GET, PATCH, POST | admin · file | `src/app/api/admin/inquiries/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/admin/onboarding` | GET | admin · file | `src/app/api/admin/onboarding/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/admin/outreach/[id]/contacts` | DELETE, PATCH, POST | admin · file | `src/app/api/admin/outreach/[id]/contacts/route.ts` | [[Build]] [[Email & SMS]] [[Sign-in]] |
| `/api/admin/outreach/[id]` | GET, PATCH, POST | admin · file | `src/app/api/admin/outreach/[id]/route.ts` | [[Build]] [[Email & SMS]] [[Sign-in]] |
| `/api/admin/outreach/calls/[id]` | GET, POST | admin · file | `src/app/api/admin/outreach/calls/[id]/route.ts` | [[Build]] [[Email & SMS]] [[Sign-in]] |
| `/api/admin/outreach/calls` | GET | admin · file | `src/app/api/admin/outreach/calls/route.ts` | [[Build]] [[Email & SMS]] [[Sign-in]] |
| `/api/admin/outreach/courses` | POST | admin · file | `src/app/api/admin/outreach/courses/route.ts` | [[Build]] [[Email & SMS]] [[Sign-in]] |
| `/api/admin/outreach/import` | POST | admin · file | `src/app/api/admin/outreach/import/route.ts` | [[Build]] [[Email & SMS]] [[Sign-in]] |
| `/api/admin/outreach` | GET | admin · file | `src/app/api/admin/outreach/route.ts` | [[Email & SMS]] [[Sign-in]] |
| `/api/admin/outreach/search` | GET | admin · file | `src/app/api/admin/outreach/search/route.ts` | [[Build]] [[Email & SMS]] [[Sign-in]] |
| `/api/admin/reader-orders` | GET, POST | admin · file | `src/app/api/admin/reader-orders/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/reconcile-lifecycle-pairs` | POST | admin · file | `src/app/api/admin/reconcile-lifecycle-pairs/route.ts` | [[Build]] [[Sign-in]] |
| `/api/admin/send-golive-reminder` | POST | admin · file | `src/app/api/admin/send-golive-reminder/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/admin/setup-answers` | GET | admin · file | `src/app/api/admin/setup-answers/route.ts` | [[Build]] [[Money]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-audit.ts`, `admin-course-page.ts`, `admin-day.ts`, `agreement-gate.ts`, `approval-state.ts`, `calcom-answers.ts`, `calcom.ts`, `call-form-server.ts`, `call-form.ts`, `call-invite.ts`, `change-requests.ts`, `course-create.ts`, `course-feed.ts`, `course-golive.ts`, `course-identity-db.ts`, `course-identity.ts`, `course-lookup.ts`, `course-metrics.ts`, `course-path-server.ts`, `course-path.ts`, `course-wire.ts`, `format.ts`, `inquiry-board.ts`, `inquiry-call.ts`, `inquiry-needs.ts`, `inquiry-status.ts`, `lifecycle.ts`, `like-exact.ts`, `new-setup.ts`, `old-golive.ts`, `onboarding-switch.ts`, `operator-setup.ts`, `settings-validation.ts`, `setup-answers.ts`, `setup-index.ts`, `setup-link.ts`, `setup-remind.ts`, `setup-steps.ts`
- [[Money]]: `card-reader.ts`, `platform-fees.ts`, `reader-orders.ts`, `reader-switch.ts`, `statement-name-sync.ts`, `stripe.ts`
- [[Sign-in]]: `admin-areas.ts`, `admin-roles.ts`, `admin-session-context.tsx`, `admin-session.ts`, `owner-email-change.ts`, `preview-token.ts`, `security-events.ts`, `step-up-client.ts`, `team-access.ts`
- [[Booking engine]]: `booking-open.ts`, `course-closure.ts`, `course-time.ts`, `course-timeline.ts`, `sheet-vs-live.ts`, `window-generation.ts`
- [[Schema]]: `prisma.ts`
- [[Crons]]: `reminder-cadence.ts`
- [[Email & SMS]]: `contact.ts`, `email-failed-notice.ts`, `email.ts`, `outreach-server.ts`, `outreach.ts`

## Data its API routes write

[[Schema]]: `Course`, `CourseInquiry`, `InquiryStatusEvent`, `OutreachTouch`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ADMIN-REDO` — defined under "Staff-page type scale" (line 483)
- `AW-11` — defined under "Admin areas" (line 291)
- `COURSE-IDENTITY` — defined under "Operator onboarding pipeline" (line 159)
- `OPENS-LATER` — defined under "Operator onboarding pipeline" (line 167)
- `READER-1` — defined under "Operator onboarding pipeline" (line 148)
- `REMINDER-HISTORY` — defined under "Operator onboarding pipeline" (line 156)
- `RETIRE-OLD-INQUIRY` — defined under "Operator onboarding pipeline" (line 158)
- `SETUP-ANSWERS` — defined under "Operator onboarding pipeline" (line 165)
- `SETUP-COUNTERS-FORMS` — defined under "Operator onboarding pipeline" (line 147)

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

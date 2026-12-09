---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/onboarding", "/dashboard/setup", "/dashboard/sign"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Onboarding

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/onboarding-mockup.html`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/onboarding` | `src/app/dashboard/onboarding/page.tsx` | operator (NONE FOUND) |  |
| `/dashboard/setup` | `src/app/dashboard/setup/page.tsx` | operator (middleware) |  |
| `/dashboard/sign` | `src/app/dashboard/sign/page.tsx` | operator (middleware) |  |

## Source files

- `src/app/dashboard/onboarding/page.tsx` (243 lines)
- `src/app/dashboard/setup/page.tsx` (12 lines)
- `src/app/dashboard/sign/page.tsx` (26 lines)
- `src/components/dashboard/CardReaderCard.tsx` (91 lines)
- `src/components/dashboard/CourseLayoutTab.tsx` (499 lines)
- `src/components/dashboard/ImageUpload.tsx` (63 lines)
- `src/components/dashboard/LastMinuteDeals.tsx` (78 lines)
- `src/components/dashboard/LoadError.tsx` (16 lines)
- `src/components/dashboard/PageSkeletons.tsx` (453 lines)
- `src/components/dashboard/SlidingTabs.tsx` (47 lines)
- `src/components/dashboard/StaffNotice.tsx` (30 lines)
- `src/components/dashboard/onboarding/PageReviewStep.tsx` (257 lines)
- `src/components/dashboard/schedule/BookableRounds.tsx` (196 lines)
- `src/components/dashboard/schedule/ClosedDays.tsx` (139 lines)
- `src/components/dashboard/schedule/DemandLocked.tsx` (79 lines)
- `src/components/dashboard/schedule/HoursPrices.tsx` (331 lines)
- `src/components/dashboard/schedule/Promotions.tsx` (168 lines)
- `src/components/dashboard/schedule/ScheduleEditor.tsx` (340 lines)
- `src/components/dashboard/schedule/ui.tsx` (132 lines)
- `src/components/dashboard/settings/BookingArea.tsx` (149 lines)
- `src/components/dashboard/settings/BookingLookSetting.tsx` (114 lines)
- `src/components/dashboard/settings/BookingPagePreview.tsx` (110 lines)
- `src/components/dashboard/settings/BookingPageSetup.tsx` (67 lines)
- `src/components/dashboard/settings/CourseArea.tsx` (313 lines)
- `src/components/dashboard/settings/RangeBuckets.tsx` (98 lines)
- `src/components/dashboard/setup/BasicsPage.tsx` (165 lines)
- `src/components/dashboard/setup/CancelPage.tsx` (145 lines)
- `src/components/dashboard/setup/CounterPages.tsx` (25 lines)
- `src/components/dashboard/setup/CounterParts.tsx` (34 lines)
- `src/components/dashboard/setup/CountersPage.tsx` (207 lines)
- `src/components/dashboard/setup/CoursePages.tsx` (52 lines)
- `src/components/dashboard/setup/DevicesPage.tsx` (124 lines)
- `src/components/dashboard/setup/HolesRows.tsx` (184 lines)
- `src/components/dashboard/setup/OtherPages.tsx` (146 lines)
- `src/components/dashboard/setup/PinsPage.tsx` (128 lines)
- `src/components/dashboard/setup/RangeRows.tsx` (121 lines)
- `src/components/dashboard/setup/ReaderPage.tsx` (167 lines)
- `src/components/dashboard/setup/SetupFrame.tsx` (267 lines)
- `src/components/dashboard/setup/SetupRail.tsx` (109 lines)
- `src/components/dashboard/setup/SetupRows.tsx` (139 lines)
- `src/components/dashboard/setup/SetupSwitch.tsx` (13 lines)
- `src/components/dashboard/setup/setup-pages.ts` (169 lines)
- `src/components/dashboard/team/InvitePopup.tsx` (109 lines)
- `src/components/dashboard/team/RolePopup.tsx` (113 lines)
- `src/components/dashboard/team/shared.tsx` (242 lines)
- `src/components/dashboard/upload-core.ts` (65 lines)
- `src/components/dashboard/upload.tsx` (18 lines)
- `src/components/golfer/CourseFrame.tsx` (158 lines)
- `src/components/golfer/look.ts` (142 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/approve-page` | POST | operator · file | `src/app/api/operator/approve-page/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/operator/blackouts` | DELETE, GET, POST | operator · file | `src/app/api/operator/blackouts/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/card-readers` | DELETE, GET, POST | operator · file | `src/app/api/operator/card-readers/route.ts` | [[Money]] [[Sign-in]] |
| `/api/operator/course-products` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/course-products/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/course-shape` | POST | operator · file | `src/app/api/operator/course-shape/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/courses` | GET, PATCH | operator · file | `src/app/api/operator/courses/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/demand-pricing` | GET, PATCH, POST | operator · file | `src/app/api/operator/demand-pricing/route.ts` | [[Booking engine]] [[Schema]] [[Sign-in]] |
| `/api/operator/last-minute` | GET, PATCH | operator · file | `src/app/api/operator/last-minute/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/operator/nines` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/nines/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/onboarding-complete` | POST | operator · NONE FOUND | `src/app/api/operator/onboarding-complete/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/operator/page-review` | GET | operator · file | `src/app/api/operator/page-review/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/photos/[id]` | DELETE | operator · file | `src/app/api/operator/photos/[id]/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/photos` | GET, POST | operator · file | `src/app/api/operator/photos/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/operator/preview-link` | GET | operator · file | `src/app/api/operator/preview-link/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/operator/profile` | GET, PATCH | operator · file | `src/app/api/operator/profile/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/promo-codes` | GET, PATCH, POST | operator · file | `src/app/api/operator/promo-codes/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/range-buckets` | GET, PATCH, POST | operator · file | `src/app/api/operator/range-buckets/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/reader-order` | POST | operator · file | `src/app/api/operator/reader-order/route.ts` | [[Money]] [[Sign-in]] |
| `/api/operator/request-changes` | POST | operator · file | `src/app/api/operator/request-changes/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/round-rules` | PUT | operator · file | `src/app/api/operator/round-rules/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/schedule/preview` | POST | operator · file | `src/app/api/operator/schedule/preview/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/operator/schedule` | DELETE, GET, PATCH, POST, PUT | operator · file | `src/app/api/operator/schedule/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/operator/settings/booking-look` | PATCH | operator · file | `src/app/api/operator/settings/booking-look/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/operator/settings` | GET, PATCH | operator · file | `src/app/api/operator/settings/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/setup` | GET, POST | operator · file | `src/app/api/operator/setup/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/sign` | GET, POST | operator · file | `src/app/api/operator/sign/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/staff/invite/preview` | GET | operator · NONE FOUND | `src/app/api/operator/staff/invite/preview/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/staff/invite` | POST | operator · NONE FOUND | `src/app/api/operator/staff/invite/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/stripe/connect` | GET | operator · file | `src/app/api/operator/stripe/connect/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/stripe/statement-name` | GET, PATCH | operator · file | `src/app/api/operator/stripe/statement-name/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/team/roles` | DELETE, PATCH, POST | operator · NONE FOUND | `src/app/api/operator/team/roles/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/team` | GET | operator · NONE FOUND | `src/app/api/operator/team/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/tee-sets` | DELETE, GET, PATCH, POST, PUT | operator · file | `src/app/api/operator/tee-sets/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/upload` | DELETE, POST | operator · file | `src/app/api/operator/upload/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-gate.ts`, `agreement-required.ts`, `agreement-sign.ts`, `agreements.ts`, `approval-state.ts`, `change-requests.ts`, `course-golive.ts`, `course-identity-db.ts`, `course-identity.ts`, `course-plan.ts`, `course-rounds.ts`, `course-shape-setup.ts`, `course-shape.ts`, `course-wire.ts`, `dashboard-fetch.ts`, `facilities.ts`, `format.ts`, `image-resize.ts`, `onboarding-switch.ts`, `page-review.ts`, `settings-validation.ts`, `setup-counters.ts`, `setup-landing.ts`, `setup-owner.ts`, `setup-steps.ts`, `shop.ts`, `submit-change-request.ts`, `team.ts`, `use-dashboard-access.ts`
- [[Money]]: `cancel-policy.ts`, `card-reader.ts`, `promo-codes.ts`, `reader-catalog.ts`, `reader-orders.ts`, `reader-switch.ts`, `setup-stripe-step.ts`, `statement-name-sync.ts`, `stripe-return.ts`, `stripe.ts`
- [[Sign-in]]: `actor.ts`, `preview-token.ts`, `rate-limit.ts`, `session.ts`, `staff-permissions.ts`, `team-access.ts`, `team-route.ts`
- [[Booking engine]]: `blackouts.ts`, `booking-look-save.ts`, `booking-look.ts`, `booking-rules.ts`, `course-time.ts`, `demand-pricing.ts`, `range-buckets.ts`, `schedule-conflict.ts`, `schedule-preview.ts`, `schedule-service.ts`, `starter-sheet.ts`, `tee-colour.ts`, `tee-sheet-engine.ts`, `window-generation.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `contact.ts`, `email.ts`
- [[Caddie]]: `birdie/ask.ts`

## Data its API routes write

[[Schema]]: `Course`, `CourseOperator`, `CoursePhoto`, `CourseProduct`, `CourseProductTeeSet`, `DemandPrice`, `InquiryStatusEvent`, `Nine`, `PromoCode`, `TeeSet`, `TeeSetNine`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `AMENITIES-2` — defined under "Operator onboarding pipeline" (line 164)
- `BOOKING-LOOK-1` — defined under "Postgres on 5499" (line 771)
- `CARD-1` — defined under "Payment flow" (line 21)
- `COUNTER-PINS` — defined under "Operator onboarding pipeline" (line 146)
- `COURSE-IDENTITY` — defined under "Operator onboarding pipeline" (line 159)
- `FOCUS-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `ONE-COLOUR` — defined under "Postgres on 5499" (line 772)
- `POS-3` — defined under "Operator onboarding pipeline" (line 148)
- `POS-7` — mentioned under "Design system — ONE look for every page" (line 444)
- `PWA-INSTALL` — defined under "PWA-INSTALL — the dashboard and admin are installable web apps" (line 379)
- `RANGE-1` — defined under "Payment flow" (line 31)
- `READER-1` — defined under "Operator onboarding pipeline" (line 148)
- `SAVE-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `SETUP-COUNTERS-FORMS` — defined under "Operator onboarding pipeline" (line 147)
- `SETUP-ORDER` — defined under "Operator onboarding pipeline" (line 162)
- `SP-A` — defined under "Staff permissions" (line 285)
- `STATEMENT-NAME` — defined under "Payment flow" (line 32)
- `TIME-PRICE-ROUNDS` — defined under "Postgres on 5499" (line 790)
- `UI-KIT-4` — defined under "Postgres on 5499" (line 786)

## Who does the work

- **Plans and splits the work:** [[dashboard-lead]] (Opus), from `lanes/dashboard.md`. Shared code below goes to [[Build]].
- **Lookups:** [[scout]] (Haiku). **Checks before review:** [[check-runner]] (Haiku).
- **Mechanical UI edits from an exact plan:** [[builder]] (Sonnet), on files that send no write (POST/PATCH/PUT/DELETE) to an API route unless the plan clears it.
- **Review before push:** [[light-reviewer]] (Sonnet) for UI, copy or tests; [[final-reviewer]] (Fable) if the diff touches any API route or lib listed here.
- **Audits:** [[design-auditor]], [[admin-ux-auditor]] (no silent failures); [[spec-conformance]] against the approved mockup.
- **Rules:** [[Reviewers]] · [[Design system]] (both looks, LIGHT-PARITY).

## Notes

<!-- hand -->
_Hand-written notes for this page go here; the generator keeps them._
<!-- /hand -->

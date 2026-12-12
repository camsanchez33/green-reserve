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

- `src/app/dashboard/onboarding/page.tsx`
- `src/app/dashboard/setup/page.tsx`
- `src/app/dashboard/sign/page.tsx`
- `src/components/dashboard/CardReaderCard.tsx`
- `src/components/dashboard/CourseLayoutTab.tsx`
- `src/components/dashboard/ImageUpload.tsx`
- `src/components/dashboard/LastMinuteDeals.tsx`
- `src/components/dashboard/LoadError.tsx`
- `src/components/dashboard/PageSkeletons.tsx`
- `src/components/dashboard/SlidingTabs.tsx`
- `src/components/dashboard/StaffNotice.tsx`
- `src/components/dashboard/onboarding/PageReviewStep.tsx`
- `src/components/dashboard/schedule/BookableRounds.tsx`
- `src/components/dashboard/schedule/ClosedDays.tsx`
- `src/components/dashboard/schedule/DemandLocked.tsx`
- `src/components/dashboard/schedule/HoursPrices.tsx`
- `src/components/dashboard/schedule/Promotions.tsx`
- `src/components/dashboard/schedule/ScheduleEditor.tsx`
- `src/components/dashboard/schedule/ui.tsx`
- `src/components/dashboard/settings/BookingArea.tsx`
- `src/components/dashboard/settings/BookingLookSetting.tsx`
- `src/components/dashboard/settings/BookingPagePreview.tsx`
- `src/components/dashboard/settings/BookingPageSetup.tsx`
- `src/components/dashboard/settings/CourseArea.tsx`
- `src/components/dashboard/settings/RangeBuckets.tsx`
- `src/components/dashboard/setup/BasicsPage.tsx`
- `src/components/dashboard/setup/CancelPage.tsx`
- `src/components/dashboard/setup/CounterPages.tsx`
- `src/components/dashboard/setup/CounterParts.tsx`
- `src/components/dashboard/setup/CountersPage.tsx`
- `src/components/dashboard/setup/CoursePages.tsx`
- `src/components/dashboard/setup/DevicesPage.tsx`
- `src/components/dashboard/setup/HolesRows.tsx`
- `src/components/dashboard/setup/OtherPages.tsx`
- `src/components/dashboard/setup/PinsPage.tsx`
- `src/components/dashboard/setup/RangeRows.tsx`
- `src/components/dashboard/setup/ReaderPage.tsx`
- `src/components/dashboard/setup/SetupFrame.tsx`
- `src/components/dashboard/setup/SetupRail.tsx`
- `src/components/dashboard/setup/SetupRows.tsx`
- `src/components/dashboard/setup/SetupSwitch.tsx`
- `src/components/dashboard/setup/setup-pages.ts`
- `src/components/dashboard/team/InvitePopup.tsx`
- `src/components/dashboard/team/RolePopup.tsx`
- `src/components/dashboard/team/shared.tsx`
- `src/components/dashboard/upload-core.ts`
- `src/components/dashboard/upload.tsx`
- `src/components/golfer/CourseFrame.tsx`
- `src/components/golfer/look.ts`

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

- `AMENITIES-2` — defined under "Operator onboarding pipeline"
- `BOOKING-LOOK-1` — defined under "Postgres on 5499"
- `CARD-1` — defined under "Payment flow"
- `COUNTER-MODE` — defined under "Postgres on 5499"
- `COUNTER-PINS` — defined under "Operator onboarding pipeline"
- `COURSE-IDENTITY` — defined under "Operator onboarding pipeline"
- `FOCUS-1` — mentioned under "Design system — ONE look for every page"
- `ONE-COLOUR` — defined under "Postgres on 5499"
- `POS-3` — defined under "Operator onboarding pipeline"
- `POS-7` — mentioned under "Design system — ONE look for every page"
- `PWA-INSTALL` — defined under "PWA-INSTALL — the dashboard and admin are installable web apps"
- `RANGE-1` — defined under "Payment flow"
- `READER-1` — defined under "Operator onboarding pipeline"
- `READER-LEND` — defined under "Operator onboarding pipeline"
- `SAVE-1` — mentioned under "Design system — ONE look for every page"
- `SETUP-COUNTERS-FORMS` — defined under "Operator onboarding pipeline"
- `SETUP-ORDER` — defined under "Operator onboarding pipeline"
- `SP-A` — defined under "Staff permissions"
- `STATEMENT-NAME` — defined under "Payment flow"
- `TIME-PRICE-ROUNDS` — defined under "Postgres on 5499"
- `UI-KIT-4` — defined under "Postgres on 5499"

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
- 2026-12-12 (dashboard-lead): Rates and tee times in setup now draws the approved mockup (`lanes/dashboard/setup-rates-mockup.html`): ScheduleEditor's setup mode renders cards (Your tee sheet, What golfers can book, Weekdays, Weekends, More prices, Closed days) instead of tabs; same plan and saves.
<!-- /hand -->

---
type: tab
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
parent: Dashboard Settings
tags: ["leg/dashboard", "tab"]
generated: true
---
# Settings — Course

Leg: [[Dashboard]] · Part of: [[Dashboard Settings|Settings]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md`

## Source files

- `src/components/dashboard/CourseLayoutTab.tsx` (499 lines)
- `src/components/dashboard/ImageUpload.tsx` (63 lines)
- `src/components/dashboard/settings/BookingLookSetting.tsx` (114 lines)
- `src/components/dashboard/settings/BookingPagePreview.tsx` (110 lines)
- `src/components/dashboard/settings/BookingPageSetup.tsx` (67 lines)
- `src/components/dashboard/settings/CourseArea.tsx` (313 lines)
- `src/components/dashboard/settings/RangeBuckets.tsx` (98 lines)
- `src/components/dashboard/setup/SetupSwitch.tsx` (13 lines)
- `src/components/dashboard/upload-core.ts` (65 lines)
- `src/components/dashboard/upload.tsx` (18 lines)
- `src/components/golfer/CourseFrame.tsx` (158 lines)
- `src/components/golfer/look.ts` (142 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/course-products` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/course-products/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/course-shape` | POST | operator · file | `src/app/api/operator/course-shape/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/nines` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/nines/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/photos/[id]` | DELETE | operator · file | `src/app/api/operator/photos/[id]/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/photos` | GET, POST | operator · file | `src/app/api/operator/photos/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/operator/range-buckets` | GET, PATCH, POST | operator · file | `src/app/api/operator/range-buckets/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/settings/booking-look` | PATCH | operator · file | `src/app/api/operator/settings/booking-look/route.ts` | [[Booking engine]] [[Build]] [[Sign-in]] |
| `/api/operator/tee-sets` | DELETE, GET, PATCH, POST, PUT | operator · file | `src/app/api/operator/tee-sets/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/upload` | DELETE, POST | operator · file | `src/app/api/operator/upload/route.ts` | [[Build]] [[Email & SMS]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `course-identity.ts`, `course-rounds.ts`, `course-shape-setup.ts`, `course-shape.ts`, `dashboard-fetch.ts`, `facilities.ts`, `image-resize.ts`, `shop.ts`
- [[Money]]: `cancel-policy.ts`
- [[Sign-in]]: `actor.ts`, `session.ts`
- [[Booking engine]]: `booking-look-save.ts`, `booking-look.ts`, `course-time.ts`, `range-buckets.ts`, `schedule-conflict.ts`, `tee-colour.ts`, `tee-sheet-engine.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `contact.ts`
- [[Caddie]]: `birdie/ask.ts`

## Data its API routes write

[[Schema]]: `Course`, `CoursePhoto`, `CourseProduct`, `CourseProductTeeSet`, `Nine`, `TeeSet`, `TeeSetNine`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `AMENITIES-2` — defined under "Operator onboarding pipeline" (line 164)
- `BOOKING-LOOK-1` — defined under "Postgres on 5499" (line 771)
- `COURSE-IDENTITY` — defined under "Operator onboarding pipeline" (line 159)
- `FOCUS-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `ONE-COLOUR` — defined under "Postgres on 5499" (line 772)
- `RANGE-1` — defined under "Payment flow" (line 31)
- `SAVE-1` — mentioned under "Design system — ONE look for every page" (line 464)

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

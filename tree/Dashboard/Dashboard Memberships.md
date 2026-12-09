---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/members"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Memberships

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/members-mockup.html`

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/members` | `src/app/dashboard/members/page.tsx` | operator (middleware) |  |

## Source files

- `src/app/dashboard/members/page.tsx`
- `src/components/dashboard/AccountPicker.tsx`
- `src/components/dashboard/ChangeAccount.tsx`
- `src/components/dashboard/LoadError.tsx`
- `src/components/dashboard/MemberAccount.tsx`
- `src/components/dashboard/MemberJoin.tsx`
- `src/components/dashboard/PageSkeletons.tsx`
- `src/components/dashboard/StaffNotice.tsx`
- `src/components/dashboard/members/AddMember.tsx`
- `src/components/dashboard/members/DuesPay.tsx`
- `src/components/dashboard/members/ImportMembers.tsx`
- `src/components/dashboard/members/MemberCard.tsx`
- `src/components/dashboard/members/MembershipSetup.tsx`
- `src/components/dashboard/members/PricingCard.tsx`
- `src/components/dashboard/members/ResidentsCard.tsx`
- `src/components/dashboard/members/shared.tsx`
- `src/components/dashboard/settings/BookingArea.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/member-accounts` | GET, POST | operator · file | `src/app/api/operator/member-accounts/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/members/import` | POST | operator · file | `src/app/api/operator/members/import/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/members/pay` | GET, PATCH, POST | operator · file | `src/app/api/operator/members/pay/route.ts` | [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/members/remind-overdue` | POST | operator · file | `src/app/api/operator/members/remind-overdue/route.ts` | [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/members` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/members/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/residents` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/residents/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/settings` | GET, PATCH | operator · file | `src/app/api/operator/settings/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/tiers` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/tiers/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `course-group.ts`, `course-identity-db.ts`, `course-identity.ts`, `course-wire.ts`, `dashboard-fetch.ts`, `facilities.ts`, `format.ts`, `like-exact.ts`, `member-account.ts`, `member-csv.ts`, `member-end-date.ts`, `member-import.ts`, `member-number.ts`, `member-stats.ts`, `membership-renewal.ts`, `private-blob.ts`, `settings-validation.ts`, `use-dashboard-access.ts`
- [[Money]]: `cancel-policy.ts`, `card-reader.ts`, `dues-payment.ts`, `dues-reader.ts`, `dues-year.ts`, `member-statements.ts`, `membership-autorenew.ts`, `membership-dues.ts`, `membership-pay-link.ts`, `money.ts`, `register-drawer.ts`, `register-open.ts`, `statement-name-sync.ts`
- [[Sign-in]]: `actor.ts`, `rate-limit.ts`, `session.ts`, `staff-permissions.ts`
- [[Booking engine]]: `booking-look.ts`, `course-time.ts`, `pricing-switch.ts`, `residents.ts`, `starter-sheet.ts`, `tier-price-list.ts`, `tier-rates.ts`, `tier-wire.ts`, `window-generation.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`, `member-welcome.ts`

## Data its API routes write

[[Schema]]: `CourseMembership`, `CourseOperator`, `CourseResident`, `MembershipTier`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `COUNTER-MODE` — defined under "Postgres on 5499"
- `COUNTER-STAFF-PERMS` — defined under "Postgres on 5499"
- `DASH-C` — defined under "Staff-page type scale"
- `FOCUS-1` — mentioned under "Design system — ONE look for every page"
- `GOLFER-SIGNIN-RETIRED` — defined under "Golfer sign-in retired"
- `GRP-1` — defined under "Key models"
- `RES-1` — defined under "Payment flow"
- `SAVE-1` — mentioned under "Design system — ONE look for every page"
- `SP-A` — defined under "Staff permissions"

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

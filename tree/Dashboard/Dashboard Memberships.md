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

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/members` | `src/app/dashboard/members/page.tsx` | operator (middleware) |  |

## Source files

- `src/app/dashboard/members/page.tsx` (284 lines)
- `src/components/dashboard/AccountPicker.tsx` (55 lines)
- `src/components/dashboard/ChangeAccount.tsx` (33 lines)
- `src/components/dashboard/LoadError.tsx` (16 lines)
- `src/components/dashboard/MemberAccount.tsx` (134 lines)
- `src/components/dashboard/MemberJoin.tsx` (89 lines)
- `src/components/dashboard/PageSkeletons.tsx` (453 lines)
- `src/components/dashboard/StaffNotice.tsx` (30 lines)
- `src/components/dashboard/members/AddMember.tsx` (48 lines)
- `src/components/dashboard/members/ImportMembers.tsx` (124 lines)
- `src/components/dashboard/members/MemberCard.tsx` (171 lines)
- `src/components/dashboard/members/MembershipSetup.tsx` (141 lines)
- `src/components/dashboard/members/PricingCard.tsx` (92 lines)
- `src/components/dashboard/members/ResidentsCard.tsx` (177 lines)
- `src/components/dashboard/members/shared.tsx` (171 lines)
- `src/components/dashboard/settings/BookingArea.tsx` (149 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/member-accounts` | GET, POST | operator · file | `src/app/api/operator/member-accounts/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/members/import` | POST | operator · file | `src/app/api/operator/members/import/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/members/remind-overdue` | POST | operator · file | `src/app/api/operator/members/remind-overdue/route.ts` | [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/members` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/members/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/residents` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/residents/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/settings` | GET, PATCH | operator · file | `src/app/api/operator/settings/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/tiers` | DELETE, GET, PATCH, POST | operator · file | `src/app/api/operator/tiers/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `course-group.ts`, `course-identity-db.ts`, `course-identity.ts`, `course-wire.ts`, `dashboard-fetch.ts`, `facilities.ts`, `format.ts`, `like-exact.ts`, `member-account.ts`, `member-csv.ts`, `member-end-date.ts`, `member-import.ts`, `member-number.ts`, `member-stats.ts`, `private-blob.ts`, `settings-validation.ts`, `use-dashboard-access.ts`
- [[Money]]: `cancel-policy.ts`, `dues-reader.ts`, `dues-year.ts`, `member-statements.ts`, `membership-autorenew.ts`, `membership-dues.ts`, `membership-pay-link.ts`, `money.ts`, `register-open.ts`, `statement-name-sync.ts`
- [[Sign-in]]: `actor.ts`, `rate-limit.ts`, `session.ts`, `staff-permissions.ts`
- [[Booking engine]]: `booking-look.ts`, `course-time.ts`, `pricing-switch.ts`, `residents.ts`, `starter-sheet.ts`, `tier-price-list.ts`, `tier-rates.ts`, `tier-wire.ts`, `window-generation.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`, `member-welcome.ts`

## Data its API routes write

[[Schema]]: `CourseMembership`, `CourseOperator`, `CourseResident`, `MembershipTier`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `COUNTER-STAFF-PERMS` — defined under "Postgres on 5499" (line 794)
- `DASH-C` — defined under "Staff-page type scale" (line 481)
- `FOCUS-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `GOLFER-SIGNIN-RETIRED` — defined under "Golfer sign-in retired" (line 92)
- `GRP-1` — defined under "Key models" (line 203)
- `RES-1` — defined under "Payment flow" (line 26)
- `SAVE-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `SP-A` — defined under "Staff permissions" (line 285)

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

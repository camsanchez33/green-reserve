---
type: page
leg: Dashboard
lane: dashboard
owner: dashboard-lead
model: opus
routes: ["/dashboard/events", "/dashboard/outings", "/dashboard/tournaments"]
tags: ["page", "leg/dashboard"]
generated: true
---
# Events

Leg: [[Dashboard]] · Lead: [[dashboard-lead]] · Rules: `lanes/dashboard.md` · Mockup: `lanes/dashboard/events-mockup.html`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/dashboard/events` | `src/app/dashboard/events/page.tsx` | operator (middleware) |  |
| `/dashboard/outings` | `src/app/dashboard/outings/page.tsx` | operator (middleware) | redirects to `/dashboard/events` |
| `/dashboard/tournaments` | `src/app/dashboard/tournaments/page.tsx` | operator (middleware) | redirects to `/dashboard/events` |

## Source files

- `src/app/dashboard/events/page.tsx`
- `src/app/dashboard/outings/page.tsx`
- `src/app/dashboard/tournaments/page.tsx`
- `src/components/dashboard/LoadError.tsx`
- `src/components/dashboard/PageSkeletons.tsx`
- `src/components/dashboard/SlidingTabs.tsx`
- `src/components/dashboard/SmsConsentAsk.tsx`
- `src/components/dashboard/StaffNotice.tsx`
- `src/components/dashboard/events/EventDay.tsx`
- `src/components/dashboard/events/EventDetail.tsx`
- `src/components/dashboard/events/EventMoney.tsx`
- `src/components/dashboard/events/EventPlayers.tsx`
- `src/components/dashboard/events/EventSetup.tsx`
- `src/components/dashboard/events/EventSignup.tsx`
- `src/components/dashboard/events/EventsList.tsx`
- `src/components/dashboard/events/ui.tsx`
- `src/components/dashboard/schedule/ui.tsx`

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/operator/events/[id]/payments` | POST | operator · file | `src/app/api/operator/events/[id]/payments/route.ts` | [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/events/[id]` | GET, PATCH | operator · file | `src/app/api/operator/events/[id]/route.ts` | [[Booking engine]] [[Build]] [[Email & SMS]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/events` | GET, POST | operator · file | `src/app/api/operator/events/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `agreement-required.ts`, `course-events.ts`, `dashboard-fetch.ts`, `event-command.ts`, `event-lists.ts`, `event-organizer.ts`, `event-players-pay.ts`, `event-shared.ts`, `event-signup.ts`, `event-terms.ts`, `event-weekend-rate.ts`, `format.ts`, `short-links.ts`, `use-dashboard-access.ts`
- [[Money]]: `booking-fees.ts`, `event-hold.ts`, `event-payments.ts`, `register-drawer.ts`
- [[Sign-in]]: `actor.ts`, `golfer-otp.ts`, `rate-limit.ts`, `session.ts`, `staff-permissions.ts`
- [[Booking engine]]: `course-time.ts`
- [[Schema]]: `prisma.ts`
- [[Email & SMS]]: `email.ts`, `sms-consent-copy.ts`, `sms-consent.ts`, `sms-copy.ts`, `twilio.ts`

## Data its API routes write

[[Schema]]: `CourseEvent`, `CourseEventPlayer`, `CourseEventTask`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `CASH-OFF-WORDS` — mentioned under "Cam's answers 2026-12-11"
- `EVENTS-1` — defined under "Events command center"
- `EVENTS-2` — defined under "Events command center"
- `FOCUS-1` — mentioned under "Design system — ONE look for every page"
- `POS-7` — mentioned under "Design system — ONE look for every page"
- `SAVE-1` — mentioned under "Design system — ONE look for every page"
- `SMS-1` — defined under "Booking status flow"
- `SP-A` — defined under "Staff permissions"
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
- 2026-12-11: Event setup rebuilt to the approved simpler setup (lanes/dashboard.md item 11): five steps (What it is, Tee sheet, Payments, Players, Terms), live hold from the server, terms from describeEventTerms(), and a done view with the links made. Change details runs the same steps without Players.
<!-- /hand -->

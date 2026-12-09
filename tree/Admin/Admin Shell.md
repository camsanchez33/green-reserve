---
type: page
leg: Admin
lane: admin
owner: admin-lead
model: opus
routes: ["/admin/* (layout)"]
tags: ["page", "leg/admin"]
generated: true
---
# Shell

Leg: [[Admin]] · Lead: [[admin-lead]] · Rules: `lanes/admin.md`

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/* (layout)` | `src/app/admin/layout.tsx` | — | layout: wraps every page under it |

## Source files

- `src/app/admin/layout.tsx` (90 lines)
- `src/components/AnnouncementBanner.tsx` (59 lines)
- `src/components/OpenSplash.tsx` (102 lines)
- `src/components/OperatorSidebar.tsx` (546 lines)
- `src/components/admin/AdminSidebar.tsx` (341 lines)
- `src/components/admin/CommandPalette.tsx` (340 lines)
- `src/components/admin/ReasonDialog.tsx` (48 lines)
- `src/components/admin/StepUpDialog.tsx` (105 lines)
- `src/components/admin/admin-theme.ts` (6 lines)
- `src/components/birdie/BirdieWidget.tsx` (279 lines)
- `src/components/birdie/ConfirmCard.tsx` (122 lines)
- `src/components/caddie/CaddieIcon.tsx` (14 lines)
- `src/components/caddie/CaddieWidget.tsx` (414 lines)
- `src/components/caddie/card-outcomes.ts` (99 lines)
- `src/components/caddie/reply-format.ts` (119 lines)
- `src/components/dashboard/AgreementNotice.tsx` (80 lines)
- `src/components/dashboard/DeviceNameStep.tsx` (58 lines)
- `src/components/dashboard/OpenRegister.tsx` (162 lines)
- `src/components/dashboard/OperatorSearch.tsx` (115 lines)
- `src/components/dashboard/SignAgreements.tsx` (214 lines)
- `src/components/dashboard/ThemeSwitch.tsx` (22 lines)
- `src/components/dashboard/Toast.tsx` (66 lines)
- `src/components/dashboard/counter/CounterOpenGate.tsx` (34 lines)
- `src/components/dashboard/settings/ui.tsx` (222 lines)
- `src/components/dashboard/shared-reads.ts` (37 lines)
- `src/components/dashboard/shell-context.ts` (45 lines)
- `src/components/dashboard/shell-paths.ts` (35 lines)
- `src/components/open-splash-art.ts` (15 lines)
- `src/components/open-splash-paths.ts` (21 lines)
- `src/components/pwa/InstallApp.tsx` (13 lines)
- `src/components/pwa/PwaRegister.tsx` (62 lines)
- `src/components/pwa/install-store.ts` (79 lines)

## API routes it calls

| Route | Methods | Who | Source | Shared systems behind it |
|---|---|---|---|---|
| `/api/admin/ask` | POST | admin · file | `src/app/api/admin/ask/route.ts` | [[Build]] [[Caddie]] [[Sign-in]] |
| `/api/admin/logout` | POST | admin · entry | `src/app/api/admin/logout/route.ts` | [[Sign-in]] |
| `/api/admin/nav-badges` | GET | admin · file | `src/app/api/admin/nav-badges/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/admin/search` | GET | admin · file | `src/app/api/admin/search/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/auth/logout` | POST | public · entry | `src/app/api/auth/logout/route.ts` | — |
| `/api/birdie/chat` | GET, POST, PUT | operator · file | `src/app/api/birdie/chat/route.ts` | [[Booking engine]] [[Caddie]] [[Sign-in]] |
| `/api/cam/step-up` | GET, POST | admin · file | `src/app/api/cam/step-up/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/counter/activity` | POST | public · public | `src/app/api/counter/activity/route.ts` | [[Sign-in]] |
| `/api/counter/lock` | POST | public · public | `src/app/api/counter/lock/route.ts` | [[Sign-in]] |
| `/api/counter/pad` | GET | public · public | `src/app/api/counter/pad/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/active-course` | POST | operator · NONE FOUND | `src/app/api/operator/active-course/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/operator/announcements/dismiss` | POST | operator · file | `src/app/api/operator/announcements/dismiss/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/announcements` | GET | operator · file | `src/app/api/operator/announcements/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/caddie/accept` | POST | operator · NONE FOUND | `src/app/api/operator/caddie/accept/route.ts` | [[Caddie]] |
| `/api/operator/caddie` | DELETE, GET, POST | operator · NONE FOUND for POST/DELETE | `src/app/api/operator/caddie/route.ts` | [[Caddie]] [[Sign-in]] |
| `/api/operator/caddie/turn` | GET, POST | operator · NONE FOUND | `src/app/api/operator/caddie/turn/route.ts` | [[Caddie]] [[Sign-in]] |
| `/api/operator/courses` | GET, PATCH | operator · file | `src/app/api/operator/courses/route.ts` | [[Booking engine]] [[Build]] [[Schema]] [[Sign-in]] |
| `/api/operator/devices/current` | GET, POST | operator · file | `src/app/api/operator/devices/current/route.ts` | [[Sign-in]] |
| `/api/operator/messages` | GET, PATCH, POST | operator · file | `src/app/api/operator/messages/route.ts` | [[Email & SMS]] [[Schema]] [[Sign-in]] |
| `/api/operator/my-courses` | GET | operator · file | `src/app/api/operator/my-courses/route.ts` | [[Schema]] [[Sign-in]] |
| `/api/operator/register-open` | GET, POST | operator · file | `src/app/api/operator/register-open/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/search` | GET | operator · file | `src/app/api/operator/search/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/settings` | GET, PATCH | operator · file | `src/app/api/operator/settings/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/sign` | GET, POST | operator · file | `src/app/api/operator/sign/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-day.ts`, `admin-palette-pages.ts`, `admin-today.ts`, `agreement-gate.ts`, `agreement-required.ts`, `agreement-sign.ts`, `agreements.ts`, `announcement-audience.ts`, `approval-state.ts`, `change-requests.ts`, `course-identity-db.ts`, `course-identity.ts`, `course-wire.ts`, `dashboard-fetch.ts`, `dashboard-visits.ts`, `facilities.ts`, `like-exact.ts`, `op-theme.ts`, `operator-search.ts`, `problems.ts`, `pwa-shared.ts`, `pwa-splash.ts`, `pwa.ts`, `settings-validation.ts`, `staff-fonts.ts`, `support-chats.ts`, `unsaved-guard.ts`, `use-dashboard-access.ts`
- [[Money]]: `counter-register.ts`, `money-problems.ts`, `register-open.ts`, `statement-name-sync.ts`
- [[Sign-in]]: `actor.ts`, `admin-areas.ts`, `admin-roles.ts`, `admin-session-context.tsx`, `admin-session.ts`, `counter-device.ts`, `counter-session.ts`, `operator-device.ts`, `owner-door.ts`, `owner-passkey.ts`, `owner-session.ts`, `owner-totp.ts`, `rate-limit.ts`, `security-events.ts`, `session.ts`, `staff-permissions.ts`, `step-up-client.ts`
- [[Booking engine]]: `booking-look.ts`, `booking-ref.ts`, `course-time.ts`, `window-generation.ts`
- [[Schema]]: `prisma.ts`, `real-courses.ts`
- [[Email & SMS]]: `contact.ts`, `email.ts`
- [[Caddie]]: `admin-ask-links.ts`, `admin-ask.ts`, `assistant/brief.ts`, `assistant/prompt.ts`, `assistant/switches.ts`, `birdie/access.ts`, `birdie/ask.ts`, `birdie/guardrails.ts`, `birdie/knowledge-operator.ts`, `birdie/proposal-types.ts`, `birdie/proposals.ts`, `birdie/tools.ts`, `caddie-accept.ts`, `caddie-links.ts`, `caddie-login.ts`, `caddie-tools.ts`, `caddie-words.ts`, `caddie.ts`

## Data its API routes write

[[Schema]]: `AdminUser`, `AnnouncementDismissal`, `Course`, `CourseOperator`, `Message`, `MessageThread`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ACT-2` — mentioned under "Rules" (line 497)
- `ADMIN-C` — defined under "Staff-page type scale" (line 484)
- `ADMIN-REDO` — defined under "Staff-page type scale" (line 483)
- `AW-11` — defined under "Admin areas" (line 291)
- `CADDIE-ACCEPT` — defined under "Security" (line 395)
- `CADDIE-CLEAN` — defined under "Security" (line 394)
- `CASH-OFF-REGISTER` — defined under "Postgres on 5499" (line 798)
- `CHARCOAL-1` — mentioned under "Design system — ONE look for every page" (line 440)
- `CLUB-3` — mentioned under "Staff-page type scale" (line 481)
- `COUNTER-MODE` — defined under "Postgres on 5499" (line 791)
- `DASH-C` — defined under "Staff-page type scale" (line 481)
- `DASH-D` — defined under "Design system — ONE look for every page" (line 438)
- `DEVICE-NAMES` — defined under "Session policy" (line 315)
- `DRAWER-1` — defined under "Payment flow" (line 28)
- `DUPLICATE-GUARD` — mentioned under "Check-in" (line 74)
- `FOCUS-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `HOME-3` — defined under "Design system — ONE look for every page" (line 440)
- `LEGAL-PLAIN` — defined under "Payment flow" (line 30)
- `LOGO-2` — defined under "Rules" (line 495)
- `NAV-TRIM` — defined under "Staff-page type scale" (line 482)
- `OPEN-SMOOTH` — defined under "PWA-INSTALL — the dashboard and admin are installable web apps" (line 384)
- `OPEN-SPLASH` — mentioned under "PWA-INSTALL — the dashboard and admin are installable web apps" (line 384)
- `OWNER-DEVICE-REDIRECT` — defined under "Session policy" (line 313)
- `OWNER-DOOR-IN-APP` — defined under "Session policy" (line 308)
- `POS-2` — defined under "Payment flow" (line 28)
- `POS-7` — mentioned under "Design system — ONE look for every page" (line 444)
- `PWA-SPLASH` — defined under "PWA-INSTALL — the dashboard and admin are installable web apps" (line 382)
- `REGISTER-FIX` — mentioned under "Design system — ONE look for every page" (line 444)
- `SAVE-1` — mentioned under "Design system — ONE look for every page" (line 464)
- `SD-8` — mentioned under "Operator onboarding pipeline" (line 159)
- `SP-A` — defined under "Staff permissions" (line 285)
- `SUPPORT-AGENT` — defined under "Security" (line 393)
- `UI-KIT-4` — defined under "Postgres on 5499" (line 786)
- `W2-1` — defined under "Rules" (line 497)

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

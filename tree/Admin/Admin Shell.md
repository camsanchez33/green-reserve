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

## Cam wants

<!-- wants -->
_Type what you want changed on this page here, one line each, then run `node scripts/send-wants.mjs`._
<!-- /wants -->

## Routes

| Route | Source | Who can open it | Note |
|---|---|---|---|
| `/admin/* (layout)` | `src/app/admin/layout.tsx` | — | layout: wraps every page under it |

## Source files

- `src/app/admin/layout.tsx`
- `src/components/AnnouncementBanner.tsx`
- `src/components/OpenSplash.tsx`
- `src/components/OperatorSidebar.tsx`
- `src/components/admin/AdminSidebar.tsx`
- `src/components/admin/CommandPalette.tsx`
- `src/components/admin/ReasonDialog.tsx`
- `src/components/admin/StepUpDialog.tsx`
- `src/components/admin/admin-theme.ts`
- `src/components/birdie/BirdieWidget.tsx`
- `src/components/birdie/ConfirmCard.tsx`
- `src/components/caddie/CaddieIcon.tsx`
- `src/components/caddie/CaddieWidget.tsx`
- `src/components/caddie/card-outcomes.ts`
- `src/components/caddie/reply-format.ts`
- `src/components/dashboard/AgreementNotice.tsx`
- `src/components/dashboard/DeviceNameStep.tsx`
- `src/components/dashboard/OpenRegister.tsx`
- `src/components/dashboard/OperatorSearch.tsx`
- `src/components/dashboard/RegisterClose.tsx`
- `src/components/dashboard/SignAgreements.tsx`
- `src/components/dashboard/ThemeSwitch.tsx`
- `src/components/dashboard/Toast.tsx`
- `src/components/dashboard/counter/CounterCloseLock.tsx`
- `src/components/dashboard/counter/CounterOpenGate.tsx`
- `src/components/dashboard/register/CashCount.tsx`
- `src/components/dashboard/register/DrawerPick.tsx`
- `src/components/dashboard/settings/ui.tsx`
- `src/components/dashboard/shared-reads.ts`
- `src/components/dashboard/shell-context.ts`
- `src/components/dashboard/shell-paths.ts`
- `src/components/open-splash-art.ts`
- `src/components/open-splash-paths.ts`
- `src/components/pwa/InstallApp.tsx`
- `src/components/pwa/PwaRegister.tsx`
- `src/components/pwa/install-store.ts`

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
| `/api/operator/my-courses` | GET | operator · file | `src/app/api/operator/my-courses/route.ts` | [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/register-close` | GET, POST | operator · file | `src/app/api/operator/register-close/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/register-drawer` | GET, POST | operator · file | `src/app/api/operator/register-drawer/route.ts` | [[Booking engine]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/register-open` | GET, POST | operator · file | `src/app/api/operator/register-open/route.ts` | [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/search` | GET | operator · file | `src/app/api/operator/search/route.ts` | [[Build]] [[Sign-in]] |
| `/api/operator/settings` | GET, PATCH | operator · file | `src/app/api/operator/settings/route.ts` | [[Booking engine]] [[Build]] [[Money]] [[Schema]] [[Sign-in]] |
| `/api/operator/sign` | GET, POST | operator · file | `src/app/api/operator/sign/route.ts` | [[Build]] [[Schema]] [[Sign-in]] |

## Shared code behind it

_Libs the page and its API routes import, by trunk note. Changing any of them is Build's work._

- [[Build]]: `admin-day.ts`, `admin-palette-pages.ts`, `admin-today.ts`, `agreement-gate.ts`, `agreement-required.ts`, `agreement-sign.ts`, `agreements.ts`, `announcement-audience.ts`, `approval-state.ts`, `cash-count.ts`, `change-requests.ts`, `counter-mode.ts`, `course-identity-db.ts`, `course-identity.ts`, `course-wire.ts`, `dashboard-fetch.ts`, `dashboard-visits.ts`, `facilities.ts`, `like-exact.ts`, `op-theme.ts`, `operator-search.ts`, `problems.ts`, `pwa-shared.ts`, `pwa-splash.ts`, `pwa.ts`, `settings-validation.ts`, `staff-fonts.ts`, `support-chats.ts`, `unsaved-guard.ts`, `use-dashboard-access.ts`
- [[Money]]: `counter-register.ts`, `ledger-words.ts`, `money-problems.ts`, `register-close-group.ts`, `register-close.ts`, `register-drawer.ts`, `register-open.ts`, `statement-name-sync.ts`
- [[Sign-in]]: `actor.ts`, `admin-areas.ts`, `admin-roles.ts`, `admin-session-context.tsx`, `admin-session.ts`, `counter-device.ts`, `counter-session.ts`, `operator-device.ts`, `owner-door.ts`, `owner-passkey.ts`, `owner-session.ts`, `owner-totp.ts`, `rate-limit.ts`, `security-events.ts`, `session.ts`, `staff-permissions.ts`, `step-up-client.ts`
- [[Booking engine]]: `booking-look.ts`, `booking-ref.ts`, `course-time.ts`, `window-generation.ts`
- [[Schema]]: `prisma.ts`, `real-courses.ts`
- [[Email & SMS]]: `contact.ts`, `email.ts`
- [[Caddie]]: `admin-ask-links.ts`, `admin-ask.ts`, `assistant/brief.ts`, `assistant/prompt.ts`, `assistant/switches.ts`, `birdie/access.ts`, `birdie/ask.ts`, `birdie/guardrails.ts`, `birdie/knowledge-operator.ts`, `birdie/proposal-types.ts`, `birdie/proposals.ts`, `birdie/tools.ts`, `caddie-accept.ts`, `caddie-links.ts`, `caddie-login.ts`, `caddie-tools.ts`, `caddie-words.ts`, `caddie.ts`

## Data its API routes write

[[Schema]]: `AdminUser`, `AnnouncementDismissal`, `Course`, `CourseOperator`, `Message`, `MessageThread`

## Decisions that govern it

_IDs found in its code that are recorded in `docs/DECISIONS.md` (grep the ID there). See [[Decisions]]._

- `ACT-2` — mentioned under "Rules"
- `ADMIN-C` — defined under "Staff-page type scale"
- `ADMIN-REDO` — defined under "Staff-page type scale"
- `AW-11` — defined under "Admin areas"
- `CADDIE-ACCEPT` — defined under "Security"
- `CADDIE-CLEAN` — defined under "Security"
- `CASH-1` — defined under "Check-in"
- `CASH-OFF-REGISTER` — defined under "Postgres on 5499"
- `CHARCOAL-1` — mentioned under "Design system — ONE look for every page"
- `CLUB-3` — mentioned under "Staff-page type scale"
- `COUNTER-MODE` — defined under "Postgres on 5499"
- `DASH-C` — defined under "Staff-page type scale"
- `DASH-D` — defined under "Design system — ONE look for every page"
- `DEVICE-NAMES` — defined under "Session policy"
- `DRAWER-1` — defined under "Payment flow"
- `DUPLICATE-GUARD` — mentioned under "Check-in"
- `FOCUS-1` — mentioned under "Design system — ONE look for every page"
- `HOME-3` — defined under "Design system — ONE look for every page"
- `LEGAL-PLAIN` — defined under "Payment flow"
- `LOGO-2` — defined under "Rules"
- `NAV-TRIM` — defined under "Staff-page type scale"
- `OPEN-SMOOTH` — defined under "PWA-INSTALL — the dashboard and admin are installable web apps"
- `OPEN-SPLASH` — mentioned under "PWA-INSTALL — the dashboard and admin are installable web apps"
- `OWNER-DEVICE-REDIRECT` — defined under "Session policy"
- `OWNER-DOOR-IN-APP` — defined under "Session policy"
- `POS-2` — defined under "Payment flow"
- `POS-3` — defined under "Operator onboarding pipeline"
- `POS-7` — mentioned under "Design system — ONE look for every page"
- `PWA-SPLASH` — defined under "PWA-INSTALL — the dashboard and admin are installable web apps"
- `REGISTER-FIX` — mentioned under "Design system — ONE look for every page"
- `SAVE-1` — mentioned under "Design system — ONE look for every page"
- `SD-8` — mentioned under "Operator onboarding pipeline"
- `SP-A` — defined under "Staff permissions"
- `SUPPORT-AGENT` — defined under "Security"
- `UI-KIT-4` — defined under "Postgres on 5499"
- `W2-1` — defined under "Rules"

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

# Build lane — coordinator and shared code

Read CLAUDE.md, LANES.md and this.

Build owns `src/lib`, `src/app/api`, `prisma`, `globals.css`, CI, `.claude/`,
CLAUDE.md, LANES.md and the specs; makes every mockup; answers Cam's comment threads; writes approved decisions into
the lane files; merges every PR in dependency order after Cam's review sitting; regenerates `STATUS.*`.

**Control Room** (Cam watches it): Build alone writes https://claude.ai/artifact/CWmgjgJHTZaTr4XThBuvZL with `ArtifactData`: its own `sessions/<id>` row at start, after each push/merge/blocker and before ending (a `working` row silent 30 min shows as Silent), and the web (`areas`, `items`, `questions`, `lookat`) after every merge, answer and change of plan. Full protocol: `docs/DECISIONS.md` → "Control Room".

## Queued (not started)
- Residents log in — NEXT (Cam 2026-11-18). Resident cards become a `gr_member` group, so a resident logs in with the
  one per-course "Log in" and gets the resident rate online. Until then, the online resident rate works only for a
  member whose log-in email is on that course's resident list (signedInResident(), after the golfer-sign-in
  retirement). Money and auth: Opus, final-reviewer.
- Golfer log-in data (`lanes/golfer.md` items 2–4): record the first-log-in terms tick per golfer per course with its
  version; the two-groups rule (lower price, longer window); the header group label; and the group list for the log-in line.
  Guest passes are gone (GUEST-PASS-OFF, Cam 2026-11-24; `docs/DECISIONS.md`). Also, after #477:
  - Rewrite the member emails and pages to "Log in" wording.
  - The member invite goes out only once the membership is active (Build 2026-11-18: no email before the dues are paid). Done in 2c.
  - /api/operator/members allows contact edits on golfer-linked members, since no golfer account signs in now.
  - Once the Dashboard lane removes the Join online control, the tiers route stores 'off' and the membership-join
    helpers are deleted.
  - The manage page says "Log in first to keep your member rate" when an expired member moves a booking from the
    emailed link.
- Tee time alerts (`lanes/golfer.md` item 7): `TeeTimeAlert` grows multiple dates (no "weekends" kind), time of
  day, players, an optional phone with its own alert-text consent, the logged-in one-tap path (no email confirm), the
  course switch "Let golfers set tee time alerts", and a stop link in every email. An alert ends after the last tee
  time on its last date and fires at most once per date (ALERTS-2). Additive migration. The "ends after the day's last
  tee time unless the course sets a later end" rule belongs to the Course alert LINE, built with Course alert.
- Range balls on online bookings (`lanes/golfer.md` item 5): the data side is in the RANGE-1 PR (switch
  `Course.sellRangeOnline`, `range_buckets` on the public course, `rangeBuckets: [{ id, qty }]` on POST /api/bookings,
  inside the round's price, settled wherever the round is). Left for the Golfer lane: the −/+ section in the new Book
  page design (BookClient has a plain working version).
- RANGE-1 after launch (Cam 2026-11-17, "after launch, not now"): range-only online sales (buckets bought with no tee
  time) and prepaid range cards. Both sell from the same bucket list (`lib/range-buckets`).
- RANGE-1 for Cam: online buckets ride the round (no sales tax, no 1% shop fee, as before); the same bucket at the
  register carries both where the course has them on. Same list price; the add-ons differ by channel. Decide
  whether that stays.
- #458 Build follow-ups: the server messages that still suggest "take cash instead" (pay-link limits, reader minimums,
  a $0 sale) follow `takesCash` and the charge-to-account test: IN PR (branch `build/458-cash-off-messages`), held for Cam; the #458 migration's
  timestamp sorts before `20261117193347_team_roles` (applied fine; note only).
- Legal list: the Terms must cover a golfer logging in at a course (the first-log-in agree box). Add a version; never
  edit a published file under `legal/`.
- Booking page look (Cam 2026-11-18): in Settings → Your course → Booking Page, a course picks Light or Dark for its golfer booking pages, plus one accent from four presets (Black, Green, Blue, Yellow, where Yellow is a deep gold so white text passes AA; no Red, Cam: red is for errors) instead of a free colour picker. Data: a new `Course.bookingLook` ('light'|'dark', default 'light', additive), and a separate `Course.bookingAccent` stored by preset NAME (nullable, NO default; server allowlist, red refused; each preset has light and dark values in `BOOKING_ACCENT_COLOURS`, lib/booking-look). Until a course first saves a look, the payload's `booking_look.accent` is null and every golfer page MUST fall back to `brand_color` (never index the presets with null); a null accent ignores the look too and renders today's light page, so nothing changes for an existing course. `brandColor` stays a free hex for receipts, emails and the dashboard rail, so no backfill is needed (built in #480, BOOKING-LOOK-1). The golfer pages (course page, booking page, sign-in, confirmation, manage, pay, receipt) read both, and every combination passes WCAG AA. Build it with the golfer booking page build.
- Audit data (Cam approved 2026-11-18): /api/admin/audit gains q (search over action, actor, course, reason and changed fields across all dates, LIKE-escaped through like-exact) plus from/until. Owner only.
- Small Build text fixes: the search route nav label still says "Golfer lookup" (the admin-areas.ts 'golfers' help is fixed in the admin refund removal PR).
- LIKE wildcard escape on email matching: in progress (session_014ceBnuw4aR9nRiD5mdt9bL).
- The admin course page refund button (useCourseDetail.tsx) goes with the /api/admin/refund removal: IN PR (branch `build/remove-admin-refund`), held for Cam.
- Golfers: "Paid in total" leaves out cash rounds; the list needs a SQL rollup past tens of thousands of bookings; audit-on-open waits for Cam.
- After #458 (Takes cash): the Dashboard lane updates TakesCashToggle wording and owner-only access, and hides cash buttons when `Course.takesCash` is false. Cash routes answer 409 { error, cashOff: true }. Build rewords the "take cash instead" server messages (shop-sales pay-link limits, card-reader minimum) by takesCash (IN PR, branch `build/458-cash-off-messages`).
- Golfer lane: the golfer confirmation page shows the new confirmation-email parts (arrival, parking, contact, dress code) from #457.
- #457 Test reader: one Stripe test-mode run of the $0.00 reader display, before courses rely on it.
- After launch, if Cam wants them: alert channels and quiet hours in Settings.
- Action queue: two chats due at the same moment are ordered by a tiebreak (#454); keep the isolation test data unambiguous (#455).
- Inquiries data (Cam approved 2026-11-17, `lanes/admin.md`): course contacts (role, decision maker, best time), course facts, outreach stages from Target to Said yes with the Onboarding handoff, Cal.com call list and detail from the existing webhook data, agenda notes and outcome per call, an add-course search over public data with duplicate check, and CSV import. Additive migration.
- Golfers: counsel item. A privacy and golfer-terms version that says staff can view booking and payment history for support (never edit a published agreement; add a version).
- Team data (Cam approved 2026-11-17, `lanes/dashboard.md` item 8): editable roles with the course starting at Owner only, suggested roles, invite by email with an optional phone, a full welcome email via getResend, reset password by link, last active, and per-person overrides. Permission changes are written to the audit log. Opus and final-reviewer (access control).
- PARKED: Course alert stays a pop-up (Cam 2026-12-10), so this data is not needed now. Course alert data (Cam approved 2026-11-17, `lanes/dashboard.md` item 7): conditions with updated-by and when, extra fields (status, wetness, temporary rules), custom conditions with add and delete, alert history, delayed-start reason. Delayed start and Close for weather reuse frost-delay and weather-cancel.
- `lib/analytics.ts` defects (found by Analytics review): policy(fee) reads cancellationFeeApplies on live bookings, so the "with fee" side is always empty; the booking-event query passes an unchunked id list, which errors at about 32k cancelled bookings in a range. Fix with tests.
- Analytics Filter: after launch, if Cam wants it. Booking counts only, money unfiltered.
- Company docs data (Cam approved 2026-11-17, `lanes/admin.md`): custom labels, document versions on Replace, open/upload/replace/delete history in the audit log, and a step-up (second factor) on delete; additive migration, owner only.
- Events data (Cam approved 2026-11-17, `lanes/dashboard.md` item 3): course-editable lists, sign-up question builder, terms presets driving refunds and Cancel event through describePolicy, event-day timeline, food count, rain plan; reminders only through sendSms(); event terms to counsel with the agreements.
- Settings data (item 6): confirmation email parts + test send, sales tax default from the course address, reader test, plus the per-setting save routes the popups need.
- Admin Security AI checker (`lanes/admin.md`): cron (cronRoute, vercel.json) at 7 AM / 7 PM plus spike triggers, model call, allowlisted reversible actions with Undo, Approve-fix queue, every action audited; Opus and final-reviewer.
- Analytics data (Cam 2026-11-17 approved the page, `lanes/dashboard.md` item 5): projections for the next 30 days against the last 30, no-shows by how they booked, spots filled again by cancel lead time, pro shop stock value, and the written monthly reports with a PDF download. Every money number comes from the ledger views. Agree the shape with the Dashboard lane first.
- Cam 2026-11-16 answers: admin change-password hardening (5 tries then 15 min lockout, 12-character minimum, securityEvent) and a blank member price line = a PUBLIC booking (promo and resident rate can apply, best price wins, never stacked) are in PRs from session_014ceBnwhjCVc1RW659Fcart. One-time-fee memberships and memberships with no end date wait until AFTER launch.
- Outreach (Cam 2026-11-16): see `lanes/outreach.md`. Emails start Dec 1. Prep starts Nov 23, sending from admin@greenreserve.app through Google Workspace Gmail (decided).
- Memberships data (Cam 2026-11-16 approved the page; money and schema, Opus, final-reviewer, one PR each, in this order):
  1. Every dues and season-pass payment recorded once via recordMove, so it shows in Revenue as Membership dues. Cash for dues and passes goes through the register: requireRegisterOpen, counted in the close-out's expected cash, shown on the register. Adding a member takes payment first (reader, cash, or a typed card through Stripe Elements) and they are a member only once paid.
  2. Member numbers: an automatic per-membership prefix and sequence, never reused. A member photo upload (private blob, the same pattern as shop item photos).
  3. Member rates set against the course's own price list (each round type and cart; blank = public, 0 = free, or % off), plus a booking window of "public" or N days.
  4. Season passes: a membership kind with fixed start/end dates (every pass ends on the end date), buy online and/or at the course, rates per price-list line, and the 1% fee golfers pay on top.
  5. AFTER LAUNCH (Cam agreed): resident cards become a membership type, with proof of residency checked by staff and the card good at every course in the group. Move existing residents onto it and retire the separate resident pricing path and switch.
  Anything in 1–4 not merged by Nov 23 waits until after launch.
- My profile data: IN PR (branch `build/my-profile-password-date`), held for Cam. `AdminUser.passwordChangedAt` on `AdminSessionView`; see `docs/DECISIONS.md` → "Password date".
- Revenue data (for the Dashboard lane's Revenue page, approved 2026-11-15): the 30-day average-by-time-of-day line, Food & beverage from shop categories, the Stripe-mismatch detail (a refund made in Stripe directly, per day and per payment). Course-scoped, `requirePermission`, test courses excluded only where platform numbers are concerned. Agree the shape with the Dashboard lane first.
- Platform activity data (for the Admin lane's page): whatever the board needs that `/api/admin/system` doesn't return yet — Neon (up + last backup), Resend (key set, sending domain), Twilio (each key set), Vercel (commit live), GitHub (CI/backup runs link), per-service state; a "Re-run job" route for a cron (manager+, audited, same `cronRoute` wrapper); "Re-check" = re-read the same status. Agree the shape with the Admin lane first.
- Business analytics limits: a lead with only a logged reply isn't in any cohort; a pay-separately part's green fee
  drops out of "booked online".
- AI assistant overhaul — PLAN, mockup waiting for Cam (Cam 2026-11-18: "setting parameters, having it have
  GreenReserve personalized information, a cache it can access specific to each course and the admin's own, as well
  as maybe a little question bot on the homepage and the golfer facing"; "everything has to be done before launch").
  Mockup: `lanes/build/ai-assistant-mockup.html` (https://claude.ai/artifact/E2uiLWJ2YfBCX7LJmXxUCR). Cam's decisions 2026-11-24 (golfer bot off by default, current model with caching, 300 golfer questions per course per day) started the build: docs/DECISIONS.md ASSIST-1.
  Today: the dashboard assistant (operator persona, `src/app/api/birdie/chat/route.ts`, `src/lib/birdie/*`) answers
  how-to questions on `claude-haiku-4-5` and runs tool turns on `claude-opus-5-5` (effort low), reads live data
  through `tools.ts`, drafts changes as confirm cards (`proposals.ts`, never writes on its own), with caps and the
  `BIRDIE_ENABLED` + `ANTHROPIC_API_KEY` kill switch in `guardrails.ts`. Admin has its own read-only Ask
  (`src/lib/admin-ask.ts`). No golfer or homepage bot exists. Marketing copy says "an AI assistant", never "Birdie";
  no dog artwork; course-world pages carry no GreenReserve/Birdie branding (DECISIONS: Birdie rules).
  1. **Per-course knowledge ("course brief").** One server function builds a plain-text brief per course from the
     course's own data only: settings, schedules and rates, policies through `describePolicy()` (verbatim, never
     paraphrased by code), hours, closures (`Blackout`), live course alert and conditions, upcoming events, range
     buckets, member groups and their benefits (names and rules, never member names), and the FAQs the course
     writes (new `CourseAssistantNote` rows: question, answer, audience staff|golfers, additive). Scoped by the
     session's or page's courseId with no cross-course read. Stored as a cached snapshot (new `CourseBrief` row:
     courseId, text, version hash, builtAt; WIPED_TABLES) rebuilt when any input changes (the settings, schedule,
     policy, blackout, event, alert and FAQ write paths call `markBriefStale(courseId)`; a rebuild runs in `after()`
     or on next read). The brief sits in the system prompt behind a `cache_control` breakpoint after a frozen
     persona prompt (prefix: persona → brief → conversation), so repeat questions read it from Anthropic's prompt
     cache; volatile text (today's date, tee-sheet numbers) goes after the breakpoint or through tools, never into
     the cached prefix. Check `usage.cache_read_input_tokens` in a test run.
  2. **Admin's own knowledge.** Owner-only brief from platform docs and runbooks (selected `docs/*.md` and
     `company/` files Cam marks, read at build time into a server-only bundle; never `AUDIT_MASTER.md`, never
     secrets or customer data), plus the existing read-only Ask tools. Same caching pattern; only owner sessions
     (`gr_owner`) reach it; `areaGate` as today.
  3. **Course settings for the assistant** (Settings → Assistant, `settings.edit`): on/off for staff and for
     golfers separately; tone (Friendly · Brief · Formal); what golfers may ask about (checkboxes: tee times and
     prices, policies, course info and directions, events, memberships and log-in); the hand-off line ("Call the
     pro shop at …" from the course phone); FAQs list; "What it knows" with the last refresh time and a Refresh
     button. All changes audited (`CourseSettingChange`).
  4. **Homepage bot** (greenreserve.app only): answers what GreenReserve is and does from the approved homepage
     and feature-page copy plus the allowed fee sentences in `legal/LQ-2_FEE_COPY.md` only, and offers "Book a
     call" (the Cal.com embed). No tools, no account data, no course data. Says it can't help with a booking and
     points golfers to their course. A launcher at the bottom right and a sheet (phone) or panel (desktop).
  5. **Golfer bot on the booking page** (course look, no GreenReserve/Birdie branding, labelled "Questions about
     <Course>"): answers ONLY from that course's brief, limited to the topics the course allowed. Never invents
     or rewords policy, refund or fee wording: when asked, it quotes `describePolicy()` lines and the fee wording
     exactly as the booking page shows them. Never takes payment, books, cancels, moves or refunds; it links to
     the page that does (Book, Manage booking). Doesn't know who the golfer is beyond an optional member log-in,
     and never reads bookings. When the brief doesn't cover it: "I'm not sure. Please call the pro shop at
     <phone>." Off by default until the course turns it on.
  6. **Abuse, cost and privacy.** Rate limits per IP and per session on the public bots (Upstash
     `rateLimit()`), a daily cap per course and a platform cap (existing `PLATFORM_PER_DAY` split per persona),
     the kill switch per persona. Course-written text (FAQs, alert text, event blurbs) and golfer messages are DATA:
     wrapped and labelled in the prompt, never instructions; the persona prompt says so; no tool on the public
     bots. No PII in prompts beyond what the question needs (no golfer emails, phones or names in the brief).
     Logs keep persona, courseId, token counts and a refusal flag, never message text with personal data or any
     key. Every reply checks `stop_reason` (`refusal`, `max_tokens`) and shows a plain fallback.
  7. **Models and keys.** Default `claude-opus-5-5` per the claude-api skill, effort `low` for chat turns and the
     existing tool turns; replace `claude-haiku-4-5` in `guardrails.ts` only on Cam's say (cost: he chose the
     cheap first turn on 2026-10-05). Use the server-side refusal `fallbacks` parameter on Opus 5.5 requests. The
     key stays server-only (`ANTHROPIC_API_KEY`, never `NEXT_PUBLIC_`). FLAG: the key may not be set in Vercel yet;
     the assistant, the security checker and the morning digest all need it (Cam to-do).
  8. **Build order once approved:** brief + cache + settings (Build, final-reviewer) → dashboard and admin
     wiring → golfer bot (Golfer lane UI, Build route) → homepage bot (Homepage lane UI, Build route).

## Emails and texts redo — APPROVED (Cam 2026-11-19, "those emails and texts are all good and proper")
Mockup `lanes/build/emails-texts-mockup.html` (https://claude.ai/artifact/NBRME2rE4Gq45gHV4Mm2k4, v17) is the spec. Look C (Letter) only.
- Golfer emails come from the course: display name = course's full name, address noreply@greenreserve.app, no replies, no auto-reply. Body: one line saying what happened, stacked rows (Date, Time, Players, Holes, Price — receipt says Paid), one primary button with a text arrow ("See booking details →", "View receipt →", "Pay →"), then a small "Change or cancel booking" text link on confirmation, reminder and pay link. No cancellation line, no "Questions?" line, no Privacy/Terms. Footer: course name, address, phone, then "Powered by" + GreenReserve logo (email-logo-3x.png, 16px, alt text). Thin top bar on every email except the monthly review.
- Pay link headline: "Time to check in for your round at <Course>."
- GreenReserve-sent emails (staff invite, monthly review): logo in the header (~26px), footer just greenreserve.app. Monthly review has NO metrics: "Your <Month> review from GreenReserve is ready." + "Open your review →".
- Outreach: plain personal email; footer = logo + one line "<postal address> · Reply "no thanks" to stop." (postal address from Cam, still owed).
- Alert and after-round emails keep a stop link.
- Remove the 3 dead emails and merge the 4 near-duplicates (78 → 71), and the reminder email's emojis.
- Texts: every text starts with the course name and ends "Reply STOP to opt out." One segment each (≤160 GSM-7). Opt-in and HELP wording as in the mockup, but since Cam 2026-11-24 (A2P brand) the two opt-in confirmations and HELP open "<Course> via GreenReserve: …" (156 / 156 / 137 chars with a 21-character name; only the course name gives way, never the brand). Short links on our own domain: greenreserve.app/b/<code>, /p/, /r/, /a/ — a short code mapped to the existing token (additive table), never exposing more than the long link did.
- Policy wording in emails only via describePolicy() (none in the body now); fee wording only from LQ-2.
- Cam to-do when it ships: update the Twilio A2P campaign sample messages to the new wording.

## Tomorrow (Cam 2026-11-19)
- UI styles review: 4 styles (Glass light/dark, Solid light/dark) shown on REAL page screenshots; layout and function never change, only backgrounds, panels, buttons and controls.

## UI style overhaul — APPROVED (Cam 2026-11-26, "Approved, build it")
Mockup https://claude.ai/artifact/EBEC6HE7LWFgPLMLzbN9p8 (v6); prototype layer in `lanes/build/ui-style/` (`themes.css` is the reference for surface tokens; `tag.js.txt` shows the sidebar icons/labels; it was injected at capture time only).
- LOOK ONLY. No page changes what it does or shows, except the items marked LAYOUT below.
- Two styles: **Dark = glass** (Apple-style material: flat neutral #141414 page, translucent dark panels with backdrop blur, hairline light edge, soft top highlight, soft shadow, no colour cast, no blurred shapes or gradients behind the page) and **Light = solid** (white cards on neutral grey #F2F2F2, R=G=B, dark sidebar). Supersedes "the Light look is glass too" (LIGHT-PARITY wording) — both looks still get every change.
- Admin: Dark (glass) only; green tint removed from menu hover/active.
- Sidebars (dashboard + admin): clear groups with small labels (dashboard: Today / Business / Course), even spacing, one monochrome line icon per item (OperatorSidebar's icon list; matching set for AdminSidebar), active item = lighter fill + left bar + bold. No search in the sidebar.
- Search fields everywhere match their screen: white field + thin border on Light, dark glass field + faint light edge on Dark. Dashboard golfer search sits at the top of EVERY dashboard page (header band, same colour as the sidebar).
- LAYOUT: admin Overview stat cards on one row; golfer course page gets a centred sliding tab "Tee times | Course information" (Tee times default; course details move to the second tab) — on phones the calendar stays and the two tabs never overlap; tee sheet on phones defaults to the list view with stat boxes in one row; homepage on phones keeps the hero photo and look, stacked for scrolling.
- Phone layouts per the mockup's "On a phone" sections (bottom tab bar/More for dashboard and admin, sheets over dialogs, sticky primary action, 44px targets) — same content and actions.
- After this ships: the UI kit pass (fonts, sliders, switches, buttons, icons, animations) and an automatic guard that blocks hand-made buttons, text sizes and search fields (approved 2026-11-24).

## Event setup, simpler — APPROVED (Cam 2026-12-02, "very nice events are good to push through")
Mockup `lanes/dashboard/events-setup-mockup.html` (https://claude.ai/artifact/D1hSCxyDJosi65qTGakq8V, v6) is the spec for "Set up an event", both looks. It replaces the setup steps in EVENTS-2/EVENTS-3 and the Nov 17 setup items (terms dropdowns, the included list, the roster radio); the Events list and the event's own page (players, money, checklist, event day) are unchanged. Cam's reason: "people aren't going to join our website for the events… we focus on what we are there for, which is helping manage the tee sheet for their events", with payments and sign-ups offered, never forced.

Same five-step pop-up for every kind (Cam 2026-12-02 added Terms: "definitely make a terms page because the players have to agree to that"). No explainer line under the step bar, Back is an arrow, every input has a visible label, a required field left empty turns red under itself and clears as soon as it is fixed.
1. **What it is.** Kind (Outing, Tournament, League, Your own) and "Event name". Only two kind-specific questions: a tournament asks "How they play" (Scramble, Best ball, Stroke play, Stableford, Match play); a league asks "Repeats" (Every week / Does not repeat) and "Last week it runs". The kind still sets the starting answers.
2. **Tee sheet.** How it starts (Shotgun start / Tee times); Date, "Shotgun at" or "First tee time", Holes; "Players expected", Groups (worked out from the players, editable), "Hold ends at" (worked out, editable); the live line "Holds 7:00 AM–12:30 PM · 34 tee times. Golfers can't book them." (a weekly league adds "each week for N weeks"); How much of the course (The whole course / Part of it, with the holes it uses and the times golfers can still book).
3. **Payments.** "Would you like to set up payments for this event?" Yes / No. No ends the step. Yes asks "Who pays?": One organizer (one bill for the whole event) or Players pay separately; "Price per player" with "Use your weekend green fee with a cart" and the live total; for an organizer, their name and email. No deposit, balance or partner split in setup.
4. **Players.** "How do the players get on the tee sheet?": Sign-ups on GreenReserve (a sign-up link; payment attached when players pay) / The organizer fills them in (one link to pay, when the organizer pays, and enter the players) / You have a list (attach or paste; we make the groups and tee times). "What we ask each player": Name, Email, Phone always (Handicap for a tournament), plus "Add a question" (question, answer type, required). "How the groups are made": Fill the groups as players come in / Keep people who signed up together in one group / I'll arrange them myself.
5. **Terms.** Completely up to the course (Cam 2026-12-02: "should be completely up to course… if the course cancels makes no sense"), asked as plain questions; players or the organizer agree to it on the sign-up or pay page before paying. "Are there refunds?" Yes / No (only when payments are on); Yes shows "Full refund until this many days before the event" (typed). "If there is bad weather": The event moves to another day / The event is cancelled. There is no "rain or shine" choice (Cam removed it). Moves to another day shows "Set rain date", a required date. "Are there refunds for bad weather?" Yes / No (only when payments are on). Then the agreed wording, built from those answers and shown as it will read, with "Your own note, added under these". There is no "if the course cancels" line, no decide-by time, no rain check or holes-played rule.
After Save the pop-up shows what happened on the tee sheet (day, hold, tee times, groups, players placed from a list) and the links made, each with Copy link and, when it has an organizer, "Email it to <address>": Sign-up link; Organizer's link; Pay link for the organizer (organizer pays, players come another way); Pay link for the players (players pay, no sign-ups; the course emails it itself). With payments off and a list there are no links.

**Build first (Build's; money and shared code, `final-reviewer`).**
- The organizer's link: one page where the organizer pays the bill (when payments are on) and enters every player; submitted players go into the event's groups and onto the tee sheet.
- A list upload or paste that makes players and groups; weekly repeats for a league (holds each week); tournament format; the groups rule.
- Pay link for the players without a sign-up (one link, each player pays their own); sign-up link with payment attached. Every dollar through `recordMove()`; the course is the seller.
- Emails only through `getResend()`; the organizer email carries the link, nothing is texted without consent.
- Terms: the choices above are what refunds and a rain-out actually DO (the same rule as policies: the wording comes from one function, never typed twice), a rain date holds that day's tee times too, and acceptance is recorded with the payment or sign-up. Event terms need the same legal review as the agreements before golfers accept them.

## Course onboarding and counter mode — APPROVED (Cam 2026-12-02, "everything is all good on those… ready to go")
Mockups are the spec, both looks: onboarding `lanes/dashboard/onboarding-mockup.html` (https://claude.ai/artifact/PnBMfR65QsJ8b3G4q1w6vm, v9) and counter `lanes/dashboard/counter-mockup.html` (https://claude.ai/artifact/2WSBShFURjhQhPdNCzfbTQ, v8). Cam's rule for both: use the pages we already built; onboarding is those pages in setup order, the counter is the same dashboard with a shorter rail. Nothing here is built yet. It touches sign-in, money and schema, so it is Build's, with `final-reviewer` on every PR.

**Onboarding (one link, sent from admin to the owner; one frame, steps where the rail's tabs are, "x of 7 done", saves as it goes).** No subtitles or intro lines; settings-row notes stay. Back is an arrow. Every input has a visible label.
1. Agreements: today's Sign the agreements step (`SignAgreements`), titled "Agreements". The link goes to the owner; no "who signs" choice. Signature recorded as today.
2. Set up your course, on the real pages: Course basics = Settings → Your course (Name and location, Facilities); Rates and tee times = Schedule (Bookable rounds, Hours and prices, Closed days; no Promotions or Demand pricing in setup; no member or resident rows); Cancellations and no-shows = Settings → Payments → Cancellations with `describePolicy()` live; Logo and photos = Settings → Booking Page; then one page with two switches, "Do you have memberships or residents?" and "Do you run events?" (they set those up in their own tabs afterwards; member and resident rates live only under Memberships).
3. Get paid: Connect with Stripe (today's step).
4. Your counters (NEW): "Do you have a pro shop, a snack bar, or both?" plus add another; "Do you take cash and card, or card only?" per counter; if cash, "How much cash do you leave in each register overnight?" per register and "How do you take the rest out at close?" (Deposit envelope / Bank bag / Drop in the safe / The owner collects it). Then which rail tabs each counter shows: Tee sheet and Register, plus Memberships and Events only if the course said yes above. Home, Revenue, Schedule, Analytics, Team, Settings and Support never show at a counter.
5. Managers and counter PINs (NEW): only owners and managers are people with accounts ("Send the setup link to more people": their name, their email, Manager or Owner). Each has a PIN that shows every tab at any counter and approves voids (an invited manager chooses theirs on joining). Counter staff have no accounts: one PIN per counter. "Give each person their own PIN" is an optional switch (name + PIN, still no account) so sales and voids show who did it.
6. Set up your devices (NEW): per counter, open greenreserve.app on that device, sign in once, pick which counter it is, install the app (PWA-INSTALL wording per browser); shows Ready. Managers and owners install on their own phones. Built as DEVICE-SETUP-802 (Beast 2026-12-18, `docs/DECISIONS.md`): the install is explained before pairing, the counter's PIN comes with the pairing, the list is the real devices, and computers get the signed Windows download once it is pinned.
7. Go live (NEW as an owner button): checklist with Ready / Blocking / Can wait. Agreement and Stripe still block as today.
**Range balls in setup and the pro shop (Cam 2026-12-03: "range balls are important").** SUPERSEDED for setup by AMENITIES-2 (Cam 2026-12-07, `docs/DECISIONS.md`): no Range balls section on Rates and tee times and no "Offer them on your booking page" switch; the buckets sit under Course basics → Amenities → Driving range. The pro shop part below stands. Step 2's Rates and tee times gets a short Range balls section: "Do you sell range balls?" Yes asks for bucket sizes and prices (the same list as Settings → Range, `lib/range-buckets`) and the switch "Offer them on your booking page with tee times" (`Course.sellRangeOnline`), on by default, so buckets show on the booking page right under the cart choice. In the pro shop, range buckets are the first tiles on the register so they sell on their own in one tap. Carts: Cam 2026-12-03, "sometimes someone will pay for the tee time and then say they want to ride, or make the turn and want to ride 9". So the register gets a Cart tile after the range buckets, but a cart always belongs to a group: tapping it asks which group on today's sheet (search by name or tee time), then 18 holes or the back 9, at the course's own cart prices. It is charged as its own sale linked to that booking, so the sheet shows the group riding and a second cart for the same player is refused. The tee sheet's group card gets the same "Add a cart" for a group already paid or out on the course. Money through `recordMove()`, `final-reviewer`. Open: the course's 9-hole cart price (Settings needs one if it doesn't have it). Range-only online sales stay after launch (RANGE-1, Cam 2026-11-17) unless Cam moves them up.

Admin course Setup tab: setup link sent/opened, the seven steps with Done / Waiting / To do, "Email them a reminder", counters and device status.

**Counter mode.** A counter device opens to a PIN pad. The PIN decides the rail: Pro shop PIN = its ticked tabs; Snack bar PIN = Register only; Manager/Owner PIN = every tab. Rail foot at a counter: Course alert (where the tee sheet shows), Lock (no Sign out). First PIN of the day on a cash counter opens a "Count the register" pop-up (bill-and-coin plus/minus, total underneath; a reason if it differs from what was left; then "Lock $X as the starting cash?"). "Close for the day" is a pop-up with the same counter, "Leave in the register", "Put the rest in <what setup chose>", note for the next person; after saving it shows Even / Short / Over, the breakdown and "Lock this counter", which returns to the PIN pad ("Closed for today. Online bookings keep running."). The count stays blind until saved (REGISTER-FIX). "Pay out" = an amount and "Why it's leaving". Void = "Why is it being voided?" plus a manager PIN (not asked when a manager is signed in). Owner or manager at home: normal sign-in, full rail, no counting; their Register tab shows Sales and Stock only.

**Wording (Cam 2026-12-02).** The rail tab "Pro shop" becomes "Register" for every login; its first sub-tab becomes "Ring up" (Ring up · Sales · Stock · Close out). "Register", never "drawer" or "float", everywhere in the live product (Close out, Home's Open the register, Settings → Register). Never assume a bank bag: close-out wording comes from the course's setup choice.

**Build first (design reviewed before code; additive migrations only).**
- Counters as data: name, takes cash, cash left overnight, tabs shown, PIN; the course's take-out method. `Course.takesCash` today is one switch for the whole course.
- Counter devices: a device is registered by a signed-in owner or manager and bound to a counter; the PIN works only on a registered device. PINs stored hashed, lockout after repeated wrong tries, a device can be removed and stops working at once. Every PIN entry, lock and device registration writes `securityEvent()`. The PIN pad never reveals which PINs exist. A counter PIN session is a staff-level session for `requirePermission`: the tab list hides, the routes still gate.
- Registers per counter: built (COUNTER-MODE part 4b, Cam 2026-12-08 "One drawer per counter"): each cash counter opens, sells into and closes out its own drawer (`drawer` on the register, sale, refund and ledger rows; lib/register-drawer).
- Paid-outs do not exist: add them through `recordMove()` and into the close-out's expected cash and Revenue.
- Void reason: at a counter a void asks why and keeps who and why on the sale (part 4b, "Front desk can void": no manager's PIN); an email login's void is still one tap.
- Per-person PINs at a counter (optional switch): who rang up or voided.
- Owner-pressed Go live: decided (Cam 2026-12-03): it requests; admin sets the course live (GO-LIVE-APPROVAL).
- Onboarding state per step, the setup link, and the admin tracker's reminder (reuse auto-chase).
- Not decided, left out of onboarding on purpose (Cam: sensible defaults): idle auto-lock minutes, over/short threshold for asking a reason.
- Mockup simplifications, not decisions: Check in marks a group paid without the full-screen checkout (CHECKOUT-FS stays); manager-only pages and the Stock tab are placeholders.

## Outreach page — APPROVED look and rules (Cam 2026-12-02, "ok yeah that is good implement it into live site")

Mockup `lanes/admin/outreach-mockup.html` (https://claude.ai/artifact/MzLAaaivwgEcFqNuVHSYXR, v4) is the spec. Cam first asked for a sci-fi "Jarvis" screen, then dropped it: "make it professional, organized and simple… same information but a better layout and look". It is the charcoal admin look, nothing else.

**Where it lives.** Its own page, owner only (Cam: "Its own page, owner only"). It shows the same Inquiries data (`lanes/admin.md` item on Inquiries: stages Target → Contacted → Replied → Call booked → Said yes, contacts, course facts, touches, notes); it does not add a second copy of that data.

**The page, top to bottom.** Title "Outreach" with the contact lock on the right. An "Ask about your courses" line with its answer under it. Six numbers (Targets, Contacted, Replied, Call booked, Due today, Said yes this month); a number filters the list. A map of the United States (state count badges, click a state to zoom to its courses, amber = needs you today) beside the course list; picking a course swaps the list for that course's file (Next step and its one button, Outreach history, Contacts with the decision maker marked, About the course, Why it fits, Notes). Back is an arrow. Under it: By state, and Latest.

**Rules that never bend here (Cam 2026-12-02: "make sure that it can't contact courses until I give it permission").**
- Contact with courses is OFF by default. While off, nothing can reach a course by any path: the send route refuses on the server (not just a hidden button), the assistant can only draft, emails are saved as drafts and are not logged as sent.
- Only the owner can turn it on, deliberately (the mockup has him type ALLOW), and turning it on or off writes an audit entry.
- Even when on, an email goes only when Cam presses Send on that one email. Nothing is ever sent on its own, by a cron or by the assistant.
- This supersedes "Emails start Dec 1" above: Cam, 2026-12-02, "emails aren't going to be sent yet so we can work on the email mock up later". Email wording is NOT decided; do not build sending yet.

**The assistant.** Cam chose "A real model on my outreach data". It reads only; it has no tool that sends, edits a course or changes the lock. It answers from the outreach data only. No course contact data leaves in a prompt beyond what the answer needs; no golfer or customer data at all. The mockup's answers are keyword-matched samples, not the real thing.

**Build first.** The owner-only page and gate, the map (state shapes are static data), list, file and numbers from the existing Inquiries data, and the lock as a server-side setting with its audit entry. Then the assistant. Sending stays unbuilt until Cam approves the email wording.

**Still Cam's to decide.** One permission for all contact, or permission per batch of courses (Build's advice: per batch, and the lock resets to off).


## Onboarding v2 — build plan (Build 2026-12-03, from Cam: "get rid of what was there before and make it seamless on both sides... it shouldn't bounce back and forth")
Today an admin works a course across five screens and three step lists (InquiryRecord's setup sheet, build, access and mark_live; /admin/onboarding's 8-step list; the course page's GoingLive and AW-7 checks; the chase cron builds a fourth), the page-approval loop bounces between admin and owner, and the owner's Go live only sets onboardingStep=3. The new flow replaces all of it, behind `SETUP_V2_ON` (src/lib/onboarding-switch.ts, off) until Cam has run a test course through it.
- **Admin, one place:** Inquiries keeps outreach. At Said yes (or an inbound inquiry) one action, "Create course and send setup link" (course name, town, owner name and email, prefilled from the call), creates the Course, the operator, a CourseSetup row and a SetupLink, and lands on `/admin/courses/[id]?tab=setup`: setup link sent/opened with Send again; "x of 7 · next: …" with each step Done / Waiting / To do and Email them a reminder; counters and devices; test switch, reminder pause, Take offline. /admin/onboarding becomes an index (x of 7, waiting on whom, days) that opens the Setup tab.
- **Owner, one frame:** `/dashboard/setup` (session required, not public). The setup link opens it directly: the owner sets their password inside the frame as step zero, so there is no separate reset-password page in the middle. Seven steps on the real pages per the mockup, saving as it goes, plus Range balls in Rates and tee times.
- **Data:** `CourseSetup` (one per course; per-page doneAt, hasMemberships, runsEvents, reminders) and `SetupLink` (token hash only, sent/opened/used/expires/revoked, securityEvent on open, use and failure); both in WIPED_TABLES; facts like agreements, Stripe and live are read, not copied. One pure step list, `src/lib/setup-steps.ts`, replaces the four.
- **Go live:** Go live needs admin approval (Cam 2026-12-03): the owner presses We're ready to go live; admin sets it live. The owner's press (`askToGoLive()`) runs `goLive()`'s gate, stamps `CourseSetup.readyAt` and alerts admin@; admin's Set live goes through the one shared `goLive()`; admin keeps Take offline (docs/DECISIONS.md GO-LIVE-APPROVAL).
- **PRs:** (1) data + steps + switch; (2) setup link + admin API + goLive(); (3) owner API + Stripe from=setup; (4) the frame with steps 1, 3, 7; (5) step 2 on the real pages + range balls; (6) admin Setup tab + index; (7) switch-over redirects and the chase cron; then Cam tests and flips the switch; (8) steps 4-6 after counter-mode security. final-reviewer on 1, 2, 3, 7, 8.
- **Deleted after one real course goes through:** /dashboard/onboarding, PageReviewStep, onboarding-complete, GettingStartedChecklist, the inquiry setup-sheet/build/access/mark_live actions, /for-courses/details and its APIs, create-course, verify-operator, send-golive-reminder, request-re-review, course-setup.ts and plan.ts STEPS.

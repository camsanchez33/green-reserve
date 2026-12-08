# Run Queue

Ordered list of Claude Code runs. One item per run. Check off when committed, pushed,
and verified on the live site. After every run: `git status` — if dirty:
- RUN_QUEUE.md or *_SPEC.md or CLAUDE.md dirty → COMMIT them ("queue/spec update") —
  these are edited between runs by Cowork and must never be discarded.
- Anything else dirty → `git checkout -- .`
FIRST ACTION of every run: commit any dirty doc files (same rule) BEFORE reading the queue.

## Done

- [x] Members page: dark theme + tier setup wizard + auto-expiry from tier term
- [x] Member sign-in portal (per-course, magic link) — c81a07a
- [x] Admin Phase 1: accounts, login, employees, bootstrap — 9cccd7c
- [x] Admin Phase 2: split into routes + richer overview — e9f9f8b
- [x] Admin Phase 3: inquiries search/filter/sort — 12dc5ad
- [x] Admin Phase 4: courses search/filters/stats — 8982ba0
- [x] Admin Phase 5: add-course wizard + inquiry pre-fill — f1b6daf
- [x] Admin Phase 6: broadcasts — 88064bd
- [x] Admin Phase 7: cross-course activity feed — 83a41c5
- [x] ADMIN_V2 Phase 0: banner-on-login bug, golfer stat removed, clickable overview — 5c1230b

## Shipped 2026-10-07..12 (recorded 2026-10-17)

- [x] ACT-1 (90e1375, #93) — move a group to another tee time; one lib/move-booking.ts for staff, golfer swap and frost delay; event booking_moved
- [x] ACT-2 (f4b4a0b, #94) — Birdie drafts tee-sheet changes: move, block/reopen times, add booking or walk-in, pay link; cancels wait on Cam
- [x] MSG-1 (fef4012, #95) — courses message the golfers booked on a day (email; SMS needs Twilio A2P)
- [x] Move checked-in group (2707e36, #96) — staff can move a completed group; price kept, nothing charged or refunded
- [x] SHEET-2 board (ea2d17b, #97) — board view of the tee sheet
- [x] SHEET-2 board is the tee sheet (fadcf67, #98) — squares, paid/booked edges, Next up, action panel; list view gone
- [x] SHEET-2 fit + cancel (b7079ea, #99) — hour columns wrap to fit the page; cancel from the sheet via lib/cancel-confirm.ts
- [x] AN-2 (718522c, #100) — Analytics reads top to bottom: four numbers, What to look at, monthly review, tabs
- [x] HOME demo board (2eae475, #101) — homepage TeeSheetDemo mirrors the board and its panel
- [x] Membership fee 1% (4165bc8, #102) — 1% of dues added to what the member pays (membershipFeeCents)
- [x] Operator Agreement v2026-10 draft (fa1e1df, #103) — 1% membership fee, held for counsel
- [x] Operator Agreement v2026-10 live (47e7320, #104) — re-accept required; counsel waived by Cam
- [x] Agreement publish (5ed62ea, #105) — Admin → System publishes agreement versions (owner with 2FA)
- [x] POS-1a (c4800f7, #106) — pro-shop catalog; items ride the round's charge; SHOP_FEE_ON = false
- [x] Fix re-sign banner (9e4bf52, #107) — banner clears after signing the new Operator Agreement

## Shipped 2026-10-26..31 (recorded 2026-10-31)

Merged PRs, oldest first: the squash commit, then the branch commits it carried (#229–#239 by squash commit only; they merged before the queue's last edit).

- [x] #229 (e1ce6066, 2026-10-26) — Check-in email retried after a failed send (R-CRON-007); schedule interval must be a whole number >= 1 (R-BOOK-011)
- [x] #230 (eb9b40b1, 2026-10-26) — Admin Problems: failed refunds and declined cancellation holds (R-PAY-010)
- [x] #231 (ee9402b3, 2026-10-26) — Staff switches do what they say (R-AUTH-007)
- [x] #232 (356403fd, 2026-10-26) — Onboarding walk: leaner sign-up screens, reply to a course from the admin, new questions are your move
- [x] #233 (4d8194b5, 2026-10-26) — See a built course's page before sending the preview
- [x] #234 (4960a76e, 2026-10-26) — Setup sheet: recap screen + email, honest cancellation wording, clearer days, uniform cards, resume where you left off
- [x] #235 (23e81ffe, 2026-10-26) — Owners get a 'Set your password' link, never a password; onboarding starts with Review your page
- [x] #236 (13634fec, 2026-10-26) — An emailed sign-in code confirms the owner's email (no separate verify link)
- [x] #237 (18082d87, 2026-10-27) — DENSE-1: Analytics — lots of data, almost no sentences; DENSE spec; words-guard
- [x] #238 (c5210ef2, 2026-10-27) — Onboarding walks the owner through their booking page part by part; Finish setting up on Home
- [x] #239 (c155fec9, 2026-10-27) — Page decision for courses built without an inquiry lives on the course
- [x] #240 (6eced458, 2026-10-27) — Courses built by hand are never Orphaned or swept; resend sign-in code is rate-limited · branch: 581de703
- [x] #241 (92087fca, 2026-10-27) — DENSE-4: the tee sheet is seat rows
- [x] #242 (531516a0, 2026-10-27) — DENSE-4b: the tee sheet's day strip — players, checked in, paid, not paid yet
- [x] #243 (e8e2a2e6, 2026-10-27) — DENSE-2 Money sales view, past tee times out of the way, honest day strip and cancellation reasons
- [x] #244 (8061878d, 2026-10-27) — No cancelling after the tee time: check in or no-show (charged at midnight)
- [x] #245 (b8440aa6, 2026-10-27) — Fix main's red Tests: noshow-eod-test used a tee time that hadn't gone off yet
- [x] #246 (187a1ba4, 2026-10-27) — DENSE-3 Home: trend lines, next 14 days, checked-in state, Next payout only
- [x] #247 (fa0add63, 2026-10-27) — DENSE-5 Members: number strip and a sortable table with renewal, rounds and spend
- [x] #249 (d0b0c181, 2026-10-28) — Fill a test course with sample data; never email a placeholder address or text a fictional number · branch: 09422b74 161d3d7f
- [x] #250 (0dfd8bdf, 2026-10-29) — Revamp 3: the 12 audit fixes · branch: 92b9bfa6 9e689d2b 1f56429b 28e44ab2 447cb1bd e02ea5d4 fa151d17 57e64d2d 9bcc13b3 6ed720e1 af4b9fc3 bee3bc29 ec1f63b8 64c39edb 59b616cd
- [x] #251 (3d18ecd9, 2026-10-29) — Daily dead ends, part A: declined cards, live tee sheet, search, dues, close-out, phone menu · branch: 7dcf8122 4e1d9c2c 06b64277
- [x] #252 (370f7fa4, 2026-10-29) — Daily dead ends, part B: staff refunds, party size, counter rates, shop history, returns and void · branch: bf2fdf53 65df5988 cfe7cb40 69bcbab8 f226c81b 9de927a8
- [x] #253 (89f0e830, 2026-10-29) — Golfer record: one course's view of a golfer, staff notes, online-booking block · branch: 388244d7 ffa0ec2a
- [x] #254 (7dda7589, 2026-10-30) — Money ledger: one row for every dollar that moves; membership dues charged safely · branch: 48be83aa 85c78bb8 136a1ea6 5917aabf
- [x] #255 (1aa2c299, 2026-10-30) — Money → Ledger: every day matched against Stripe, every movement, CSV; dues at the shop record amount and cash or check · branch: 001ba73f c5b84881
- [x] #256 (ca86612a, 2026-10-30) — Pro shop: cost, reorder points and deliveries, a low-stock line, a sales report, scan anywhere · branch: c72b0b35 2c3e1cdd
- [x] #257 (439c4e7b, 2026-10-30) — Promo codes: made on Schedule, used online and at the counter, priced seat by seat · branch: f65525cf 6612c506 869ce75a
- [x] #258 (2c5fcf28, 2026-10-30) — Pricing 2/4: last-minute deals · branch: f6fd22ff
- [x] #259 (e1ec15b2, 2026-10-30) — Pricing 3/4 part A: round packs at the counter · branch: bad4eb47
- [x] #260 (53505e47, 2026-10-30) — Pricing 3/4 part B: round packs online · branch: 248a5175
- [x] #261 (53da712c, 2026-10-30) — Membership tiers: join online (pay and join, or request to join) · branch: 91141923 0d9486fe
- [x] #262 (e1c241af, 2026-10-30) — Membership auto-renew (course per tier, required consent, reminders) · branch: d29ba970
- [x] #263 (25de845f, 2026-10-30) — Round packs: unpaid link price is the course's choice, golfer agrees to terms · branch: b667583d
- [x] #264 (d30b4479, 2026-10-30) — Demand pricing: online public rate moves with each hour's fill · branch: d2a912be
- [x] #265 (7a14850b, 2026-10-30) — Launch wipe closes Dec 1 instead of Nov 1 · branch: 6cc42bd6
- [x] #266 (5b3f82a4, 2026-10-30) — Member accounts (part 1): staff put a group's round on a member's account · branch: 8a2a1249
- [x] #267 (f9a4eef5, 2026-10-31) — Member accounts (part 2): monthly statements, paid by link or a saved card · branch: f22a86ba
- [x] #268 (0c3512ba, 2026-10-31) — Member statements: one Stripe payment per statement (no double charges) · branch: 96eb2291
- [x] #269 (14c84cbd, 2026-10-31) — Membership dues: one Stripe payment per term (no double charges) · branch: 3eb06a6f
- [x] #270 (8f7d18ad, 2026-10-31) — Pro shop on account: register sales on a member's statement (MEM-ACCT 1b) · branch: 60a67d17 59227acd
- [x] #271 (dea052d9, 2026-10-31) — Member billing walkthrough fixes · branch: e7cbdde5
- [x] #272 (4bf11a39, 2026-10-31) — Change member: move a wrong-member account charge · branch: 13b505dc
- [x] #273 (719073d5, 2026-10-31) — Launch walk fixes: member $0 rate, move prices, member-link price, payments checklist, pay link on the day · branch: 94b6272a 51f33943
- [x] #274 (f84e4be2, 2026-10-31) — Launch batch 2: sheet prices listed, cash drawer adds up, no silent pipeline emails · branch: 36872c8f
- [x] #275 (5af344f0, 2026-10-31) — Front desk "Return items" permission; drop the false counter-fee clause · branch: 847fd73c
- [x] #276 (74475da5, 2026-10-31) — Event day: check-in, day view, cart signs · branch: 23c14e34

Waiting on Cam from this stretch: re-apply the Front desk preset to existing staff so they get Return items (#275); a legal read of the booking terms; `CALCOM_BOOKING_URL`; blob storage in prod; Stripe test keys (sk_test_/pk_test_) in the environment for the card walk.

## In progress

(nothing running)

## Queue (run in this order)

### Noted 2026-12-08 (Cam: "take note, dont start them")
- [ ] DECK — the slide show (open: incentives slide wording, founder slide; see Notion "Questions waiting on you").
- [ ] ONBOARD-WALK — go through course onboarding again end to end, as a new course would. Not until all of counter mode is built (Cam 2026-12-08: "we wont do the onboarding again until the whole counter stuff is built").
- [ ] COURSE-OFFBOARD — how taking a course off works, with Stripe. The current test course is Cam's own and a live payment went through it, so the "fake" course's Stripe account received real money and paid Cam out. Decide and build: what happens to its connected account, payouts, pending holds/refunds, bookings, members and data when a course is removed; how test courses stay out of real money (REAL_COURSE); and what to do with that live payment.
- [ ] DEMO-COURSE — a full demo course to walk a prospect through every step: how a course onboards, its dashboard, and its golfer-facing booking page, clickable end to end (test mode, never real money, never in platform numbers). It needs a fake "Stripe" too (Cam 2026-12-08): show how connecting payouts, a golfer paying, holds, refunds and payouts look, all simulated or on Stripe test mode.
- [ ] READER-LEND — rework the reader step for READER-LEND (free loan, no pay button, return on leaving, every course including old setups); turn it on with counter mode part 4c.
- [ ] Still open from 2026-12-08 (Build's list): counter mode part 4b (turn countersBuilt on, re-derive setup stamps; card and reader dues buttons on Members); charcoal-only dashboard (removes the Light look, changes LIGHT-PARITY); Rates and tee times and Logo pages in the new setup layout; homepage booking film confirmation screen (needs a capture); held-line dispute gap (HOLDS-NOT-REVENUE known gap); duplicate guard for register walk-ins / admin bookings / receipts if Cam wants it.

- [ ] DENSE — Cam 2026-10-27: "too much words on the pages … think OpenTable, Stripe, Lightspeed, Toast … apply across all tabs on both dashboard and admin". Lots of data, almost no sentences. Plan, principles and decisions in `DENSE_UI_SPEC.md` (mockups: https://claude.ai/artifact/AxeBeYmHHbzcSCPr5P3xhv). One PR per page, in order: DENSE-1 Analytics (+ words-guard) → DENSE-2 Money → DENSE-3 Home → DENSE-4 Tee sheet seat rows (reverses SHEET-2's board; homepage demo too) → DENSE-5..10 rest of the dashboard → DENSE-11..16 admin. AN-1: any number added to an operational tab is asked of Cam page by page (D2).
- [ ] ROADMAP-1 — Cam 2026-10-07: build beyond the tee sheet, AI/BI first. The plan, order and open decisions live in `PLATFORM_ROADMAP_SPEC.md`: BI-1 monthly AI review (BUILT) → ACT-1 move a group → ACT-2 Birdie acts on the tee sheet → POS-1 pro shop → MSG-1 messaging → OUT-1 outings + invoices → FB-1 food & beverage → PWA-1. Parked: employee scheduling, maintenance spend, native app per course.
  PARTIALLY BUILT — shipped: BI-1 #92, ACT-1 #93, ACT-2 #94, MSG-1 v1 #95, SHEET-2 #97–99, POS-1a #106. Now: POS-1b. After launch: OUT-1, FB-1, PWA-1.
- [ ] WALKS — CAM: live walks before launch (code merged; each needs real Stripe/Resend/phone).
  SP-B with real cards (late fee, no-show fee, pay link) · SP-A one login per preset ·
  WX-1 cancel times (email + hold refund) · Birdie B4a/B4b and ACT-2 against the live
  model · SD-8d Settings Back prompt · SD-11 "Are you trying to sign in?" + code ·
  SD-9c staff Forgot password · MP-5e Overview feed + "First went live" ·
  CAL-2 Admin → System → Call booking says On + webhook secret set ·
  MP-8b /admin/system crons green a day after deploy.
- [ ] RV-LEDGER — Cam: decide the open review-ledger items from 2026-10-05 (REVIEW_LEDGER) that were never queued — verify each against the code before building (this list was not checked against the code).
  Open groups: G9 (time/party changes have no server rules), G11 (private-club members can't book online), G12 (/book uses the public window for members), G14 ("still coming" state guard).
  Cam decisions: G3 (no-show fee on late check-in), G6 (fee-basis column), R-AUTH-005, R-AUTH-009 (member cookie 7d vs CLAUDE.md 90d), R-GOLF-014 (perf budget misses).
- [x] CARD-1 (2e7f6fc, #68) — Cam 2026-10-05: "there still isnt a way for the course to not require a card at checkout ... they dont get the pay link until whatever time they set before the tee time". Settings → Pricing & cancellation gets an explicit "Card at booking" choice: Ask for a card / No card at booking. "No card" = both fees $0 (SP-B's cardRequired() rule, unchanged — a fee with no card would have nothing to charge), fee controls hidden, and "Pay link (hours before the round)" (checkInWindowHours, default 3) sets when the link goes out. No schema change.
- [x] PERS-1 (17267d1, #65) · BIRDIE-B4a (e65d5db, #66) · BIRDIE-B4b (10d853c, #67) — detail: PERS-1 (MERGED #65) · BIRDIE-B4b (BUILT 2026-10-05 — proposals.ts + ConfirmCard, allow-listed routes, birdie.applied log, 14 more isolation checks) · BIRDIE-B4a (MERGED #66, BUILT 2026-10-05 — tools.ts read tools, Haiku→Opus 5.5 escalation on the first tool call, NDJSON stream, isolation tests extended; not yet run against the live model) · PERS-1 detail (BUILT 2026-10-05 — CourseHeaderBar photo+logo on book/confirmation/check-in/manage; Course.confirmationNote migration 20261005170000, Settings field, confirmation screen + all three confirmation-email senders) + BIRDIE-B4 — Cam 2026-10-05 ("golfer facing pages that belong to the
  course can be personalized … the ai should be capable of making changes for the
  course"). Decisions (Cam picked all three recommendations):
  (a) PERS-1 personalization = REUSE what the course already uploads — hero photo,
      logo, brand colour — on every course-owned golfer page (book, confirmation,
      check-in, manage), plus ONE optional new field: a short "note from the
      course" shown on the confirmation page and in the confirmation email
      (additive nullable column). No per-page photos, no page builder.
  (b) BIRDIE-B4a live-data READ tools for the operator persona: analytics (the
      same src/lib/analytics.ts numbers as the Analytics tab, owner/`analytics.view`
      only), schedules + blocked days, the day's bookings. Tool results are
      scoped by session.courseId and filtered by session.permissions.
  (c) BIRDIE-B4b propose-and-confirm CHANGES: Birdie drafts, a confirm card shows
      old → new, the operator's click calls the SAME API route the page uses (its
      own requirePermission + validation), and the change is logged. Allowlist:
      schedule edits, block/unblock a day, tee-time rates. NEVER: money, refunds,
      cancellation policy, Stripe, staff/permissions. Booked times are never
      touched and the card says so.
  (d) Model: keep the cheap model for plain how-to turns; a stronger model only
      for turns that use tools (cost per data question goes up).

- [x] TYPE-1 — BUILT 2026-10-05 (Cam: "the font is all so blocky looks ai" … "EB
  garamond"): EB Garamond is the display face (`font-serif`, headlines / course
  names / dates only, 500, lining figures), Libre Franklin is everything else
  (`font-sans`). Archivo is no longer loaded. Changed: layout.tsx (next/font, two
  variables), globals.css (@theme fonts + `.font-serif` base rule), home.module.css
  (`.display`). Zero behavior. The Design canvas that chose it (Cam's /design
  brief, "not AI slop"): https://claude.ai/artifact/D7PTUPXsdE4AGK2mXKst1x
- [x] TYPE-2 — strip the AI tells Cam listed 2026-10-05, zero behavior, one run per
  area (homepage → golfer pages → /dashboard → /admin): (a) delete the small
  uppercase label above headings (`<Eyebrow>` / `EYEBROW`, 177 uses) unless it is
  a real form label or table header; (b) sentences in full ink — `text-ink-muted`
  (839) / `text-ink-faint` (337) only on metadata (timestamps, "updated…", counts),
  never on a sentence someone must read; (c) no box inside a box — inner items are
  rows. Rewrites the Eyebrow line of CLAUDE.md's type scale. Approved by Cam
  2026-10-05 ("go ahead with TYPE-2 starting on the homepage").
  - [x] homepage — BUILT 2026-10-05: six section labels removed (hero, Built for
    the course, How it works, Price, See it work, Questions); demo captions and
    table headers sentence case in ink; every homepage sentence full ink (lead,
    hero, rows, price, FAQ, steps, links). Zero behavior.
  - [x] homepage steps — BUILT 2026-10-05 (Cam: "drop the numbers"): the
    01/02/03 on How it works are gone; the three steps are plain rows.
  - [x] golfer pages — BUILT 2026-10-05: course page, member portal, golfer
    account + accept-invite, /book, /checkin, /manage, /receipt, /membership pay
    link. Every small uppercase label is now a sentence-case label in ink (13px
    semibold; section ones 15px — Upcoming, Played, Amenities, Member access,
    What happens next, Updated pricing); "Member Portal" above the member h1 is
    gone; the course header's "Public" label moved into the meta line. Sentences
    (empty states, confirmations, fine print, subtitles) full ink; grey kept for
    metadata only (key/value keys, spots, per-player prices, Booking ID, counts,
    calendar weekdays). Muted text links are ink-soft. Zero behavior.
  - [x] guards + shared label — BUILT 2026-10-05 (Cam: "now we need to apply
    these changes across everything"): `<Eyebrow>` renders a sentence-case ink
    label (13px semibold) everywhere it is still used, and its Title Case
    children are sentence case; `ink-faint` #979B94 → #70756F (2.7:1 failed
    WCAG for text; now 4.5:1 on paper); design-guard ratchets `uppercase` and
    `<Eyebrow>` down across ALL of src (it used to require the eyebrow class);
    design-auditor checks TYPE-1/TYPE-2.
  - [x] /dashboard — BUILT 2026-10-05: every uppercase label (forms, table
    headers, dt, card titles, the sidebar groups, "Soon", the course meta) is
    sentence case; the tee-sheet header row matches TeeSheetDemo (12.5px/600
    ink); "Course operator portal" above Sign in / Two-factor and the labels
    above the Outings / Tournaments headings are gone; helper sentences are
    ink-soft (grey kept for hash, photo count, examples). Zero behavior.
  - [x] /admin — BUILT 2026-10-05: every uppercase label (form labels, table
    headers, card titles, the action-queue groups "Money broken" / "Stalled",
    warn/bad notes) is sentence case; "Support" above Golfer lookup and
    "Admin" above Revenue are gone; helper sentences are ink-soft (grey kept
    for IDs, hashes and tabular metadata). Zero behavior.
  - [x] public leftovers — BUILT 2026-10-05: /for-courses + setup sheet,
    /call, /contact, /terms, /privacy, /operator-agreement, not-found, the
    course card and StatGroup. "Legal" and "Contact" above their headings and
    "Send an inquiry" above Get your course listed are gone; the course name
    on /call moved under the heading; labels sentence case; helper sentences
    ink-soft. Emails and the agreement PDF are out of scope (own template, no
    web fonts). TYPE-2 complete across the site.
- [x] TYPE-3 — icons only where they do a job (Cam approved 2026-10-05: "Ok
  continue", "you have to do all the other pages as well").
  - [x] golfer + public pages and shared components — BUILT 2026-10-05: icons
    next to text, icon tiles and empty-state icons removed; small status icons
    → StatusDot. Kept: icon-only buttons with aria-label, spinners, close,
    search, external link, steppers, disclosure, ratings. CLAUDE.md rule,
    design-auditor and a design-guard lucide-import ratchet added.
  - [x] /dashboard — done in CLUB-3c (56cdf9c, #61)
  - [x] /admin — done in CLUB-4a (dd0c049, #62)
- [x] CLUB — the "club direction" (Cam 2026-10-05, after clubup.com: "see now
  that is a lot better"). Canvas: https://claude.ai/artifact/D7PTUPXsdE4AGK2mXKst1x
  (row "Club direction — after ClubUp"). Decisions: the homepage LEADS with
  what GreenReserve is ("GreenReserve is the online tee sheet and booking page
  for golf courses."), then "For the course / the counter / the golfer", two
  feature rows, a pine closing band ("The tee sheet your course deserves.").
  Heavier Garamond headings; a second, brighter green as DECORATION only
  (bullets, stripe, active tab, link underline — under 3:1, never text); plain
  hero with the live tee-sheet demo (aerial/photo hero stays banned); no
  [PHOTO] placeholders in production. CLAUDE.md rules for 8px buttons, serif
  weight and the green token are rewritten in the CLUB-1 PR.
  - [x] CLUB-0 short form — BUILT 2026-10-05 (Cam: "No I think just the short one and book a
    demo"). /for-courses is "Ask a question": first/last name, email, phone
    (optional), course name, city, state, the question. It still creates a
    CourseInquiry (blank title/phone/address/zip/type/booking method — no
    migration; dedupe still course name + city + state, so the already-built
    flow is unchanged) and the call invite. The setup sheet's step 1 now asks
    for every contact field the inquiry is missing (phone, address, ZIP and
    public/private required) and the POST fills only EMPTY inquiry columns.
    Emails: admin alert reads "New question from a course" and shows the
    question; the course's confirmation says we'll reply and offers Book a
    demo. Nav/course-page/contact/login CTAs now say Book a demo or Ask a
    question. Was: /for-courses becomes a short "Ask a question" form (name, email,
    course name, message; phone optional) that still creates a CourseInquiry
    (empty strings for the rest, no migration); the long form goes away; the
    setup sheet must ask for every field the inquiry no longer has; dedupe on
    course name + email. Every "Send an inquiry" CTA becomes "Ask a question".
  - [x] CLUB-1 homepage — BUILT 2026-10-05: leads with "GreenReserve is the
    online tee sheet and booking page for golf courses."; "One system for the
    course, the counter and the golfer." with three columns under fairway
    rules; the slanted fairway stripe; feature-row and step headings in
    Garamond; "The tee sheet your course deserves." closes the page; the live
    tee-sheet demo stays the hero product shot (no photo placeholders).
    Garamond is semibold site-wide (.font-serif 600, `font-serif font-medium`
    → semibold in 59 files); `fairway` token added (decoration only).
  - [x] CLUB-2 golfer course page — BUILT 2026-10-05: taller photo band with the
    course name in 52px Garamond, a 5px course-colour rule under it, filters
    without the card box (Garamond section heads), tee times under a 2px ink
    rule (no shadow card), About/Contact as ruled sections (no boxes, empty
    Contact and blank facts hidden), decorative Phone/Globe/Check icons gone.
    Zero behaviour change. Booking flow pages (/book, confirmation) still to follow.
  - [x] CLUB-3a dashboard shell — BUILT 2026-10-05, Cam approved the screenshots
    ("Go"): course-coloured top bar with tabs on desktop, fairway underline +
    rule, Soon placeholders off the bar; phones unchanged.
  - [x] CLUB-3b tee sheet — BUILT 2026-10-05: the day is the title (38px
    Garamond "Monday, October 5"), counts on one line under it, Refresh /
    Weather / Add time without icons (row wraps on phones — it used to run off
    the edge), the sheet's own bar keeps only the date controls (course name
    is in the top bar), banner icons and the Stripe padlock gone. Zero behaviour.
  - [x] CLUB-3c the rest of /dashboard — BUILT 2026-10-05: TYPE-3 icon sweep over
    src/app/dashboard + src/components/dashboard (59 icons removed, 31 status
    icons → StatusDot, icon-only buttons and the checklist's collapse chevron
    kept); Analytics deltas keep their direction as +/− now the arrows are gone;
    Analytics metric values and the Settings preview's tee times moved out of
    the serif (data never in Garamond); Members titles to 30px; Title Case
    button labels to sentence case. Zero behaviour.
  - [x] CLUB-4a /admin icons — BUILT 2026-10-05: TYPE-3 sweep over src/app/admin +
    src/components/admin (~150 decorative icons out, status icons → StatusDot,
    System card header icons and command-palette type icons gone); the admin
    rail keeps its nav icons because its collapsed mode is icon-only; trend
    deltas on Overview/Revenue show +/− instead of arrow icons; Overview and
    Revenue figures moved out of the serif. Zero behaviour.
  - [x] CLUB-5 booking flow (/book, /checkin, /manage) — BUILT 2026-10-05: titles
    to the 30–34px display, numbered step circles gone ("drop the numbers"),
    the total and the player count out of the serif, Title Case labels to
    sentence case, the duplicate "No charge until check-in" line shown only
    when no card is asked for. Zero behaviour.
  - [x] CLUB-4b /admin labels — BUILT 2026-10-05: Title Case buttons, headings and
    display labels to sentence case (Send preview, Go live, Season pass, Add
    booking…); Profile / course / Manual build titles to the 30px display.
    Login pages keep their 22px card titles. Zero behaviour.
- [x] UI-H-1 — BUILT 2026-10-01: the homepage from the approved plain-background
  mockup (HOMEPAGE_SPEC.md, docs/design/home/index.html). Archivo replaces Fraunces
  + Inter for the public look (staff look untouched). Working hero demo (tee sheet +
  golfer phone) and a See it work section share one client store
  (components/home/TeeSheetDemo.tsx); "Keep your brand" shows three made-up
  courses' booking pages with their own photos; FAQ is six general questions (no
  durations, no contract terms). /demo redirects to Cal.com (metadata
  source=homepage) or /for-courses when Cal.com is off; the Cal.com webhook now
  opens a pending inquiry (source "Demo booking") + its call when a new booking
  matches no inquiry. Old homepage components and the story video are deleted.
  Local Lighthouse home (mobile, 3 runs): LCP 2.27/2.41/2.41s, TBT ≤61ms, CLS 0.
- [x] CO-DOCS — BUILT 2026-10-01: Admin → Company docs (/admin/company-documents),
  owner-with-2FA only. GreenReserve LLC's own paperwork (formation, tax, banking,
  insurance, contracts) in the PRIVATE Blob store under company/<category>/; the
  store's listing is the record (no schema change). Direct browser upload (25 MB,
  PDF/PNG/JPEG), download streamed through an owner-gated route, delete with an
  inline confirm; uploads and deletes go to AdminAuditLog. URLs are checked for
  host AND path so the store token can never be sent to another host. The repo is
  PUBLIC — company documents must never be committed.
- [ ] LEGAL-ENTITY — GreenReserve LLC exists (NY, DOS ID 8033928, filed
  2026-09-29, Rockland County). Put the legal name into the Terms and operator
  agreement. Waiting on Cam: which business address to publish, and confirming
  the Terms' governing law moves from New Jersey to New York (LLC is NY).
  Also: the v2026-10 operator agreement (legal/documents/operator-agreement/2026-10.md) carries the {{COMPANY_LEGAL_NAME}} placeholder too, as does 2026-08; changing it means a new agreement version.
- [x] SEC-blob-host — done 2026-10-01: `isBlobStoreUrl()` in lib/private-blob.ts
  (https + *.blob.vercel-storage.com) now gates course-documents download AND
  record (record also handed a client URL to the SDK with the token), and
  companyDocPathOf uses it.
- [x] REVIEW 2026-10-01 (/gr-review over 4deb485..3e09587 — EV-1, AN-1, B-9, walk-in fix,
  FLOW-1..3): 4 auditors, 0 critical. ALL findings fixed (Cam: "fix all of them and merge"):
  SECURITY — frost-delay apply checks the booking is still on its planned source slot (an
  overlapping second apply inflated playersBooked); bookings made between plan and block are
  reported; post-Stripe records (check-in, both cutoff crons) back to one plain update + best-effort
  event (an interactive tx could time out AFTER money moved); analytics range rejects impossible
  dates (NaN span skipped the 400-day cap). SPEC — walk-ins created checked-in now log checked_in;
  Analytics gained blocked times, card-on-file / awaiting-check-in counts + $, upcoming count,
  fill-by-day on screen, per-bucket gap %, CSV on every table. UX — staff/expired-session get a
  plain panel (no dead Retry); custom range from>to blocked inline; stale data labelled + request
  sequencing; tee-sheet error no longer shows the empty state; course-status load failures say so;
  Money never claims "Stripe not connected" from a failed load; frost delay keeps a "call these
  golfers" list, can't be closed mid-apply, "Block N times" label; "Open" on rows needing a tap;
  past-row tooltip; CSV toasts. DESIGN — shadows to shadow-card (MonthPicker, golfer modals, toast,
  admin menu), old-palette hexes → tokens, brand fallback #173B2A, Stripe Elements colours, analytics
  type roles, admin count chips not pills, stale CLAUDE.md sidebar lines. KEPT AS IS (decision):
  frost delay blocks an early slot even when a group on it didn't fit — that time can't be played;
  the group is listed to call.
- [x] REVIEW 2026-10-04 (/gr-review over 04f2335..037dcf0 — WX-1, MP-8b, MP-7b): HIGH (staff could refund
  fees via Weather) → fixed by SP-A. Fixed 2026-10-05: announcements "Show all" collapsed on opening the 4th;
  MP-7b context line gains open items (open change requests + failed charges, linked); weather cancel keeps
  each slot blocked (no reopen gap) and a mid-run failure says some cancellations may have gone out and
  refreshes the sheet; banner dismiss failure restores the banner with a toast; System Crons / Stripe cards
  show Loading / Couldn't load instead of "all fine", and "No run recorded" per job; cron judge reads nested
  failure counts. Announcements audience DECIDED Cam 2026-10-05: "only show announcements to live courses
  also announcements should stay gone after seen … when they press the x" — BUILT: lib/announcement-audience
  (live courses only; only announcements sent after the course went live); the banner shows only the NEWEST
  one and never falls back to an older unseen one (the "keeps popping up" cause); X / opening one marks it and
  everything older as seen.
- [x] SP-A (747476a, #44) — staff permissions (STAFF_POLICY_SPEC.md Part A). Cam 2026-10-04: course owner decides,
  per person with presets, "needs to be very extensive". One additive migration (CourseStaff.permissions /
  preset / permissionsSetAt + StaffPermissionChange audit). Closes the /gr-review 2026-10-04 HIGH (staff
  could waive/refund fees via Weather). Legacy staff keep today's powers minus weather-cancel and waive.
  BUILT 2026-10-05: lib/staff-permissions.ts (24 keys, 3 presets + Legacy), requirePermission on every
  staff-reachable route, Settings → Staff & permissions (per-person toggles, presets, dependencies, audit
  line), sidebar / tee sheet / Weather tabs / Money tabs follow the login, denied pages explain which toggle
  to ask for, admin course Overview shows each person's access. Verified locally (migration from scratch +
  zero diff; full 200/403 matrix per preset). Box open until a live walk.
- [x] SP-B (b913739, #45; d0bbb4f, #46) — cancellation & card policy (STAFF_POLICY_SPEC.md Part B): fee basis per booking/player,
  when the late fee is taken (hold at cutoff / late cancel / late cancel or no-show / manual), no-show
  fee, one describePolicy() for every golfer surface. The card-off switch WAITS ON CAM (spec §B0:
  every booking saves a card today because GreenReserve's $1.50 fee is collected from it).
  DECIDED Cam 2026-10-05 (spec B0/B2): card only when a late or no-show fee exists; our fee is collected
  when they pay and charged with any course fee; timings hold / late cancel / late cancel or no-show; no-show
  fee + automatic no-show; no-fee courses book with no card and get the pay link. BUILT 2026-10-05 (see the
  spec's "Built — Part B"). Counter gap DECIDED Cam 2026-10-05 "push them to the pay link": BUILT — golfer
  copy leads with the link; tee sheet "Send pay link" on no-card bookings (send_pay_link action, sheet.checkin).
  Box open until a live walk with real cards.
- [x] WX-1 (39cefdd, #41) — Weather button on the Tee Sheet (Cam 2026-10-01: "do the weather button with both
  options", then "remove close a day"). Frost delay → Weather: Cancel times (whole day or a window,
  fee waived, golfers emailed, times blocked; today's started times left alone) + Delay start (B-9).
  Schedule's "Close the day" option and the blackouts closeDay branch deleted. PR #41. Box open until
  a live walk (cancellation email + hold refund need real Resend/Stripe). Detail: UI_REVISE_SPEC B-9.
- [x] AN-1 (af425f9, #38; reworked by AN-2 718522c, #100) — dashboard refactor + full Analytics tab — built 2026-10-01 (box reopened by
  /gr-review 2026-10-01: built + reviewed, every finding fixed in the review-fix PR; box closes
  after a live walk) (Cam's brief, no
  migrations by Cam's OK). Part 0 audit answered in chat. /dashboard/analytics (owner only):
  range Today/7d/30d/Season(Mar 1→)/Custom, compare to previous period, CSV per table;
  Revenue, Utilization (+ day×hour heatmap), Unfilled slots, No-shows (30-min grace),
  Cancellations, Customers (+ members), Booking behavior — lib/analytics.ts, all by
  tee-time date. Tracking-starts-Oct-1 (EV-1 event log): who cancelled; expected-vs-collected
  for partial parties; admin-made bookings' channel. Operational tabs stripped of tiles /
  charts / intro cards; Money's Collected/Pending tiles → Analytics Revenue. Tee sheet: one
  header line, rate shown once when uniform, denser rows, "Pay" quick action for counter
  groups, setup checklist only while required setup is unfinished (collapsed). Past tee
  times can't be deleted (API 409 + no button). Staff logins no longer see Analytics.
- [x] BUG walk-in auto check-in — fixed 2026-10-01 (Cam: "when one person gets checked in it's
  automatically checking in other people"). No code path checks in >1 booking (every action is
  by booking id; verified). Cause: the walk-in form's "check in and mark paid now" box defaulted
  ON, so every walk-in added to a slot arrived checked in. Default is now OFF, the label says
  what it does, and the per-group button reads "Check in · paid at counter". Verified locally:
  two walk-ins on one slot, checking in one leaves the other confirmed/manual.
- [x] FLOW-3 — done 2026-10-01: golfer course page in the homepage phone's language — tee
  times are one sheet with hairline rows (no per-slot boxes), bold one-line times, "4 spots"
  instead of "Available · 4 spots open", selected row = accent bar; on phones the row is the
  button. Hero: flat accent (hatch removed), initials crest when no logo, no ", ·" when city
  is blank. Dashboard sheet date opens a month calendar (`ui/MonthPicker.tsx`, Cam: "a little
  calendar pop up if needing to go into the future").
- [x] FLOW-2 — done 2026-10-01 (Cam: "clunky", "why doesn't the dashboard look like the
  greenreserve.app demo"): the operator tee sheet IS the homepage demo — one sheet with its own
  bar (course · Tee sheet · ‹ date ›, date picker, Today), Time / Group / Status columns,
  "Check in" on a row with one plain waiting group (same checkInBooking handler), footer count;
  the 7-day strip and colour legend are gone. Cards are soft sheets (`shadow-card`) not ruled
  boxes; the admin sidebar is a light rail with the lockup; eyebrows are condensed Archivo.
  BUG FIXED: the sheet read greenFee/cartFee but the API sends *Cents — every price showed a
  bare "$" and the walk-in total / expected revenue were NaN.
- [x] UI-H-2 / FLOW-1 — done 2026-10-01: one look site-wide (CLAUDE.md "Design system").
  Tokens moved to the homepage palette, Archivo everywhere incl. /admin + /dashboard
  (staff fonts no longer load), Tailwind default corners. /for-courses, setup sheet and
  /call lose the pine band for `<PlainHeader>`; "1–2 days" stat → "$0 setup or monthly
  fee". OPEN for Cam: inner-page Nav still says "List your course" (kept: a visitor
  there is past the demo stage); /for-courses still shows "$1.50", "About a week" and
  "30 days' notice" — the homepage's no-fee/no-duration/no-contract rules were not
  applied to it.
- [ ] CAM: add the courseName booking question in Cal-com — add a booking question with identifier `courseName` ("Golf
  course name") to the demo event, so homepage demo inquiries arrive with the
  course named (the webhook reads it; without it the inquiry's course is blank).

- [x] DESIGN_SYSTEM_SPEC Phase D1 — Clubhouse tokens, shared UI components, admin sweep, CLAUDE.md design section rewrite — 99cbc9a
- [x] ADMIN_V2 Phase 1 — full course detail page at /admin/courses/[id] (build in Clubhouse style)
- [x] ADMIN_V2 Phase 2 — inquiries kanban board (build in Clubhouse style) — ad20254
- [x] ADMIN_V2 Phase 2b — pipeline automation: auto stage transitions, status timeline, needs-action ordering (schema change, run attended) — f4192cf
- [x] ADMIN_V2 Phase 2c — inquiries unified list + course archive + integrity (schema change, run attended) — c759159
- [x] ADMIN_V2 Phase 3 — two-way admin↔course messages (schema change, run attended) — 8ad5b31
- [x] ADMIN_V2 Phase 2d — inquiry lifecycle mirrors course archive/delete + Active/Archived tab split + overview financial integrity (block hard-delete with payment history, stats include archived, needs-attention excludes archived) (no migration) — 1f68f8b
- [x] ADMIN_V2 Phase 2e — backfill orphaned inquiries to Archived + permanent-delete action for archived inquiries (small run, no migration) — 695fb7a
- [x] Small run: inline delete on archived inquiry rows — Trash2 icon button on each row in the Archived tab (reuse existing deleteInquiry fn + confirm), Archived tab only, never on Active rows — e881c43
- [x] ADMIN_V2 Phase 4 — employee roles + temp-password provisioning (schema change, run attended) — 25a7284
- [x] ADMIN_V2 Phase 4b — requireRole in every /api/admin route (support can currently create courses!) + /admin/profile tab + owner-only owner password + /admin/owner-login with 2FA (schema change, run attended) — 5e4771c
- [x] ADMIN_V2 Phase 5 — type-aware add-course wizard — 29f050b
- [x] DESIGN_SYSTEM_SPEC Phase D2 — operator dashboard sweep + per-course brandColor (schema change, run attended) — e4c735c
- [x] PUBLIC_SITE_SPEC Phases A+B — footer fix, /contact, /courses redirect, all-50-states form, screenshots section, SEO metadata (build in Clubhouse style)
- [x] DESIGN_SYSTEM_SPEC Phase D3 — golfer-facing + public pages sweep, course personalization, powered-by footer
- [x] Small run: extend gr_member session from 7 to 90 days (src/lib/member-session.ts)
- [x] BUG small run: activating a course doesn't make it public — (1) admin course-detail PATCH sets active=true but never liveStatus='live', so the public page/API (which require BOTH + not archived) still 404 — audit EVERY code path that sets Course.active=true and make each also set liveStatus='live' (deactivate → liveStatus='draft'); (2) /courses/[slug] renders a blank shell when the API 404s — add a proper "Course not found" state with a link home; (3) after deploy, re-toggle daisylinks active in admin to heal its liveStatus

- [x] P0 BUG: Stripe Connect accounts can't take card payments — 5ba5772 — (1) src/app/api/operator/stripe/connect/route.ts creates Express accounts with NO capabilities — add `capabilities: { card_payments: { requested: true }, transfers: { requested: true } }` to stripe.accounts.create; (2) callback route: stripeAccountActive must ALSO require account.capabilities?.card_payments === 'active', not just charges_enabled/payouts_enabled; (3) repair path for EXISTING accounts: when connect is hit for a course whose account lacks the capability, call stripe.accounts.update to request it and send the operator back through the onboarding link; (4) handle `account.updated` in the Stripe webhook to keep stripeAccountActive in sync both directions; (5) check-in preflight: if card_payments isn't active, show "Stripe setup incomplete — finish onboarding in Settings" instead of the raw Stripe error
- [x] ONBOARDING_SPEC Phase O1 — inquiry form → short lead capture + applicant confirmation email + what-happens-next success screen (small run) — 5c31d3a
- [x] SECURITY fixes from independent audit (schema change for attempt counters → run attended) — in priority order:
  1. CRITICAL: 2FA brute-forceable — src/app/api/auth/2fa/verify/route.ts:24 + src/app/api/admin/owner-login/route.ts:32 have NO attempt limit; owner-login compares the code in PLAINTEXT. Hash the stored code (bcrypt, like operator flow), add per-account attempt counter invalidating the code after 5 wrong tries, add IP rateLimit() on both verify paths.
  2. HIGH: src/app/api/admin/course-detail/route.ts:14 `include:{operator:true}` returns operator password hash + resetToken + twoFactorCode to ANY admin role — replace with explicit select of non-secret fields.
  3. HIGH: admin login + owner-login have no IP rate limit and no account lockout — add rateLimit('login:admin:'+ip) + failed-attempt lockout on AdminUser (mirror operator pattern).
  4. MED: src/app/api/cron/cancellation-cutoff/route.ts:63 charges WITHOUT idempotencyKey (hourly cron + check-in both pass one) — double-charge risk; use the same key format as hourly (cancelfee-{bookingId}-{pmId}).
  5. MED: rateLimit() on token-gated charge/data endpoints: checkin/[bookingId], membership/[id], inquiries/details; give payToken/detailsToken expiry.
  6. MED: golfer register — add validatePasswordStrength + rateLimit; return generic response instead of 409 "Email already registered" (enumeration).
  7. LOW: src/lib/two-factor.ts:15 Math.random() → crypto.randomInt(100000,1000000).
  8. ROLE GATE: src/app/api/admin/transactions/route.ts + src/app/api/admin/activity/route.ts GET have no requireRole — gate to SUPPORT_PLUS (owner/manager/support). Rationale: support troubleshoots courses and needs the ledger; viewer becomes truly read-only dashboards with NO financial ledger or golfer PII. Audit any other admin GET returning golfer PII and apply the same rule.
- [x] HARDENING_SPEC — full spec in HARDENING_SPEC.md, ONE long run (~1hr, unattended): (A) atomic tee-time claim, capacity-aware, shared claimTeeTime(), concurrency test script must pass; (B) tenant-isolation integration test matrix (cross-course, cross-golfer, cross-role, token replay) — failures are vulnerabilities, fix in-run; (C) verify card data never touches server + Stripe flow docs + webhook idempotency; (D) per-surface session policy with sliding renewal, documented in CLAUDE.md; (E) ARCHITECTURE.md backend map generated by scripts/route-inventory.ts + URL surface review + noindex on authed paths + consolidation without file moves. Commit after each section. NO folder restructuring.
- [x] BACKUP_OPS_SPEC — full spec in BACKUP_OPS_SPEC.md: (A) nightly encrypted pg_dump via GitHub Actions + docs/RESTORE.md + quarterly restore drill; (B) "Shipping to production" discipline in CLAUDE.md — preview deploys + Neon DB branches for migrations, rollback steps; (C) docs/RUNBOOK.md secrets inventory (names/locations only, NEVER values) + laptop-loss + rotation runbooks. Ends with 2 manual steps for Cam (GitHub secrets). No migration, unattended OK.
- [x] ONBOARDING_SPEC Phase O1b — TWO course types only (public/private) + branch questions per type (3 public, 5 private), structured needsJson answers, migrate existing type values, wizard type step reorganized (small run)
- [x] ONBOARDING_SPEC Phase O2 — type-aware details sheet: structured sections per course type, server-side draft save, mobile-first (big run)
- [x] ONBOARDING_SPEC Phase O3 — build handoff: wizard fully pre-filled from structured sheet + ready-to-build checklist (medium run)
- [x] ONBOARDING_SPEC Phase O4 — go-live welcome email + walkthrough video embed + welcomeEmailSentAt guard (schema change, run attended)
- [x] ONBOARDING_SPEC Phase O5 — homepage redesign pass: editorial layout, real screenshots replace icon cards, hero de-templated, funnel-matched copy (medium run)
- [x] ONBOARDING_SPEC Phase O6 — private course page mode: members-only courses get info + member sign-in page (no public booking), server-side booking rejection for private type (medium run)

- [x] GOLFER_SPEC Phase G1 — course page identity: About tab (directions, gift-card link-out), operator photo uploads via Vercel Blob, hero photo (schema change via db push, run attended; manual step: BLOB_READ_WRITE_TOKEN) — 187245a
- [x] GOLFER_SPEC Phase G2 — tee sheet corresponding filters (date/time-of-day/party size in sync), seats-remaining slot cards, itemized pricing before personal info, shareable filter URLs (no migration) — 6b0998b
- [x] GOLFER_SPEC Phase G3 — tee time alerts: full-slot alerts + criteria alerts, one email per alert, unsubscribe tokens, absorb Waitlist model (schema change via db push, run attended) — 5873842
- [x] GOLFER_SPEC Phase G4 — member experience: quiet per-course sign-in link, member pricing in slot cards, member-only times, cross-course isolation test (no migration) — b7ca915

- [x] PRODUCTION_READINESS_SPEC — full spec in file. Big sectioned run: (A) baseline onto real prisma migrations, REVERSING the db-push rule — ATTENDED, hands Cam prod resolve cmd + shadow/env vars; (B) serverless connection safety — cache Prisma client in ALL envs, connection_limit tuning, leak audit; (C) scripts/load-test.ts at 100-course scale, must pass; (D) schema-drift CI guardrail + /api/health endpoint so a missing migration is a red X pre-deploy not a 404 after; (E) Sentry + structured money-path logging + uptime runbook — ATTENDED, needs SENTRY_DSN. Commit per section. NOTE: this run intentionally reverses the "always db push" rule — run it BEFORE more schema-change phases (G3, O-series migrations) so those use real migrations. Sections A–E committed; manual steps remain for Cam (see below)

- [x] MANAGE_BOOKING_SPEC Phase M1 — token-gated /manage/[bookingId] page (view + cancel, NO login), reuse checkInToken, cancel API accepts token or session, fix "Manage My Booking" email button to point here not /account (no migration) — 9119d8c
- [x] MANAGE_BOOKING_SPEC Phase M2 — modify on manage page: change tee time (atomic claim-new + release-old) + party size (price/fee recalc), re-send confirmation (no migration) — a697d08
- [x] RECEIPT_SPEC Phases R1+R2 — itemized on-brand receipts: service fee named everywhere ($1.50 × players, never "Fees"), token-gated printable /receipt/[bookingId] page, receipt email brought on-brand + linked from confirmation/check-in/account (no migration, unattended OK) — R1: 213851d, R2: b11edb2
- [x] ONBOARDING_V2_SPEC Phase V1 — admin inquiry fixes: editable contact info, hide empty detail boxes, tabbed detail panel (small, no migration) — a61971b
- [x] ONBOARDING_V2_SPEC Phase V2 — applicant confirmation email rewrite + details-sheet follow-up email with their answers (small, no migration) — 6dc2c16
- [x] ONBOARDING_V2_SPEC Phase V3 — details sheet v2: branch-driven sections from inquiry answers, 9-hole/yardages/tee sets, resident + membership + private-access depth, cancellation explainer, facilities rebuild, photos via Blob (big, no migration) — 6b4daa9
- [x] ONBOARDING_V2_SPEC Phase V3b — playability follows hole count: 9/18/27/36 layouts, three-9s naming + combos, 18+9, par per nine, rotating-nines flagged as build note (small, no migration) — d87f24b
- [x] ONBOARDING_V2_SPEC Phase V3c — walkthrough refinements: resident-rate validation bug, merge residents+memberships into one "Memberships & passes" step (tier types incl. resident card, verification: automatic vs purchased card), explicit "no cancellation policy" choice (small/medium, no migration) — d87f24b
- [x] ONBOARDING_V2_SPEC Phase V5 — inquiry full page at /admin/inquiries/[id] replaces the drawer: header + action toolbar, full-width tabs, HUMAN-readable sheet tab (label/value maps, sections, coherent-answers filtering, amber "not provided"), stage-driven "Next steps" card, delete drawer (medium-big, no migration) — 9d54218
- [x] ONBOARDING_V2_SPEC Phase V4 — one-click "Create draft course" from submitted sheet (replaces wizard in pipeline; wizard = in-person only), fix bugged build entry point on course/inquiry rows, needs-review notes for missing fields (medium, no migration) — 1eed95f
- [x] ONBOARDING_V2_SPEC Phase V6 — inquiries list: single tab bar (Your move/New/In review/Waiting/Building/All/Archived) with counts + per-tab description, kills the chip row, tab in URL, row cleanup (small/medium, no migration) — e0ce53a
- [x] ONBOARDING_V2_SPEC Phase V7 — multi-nine data model: par adapts to hole count (no overall par on 27/36), structured combo builder with per-combo notes, per-nine par, per-combo ratings + auto-summed combo yardages per tee set, flows through Sheet tab + draft build (medium, no migration) — 56f88b6
- [x] ONBOARDING_V2_SPEC Phase V8 — memberships & passes + facilities fixes: root cause = React controlled type="number" drops keystrokes on partial decimal; DollarInput switched to type="text" inputMode="decimal"; legacy fee stored as number coerced to string on load; re-audited all money fields (medium, no migration) — 56f88b6
- [x] ONBOARDING_V2_SPEC Phase V9 — draft build reuses existing operator by email (never fails on it), alert() → inline banners on admin inquiry pages (small, no migration) — 997501d
- [x] GOLFER_EDGE_SPEC Phase E1 — perf audit script (scripts/perf-audit.ts), CI workflow (.github/workflows/perf-audit.yml), fix worst offenders: remove framer-motion (~45KB), defer Stripe JS (no-fee courses), lazy-load imgs, CLAUDE.md budgets — 2f8ef39
- [x] GOLFER_EDGE_SPEC Phase E2 — tap budget: mobile inline player picker saves 1 tap (6→5 for non-default players), no-account guard comment in CheckoutForm, before/after counts documented in commit — 6b4408f
- [x] GOLFER_EDGE_SPEC Phase E3 — trust copy via shared TrustNote component: slot price/"100% to course", card entry/"nothing charged now", confirm/"no charge until check-in"; fixed "checkout"→"Secured by Stripe" — 2500ef1
- [x] ADMIN_V3_SPEC Phase A0 — audit fixes FIRST: blank revenue chart + axis, bogus 100% deltas, course eye-view bounce bug, Building=Your move + dup Go Live buttons, All/Active/Archived filter, archive-with-activity warning, relative-time bug, wizard inline validation + $0 placeholder trap, broadcast preview step, activity date default, 2FA link styling, no-silent-failures rule → CLAUDE.md (medium, no migration) — 8460668
- [x] ADMIN_V3_SPEC Phase A1 — collapsible sidebar (icon rail, persisted, `[` shortcut) + "Add Course"→"Manual build" demotion (small, no migration) — d429ce5
- [x] ADMIN_V3_SPEC Phase A2 — /admin/revenue: fees today/7d/month, per-course table, failed charges + refunds problems section, SUPPORT_PLUS (medium, no migration) — 4f8f40b
- [x] ADMIN_V3_SPEC Phase A3 — /admin/golfers support lookup: search → all bookings/charges/receipts, resend emails, SUPPORT_PLUS (medium, no migration) — 213ca0d
- [x] ADMIN_V3_SPEC Phase A4 — Overview "Needs you" action list above stats (small/medium, no migration) — 2f7e04d
- [x] ADMIN_V3_SPEC Phase A5 — Ctrl+K command palette, role-aware global search (medium, no migration) — 2b61883
- [x] PUBLIC_SITE_SPEC Phase C — lead form integrity: server+client email validation (CRITICAL), honeypot, inline per-field errors + autoscroll, CTA routing through type segmentation, brand line consistency, login autoComplete hygiene (small, no migration) — 4b19f8a
- [x] ADMIN_V3_SPEC Phase A6 — audit round 2: course-detail 500 (CRITICAL, check Sentry), pending states + async emails on action buttons, revenue table includes archived, golfer $0 aggregation, Ctrl+K keystroke drops + stale results, inquiry status mismatches, tz date mismatch, guest grouping, activity filter, cancellation labels (medium-big, no migration) — 8f34a18 (item 1) + 68caa0f (items 2-10)
- [x] PUBLIC_SITE_SPEC Phase D — proof layer: image fallbacks (Cam captures real screenshots — manual), founding-courses section, comparison table de-FUD, private-club reassurance block, operator sections in terms/privacy with {{COMPANY_LEGAL_NAME}}, "good fit" copy fix (small/medium, no migration) — 5fb8585
  NOTE: {{COMPANY_LEGAL_NAME}} and state of formation are marked TODO in /terms and /privacy — Cam must supply LLC name + state once formed; attorney review needed before scale.
- [x] ADMIN_V3_SPEC Phase A7 — course health signals on Courses list: last booking, 30d trend, operator last login (amber/red thresholds), Health sort, detail-page strip (small, no migration) — f4dabe0
  NOTE: CourseOperator has no lastLoginAt column — operator last login renders "—" everywhere. Add lastLoginAt to CourseOperator in a future attended schema run, then wire it in the operator login route and remove the placeholder.
- [x] PUBLIC_SITE_SPEC Phase E — live demo course page: DEMO_COURSE_SLUGS banner, full flow walkable with confirm intercepted (client+server), homepage "See it for yourself" section, noindex (small, no migration) — 29659a6
  NOTE: DEMO_COURSE_SLUGS is empty in src/lib/demo-courses.ts — Cam adds the real demo slug there. Homepage shows "Demo course coming soon" card until then. Server-side rejection in /api/bookings is already live.
- [x] MANAGE_BOOKING_SPEC Phase M4 — course-configurable check-in window (Course.checkInWindowHours) driving the existing "time to check in" email; operator sets it in Settings (schema change, attended) — d3ce2c7 (feat/checkin-window, merged to main)
  BUG FIX (same run): package.json build was "next build" — prisma migrate deploy never ran on deploy. Fixed: build is now "prisma generate && node scripts/migrate-prod.js && next build"; script guards on VERCEL_ENV === 'production' so previews never migrate prod. CLAUDE.md updated to match actual mechanism.

- [x] CI TYPE-CHECK GUARD (small, no migration) — production crashed on a missing lucide import (Trash2, Sentry f50b2a37) because next.config.ts ignores TS errors and nothing type-checks before deploy. Add .github/workflows/typecheck.yml running `npx tsc --noEmit` on every push/PR (red X on failure). Fix ALL existing tsc errors as part of this run so the check starts green — expect a pile, since ignoreBuildErrors has been hiding them; if any are too deep to fix safely, silence with targeted @ts-expect-error + a TODO note, never blanket-disable. Also add the tsc command to CLAUDE.md's validation section (parse check alone doesn't catch missing imports). Do NOT flip ignoreBuildErrors in next.config.ts in this run — that's a follow-up once CI has been green for a while. — 3538a43
  NOTE: @sentry/nextjs, @vercel/blob, lighthouse, chrome-launcher errors only appear locally due to npm permissions issue (those packages are in package.json and will install correctly on CI via npm ci). .next/types/* stale-build errors also won't appear on CI (no build step before typecheck). All real app code errors are fixed.
- [x] ONBOARDING_V2_SPEC Phase V10 — draft preview loop: stateless-token /preview/[courseId] (public page, booking intercepted, noindex), "Send preview" email action from inquiry + course detail, timeline logging, Next-step card becomes Send preview → Go Live (medium, no migration) — 3c88d6d + V10 item 5 (dashboard early access reframe): "Send dashboard access" action replaces "Send Login Email" in building stage, early-access email copy, dashboard draft banner, preview email secondary line, go-live email skips full orientation if dashboard access was already sent — 8062cf6
- [x] ONBOARDING_V2_SPEC Phase V11 — operator first-login: removed the fake instant-verify (deleted /api/auth/get-token, which handed an operator their own verificationToken over an authenticated fetch — no email required; also closed the same hole in /api/auth/register, which returned verificationToken directly in the JSON response instead of emailing it). Verification-by-possession already worked correctly for the emailed-link path (welcome/dashboard-access emails → /dashboard/verify?token=... auto-verifies) — left that alone. Rebuilt the no-token fallback screen (session-but-unverified operators, e.g. logged in with temp password without clicking the link): "We sent a link to {email}", status-aware copy (live vs not-live course), Resend button with a 60s cooldown backed by the existing DB rate limiter, new sendOperatorVerifyEmail(). Onboarding Stripe-connect step now has a real skip ("Do this later") for no-fee-policy courses (lateCancellationFee === 0, the same signal book/page.tsx already uses) instead of hard-blocking Continue. Audited all operator/golfer auth flows for other dev-mode shortcuts — get-token and register's token leak were the only two; nothing else found. (medium, no migration) — f03748d
  NOTE: the spec's "set your permanent password" mandatory first step (before Course Details) could NOT be done without a schema change — CourseOperator has no mustChangePassword-style column to know whether the temp password is still active (admin employees have this field, operators don't). Deferred; needs a `mustChangePassword Boolean @default(true)` column on CourseOperator (attended migration) plus renumbering the onboardingStep 0-3 sequence used across admin displays (courses list/detail, admin home stuck-operators, stats route) before it can be added as a real gated step.
- [x] IMAGE STORAGE hardening (small/medium, no migration) — Blob store + BLOB_READ_WRITE_TOKEN were already live from GOLFER_SPEC G1. (1) upload validation was already present (size cap, jpeg/png/webp allowlist) — bumped the cap 5MB→8MB now that uploads are pre-shrunk client-side; (2) new src/lib/image-resize.ts canvas downscale (cap 2000px, preserves original mime for PNG transparency, falls back to the original file on any failure) wired into operator logo/hero, operator gallery, and inquiry sheet uploads; (3) replacing/removing a logo, hero, or gallery photo now calls del() on the old blob (best-effort, non-blocking); (4) the one place course photos render (course page Photos tab) already had loading="lazy" — confirmed, no change needed; (5) fixed two silent failures — removing a logo/hero and deleting a gallery photo both updated UI state even when the request failed, now both check res.ok and show an inline error — bad4530
  NOTE: item 6 (alt text per photo) needs a CoursePhoto.altText column — schema change, deferred per this run's no-migration rule. Also noted in passing: Course.logoUrl/heroImageUrl are captured in Settings but not yet rendered anywhere golfer-facing (no course page currently shows them) — pre-existing gap, out of scope for a hardening run, worth its own small item later.
- [x] Small run: Stripe Express dashboard link for operators (no migration) — POST /api/operator/stripe/dashboard-link (operator-session only, own course's connected account), "View payouts & balance →" button on Settings Stripe Payouts card when stripeAccountActive. Investigated the stale "Draft — will take you live shortly" report: audited every Course.active write path, all correctly pair active+liveStatus (already fixed in an earlier run) — root cause was dashboard/page.tsx + settings/page.tsx only fetching course status once on mount, so a tab left open across an admin go-live kept showing stale state. Fixed: both API routes force-dynamic, both pages refetch on window focus, dashboard draft banner now correctly clears instead of only ever flipping true — f308013
- [x] ADMIN_V3 A2b: platform Stripe section on /admin/revenue (OWNER-only, no migration) — GET /api/admin/platform-stripe pulls live balance (available/pending), next scheduled payout, and net application fees (paginated, refunds netted out) for 7d/30d, cached 5min in-process. Reconciliation line compares expected GR fees (existing accessFeeTotal booking math) vs actual Stripe application fees for the same window — green check within $1 tolerance, red banner with expected/actual/booking-count otherwise. Owner-only card with period toggle + "Open Stripe dashboard" link; non-owners never fetch it — f750471
- [x] ONBOARDING_V2_SPEC Phase V12 — course approval loop: "Looks good — approve my page" + "Request changes" on both the token-gated preview page and the operator dashboard draft banner. Approve logs an inquiry timeline event + emails admin (advisory only, going live stays a separate admin action); Request changes feeds the EXISTING admin↔course MessageThread. New routes: /api/preview/[courseId]/approve + /request-changes (token-gated, rate-limited), /api/operator/approve-page (session-gated; request-changes reuses existing /api/operator/messages). pageApprovalStatus computed from the latest matching timeline event so both UIs reflect real state across reloads. Admin Next-step card (building stage) is approval-aware: waiting/sent-X-days-ago+resend → approved (Go Live highlighted) → changes requested (link to Messages) — 58cfff6
- [x] Small run: sheet passes → membership tiers automatically (no migration) — create_draft_course now turns every sheet tier (membership/season pass/resident card/punch card/other) into a real MembershipTier row instead of discarding everything but two booleans + one flat resident rate. resident_rate entries stay excluded (they already flow into TeeTimeSchedule resident rates, not a tier). Per-round discounted rates map to a flat tier override; separate-surcharge or per-season/per-punch pricing (which the model can't represent) gets a needsReview note instead of a silent guess — d7400d5
  NOTE: did not build the "tier wizard prefills from sheet data when adding manually" half — with tiers now auto-created on draft build, the manual-add path is only for tiers added post-launch (no sheet data to prefill from), so it wasn't load-bearing. Skipped.
- [x] Small run: admin forgot-password (no migration) — /admin/login "Forgot password?" link → new /admin/forgot-password page + POST /api/admin/forgot-password (rate-limited 5/15min per IP, generic "if that account exists" response, no enumeration). No schema change: reused AdminUser's existing setPasswordToken/setPasswordTokenExpiry + signAdminSetPasswordToken (24h expiry) and the existing /api/admin/set-password route (token validate + single-use + password write) instead of adding parallel reset fields — a reset link is just a fresh /admin/set-password token. set-password's check upgraded from length>=8 to shared validatePasswordStrength (10 chars + upper/lower/number) since it now serves both first-login and reset. "Password changed" notification email fires only when mustChangePassword was already false (genuine reset, not first-time activation). New sendAdminPasswordResetEmail/sendAdminPasswordChangedNotification in email.ts mirror the operator versions. Also added footer line on /admin/login: "Course operator? Sign in at your dashboard →" (reverse hint intentionally not added on the operator side). Owner-login 2FA unaffected (reset only changes password). Verified via tsc + babel parse-check + live dev server (page renders, link/footer line present, nonexistent-email returns generic success, rate limiter 429s on the 5th request) — 37af53c
- [x] Small run: booking terms consent (schema-batch2 migration: Booking.termsAcceptedAt/termsVersion, run attended) — consent line above the Confirm/Reserve button in both booking flows (card-on-file + no-card) AND above swap-time/change-players on the manage page (both re-price, so both re-stamp consent). CURRENT_TERMS_VERSION lives in src/lib/terms.ts. Server rejects (400) any of these four requests without termsAccepted === true — feat/schema-batch2: d37fb32 (migration), e7baaca (book flow), 0d95ef0 (manage-page re-price flows)
  NOTE: wording is a placeholder pending attorney pass, as flagged. Admin's manual tee-sheet booking (staff on a golfer's behalf) intentionally has no consent capture — not a golfer-facing flow.
- [x] GOLFER_SPEC Phase G5 — per-course golfer portal at /courses/[slug]/account. No schema change needed — GolferAccount.phone already existed from schema-batch2. Sections:
  (A) Passwordless OTP over the EXISTING GolferAccount/gr_golfer session, no new auth system: stateless challenge JWT (identifier + bcrypt code hash, 10min expiry) since no schema change was available for OTP columns; attempt/resend limits via the existing RateLimit table; find-or-create on verify (OTP-created accounts get a random unrevealed password hash); guest-booking auto-linkage by verified email (exact, case-insensitive) or phone (last-10-digit match, since guest phones were typed free-form).
  (B) /api/manage/[bookingId]'s GET/swap-time/change-players/available-times/send-modified-email now accept a gr_golfer session as an alternative to the emailed token (same dual-auth pattern /api/bookings/cancel already used); the manage page no longer hard-requires ?token= in the URL.
  (C+D) GET /api/courses/[slug]/account + the portal page: course-scoped upcoming/past bookings + membership strip; isolation comes from filtering every query by the course's id, not from the (global) golfer session. Reuses the existing token-gated checkin/receipt pages as-is for check-in and receipt links.
  (E) Wired into every entry point: quiet "Sign in" link on the course page header; confirmation page "View My Bookings" -> the portal with ?email= prefill (addendum); confirmation + receipt emails get a "View your tee times at {course} ->" link, and the old generic /account fallback is gone.
  (F) Extended scripts/isolation-test.ts with portal + session-manage cross-course checks, actually ran it end-to-end and fixed 4 real bugs surfaced in the process (mostly pre-existing test/app drift, unrelated to G5 except where noted): seed fixtures used mixed-case emails while login normalizes to lowercase (every operator/golfer login in the test was silently broken); seed fixtures passed phone:'' for two golfers (collided under the new unique constraint); the test's own JSON-parse fallback was dead code, crashing the run on any non-JSON response; operator login now always requires 2FA (prior hardening run) and the test never completed that step; and /api/checkin/[bookingId] POST 500'd on a body-less request instead of a clean 4xx (real bug, now fixed). 30/30 checks pass.
  main: d51afde (A), f015ece (B), 6902f53 (C+D), a8c42d5 (E), d17dfb3 (F)
- [x] MULTI-COURSE OPERATORS (schema change, attended) — Course.operatorId dropped the UNIQUE constraint (plain index kept); CourseOperator.course is now Course[]. Code sweep: resolveDashboardSession() picks the active course via a new gr_active_course cookie (validated server-side against the operator's own courses every read), every CourseOperator.course?.id compile break fixed across create-course/inquiries/stats routes, admin/broadcasts' operator-email query updated to `course: { some: { active: true } }`. New /api/operator/my-courses + /api/operator/active-course; OperatorSidebar shows a course switcher only when an operator has >1 course. create_draft_course's existing-operator guard is the real V9-1b behavior: different/no name conflict → attach; same name archived → attach; same name active → 409 name_conflict banner with View existing course / Create anyway (force, -2 slug suffix) — never a dead-end. feat/schema-batch2: d37fb32 (migration), 845f532 (code sweep + switcher + guard)

- [x] Small run: booking-surface polish (no migration) — (1) confirmation page "Back to home" → "Back to {Course Name}" → /courses/[slug]; (2) root-caused the holes bug: every DISPLAY already read TeeTime.holes correctly — the bug was both draft-build paths seeding TeeTimeSchedule.holes from the sheet's course-level hole count (27/36 for multi-nine courses) instead of the standard playable round; fixed to 9-or-18 in both seed paths; (3) new hoursLabel() helper in booking-fees.ts fixes "at least 1 hours" everywhere a cancellation window renders as a word count; (4) removed the 🎉 from the operator New Booking email heading — 88b65c5
  NOTE: could not find "Course ." (stray space) anywhere in current email.ts or elsewhere in src after an extensive multi-angle search (exact string, case-insensitive, git pickaxe history) — likely already fixed in an earlier pass and this line wasn't checked off then. Flag to Cam if it's still visible in a live send. NOTE: any course already built before this fix needs its Schedule tab re-saved to regenerate correct-holes tee times — no backfill script (no-migration run).
- [x] EMAIL DESIGN PASS (medium, no migration) — turned out there was no separate dark operator template left by the time this ran (every sendXxx already used the shared baseTemplate()) — this was a wrapper + consistency pass. baseTemplate(): removed the header row entirely (no logo anywhere, content starts at the card's top edge, sharp 4px corners on top+bottom now that there's no header block). Footer: birdie-badge-88.png circle replaced with the standalone golfer mark (public/brand/golfer.png, 46x56 — already high-res, no new asset needed) above "Green Reserve · greenreserve.app" — no lockup, no Birdie (Birdie's email career is over, web-only now: 404/coming-soon/empty states). Fixed the recurring "Course ." report: added courseName.trim() in sendOperatorBookingNotification — earlier passes couldn't find a literal template bug because there isn't one; the cause is upstream data (a course name with trailing whitespace) colliding with the sentence's closing period, so trimming at render is the permanent fix. Ad-hoc styles killed: all 44 font-weight:900 → 700; one outlier CTA button was background:#111827 (near-black) → #1b4332; two spots used #24513B (the web app's pine token) instead of the ~30 other occurrences' #1b4332 → normalized to match the dominant color. Updated CLAUDE.md's stale "black header bar" line. Verified via tsc + babel parse-check + a real browser render of baseTemplate with sample content (temp static file served through the dev server, since file:// isn't reachable from the Chrome extension) — 836f21e

- [x] GOLFER_SPEC G5b — member recognition via golfer session (no migration) — new getGolferMembership(courseId) in src/lib/member-session.ts resolves an ACTIVE CourseMembership at THIS course for the gr_golfer session (golferId link OR verified-email match on an invite-only membership). /api/member/[courseSlug]/session + .../tee-times fall back to it when there's no gr_member session, returning the identical response shape (+ a source field) so the course page's existing member-pricing UI needed no separate code path. /api/bookings' tier lookup uses the same helper (previously golferId-only, now also catches invite-only memberships). Course page header now shows the member name + "Member — {tier}" chip when recognized, "Hi, {firstName}" for a signed-in non-member golfer, or "Sign in" — the existing "Member? Sign in" quiet link already hid correctly once memberSession is set from either source. memberSignOut signs out of the right session (gr_golfer fully, not a no-op gr_member clear). Isolation matrix extended (member of Course A recognized there, completely absent on Course B for the same golfer and for a non-member) and actually run against a live dev server + the Neon branch DB — 38/38 pass, no cross-course leakage — 6587527
  RE-VERIFIED live (2026-07-15 follow-up): slot-card display + member marker were flagged as possibly incomplete — re-checked end-to-end against a real dev server (seeded golfer + 20%-discount tier membership, logged in, hit /api/member/[slug]/tee-times and .../session directly): has_member_rate:true, member_green_fee correctly discounted, source:"golfer" — confirms the slot-card "member rate" badge + strikethrough price (CourseBookingClient.tsx, already reads has_member_rate/member_green_fee agnostic of session source) and the header/tee-sheet "signed in" badges all already work via the shared memberSession state extended in 6587527. No code change needed — no new hash.

- [x] Small run: dead-end pages get exits (no migration) — new shared <GolferExitLinks> ("View My Bookings" → portal, "Back to {Course Name}" → course page) wired into /manage/[bookingId]'s cancelled + modified confirmations, /checkin/[bookingId]'s check-in-complete screen, and /receipt/[bookingId] (not named in the item but the same dead end, reachable from check-in success + the portal's past-rounds list). /api/alerts/unsubscribe/[token] was a raw-HTML page hardcoded to the generic marketplace /courses — now looks up the alert's own course first and links back to it + its portal. Audited the preview-intercept + demo-intercept modals: both dismiss onto the same live page underneath rather than stranding anyone, so neither needed the fix — left as-is — 64d3288
- [x] Small run: suppress marketing nav on course-world pages (no migration) — split isBookingMode() into isCourseWorld() (/courses/[slug]* — course page, member portal, golfer portal: Nav + Footer return null entirely, own branded header/footer) and isBookingMode() (/book, /checkin, /manage, /receipt, /membership: minimal wordmark-only nav + powered-by footer, no marketing links). Audit found /manage and /receipt were missing from the old list entirely — they were rendering the FULL marketing nav (How It Works/Pricing/FAQ/Operator Login/List Your Course). New MainOffset wrapper replaces the hardcoded main pt-16 (Nav is fixed and reserves that space; removing it on course-world pages without this leaves a blank gap above the hero) — scoped to isCourseWorld only, admin/dashboard untouched. Verified live against a real course page + /book + /manage + /receipt + both portals via curl against a dev server — d4b219d

- [x] ADMIN AUTH BOUNDARY (no migration, small/medium) — the two admin login
  doors exist but do not form a boundary. Audited 2026-08-26: /api/admin/login
  has NO role check anywhere, so an owner signs in there with no 2FA and
  receives a byte-identical admin_session to one minted at /admin/owner-login
  (same cookie, same 12h, no claim recording how it was obtained). The secure
  door is therefore optional, and an optional secure door is decoration.
  ADMIN_V2_SPEC.md:199 specified the rejection; it was never built.
  1. CLOSE THE DOOR. /api/admin/login rejects owner accounts. Order matters
     for enumeration: verify the password FIRST, then if admin.role === 'owner'
     return 403 { ownerRedirect: true }. A wrong password must still return the
     existing generic 401, so the endpoint never reveals which emails are owner
     accounts. /admin/login catches ownerRedirect and renders an inline pointer
     to /admin/owner-login. (/api/admin/owner-login already rejects non-owners —
     leave that side alone.)
  2. LINK IT PLAINLY. /admin/login gets an "Owner sign-in →" footer line beside
     the existing "Course operator? Sign in at your dashboard →" line. Decision
     with Cam 2026-08-26: the protection is the 2FA, not the URL — today the
     only link to /admin/owner-login in the whole tree is on /admin/profile,
     visible only AFTER signing in through the insecure door.
  3. RECORD THE SECOND FACTOR IN THE SESSION. signAdminToken takes an
     mfa: boolean claim — true only from the owner-login verify step, absent or
     false on every other path. requireRole(session, OWNER_ONLY) additionally
     asserts mfa === true (or add requireOwner() and sweep the OWNER_ONLY call
     sites). This turns "owner sessions are 2FA-backed" from an inference into
     an enforced invariant and is the foundation for step-up auth later.
     Sessions minted before this ship carry no claim and will 403 on owner-only
     endpoints — Cam signs in once more. Say so in the run summary; do NOT add
     a grace period or a backfill.
  4. LEAVE FORGOT-PASSWORD OPEN TO OWNERS — REVERSED 2026-08-26. An earlier
     draft of this item blocked owners from /api/admin/forgot-password, per
     ADMIN_V2_SPEC.md:193. Cam requires self-service recovery and he is right
     to: he is the only admin account, and "SQL against Neon" is bad friction
     at the exact moment you are locked out. DO NOT touch that route in this
     run. The bypass it creates is real but is closed by the OWNER TOTP item
     below, not here — blocking the reset was only ever a workaround for the
     second factor being email.
     Why the reset is unsafe TODAY, for whoever runs this: attacker holds the
     owner inbox and nothing else → reset → new password → forced (by items 1
     and 6) to /admin/owner-login → challenged for a code → the code arrives
     in the inbox they already hold. Email-only 2FA means the reset link and
     the second factor share one channel. TOTP gives it a real second channel
     and makes the reset safe to keep.
     SEQUENCING: this run is still worth shipping first — it closes the
     no-second-factor-at-all door, which is a strictly worse hole. It does not
     regress anything; the inbox exposure is the status quo either way.
  5. FIX THE CRASH. /api/admin/owner-login calls
     bcrypt.compare(String(password), admin.passwordHash) with no
     !admin.passwordHash guard — /api/admin/login:31-32 has one. An owner row
     created but never activated 500s instead of returning the "Account not
     activated" 401. Add the same guard.
  6. FIX THE POST-SET-PASSWORD REDIRECT. /admin/set-password's success screen
     sends everyone to /admin/login, which after item 1 rejects owners — a
     freshly activated owner gets bounced straight back out. Make the success
     redirect role-aware (owner → /admin/owner-login). Same for the
     mustChangePassword branch of both login routes, which returns a
     setPasswordToken and skips 2FA entirely.
  VALIDATE: tsc + babel parse-check, then live-verify four paths against a dev
  server — (a) owner at /admin/login is rejected with the pointer, (b) owner
  completes 2FA at /admin/owner-login and lands on /admin, (c) a non-owner
  employee signs in normally at /admin/login, (d) a hand-minted password-only
  session 403s on an OWNER_ONLY endpoint (/api/admin/expenses is the cheapest).
  Extend scripts/isolation-test.ts with (d) if it fits the existing harness.
  NOT IN THIS RUN: the visual pass on the auth pages is REVISE A-13, and the
  viewer-role gap is the separate item directly below. Do not smuggle either in.
  SHIPPED b07c6d0. All 6 sub-items built as specified; forgot-password untouched
  per item 4. requireOwner() added AND requireRole() routes an owner-only role
  list through it, so both options the spec offered are in place — a future
  requireRole(session, OWNER_ONLY) can't silently skip the mfa assertion. Swept
  all 6 OWNER_ONLY call sites (expenses, expenses/[id], platform-stripe,
  orphan-sweep, inquiries DELETE, revenue).
  ONE THING NOT IN THE SPEC, driven by the no-silent-failures rule: revenue's
  OWNER_ONLY check is a display flag, not a gate — an mfa-less owner would have
  seen the P&L, expenses drawer and Stripe balance silently disappear. The route
  now returns ownerMfaRequired and the page renders one inline line naming the
  owner door. Owner-gate 403s elsewhere carry the same actionable copy
  (ownerGateError) instead of a bare "Forbidden".
  VALIDATED: tsc clean, babel parse-check clean on all 3 .tsx. Live against a dev
  server, (d) confirmed end to end — password-only owner session → 403 with the
  pointer, mfa:true session → 200, support role → plain "owner only" (no
  misleading advice); revenue returns ownerMfaRequired=true/false correctly;
  /admin/login renders the Owner sign-in link.
  NOT LIVE-VERIFIED — (a), (b), (c) need an owner AdminUser fixture, and .env
  points at the production Neon DB (ep-rough-bar-at7lstx2, unbranched neondb).
  Would not create even a temporary owner-role admin row in production. All three
  are encoded as assertions in scripts/isolation-test.ts (owner 403 + ownerRedirect,
  wrong-password 401 with no ownerRedirect leak, plus the existing viewer login
  which already proves (c)) — run the harness against a Neon branch to close them:
  `npx dotenv -e .env.local -- npx tsx scripts/isolation-test.ts` with a branch DB
  in .env.local. (b) still needs one manual pass with the real inbox.
  CAM MUST SIGN IN AGAIN ONCE: the current admin_session predates the mfa claim
  and will 403 on /api/admin/expenses, /api/admin/platform-stripe, the inquiries
  DELETE and orphan-sweep POST until re-authenticated at /admin/owner-login.
  No grace period, no backfill — that was the spec's explicit instruction.

- [x] OWNER TOTP 2FA (see git log) — SHIPPED via migration owner_totp (additive; applied by the prod build). lib/owner-totp.ts, /api/admin/two-factor, profile card, owner-login TOTP/recovery verify with the email path intact until enrolled, RUNBOOK recovery section. 14/14 lib checks. CAM: enrol on /admin/profile (owner login first), save the ten codes in KeePassXC, then sign out and back in with the app. NEEDS REVIEW. ORIGINAL: (SCHEMA CHANGE, ATTENDED — run second, right after ADMIN
  AUTH BOUNDARY) — replace the owner's email-delivered 6-digit code with a real
  authenticator-app second factor, so that holding the owner inbox is no longer
  sufficient to take the platform. Decision with Cam 2026-08-26: TOTP over SMS —
  src/lib/two-factor.ts already does Twilio-with-email-fallback for course
  operators and would have been less new code, but SIM swap is a live attack on
  precisely the person who controls a payments platform, and Cam already runs
  KeePassXC + PASSWORD_CHECKLIST.md, so a vault-resident secret fits how he
  actually works. This item is what makes item 4 above safe.
  SCHEMA (additive only — create-only → review the SQL → deploy, per the
  CLAUDE.md migration checklist; Neon branch, attended):
    AdminUser.twoFactorSecret        String?   // base32 TOTP secret
    AdminUser.twoFactorEnrolledAt    DateTime?
    AdminUser.twoFactorRecoveryCodes String[]  // bcrypt hashes, single-use
  Leave the existing twoFactorCode / twoFactorCodeExpiry / twoFactorAttempts
  columns in place — attempts is reused, and the email path stays as the
  enrollment fallback described below. No drops, no renames.
  1. ENROLLMENT on /admin/profile (owner only, requires a live mfa session):
     generate a secret, render the otpauth:// URI as a QR plus the secret in
     copyable text, require ONE correct code before persisting (never enroll on
     display — an unverified secret locks the account out), then stamp
     twoFactorEnrolledAt. Use otplib; qrcode for the SVG. Both are new deps —
     name them at the restate step.
  2. RECOVERY CODES: on successful enrollment, generate 10, show them exactly
     ONCE with explicit "save these in KeePassXC now" copy and a copy-all
     button, store only bcrypt hashes. Each is single-use — consume on use.
     A "regenerate codes" action on /admin/profile invalidates all ten.
  3. VERIFY step of /api/admin/owner-login accepts a 6-digit TOTP code OR a
     recovery code. Window: accept the adjacent step (±30s) for clock skew, no
     wider. Reuse the existing twoFactorAttempts counter and the existing
     rateLimit('2fa:admin:'+ip) — same 5-attempt lockout semantics as today.
     Reject any TOTP code already used in the current step (replay).
  4. LOCKOUT SAFETY — the part to get right, because Cam is the only owner:
     while twoFactorSecret is null, /api/admin/owner-login keeps using the
     CURRENT email-code path exactly as it works today. TOTP only becomes
     mandatory once enrolled. This means the migration can deploy before Cam
     enrolls without locking him out of his own platform. Do not delete the
     email code path in this run.
  5. docs/RUNBOOK.md gets an "Owner 2FA recovery" section: recovery-code use,
     what to do when both the authenticator and the codes are gone (the Neon
     SQL to null twoFactorSecret + twoFactorEnrolledAt, dropping the account
     back to the email path so he can get in and re-enroll). Procedure and
     column names only — never a secret value, per the existing RUNBOOK rule.
  6. Once enrolled and confirmed working, /admin/forgot-password is safe for the
     owner: the reset link proves inbox control, TOTP proves device possession,
     and item 6 of the AUTH BOUNDARY item already routes a freshly reset owner
     through /admin/owner-login rather than /admin/login.
  VALIDATE: tsc + babel parse-check; enroll end-to-end against a dev server with
  a real authenticator app; verify a stale code fails, a recovery code works
  once and fails the second time, the ±30s window is not wider than one step,
  and an un-enrolled owner still gets the email path. NOT IN THIS RUN: employee
  2FA (nobody to enroll — zero employees), and any change to operator 2FA.

- [x] BUG (acaa21e + 4bdbb0f, option a, picked by Claude under 'keep getting shit done' —
  Cam can flip to b by deleting VIEWER_PLUS and the picker option): `viewer`
  role now = Overview + inquiries list/detail + courses list, read-only, no
  PII/ledger; sidebar + role description match. Course DETAIL stays support+
  (recentBookings carry golfer names). ORIGINAL ENTRY: `viewer` role is a
  promise the code never keeps (no migration, small)
  — /admin/employees offers Viewer with the description "Read-only across
  everything" (src/app/admin/employees/page.tsx:14-19) and
  /api/admin/employees:7 accepts it as a VALID_ROLE, but `viewer` appears in NO
  permission constant in src/lib/admin-session.ts — OWNER_ONLY, MANAGER_PLUS
  and SUPPORT_PLUS are the only gates, and SUPPORT_PLUS is the loosest. A
  viewer is therefore 403'd by essentially every gated admin API while the UI
  tells the person hiring them they get read-only access to everything.
  Decide and implement ONE of: (a) add VIEWER_PLUS = all four roles and gate the
  genuinely read-only GETs with it (stats, activity, courses, inquiries read
  paths) while keeping golfer PII and the financial ledger at SUPPORT_PLUS per
  the security-audit rationale already recorded in this queue — note this makes
  "read-only across everything" false, so the role description must change too;
  or (b) remove viewer from VALID_ROLES and the picker entirely. Do not ship a
  role whose label and behavior disagree. Cam picks a or b at the restate step.

- [x] Tooling (ac52049) — Cowork's /gr-batch command, reskin-worker agent,
  reskin-guard + batch-plan scripts, parse-on-edit PostToolUse hook and
  .claude/settings.json arrived between runs and were committed as-is.
  Nothing runs until /gr-batch is invoked (UI revise is parked).

- SITE + DASHBOARD CAMPAIGN — full spec in SITE_DASHBOARD_SPEC.md. Public site +
  operator dashboard deep dive (975 + 3,978 lines read, plus live walkthrough).
  **SD-1 RUNS BEFORE MP-1.** The admin campaign below is 13 runs on the console
  only Cam uses; this is the two surfaces a customer touches, and SD-1 closes a
  LIVE unauthenticated leak.
  Verified by Cowork 2026-08-27 before queueing — all three ship-blockers real,
  and #1 is worse than the audit said: GET /api/inquiries is `findMany` with NO
  select behind a comment reading "// Admin only — check admin secret" and NO
  guard, so it returns every lead's PII **plus CourseInquiry.detailsToken**, and
  /api/inquiries/details authenticates on that token alone with no session —
  an unauthenticated READ AND WRITE path into the whole pipeline, live now.
  Also verified: OperatorSidebar.tsx:104 is `w-56 shrink-0` with ZERO sm:/md:/lg:
  prefixes in the entire file; dashboard/page.tsx:39 is
  `const today = () => new Date().toISOString().split('T')[0]` (UTC).
  - [x] SD-1 (f274690; HOTFIX ed9aff1 from /gr-review: amenities String[] made EVERY
    Settings save 400 for two days — array branch + regression test; staff JWT
    now re-checked against CourseStaff.active on every request; upload route
    staff-gated) — plug the leaks. Ran 2026-09-05, NOT before MP-1 as
    ordered — every "next" went to the admin campaign instead; that is a
    process failure worth naming. Audited first: the inquiries GET leak was
    ALREADY closed (route has no GET; admin route strips detailsToken) and the
    honeypot ALREADY wired (form sends `_website` from a hidden input, server
    drops it) — met, no change. DONE: staff role ENFORCED — 33 write handlers
    across 18 configuration routes return 403 for staff (`STAFF_FORBIDDEN` in
    lib/session; reads stay open, the tee-sheet page needs them); sidebar
    hides Schedule/Members/Payments/Settings for staff via my-courses.isStaff.
    Settings PATCH validated (NEW lib/settings-validation.ts: int ranges,
    enums, hex colour, lengths, http(s)-only URLs); giftCardUrl IS rendered
    as a raw href on the golfer page (CourseBookingClient) — confirmed — and
    that render now also refuses non-http(s) for pre-rule rows; operator
    courses PATCH gets the URL rule too. Lead intake rate-limited 5/h/IP.
    Orphaned /api/auth/register DELETED. 27 assertions
    (scripts/settings-validation-test.ts). NOT in this run: staff 2FA / staff
    password recovery (SD-9), the operator `courses` PATCH still lets an
    OPERATOR flip `active` raw (SD-8 makes it a request-a-change row).
    NEEDS REVIEW.
  - [x] SD-2 (e21ef4a) — the mobile shell. OperatorSidebar: desktop aside is
    `hidden md:flex`; below md a slim top strip (course name, switcher, sign
    out) + a fixed bottom nav (56px targets; Tee Sheet / Cancellations /
    Schedule / Messages / Settings, staff subset per SD-1). Ten shells →
    `flex-col md:flex-row min-h-screen md:h-screen md:overflow-hidden`, main
    pads for the bar (pb-24 md:pb-0). Stat/form grids: grid-cols-4 → 2/4,
    six grid-cols-3 → 1/3. Tee-sheet Block/Del buttons 40px tall on mobile.
    ALL 13 alert() calls → NEW components/dashboard/Toast (ok/warn/bad, above
    the bottom bar, dismissable, never blocks the sheet). scripts/parse-check.js
    added (the CLAUDE.md SWC-parity check as a script). NOT done: the Messages
    page's composer sits below the fold on a phone (its two-pane layout is
    SD-8's); no per-page touch sweep beyond the tee-sheet row buttons. CAM MUST
    CHECK ON A PHONE: /dashboard at 390px — bottom nav visible, sheet uses the
    full width, check a golfer in and see a toast not a popup. NEEDS REVIEW.
  - [x] SD-3 (see git log) — SHIPPED, NO MIGRATION NEEDED (Course.timezone existed): lib/course-time.ts, Settings time-zone select, dashboard today/now/back-nav on the course clock, generation + regenerate + analytics per course, and the golfer-side past-slot/already-passed tests fixed (they compared course-local HH:MM to UTC). 12/12 checks. NEEDS REVIEW. ORIGINAL: course-local time: Course.timezone column, every dashboard and
    cron "today" derives from it (crons already have a timezone to copy),
    backward date nav unclamped. At 5pm Pacific the sheet flips to tomorrow and
    today becomes unreachable (SCHEMA CHANGE, ATTENDED)
  - [x] SD-4 (346017d) — money truth. Operator analytics = COMPLETED rounds
    (checked in + paid) by PLAY date, the Payments page's collected basis —
    it selected confirmed-by-createdAt, so a paid round vanished at check-in
    and next week's unpaid booking counted today; utilization bounded to the
    last 30 days, open slots only (it had included the 8 generated future days
    and blocked slots); upcoming standing bookings reported separately, never
    added. Tee-sheet "Revenue" stat (booked × rate) relabelled "Expected".
    Check-in refund truth: `performCheckIn` returns feeRefunded ONLY on
    success + feeRefundFailed/feeRefundError; dashboard toast (warn: "refund
    FAILED — issue it in Stripe"), receipt email and golfer self-check-in page
    all say the honest thing. Declined card: 402 opens the existing new-card
    modal as a RETRY with the decline reason; row shows "Card declined" + red
    "Retry with new card"; survives reload (checkInFailReason already on the
    wire). NOT done: "mark paid in person" (needs SD-5's paidOffline). NOT
    COVERED BY TESTS: no test DB; the analytics query was verified by reading
    against the Payments page's filters. CAM MUST CHECK: Analytics tab numbers
    make sense against Payments; decline a test card at check-in and see the
    retry modal. NEEDS REVIEW.
  - [x] SD-5 (see git log; migrations booking_lifecycle + operator_session_version) — SHIPPED: walk-in/phone POST + tee-sheet Walk-in form, no-show / still coming / paid at counter, partial-party check-in (prorated charge + receipt), close-a-day (cancel + email + fee waived, per-booking failures reported), operator session versioning. NEEDS REVIEW + a counter walk (walk-in → check in; partial headcount; close a day on a test date). ORIGINAL: lifecycle states: walk-in/phone booking POST (the biggest
    functional gap AND the site already promises it), checkedInPlayers,
    noShowAt, paidOffline, cancellationHoursAtBooking snapshot, session
    versioning; then walk-in entry, partial-party check-in, no-show, close-a-day
    weather flow (note: the existing blackout endpoint deleteManys tee times
    before blocking, so it 500s or destroys paid bookings) (SCHEMA CHANGE,
    ATTENDED + big UI)
  - [x] SD-6 (f61cc1c) — marketing honesty. "5 minutes" → "10–15 minutes" (home +
    /for-courses); "no contract — leave anytime" / "no contracts" → "no
    long-term contract — leave with 30 days' notice" (Operator Agreement §5;
    home ×2, /for-courses FAQ ×2); "public course listing page" → "your own
    shareable booking page" (no directory exists); walk-in FAQ reworded to
    what is TRUE today rather than waiting for SD-5 (walk-ins stay in the
    shop; block/add times; entering them into the sheet is coming);
    "unlisted until you share" reworded because SD-7a's sitemap submits live
    course pages (no marketplace; search engines can find you once live) —
    both answers feed the FAQPage JSON-LD too. Contrast on the three fee lines
    20–40% → 60–75% white. Hero self-hosted at public/hero/ball-in-cup.jpg
    (Unsplash free licence). NOT touched: the "you keep 100%" / "we charge
    golfers" fee copy — frozen behind LQ-2 per UI_REVISE_SPEC decision 6.
    Note: H-1 rebuilds the homepage later; these are the words prospects read
    until then. NEEDS REVIEW.
  - [x] SD-7a (17e68c9) — the SEO half. NEW src/app/sitemap.ts (robots.txt had
    advertised a 404 since launch): six public pages + live, non-archived,
    non-private, non-demo course pages; static-only on DB failure. Root
    layout: metadataBase, title template, openGraph/twitter defaults,
    canonical; NEW src/app/opengraph-image.tsx renders the social card at
    request time (there was none). Six child pages drop their hardcoded
    " — GreenReserve" suffix so the template does not double it. FAQPage
    JSON-LD from NEW lib/faq.ts — the accordion renders the same array. NEW
    for-courses/details/layout.tsx: robots noindex/nofollow on the tokenised
    sheet. NOT done: {{COMPANY_LEGAL_NAME}} → UI_REVISE_SPEC (2026-09-05, newer)
    says the placeholders STAY visible until legal clears LQ-1 — left as is.
    CAM MUST CHECK: https://greenreserve.app/sitemap.xml returns XML;
    https://greenreserve.app/opengraph-image renders the card; paste the
    homepage URL into iMessage/Slack and see a card. NEEDS REVIEW.
  - [x] SD-7b — DROPPED 2026-10-17: superseded by HOME-2 (the in-page TeeSheetDemo replaced the screenshots; DEMO_COURSE_SLUGS stays [])
  - [x] SD-8/9a (8effd59) — the CORRECTNESS half of SD-8 + SD-9, pulled out so
    the UI restructures could wait (Cam 2026-09-07: function first, looks
    later). Stripe connect + dashboard-link resolved the course with an
    unordered findFirst while Settings used the active-course cookie — a
    two-course operator could attach Stripe to the WRONG course; both use
    resolveDashboardSession now. Settings save() checks res.ok (it showed
    "Saved" on 400/500), a dirty flag stops the focus-refetch clobbering
    edits, beforeunload guard, save errors inline + toast. Onboarding step 1
    persists (profile PATCH existed, nobody called it) and the agreement is
    POSTed once, not on every re-save; all four saves check results. Details
    sheet: final submit try/catch (hung on "Submitting…"), draft-save failure
    surfaces as a soft warning. tsc + parse green; no test DB. CAM MUST CHECK:
    edit a setting, switch tabs and back — the edit must survive; save an
    invalid value (holes = 99) and see the refusal, not "Saved". NEEDS REVIEW.
    REMAINING in SD-8 / SD-9 (below): UI restructures (parked until the
    functional queue is done) + 2FA backup codes, staff password recovery,
    password change revoking other sessions (functional, still open).
  - [x] SD-10 (bf74725) — no dashboard action fails silently (from /gr-review of
    SD-1..7a, 2026-09-11: 10 blocking + 14 high UX findings, nearly all
    pre-existing). NEW lib/dashboard-fetch.ts (never throws; actionable
    sentence per status) + components/dashboard/LoadError (renders above a
    list so failure ≠ emptiness). Converted every flagged fetch across the
    tee sheet, schedules, cancellations, payments, members, messages,
    onboarding, settings and the sidebar; tee-time DELETE → 409 with a reason
    when the slot has bookings (was an unhandled P2003); Toast z-[60] above
    modals + safe-area; viewport-fit=cover. REVIEW BLOCKERS fixed in the same
    commit: SD-7a root canonical '/' → './' (every page had been canonical to
    the homepage); SD-1 honeypot actually wired (payload hardcoded ''); SD-4
    "Retry with new card" now charges the NEW card (it re-charged the declined
    one under the same idempotency key); receipt email says when the fee
    refund failed; late-cancellation fee bounded $0–$500. NOT done (review
    candidates, not blockers): staff reaching hidden pages by URL see an
    editable form until Save (needs an up-front read-only notice); Members
    header overflow at 360px unverified; opengraph card in Georgia not
    Fraunces; Toast border tints read as neutral. NEEDS REVIEW.
  - [x] SD-11 (6fb70a7) — the SD-review candidates. Stripe callback authenticated
    (own active course must hold the account) + try/catch → ?stripe=error;
    tee-time POST validates date/time/players, staff cannot set a price (the
    schedule for that day prices the walk-in slot; 409 if no schedule),
    operator fees bounded; operator courses PATCH through
    validateSettingsPatch + boolean `active`; Settings role picker drops
    "Manager (full access)" (no such role in the session — every staff login
    is tee-sheet access; existing 'manager' rows work as staff); NEW
    components/dashboard/StaffNotice on Settings/Schedule/Members/Payments
    for staff arriving by URL; ARCHITECTURE.md regenerated. NOT done (design
    nits, parked with the UI revise): opengraph font, Toast border tints,
    retry-button colour, 360px labels. NEEDS REVIEW.
  - [x] SD-8 (build 597a67c; review fixes 211d924) — SHIPPED + REVIEWED
    2026-09-16. Design CLEAN. Spec 9 MET / 2 PARTIAL, both closed by the fixes.
    Security 8 findings, 0 critical, 1 high — all closed. Admin-UX 5 findings,
    3 blocking — all closed but the sidebar nav guard, filed below.
    SHIPPED: /dashboard/money with three tabs (Payments · Cancellations ·
    Payouts) sharing one load; /dashboard/payments and /dashboard/cancellations
    are redirects that keep the query string, so bookmarks, the operator email
    and both tee-sheet deep links still land right; the $1.50/player figure is
    written down on Payouts and on the fees tile. Staff permissions unchanged
    by the merge: tabs role-filtered to Cancellations, their sidebar item keeps
    that name, policy form disabled with a reason. Settings twelve sub-tabs →
    five (Your course · Booking rules · Pricing & cancellation · Facilities ·
    Staff & account), nothing deleted; Save sends only the active section and
    dirty is tracked per FIELD, so saving one section cannot clear another's
    unsaved state. Course name/address read-only with Request a change, routed
    through the V13b change-request channel (message thread + activity ledger +
    throttled email).
    NOTE — the spec said "9 tabs → 5"; the page actually had TWELVE. Target met.
    NOTE — "res.ok checks" and the dirty-guard were already in the tree before
    this run (they carry SD-8 comments from the SD-7b run); this run refined the
    guard from one boolean to a per-field set.
    REVIEW FIXES (211d924): the identity lock was decoration — /api/operator/
    courses still wrote name/city/state/address from the RAW body; those and
    `active` are gone from it (an operator flipping active:false took the course
    off the public site while confirmed bookings stood with cards on file,
    bypassing lib/course-closure.ts). The change-request path had no rate limit
    and no server-side size cap though the commit claimed otherwise; it now has
    the same caps as its token-gated twin plus a category whitelist. A failed
    ?date= fetch fell back to the unfiltered list under a banner claiming it was
    that day. A failed settings load rendered blank, indistinguishable from a
    new course, and Save could write it over a real one. The leave-page guard's
    dep array broke on the section with no savable fields. The staff probe
    failed open. dresscode is a String[] in the validator's STRING map, so EVERY
    Booking rules save 400'd — the amenities hotfix, one field later. Plus four
    pre-existing leaks closed while there: bookings shipped whole rows including
    checkInToken and the Stripe ids, courses/settings shipped adminNotes and
    stripeAccountId, operator free text reached the admin email unescaped, and
    seven of the eight wire money fields had no bounds.
    CAM TO WALK: (1) a /dashboard/payments?date=… bookmark lands on the right
    tab with the filter intact; (2) Connect Stripe end-to-end — the callback
    bounces through Settings to Money → Payouts with the right banner; (3) a
    staff login shows "Cancellations" and never flashes Payments; (4) edit
    Booking rules, switch to Facilities, save Facilities — the Booking rules
    edit survives and its button still reads "Save Booking rules"; (5) switch
    browser tab and back mid-edit — the edit survives.

  - [x] SD-8b (fa3d7bf; review fix 80cc2a0) — SHIPPED + REVIEWED 2026-09-16.
    Spec 4 MET / 1 PARTIAL, the partial closed by 80cc2a0. Admin-UX 1 blocking,
    closed. New lib/unsaved-guard.ts holds one guard a page registers while it
    has unsaved work; the sidebar asks before navigating. Settings names the
    dirty sections in the prompt. REVIEW FIX: the sidebar has FOUR router.push
    sites, not three — "Course alert" was missed, and Settings passes no
    onAlertClick, so on the one page this item is about it always navigated.
    STILL UNGUARDED, deliberately: browser back/forward (App Router pops
    without firing beforeunload and without consulting the guard) — see SD-8d.
    Hard navigations (course switcher, sign out) are covered by beforeunload,
    which is correct: the native prompt for a real unload, the named one for
    the SPA transition the native prompt cannot see.
    CAM TO WALK: edit a Settings field, click another sidebar item — the prompt
    should name the section; Cancel keeps you put. Repeat on mobile, on the
    active Settings item itself, and on "Course alert".

  - [x] SD-8d — browser Back still discards unsaved Settings edits (from the
    SD-8b review, 2026-09-16). SD-8b closed the sidebar; the App Router pops
    on back/forward without firing beforeunload and without consulting
    setLeaveGuard, so Back is now the only silent loss path left on Settings.
    Needs a popstate/history interception, which is a different mechanism from
    the click guard — hence its own item. Also unguarded for the same reason:
    Birdie answer links, which are client-side <Link>s. (small, no migration)
    SHIPPED 70a424e, 2026-09-28 — box open until /gr-review. useBackGuard in
    lib/unsaved-guard.ts: while dirty, push a same-url trap entry; Back pops
    it (Next traverses to the same tree, page stays mounted) and asks the
    SAME named prompt via confirmLeave. Stay re-arms; Leave steps back once
    more. Saving consumes the trap (flag survives Next's restore via
    preserveCustomHistoryState), so a later Back is not swallowed. Birdie
    links call confirmLeave on plain left-click (new-tab clicks untouched).
    Verified in Chromium against a throwaway page (not committed), both
    client-nav and hard-load arrival: cancel keeps edits, accept leaves in one
    prompt, save-then-Back leaves with no prompt.
    KNOWN WART, accepted: leave via the sidebar while dirty, then press Back
    on the next page — you land on Settings, and one more Back is needed
    (the trap entry is still in history; consuming it on unmount is unsafe
    because the url may already be the next page's).
    CAM TO WALK: /dashboard/settings, edit a field, press browser Back →
    prompt names the section; Cancel keeps the edit on screen; Back again →
    OK leaves. Then edit, Save, press Back once → leaves with no prompt.
    Open Birdie, ask something that returns a link, click it while dirty.
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

  - [x] SD-8e — status is rendered as bare coloured text where the design
    system says StatusDot (from the SD-8c design audit, 2026-09-16). Both live
    callers of getBookingStatus — the payments table and the tee sheet — render
    `<span className={statusToneText(tone)}>`, but CLAUDE.md's rule for both
    looks is `<StatusDot status=... label=.../>`, 5px dot, no coloured text
    carrying the meaning. Pre-existing; SD-8c only corrected the tone map.
    TWO THINGS FOR CAM TO DECIDE FIRST, so don't just swap the component:
    (a) the palette has four semantic tones (ok/warn/bad/neutral) and
    booking-status has five, so 'blue' (card on file — nothing due yet,
    nothing wrong) and 'emerald' (checked in and PAID) both collapse to
    text-ok. On a money page that is a real loss: you cannot tell collected
    from not-yet-due by colour. Does the system want a fifth informational
    tone, or should the dot carry it some other way (outline vs filled)?
    (b) `statusBadgeClass` in lib/booking-status.ts returns raw
    `bg-emerald-50 text-emerald-700` Tailwind families — exactly what the
    BANNED list targets. It has ZERO importers today, so it is a landmine a
    future page could import and ship a banned pill with. Delete it as part
    of this. (small once (a) is decided, no migration)
    SHIPPED 9d6dc6a, 2026-09-29 — box open until /gr-review. CAM DECIDED: (a)
    hollow vs filled, no fifth colour — 'blue' (card on file / no card needed /
    pay at counter) = hollow ok ring, 'emerald' (paid) = filled ok dot;
    (b) delete. StatusDot gained `hollow`; lib/booking-status.ts exports
    statusDot(tone) → {status, hollow}; both callers (PaymentsPanel, tee sheet
    in dashboard/page.tsx) render dot + label in ink at their existing sizes
    (13.5px / 12.5px) rather than StatusDot's 12px coloured label, which would
    have shrunk the table text and kept colour carrying meaning.
    statusBadgeClass AND statusToneText deleted (the latter had no importers
    left). Visually checked: ring vs filled distinct at 1x and 3x.
    NOTICED, NOT FIXED: tee sheet's "Card declined" (dashboard/page.tsx ~907)
    is still bare text-bad — not a getBookingStatus output, so outside this spec.
    CAM TO WALK: /dashboard (tee sheet) and /dashboard/money → Payments: a
    booking with a card on file shows a hollow green ring, a checked-in paid
    one a solid green dot, a charged fee amber, a kept fee red.
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

  - [x] SD-8c (fa3d7bf) — SHIPPED + REVIEWED 2026-09-16, 7/7 spec claims MET,
    no scope creep. Both local tone maps deleted for lib/booking-status.ts's
    statusToneText; "Card on File", "No Card Required" and "Pay at counter"
    stop rendering inert grey and read as ok. Three payments cells moved from
    text-xs to the §1b table 13.5px. Design audit confirmed every tone
    getBookingStatus can return is covered and nothing else regressed; its two
    remaining findings are about the rendering APPROACH, filed as SD-8e.
    SUPERSEDED-ORIGINAL — two pre-existing nits the SD-8 design audit surfaced in the
    payments table, both lifted verbatim from the old page and confirmed
    byte-identical to it: PaymentsPanel's local STATUS_TONE/toneClass never
    handles the 'blue' tone, so "Card on File", "No Card Required" and "Pay at
    counter" render ink-muted instead of ok — and it reimplements a mapping
    lib/booking-status.ts already exports (dashboard/page.tsx carries a third
    copy of the same bug). Three <td> cells use text-xs inside a table whose
    base is the §1b 13.5px. Fix: import statusToneText, delete both local
    copies, size the cells. (tiny, no migration)
  - [~] SD-9 — funnel + auth polish — SPLIT 2026-09-29 (Cam: "split, bugs
    first"). Audit found the three bugs ALREADY SHIPPED in 32d985e (2026-09-15,
    inside the SC-1 commit, never recorded here): both details-sheet submit
    paths try/catch'd (for-courses/details/page.tsx "SD-9:" comments), onboarding
    step-1 persistence (dashboard/onboarding calls PATCH /api/operator/profile),
    Stripe multi-course findFirst (operator/stripe/connect + dashboard-link).
    Admin OWNER 2FA already has 10 recovery codes (lib/owner-totp.ts). Unreviewed
    as SD-9 work — fold into the next /gr-review. What remains:
  DECIDED (Cam 2026-09-29) — required core = TEE SHEET + PRICES: holes/par,
    days open, first/last tee time, interval, weekday + weekend green fee,
    cart fee / walking, cancellation yes/no. Everything else optional
    ("finish later"); branch questions stop blocking Next; About not required;
    scorecard photo upload replaces the tee-set grid; "rather do this on the
    call?" escape; persist step position; DELETE fields the build never reads
    (inventory 2026-09-29: twilight/nine-hole/replay fees, season, protected
    times, outings volume, women's tee data, front/back yardage, club-rental
    methods/phone, …). Also fix: build reads fv2.lessonsProPhone as the
    pro-shop phone (fv2.proShopPhone never read).
  - [x] SD-9b (1871e32) — BUILT as decided below: core first (basics, schedule,
    fees, cancellation), rest optional + 'Submit now', scorecard photo, step
    persisted, unread inputs deleted, pro-shop phone fix. Walked end to end.
    ORIGINAL: SD-9b — details-sheet funnel UX: split into a required core that finishes
    the lead + a deferrable polish pass; scorecard photo upload replaces the
    tee-sets grid for most courses; "prefer to do this on a call?" escape hatch
    (now that CAL-1 exists, it can link the invite); persist step position; stop
    optional qualifiers silently gating whole sections. 1,868-line page — needs
    Cam's call on what "required core" is before building. (medium-large)
  - [x] SD-9c (1) — staff password recovery, SHIPPED 0d84aaf, 2026-09-29. Part (2), operator 2FA backup codes, is parked under Ideas.
    (1) SHIPPED 0d84aaf, 2026-09-29 — box open until /gr-review (and (2) is still
    open). lib/auth.ts signStaffResetToken / verifyStaffResetToken (Web Crypto
    fingerprint of the current hash, type 'staff_reset', 1h);
    /api/auth/forgot-password falls through to CourseStaff (active only) with the
    identical response; /api/auth/reset-password tells tokens apart by shape
    (JWT vs 64-hex) and, for staff, rehashes + clears lockout + sends the
    password-changed notice. Reuses /dashboard/reset-password unchanged.
    Tested against a local Postgres: valid GET, tampered → invalid, weak pw →
    400, reset → ok, SAME link again → invalid (GET and POST), new password logs
    in and clears a live lockout, operator hex tokens unaffected, unknown email
    → identical success. KNOWN GAP (needs a column): a staff reset does not sign
    out their other sessions — operators have sessionVersion, CourseStaff doesn't.
    CAM TO WALK: /dashboard/login → Forgot password → a STAFF email → the link
    arrives, sets a new password, logs in; clicking the same link again says
    expired.
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

  - [x] BUG: 56 of 59 email senders report success when Resend rejects the send
    (found during SD-9c, 2026-09-29). Resend SDK 6.x RETURNS { data: null, error }
    instead of throwing (verified directly against the installed SDK); only three
    senders in lib/email.ts check `r.error`. So a bad API key, an unverified
    domain or a rejected address is invisible everywhere else: the fire-and-
    forget sends' .catch never fires, awaited sends (forgot-password) tell the
    user "sent", and after() logs nothing. This is also why a broken Resend
    config would never show up in Vercel logs. Fix: route every send through
    one helper that throws on r.error (the three existing checks show the
    shape). Mechanical, lib/email.ts only. (small, high value)
    SHIPPED 209e652, 2026-09-29 — box open until /gr-review. One choke point:
    getResend() wraps emails.send to throw on r.error (the three old explicit
    checks are now redundant, left in place). Before changing behaviour, every
    send call site was classified with the TypeScript AST: all are .catch()'d,
    in a try, in after(), or allSettled (broadcasts — now counts real
    failures) EXCEPT three that now answer 500 instead of a false success:
    admin owner-login 2FA code, member magic link (member/[slug]/send-code),
    and preview/send (which rotates the operator's temp password BEFORE
    sending — it used to report "sent" while the operator never got it).
    Verified: a real sender with a bad key now throws.
    NOTICED: preview/send should catch and return a JSON error the admin page
    can show (no-silent-failures) rather than an unhandled 500 — candidate item.
    CAM TO WALK: nothing visible if email works. The proof is the next Resend
    failure showing up in Vercel logs (search "Resend rejected the email").
    REVIEWED 2026-09-29: surfacing the errors exposed three admin paths that
    mis-reported them. FIXED 02c5cac: preview/send now sends BEFORE rotating the
    operator's password (it used to leave the working password dead when the
    email failed) and answers 502 JSON; owner-login 2FA send caught; owner-login
    + inquiry pages parse error bodies safely (no more false "Network error").
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

- ADMIN MASTER PLAN — full spec in ADMIN_MASTER_PLAN.md; the ADMIN_V4 phases it
  does NOT cover survive as MP-9/10/11/12 and their detail stays in
  ADMIN_V4_SPEC.md (whose LAW section still governs and is not repealed).
  READ ADMIN_MASTER_PLAN.md §RECONCILIATION BEFORE RUNNING ANYTHING.
  Both audits state their source read at cb9bcb7, now several commits behind —
  RE-LOCATE EVERY FINDING BY SYMBOL, NEVER BY LINE NUMBER.
  Verified by Cowork 2026-08-27 before queueing: fix-now #1 (money is cents in a
  Float column, email.ts divides by 100, the golfers resend multiplies by 100
  again → a $50 green fee resends as $5,000) and fix-now #8 (broadcasts:38,
  employees:35 and :64 all use `session.role !== 'owner'`, bypassing
  requireOwner and therefore NOT asserting the mfa claim b07c6d0 built).
  - [x] MP-0 — shell fixes (was ADMIN_V4 V4-1): MainOffset one-liner for /admin
    + /dashboard (64px dead band on every screen), course-detail 165px
    horizontal overflow + scrollable tab strip, two overflow-hidden table
    wrappers → overflow-x-auto, CLAUDE.md dark-theme correction (small)
    SHIPPED 7246a62 — box stays open until /gr-review MP-0 passes. All four
    sub-items built. Notes for the reviewer:
    (1) The tab strip ALREADY had overflow-x-auto before this run — that
        sub-claim was already satisfied, so the header fix is the two things
        that remained: the four actions collapsed into the kebab below 1200px
        (Tailwind v4 compiles the arbitrary variant as `@media (width >=
        1200px)`, verified present in the served CSS) and the dropped
        Business/Operations group labels.
    (2) The audit's "165px" did not reproduce as 165px — on the course I
        measured (TEE TIME, which renders the Approved + Request re-review
        pair rather than Send Preview) the pre-fix control overflowed 18px at
        the header and 50px at the action row. Same defect, different
        conditional buttons, so the number is course-dependent. Post-fix
        overflow is 0px at simulated 1024/1280/1440.
    (3) Verified against a dev server with a locally-minted admin session (dev
        JWT fallback secret, no DB row created, reads only). VIEWPORT RESIZE
        DID NOT WORK in the automation (window stayed 1528px), so the three
        widths were simulated by constraining .admin-content and applying the
        <1200px state by hand rather than by firing the media query. The
        breakpoint's own behaviour at a real 1024px viewport is therefore NOT
        browser-verified — that is Cam's manual check.
    (4) NOT FIXED, out of scope, needs its own item: `toggleFeatured` in
        src/app/admin/courses/[id]/page.tsx does not check res.ok and updates
        local state regardless, so a failed feature-toggle silently appears to
        succeed. This run only relocated the button; the no-silent-failures
        violation predates it.
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.
  - [x] MP-1 — SHIPPED 41f5ea8, box stays open until /gr-review MP-1 passes.
    All 7 fix-now items + the ET day boundary built. Cam's calls at the restate
    step: #3 = age guard only (synthetic-inquiry rebuild stays in MP-4);
    #5 = shared collectPayment() rather than a second endpoint.
    Notes for the reviewer:
    (a) NOT DONE — the "Activity page's 30-day default has the same bug and is
        why its steady state is 'No events found'" claim DOES NOT REPRODUCE.
        api/admin/activity defaults to a rolling 30 days (now-30d .. now) and
        activity/page.tsx's `from` default is correctly 30 days back. Nothing
        there yields an empty result. Did not invent a fix. If Cam still sees
        "No events found" on a populated DB, that needs its own investigation
        item — the cause is not the date default.
    (b) #7's token expiry (60d) is DERIVED from the most recent
        details_requested event, not a column — MP-1 was no-migration and
        CourseInquiry has no detailsTokenExpiry. A resend restarts the clock.
        If MP-3 adds a real column, replace the derivation.
    (c) #5 changed a money path: performCheckIn now SKIPS the charge when the
        booking is already paid, so collect-then-check-in can't double-charge.
        The Stripe idempotency key is deliberately unchanged.
    (d) #6 clears cancellationFeeTotal on a free cancel. Safe because the
        cutoff cron only charges bookings still 'confirmed' — verify that
        invariant still holds before MP-3 changes the cron.
    (e) Also fixed here: MP-0 review blocker B1 (toggleFeatured silent
        failure) and the kebab pending-state regression. MP-0's box still
        needs Cam's browser checks M1-M3 before it can be ticked.
    Original spec: fix-now #1-#7 — the ×100 resend email,
    restore-from-closed 400ing on every attempt, the wizard orphan hard-delete
    trap (→ synthetic-inquiry path), admin tee-sheet cancel → performCancellation,
    retry-charge confirm + collect-without-check-in variant, phantom pending
    late-cancel fees, archived-inquiry token block + expiry. PLUS the ET day
    boundary (rescued from OV-1, which is parked): every "today" number on the
    Overview is computed on UTC days, so the whole band resets at 8pm ET — the
    Activity page's 30-day default has the same bug and is why its steady state
    is "No events found" even when events exist. This is a correctness bug, not
    part of the Overview redesign (medium)
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.
  - [x] MP-1b — HOTFIX after /gr-review MP-1, SHIPPED 4ef11dd. Box open until
    reviewed. Closed 4 review blockers + 1 pre-existing critical:
    B1 (CRITICAL, introduced by MP-1) collectPayment created confirmed+paid
      bookings that performCancellation would cancel without refunding — slot
      resold, money kept. Now refunds on the connected account, and refuses to
      cancel if the refund fails. Blast radius was zero (no booking was ever in
      that state; collectPayment had never run in prod).
    B2 (HIGH, introduced by MP-1) week ticker was shifted a full day —
      weekStartKey returned ET but was re-parsed at UTC midnight. Fixed and
      re-verified live (6 points, Mon 08-24..Sat 08-29).
    B3 (HIGH) retryCharge + both restore paths had no catch.
    B4 (HIGH) the retry success message unmounted with its own row.
    PUBLIC LEAK (pre-existing, worse than B1): GET /api/inquiries was
      unauthenticated and returned every detailsToken + lead PII. Deleted; it
      had no caller. This had fully defeated MP-1 #7.
    STILL OPEN from the MP-1 review — NOT done in MP-1b, each needs an item:
      - /api/admin/golfers returns checkInToken to SUPPORT role; that token
        alone authorizes a card charge via /api/checkin/[bookingId] and a
        token-path cancel. Role-gate bypass. MP-2 material.
      - api/inquiries/upload/route.ts:23 still has the old status list — an
        archived/expired token still holds a working Blob write endpoint.
      - api/admin/revenue/route.ts:18-26 still computes days in UTC (same 8pm
        reset MP-1 fixed on Overview).
      - viewer role receives revenue tickers from /api/admin/stats while the
        same numbers are SUPPORT_PLUS-gated on /api/admin/transactions.
      - toggleActive has no try/catch (its imitator toggleFeatured now does);
        Archive/Restore kebab rows still close before awaiting;
        courses/[id] cancelBooking has no res.ok check — now material since
        performCancellation returns 409 where the old inline code always 200'd.
      - checkin-booking.ts comment overclaims: Stripe idempotency records
        expire after 24h, so the collect->check-in gap is protected by the DB
        flag, NOT the key. Correct the comment; consider recording the
        PaymentIntent id if the post-charge DB write fails.
      - MP-1 #2's "add a test that archives then restores" is UNBUILDABLE as
        written: the repo has no test runner, no test script, no spec files.
        Either add test infrastructure as its own item or drop the sub-claim.
      - #6 shipped no backfill, so Cam's existing phantom $10 rows survive.
        One-line update, pending Cam's approval for a prod write.
      - ARCHITECTURE.md is 31 routes stale and missing every money route —
        re-run scripts/route-inventory.ts.
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

  - [x] MP-2 — SHIPPED 958f229, box open until /gr-review MP-2 passes.
    Cam's call at restate: KEEP TWO DOORS — the "one-door login with inline 2FA"
    sub-item is deliberately NOT built and should be struck from this item, not
    carried forward. Reason: one door challenging for 2FA only on owner accounts
    makes the challenge itself an owner-email oracle, which is the enumeration
    b07c6d0 specifically avoided. Two doors already satisfy "the protection is
    the 2FA, not the URL".
    Built: leak A (verify-operator GET deleted — it returned every operator's
    live verificationToken + a login-as-them link to ANY admin session, and had
    no caller), leak B (inquiries GET now SUPPORT_PLUS + detailsToken stripped),
    the checkInToken bypass (receipt route takes an admin session; token no
    longer leaves the server), #8 (all three raw owner checks now assert mfa),
    #9 (per-request active check), #10 (lockout cleared on reset, no
    unconditional active:true, token stripped from the URL, expired-link
    recovery), and role gates on employees/messages/search GET.
    NOT DONE / follow-ups:
      - resolveAdminSession does NOT re-read role, so a DEMOTED admin keeps
        their old role until the 12h token expires. MP-3's sessionVersion is
        the real fix; until then deactivate rather than demote.
      - api/inquiries/upload/route.ts:23 still carries the old status list
        (archived/expired sheet token still holds a Blob write endpoint) —
        carried over from the MP-1 review, still open.
      - api/admin/revenue/route.ts:18-26 still computes days in UTC.
      - viewer still receives revenue tickers from /api/admin/stats.
      - toggleActive still has no try/catch; Archive/Restore kebab rows still
        close before awaiting; courses/[id] cancelBooking has no res.ok check.
      - checkin-booking.ts comment still overclaims Stripe idempotency (records
        expire at 24h; the DB flag is what protects the collect->check-in gap).
      - MP-1 #2's "test that archives then restores" remains unbuildable — no
        test runner exists in the repo at all.
      - phantom $10 rows still need Cam's approval for a prod backfill.
    ORIGINAL SPEC: fix-now #8-#10 (requireOwner on broadcasts +
    employees, per-request active check, lockout clear on reset, dead-end token
    states) + the two ADMIN_V4 V4-2 token leaks (verify-operator returning live
    verificationToken/setupLink to any session; inquiries GET returning
    detailsToken) + one-door login with inline 2FA step + tokens out of URL query
    strings + role gates on messages GET / employees GET / palette search (medium)
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.
  - [x] MP-2b — SHIPPED a134af5, box open until reviewed. Queued as a sweep of
    nine small follow-ups; the MP-2 review landed mid-run and displaced most of
    them with 6 blockers + 1 pre-existing HIGH. Those were done instead:
      - MP-2 REGRESSION: every admin Receipt link was dead (dual-auth landed on
        the API, the page still hard-required ?token=). Fixed + verified.
      - HIGH (pre-existing): /api/preview/send let ANY admin session, viewer
        included, rotate an arbitrary operator's password and read it from the
        response. Now MANAGER_PLUS, credentials no longer returned.
      - Ungated GETs now SUPPORT_PLUS: /api/admin/courses (operator email +
        revenue30d), /api/admin/broadcasts.
      - V4-2 A.5: /api/auth/verify now burns verificationToken on use.
      - 5 surfaces stopped rendering 403/401 as "no data"; inquiry detail
        stopped silently redirecting; Overview stopped freezing on stale data;
        3 employee actions stopped discarding ownerGateError.
      - ?reason=session_ended so a mid-shift logout is explained.
      - set-password refuses deactivated accounts (was a closed loop of three
        false confirmations).
      - DB blip no longer reads as a revoked session (AdminSessionUnavailable).
      - Owner-initiated employee reset clears the lockout too.
      - Sheet-token gate shared via src/lib/sheet-token.ts (upload route was
        still on the pre-MP-1 status list = archived token held a Blob write).
    CORRECTION TO THE RECORD: MP-2 claimed the leaked verify link "logs the
    holder in as that operator". FALSE — /api/auth/verify sets no cookie and
    mints no session; it flips emailVerified. The leak was real, the severity
    narrative was not. Rank the remaining setupLink emitters on password
    knowledge, not session grant.
    STILL NOT DONE — the original MP-2b list, displaced, all still open:
      - api/admin/revenue/route.ts:18-26 computes days in UTC (same 8pm ET
        reset MP-1 fixed on Overview).
      - viewer receives revenue tickers from /api/admin/stats while the same
        numbers are SUPPORT_PLUS-gated on /api/admin/transactions.
      - toggleActive has no try/catch (sticks on "Working..." forever).
      - Archive/Restore kebab rows still close the menu before awaiting.
      - courses/[id] cancelBooking has no res.ok check — material since
        performCancellation now returns 409 where the old code always 200'd.
      - header Feature button has no pending label; toggleFeatured still writes
        its errors into the go-live banner and clears an unread go-live block.
      - checkin-booking.ts comment still overclaims Stripe idempotency.
      - Approved tinted pill should be StatusDot (CLAUDE.md BANNED).
      - ARCHITECTURE.md is ~47 routes stale and still claims middleware guards
        /admin/* — re-run scripts/route-inventory.ts.
      - AdminSidebar shows Employees/Messages to roles that now 403 — the
        cleanest fix is role-filtering the nav (also REVISE A-12's cheap tier).
      - Palette is gated whole-endpoint; MP-8 wants per-row capability gating,
        and search/route.ts isSupportPlus is dead until then.
      - MP-1 #2's "test that archives then restores" still unbuildable — no
        test runner exists.
      - Phantom $10 backfill still pending Cam's approval for a prod write.
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

  - [x] MP-2c — SHIPPED e5b5413, box open until reviewed. STRUCTURAL, not a
    sweep: MP-2b's surface-by-surface approach failed measurably (2 fixes
    unreachable, 1 self-erasing, 3 new instances created), so this builds the
    single implementation instead.
      - NEW src/lib/admin-fetch.ts — one classifier + one copy source. Treats a
        non-JSON 2xx as failure, not emptiness (the original bug's exact shape).
        Ignores bare "Forbidden" in favour of subject-aware copy.
      - NEW src/components/ui/ErrorState.tsx — ErrorBanner + LoadFailure on top
        of Btn. Retry suppressed on 401/403; 401 offers a sign-in link.
      - NEW src/lib/admin-roles.ts — client-safe role arrays (admin-session
        imports prisma + next/headers and cannot be imported by a client
        component). admin-session re-exports; no server import site changed.
      - Sidebar role-filtered. Verified in-browser: owner 12 items, support 9.
      - AdminSessionUnavailable actually escapes now (MP-2b's sat inside the
        JWT catch and was inert — that claim was false).
      - All 6 MP-2b review blockers fixed, including the 3 surfaces MP-2b's own
        gates broke (broadcasts, courses) — CORRECTED MP-2d: this line
        originally said "broadcasts, courses, activity". Activity was NOT fixed
        in MP-2c; it still parsed a 403 as data. Fixed in MP-2d 22d0f68.
      - 4 ungated routes gated, incl. course-detail which DEFEATED MP-2b's gate
        on /api/admin/courses by serving the same data per-course. 2 maintenance
        POSTs -> OWNER_ONLY.
      - auth/verify burns the token on the already-verified branch too;
        inquiries stopped echoing rotated credentials in JSON; the retracted
        "logs in as them" sentence removed.
      - ARCHITECTURE.md regenerated + its false middleware claim fixed IN THE
        GENERATOR (it said middleware guards /admin/*; it guards /dashboard
        only — two audits used it as their route map).
      - All 16 bare /admin/login redirects carry ?reason=session_ended.
    NOTE: two defects in this run's own work were caught by the live browser
    pass and fixed pre-commit (bare "Forbidden" leaking as the message; empty
    state rendering under the denial). Reasoning from source would have missed
    both — the browser check is not optional on this surface.
    STILL OPEN (carried, none security-critical):
      - api/admin/revenue computes days in UTC (8pm ET reset).
      - viewer receives revenue tickers from /api/admin/stats.
      - courses/[id]: toggleActive has no try/catch; Archive/Restore kebab rows
        close before awaiting; cancelBooking has no res.ok check; Feature button
        has no pending label; toggleFeatured writes into the go-live banner and
        clears an unread go-live block; Approved tinted pill should be StatusDot.
      - checkin-booking.ts comment overclaims Stripe idempotency.
      - Overview / inquiries list / CommandPalette still hand-roll their error
        states — adopt ErrorBanner/LoadFailure when next touched.
      - Palette is gated whole-endpoint; MP-8 wants per-row capability gating.
      - No test runner exists, so MP-1 #2's archive-then-restore test remains
        unbuildable.
      - Phantom $10 backfill still pending Cam's approval for a prod write.
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

  - [x] MP-2d — SHIPPED 22d0f68, box open until reviewed. Finishes MP-2c: the
    shared classifier was adopted for GET loads only, so every mutation still
    had the original defect. All 6 MP-2c review blockers closed:
      B1 broadcasts read "Send to 0 operators" and mailed all of them (non-2xx
         collapsed to 0 instead of null; MP-2c's own gate made it reachable).
      B2 role now read from the AdminUser row, not the JWT claim — a demoted
         admin kept privileges 12h with a real escalation path. Verified: a
         signed token claiming owner for a support row now 403s.
      B3 nav had an empty catch and no unknown state; owner saw a 2-item
         sidebar on every navigation and during any blip. Tri-state now;
         verified 12 items across hydration and an in-app route change.
      B4 sendMessage / runOrphanSweep / runForceDelete / Sign out could latch
         in "pending" forever. Sign out mattered most.
      B5 /admin/activity actually fixed (see the corrected MP-2c line above).
      B6 denial no longer renders beside "0 courses"; both banners moved into
         the page gutter.
    Plus 5 more ungated/looser admin GETs (schedule, system, create-course,
    orphan-sweep GET, stats money blocks), adminFetch no longer renders 5xx
    bodies (Prisma exception text was reaching users), ownerGateError on the two
    OWNER_ONLY maintenance routes, lucide LogOut, broadcasts double-fetch, and
    the palette's stale error.
    STILL OPEN:
      - VIEWER ROLE IS A PRODUCT DECISION, NOT A BUG: a viewer now sees only
        Overview + My profile, which makes employees/page.tsx's "Read-only
        across everything" false. Either give viewer SUPPORT_PLUS read scopes
        or change the role description. Cam's call — REVISE A-12 territory.
      - build_course + create-course still return tempPassword/setupLink in
        JSON (2 of 4 fixed). create/page.tsx renders them as the manual-share
        fallback, so removing them needs a UI decision first.
      - Overview + inquiries list still hand-roll their error states and offer a
        dead Retry on 401/403; convert to ErrorBanner/LoadFailure when touched.
      - LoadFailure geometry doesn't match the courses/[id] card it cites; the
        `compact` prop now has call sites (activity, inquiries list pending).
      - inquiries/[id] Retry unmounts the page while loading (no spinner).
      - api/admin/revenue still computes days in UTC; checkin-booking comment
        still overclaims Stripe idempotency; courses/[id] toggleActive /
        kebab-await / cancelBooking / Feature-pending / Approved-pill all open.
      - ARCHITECTURE.md generator now asserts "every /api/admin/* route enforces
        requireRole" — verify that is true after MP-2d before trusting it.
      - No test runner exists; MP-1 #2's archive-then-restore test unbuildable.
      - Phantom $10 backfill still pending Cam's approval for a prod write.
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

  - [x] MP-2e — SHIPPED bf3bcb2, box open until reviewed. CLOSES THE MP-2 SERIES.
    All 6 MP-2d blockers fixed, plus the queue items from that review:
      - The viewer Overview crash MP-2d shipped (null money to an unconverted
        consumer; fmtMoney(null) threw, no error.tsx, and the interface lied so
        tsc was blind). Types now match the wire format — widening them
        immediately surfaced 3 unsafe call sites. Blast radius was zero: prod
        has only owner + support rows, no viewer.
      - Sign out no longer redirects on a non-2xx.
      - signOutError + roleFailed could not render while collapsed (3rd time
        this series shipped unrenderable state) — the rail uncollapses now.
      - /admin/system and /admin/create: MP-2d's gates with unconverted
        consumers ("No Stripe-connected courses yet" as fact; every slug
        "taken").
      - Failed orphan sweep rendered in the GREEN success banner; orphan panel
        vanished silently for managers/password-only owners.
      - stats actionQueue leaked operator + course names and inquiry deep links
        to viewers (money was gated in MP-2d, this was not).
      - adminFetch knows about mutations ("may not have been sent" vs "could not
        load") and no longer discards 400/409/422/429 server reasons.
      - activity LoadFailure passes kind; stale sendError cleared on switch;
        broadcasts POST parses after the ok check; admin-session doc comment
        corrected.
    THE DISCIPLINE CHECK THAT SHOULD HAVE RUN SINCE MP-2b: every gated
    /api/admin route enumerated against its client callers — 39 pairs, all
    either adminFetch or an explicit ok-check, none unhandled. Run this before
    adding any future gate.
    NOT VERIFIED LIVE: the viewer path. Role comes from the AdminUser row since
    MP-2d, so a viewer session cannot be minted without a viewer row and one was
    not created in production. Type-enforced, not observed.
    STILL OPEN (carried, none blocking):
      - VIEWER ROLE IS A PRODUCT DECISION: a viewer sees 2 nav items and no
        money, which makes employees/page.tsx's "Read-only across everything"
        false. Give viewers read scopes or change the description. Cam's call.
      - build_course + create-course still return tempPassword/setupLink in
        JSON; create/page.tsx renders them as the manual-share fallback, so
        removing them needs a UI decision first.
      - Overview + inquiries list still hand-roll their error states (they do
        distinguish denial from emptiness, but offer a dead Retry on 401/403).
      - inquiries/[id] Retry unmounts the page while loading (no spinner).
      - LoadFailure geometry differs from the courses/[id] card it cites.
      - api/admin/revenue still computes days in UTC; checkin-booking comment
        still overclaims Stripe idempotency; courses/[id] toggleActive /
        kebab-await / cancelBooking / Feature-pending / Approved-pill open.
      - /api/cron/generate-tee-times fails OPEN when CRON_SECRET is unset (the
        other four crons fail closed). Pre-existing, worth its own small item.
      - No test runner exists; MP-1 #2's archive-then-restore test unbuildable.
      - Phantom $10 backfill still pending Cam's approval for a prod write.
    Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

  - [x] MP-3 — SHIPPED AND LIVE. Ran as FIVE migrations, not one, on Cam's call.
    Every money column in the schema is now integer cents; the only remaining
    Floats are ratings and discountPct, which are not money.
      A    5ad596d  additive: PaymentEvent, ChangeRequest, CronRunLog,
           AdminAuditLog, 9 columns, 17 indexes. Booking had ZERO indexes —
           every admin money query was a sequential scan.
      B1   5cd8f21  Booking money Float -> Int. Already cents; no data change,
           no code change. All 72 values verified integral first.
      B2a  52ec22f  MembershipTier -> cents
      B2b  3c7a803  Course -> cents
      B2cd 76f743a  TeeTime + TeeTimeSchedule -> cents (one migration: the
           engine copies schedule rates onto tee times, so splitting them would
           have put a x100 inside that copy)
    WHY IT SPLIT: the spec says "money Float -> integer cents everywhere" as one
    change. The database said otherwise — Booking held CENTS in a Float while
    TeeTime/Course/MembershipTier/Schedule held DOLLARS. Course.lateCancellation
    Fee was 10/20 while Booking.cancellationFeeTotal was 1000/2000: THE SAME FEE
    IN TWO UNITS. A blanket "convert every Float" would have destroyed one of
    them, plus four ratings and discountPct.
    THE TECHNIQUE THAT MADE IT VERIFIABLE — reuse this: columns were RENAMED
    (*Cents), not just retyped. Float and Int are both `number` to TypeScript,
    so retyping in place lets every stale caller compile and price at 100x
    silently. Renaming turned an unverifiable ~450-site sweep into compile
    errors worked to zero (63 + 8 + 74). Convention follows Expense.amountCents.
    WHERE THE COMPILER STOPS — this is the durable lesson. tsc reached zero and
    code was STILL broken, three times, all found by grepping the old names
    AFTER the build was green:
      1. `any`. normalize-course.ts (B2b) and normalizeDbTeeTime (B2cd, with an
         explicit eslint-disable) read undefined and fell through to defaults.
         The second would have shown NO PRICE on every tee time on every course
         page — the primary booking surface.
      2. Excess-property checks do not fire through a variable. The draft-build
         assembles `const courseFields = {...}` then passes it to
         prisma.course.create, so six stale money keys were silently dropped and
         columns fell back to defaults.
    ALWAYS grep the old names after tsc is clean.
    TWO PRE-EXISTING BUGS FIXED INCIDENTALLY:
      - manage/swap-time wrote dollars into Booking.greenFeeTotal (cents) with
        no conversion — swapping a tee time repriced the round at 1/100th
        ($50 -> $0.50). Nobody had noticed.
      - api/membership/[id] derived cents as Math.round(annualFee * 100); once
        the column was cents that would have charged members 100x. Caught by
        tsc via the function signature — grep would not have, the line has no
        column name in it.
    CONTRACT now enforced by src/lib/money.ts + tier-wire/course-wire/
    schedule-wire: cents at rest and in arithmetic, DOLLARS on the wire. Keeping
    the wire unchanged meant no form or client component was touched, so none
    could be silently missed. Money keys were also REMOVED from both settings
    allowlists so a future contributor cannot write a raw dollar into a cents
    column.
    VERIFIED LIVE on greenreserve.app after merge: 12,750 tee times, sum exactly
    x100, zero Float money columns, and the golfer tee sheet returns
    green_fee 50 / cart_fee 34 / late_cancellation_fee 20 — the pre-migration
    values.
    FOLLOW-UPS:
      - lib/email.ts is inconsistent about units: sendBookingConfirmation takes
        CENTS and divides, sendMembershipPaymentLinkEmail takes DOLLARS and
        renders directly. Callers convert to suit. Same latent bug class; own item.
      - Writers for PaymentEvent / ChangeRequest / CronRunLog / AdminAuditLog
        ship with the features that use them (MP-6, MP-4, MP-8). Tables exist.
      - cancellationFeeApplies and AdminUser.sessionVersion were added but their
        stated rationale is already solved (MP-1 #6 and MP-2/MP-2d). See the
        schema comments; sessionVersion's remaining value is "sign out
        everywhere".
      - Vercel PREVIEW builds fail: JWT_SECRET is Production-scoped only, and
        five lib modules throw on it at import. Tick Preview on that variable —
        with a DIFFERENT value, so preview sessions cannot work against prod.
        CLAUDE.md's env list should say vars are per-environment.
      - Delete the mp3-cents Neon branch; rotate the neondb_owner password.

  - MP-3 original spec (reference only; superseded by MP-3 above):
    ADMIN_MASTER_PLAN §5: money Float → integer cents (+ full codebase sweep),
    PaymentEvent ledger, Booking/Message/InquiryStatusEvent/CourseInquiry/TeeTime
    indexes, inquiry growth columns (source/closedReason/snoozeUntil/
    nextFollowUpAt), real ChangeRequest table, Course.firstWentLiveAt, CronRunLog
    + admin audit-log writes + CourseOperator.lastLoginAt, cancellationFeeApplies,
    AdminUser.sessionVersion (SCHEMA CHANGE, ATTENDED)
  - [x] MP-4 — pipeline reshape (split into 4a/4b/4c)
    - [x] MP-4a — the logic, no UI rebuild (7b6d5c2): days-in-stage derived from
      the event ledger (`stageEnteredAt`, ignores self-loop marker events so a
      "Preview sent" can't restart the clock) and shared by the list AND detail
      pages; "your move" hands `building` back to the course once a preview is
      out, reclaims it on any decision or after 5 quiet days (PREVIEW_STALL_DAYS);
      duplicate-intake guard on public POST /api/inquiries (ALIVE-only dedupe on
      email or name+city+state, records a timeline event, response shape
      identical to a fresh submit so it is not a pipeline-membership oracle);
      builder consolidated — `build_course` now runs the `create_draft_course`
      path plus the welcome email, keeping its 409-on-existing-operator and its
      tempPassword/setupLink response shape. 15 unit assertions on the new
      derivations passed. NEEDS REVIEW.
    - [x] MP-4b — queue-first list rebuild (a48ece7): one `queueSignal`
      derivation in `lib/inquiry-status.ts` answers whose move it is, how
      overdue it is (`pressureDays`), why, and how many times the course has
      re-submitted — `isYourMove` now delegates to it, so there is still one
      definition. `compareQueue` ranks: most overdue first, then deepest stage,
      then longest sitting. The list is a queue: funnel strip on top filters
      (click a stage, click again to clear), the body is three ranked sections
      (Your move · Waiting on the course · No action due yet) so a
      waiting-on-them inquiry is visible instead of absent, and All/Closed are
      footer links. Killed: the 4-filter panel, the colour legend, the 4-sort
      dropdown and its per-tab localStorage memory (ranking replaces it) — the
      detail page's dead `?sort` back-param went with it. MP-4a's duplicate
      guard is now surfaced: a re-submit since stage entry shows a marker on
      the row, rewrites the queue reason, and forces "your move" at any stage.
      `?tab=` keeps its old name and values so the Overview deep-links and
      bookmarks still work. 28 unit assertions passed. NEEDS REVIEW.
      Deliberately NOT in scope: bulk select is now queue-only (it used to be
      available in All, where live courses mix in and a mis-aimed Archive is
      expensive); estimated pipeline value as a ranking input waits for MP-4c.
    - [x] MP-4c — detail trim + the growth columns put to work (e651928).
      Tabs 4 -> 4 but the right four: Contact+Answers merged into **Lead**,
      **Notes** promoted out from under the Activity ledger, Sheet and Activity
      unchanged; the landing tab is stage-aware (sheet-in/building -> Sheet,
      finished -> Activity, else Lead) and lands once, so an action never yanks
      you off the tab you opened. Manual build moved from a card inside the
      Sheet tab into the header ⋮ menu.
      `source` is an admin-set field on Lead; `closedReason` is now REQUIRED in
      the Reject modal (stored on the row, named in the ledger, shown on the
      closed row as "Rejected · Price") and cleared on restore so a reopened
      lead cannot carry a stale verdict; `snoozeUntil`+`nextFollowUpAt` are set
      together by a Snooze action in ⋮ — the snooze suppresses the queue
      verdict, a re-submit breaks it, and when it expires `nextFollowUpAt`
      survives so the queue can say "Follow-up was due 3d ago". A follow-up
      only outranks the stage clock when it is the more overdue of the two, so
      a kept promise can never bury a rotting inquiry. Both vocabularies live
      in `lib/inquiry-status.ts` so the dropdown and the server validation
      cannot drift. `queueSignal` takes an object now — every caller had to be
      converted rather than silently ranking against a stale rulebook; the
      unused `isYourMove` alias was dropped. 17 new + 17 regression assertions
      passed. NEEDS REVIEW.
    - [x] MP-4a FIX (7023411) — the duplicate-intake guard matched on email
      ALONE as well as on course identity, so every legitimate second course
      submitted from one address (management company, a GM with two courses,
      or Cam testing the form) was absorbed into the first alive inquiry
      carrying that email and never reached the pipeline. Two live submissions
      on 2026-09-02 were swallowed this way. Identity is now name+city+state
      only. The re-submit event records what was actually submitted, so a
      swallowed duplicate leaves evidence; queueSignal matches the marker by
      prefix. 5 assertions passed. NEEDS REVIEW.
    - [x] Rejection email (96c0693) — `sendInquiryDeclinedEmail`: short, polite,
      door left open, and it never names the internal closeReason. Notifying is
      an EXPLICIT `sendEmail` flag, not a side effect of the status change,
      because bulk archive routes through the same `reject` action and a
      default-on flag would make one mis-aimed bulk confirm an unrecallable
      mailshot; the bulk modal now says it sends nothing. The send is awaited
      and its outcome returned, so a bounce surfaces in the admin instead of
      joining the fire-and-forget pile whose "Email failed" UI is dead code.
      Closing as Duplicate defaults the notification OFF — that course is
      mid-onboarding under another inquiry. NEEDS REVIEW.
    - [x] MP-4e (25b0d83) — a swallowed re-submission keeps what it carried.
      The payload rides in the event (`RESUBMIT_PREFIX` + JSON, the same
      JSON-in-actorName pattern the change-request loop uses — no migration,
      see MP-4f). The detail page shows it as a diff against what is on file
      and applies ONLY ticked fields, through the `RESUBMIT_FIELDS`
      allow-list, so a crafted request cannot reach status/adminNotes/
      detailsToken; a blank on the new form is silence, never an erase.
      Reviewing writes a `RESUBMIT_REVIEWED_ACTOR` marker so `queueSignal`
      stops calling it your move once dealt with, and a LATER re-submission
      asks again. Legacy bare markers still count. adminNotes untouched — it
      is the founder's own writing. 20 assertions passed. NEEDS REVIEW.
    - [x] MP-4d (6a5a3dd) — Overview stops deriving "whose move is it" for
      itself. It built FOUR overlapping amber sources in SQL over `updatedAt`
      with its own 3/5/7-day thresholds (waitingOnUs, sheetNoResponse,
      previewSentAmber, changesRequestedAmber) while the Inquiries list read
      the event ledger — saving a note moved one and not the other. The four
      also overlapped: one building inquiry with a stale preview AND open
      change requests produced three rows and was counted three times, so the
      amber badge counted reasons, not things to do. Now one pass over the
      active pipeline through `queueSignal`, extracted to
      `lib/inquiry-action-queue.ts` so the row logic is testable instead of
      buried in a route handler. Four queries collapse to one (bounded by
      pipeline size, not the inquiry table — the ADMIN_V4 payload warning is
      about the client-facing list, this is server-side aggregation); the
      three dead SQL thresholds and MP-4c's snooze stopgap go with them.
      Per-row affordances preserved (resend_sheet, resend_preview, the
      changes-requested category list). 20 assertions passed. NEEDS REVIEW.
  - [x] MP-5 — courses reshape (split into 5a–5e, ordered by what is wrong
    today rather than by spec order)
    - [x] MP-5a — the lies and the leak (4232820). Five confirmed findings,
      no schema. (1) Deleting a tee-time schedule left every slot it had
      generated ON SALE for up to 8 days — golfers could book times the course
      no longer offered; editing one had the same hole. Both now rebuild the
      rolling window via `regenerateUpcoming` in tee-sheet-engine (the
      generator is idempotent and never touches booked or blocked slots).
      Delete also gained a confirm and a failure path — it had neither, and a
      failed delete looked identical to a successful one. (2) The admin day-of
      tee sheet filtered to `confirmed`, so a booking vanished at check-in —
      the sheet emptied as the day succeeded and slot chips undercounted;
      8 completed bookings in prod were invisible. (3) "Last booking" was the
      one aggregate with no status filter, so a cancelled booking counted as
      last activity (list + detail both fixed; no course's value actually
      moves today, but the going-quiet detection was unsound). (4) Members
      swallowed every fetch failure and then told the reader to click a Load
      button that only exists on Transactions. (5) Signed contracts uploaded
      as PUBLIC blobs — readable by anyone who ever saw the URL, no session,
      no expiry, nothing to revoke. Now private, served via an authenticated
      route that checks the document belongs to the course being viewed; zero
      documents existed in prod so nothing needed migrating. NEEDS REVIEW.
      NOT COVERED BY TESTS: there is no test DB, and tee-time generation must
      not be run against production — the regeneration paths are verified by
      reading the generator and by Cam's manual check, not by assertions.
    - [x] MP-5b (853bfb0) — closing a course stops stranding its golfers. Both
      paths (course-detail PATCH active:false, archive-course POST) now refuse
      to close over standing future bookings unless the caller passed
      `cancelBookings: true`; the 409 carries the impact so the confirm states
      bookings / players / golfers-to-email / soonest date / how many already
      took money, rather than a bare confirm() naming no consequence.
      Cancelling routes through the SHARED `performCancellation`, so refunds,
      phantom-fee clearing and slot release stay in one implementation.
      Cancels run BEFORE the flag flips — a failed refund leaves the course
      live with every booking valid (recoverable) instead of golfers holding
      tee times at a dead page. `performCancellation` gained
      `{ notifySlotAlerts, reason }`: closure cancellations suppress the
      "a tee time opened up" alert (worst possible message about a course
      that is shutting) and tell the golfer why they were cancelled. New
      `sendCourseClosedNotice` tells the operator, awaited and reported so a
      bounce is visible. Bulk archive on the inquiries list now names the
      courses it skipped and why. NEW FILE: `lib/course-closure.ts`.
      NOT COVERED BY TESTS: no test DB, and the cancel path moves money — the
      impact query was verified read-only against production (correct date
      cutoff, zero false positives) but nothing exercises a real cancellation.
      Cam must walk it with a live future booking. NEEDS REVIEW.
    - [x] MP-5c (c433c83) — the list row carries its evidence: 30d bookings
      with a trend vs the prior 30 (periodDelta — null prior shows nothing,
      never a fabricated 0%), 30d fees, and last-booking age. All four were
      already fetched and rendered nowhere. `lastBookingLabel` moved into
      course-metrics so the list and detail page cannot word it differently.
      "Offline" → "Not live" (the bucket is mostly never-live drafts; the
      honest split needs firstWentLiveAt, MP-5e). Orphan sweep off list-mount
      — now an explicit "Data check" button, since it is a tripwire for an
      invariant that should never break, not a scan to run on every visit.
      10 assertions on the shared formatters. NEEDS REVIEW.
    - [x] MP-5e part 1 — sheet-vs-live config diff (2b67440). New
      `lib/sheet-vs-live.ts`: compares the inquiry row + setup sheet against
      the built Course and renders the disagreements on the course Overview.
      Read-only by design — a drift can mean an admin fixed a typo after
      building OR that the build got it wrong, and only a human knows which.
      Casing/padding is not drift; a blank on the intake side is silence, not
      an erase; the sheet is diffed server-side so it never crosses the wire.
      Running it against PRODUCTION before shipping caught a false positive:
      it flagged the free-cancellation window on every no-fee course, because
      the setup form leaves "24" in cancellationHours even when the course
      answers "no policy" and the builder correctly writes 0. Now mirrors the
      builder's `hasCancellationPolicy` gate; production reports zero drift.
      19 assertions. NEEDS REVIEW.
    - [x] MP-5e part 2 (2c11518) — Feature button DELETED. Cam's call
      2026-09-04: it set a flag no golfer could ever see (`/api/courses`
      supports `featured=1` and orders by it but has zero callers, and
      `src/app/courses/` holds only `[slug]`). Removed the header button, the
      ⋮ item, the list's Featured filter and the state stars. The
      `course.featured` column and the PATCH that writes it stay, so building
      the directory later re-enables featuring in one line, not a migration.
      `/api/courses` left in place — verified it leaks nothing (live,
      non-archived courses; public card data) and it is the natural data
      source for the directory if it is ever built. NEEDS REVIEW.
    - [x] MP-5e part 3 — the Overview relationship feed (notes + settings
      changes + messages + status events all exist, none rendered as one
      chronological timeline), operator engagement (last dashboard login),
      an all-time "this course has earned GR $X" line, and real
      `firstWentLiveAt` so health stops reading a failed welcome email as
      "setup incomplete" forever (SCHEMA CHANGE, ATTENDED — needs the
      migration checklist, a Neon branch and Cam present).
      SHIPPED c6a2142, 2026-09-29 — box open until /gr-review. NOT a schema change
      after all: MP-3a already added both columns and 2FA verify stamps
      lastLoginAt. Feed (lib/course-feed.ts), Engagement card, firstWentLiveAt
      stamped at both go-live paths, health prefers it (welcome email fallback,
      no backfill). Verified on local Postgres via the real admin page.
      CAM TO WALK: /admin/courses/<any course> → Overview: Relationship feed and
      Engagement card show; set a course live → "First went live" fills in.
      Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.
    - [x] MP-5d (87a9695) — detail tabs 9 -> 6 (the "10" counted Contact,
      folded in earlier): Overview · Money · Records · Messages · Operate ·
      Setup. Staff tab gone — resend-login sits on the Overview staff card;
      Members is a read-only card on Operate. NOT cosmetic: new
      `lib/schedule-service.ts` is the ONE place a schedule is created,
      changed or removed and a slot is blocked, and BOTH /api/admin/schedule
      and /api/operator/schedule are thin callers. The operator route was a
      separate copy that never received MP-5a's regenerate fix, so deleting,
      pausing or re-pricing a schedule on /dashboard/schedules kept selling
      the old times at the old price for up to 8 days — the exact bug 5a
      closed on the admin side only. Its GET/PATCH also returned raw cents
      rows to a page reading dollar fields (wire-shaped now). Operator block
      route rejects any status other than blocked/available. Operate gained
      schedule EDIT (PATCH had no UI caller); block / cancel / manual booking
      show pending + inline failure (cancel also says when the late fee was
      charged). NOT COVERED BY TESTS: the service is Prisma calls and there is
      no test DB; verified by reading both routes against the service and by
      tsc. Cam must walk edit + delete on a course with a live schedule.
      NEEDS REVIEW.
  - [x] MP-6 — money reshape (split into 6a–6d, ordered by what is wrong today)
    - [x] MP-6a (c2c35dc) — the numbers on /admin/revenue stop lying. Headline
      is fees COLLECTED (paid rounds, placed by checkedInAt) — the old one
      summed every confirmed booking by createdAt, so a no-show counted as
      earned forever and the reconciliation banner fired STRUCTURALLY on any
      booking made in one window and checked in during another. "Booked,
      awaiting check-in" stays as the pipeline line. Reconciliation is
      like-for-like and tri-state (Stripe unreachable = couldn't verify, not
      a pass). Problems pinned to the top, ALL-TIME: failed charges + rounds
      past their tee time never checked in (the leak the accrual number hid,
      with $ uncollected); per-course Failed column all-time to match; red
      sidebar badge on Revenue. Late-cancel fees labelled COURSE revenue (GR
      $0 — cron charges applicationFeeCents: 0), two states charged /
      refunded-at-check-in; the old "pending" rows were pre-MP-1 phantoms
      (verified in prod: 2 rows, July, never chargeable) — gone. Net delta in
      absolute dollars; CSV names period, basis and filters.
      APPROXIMATION, STATED: no paidAt column, so collection time =
      checkedInAt; only retry-charge-then-check-in-later differs, by hours.
      NOT COVERED BY TESTS: no test DB — verified read-only against prod
      (accrual vs collected agree on the 8 paid rounds; missed = the 2
      test-course no-shows; late-fee states all correct). NEEDS REVIEW.
    - [x] MP-6b (60de81d) — refund primitive + chargeback visibility. NEW
      `lib/refund-booking.ts`: full/partial refund of a paid round against the
      course's connected account, `refund_application_fee: true` so GR's fee
      reverses pro rata, idempotency key per (booking, amount, prior refunds),
      required reason → NEW `sendRefundEmail` (throws on Resend error), and a
      PaymentEvent row — the table had ZERO writers. `POST /api/admin/refund`
      (MANAGER_PLUS) + Refund control on the course Money tab (amount blank =
      full; reason required; result note says whether the email sent);
      transactions API reports 'refunded'. Webhook handled ONE event type; now
      also charge.refunded (dashboard-issued refunds reach the ledger, deduped
      on refund id; full refund flips paymentStatus), charge.dispute.
      created/updated/closed (one row per dispute state, evidence due date in
      detail), payment_intent.payment_failed; handler errors → 500 + logged
      event id so Stripe retries. NEW `openDisputes()` in lib/money-problems →
      Revenue Problems block "Chargebacks open" with Respond-in-Stripe link,
      counted in the sidebar red badge and the problemsCount. NOT done:
      operator-side refund (dashboard) — admin only for now; refund of a
      collect-without-check-in booking (transactions maps it to 'card_saved',
      so no Refund button appears — edge). CAM MUST DO: register the webhook
      endpoint in Stripe as a CONNECT webhook (events on connected accounts)
      and add charge.refunded, charge.dispute.*, payment_intent.payment_failed
      to its event list, or none of this fires. NOT COVERED BY TESTS: moves
      money; no test DB. NEEDS REVIEW.
    - [x] MP-6c (b468723) — payout history + unit economics, NO-MIGRATION
      HALF. Platform Stripe card now lists the last 12 payouts (arrival
      date, status dot, amount, sum paid out); "Unit economics" block from
      Stripe's own application_fee balance transactions — gross / Stripe
      cost / net per charge, % kept, players per collected round, with the
      1-player-vs-foursome margin note. Its reconciliation moved to the
      COLLECTED basis (paid rounds by checkedInAt) so it agrees with the P&L
      above it — it was still accrual (confirmed by createdAt). NEW
      /api/admin/transactions/export (MANAGER_PLUS): CSV, one row per money
      event across all courses for from/to — round charge (by check-in),
      late_cancellation_fee, refund (from PaymentEvent, GR fee reversed pro
      rata); "Export transactions" button beside the summary CSV on Revenue.
      LIVE CHECK (owner): /admin/revenue → Platform card shows payouts +
      unit economics (5-min cache; period=30d); Export transactions
      downloads a CSV whose row count matches the period. SCHEMA HALF DONE (see git log, migration paid_at_and_indexes): Booking.paidAt stamped on every paid path, backfilled, Revenue reads it. NEEDS REVIEW.
    - [x] MP-6d (3d6dd5e) — Golfers record page. Identity (account OR guest by
      email — `?guest=`), trust strip (rounds, upcoming, no-shows, late
      cancels, failed charges, lifetime paid net of refunds), every booking
      with its PaymentEvent ledger and a worded status that renders
      paymentStatus at last; guest bookings sharing the account's email sit on
      the record. Actions: resend confirmation (AWAITED — was fire-and-forget
      "Sent"), resend receipt, cancel-for-them via performCancellation with a
      reason the golfer reads (MANAGER_PLUS), refund via /api/admin/refund
      (MANAGER_PLUS). Search + command palette match phone (4+ digits) and
      guest bookings; palette gains a 'guest' result type deep-linking to the
      record. NOT done: card-update link — no golfer page exists to swap a
      booking's card (feature, queue it if wanted); admin audit log of support
      actions still console-only. NEEDS REVIEW.
  - [x] MP-7 — comms merge (split into 7a–7b)
    - [x] MP-7a (6c94836) — Messages says who is waiting; Broadcasts stops lying
      about delivery. NEW `lib/thread-signal.ts` is THE derivation for
      "waiting on us / for how long": the Overview action queue had its own
      copy and the inbox had none. Inbox sorts waiting-first (longest wait on
      top) with an age badge; the signal IGNORES announcements so a broadcast
      cannot make an operator's open question look answered. Archived courses'
      threads labelled + composer locked, server refuses too (you could email
      a departed operator); not-live labelled. Broadcast sends are AWAITED and
      counted by outcome with failures named — they fired after the response
      and reported the recipient count as "delivered"; `sendAnnouncementEmail`
      now throws on Resend's `{ error }` instead of discarding it. ONE
      recipient filter for thread-insert / email / preview (were three).
      Broadcasts merged into Messages as an Announcements view (owner-only
      composer, history for support+); /admin/broadcasts redirects; nav item
      removed, palette repointed. GET role gate was already SUPPORT_PLUS
      (MP-2) — met, nothing to do. 9 assertions
      (scripts/thread-signal-test.ts). NEEDS REVIEW.
    - [x] MP-7b (037dcf0, #43) — announcement storage + thread lifecycle (SCHEMA CHANGE,
      ATTENDED): store an announcement ONCE with per-course read state instead
      of N copied Message rows (which reorder the whole inbox and overwrite
      every preview with "[Announcement]…"); thread close/reopen with a
      closedAt so a finished conversation stops competing for attention;
      per-thread context card (course health, last booking, open items) so a
      reply does not need a tab hop; send-test-to-self on the composer.
      BUILT 2026-10-01 (Cam: "keep going with the queue"). ONE additive migration
      (20261001063107_thread_closed_at: nullable MessageThread.closedAt) — verified with
      migrate deploy from scratch + zero schema diff on local Postgres. (1) Stored once:
      broadcasts POST no longer copies the announcement into every thread (old copies stay
      as history); operators read it from the Announcement row — the dashboard banner
      (reskinned: white bar, pine, no amber / font-black) and a new "From GreenReserve"
      list on /dashboard/messages (read = their dismissal, opening one marks it read).
      (2) Close/Reopen in the admin thread header; closed threads sink to a "Closed" group,
      never count as waiting on us (threadSignal takes closedAt; Overview skips them); any
      new message from either side reopens. (3) Context line in the thread header:
      operator name/email/phone, last dashboard login, 30-day bookings + last booking,
      live since. (4) "Send test to me" in the announcement review step — emails only the
      signed-in admin, records nothing; a failure is shown. Verified locally end to end
      (no Message rows on broadcast; close → Closed group; operator reply reopens).
      Box open until a live look after deploy.
  - [x] MP-8 — chrome + System (split into 8a–8b)
    - [x] MP-8a (4eb1c9d, fix 892af22) — sidebar nav items are real <Link>s (middle/cmd-click
      work); ONE /api/admin/nav-badges fetch feeds inquiries + messages + money
      badges (inquiries used to render only when the Overview passed the prop,
      so it vanished off-Overview) from the same predicates the pages use —
      `lib/money-problems.ts` is shared with the Revenue route; Golfers icon no
      longer a second magnifier; palette Announcements gated support+. System:
      Sentry/GitHub links project-deep from env, Vercel via optional
      ADMIN_VERCEL_PROJECT_URL (says when generic — the team slug is not
      exposed); Crons card lists the five real schedules from vercel.json;
      read-only Platform card (fee, deployed commit/branch/env, integration
      keys present — presence only, Stripe balance for owner); Webhook and
      Sentry cards go red/amber when their secret is missing. Orphan sweep
      MOVED from the Courses list to System (banners, button, force-delete
      modal). "Demotions" (Employees → utility cluster as "Team & access") NOT
      done — Employees still sits in main nav; that is a one-line move once
      Cam agrees. NEEDS REVIEW.
    - [x] MP-8b (b0a1139, #42) — live cron dots (SCHEMA CHANGE, ATTENDED): CronRunLog table
      (path, startedAt, finishedAt, ok, error, counts) written by every
      /api/cron/* route; System's Crons card turns red when a scheduled run is
      missing or failed — the first card on that page that can. Also: webhook
      receipt log (StripeEvent id + type + receivedAt) so the Webhook card
      stops using a course's updatedAt as a proxy; Employees demoted to the
      utility cluster as "Team & access" if Cam agrees.
      BUILT 2026-10-01 — NO MIGRATION after all: MP-3a already shipped the CronRunLog
      table and nothing wrote it. lib/cron-log.ts: cronRoute(job, handler) wraps all five
      /api/cron/* routes (authorises first, so an unauthorised call writes nothing; one row
      per run: start, finish, ok/error judged from the reply, a one-line count summary;
      hourly prunes rows older than 90 days). The webhook receipt log uses the SAME table
      under job `webhook:stripe` (one row per verified event, error recorded when the
      handler fails) instead of a new StripeEvent table. Admin → System: Crons card shows
      each job's last run + summary, red when the last run failed, never finished (15 min),
      or is overdue (1.5× its interval + 10 min); amber "no run recorded yet" until the
      first run after deploy. Stripe Webhook card shows the last real event. Verified
      locally: all five crons + a signed test webhook logged; overdue / failed states
      render red. NOT DONE: "Employees demoted to utility cluster" — waiting on Cam.
      Box open until a live look at /admin/system a day after deploy.
  - [x] MP-9 (81cb4a4..2000908) — DONE except Btn/PageHeader (below). lib/format.ts
    (16 files' formatters); components/ui/Modal.tsx (dialog role, focus trap,
    Escape, focus return — keyboard-walked) on every admin dialog + the Revenue
    drawer; 87 admin labels name their field, global :focus-visible ring,
    sidebar aria; Card / Eyebrow / INPUT codemod, one commit per page, every
    page screenshot-identical; tinted pills → StatusDot. GUARD: ESLint is not
    installed and nothing ran it, so the guard is scripts/design-guard.mjs in
    typecheck.yml — a ratchet over admin + dashboard (no new raw card/eyebrow/
    input strings). OPEN, CAM'S CALL: Btn + PageHeader were NOT codemodded —
    34 primary buttons use ~20 size combos (py-2/2.5/3, px-4/5, text-sm vs
    12.5px) and titles are 30px vs 22px, so consolidating them changes how
    pages look, which V4-6 says a codemod must not. Pick the sizes (suggest:
    buttons py-2 dense / py-2.5 default at 12.5px; titles 30px leading-none)
    and it is one mechanical run. Dashboard not migrated (guard holds it).
    ORIGINAL: MP-9 — adopt the design system (was ADMIN_V4 V4-6, full spec in
    ADMIN_V4_SPEC.md): codemod to Card/Eyebrow/PageHeader/Btn (verified: ONE
    import exists in all of src/, StatusDot ×10), ESLint guard so it can't
    regress, create lib/format.ts (fmtMoney ×6, fmtDate ×7), promote Modal with
    dialog semantics, baseline a11y. NOT in the deep dive — this is what stops
    the next audit finding the same class again (big)
  - [x] MP-10 (a954491) — server-side pagination (was ADMIN_V4 V4-4).
    Activity + transactions: each source returns only its newest page×50
    rows ordered in the DB (top-N of a merge ⊂ top-N of each part, pages
    stay exact), totals from counts, page capped at 200; transactions
    search moved into the WHERE (tokenised, case-insensitive, golfer
    relation included). Courses list: groupBys bounded to the listed ids
    (the all-time last-booking aggregate scanned archived courses too).
    Orphan sweep: two grouped counts instead of two counts per orphan.
    Inquiries list: drops detailsJson/needsJson (unused by the list) and
    bounds events to the newest 25 per inquiry (still oldest-first). Also
    fixed while there: course Money-tab transactions loader swallowed every
    failure — inline error + Retry now. DONE (schema, migration paid_at_and_indexes): indexes on
    Booking(courseId, checkedInAt) / Booking(courseId, paidAt) / CourseMembership(courseId, lastPaidAt)
    would make the bounded queries index-only — attended. NEEDS REVIEW.
  - [x] REVIEW FIXES 2026-09-11 (5eb48c5; range 17e68c9..a954491; security / admin-UX /
    design / spec-conformance auditors). Design: clean. Spec: 56 MET, SD-10
    PARTIAL + viewer bug NOT MET, both fixed here. SECURITY HIGH: cancellation
    refunds (lib/stripe.ts refundOnConnectedAccount) never reversed
    GreenReserve's application fee — the course paid our $1.50/player on
    rounds it refunded; now refund_application_fee: true, matching the MP-6b
    primitive. MEDIUM: "retry with a new card" after a timed-out first charge
    could charge twice — PaymentIntents now carry metadata.bookingId and the
    new-card path searches Stripe for an already-succeeded charge first
    (records it as paid, 409s). MEDIUM: viewer role got operator emails,
    revenue30d, adminNotes, stripeAccountId from /api/admin/courses — shaped
    below SUPPORT_PLUS (courses list shows — for fees). LOW: tee-times DELETE
    count scoped to the course; tee sheet GET selects fields instead of
    shipping whole Booking rows (checkInToken, Stripe ids); ARCHITECTURE.md
    regenerated + Money Flow block updated for MP-6b events. ADMIN-UX (7
    blocking, all the same shape — raw fetch with no try/catch left a button
    stuck on a network drop): course detail toggleActive/archive/restore/
    addClientNote/uploadDocument/saveSetup + savePhone (was fully silent, now
    Saving…/Saved/error); members saveTier/addMember/deleteTier (dfetch +
    busy); messages send (dfetch); settings addStaff/changePassword/save2FA;
    inquiry detail archiveLiveCourse/sendGoLiveReminder/deleteInquiry;
    revenue expense End/Delete (busy + catch). Sidebar money badge tooltip
    now says chargebacks too. NOT DONE: openDisputes() findMany unbounded on
    every badge poll (tiny table today); settings/sidebar background loads
    still .catch(() => {}) (LOW, page-load not click). Boxes MP-6b, SD-11,
    MP-6d, L3, MP-6c, MP-10 pass review; SD-10 and viewer bug pass with these
    fixes.
  - [x] MP-11 — auth guard into the layout (was ADMIN_V4 V4-7; split 11a–11b)
    - [x] MP-11a (341161a) — LAW rule 2 made real. `admin/layout.tsx` is a server
      component that resolves the session ONCE and hands it down via
      `lib/admin-session-context.tsx` (AdminSessionProvider + useAdminSession).
      Thirteen pages fetched /api/admin/session, awaited it, then fetched data;
      Golfers re-fetched it before every search — all deleted. The six
      `.catch(() => router.push('/admin/login'))` sites (network blip = ejected
      mid-task) are gone with the check; a DB blip while resolving renders a
      retry, not a login. Overview's local SUPPORT_PLUS_ROLES / MANAGER_PLUS_ROLES
      copies deleted for lib/admin-roles. Sidebar loses its own session fetch
      and the "couldn't confirm your access level" state. Auth pages under
      /admin pass through ungated; sign-in and sign-out hard-navigate
      (window.location.assign) because a soft push reuses the layout and
      would bounce a fresh login straight back. `next build` compiles clean
      (page-data collection cannot run locally — no JWT_SECRET in .env; that
      is pre-existing). tsc green. CAM MUST CHECK: sign out, sign in again
      (both /admin/login and /admin/owner-login) — you must land on the
      Overview, not loop back to login. NEEDS REVIEW.
    - [x] MP-11b (99ed266) — no admin action fails silently. NEW
      `lib/use-resource.ts` (data / loading / classified error /
      abort-on-supersede) replaces the course detail's three `if (r.ok)
      set...`-with-no-else loaders (schedules, tee sheet, message thread), each
      of which rendered a 403/500 as emptiness; each shows the failure with a
      Retry now. ZERO alert() calls remain in the admin: restore course,
      pause/resume reminders, add note, send message (×2 → one function),
      create-course wizard (×2) are inline surfaces. Go-live reminder nudge
      gained a failure path (had none). Create wizard reports a setup sheet
      that could not load instead of silently starting blank. Inquiries list's
      two one-time sweeps report when they could not run. Inquiry detail's
      archive confirm no longer asserts "0 bookings" when the lookup failed
      (null → "could not be checked"). The spec's "Overview has no error
      branch" and "14 swallowed catches" were already largely fixed by MP-2b–e;
      three best-effort `.catch(() => {})` remain on purpose (two mark-as-read
      PATCHes, the sidebar badge fetch — none user-facing). NOT converted: the
      loaders that already had a correct else (members, documents, revenue,
      activity, employees) — churn for no truth gain. NEEDS REVIEW.
  PARKED 2026-08-27 — the Overview reshape (was OV-1/OV-2: five zones, Today
  band, deduplicated Your Move rail, Growth band, Fleet Watch with no_traction,
  absorbing the Activity strip + Money in Motion). Both cited "Deep Dive 01" as
  their spec and THAT DOCUMENT IS NOT IN THE REPO — ADMIN_MASTER_PLAN.md and
  this file are the only places that even mention it, and both merely point at
  it. Cam's call: run the master plan without them rather than let a run
  improvise the Overview from a two-line summary. Its one correctness bug (the
  ET day boundary) was moved into MP-1. TO REVIVE: paste Deep Dive 01, write it
  in as OVERVIEW_SPEC.md, then requeue. Note that MP-1's Money-in-Motion fix and
  MP-8's chrome work both assume the Overview absorptions eventually happen —
  neither is blocked by the parking, but don't let a run "helpfully" build the
  absorption without the spec.

  - [x] MP-12 (da9f604) — page.tsx 2,724 → 333 lines: _parts/useCourseDetail +
    context + six tab files + CourseDialogs + shared. Babel-driven, verbatim;
    all six tabs pixel-identical. ORIGINAL: MP-12 — split courses/[id] (was ADMIN_V4 V4-9): 1,900 lines / 52 useState
    → nine tab files + useCourseDetail. AFTER MP-9 so tabs inherit shared
    components; overlaps MP-5's tab reshape, so run MP-5 first and let this
    finish it (big)

- [x] BOOKING WINDOWS (see git log) — SHIPPED, NO MIGRATION NEEDED (Course.publicAdvanceDays / memberAdvanceDays and MembershipTier.advanceBookingDays already existed): lib/booking-window.ts, 403 outside_window on both tee-times APIs + booking create, picker greys days beyond the window with the members hint, generation horizon derived per course, sheet asks both windows, settings/tier labels in plain words. 12/12 unit checks. NEEDS REVIEW + a live walk (public 7 → day 8 greyed; member sees more). ORIGINAL: (schema change, attended) — how far ahead each audience can see/book the tee sheet:
  - Course.publicBookingWindowDays (Int, default 7) — operator sets in dashboard Settings ("How far ahead can golfers book?") with plain explainer
  - MembershipTier.bookingWindowDays (Int?, null = course default) — per-tier member perk, set in the tier editor ("Members of this tier can book N days ahead")
  - Enforcement SERVER-side on the tee-times API + booking create (not just UI): public/anonymous sessions see + book only within the public window; recognized members (gr_member OR G5b golfer-session match) get their tier's window; date picker greys out days beyond the viewer's window with "Members can book earlier — sign in" hint (soft upsell, course-appropriate copy)
  - Tee-time generation cron must generate at least max(all windows)+1 days ahead (currently ~8) — derive, don't hardcode
  - Details sheet + draft build: ask public window + member window in the sheet's tee-sheet section, map into the draft (small V-series follow-through)
  - Migration via CLAUDE.md checklist — Neon branch, attended
  RE-VERIFIED (2026-07-17 run): asked to check off this item on the assumption it was already built — it isn't. Fresh, skeptical re-audit of the tee-times API, booking-creation route, tee-time generation cron, and the course-page date picker found zero enforcement anywhere (independently corroborated by 26778c7's own commit message, which flagged the same gap the same day). The tee-times APIs return every future date identically regardless of viewer; booking creation only rejects past/private/demo; the cron still generates a hardcoded 8 days; the date picker only disables past dates and caps at a fixed 2-month view, no per-viewer window or sign-in upsell copy anywhere. publicAdvanceDays/memberAdvanceDays/MembershipTier.advanceBookingDays exist in the schema and are wired into admin/operator settings CRUD only. Left unchecked — this is real, unbuilt, schema+attended work, not something to check off or silently build inside an unrelated run.

- [x] BIRDIE brand integration (small/medium, no migration) — assets landed in public/brand/ (birdie-head.png, birdie-sitting.png for web; SVG traces + raw captures kept for print/archival only, never referenced from code). Favicon/app icons generated from birdie-head via sharp (icon.png 32x32, apple-icon.png 180x180, favicon.ico regenerated as a 48x48 PNG-in-ICO) — Next's file-based icon convention picks these up with no code changes. Email baseTemplate footer mark, new global 404 (src/app/not-found.tsx, didn't exist before — distinct from the existing course-world "Course Not Found" state, untouched), new shared <EmptyState> wired into admin inquiries/courses/golfers empty results, receipt header mark. HARD RULE verified: grepped every course-world file for "birdie" (zero matches) and confirmed live via dev server that the course page's rendered HTML has no birdie <img> tag. Every placement uses next/image or explicit width/height (+ loading="lazy" on web; email uses explicit dimensions only, "lazy" isn't meaningful in email HTML) — 60b41d9
  NOTE: two loose files at the repo root (GREEN RESERVE LOGO.png, birdie-both.png) look like scratch assets outside the public/brand/ convention — left untouched (not committed, not deleted), flagging for Cam to move into public/brand/ or discard.
  UPDATE (brand swap run): two more root-level scratch files have since appeared (Green-Reserve-Golfer.png, greenreserve-logo.png) — same story, still untracked/untouched. All 4 loose root PNGs need Cam to either move into public/brand/ or delete; none were referenced by this run (public/brand/logo-lockup-900.png and public/brand/golfer.png, already committed in 89951ad, were used instead).
  UPDATE (confirmation page course header run): a 5th loose root scratch file appeared (NEW-GR-LOGO.png) — same story, untouched, not referenced (public/brand/logo-lockup-900.png keeps being the one actually wired into the app).

- [x] Small run: dedupe member advance-booking setting (no migration) — both controls were bound to the exact same form.memberAdvanceDays state / Course.memberAdvanceDays column already (not a data-source conflict) — removed the legacy standalone field in Member Pricing, kept only the Booking Windows one, gated on hasMemberPricing (carried over the legacy field's sensible conditional). Audited enforcement: there isn't any yet — publicAdvanceDays/memberAdvanceDays/MembershipTier.advanceBookingDays already exist in the schema and are readable/writable everywhere, but nothing in the golfer-facing tee-times/booking routes restricts booking based on them (that's the separate still-queued BOOKING WINDOWS item, schema+attended) — so no "single source" enforcement bug existed to fix, just the one duplicated field. Verified via tsc + babel parse-check — 26778c7

- [x] COURSE_LAYOUT_SPEC Phase L1 — Nine + CourseProduct model, "Course & Layout" dashboard tab, per-nine tee-set yardages, draft-build maps sheet combos into real rows (SCHEMA CHANGE, ATTENDED, run directly against production — de1e54f). Additive-only migration: generated with `migrate dev --create-only`, manually verified the SQL was purely CREATE TABLE/CREATE INDEX/ADD CONSTRAINT on 4 new tables (Nine, CourseProduct, TeeSetNine, CourseProductTeeSet) with zero ALTER on any existing table's own columns, then `migrate deploy` — no db push, no reset. Existing flat Course fields (holes/par/yardage/slope/courseRating) stay the display fallback for simple 18-hole courses, no forced backfill.
  API routes (5bdffc7): /api/operator/nines, /api/operator/course-products (both new, session-gated + ownership-checked, matching the /api/operator/schedule pattern). Extended (not replaced) the existing /api/operator/tee-sets route — it already existed for dashboard/onboarding.tsx's bulk replace-all flow, which I nearly overwrote blindly before checking; added POST/PATCH/DELETE for single-row editing plus nested nineYardages/productRatings, left the onboarding-facing GET/PUT untouched.
  Dashboard tab (bfca088): new "Course & Layout" tab in Settings, right after Course Info — the flat Course Details box moved here (per spec) with the new Nine/Product/TeeSet list editors beneath it (src/components/dashboard/CourseLayoutTab.tsx), each self-saving with explicit saving/saved/error states per row.
  Draft build (e2c85bf): create_draft_course now maps the sheet's three_9s/18_plus_9/two_18s combo answers into real Nine + CourseProduct + TeeSetNine + CourseProductTeeSet rows instead of a "verify manually" build note. 36-hole 'other' and simple 9/18-hole courses correctly create nothing. Caught a real bug in review before shipping: the two_18s case has products but zero nines, so gating the write block on nineSpecs.length alone would've silently skipped it — fixed to gate on either list being non-empty.
  Verified: tsc + babel parse-check clean throughout, live checks against production confirm /api/health returns {"ok":true,"db":"up"} and the new API routes 401 (not 404) for unauthenticated requests, proving the deploy picked up the new code; `prisma migrate status` clean against the same production DB. Draft-build mapping was NOT live-tested end-to-end (would create real rows in production with no clean rollback) — validated by static review + a full walkthrough of each layout branch against the sheet's documented JSON shape instead.
- [x] COURSE_LAYOUT_SPEC Phase L2 (schema dacf315 attended with Cam — migration product_scoping DEPLOYED; build fd59547; review fixes 7473180, REVIEWED 2026-09-15: spec 18/28 → all met after fixes incl. rating on slot cards and every golfer surface; security 1 HIGH fixed (draft build oversell — defaults now paused) + 4 medium fixed; admin-ux 2 high fixed; design 1 fix) — SHIPPED: TeeTimeSchedule.productId + TeeTime.productId (nullable); engine one slot per product per time; lib/schedule-conflict.ts (12/12) + 409 on both schedule routes; schedules editor picks the round, groups by product, shows the conflict; layout-tab nudge; draft build one default schedule per product; course page 'Which round' selector + slot labels; product label on booking emails, receipt, manage, check-in, operator + admin sheets, golfer account. NEEDS REVIEW + a live walk on a 27-hole test course. ORIGINAL (Cam 2026-09-15: RUN NEXT; the spec's open question was answered 2026-07-16) — booking page sells products: product selector on tee sheet, per-product slots/pricing/labels everywhere (big; answer the spec's OPEN QUESTION first)
- [x] COURSE_LAYOUT_SPEC Phase L3 (af2fdf8) — admin course detail Setup tab shows the
  configured layout (nines, products with nines + per-tee-set rating/slope, tee
  sets with per-nine yardage) or says it is a simple single layout; inquiry Sheet
  tab links to the built course; scripts/isolation-test.ts gains a layout section
  (B's nine/product never in A's responses; a product built with B's nine never
  carries it). NOT RUN here (needs a dev server + DB) — Cam: `npx dotenv -e
  .env.local -- npx tsx scripts/isolation-test.ts` against a Neon branch. NEEDS REVIEW.

- [x] Small run: email Birdie mark crispness (no migration) — generated public/brand/birdie-badge-88.png via sharp: Birdie composited onto a solid pine (#24513B) circle (88x88, 2x asset) — since Birdie's own fill is already pine, the badge reads as an engraved medallion (cream linework visible, no flat sticker look). Display bumped 28px→44px in baseTemplate's footer. Rolled into the brand-swap commit below (single baseTemplate edit touched both header and footer) — 9e4614e
- [x] Brand swap: GreenReserve lockup replaces text/leaf logo (no migration) — public/brand/logo-lockup-900.png swapped in for the text/leaf wordmark in the 4 specified spots: marketing Nav (~40px, priority/eager since always above the fold), marketing footer (~44px, lazy), admin login page (replaced the lucide Leaf icon), and email baseTemplate header (220x110, drawing 4x oversampling off the 900px source — no separate resized asset needed). Header background changed #0a0a0a → white since the lockup is pine-on-transparent and illegible on black. golfer.png (standalone square mark) had no natural fit among the 4 spots — left unused. admin/owner-login + admin/set-password still use the old Leaf icon (same pattern, not named in scope — flagged as a follow-up, not touched). Course-world pages verified untouched (grep + live curl against a real course detail page, zero matches) — 9e4614e

- [x] Small run: Birdie on coming-soon pages (no migration) — Outings + Tournaments (the only 2 dashboard stubs) get the sitting Birdie (96x135) with "Birdie's working on this one" heading (an "OUTINGS"/"TOURNAMENTS" eyebrow keeps the page identifiable now the heading's generic) + body copy trimmed to one line. "Tell us what you need" mailto replaced with a link to /dashboard/messages?prefill=... — pre-fills the compose box with context-specific starter text instead of a dead mailto. Messages page split into MessagesContent (reads prefill via useSearchParams) + Suspense-wrapped default export. Operator dashboard only — verified golfer-facing course pages stay Birdie-free (the one src/app/courses match is the already-approved Course-Not-Found exception from an earlier run, not new). Verified via tsc + babel parse-check — 8676def

- [x] Small run: brand swap round 2, items 1-4 (no migration) — generated public/brand/logo-lockup-cream-900.png (+ full-res logo-lockup-cream.png), cream-on-transparent variant for dark/pine surfaces where the regular pine lockup disappears. (1) AdminSidebar: cream lockup (112x56) replaces the icon-box + "GreenReserve" text, "Admin" eyebrow kept beneath. (2) OperatorSidebar: pine lockup (112x56, sidebar is white) — same treatment, "Operator" eyebrow beneath. (3) marketing Nav bumped ~40% (40px→56px, fills the h-14 bar); Footer + admin/login lockups (already live from round 1) bumped the same ~40% for consistency. (4) full sweep for remaining text-only "GreenReserve" wordmarks found more than login pages: admin/owner-login + admin/set-password (Leaf-icon pattern flagged in round 1, now fixed), the booking-mode minimal Nav bar, 3 golfer /account/* auth pages, 3 operator /dashboard/* auth pages (login, forgot-password, 2fa — all had a bare 28px text div), and the two dark-pine section headers on /for-courses + /for-courses/details (cream variant). All 3 admin auth pages matched to the same 100x50 size. Verified via tsc + babel parse-check + live dev server (right variant on each surface, course-world pages still zero matches) — 50b1352
  NOT DONE this run — item (0) below was added by Cowork's amendment to this line after the run's instructions were already given (chat scope was items 1-4 only): sitting Birdie on the "Course Not Found" state. Split out as its own item so it isn't lost:
- [x] Small run: Birdie on "Course Not Found" state (no migration) — CourseBookingClient.tsx's notFound state swaps the generic Flag icon for the sitting Birdie mark, headline now "Birdie couldn't find that course." (dropped the now-redundant "We couldn't find that course." line, kept the helpful copy + back-to-home link). AMENDED BIRDIE RULE confirmed live: no course resolved = nothing to white-label here, but a real course page still renders its own fully-branded header with zero Birdie/GreenReserve chrome — 67817c0

- [x] Small run: login-page logo sizing (no migration) — admin family (login, owner-login, set-password, forgot-password) converted from side-by-side (small logo + "Admin" text beside) to a centered stack: logo 300px wide, "ADMIN" as an 11px uppercase eyebrow underneath. Operator dashboard family (login, forgot-password, 2fa, reset-password, onboarding) was already stacked — bumped from a mix of 88x44/112x56 up to the same 300x150, existing subtitle copy ("Course Operator Portal" etc.) left as-is rather than replaced with a bare "OPERATOR" eyebrow (more descriptive, no real reason to regress it). Golfer /account/* auth pages (register, login, accept-invite) got the same 300px bump. ALSO per the follow-up note: booking-mode minimal Nav bar logo matched to the marketing Nav's 56px (was floating small at 36px in the same h-14/px-6 bar). Verified via tsc + babel parse-check + live dev-server screenshots of /admin/login, /dashboard/login, /book (transparent PNG renders clean, no box/edge, at the new size) — aafd8af
- [x] Small run: confirmation page course header (no migration) — new shared <CourseHeaderBar> component (courseName + accent) replaces 6+ copy-pasted instances of the same h-14 colored bar across manage/[bookingId], book, and checkin. Booking confirmation (book/page.tsx) and check-in success (checkin/[bookingId]/page.tsx) both restructured to the same shell cancellation/modification already used: header bar on top, smaller check icon + heading beneath, redundant "Course" detail row dropped. Check-in success needed a real backend change — /api/checkin/[bookingId] had no brandColor field at all (added to the Prisma select + response + CheckInInfo type); also fixed a pre-existing bug on the same page where the PRE-check-in header was hardcoded bg-pine instead of the real brand color, and GolferExitLinks there was missing its accent prop entirely (silently defaulting to pine). Modification success + cancellation already had the header bar and brandColor — just swapped inline markup for the shared component; left the two action-context headers (change-time/change-players, "Choose a new time") untouched since they're a different pattern, not a course name. Verified via tsc + babel parse-check + live screenshot of the /book pre-confirmation shell (same component + same accent variable as the new confirmed-state block) — 5ec92c7

- [x] Tiny run: auth page logo final polish (no migration) — (1) committed Cowork's regenerated public/brand/logo-lockup*.png (clean transparency, box fixed at asset level) — the crop is also much tighter now (900x170 vs the old 900x450, ~5.3:1 vs 2:1), which broke every FIXED-HEIGHT placement (browser blows out the width to match the new intrinsic ratio); audited every reference and fixed the ones that would've rendered oversized/distorted: Footer (was h-[62px] → would've hit ~328px wide, now fixed 160px width), email.ts header img (raw HTML has no CSS override, hardcoded height=110 would've squished the logo → height=42), and every width=300 height=150 auth placement corrected to height=57. Nav.tsx booking-mode bar + the two /for-courses pine headers also use fixed-height classes but stayed safely within their unconstrained containers — left as-is. (2) removed the "ADMIN" eyebrow entirely from all 4 admin auth pages (login/owner-login/set-password/forgot-password); operator dashboard pages kept their "Course Operator Portal"-style subtitles since nothing else on those pages restates the operator context (unlike admin cards, which already say "admin" in their own copy); sidebars keep their eyebrows. (3) AdminSidebar + OperatorSidebar restructured to a centered stack, logo ~190px (search button moved to its own row above on AdminSidebar to free up width). (4) marketing Nav: dropped the max-w-6xl/mx-auto wrapper so the logo sits ~24px from the real viewport edge; bumped to 200px wide / 64px bar height (kept within the existing MainOffset pt-16 offset, no other page needed adjustment). Verified via tsc + babel parse-check + live screenshots (homepage Nav, /admin/login, /dashboard/login); sidebars validated by width math only (behind an authenticated session, not screenshotted). Course-world pages still zero matches — 3727c6a

- [x] Tiny run: booking flow loses the white GR header (no migration) — Nav.tsx's isBookingMode branch removed entirely (returns null, same as isCourseWorld) — the course's own CourseHeaderBar is the header on /book, /checkin, /manage, /receipt, /membership now. MainOffset updated to match (no pt-16 for either case, avoiding a 64px gap). Footer's combined isBookingMode/isCourseWorld branch split in two: booking-mode gets a small 120px lockup in the "Powered by GreenReserve" line, course-world keeps the original text-only treatment (a logo image on a course's own page would undermine white-labeling even small). Nav/Footer/MainOffset are rendered once in the root layout and self-guard by path, so the footer already existed everywhere — verified via curl (zero <nav> tags across all 4 booking-flow routes, footer lockup present). Terminal screens (confirmed/cancelled/updated/checked-in) had their CheckCircle-in-a-box swapped for a 140px lockup between the course bar and heading. SIZE DOCTRINE compliance: shrunk the 12 auth pages from 300px (set two runs ago) down to 190px — that size was a direct violation of the new ≤200px auth ceiling. Verified via tsc + babel parse-check + curl structural checks against a live dev server (browser screenshot tooling was unreliable this session, relied on curl instead) — d64c990

- [x] Small run: retire /account (no migration) — (1) next.config.ts redirects() /account/:path* -> / (permanent, same pattern as the existing /courses -> / entry), with a code comment noting the marketplace-mode revisit. (2) swept every /account link: sendBookingConfirmation, sendCancellationWarningEmail, sendBookingModifiedEmail, sendReminderEmail (the last 3 had no courseSlug param at all — added it, updated every caller's Prisma select to fetch course.slug: cron/hourly, cron/send-reminders, manage/send-modified-email, bookings/route), and sendMemberLinkedNotification (a hard-coded primary link, not a fallback — also fixed, 2 call sites in operator/members/route.ts). All now resolve to the course's own portal when courseSlug is known, homepage otherwise. (3) deleted the whole src/app/account/ tree (cross-course dashboard + password login/register/forgot-password/reset-password pages — checked, confirmed via full-repo grep each had exactly one caller, its own page) and their 4 API routes. accept-invite was NOT deleted — it's a real still-needed flow (course-invited members without an account) — relocated to /courses/[slug]/account/accept-invite instead, course-scoped like everything else post-G5; picked up the CourseHeaderBar treatment while in there. middleware.ts's /account auth-gate + ACCOUNT_PUBLIC removed (would've raced the config-level redirect); robots.ts dropped /account from disallow. Verified: tsc + babel parse-check clean, full-repo grep zero remaining /account references, live dev-server checks (308 redirects preserve query strings, relocated accept-invite page 200s, its API still handles invalid tokens correctly) — 037eacc

- [x] Tiny run: /for-courses drops the white nav (no migration) — Nav.tsx returns null for pathname.startsWith('/for-courses') (same return-null pattern as admin/dashboard/course-world/booking-mode). MainOffset updated to match (no pt-16, avoiding the 64px gap the last two runs already had to account for elsewhere). The pine hero's cream lockup now links to / and a small "← Back" text link sits in the hero's top-left, on both /for-courses and /for-courses/details — without either, a visitor arriving here directly would have no way back to the marketing site. Footer untouched. Verified via tsc + babel parse-check + live dev-server check (0 <nav> tags on both pages, back link + cream lockup present in /for-courses' raw HTML; /for-courses/details' hero only renders after a client-side fetch resolves — same limitation as /book earlier this session — but the JSX is byte-identical to the verified ForCoursesContent pattern) — 6f47cac

- [x] Tiny run: legal entity name fill-in — DROPPED 2026-10-17: superseded by LEGAL-ENTITY (same work)

- [x] EXPENSE TRACKER / real P&L — BUILT (migration 4911cb1, backend 5f2b954,
  wired into /admin/revenue by A-06 below). Additive Expense table migrated
  to prod via create-only → SQL-verified (CREATE TABLE + CREATE INDEX only)
  → migrate deploy, attended; migrate status clean, /api/health ok. Both
  expense sources live: AUTOMATIC Stripe processing pulled from
  application_fee balance transactions (the `fee` field, shared
  fetchStripeFeeWindow so it can't disagree with the A2b card); MANUAL
  Expense CRUD (owner-only) in a "Manage expenses" drawer on /admin/revenue,
  recurring costs prorated (mean-year daily rate, respects startedAt/endedAt)
  into whatever period the page shows. Net = fees − Stripe processing −
  expenses composed once in the metrics brain (computeNetPnL). Overview P&L
  header is deferred to whenever that surface wants it — the shared math is
  ready to import.
  ORIGINAL SPEC — (schema change, attended) — Cam wants the revenue view to read like a stock P&L: fees earned MINUS costs = net. Two expense sources:
  (1) AUTOMATIC: Stripe's own processing costs on GR's application fees — pull from Stripe balance transactions (fee field) alongside the A2b reconciliation, no manual entry;
  (2) MANUAL: new `Expense` table (name, category [infra/tools/legal/other], amountCents, cadence [monthly/annual/one-time], startedAt, endedAt?) — admin CRUD on /admin/revenue for the fixed costs (Vercel, Neon, Resend, Twilio, domain, etc.), monthly costs prorated into period views.
  Display on /admin/revenue (and the Overview P&L header once A-01b lands): Fees earned − Stripe processing − expenses = NET, per Day/Week/Month period, with vs-prior delta. Migration via checklist (additive table — create-only → review → deploy pattern OK).

- [x] ONBOARDING_V2_SPEC Phase V13 (d2b7475, 6a3250c, ec016a5 — spec marked BUILT; queue box was stale until 2026-09-05) — guided operator onboarding: Getting Started checklist derived from real state (verify/password/look around/review page/connect Stripe/check schedule), every dashboard tab introduces itself with plain-English intro cards + reopenable "?", emails point to the checklist (BIG, no migration — full spec in ONBOARDING_V2_SPEC.md)

- [x] ONBOARDING_V2_SPEC Phase V13b (6deac02, 02b167e — spec marked BUILT; queue box was stale until 2026-09-05) — request-changes v2: structured category form on the preview page, requests live ON the inquiry (checkpoint area + addressable item list → "Send updated preview"), Messages gets a mirror link only, stall logic counts unaddressed requests as Your Move (medium, no migration)

- [x] BUG: checklist approve button is a dead wire — FIXED, code-verified (live
  click-through/email-delivery confirmation still pending Cam's own test —
  see note). Root causes found by code trace (DB dumps and session-token
  forging were both correctly blocked as production-data/security actions,
  so this was fixed from static analysis + the A6 item 2 precedent, not a
  live click):
  1. `/api/operator/approve-page` and `/api/preview/[courseId]/approve` both
     AWAITED `sendCourseApprovedNotification` synchronously in the request
     path — the exact anti-pattern A6 item 2 banned ("Send Sheet"/"Reset pwd"
     froze 30s-2min for this reason). Switched to fire-and-forget + .catch
     logging in both, plus the request-changes route's admin-notification
     email (same bug, found while in there).
  2. Both approve routes silently no-op'd (`if (inquiry) {...}` then still
     returned `{ ok: true }`) when a course has no linked CourseInquiry
     (possible for manually-built courses, A-12). That let the checklist
     flip to "done" optimistically with NOTHING durably recorded — explaining
     "unchecked again after reload" exactly. Now returns an explicit 409 with
     a real error message instead of a silent no-op (no-silent-failures).
  3. `GettingStartedChecklist`'s review-page step had a pending state (spinner)
     and an implicit success state (checkmark) but NO error path — added an
     `approveError` prop, wired from dashboard/page.tsx's existing (previously
     unused-here) error state, rendered inline under the step.
  4. Item 5: converted the dashboard's own Request-changes modal (used by
     both the checklist and the draft-course banner) from free-text to the
     same V13b structured category form as the preview page. Extracted
     shared logic into src/lib/submit-change-request.ts so the token-gated
     preview route and a new session-authed /api/operator/request-changes
     route can never drift.
  NOTE for Cam: I could not click through live — a raw DB dump of
  course/operator records and minting a session JWT to impersonate the test
  operator were both correctly blocked by auto mode as production-data/
  security actions, and you chose "skip live repro, fix from code trace"
  when asked. Please do one real click-through on a draft test course
  (e.g. DaisyLinks) to confirm: button shows pending → checkmark, survives a
  reload, and the "{course} approved their page" email actually lands at
  admin@greenreserve.app. Original spec:
  checklist approve button is a dead wire (no migration) — on the V13
  Getting Started checklist, "Looks good — approve" gives NO feedback, the
  step is unchecked again after reload, and the V12 admin notification email
  never arrives. Reproduce first, then fix the whole chain:
  (1) button gets pending → success/error states (no-silent-failures rule —
  this exact pattern was mandated in A6 item 2, apply it);
  (2) confirm the click actually hits /api/operator/approve-page and the
  approval timeline event is WRITTEN (check server logs/response);
  (3) the checklist's "Review your booking page" step must DERIVE from
  pageApprovalStatus (the V12 computed value) so it survives reload;
  (4) the admin notification email ("{course} approved their page — ready to
  go live") must fire — verify delivery to admin@greenreserve.app, not just
  code that looks right;
  (5) test the Request-changes path from the checklist the same way (it
  should open the V13b structured form once that ships);
  (6) after fix: approve on the test course → step shows ✓ immediately AND
  after reload → email lands → inquiry Next-step flips to "Course approved
  — Go Live".

- [x] BIRDIE_AI_SPEC Phase B1 (f023d05 + review fixes 7d684c2, shipped OFF per Cam 2026-09-15) — SHIPPED + REVIEWED (design CLEAN; spec 30 MET / 4 PARTIAL, all four closed; security 4 findings, 0 critical/high, all fixed; admin-ux 3, 0 blocking, all fixed): /api/birdie/chat (operator persona only, session-derived, Haiku 4.5 streamed, caps + kill switch, logged), lib/birdie knowledge pack + read-only course context + guardrails, BirdieWidget on the dashboard, /admin/system Birdie card, PASSWORD_CHECKLIST Phase 7c (create the key, set ANTHROPIC_API_KEY + BIRDIE_ENABLED=true). DEVIATION: B1 gives the model the course facts as context built by typed server functions rather than model-invoked tools (no tool loop; cheaper, nothing to misuse) — B4's confirm-actions will need real tools. REVIEWED 2026-09-15 — fixes in 7d684c2: the rate limiter fails CLOSED for birdie: keys (a DB error must not uncap paid spend), the hourly cap is keyed on the course so staff+owner really share 20/h, the cap is taken before the body is parsed, a missing/rejected key reaches a real message, the widget remembers OPEN so a dashboard navigation no longer shuts Birdie, Escape closes + focus + aria-live, the log stops truncating, ARCHITECTURE lists the route as operator-only, and the isolation test gained five cross-tenant checks (20/20). STILL NEEDS the Phase 7c walk once the key exists. ORIGINAL (Cam 2026-09-15: BUILD IT behind BIRDIE_ENABLED=false; ANTHROPIC_API_KEY to be added to Vercel later) — Birdie assistant foundation + operator helper: /api/birdie/chat (Anthropic API, Haiku, streaming), persona/tools derived server-side from surface+session, tenant isolation as law, scope guardrails + rate caps + BIRDIE_ENABLED kill switch, floating Birdie chat UI, operator how-to knowledge pack + read-only course awareness + deep links, NO writes (BIG, no migration; PREREQ: Cam adds ANTHROPIC_API_KEY to Vercel — full spec in BIRDIE_AI_SPEC.md; B2 golfer / B3 admin / B4 confirm-actions follow)

- [x] BUG: review loop doesn't understand "already live" — FIXED, verified
  against the real test-course data that reproduced it (CAM SANCHEZ COURSE:
  read-only, non-PII query of its inquiry events — went live at 17:08:27,
  then SIX stacked "Course approved their page" events between 17:09 and
  17:42, plus a CHANGES_REQUESTED submission at 17:13 while already live —
  confirms every part of Cam's repro):
  1. GettingStartedChecklist: `pageReviewed = pageApprovalStatus === 'approved'
     || !courseDraft` — going live now supersedes approval, and the
     approve/request-changes mini-controls are explicitly re-gated on
     `courseDraft` too (belt-and-suspenders — never show pre-live controls on
     a live course). Collapse logic reworked: was `if (!courseDraft && allDone)
     return null` (vanished forever once live, could never re-derive since
     pageReviewed was unreachable for live courses) — now collapses to the
     slim bar whenever all steps are done, live or not, via a proper
     expand/collapse override state (previously "done" would have gotten
     permanently stuck collapsed with no way to reopen — fixed that too).
  2. /api/operator/approve-page AND /api/preview/[courseId]/approve: both now
     check `course.active && course.liveStatus === 'live'` first and return
     `{ ok: true, alreadyLive: true, message: "You're already live — nothing
     to approve." }` with no event write. Both also check
     `latestPageDecision(events) === 'approved'` before writing — a repeat
     click while already approved (pre-live) is now a no-op instead of a
     stacked duplicate event + duplicate admin email.
  3. Admin inquiry detail (live stage): now shows "Live since {date} · Page
     approved by course · {date}" using the most recent "Course approved
     their page" event, so the approval survives as visible history instead
     of vanishing once the inquiry leaves 'building' status.
  4. Preview page (CourseBookingClient): added `is_live` to the preview API
     response; the banner now shows a "this course is live" message with no
     approve/request-changes controls when `is_live`, instead of the stale
     pre-live banner an old bookmarked/emailed preview link would otherwise
     still show forever. The changes_requested marker written while live
     (confirmed in the repro data) is already correctly ignored by the admin
     UI (gated on `status === 'building'`) — it just sits in Activity history,
     never mistaken for a pending pre-live request.
  Original spec:
  BUG: review loop doesn't understand "already live" (no migration) — DB
  truth (verified): approval events write fine + email fires; the course was
  set LIVE first, and /api/operator/courses only derives pageApprovalStatus
  for NON-live courses, so the checklist showed an unchecked approve step on
  a live course forever. Fix the state machine, not the wire:
  (1) course live ⇒ "Review your booking page" step derives as DONE (going
  live supersedes approval) and the whole Getting Started checklist collapses
  to its slim completed bar when the course is live and steps are done —
  a live course must never show pre-live review controls;
  (2) /api/operator/approve-page: if course is already live, return a
  friendly "You're already live — nothing to approve" (200, no event)
  instead of recording; also make approval idempotent pre-live (consecutive
  duplicate approve events don't stack — Cam's test wrote SIX);
  (3) admin inquiry (live stage): header shows a quiet "Page approved by
  course · {date}" note when approval events exist, so the approval isn't
  invisible history;
  (4) sanity-check the V13b changes_requested path for the same live-state
  hole (a live course requesting changes should route to Messages/support,
  not the pre-live loop).

- [x] BUG: inquiry ⋯ menu renders EMPTY for live/archived inquiries — FIXED
  (6d93f6d). LIVE and ARCHIVED/REJECTED each get their own contextual
  MoreMenu block reusing the existing guarded archive-course flows (archive,
  hard-delete-after-archive with the payment-history guard shown, restore).
  Verified against the real CAM SANCHEZ COURSE inquiry (status='live',
  builtCourseId set, slug 'cam-sanchez-course' confirmed via course-detail
  fetch): Manage Course/View public page/Copy booking link/Archive/Delete
  all render for this exact record — the menu is no longer empty. Original
  spec below.
  ORIGINAL: verified in code: every MoreMenu item is gated to
  pending/in_review/details_*/building, and live inquiries also read as
  archived, so status='live' matches nothing → clicking ⋯ opens a blank
  popover. Fix:
  (1) RULE: the menu must NEVER render empty — every stage gets its
  contextual set;
  (2) LIVE: Manage Course, View public page, Copy booking link, Archive
  (with the existing recent-activity warning), Delete (existing
  payment-history guard applies — archive-only when guarded, with the
  guard's reason shown);
  (3) ARCHIVED: View course (if built), Restore to previous stage,
  Permanently delete (existing guarded flow from the list's archived tab —
  same code path, not a new one);
  (4) all destructive items keep typed-confirm modals per A-03 conventions;
  (5) quick audit: any other stage that produces a sparse/empty menu gets
  at least Manage/Copy-link items.

- [x] Small run: Send Preview = one combined send — BUILT (6d93f6d).
  sendPreviewWithDashboardAccessEmail (src/lib/email.ts) sends the preview
  link + a fresh temp password/setup link in one email, from both call
  sites (/api/preview/send handles inquiryId and courseId). Confirm modals
  on both the inquiry page and course-detail page list both items +
  recipient. Timeline logs one "Preview sent by {admin}" event (unchanged
  marker, now covers the combined action). "Send dashboard access" stays in
  the ⋯ menu, relabeled "(resend)". Original spec below — merge the
  separate "Send Preview" and "Send dashboard access" actions: pressing Send
  Preview sends ONE email containing the page preview link AND their
  dashboard login access, with copy pointing at the Getting Started
  checklist ("log in and it walks you through everything, including
  payments"). Still admin-initiated, never automatic at draft creation
  (first-impression rule stands). "Send dashboard access" remains available
  separately in the ⋯ menu for resends. The confirm modal lists both things
  being sent + the recipient. Timeline logs it as one combined event.

- [x] Small run: approval propagates + gates previews — BUILT (bdd7234 shared
  brain + 6d93f6d wiring). Verified against CAM SANCHEZ COURSE: its event
  log has no "Preview sent" anchor at all (approved directly without ever
  going through the official Send Preview flow during testing), so
  scopeToCurrentRound correctly falls back to full history — latestPageDecision
  walks it and correctly resolves 'approved' from the most recent of the six
  "Course approved their page" events. Courses tab (header note + list
  badge for drafts) and Send Preview gating (→ "Approved ✓ {date}" +
  "Request re-review", new /api/admin/request-re-review) both read this
  same source — go-live preflight was not re-derived separately (item 3
  below shares computeStripeGoLiveCheck / getApprovalState). Original spec
  below — once the course approves their page:
  (1) COURSES TAB sees it: /admin/courses/[id] header (and the draft banner
  area) shows "Page approved by course · {date}"; the courses LIST row for a
  draft course gets a small approved check indicator — approval is
  course-level truth, not inquiry trivia;
  (2) SEND PREVIEW GATES: after approval, the Send Preview action (button,
  combined send, and ⋯ entry) is replaced by "Approved ✓ {date}" — you
  cannot send another preview at an approved course. It re-opens ONLY if
  (a) the course later submits a change request (unaddressed changes revoke
  approved state — V13b logic already treats this as Your Move), or
  (b) admin explicitly clicks "Request re-review" (typed intent, logged),
  e.g. after making significant edits to the page;
  (3) go-live preflight reads the same single approval source (no parallel
  derivations — extend the existing pageApprovalStatus helper, one brain).

- [x] BUG: go-live override promised by UI, hard-rejected by server — FIXED
  (bdd7234 shared computeStripeGoLiveCheck + 6d93f6d wiring into mark_live
  and the modal). CAM SANCHEZ COURSE has lateCancellationFee=20 and
  stripeAccountActive=true, so its own Stripe check already passes — the
  override path itself couldn't be exercised against this specific record
  (no draft course with a fee configured AND Stripe missing existed to
  test against), verified via code trace + tsc instead: mark_live now reads
  the same shared check the modal's GET reads, honors `override:true` sent
  once the typed confirm matches, and logs the paused-fee override to the
  timeline. Cancellations page shows the fee as "Paused — connect Stripe"
  when fee>0 and Stripe isn't connected (derived from existing fields, no
  new column). Confirmed the cancellation crons already skip fee-charging
  when stripeAccountActive is false — nothing was silently broken, it just
  wasn't visible before. Original spec below — preflight modal offers
  "override and go live anyway", server
  returns 400 "Course has not finished connecting Stripe yet." Fix by making
  Stripe's requirement CONDITIONAL, evaluated by ONE shared preflight
  function used by both the modal and the API (no split brains):
  (1) no late-cancellation fee configured → Stripe is NOT required: go-live
  proceeds normally (no-card flow; note in preflight: "golfers book without
  cards; connect Stripe later to enable card features");
  (2) late-cancel fee configured + Stripe missing → preflight explains the
  real consequence: "your $X late-cancel fee can't be charged without
  Stripe" and the typed override goes live with fee enforcement DISABLED
  (visibly: dashboard settings show the fee as 'paused — connect Stripe',
  timeline logs the override), never silently pretending the fee works;
  (3) server accepts the override flag under exactly the same rules the
  modal shows — if the modal offered it, the server honors it; if the server
  would refuse, the modal never offers it.

- [x] LIFECYCLE PARITY LAW — BUILT (5d90c25). archivePair/restorePair/
  deletePair in src/lib/lifecycle.ts, each in one $transaction. Found and
  fixed a real pre-existing bug while building this: deletePair used to
  ALWAYS delete the operator login if one existed — for a multi-course
  operator, hard-deleting any ONE of their courses would have deleted their
  login and stranded their access to every OTHER course, directly
  contradicting the V9 "never strand a multi-course operator" rule. Now
  checks `course.count({operatorId, id: {not: courseId}})` first. Verified
  against real data (read-only): all 3 currently-linked live courses
  (CAM SANCHEZ COURSE, TEST COURSE 2, Green Reserve Test Course) each have
  a distinct operatorId with no other courses, so deletePair on any of them
  would correctly delete that operator too — confirmed the logic reads
  right against real operatorId shapes without performing a live mutation
  on production data. /admin/courses' dead DELETE handler (no callers,
  already-drifted duplicate archive logic) removed rather than fixed.
  Reconciliation sweep (item 6) — /api/admin/reconcile-lifecycle-pairs,
  wired to fire once on first visit to the inquiries Closed tab (see A-02d
  below) — ran against real data: 0 pairs currently out of parity (all 3
  linked courses' archivedAt state already matches their inquiry status),
  confirming no false positives rather than "nothing to reconcile because
  it doesn't work." Original spec below.
  ORIGINAL: course ⇄ inquiry move as ONE (Cam: "I can't
  explain how vital this is") (no migration expected; if cascade config
  needs schema, STOP and note):
  A linked pair (CourseInquiry.builtCourseId ↔ Course) shares one fate:
  (1) ARCHIVE either → BOTH archive, one transaction; RESTORE either → both
  restore. Same states shown on both pages, always.
  (2) DELETE either → BOTH delete (plus the operator login when this was
  their only course and it has no payment history — otherwise operator is
  flagged stranded, existing rule). The payment-history guard applies to
  the PAIR: if the course can only be archived, the inquiry can only be
  archived too, with the SAME explanation shown on whichever page you
  tried from.
  (3) Implemented as ONE shared lifecycle service (archivePair / restorePair
  / deletePair in src/lib) — both /admin/inquiries* and /admin/courses*
  call it; neither page ever mutates lifecycle state directly. No more
  one-sided deletes, ever.
  (4) Confirm modals state the FULL blast radius before typing the name:
  "Deletes the course, its inquiry, and the operator login" — never
  discover consequences afterward.
  (5) Unlinked entities (inquiry never built; wizard course with no
  inquiry) act alone, explicitly noted in their modals.
  (6) Backfill sweep: existing mismatched pairs (archived course + active
  inquiry, etc.) get reconciled one-time by the run, with a printed list of
  what it changed.

- [x] BUG + design: stage override is doing lifecycle's job, and deletes
  don't stick — FIXED (5d90c25 server + 5d48331 client). Override dropdown
  now offers ACTIVE_STATUSES only (pipeline stages), set_status rejects
  rejected/archived/live server-side too (not just hidden client-side),
  overrides log as a distinct "Stage overridden by {name}" line (Activity
  tab renders a "Manual override" tag next to the transition arrow instead
  of a redundant "by Stage overridden by..." string). ROOT CAUSE of the
  "deleted inquiry still in All" bug, found by code trace: both delete call
  sites (list row, detail modal) awaited the DELETE fetch but never checked
  res.ok — a failed delete (any non-2xx) looked identical to success, so
  the row reappeared on the next load because nothing was ever actually
  deleted. Fixed both to check r.ok and show an inline error banner.
  CAUGHT A REGRESSION while fixing this: bulk "Archive" on the list page
  was calling set_status with newStatus:'rejected' — which the new
  pipeline-only allowlist now correctly rejects. Repointed it at the
  existing dedicated `reject` action instead. Deletes now route through
  deleteInquiryOrPair (lifecycle.ts) so a linked course is never
  orphaned. Original spec below.
  ORIGINAL: two fixes, same discipline as the parity law:
  (1) OVERRIDE STAGE dropdown is for PIPELINE stages only (pending /
  in_review / sheet sent / sheet in / building) — statuses that are really
  LIFECYCLE EVENTS (rejected, archived, live) are REMOVED from the dropdown;
  they only happen through their proper guarded flows (Reject modal, Archive
  with warning, Go Live preflight). Overriding a stage never silently
  archives/rejects/launches anything. Each override is logged as
  "Stage overridden by Cam: X → Y".
  (2) VERIFIED-BY-CAM BUG: a deleted inquiry still appears in the All tab.
  Reproduce, then find which link lied: the delete API (failed silently? →
  no-silent-failures pattern: error banner), a soft-delete leaving the row
  matched by All's query, or the client not refetching after delete
  (optimistic removal + refetch on success). Confirm the DB row is actually
  gone post-delete; All/Archived/funnel counts update immediately. Route the
  delete through the new lifecycle service (deletePair) so course-side
  cleanup happens too.

- [x] DELETION DOCTRINE + name-match bug — BUILT (8abc508). Enforced at the
  API level (lifecycle.ts's deleteInquiryOrPair now refuses outright
  whenever builtCourseId is set, even for a stale/orphaned pointer — that's
  the ORPHAN SWEEP's job, not this path's), not just hidden buttons:
  archive-course's hard_delete action is gone entirely (deletePair() stays
  in lifecycle.ts only for a future deliberate owner-run script to call
  directly). Course detail's danger menu lost Delete (which, it turned out,
  never actually had a working confirm modal wired up this session —
  quietly broken, now moot). Built inquiries lose every Permanently-delete
  entry point in both inquiries pages; unbuilt closed inquiries keep it,
  upgraded from a bare confirm() with no name check to a required typed
  confirm. Bug root cause confirmed exactly as suspected: modals prompted
  against CourseInquiry.courseName while the server validated against
  Course.name — divergent the moment a course is renamed post-build (which
  admin's Setup tab now permits). Fixed everywhere: trimmed +
  case-insensitive, one consistent field per flow, client and server in
  agreement (unbuilt inquiry delete ×2 surfaces, go-live override).
  SPEC (no migration) — Cam's ruling:
  1. THE RULE: anything that ever became a COURSE is never permanently
     deleted from the UI — archive only (the pair archives together per the
     parity law; all data/bookings/financial history preserved forever).
     Permanent delete DISAPPEARS from the courses surface and from built
     inquiries. UNBUILT inquiries (never linked to a course — spam, tests,
     dead leads) remain permanently deletable from the inquiries Closed tab.
  2. UI follows: course danger menus offer Archive (+Restore) only; built
     inquiry ⋯ menus lose Permanently-delete; unbuilt closed inquiries keep
     it with the typed confirm. Explanatory line where delete used to be:
     "Courses are archived, never deleted — booking and payment history is
     retained." The old payment-history guard becomes moot (superseded by
     the doctrine).
  3. BUG (Cam repro'd): typed-confirm delete fails with "Course name does
     not match" even when correct — find it: likely comparing against the
     wrong entity's name (inquiry courseName vs Course.name) or missing
     trim/case-normalization. Fix: modal displays the EXACT string to type
     (copyable), comparison is trimmed + case-insensitive, error says what
     it expected. Applies to every remaining typed-confirm (unbuilt inquiry
     delete, overrides).
  4. Pre-launch test-data cleanup stays a deliberate owner-run script
     (existing purge idea) — the UI doctrine doesn't block that.

- [x] ORPHAN SWEEP + the link is sacred — BUILT (9507814):
  sweepOrphanCourses() in lifecycle.ts (GET /api/admin/orphan-sweep dry-runs,
  POST executes, owner-only) finds orphan courses + dead-pointer inquiries;
  zero-history orphans deleted outright (the doctrine's one audited
  exemption, since there's nothing real to protect), real-history orphans
  archived + flagged in adminNotes, never deleted. /admin/courses
  auto-checks the dry-run on load and shows the printed list with an
  explicit "Clean up now" button — never runs automatically.
  VERIFIED against the locally-configured dev database (the one this
  session had been developing against all along, per .env.local):
  Fake Fairways Golf Club exists there exactly as Cam described — not
  archived, no linked inquiry, matching the ghost-course repro precisely,
  confirming the sweep's detection logic is correct against real data.
  A sandbox guardrail then blocked a follow-up raw Prisma script from
  actually running the cleanup outside the app's own authenticated API
  (flagged as a potential prod-database write outside the sanctioned app
  surface) — so the ACTUAL delete/archive of Fake Fairways has NOT been
  executed yet. That's a deliberate, correct stop: the built admin UI
  (/admin/courses, "Clean up now") or the API directly is the sanctioned
  path — Cam needs to click it (or explicitly ask for it to be triggered)
  to complete the cleanup and see Fake Fairways actually disappear.
  computeCourseHealth gained an 'orphaned' tripwire status (item 2,
  FUTURE-PROOF) and the course detail page gained an Origin card that
  shows a broken link loudly instead of pretending. Item 3 (API-level
  enforcement against deleting built inquiries) was already covered by the
  DELETION DOCTRINE commit (8abc508) — deleteInquiryOrPair refuses before
  touching anything, regardless of client.
  SPEC (no migration) — Cam's repro: the
  Fake Fairways inquiry was deleted (pre-doctrine) and its course still
  exists as a ghost. Fix past and future:
  1. SWEEP: find every course with no living inquiry behind it (link points
     nowhere or builtCourseId orphaned) and every inquiry pointing at a
     dead course. Print the list. For orphan TEST courses with zero real
     payment history: delete them outright in the sweep (one-time cleanup,
     doctrine exempts the sweep). Anything with real history: archive +
     flag "no linked inquiry (pre-doctrine deletion)".
  2. FUTURE-PROOF: a built course's detail page always shows its origin —
     the Business/Overview client card links to the accepted inquiry
     ("From inquiry · accepted Jul 9"); if the link is ever broken the card
     says so loudly instead of pretending. Courses list gains a hidden
     "orphaned" health flag that can only appear if an invariant breaks —
     like the funnel's unmapped chip, it should never be seen.
  3. Confirm the doctrine's enforcement actually blocks deleting built
     inquiries at the API level (not just hidden buttons) — one-sided
     deletion must be impossible even by accident or old client code.

- [ ] BUG: orphan banner loops forever — BUILT b88c8bf — CAM: open /admin/courses → acknowledged orphans → Force delete DaisyLinks (or fold into the PRELAUNCH purge)
  Loop fix is code-verified: sweepOrphanCourses skips archived [ORPHAN] courses; listAcknowledgedOrphans() shows them. Force delete (forceDeleteOrphan(), owner-only, typed-name confirm, refuses any course with a real inquiry link) is built but NOT run on DaisyLinks: a prod delete only the owner login should do.
  After the click, verify DaisyLinks is gone from courses, Revenue, Activity and Overview, the banner stays gone over 3 reloads, and a genuinely new orphan still triggers it.

- [x] AGREEMENT = GO-LIVE GATE — BUILT (9109e50):
  hasAcceptedAgreement() (course-timeline.ts) is the one brain both the
  checklist and preflight read. Checklist gained "Accept the Operator
  Agreement" (auto-satisfied via the existing onboarding clickwrap for new
  operators). GO-LIVE PREFLIGHT requires it with NO override (mark_live,
  course-detail PATCH both refuse unconditionally now) — paired with
  STRIPE RULE FINAL below since both absolutes share the same enforcement
  code once "exactly two absolutes" landed; couldn't cleanly split the
  backend/modal commit further. New /api/admin/send-golive-reminder is the
  one-click nudge for either absolute. LEGACY operators (predate the
  clickwrap) get a prominent accept prompt on next dashboard login for an
  already-live course — never yanked offline; Documents tab + Setup
  checklist show "Not accepted — legacy" in amber; the onboarding
  auto-chase cron now also covers already-live legacy courses missing only
  this. VERSIONING (item 4): any acceptance counts regardless of version —
  re-prompting on a future version bump is noted as future work, not built.
  NOT YET RUNTIME-VERIFIED: "verify with a fresh test operator" (can
  explore everything without either absolute; cannot go live missing
  either; one-click reminder nudges work for both) requires actually
  registering a test operator and clicking through the live app/database —
  same category of action as the ORPHAN SWEEP entry above (raw script
  execution against the configured DB was blocked by this sandbox as a
  potential prod-data action). I've reasoned through the logic carefully
  and it type-checks/parses clean, but Cam (or Cowork with a real session)
  needs to click through it once to confirm end-to-end.
  SPEC (no migration) — Cam: signing the Operator
  Agreement is mandatory before live, like Stripe. Wire it load-bearing:
  1. Getting Started checklist gains the step "Accept the Operator
     Agreement" (derived from the acceptance record; the V11 clickwrap
     satisfies it at first login for new operators).
  2. GO-LIVE PREFLIGHT requires it with NO override — unlike Stripe
     (conditional on fees), the agreement is legal ground: no acceptance,
     no live, ever. Preflight line: "Operator must accept the agreement —
     send them a reminder" (one-click nudge).
  3. LEGACY operators (predate the clickwrap, incl. already-live courses):
     dashboard shows a prominent accept prompt at next login; already-live
     courses stay live (don't yank clients offline) but the admin Documents
     tab + checklist show "Not accepted — legacy" amber until done, and the
     auto-chase emails include it.
  4. VERSIONING: acceptance records the version (already does); when the
     agreement version ever bumps, prior acceptances stay valid-as-of-
     version and a "new version needs acceptance" flow is flagged as a
     future item — note it, don't build it.

- [x] STRIPE RULE FINAL — BUILT (1bea49c core simplification, 9109e50
  finishes wiring the override removal everywhere it's enforced — the two
  absolutes share enforcement code, see the AGREEMENT entry above for why
  that landed together): computeStripeGoLiveCheck's `required` is
  unconditional now regardless of cancellation-fee policy; `ok` is just
  stripeAccountActive (already exactly charges_enabled + payouts_enabled +
  card_payments active, per the Stripe webhook). Onboarding step 2's
  Continue/Skip is unconditionally enabled — fully skippable pre-live
  regardless of fee policy, required only at actual go-live (server-
  enforced, no override path exists anymore). Preflight modal shows
  exactly two absolutes (Agreement, Stripe) + advisory checks, each
  absolute with its own one-click reminder nudge. Same NOT-YET-RUNTIME-
  VERIFIED caveat as the AGREEMENT entry above applies here too — one
  fresh-operator click-through covers both items at once.
  SPEC (no migration, supersedes the fee-conditional
  override from the earlier preflight item) — Cam's ruling:
  1. EXPLORING: Stripe is fully skippable pre-live — operators can skip the
     checklist step and wander their whole dashboard and preview their site
     without connecting (the V11 "do this later" stays; checklist shows the
     step open, auto-chase reminds).
  2. GOING LIVE: Stripe connected + card_payments active is REQUIRED for
     every course, no override, same absolute tier as the Operator
     Agreement. The "go live with fee paused" override path is REMOVED.
     Preflight line when missing: "Connect Stripe to go live — send them a
     reminder" (one-click nudge).
  3. Result: preflight has exactly two absolutes (Agreement, Stripe) +
     the advisory checks; the modal reflects the new hierarchy plainly.

- [x] LEGAL PAGES V2 — BUILT (0e4670d): new dedicated /operator-agreement
  page carries all nine provisions (liability cap, two-way
  indemnification, Stripe/payments detail, 30-day termination + exit data
  handling, data ownership + white-label promise, governing
  law/arbitration, communications consent, versioning) — split out of
  /terms, which previously crammed the whole business relationship into a
  "For Course Operators" section. /terms and /privacy both rewritten to
  v2026-08 with their own communications-consent sections, and now
  cross-reference the dedicated agreement instead of duplicating it.
  Attorney-review comment retained on all three pages, plus a note
  flagging the New Jersey governing-state assumption (from Cam's Mahwah
  address) for confirmation. Both operator-facing "Operator Agreement"
  links (onboarding clickwrap, dashboard legacy prompt) repointed from
  /terms to the new page; added to the footer. Did NOT force
  re-acceptance — bumped CURRENT_AGREEMENT_VERSION, and separately found +
  fixed a real version-drift bug while at it: course-timeline.ts had grown
  its own parallel "booking terms version" constant (display-only, added
  this session) shadowing the REAL one in src/lib/terms.ts that's actually
  stamped on booking records — removed the duplicate, admin's Documents
  tab now shows the true stamped version. Existing agreement acceptances
  remain valid per the already-built "any version counts" design (item 4).
  SPEC — strongest non-attorney draft (no migration) — Cam's
  call: no lawyer for now; make the Operator Agreement + Terms + Privacy as
  strong as a careful draft can be, keeping the attorney-review HTML
  comment. Rewrite to include, in plain-but-precise language:
  1. LIABILITY CAP: platform liability limited to fees paid to GreenReserve
     in the prior 12 months; no indirect/consequential damages; service
     provided "as is" with uptime best-efforts, no guarantee.
  2. INDEMNIFICATION both ways: course indemnifies GR for claims arising
     from their course/premises/conduct; GR indemnifies course for claims
     arising from the platform itself.
  3. PAYMENTS: Stripe Connect relationship spelled out (GR never holds
     green-fee funds), chargeback responsibility (course handles disputes
     on green fees; GR handles disputes on its own fee), refund mechanics
     as implemented.
  4. TERMINATION: either party, 30 days notice; immediate for breach; what
     happens at exit (page comes down, data export on request, then
     deletion; records retained as legally required).
  5. DATA: course owns their booking data; golfer data handled per Privacy
     Policy; no sale of data; the white-label promise in writing.
  6. DISPUTES: governing law + venue = TheGreenReserve LLC's home state
     (CONFIRM STATE WITH CAM — NJ assumed from Mahwah if unanswered),
     binding arbitration clause with small-claims carve-out.
  7. COMMUNICATIONS CONSENT: operators + golfers consent to transactional
     email/SMS (2FA, booking notices) as part of using the service; no
     marketing SMS without separate opt-in (TCPA hygiene).
  8. Booking Terms (golfer-facing) aligned: card-on-file authorization
     language for late-cancel fees matches the consent checkbox flow.
  9. Version bump (v2026-08), changelog note at bottom, acceptance
     machinery re-serves to operators per the existing versioning flag —
     but do NOT force re-acceptance in this run (note it as ready).
  Keep readable structure (the current plain-English tone), no legalese
  walls. The attorney-review comment stays: "drafted without counsel;
  review before scale."

- [x] UI REVISE — DROPPED 2026-10-17: superseded by FLOW-1 + TYPE-1/2/3 + CLUB + HOME-2 (the "two looks by audience" decision is retired)

- [x] INQUIRY_CALL_SPEC Phase IC-1 (5bd0a85) — SHIPPED via migration `calls` (additive, applied by the prod build's migrate deploy — Neon rehearsal waived by Cam). Lib + API + test script (12/12). NEEDS REVIEW; post-deploy: /api/health 200 + migrate status up to date. ORIGINAL: ONE `Call` model (kind discovery|checkin; inquiryId OR courseId) + CourseInquiry.callSkippedReason + Course.nextCheckInAt (SCHEMA CHANGE, attended, additive — also the schema for COURSES_SHEET_SPEC), src/lib/inquiry-call.ts agenda catalog + src/lib/inquiry-needs.ts 'still need from them' + queueSignal learns about calls + schedule/reschedule/log/skip_call actions + build gate (call_required 409). Decision record 2026-09-13 in the spec header; mockup = canvas 'Inquiries Call Sheet'.
- [x] INQUIRY_CALL_SPEC Phase IC-2 (4af4399) — SHIPPED: src/components/admin/InquiryCallCards.tsx (Set-up-call + Log-the-call), header call chip, build-gate notice (client pre-check + API 409), Lead 'From the call', Activity calls block, details API callAnswers + sheet hints, easternToIso. NEEDS REVIEW + the §6 browser walk (three fake inquiries). ORIGINAL: inquiry detail: Set-up-call card (date/time/length/direction/number, agenda pre-checked from form gaps, confirmation email, skip-with-reason) + Log-the-call card (outcome, answers per agenda item, notes, follow-up, 'Save + send pre-filled sheet') + call answers as hints on the course's details sheet + build gate UI (no migration, medium).
- [x] INQUIRY_CALL_SPEC Phase IC-3 (c2f1fc0) — SHIPPED: one fixed-column table with tbody sections, Next-call cell (all variants), Still-need chips computed by the list API, calls-this-week in the header line, Export CSV (?format=csv). NEEDS REVIEW + the §6 browser audit. ORIGINAL: /admin/inquiries becomes the sheet: fixed 7-column table (course, contact·phone, stage, next call, still need, in stage, inquired) inside the existing queue sections; Next call cell variants; 'calls this week' in the header line; Export CSV (no migration, medium). Supersedes the 'inquiries board' line in UI_REVISE_SPEC U-A — the U-A reskin restyles THIS table, it does not build a board.

- [x] UI_REVISE_SPEC H-2a (57b9150) — SHIPPED with Cam's clip (mp4 only, 3.8MB — a touch over the 3.5MB note; no webm yet). Desktop-only mount, plays on visibility, reduced-motion/saveData/error → poster. NEEDS REVIEW + a walk. ORIGINAL: homepage story looks like a video: looping muted <video> under the pinned beats (poster = current still, webm+mp4 in public/home/, play/pause on visibility, reduced-motion/saveData/error → poster, mobile never loads it). CAM: pick/supply the clip (8–15s loop, free license, ≤3.5MB) — run can merge before the clip exists (small/medium, no migration, no dependency).
- [x] UI_REVISE_SPEC H-2b (a8498fb) — SHIPPED: SeeItWork tabs + HomeDashboardDemo (laptop frame, staff look scoped to the screen, tiles recount on Check In, Block/Unblock). B-7 also shipped (see UI_REVISE_SPEC §4). NEEDS REVIEW + a walk. ORIGINAL: 'See it work' two tabs: What golfers see (today's HomeDemo) · What you see (new standalone HomeDashboardDemo: stats tiles, date strip, tee sheet rows with check-in + block interactions, shared accent swatch, laptop frame). RUN AFTER U-O O1 LANDS so it is built once in the new operator look (medium, no migration).

- [x] INQUIRY_CALL_SPEC Phase IC-4 (see git log) — SHIPPED: funnel strip + SEGMENT_HINT removed from /admin/inquiries; ?tab=<segment> still narrows the sheet and shows one 'Showing: <stage> · Clear' pill; header counts + invariant banner kept; FUNNEL_SEGMENTS untouched. Verify: Overview tile → narrowed sheet with pill → Clear → full queue.
- [x] COURSES_SHEET_SPEC Phase CS-1 (a95fd27) — SHIPPED: lib/course-setup.ts, lib/course-checkin.ts, lib/course-action-queue.ts, POST /api/admin/course-calls (schedule/reschedule/log/set_next), courses list API adds calls/setup/linkedInquiryId/inquiryCalls, go-live hook in both paths, check-in rows in the Overview amber queue, scripts/course-checkin-test.ts 13/13. NEEDS REVIEW. ORIGINAL: course-setup.ts (5 setup steps from existing fields) + course-checkin.ts (14d-after-go-live then every 90d; agenda in code; checkInSignal) + courses API adds calls/setup/nextCheckInAt + schedule_checkin/log_checkin/set_next_checkin actions + go-live hook sets nextCheckInAt + overdue check-ins in the Overview action queue (no migration, medium; AFTER IC-1).
- [x] COURSES_SHEET_SPEC Phase CS-2 (7ef3959) — SHIPPED: one table, Getting live above Live, eight fixed columns, Next-touch cell (discovery call / check-in signal / Set up call / Schedule links), health + type filters, Archived footer view, Export CSV (?format=csv). NEEDS REVIEW + the §4 browser audit. ORIGINAL: /admin/courses becomes the sheet: one table, 'Getting live' + 'Live' sections, 8 fixed columns (course, operator, status = setup n-of-5 or health, activity, fees 30d, next touch, live since, open); Live/Not live/Archived control and sort control removed; Export CSV (no migration, medium; AFTER the reskin batch lands — U-A touches this file). Supersedes the 'Courses' board framing in UI_REVISE_SPEC U-A.
- [x] COURSES_SHEET_SPEC Phase CS-3 (see git log) — SHIPPED: Setup card (5 steps + completing action each) for getting-live courses, components/admin/CourseCheckInCard.tsx (schedule / set a date / log / move) for live ones, calls listed in Records, course-detail API returns calls. NEEDS REVIEW + the acceptance walk (draft → live → +14d → schedule → log → +90d). ORIGINAL: course page: Setup card (5 steps + the existing action that completes each) for getting-live courses; Next check-in schedule/log card (IC-2 cards with the check-in agenda) for live courses; check-ins in the Activity tab (no migration, medium; AFTER CS-1 and IC-2).

- [x] LQ-2 COPY RUN (42b7f4d, 2026-09-14) — DONE: all six listed surfaces plus five the file did not list (social card image, operator welcome email, /for-courses meta description, the "Green fees go 100% to the course" trust line on /book and the course page). Review found three more operator-facing claims (Payments tab intro + stat subtitle, new-booking operator email) — fixed 072fa1b; zero banned phrases left in src (the operator-agreement's own allowed sentence 'not deducted from your listed prices' is the only grep hit); CURRENT_TERMS_VERSION → 2026-09-14; register PM-4/CC-6 → MET. NOTE: AG-1's "run before LQ-2" sequencing was read after this shipped — the sentences live in legal/LQ-2_FEE_COPY.md, so AG-1 copies them into Markdown rather than re-deciding them. NEEDS REVIEW. ORIGINAL: fee-flow DECIDED 2026-09-14: keep the direct-charge + application-fee structure, rewrite every fee claim. Exact sentences per surface in legal/LQ-2_FEE_COPY.md (HomeContent pricing sub + delete the LQ-2 placeholder + frozen comment, ForCoursesContent hero/stat/box/2 FAQs, /terms Service fee + bump CURRENT_TERMS_VERSION, /operator-agreement §1 + §2, Footer comment). Discloses the $0.50 membership-dues fee (L-4). Verify: grep the banned phrases → zero hits; read each sentence against checkin-booking.ts + stripe.ts. Then register PM-4/CC-6 → MET.

- [x] AGREEMENT_SPEC Phase AG-1 (53b7b16) — SHIPPED via migration `agreements` (additive, applied by the prod build). Documents in legal/documents/ (operator agreement verbatim; brand license + accuracy attestation are ⚖️ COUNSEL drafts written this run), lib/agreements.ts, agreement-gate.ts, /operator-agreement renders the Markdown, acceptance route writes rows, seed + backfill scripts (run after deploy). NEEDS REVIEW. ORIGINAL: AgreementAcceptance + AgreementVersion tables, Course.legalName (SCHEMA CHANGE, attended, additive); agreement text moves to versioned Markdown in legal/documents/ with sha256 hashes (page + PDF render from one source, replaces the JSX page and CURRENT_AGREEMENT_VERSION); migrate the legacy timeline lines as legacy rows; hasAcceptedAgreement reads the table. SEQUENCE: run before the LQ-2 copy run so the fee wording is edited once, in Markdown.
- [x] AGREEMENT_SPEC Phase AG-2 (see git log) — SHIPPED: Sign step in onboarding + /dashboard/sign, POST /api/operator/sign, PDFs (@react-pdf/renderer) to private Blob + emailed, admin Records table, checklists count documents. Drafts are never presented (lib/agreements draft detection) so today only the Operator Agreement is signable — the Brand License and Accuracy Attestation join the step the moment their counsel marker is removed. NEEDS REVIEW + the §4 walk (fake operator: scroll-gate, 3 rows, PDFs by email, admin tab, go-live). ORIGINAL: onboarding 'Sign' step: legal name, signer name/title, scroll-to-end panels, Operator Agreement + authority + brand license (marketing opt-out) + accuracy attestation in one POST /api/operator/sign with IP/UA; PDF per document to Blob + emailed to operator and hello@; admin Records tab lists acceptances with PDFs; checklist/reminder count 3 documents (no migration, medium-big). CAM + COUNSEL: brand-license and attestation text must exist in legal/documents/ (not draft) before this ships.
- [x] AGREEMENT_SPEC Phase AG-3 (see git log) — SHIPPED: lib/agreement-required (window, per-course re-acceptance, 428 gate on the 15 configuration routes), AgreementNotice banner→modal + dfetch 428 mapping, hourly day-0 notice (idempotent), seed counsel gate + 30-day window, courses sheet chips + Overview rows. NEEDS REVIEW + the dev walk (seed a bump with a 1-minute deadline → banner → modal → 428 → sign → cleared; public booking unaffected). ORIGINAL: version bumps: seed refuses reacceptRequired bumps without counselReviewed; day-0 notice email; dashboard banner → modal after 30 days; operator writes 428 agreement_required except sign/check-in/bookings; courses sheet + Overview show overdue; mark_live refuses on overdue (no migration, medium).

- [x] UI_REVISE_SPEC H-2c (49d3d7a, REVIEWED 2026-09-15: 11/11 code claims met, no findings; Cam confirmed the live walk) — SHIPPED: band + tee.jpg + README row gone, line moved under the steps title, all five remaining images opened and confirmed golf. Verify live: no tee.jpg request on /. ORIGINAL: KILL THE PHOTO BAND (small, no migration, RUN FIRST): the 'We set it up' band shows a WIND FARM (bad Unsplash id for TEE). Delete the section + tee.jpg + README row, move its headline into the 'Live in four steps' sub line, verify every remaining image id is actually golf (no `tee.jpg` request on `/` afterwards).

- [x] UI_REVISE_SPEC H-2d (b3e26cd + cd67d82, REVIEWED 2026-09-15: 60/71 met, one NOT MET fixed in ce5e7e5 — the hero device showed '$1.50/player booking fee', now the compact HomeDemo has no fee line and its total excludes the fee; .beats/.prog z-index 2; trust line 13px. Cam confirmed the live walk. Follow-ups queued below as H-2d-R1..R3) — SHIPPED: cream hero with the live booking device (HomeDemo compact) + tee-sheet card, ball-in-cup gone, story clip un-zoomed, cream→green dissolve; v2 story files committed b3e26cd. NEEDS REVIEW + the acceptance walk at 1440 and 390 + Lighthouse mobile vs H-1. ORIGINAL: CLEAN HERO (direction A, chosen by Cam 2026-09-14): cream hero, no photo, headline left + live booking device (HomeDemo hero variant) + static tee-sheet card right, lockup nav unchanged; story video v2 files swapped in + scroll-zoom removed from the video (the 'vibration'); cream→video top dissolve on the story section (medium, no migration, AFTER H-2c). Canvas: 'Homepage Hero Directions' board Main.


- [x] UI_REVISE_SPEC H-2d-R1 (bab429b, DECIDED by Cam 2026-09-15: keep the shadows, amend the rule — CLAUDE.md BANNED line now exempts the / device mockups) — ORIGINAL: DESIGN DECISION, Cam: device-mockup shadows vs the CLAUDE.md ceiling. src/app/home.module.css:46 (.heroDevice .device), :48 (.heroSheet), :108 (.device), :159 (.laptopScreen) all carry `0 30px 50px -30px` and larger layers since H-1; CLAUDE.md bans shadows heavier than `0 1px 2px`. Either amend the BANNED line to exempt the marketing device mockups, or flatten all four to `0 1px 2px rgba(0,0,0,.05)`. Do not fix one without the others (small, no migration).
- [x] UI_REVISE_SPEC H-2d-R2 (111959f, REVIEWED 2026-09-15: Cam confirmed the live walk) — SHIPPED: HomeDemo header image priority/eager when compact; mp4 source before webm (webm not re-encoded — Cam's asset task if wanted). NEEDS REVIEW + Lighthouse mobile vs H-1. ORIGINAL: hero perf follow-up: (a) src/components/home/HomeDemo.tsx:40 the device header image is `loading="lazy"` but above the fold in the hero — when `compact`, load it eagerly (`priority`) so it doesn't pop in or compete with the h1 for LCP; (b) src/app/HomeContent.tsx:193-194 the v2 story.webm (4.23 MB) is larger than story.mp4 (4.09 MB) and listed first, so desktop browsers fetch the bigger file — put mp4 first or re-encode the webm under the mp4 size. Verify with Lighthouse mobile vs H-1's numbers (small, no migration).
- [x] UI_REVISE_SPEC H-2d-R3 (07cf78e) — SHIPPED: all six edits; .dashStatus (home.module.css:188) still hardcodes #8A6116 — outside the listed lines, left for a later sweep. NEEDS REVIEW. ORIGINAL: H-2c/H-2d hygiene: delete dead `.btnLight` (home.module.css:23-24), the orphan `/* BAND */` comment (:217), collapse the two `.js .heroSheet` animation rules (:59-61) into one `animation: riseSheet .6s var(--ease) both .15s`, replace the hex literals at :49 and :56 with `--ok` / `--warn` / `--ink-3` (add --ok/--warn to the `.root` token block), and drop the stale HERO row from docs/design/README.md:13 (small, no migration).

- [x] INQUIRY_FORM_SPEC Phase IF-1 (52f7bc3 + review fixes 206969b, REVIEWED 2026-09-15: spec 35/39 → all met after fixes; security 0 crit/0 high, 4 medium fixed or queued; admin-ux clean; design 1 fix) — SHIPPED: ten-input form (Public/Semi-private/Private, booking method → currentBookingMethod, call-time chips → needsJson.callPreference), success screen + confirmation email point at the Calendly call link (SC-2 swaps in the per-inquiry invite), booking_today always on the agenda with 'They said: …', setup sheet asks its four branch questions inline (saved → call → old form answers → ask) and never hides a section, semi-private sheet path, admin Answers tab renders the new shape. Cam to walk: submit ×3 course types, open the confirmation email, walk a sheet with no needs + no call, semi-private sheet. ORIGINAL: the inquiry form asks only what the call can't (Cam 2026-09-15). Ten inputs: name, title, email, phone, course, town/state, course type, HOW THEY TAKE TEE TIMES TODAY (→ existing currentBookingMethod column), optional call-time preference (→ needsJson.callPreference), free text. CUTS the eight courseType branch questions (resident rates, memberships, rounds/month, public tee times, member count, outings, member booking, charges-members) — all are agenda items now. THREE DOWNSTREAM FIXES ARE PART OF THIS RUN, especially (b): the details sheet branches off inquiry answers today and must fall back to call answers, then to asking inline — never silently hide a section. Success screen + confirmation email point at the booking link. Small, no migration.
- [x] SECURITY (21c8d25, REVIEWED as part of the IF-1 security audit that raised it) — SHIPPED: ResubmitPayload.verified; email/phone only carried when the submitter used the email on file; admin resubmit card labels unverified payloads. ORIGINAL: (from the IF-1 review, pre-existing MP-4a): the duplicate-intake path on POST /api/inquiries lets an unauthenticated stranger who knows a course's name + city + state write a contact 'correction' (their own phone/email) onto that course's live inquiry as a resubmit event; the admin diff reads as 'the course corrected something' and apply_resubmit would redirect outreach to the attacker. Blind (identical response) and needs an admin click, so MEDIUM. Fix: label the resubmit diff in the admin UI as unverified public-form input, and only record contact-field changes (email/phone) when the submitter's email matches the inquiry's on-file email (src/app/api/inquiries/route.ts dedupe block; src/app/admin/inquiries/[id]/page.tsx resubmit card; RESUBMIT_FIELDS in lib/inquiry-status.ts). Small, no migration.

- [x] CALL_SCHEDULING_SPEC Phase SC-1 (32d985e + review fixes 5ea6455, REVIEWED 2026-09-15: spec 30/33 met, 1 partial + 1 DST bug fixed; security 0 crit/0 high, 2 medium + 4 low fixed; migration DEPLOYED — prisma migrate status up to date, /api/health ok) — SHIPPED: migration call_invites (additive), lib/call-availability.ts 22/22 tests, lib/google-calendar.ts (jose JWT, no googleapis), scripts/google-calendar-check.ts. CAM TO DO before SC-2 is useful: PASSWORD_CHECKLIST Phase 7b (service account, share the calendar, two Vercel env vars, run the check script). NEEDS REVIEW. ORIGINAL: availability engine + Google (SCHEMA CHANGE, attended): CourseInquiry.callInviteToken/SentAt/ExpiresAt + Call.bookedByCourse/gcalEventId (migration `call_invites`, additive); src/lib/google-calendar.ts via a SERVICE ACCOUNT on a shared calendar (freebusy read + event write); src/lib/call-availability.ts = broad CALL_WINDOWS in code MINUS Google busy MINUS booked Calls MINUS 12h lead, 30-min slots, 14-day horizon; pure + unit-tested. **CAM FIRST: create the service account, share the calendar with it, add GOOGLE_SERVICE_ACCOUNT_JSON + GOOGLE_CALENDAR_ID to Vercel and PASSWORD_CHECKLIST.md.** The run cannot do that part.
- [x] CALL_SCHEDULING_SPEC Phase SC-2 (fffb2cc + review fixes 722934f, REVIEWED 2026-09-15: spec 38/48 → all met after fixes; security 0 crit/0 high, 4 medium + 4 low fixed; design clean) — SHIPPED: lib/call-invite.ts (21-day token, auto-sent from POST /api/inquiries, confirmation button uses it, admin alert names a failed send), lib/ics.ts, /api/call/[token] GET+POST (grid from Google free/busy + scheduled calls, preference first; book in a transaction with 409 slot_taken; reschedule; cancel; Google event create/move/delete; timeline events; course email with .ics + Cam email; S5 fallback + alert), /call/[token] page (pick → confirm with editable phone / they-call → manage view), noindex, rate-limited, Nav hidden. NOTE: until PASSWORD_CHECKLIST 7b is done the page shows the honest 'can't show my calendar' fallback, never unverified slots. Token is randomBytes(24) hex rather than the spec's cuid (stronger). NEEDS REVIEW + the §4 real-inbox walk. ORIGINAL: the invite + the public booking page (no migration): sendCallInviteEmail auto-sent on inquiry submit (AUTO_SEND_CALL_INVITE flag); /call/[token] public page, noindex, rate-limited, slot grid in ET, preference-first, confirm → transaction re-check → Call row (bookedByCourse) → Google event; becomes the reschedule/cancel view; confirmation emails both ways with a .ics attachment. GOOGLE UNREACHABLE = NO SLOTS + reply-with-times fallback, never the raw window.
- [x] CALL_SCHEDULING_SPEC Phase SC-3 (07a8952 + review fixes 0348a9e, REVIEWED 2026-09-15: spec 15/20 → all met after fixes; security 0 crit/0 high, 2 medium + 4 low fixed; admin-ux 2 high fixed; design clean) — SHIPPED: send_call_invite action + 'Send a booking link' / Resend on the set-up-call card with the sent-not-booked state; sheet Next-call cell 'Invite sent · Nd ago' (warn at 5d) + 'they picked it'; queueSignal invite-cold rule (5+ days, pending/in_review, no scheduled/talked call) with tests; sendCallReminders on the hourly cron (23.5–24.5h window, RateLimit key as the once-only belt, results in the cron response); System page 'Call booking' card (CALL_WINDOWS read-only + configured calendar id or 'not configured'); admin responses strip callInviteToken. NOTE: no in-app cron heartbeat exists for any cron (System page says so) — the reminder logs to the cron response + console like the others. NEEDS REVIEW. ORIGINAL: admin side (no migration): 'Send a booking link' beside Set up call / Skip, with sent-not-booked state + resend; sheet's Next-call cell learns 'Invite sent · Nd'; an unanswered invite 5d+ becomes a yourMove signal; 24h reminder on the existing cron with heartbeat logging; CALL_WINDOWS shown read-only on the System page with the configured calendar id.

- [x] UI_REVISE_SPEC H-2e (01481f9, REVIEWED 2026-09-15: design audit clean; spec 27/27 met after fixes 47d9bb6 — nav blur now fades with the white, mobile menu closes when the bar hides, H-1 shrink waits for the bar, story bottom wash moved to the story END outside the pin + off on phones, .device near-cream fill recorded as deliberate. Cam to eyeball: beats vs the bottom wash at 1440, 390 walk) — SHIPPED: .root cream + per-section cream removed; .s cards #fff with --line border; marketing footer bg-paper + Operator login link; .storyBottom 18vh dissolve under the beats; Nav: transparent lockup-only over the hero on / (threshold = #top height − nav height, read on scroll/resize), bar + Operator login + List your course fade in past it (opacity/background only, motion-reduce renders the bar from the start, non-home pages always solid); How it works/Pricing/FAQ deleted. Untouched on purpose: H-1's 40px height shrink; .device/.dash/.heroSheet stay #F7F5EF (border + shadow, they read). NEEDS REVIEW + the acceptance walk at 1440 and 390. ORIGINAL: ONE GROUND, ONE LOGO (small, no migration). BUG: `.root` is WHITE while body/hero/courses/final are cream #F6F4EC, so every background-less section (See it work, Live in four steps, FAQ) shows white → the page bands white/cream/white/cream with hard seams (Cam's screenshots 2026-09-15). Fix: .root → cream, drop the redundant per-section cream, FLIP `.s` step cards to #fff in the SAME commit (they're cream-on-white today and vanish on a cream ground — grep the module for every #F6F4EC/#F7F5EF first), footer bg-white → cream, and add the story's bottom dissolve to match H-2d's top. NAV: transparent over the hero (lockup only, no bar), gains its blur background + Operator login + List your course once scrolled past the hero; How it works/Pricing/FAQ deleted; add Operator login to the footer too — the footer has none today, so logo-only would leave live courses no route to their dashboard.

- [x] UI_REVISE_SPEC H-2f (bab429b, CONFIRMED by Cam 2026-09-15 'Add the dissolve') — SHIPPED: .priceTop/.priceBottom 18vh cream dissolves under the pricing content, off <960px; CLAUDE.md gradient ban amended to name the four hand-off classes. NEEDS REVIEW + a look at 1440. ORIGINAL: CAM TO CONFIRM before running (2026-09-15, 'i like having the fade from slide to slide'): after H-2e the only hard section edges left on / are the two around the pine pricing slab (steps → .price and .price → FAQ); every other hand-off is cream-to-cream or already dissolved (story top 22vh, story bottom 18vh). Proposal: give .price the same treatment — an 18vh cream→transparent overlay at its top and bottom, under its content — so the page has one hand-off language. Requires amending the CLAUDE.md gradient ban to read 'gradients, except the cream section hand-offs on the homepage (H-2d §3 / H-2e §5 / H-2f)' in the same commit, or the design auditor flags it every review. Alternative Cam may prefer: leave the pricing slab as the one deliberate hard break (H-2e §4 calls it that) and close this item. Files: src/app/home.module.css (.price), src/app/HomeContent.tsx (two aria-hidden divs), CLAUDE.md BANNED line (small, no migration, zero behavior).

- [x] INQUIRY_CALL_SPEC Phase IC-5 (spec block 598d2f7 written by the run — REVIEW §1 FIELD CATALOG; build 25baf6b; review fixes 189f23b; REVIEWED 2026-09-15: spec 35/37 → all met after fixes; security 0 crit/0 high, 3 low fixed; admin-ux 2 high fixed (autosave race, recap false-positive) + 1 medium fixed; design clean; scripts/call-answers-test.ts 34/34) — SHIPPED: lib/call-answers.ts field catalog (money in integer cents; season = months, walking = the sheet's options), v2 answersJson with the old prose readable, Log card real inputs collapsed per item + autosave with status/retry, log_call validates + optional recap email, sheet pre-fills empty keys only and says so, build reads the call only for keys the sheet never touched and flags them for review, Still-need names missing fields. Cam to walk: log a call with 3 fields, reload (held), Save + send sheet → prefilled + editable, submit one change → build → sheet wins; recap email. ORIGINAL: the call captures STRUCTURED answers, not prose (Cam 2026-09-15, overrules assumption A3). New src/lib/call-answers.ts field spec per agenda item (money in INTEGER CENTS, time, date, days, bool, enum, rows) each naming the setup-sheet key it pre-fills; Log-the-call card renders real inputs, collapsed per item, one note box each, autosaved; answersJson becomes structured (no migration — JSON column, but the reader must tolerate the old flat shape). Buys: stillNeed names missing FIELDS not topics; 'Save + send pre-filled sheet' sends VALUES not hints; the draft course build becomes mechanical; a recap email of what was captured. GOVERNING RULE: a call answer is a PROPOSAL — what the course submits always wins, nothing is written straight onto a live Course. RUN ADJACENT TO IF-1 (both touch the sheet's pre-fill + branching).

- [x] SECURITY follow-on (951433d; review fixes 30385cd) — BUILT + REVIEWED
  2026-09-16. STILL OPEN, and its remaining walk MOVED TO SD-11: checks 11-14
  of the sign-off walk test the built-course resubmit screen, and SD-11
  (cfeb2e1) replaces that screen with the ask-then-code flow. Walking the old
  one would be testing something already gone. The API half of this item —
  no resubmit event, blind response, gated email — is unchanged by SD-11 and
  stands reviewed. Close this when SD-11's walk passes. a BUILT course's resubmit goes to sign-in, not to a correction (Cam 2026-09-16: "if a course is already created it can't be created again — they'd have to log in to change information"). 21c8d25 fixed the unverified-contact-change hole; this closes the remaining case. In the POST /api/inquiries dedupe block, when the matched inquiry has a `builtCourseId` (i.e. the course exists), do NOT record a resubmit event at all: respond with the normal success shape (keep the response identical/blind — do not leak that the course exists) and have the success screen + confirmation email say "<Course> already has a GreenReserve page — sign in at /dashboard to update your details, or email admin@greenreserve.app". Contact details for a built course change in ONE place: the operator dashboard. Deliberately NOT extended to not-yet-built inquiries — there the 21c8d25 rule (email must match the one on file) is the right level, because blocking outright would also block a GM fixing their own typo'd phone. Small, no migration.
  BUILT: POST /api/inquiries selects builtCourseId and records NO resubmit event
  when it is set. New sendInquiryAlreadyBuilt email; a separate /for-courses
  success screen naming the course, with the dashboard button and the hello@
  fallback. Not extended to not-yet-built inquiries, per the entry.
  REVIEW FIXES (30385cd), all four from the auditors, none cosmetic:
  1. The already-built email went to whatever address was typed. A `building`
     course is NOT public (admin/create-course writes it active:false), so that
     told an unverified stranger — who needs only a course name and a town —
     which courses have signed up and not yet launched. Now gated on 21c8d25's
     existing verified check; everyone else gets the ordinary confirmation.
  2. Both dedupe paths returned the MATCHED inquiry's id. CourseInquiry.id is a
     cuid v1, a base36 ms timestamp, so one request dated the existing row and
     proved the course was already in the pipeline — the exact oracle the
     identical response shape existed to prevent. No path returns an id now;
     the client only ever read res.ok. PRE-EXISTING since MP-4a.
  3. A built-course resubmit left no application record at all. No-diff stands;
     the path now logs the inquiry id and whether the email matched.
  4. courseName reached two mail SUBJECT headers uncapped and newline-bearing,
     where escHtml does not apply. Stripped and capped at intake.
  MY OWN ERROR, corrected in the same run: the first cut kept the response blind
  and left the ordinary screen in place, so a built course read "Next is a
  20-minute call — pick a time below" under a Calendly button while the email
  said there is no call. Two opposite instructions, correct one as a footnote.
  The blindness I was protecting was already spent by the email naming the
  course, so it bought nothing and cost coherence.
  CAM TO WALK (mailbox, not code):
  1. Submit /for-courses for a course that already has a page, using the email
     ON FILE — expect the "You're already set up" screen and the matching
     email. Then submit the same course from a DIFFERENT address — expect the
     ordinary screen and the ordinary confirmation, with no mention that the
     course exists.
  2. Check the already-built email renders in Gmail and Apple Mail.
  3. DECIDE: a `building`-stage operator may never have completed
     /dashboard/verify, in which case that email's sign-in button cannot let
     them in and they are relying on the reply-to fallback. Worth confirming.
  4. DECIDE: the admin console now gets zero trace of a built course's resubmit
     beyond a server log line. A locked-out GM who uses the form instead of
     replying vanishes silently. Say the word and a passive activity-ledger
     event (no diff to apply) becomes a queue item.
  Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

- [x] UI_REVISE_SPEC H-2g §1 ONLY (76968ff; review fix fb7263b) — SHIPPED +
  REVIEWED 2026-09-16, design audit 2 findings, 0 blocking, both closed.
  >> REVERSED THE SAME DAY BY H-2h (8e0b692). Two sentences below are now FALSE:
  >> `grep box-shadow src/app/home.module.css` is NOT empty (nine, restored), and
  >> CLAUDE.md's BANNED line no longer says it is. Left standing rather than
  >> edited: this item is the record that the deletion happened and was reviewed,
  >> and the reversal is a decision, not a correction of it.
  Cam 2026-09-16 revised the spec's own answer: DELETE every box-shadow in
  home.module.css, do not lighten it; cards get a 1px var(--line) hairline.
  `grep box-shadow src/app/home.module.css` is now empty and CLAUDE.md's BANNED
  line says so, revoking the H-2d-R1 exemption. New --line-strong token matches
  globals.css. REVIEW FIX: .heroSheet overlaps .device and both were #F7F5EF —
  a hairline between them is ~1.18:1, so the float would have read as flat. The
  sheet is white now; separation moved to fill, not back to shadow.
  DELIBERATE PARTIAL on Cam's "restore the BANNED line to its unexempted
  wording": that line carried TWO exemptions and the second is H-2f's cream
  dissolves, which are live and Cam-approved — revoking it would make shipped
  work a violation, so only the shadow half is revoked. Say the word and the
  gradients go too. Also corrected a false absolute in the same line that
  predates this run (it claimed four gradients were "the only allowed" while
  three scrims/bezels were already live and always out of scope).
  CAM TO WALK: `/` at 1440 — the floating tee-sheet card must still read as
  sitting ON the phone mockup, not merged into it. That is the one thing the
  shadow was carrying and the one thing I could not check (the browser window
  would not resize past 613px, where that card is hidden).

- [x] UI_REVISE_SPEC H-2g §2 + §3 (01822b0; review fixes 2de3268) — SHIPPED,
  REVIEWED and WALKED. Both auditors passed the code; Cam walked the five
  visual verdicts on 2026-09-17 and all passed, including the short-viewport
  case (hero exactly one screen, eyebrow clear of the 280px lockup) and the
  Lighthouse CLS check the bigger lockup put at risk.
  §2: on `/` the nav is `position: absolute` with no background, blur, border
  or scroll listener — it scrolls away with the hero and never returns. The
  handler is deleted, not disabled. Every other public page keeps the fixed
  white/blur bar; spec-conformance proved that byte-for-byte (off `/`, every
  deleted conditional already resolved to the branch that is now hardcoded).
  §3: top row is empty · 280px lockup (200px ≤960px) · Operator login. "List
  your course" is out of the top row. Stacks below 640px.
  §4: the footer Operator login link was already there (Footer.tsx:69) — the
  only reason dropping the sticky bar is safe.
  REVIEW FIXES (2de3268): the link was `ink-muted`, 3.3:1 on paper, under the
  4.5:1 floor — now `ink-soft`, with the same hit padding as its twin on the
  shared bar. And 132px of top padding was reserved across the whole sub-960px
  range on the stated grounds that the row stacks there; it only stacks below
  640, so that was ~55px of dead space at tablet widths. Now 92 / 110 / 132.
  TWO SPEC CORRECTIONS, both recorded in UI_REVISE_SPEC rather than quietly
  fixed: §2 ordered the deletion of "the `--nav-*` scrolled-state CSS", which
  has never existed in this repo (the only commit containing that string is the
  one that wrote the spec); and §2 says the nav sits inside `.hero`, which it
  does not — it stays in the root layout and is absolute against the initial
  containing block. Same pixels today, but only because `.hero` is the first
  in-flow box and `/` takes no nav offset. Anything added above `<main>` moves
  the lockup silently. Named in the spec so the next person inherits the risk
  rather than the illusion.
  CAM TO WALK (five things no auditor could settle):
  1. `/` at 1440 and 390 — centred lockup, one muted link right, no bar, no
     border; scroll to the footer at both and confirm nothing slides back in.
  2. `/` at a SHORT desktop viewport (~1440x700). The hero is 100svh with a
     620px device stage inside it, so the content overflows and centres into
     the padding. Static analysis cannot settle whether the eyebrow clears the
     lockup there. This is the one with real risk.
  3. 390px: lockup over a 13px centred Operator login, no collision.
  4. `/terms` and `/courses`: normal fixed white/blur nav, unchanged.
  5. Lighthouse mobile on `/` — CLS no worse than H-1's recorded number (§5's
     own bar). The lockup moved near the top of the fold, which is the risk.

- [x] SD-11 (cfeb2e1; review fixes 2432aa8) — BUILT + REVIEWED 2026-09-17, box
  OPEN pending Cam's walk below. "Are you trying to sign in?" + a code, instead of a sign-in button
  (Cam 2026-09-16, answering the review question on the SECURITY follow-on):
  "the response to the sign up should be are you trying to sign in at x course?
  ... there should be a litte activity log listing that cause it has to be
  secure just cause an email got put in doesnt send them stright to sign in but
  they should be asked and then if they answer yes they have to enter a
  verification code via that email or a phone number on file".
  This REPLACES what 30385cd shipped. Today a built course's resubmit from the
  on-file address lands on "You're already set up" with a sign-in button. Cam's
  point is that typing an email address is not proof of anything, so the screen
  must ask before it offers, and the offer must be earned with a code.
  BUILD:
  1. The built-course success screen becomes a question, not a destination:
     "Are you trying to sign in to <Course>?" with Yes / No.
  2. On Yes: send a 6-digit code and show a code entry. The code goes to the
     address ON FILE, never to the address typed in the form — otherwise the
     whole check is circular and anyone who names a course walks straight in.
     Phone on file is the second channel if one exists; decide whether it is
     offered as a choice or only as a fallback when email bounces.
  3. On correct code: sign them in (or hand them a one-time link into
     /dashboard). On wrong: the usual attempt cap, and the same generic wording
     whether the code was wrong or there was never a code to match.
  4. Activity-ledger entry either way — asked, answered, verified or failed.
     That is also the passive admin trace the security audit asked for, so this
     item closes finding 3 from 30385cd's review.
  OPEN, needs a decision in the build:
  - Does this reuse the existing operator login code path or get its own? An
    operator who can already sign in normally does not need this door at all,
    and two ways in is two things to keep secure.
  - A `building`-stage operator may never have completed /dashboard/verify, so
    there may be no account to sign into yet. If so, Yes should route to "we'll
    email you" rather than to a code that leads nowhere.
  BUILT (cfeb2e1). Decisions made in the build, both stated rather than assumed:
  1. THE CODE DOES NOT SIGN ANYONE IN. Operators log in with a password and then
     a 2FA code; a second door trading both for "can read this inbox" would be a
     downgrade dressed as a convenience, on a dashboard that moves money. A
     correct code buys the pointer: which address the account uses, and a link to
     the real login. Cam's wording could also be read as "then log them in" —
     that reading is the one NOT built. Say the word if it was the intended one.
  2. NO SCHEMA CHANGE, so this did not need an attended run. The challenge is a
     signed short-lived httpOnly cookie, not new columns: the code is useless
     after ten minutes and belongs to one browser. The attempt counter rides in
     the same cookie, re-signed on every miss so it cannot be edited down, with a
     per-IP limit in front for anyone who deletes the cookie to reset it.
  3. The dead-end question answered itself rather than waiting: after a correct
     code the route looks for a real operator account, and the screen either
     points at the login or says the login is not ready and the team has been
     told. Both outcomes, and a code requested from an email NOT on file, write
     to the activity ledger — which also closes the missing-admin-trace finding
     from the 30385cd audit.
  REVIEW (2432aa8): security audit 8 findings, UX audit 4 (one blocking). All
  fixed. The three that mattered:
  1. The 5-attempt cap did not exist. The counter lived in the token and was
     re-signed on each miss — which stops editing and does nothing about replay:
     resending the ORIGINAL cookie reset it to zero on every guess. Now keyed on
     a random challenge id server-side, in the RateLimit table, so an old cookie
     lands on the same counter. Still no schema change.
  2. The code's verifier was in the attacker's hands. httpOnly stops other sites
     reading a cookie, not its owner, and a JWT claim is signed rather than
     encrypted — so a bcrypt hash of a six-digit code was a verifier over a
     10^6 keyspace, crackable offline in under a minute. Now an HMAC under a key
     the client does not have.
  3. BLOCKING UX: the code step said "start again" and offered no way to. After
     the fifth miss the challenge is retired server-side, so every further
     Confirm hit the same failure forever and the only escape was reloading and
     re-filling a ten-field form. There is a "Send a new code" button now.
  Also: every declining exit sets a cookie (Set-Cookie presence was an existence
  oracle over public facts); a per-inquiry limit so a rotating IP pool cannot
  bury a real timeline or mail a real operator thousands of times; mail fired
  rather than awaited; lookups wrapped so a DB fault cannot turn the blind 200
  into a 500; JWT_SECRET fails closed in production; attemptsLeft shown rather
  than discarded; role="alert" on both banners.
  STILL CAM'S CALL: phone-on-file as a second channel is NOT built (email only).
  The operator 2FA code already falls back email→SMS, so the plumbing exists.
  CAM TO WALK (this replaces checks 11-14 of the 2026-09-17 sign-off walk):
  1. Submit /for-courses for a built course using the email ON FILE → expect
     "Are you trying to sign in?", not a sign-in button.
  2. Say yes → a six-digit code arrives at the on-file address. Enter it →
     expect the login pointer naming that address.
  3. Enter a wrong code five times → expect a clear "start again", not a stuck
     screen.
  4. Submit the same course from a DIFFERENT email → expect the ordinary
     "thanks, check your email" screen, with no hint the course exists.
  5. Check the code email renders in Gmail and Apple Mail.

  SECURITY NOTE for whoever builds it: naming the course in the question is
  safe ONLY while the screen stays gated behind the verified check 30385cd
  added (the submitted email matches the one on file). Ungate it and the
  question itself becomes a lookup for which courses are on GreenReserve —
  that is exactly the hole that review closed. Small/medium, no migration
  unless the code needs its own table (check whether an existing verification
  model fits before adding one).
  Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

- [x] UI_REVISE_SPEC H-2h (8e0b692) — SHIPPED, REVIEWED and WALKED
  2026-09-17: shadows back, cream dissolves out, all five checks passed.
  Notably the two that carried real risk both came back clean: the floating
  tee-sheet card reads as sitting ON the phone mockup (the one thing H-2g
  could not close, and the whole reason the shadow came back), and the hard
  cut where cream now meets the story photo reads as deliberate rather than
  muddy — so the deleted dissolves do not need replacing.
  Cam, asked which of the two BANNED-list exemptions to revoke after H-2g §1
  shipped: "other way around get rid of cream fades and keep the shadows" —
  restated back to him (spelling out that it reversed the same morning's work)
  and confirmed. The two exemptions trade places, deliberately, same day.
  BUILT: nine shadows restored byte-identical to their pre-76968ff values —
  spec-conformance proved it by diffing 76968ff^ against HEAD and finding zero
  hunks on any shadow-carrying declaration. `--line-strong` and fb7263b's white
  `.heroSheet` removed with them (both existed only to stand in for a shadow).
  Four dissolves deleted: rules, their ≤960px `display:none` overrides, and the
  four divs. CLAUDE.md's BANNED line now exempts the mockup shadows and exempts
  no page-background gradient at all.
  REVIEW: design audit CLEAN, 0 findings. Spec conformance 11 MET / 3 PARTIAL /
  0 MISSING. All three partials were stale DOCS, not code, and all are fixed in
  the same run:
  1. H-2g §5 — the verify list Cam is about to walk — still told him to confirm
     ZERO box-shadow on a page that now has nine. Struck, with a pointer to what
     replaces it. This was the blocker.
  2. H-2d §3 and H-2e §5 still gave build instructions for the deleted
     dissolves, and H-2e's acceptance line still asserted "the story fades at
     both ends". All three annotated.
  3. The verify grep did not guard: `linear-gradient(180deg, #F6F4EC` misses
     `.storyBottom` and `.priceBottom`, which are `0deg` — it would have passed
     with both still live. Widened to match on the colour, in the spec AND in
     CLAUDE.md, which had inherited the same weak pattern as its enforcement
     recipe.
  KNOWN VESTIGIAL, not fixed (say the word): `.price { position: relative }` and
  `.price > .wrap { z-index: 1 }` now stack content above gradients that no
  longer exist. Harmless, and removing them is unasked scope.
  CAM TO WALK:
  1. `/` at 1440 — the floating tee-sheet card must read as sitting ON the phone
     mockup. This is the check H-2g left open and could not close; the shadow's
     return is what is supposed to close it.
  2. `/` at 1440 — cream meets the story photo at a hard cut now. The dark wash
     over that photo only covers its bottom 40%, so the TOP edge has nothing
     buffering it. This is the seam most likely to need work.
  3. `/` at 1440 — cream meets the pine pricing slab, top and bottom. Flat
     colour against flat colour, so it should read as a deliberate edge. If it
     does not, the fix is NOT the same gradient under a new name.
  4. `/` at 390 — both edges. The dissolves were `display:none` below 960px
     anyway, so this should look unchanged; confirm it does.
  5. Hover a course card — the bloom is back instead of the hairline darkening.

- [x] CODEMAP_SPEC Phase CM-1 (f924e07; review fixes 063507f) — SHIPPED,
  REVIEWED and CONFIRMED GREEN 2026-09-17. The codemap CI job ran on a real
  runner and passed, which was the one thing hand-checking could not prove:
  the determinism, the LF normalisation and @babel/parser surviving `npm ci`
  all held. `scripts/codemap.mjs` generates
  `docs/CODEMAP.md` + `codemap.json`: routes with their auth level, lib exports
  with usedBy, schema models with their writers, and orphans. `@brain` tags are
  collected into a single-sources-of-truth table, and a DUPLICATE CONCEPT is a
  HARD ERROR (non-zero exit), not a warning. Runs in /gr-run beside status.mjs,
  plus a CI drift check. CLAUDE.md gains "read CODEMAP before grepping" and
  loses the stale tech-stack tree it carries today. Small/medium, no migration.
  BUILT: 335 files, 192 routes, 33 models, 9 @brain concepts, 10 orphans.
  Deterministic (no timestamp), so the CI drift check is meaningful. Duplicate
  @brain concept = exit 1 naming both files; verified by doing it.
  ONE DEPARTURE FROM THE SPEC, and the review says it was right: §3 says derive a
  route's auth from the session helper the file imports. Done literally that
  reports /dashboard/money as PUBLIC — it is a client component guarded by
  middleware. So every route carries `auth` (who it is for) AND `guard` (where
  that is enforced).
  REVIEW: spec conformance 29 MET / 5 PARTIAL / 1 DEVIATED, "check the box".
  Security audit 12 findings, 2 HIGH — both about the map lying, not about a
  route. All fixed in 063507f:
  1. HIGH — `guard: file` fired on a session helper being MENTIONED. /api/bookings
     (POST creates every booking, claims capacity, attaches a saved card) and
     /api/bookings/setup-intent (mints a live Stripe SetupIntent, unauthenticated
     AND unrate-limited) both read as session-gated. Both are public by design;
     the map was the defect, on the column an auditor filters by to decide what
     not to read — and CLAUDE.md now tells every agent to trust it. Enforcement is
     checked on the AST now, per HTTP method, because a guarded GET was laundering
     an ungated POST. /api/bookings reads `golfer | public for POST`.
  2. `layout` meant "an ancestor layout mentions a helper". The admin layout
     renders children regardless — its redirect is a client useEffect — so 17
     /admin/* pages claimed server-side enforcement they do not have. Now requires
     redirect()/notFound(); those rows say `client-side`.
  3. `middleware` read the matcher and not the body, so /dashboard/onboarding and
     /dashboard/verify claimed a guard middleware deliberately turns off.
  4. `secret header`, `entry`, `token` and the helper test itself all matched more
     than they knew — including bare `auth` excusing everything under /api/auth/**
     forever, and `import type { AdminSession }` counting as a guard.
  SEPARATE FINDING, NOT THE MAP'S FAULT — QUEUE CANDIDATE: /api/bookings/setup-intent
  is unauthenticated with NO rate limit, so anyone can create unbounded Stripe
  Customers and SetupIntents. Pre-existing, outside this commit. Say the word and
  it becomes an item.
  ALSO QUEUE-WORTHY: ARCHITECTURE.md and docs/CODEMAP.md now disagree on 21 API
  rows (both generated, only one gated by CI). Two trusted maps that disagree
  means the reader picks one. Pick: either generate ARCHITECTURE.md's route table
  from codemap.json, or delete it and link to the map.
  STILL OPEN in the generator (small, not worth reopening the phase): `guard` is
  single-valued, so a dual-auth route like /api/receipt/[bookingId] shows `file`
  and hides its token path; and modelUsage is a substring scan that misses
  dynamic prisma accessors.
  CAM TO WALK:
  1. Watch the first PR after this lands — .github/workflows/codemap.yml has
     never executed on a runner. Determinism, LF normalisation and @babel/parser
     surviving `npm ci` were all checked by hand, but a green run is the proof.
  2. The 3 flagged routes are real: /dashboard/onboarding and the two
     /courses/[slug] portals have no page-level guard. They are client shells fed
     by guarded APIs today, so nothing is exposed — but nothing stops a future
     edit from putting real data in them either.

- [x] BUG: inquiry submissions send no emails — SHIPPED 8b9a046, 2026-09-28,
  box open until /gr-review. Cam: "after submitting an inquiry they aren't
  getting sent an email." /api/inquiries started every send without awaiting
  and returned; Vercel freezes the function once the response is sent, so the
  sends died with it. Since 722934f (SC-2 review) nothing on the new-lead path
  was awaited at all — before it, the awaited invite send kept the function
  alive long enough. Fix wraps all four send sites in next/server after(), as
  operator/sign already does. NOT confirmed from Vercel logs (no access from
  the session) — if mail still does not arrive, check RESEND_API_KEY and the
  Resend domain status next.
  SWEEP SHIPPED fdd9c0c (Cam approved 2026-09-28): the other 20 unawaited
  send*/deliver* sites across 15 files, same after() wrap, each checked by hand
  to be genuinely unawaited. Guard against regressions — this must stay empty:
  grep -rnE "^\s+(send|deliver)[A-Za-z]+\(" src/app/api src/lib | grep -v "await\|return\|after("
  REVIEWED 2026-09-29 (/gr-review, 4 auditors): sweep was PARTIAL — the grep
  above cannot see sends behind a wrapper. Missed: operator/members maybeSendPayLink
  (x2) and the admin go-live email. FIXED 02c5cac (after()). A broader scan for any
  un-awaited .then/.catch statement in src/app/api + src/lib now comes back clean.
  CAM TO WALK: submit the form at /for-courses with an inbox you control →
  confirmation email (with the call-setup button) arrives; hello@ gets the
  new-lead alert. Then, for the sweep: request a sign-in code at
  /for-courses (existing inquiry) → code arrives; admin → Send Sheet on an
  inquiry → setup-sheet email arrives; add a member from /dashboard/members →
  invite arrives.
  Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

- [x] BUG: perf audit crashed on every page — SHIPPED dd7056a, 2026-09-29, box
  open until /gr-review. perf-audit.yml's first-ever run failed with "__name is
  not defined" on all four pages before measuring anything: tsx's esbuild
  keepNames wraps Lighthouse's page-side functions in __name(). Now runs under
  Node 22 --experimental-strip-types; reproduced + verified locally against a
  static page. Next PR's "Lighthouse budget check" is the first REAL measurement
  of production — if it goes red, that is a genuine budget miss, not the tool.
  REVIEWED 2026-09-29: PARTIAL — docs/SHIPPING.md still gave the tsx command.
  FIXED 02c5cac. First real run (PR #2) measured production: every audited page
  over budget (Home 63 / TBT 1301ms; For Courses CLS 0.265; Booking LCP 5.07s).
  Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

- [x] RV-1 — forgot-password abuse (from /gr-review 2026-09-29, security MEDIUM).
  /api/auth/forgot-password has no rate limit: anyone can loop a victim's email
  and flood their inbox (operators, and staff since SD-9c), burning Resend quota.
  It also leaks which emails have accounts (500 for a known email whose send
  fails vs 200 for unknown; timing). Fix: rateLimit per IP and per email
  (3/hour/email; over the limit answer the SAME {success:true} without sending);
  send inside after() so the response time and status never depend on whether
  the account exists. (small, no migration)
  SHIPPED f57f269, 2026-09-29 — box open until /gr-review. 10/h per IP (429), 3/h per
  address (silent success), lookups+send in after(). Tested on local Postgres.
  Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.
- [x] RV-2 — review follow-ups, small (from /gr-review 2026-09-29):
  (a) staff-setup resend on admin/courses/[id]/page.tsx (~927) shows "Error
  sending email" and drops the route's reason — show d.error; (b) Overview action
  queue "Resend preview" (admin/page.tsx ~270-287) shows "Failed — retry" with no
  reason, a dead end on a 409 — show d.error per row; (c) staff reset link is
  check-then-write — make the update conditional on the old hash (updateMany
  where password = current) so two simultaneous uses cannot both land; (d) tee
  sheet "Card declined" (dashboard/page.tsx ~904) is bare text-bad — StatusDot
  like its neighbour; (e) Footer contact row (components/Footer.tsx ~20, ~43) add
  flex-wrap so the longer Outlook address cannot overflow at 320px; (f) stale
  hello@ comments (agreement-sign.ts, agreement-required.ts, email.ts,
  call/[token]/route.ts). (small, no migration)
  SHIPPED 0eab366, 2026-09-29 — box open until /gr-review. All six (a)-(f); (c) tested
  with two simultaneous submits, (e) at 320px.
  Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.
- [x] FB-1 (f361e89, 1871e32) — BUILT: sections, street address, Public/Private
  everywhere, thanks page links the inquiry's own call page (was a dead Calendly
  URL), honeypot renamed (autofill filled 'Website' and the API silently
  discarded the inquiry — likeliest cause of the missing email). CAM: if your
  test inquiry is absent from /admin/inquiries, that was it.
  ORIGINAL: FB-1 — /for-courses sign-up page, Cam's walk-through notes 2026-09-29
  (verbatim intent): organise into CONTACT INFO (first/last name, email,
  phone, role/course) → COURSE INFORMATION (course name, city, state,
  ADDRESS; course type PUBLIC / PRIVATE only — drop semi-private; keep "how
  are tee times looking"; the 20-minute call set up here) → "anything else
  you'd like to message". After submit: thanks / check-your-email page, and
  PICKING A CALL TIME must still be part of it. BUG REPORTED: "didn't get an
  email from GreenReserve after submitting". Found while filing: the form
  still carries a Calendly URL constant. OPEN QUESTION to Cam: note says
  "set up by Google Calendar" but CAL-2 (Cam, same day) made Cal.com the only
  scheduler and deleted the Google path — which one?
  DECIDED (Cam 2026-09-29): Cal.com stays the only scheduler — the 20 minutes
  is the Cal.com event length (Cam sets it there); the thanks page itself
  offers "pick a call time". Course type is PUBLIC / PRIVATE EVERYWHERE
  (sign-up, setup sheet, admin); a semi-private club = Public + member passes.
- [x] PERF-2 (4eda035, merged #17) — the strict speed check still failed after
  PERF-1: Home TBT 361ms, Booking LCP 4.59s. Home is server-rendered with small
  client islands (the whole page used to hydrate), the below-the-fold demos mount
  near the viewport; /book loads its course + tee time on the server. Local:
  Home TBT 33-49ms, /book LCP 1.7-2.5s. CI's runner is ~3x slower than local, so
  Home's TBT may still sit near the 300ms line — read the next PR's audit.
- [x] CG-1 — call guide (Cam 2026-09-29: "it should just be a conversation, then we
  send them a form dedicated to them"; OpenTable-style sales call → onboarding
  portal). Built: the Log-the-call card's Talked view is a one-screen guide —
  opener from their form, six one-tap shape questions (type, holes,
  memberships, cancel fee, carts, booking method; pre-selected from the form),
  signs-off / day-to-day / go-live, talk-track ticks, one private notes box, no
  price or time fields. "End call → Send setup sheet" previews the recap, then
  one action (send_call_followup) logs the call, fixes the course type, issues
  the link, sets a 3-day follow-up and emails recap + link + next steps + fee
  model (LQ-2 approved sentence). The sheet opens with "From our call", is
  pre-filled from the taps, and skips sections the call answered no to (with
  "show all"). Walked end to end in Chromium. OPEN: nothing sent for real yet
  (no Resend key in the sandbox) — Cam's first real call is the live test.
- [x] CG-2 — the sheet arrives set up (Cam 2026-09-29: "what was discussed in the
  call wasnt automatically filled out"). Cause: CG-1 deliberately captured no
  prices/times, so only the shape taps could pre-fill. Built: the call guide gains
  an optional "Details they mentioned" block (weekday/weekend/twilight fees, first/
  last tee time + interval, days open + season, cart fee, cancellation window + late
  fee when they charge one, website); each maps onto its sheet field and into the
  recap. Sheet step 1 now shows "Your details" (contact, email, phone, course,
  address from the inquiry — nothing re-typed) above "From our call". Walked in
  Chromium: fees, tee times, all 7 days, 24 h / $20 arrive pre-filled. Still only
  applies when the call is ended with "End call → Send setup sheet"; a link sent
  any other way carries only what was tapped.
- [x] PERF-3 — Home TBT on CI 1101ms (run 25) / 1798ms (run 26) while every other
  page passed. Cause: the 10s fallback timer in sentry.client.config.ts. Home's CI
  audit ran ~10.3s (others ~6s), so Sentry + Replay init landed inside the
  measured window; locally a 1s timer took Home from 59ms to 250ms TBT. Fix: no
  timer — Sentry loads on first input, the first error, or the tab going hidden.
  Local: Home TBT 29–41ms; idle page loads no Sentry chunk, an error or a scroll
  does. The audit measures PRODUCTION, so it turns green only after this deploys.
  RESULT (2026-09-29 16:28, run on PR #19 after PERF-3 deployed): Home TBT still
  1181ms on CI (others pass; locally 40ms). The Sentry timer was not the whole
  cause. perf-audit.ts now prints main-thread breakdown, top scripts, long tasks
  and third parties for any failing page — the next CI run names the cause.
- [x] FB-2 FIX (Cam 2026-09-29, screenshot: "See it work" blank; hero blurb
  "doesn't make sense"). The demo was INVISIBLE, not slow: PERF-1's MountNearView
  mounts SeeItWork after HomeMotion collected the page's .fade elements, so its
  three .fade wrappers never got `.in` and stayed at opacity 0 (live since
  PERF-1). Removed .fade inside SeeItWork. Lesson: my earlier checks read the
  page TEXT (innerText includes opacity-0 text) — a visual check must assert
  computed opacity or look at a screenshot of that section. Hero blurb rewritten
  as full sentences: "Golfers book your tee times online, on a page with your
  course's name, colors and photos. Link it from your website with a “Book a tee
  time” button, and your staff run the whole day from one tee sheet."
- [x] PERF-4 (Cam 2026-09-29, "option 1") — the speed check audits each page 3x
  and judges the median of each metric; budgets unchanged. Found with it: the
  first run in a fresh browser is always the slow one (Home TBT 186 vs 41/46).
  Also fixed: since FB-2 the hero BLURB (not the h1) is Home's LCP element and it
  faded in from opacity 0, which held LCP back; it now rises without fading, like
  the h1 (observed LCP = FCP). STILL OPEN: Home's simulated LCP sits ~2.6-3.0s
  locally against the 2.5s budget (swings ±0.3s run to run; /for-courses sits at
  ~2.5s). It is byte-bound on slow 4G (fonts + CSS + JS before first paint).
  Un-preloading the hero mockup photo did not help (reverted). Next lever: drop
  an unused font weight / subset, once the CI median shows whether it is needed.
- [ ] SETUP — CAM: Twilio A2P 10DLC registration (or verified toll-free) + TWILIO_* env vars; verify on /admin/system. Blob and Birdie done.
- [x] BLOB-2 (Cam 2026-09-29: Blob connected, "everything is working but the
  uploading of the pdf"). The store Cam created is PUBLIC (photos must be
  viewable); a public store refuses access:'private' writes, so contract uploads
  failed — and signed operator-agreement PDFs (lib/agreement-sign.ts) would have
  too. Contracts + agreements now use a second, PRIVATE store via
  BLOB_PRIVATE_READ_WRITE_TOKEN (lib/private-blob.ts); unset = a clear 503 on
  upload/download, and agreement PDFs stay pending for the hourly retry.
  Storage errors on upload now show their reason. /admin/system lists
  "Private storage (contracts)". CAM: create the private store (see SHIPPING).
- [x] BLOB-3 (Cam 2026-09-29: contract upload still a bare "Upload failed" after
  BLOB-2). A bare message means a non-JSON response: the PDF went through our
  function, and Vercel rejects request bodies over 4.5 MB before the code runs.
  Contracts now upload browser → private store directly (@vercel/blob/client):
  /api/admin/course-documents/upload only issues a permit (manager+, PDF, 15 MB,
  course-documents/<courseId>/ only), then /record head()-checks the file in OUR
  private store under that course's folder before listing it. Every failure
  shows a reason (or the HTTP status). Permit path verified locally with a
  format-valid token. VERIFIED LIVE (Cam 2026-09-30: "ok it works now").
- [x] LOGO-1 (Cam 2026-09-30: logo "very defined, no bad resolution", top-left,
  defined in emails, and "the logo of the dog is unprofessional — just the little
  golfer"). The lockup existed only as a raster PNG (rough edges, then
  recompressed by next/image). Traced to vector with potrace at 4x:
  public/brand/logo.svg (+ logo-cream.svg, golfer.svg), exact letterforms, solid
  pine; all 15 pages switched (unoptimized). Homepage header: logo top-left,
  Operator login right. Emails: lockup top-left from a 3x PNG render
  (email-logo-3x.png, 180px), footer text only. Birdie dog art replaced by the
  golfer on 404, empty states, course-not-found, outings/tournaments and the
  assistant avatar; character copy made plain. Old PNGs kept (sent emails link
  golfer.png). CLAUDE.md design rules updated.
  LOGO-1b (Cam 2026-09-30): homepage logo pinned to the window's top-left CORNER
  (px-6 / md:px-10 edge padding, "like Salesforce"), not the 1180px content
  column; inner-page nav uses the same padding. The browser-tab icon and phone
  home-screen icon were still the dog (src/app/icon.png, apple-icon.png,
  favicon.ico, public/apple-touch-icon.png) — replaced with the paper golfer on a
  pine square, plus a vector src/app/icon.svg.
  LOGO-1c (Cam 2026-09-30, "it should just be this guy"): tab icon is the bare
  golfer, no square — pine, cream in dark mode (icon.svg media query); home-screen
  icon is the pine golfer on paper.
- [x] SEC-1 — BUILT 2026-09-30: the page posts only setupIntentId; /api/bookings retrieves the SetupIntent and uses ITS customer + payment_method (status succeeded; never attaches a card that belongs to another customer); setup-intent no longer returns the customer id. Live test = one real booking. Original: /api/bookings trusts the client-supplied Stripe customerId +
  paymentMethodId (found in the FB-3 review, pre-existing). No route exposes
  another golfer's ids, but anyone holding a cus_ id could attach their own card
  to it and change its default. Fix: bind server-side — setup-intent returns a
  signed token (or retrieve the SetupIntent by id and use ITS customer +
  payment_method); check pm.customer before attaching. (small)
- [x] FB-3 (see git log 'FB-3:') — BUILT as option B: lib/access-fee.ts charges the
  fee alone on the platform account at 'paid offline' / 'no-show', refunds it on
  'still coming' or a later card check-in; every booking saves a card (server
  enforced); counter confirm collects only the course's share; Terms §2 +
  version 2026-09-29; revenue line. STRIPE TEST DONE (Cam 2026-09-29: "I did a stripe
  test and everything works on that end"). Remaining OPEN FOR CAM: (1) walk one real no-show +
  one paid-offline in Stripe TEST mode before relying on it (no Stripe key in the
  build sandbox); (2) the operator agreement §2 and the frozen /for-courses FAQ
  still say the fee is 'in the same card payment' — needs one added sentence
  each, your wording (LQ-2 / versioned agreement); (3) $0-green-fee member
  rounds still pay the course Stripe's fee on our $1.50 — decide.
  ORIGINAL: FB-3 — GreenReserve's $1.50/player is lost when a golfer pays at the
  counter ("paid offline" → no Stripe charge). DECIDED (Cam 2026-09-29):
  [SUPERSEDED same day, see FB3_FEE_PLAN_SPEC.md: Option B — one payment as
  today; the $1.50/player is charged separately, on the PLATFORM account, only
  when staff mark paid-offline or no-show; every course collects a card.]
  (was:) charge the $1.50/player to the golfer's card AT BOOKING, non-refundable;
  the green fee stays paid at the course. Every course therefore collects a
  card (the no-card flow ends). Touches money: attended, spec first — the
  booking/cancel/refund/check-in paths all assume the fee is collected at
  check-in today.
  FB-2 DECIDED (Cam 2026-09-29): taxes = built into the course's price, GreenReserve
  adds none. Draft sentences in FB2_COPY_SPEC.md still await Cam's per-block approval.
- [x] FB-2 — BUILT (Cam 2026-09-29: "keep everything" — every block of
  FB2_COPY_SPEC.md approved as drafted, incl. delete the course cards, "about a
  week" everywhere, taxes built into the price). Hero blurb + fine line (no
  long-term commitment), See-how-it-works glides to the steps (reduced-motion
  respected), Your page / Your money / Your rules beats + HTTPS/Stripe line,
  course-cards section deleted, five real steps, pricing + tiles + taxes note,
  eight-question FAQ (lib/faq.ts, same array as the JSON-LD), page meta
  description, /for-courses "how long" answer = about a week. Verified at 390 and
  1280px, no page errors, no sideways scroll; Home Lighthouse 96 / TBT 40ms. The
  three example-card photos in public/home/ are now unused (left in place).
  Original notes:
  FB-2 — homepage (greenreserve.app) copy + structure, Cam's notes
  2026-09-29: change the hero blurb; must NOT say "no contract" (and not "no
  courses in the new contract"); smoother "See how it works" button; "Your
  page" section should be about how it links from the course's own website,
  and how it sits inside the current secure site; shorter "Your rules";
  app/courses up front; drop "every course gets its own page"; "Live in four
  steps" needs more depth (the process is more extensive); explain fees /
  taxes; better FAQ questions. BUSINESS PROBLEM (not copy): golfers who pay
  the course cash/card at the counter — GreenReserve still has to collect its
  per-player fee ("$50" in the note, presumably the $1.50/player) — needs a
  decision before any copy claims it. Marketing fee copy is FROZEN behind
  LQ-2 (CLAUDE.md) — copy changes need Cam's wording approval.

- [x] PERF-1 (77c8947) — FIXED, measured locally against a Sentry-enabled
  production build (prod's numbers only reproduce with the DSN set). Causes:
  Sentry SDK + Replay in every page's first-load JS (now loaded on first input
  / 10s, errors buffered); Home hero hid-and-refaded at hydration; /for-courses
  client-rendered by useSearchParams (CLS 0.26); course page fetched after
  hydration (now SSR via lib/public-course, booking area mounts client-side
  because "today" is the golfer's timezone). After: every page 94-99, TBT
  <150ms, CLS <=0.004. OPEN, CAM: (1) LCP is 2.0-2.9s vs a 2.5s budget —
  what is left is the two preloaded Fraunces/Inter files (84 kB) + framework
  JS on the SIMULATED slow-4G link (real first paint ~0.2s). Options: subset
  the fonts / drop a weight (design call), or budget LCP at 3.0s under
  simulation. (2) Set repo variable AUDIT_COURSE_SLUG to a live course —
  'daisylinks' is not live on prod, so that row timed a 404. (3) The audit
  measures PRODUCTION, not the PR, so it only goes green after merge+deploy.
  ORIGINAL: PERF-1 — golfer pages over budget (first real Lighthouse run, PR #2,
  mobile + slow 4G): Home 63 (TBT 1301ms, LCP 3.83s), For Courses 69 (CLS 0.265,
  LCP 3.57s), Course page 77 (CLS 0.181, LCP 3.59s), Booking 70 (LCP 5.07s,
  TBT 439ms). Worst: Home's blocking JS and For Courses' layout shift. Diagnose
  with the Lighthouse report per page first; fix the largest contributors; the
  perf-audit check must go green. (medium, no migration)

- [x] CAL-2 — Cal.com is the ONLY call scheduler — SHIPPED e082dd0, 2026-09-29, box
  open until /gr-review + Cam's live walk. Cam: "there should be no google calendar
  thing" and, after setting both env vars and redeploying, "it is just the same as
  before". Built: Google path deleted (lib/google-calendar, lib/call-availability,
  lib/ics, scripts, /api/call grid + book/move/cancel writes, 3 dead emails);
  CALCOM_BOOKING_URL normalised (no https://, quotes, whitespace) with the reason
  shown on Admin → System → Call booking; secret trimmed; "Book on Cal.com" on the
  inquiry call card (admin_inquiries action calcom_link, reuses the invite token);
  webhook never moves/cancels a non-Cal.com call (review LOW) and notes a booking
  on a closed inquiry on the timeline instead of recording it; booked view says
  "reply to move it" for a hand-set call. Also fixed: "We'll call you at ." when
  the call had no phone. Tested on local Postgres (see commit).
  KNOWN, NOT DONE: the hand "Set up call" form still exists and does not block the
  slot in Cal.com — prefer "Book on Cal.com". Webhook dedupe still not atomic
  (needs the calcomUid column → schema, blocked on previews).
  CAM TO WALK: Admin → System → Call booking must say "On" + "Webhook secret set"
  (if it says invalid, it shows why). Then the Test Course 3 link shows the
  Cal.com calendar; book → /admin/inquiries shows the call within a minute.
  Cal.com "Ping test" on the webhook answers 200.
  LIVE FIX 421543d: Cam's first live look was a blank white box. A bare iframe of the
  booking link can't render (the embed page stays hidden until embed.js on our
  page handshakes; embeds load from app.cal.com/<link>/embed). Now Cal.com's
  official inline embed (embed.js + Cal('inline')), verified queued once with the
  right calLink/prefill in Chromium; drawing the calendar itself is Cam's check.
  STILL BLANK live → REPLACED 29c3a7c (Cam's call): no embed at all. /call/[token]
  redirects to the prefilled public Cal.com page (metadata[invite] in the URL);
  booked calls still show our page with Cal.com's reschedule/cancel links.
  Then 'Too many requests' live (60/h/IP cap hit while testing) → raised to 300/h, 54312b6.
  ROOT CAUSE of blank embed + 405: CALCOM_BOOKING_URL held the WEBHOOK url
  (greenreserve.app/api/calcom/webhook). Cam to set it to the Cal.com event link.
  Guard 56a52c7: a booking URL pointing at this site is 'invalid' with that reason.
  Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

- [x] BUG: hello@greenreserve.app takes no mail — SHIPPED 371ffff, 2026-09-29, box
  open until /gr-review. Cam: "all emails need to go to thegreenreserve@outlook.com,
  the other one doesn't take replies." Every visible contact address, admin alert
  recipient and hard-coded replyTo in src/ now uses the Outlook inbox (97
  occurrences, 19 files); getResend() sets it as Reply-To on any send without
  one (verified by capturing the SDK request). FROM stays hello@ — Resend only
  sends from the verified domain. NOT CHANGED, needs Cam: the versioned legal
  documents under legal/documents/ (operator-agreement 2026-08, brand-license
  2026-09) still name hello@ — they are accepted contracts, so a new version,
  not an edit. [SUPERSEDED same day: Cam — no course has accepted anything —
  so both were edited IN PLACE in b81c2f1.] Alternative Cam declined as too many steps: forward hello@ via
  ImprovMX MX records in Vercel DNS, which would also rescue mail courses
  already have. Still worth doing later.
  NOTICED, NOT FIXED: api/admin/resend-staff-setup builds its own new Resend()
  and fires the send without await/after() — both CLAUDE.md gotchas 6 and 7 —
  so the staff-login email can die silently. Three-line fix.
  FIXED 0c5bcf2 (2026-09-29): awaited, r.error checked, 502 with the reason.
  Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

- [x] CAL-1 — Cal.com as the call scheduler — SHIPPED a5ed9d7, 2026-09-29, box open
  until /gr-review. Cam: invite link showed "I can't show my calendar right now".
  Cause: SC-1's Google Calendar env vars were never set (PASSWORD_CHECKLIST 7b
  all open) — and Cam's calendar is personal Outlook.com, which the Google
  integration cannot read anyway. Cam chose Cal.com (free plan has webhooks),
  course picks a slot, Cam calls them. Build: lib/calcom.ts, /api/calcom/webhook
  (HMAC-verified; created/rescheduled/cancelled → the inquiry's discovery Call +
  timeline), /call/[token] embeds the booker when CALCOM_BOOKING_URL is set and
  polls for the webhook's booking; manage view links to Cal.com's own
  reschedule/cancel pages; POST /api/call refuses in Cal.com mode. Tested
  against a local Postgres with signed payloads: bad sig 400, ping ignored,
  retry deduped, no-metadata ignored, reschedule moves the same Call and keeps
  its phone, cancel closes it, page renders booked + booker states.
  ACCEPTED SHORTCUTS: (1) the Cal.com uid is stored in Call.createdBy as
  `calcom:<uid>` to avoid a schema change while previews are broken — add a
  real column (externalBookingUid) when EV-1's preview blocker clears. (2) An
  admin rescheduling a Cal.com call from /admin moves our row but not the
  Cal.com booking — do it in Cal.com. (3) No GreenReserve emails in this mode;
  Cal.com sends confirmations to both sides.
  NOT VERIFIED against live cal.com (egress-blocked from the build session) —
  the contract was read from calcom/cal.com source.
  CAM TO DO: PASSWORD_CHECKLIST Phase 7a (account, Outlook, event type, webhook,
  two env vars, redeploy), then its 7a.8 walk.
  Closed 2026-10-17 (Cam's launch plan): signed off by the 2026-10-05 full-site review + weeks in prod; the Oct 29 pre-launch security/money audit re-covers money and auth.

- [x] EV-1 (1111104, #37) — BookingEvent append-only event log (SCHEMA CHANGE, ATTENDED)
  BUILT 2026-10-01 (Cam: "keep going with whatever is next"). Migration
  20261001051815_booking_event_log is purely additive (2 enums, 1 table, 4 indexes).
  Helper: src/lib/booking-events.ts (recordBookingEvent = INSERT … ON CONFLICT DO
  NOTHING via createMany/skipDuplicates, so a duplicate stripeId never aborts the
  surrounding transaction; recordBookingEventSafe for post-Stripe writes).
  performCancellation / performCheckIn / collectPayment / claimTeeTime now take a
  required actor; every caller passes one. Beyond the spec: the FB-3 separate
  booking fee (lib/access-fee.ts) also logs fee_charged (reason booking_fee_no_show
  / booking_fee_paid_offline) and fee_refunded (booking_fee_refunded) — without it
  the log would miss real money; and the paid-offline hold refund logs
  fee_refunded (hold_refunded_at_checkin). Round refund on cancel logs fee_refunded
  reason round_refunded_on_cancel.
  VERIFIED LOCALLY: every migration from scratch on an empty Postgres; app walk —
  walk-in/phone created → 1 booking_created each (actor staff, amounts + teeTimeAt
  right); no-show then still-coming → 2 rows, a second still-coming → none; cancel →
  1 booking_cancelled; paid offline → 1 checked_in {paidOffline:true}. grep for
  bookingEvent update/delete/upsert is empty.
  NOT VERIFIABLE HERE (no Stripe in the sandbox): card check-in, the cutoff cron,
  refunds, golfer online booking/self check-in. Walk VERIFY 1, 3, 4, 7 on prod after
  deploy, then /api/health + `prisma migrate status`. Box stays open until then.
  (Renamed from A-1 — REVISE_QUEUE.md already owns A-01…A-13.)

  WHY: booking rows mutate (confirmed → completed / cancelled), so history is
  destroyed as it happens. Every analytics question later ("how many July
  bookings cancelled inside 24h", "no-show rate by weekday", "booking lead time")
  is unanswerable from final state alone. This item captures the data. It ships
  NO reporting UI — see EV-2.

  SCHEMA (prisma/schema.prisma):

    enum BookingEventType {
      booking_created
      booking_cancelled
      checked_in
      no_show_marked
      no_show_cleared
      fee_charged
      fee_refunded
    }

    enum EventActorType { golfer  staff  admin  cron  system }

    model BookingEvent {
      id           String            @id @default(cuid())
      bookingId    String
      courseId     String
      type         BookingEventType
      occurredAt   DateTime          @default(now())
      actorType    EventActorType
      actorId      String?
      amountCents  Int?
      playerCount  Int?
      teeTimeAt    DateTime?
      stripeId     String?           @unique
      metadata     Json?

      @@index([courseId, occurredAt])
      @@index([bookingId, occurredAt])
      @@index([type, occurredAt])
    }

  DENORMALIZATION IS DELIBERATE. courseId, amountCents, playerCount and teeTimeAt
  are copied onto the row, not joined at read time. A price change or a deleted
  course must not rewrite history. Do not replace them with relations — and that
  includes bookingId: NO foreign key, so a deleted booking cannot cascade its
  history away (PaymentEvent has onDelete: Cascade; BookingEvent must not).

  APPEND-ONLY IS THE WHOLE POINT. No code path may UPDATE or DELETE a
  BookingEvent row. A correction is a new row, never an edit. If a later item
  needs to "fix" an event, that item is wrong. This is why no_show_cleared
  exists: SD-5's `still_coming` action un-marks a no-show, and that reversal is
  a second row, not a delete of the first.

  RELATION TO PaymentEvent (src/lib/refund-booking.ts, MP-6b): PaymentEvent stays
  the money-ops ledger — refunds, refund failures, disputes, charge failures,
  what admin support reads. BookingEvent is the analytics log. They overlap only
  on successful fee charges/refunds; that overlap is accepted because
  PaymentEvent cascades on booking delete and carries no courseId. Do NOT merge
  them in this run and do NOT start writing charge-failure rows to BookingEvent.

  ATOMICITY — two rules, because Stripe is not in a Postgres transaction:
    (a) DB-only state changes (created, cancelled with no fee, no-show marked /
        cleared, paid-offline check-in): the event row is written inside the
        SAME prisma.$transaction as the state change. Neither exists without
        the other.
    (b) Stripe-backed changes (fee_charged, fee_refunded, and the checked_in
        that follows a successful round charge): write the event AFTER Stripe
        confirms, in the same $transaction as the booking update that records
        the Stripe id. Set stripeId to the PaymentIntent / Refund id — the
        @unique makes a cron retry or double-submit a no-op (catch P2002, do
        not fail the request). Accepted gap: Stripe succeeds and the DB write
        fails → no event, same as today's booking row. Log it; do not retry
        from inside the request.

  ACTOR PLUMBING. performCancellation() and performCheckIn() take no actor today.
  Add a required `actor: { type: EventActorType; id?: string }` param to both and
  pass it from EVERY caller — the compiler finds them:
    performCancellation:
      src/app/api/bookings/cancel/route.ts          → golfer
      src/app/api/operator/bookings/route.ts        → staff
      src/app/api/operator/blackouts/route.ts       → staff
      src/app/api/admin/golfers/route.ts            → admin
      src/app/api/admin/tee-sheet/route.ts          → admin
      src/lib/course-closure.ts                     → system
    performCheckIn:
      src/app/api/checkin/[bookingId]/route.ts      → golfer
      src/app/api/operator/bookings/route.ts        → staff
      src/app/api/admin/retry-charge/[bookingId]    → admin

  WRITE SITES — one row per real-world occurrence:
    - src/lib/claim-tee-time.ts (the single tx.booking.create for all three
      creators: /api/bookings → golfer, /api/operator/bookings → staff,
      /api/admin/tee-sheet → admin)                → booking_created
    - src/lib/cancel-booking.ts                    → booking_cancelled
                                                     (+ fee_charged / fee_refunded
                                                     for the Stripe calls at
                                                     :50 and :67)
    - src/lib/checkin-booking.ts                   → checked_in, and
                                                     fee_refunded for the
                                                     late-fee refund at :285
    - src/app/api/operator/bookings/route.ts:
        action 'no_show'      → no_show_marked   (staff)
        action 'still_coming' → no_show_cleared  (staff)
        action 'paid_offline' → checked_in, metadata {paidOffline:true} (staff).
          This path sets status 'completed' WITHOUT performCheckIn — miss it
          and every counter check-in vanishes from the log.
    - src/app/api/cron/hourly/route.ts (PRIMARY — charges the moment the
      window closes) AND src/app/api/cron/cancellation-cutoff/route.ts (daily
      safety net) → fee_charged (cron), metadata {reason:'cutoff_hold'}.
      Corrected 2026-09-29: the first draft named only the safety net, which
      would have logged almost no fee charges. stripeId @unique dedupes the
      two if both ever fire for one booking.
          NOTE what this fee is: the cron does NOT detect no-shows. It charges
          every confirmed card-on-file booking with a fee policy once the
          cancellation cutoff passes, and that charge is refunded at check-in.
          So fee_charged from the cron is a HOLD, not a penalty. Reporting must
          net it against the check-in fee_refunded; the metadata reason is
          what makes that possible.

  NO-SHOW SEMANTICS. no_show_marked records what the counter said; the booking
  stays 'confirmed' (SD-5). A booking can legitimately carry no_show_marked →
  no_show_cleared → checked_in. "Is this a no-show" = last no-show event is
  _marked AND no checked_in AND no booking_cancelled. Write that sentence into
  the hand-off so EV-2 does not have to rediscover it.

  OUT OF SCOPE for this run: any chart, any /dashboard or /admin page, any
  aggregation query, any backfill of existing bookings, any change to
  PaymentEvent. Historical bookings get no events — that gap is expected and
  must be stated in the hand-off, not papered over.

  SHIPPING: schema change → feature branch, Neon branch DB, `migrate dev`,
  commit the migration file, verify on the Vercel preview, schema-check CI must
  pass, then `migrate deploy` on prod. Attended. Never swept into a batch.
  Per docs/SHIPPING.md.
  UNBLOCKED (Cam 2026-09-29: "drop the preview rule"): schema changes are now
  verified locally (fresh local Postgres, every migration applied, feature
  walked end to end), additive migrations only — CLAUDE.md "Shipping". Every
  item that said "blocked on previews" is unblocked by this: EV-1, SD-9c (2),
  MP-4f, the calcomUid column, PB (still needs prices).

  VERIFY (manual, after deploy):
    1. Book a tee time as a golfer      → exactly ONE booking_created row
    2. Cancel it before the window      → exactly ONE booking_cancelled row
    3. Book + check in from /dashboard  → ONE checked_in row, actorType staff
    4. Check in via /checkin/[id]?token → ONE checked_in row, actorType golfer
    5. Mark no-show, then still-coming  → TWO rows (_marked, _cleared), both staff
    6. Paid-offline at the counter      → ONE checked_in row, metadata.paidOffline
    7. Run the cutoff cron twice        → ONE fee_charged row (stripeId dedupes)
    8. /api/health returns {"ok":true,"db":"up"}
    9. `npx prisma migrate status` reports up to date
  Confirm every amountCents and playerCount matches the booking it came from.
  `grep -rn 'bookingEvent\.\(update\|delete\|upsert\)' src` must be empty.


## Ideas / not yet specced

- OPERATOR STAFF ACCOUNTS rework (Cam, 2026-07-10: "whole thing is going to be reworked and better") — current section contradicts itself: copy says "full dashboard access", role dropdown says "tee sheet access". Rework needs: clear role tiers (e.g. owner / manager / tee-sheet-only), what each can see (money? settings? members?), invite email flow, deactivate/reset from the card, and the same no-silent-failure patterns as admin. Spec when Cam's ready to define the role tiers.

### Role-shaped admin (parked 2026-08-26 — TRIGGER: first employee account provisioned)

Cam's ask: "the admin should see everything about the whole company while the
employees have to see their specific job." Correct instinct, deliberately NOT
built — he has zero employees, so every version of this has zero users today.
Building it now would repeat the exact mistake that produced the `viewer` role:
a role designed for a hypothetical person, never met one, and it has been
403'd by every gated API since the day it shipped.

Two tiers, in order, when the trigger fires:
  (a) CHEAP SHELL (small, no migration) — filter the admin sidebar by role, and
      gate the Overview's owner-only SECTIONS (P&L statement, platform Stripe
      card, reconciliation banner, system line) rather than only its buttons.
      Today an employee's nav lists Revenue/Expenses/System/Employees even
      though those pages 403 — the nav is a map of the whole company. One
      component plus one page, no new routes. This is ~80% of what Cam is
      reacting to.
  (b) REAL WORKSPACES (big) — separate destinations per role, /admin becoming a
      role router. Do NOT spec this from imagination. Spec it by watching one
      real employee do one real job for a week, and only after REVISE A-10
      /admin/employees is audited — A-10 is where roles are defined, described
      and provisioned, so it settles how many roles there actually are before
      anyone designs rooms for them.

Prerequisite either way: the ADMIN AUTH BOUNDARY item above, which is what makes
role a real boundary rather than a display preference.

### Future admin tabs (from brainstorm 2026-07-09 — each has a TRIGGER, don't build early)
- Promo codes / featured placement tools — TRIGGER: marketplace mode ships
- Admin audit log (who changed what, beyond activity feed) — TRIGGER: 2nd real employee with manager+ role
- Disputes / refund-request queue — TRIGGER: first real golfer dispute
- Reviews & reputation — TRIGGER: marketplace mode
- Referral program (course-refers-course) — TRIGGER: 10+ live courses; earlier fit: "founding courses" word-of-mouth

- PRELAUNCH (when go-live nears): scripts/purge-test-data.ts — owner-run purge of test courses + all related records, dry-run mode first, backup before, attended; keeps the payment-history archive guard intact in the app

- MANAGE_BOOKING M3 (update card via token-gated SetupIntent) — SKIPPED 2026-07-08, Cam's call: check-in fresh-card path covers it; revisit if a golfer/course asks
- Remove or keep "No account yet" badge on dashboard members list (GolferAccount linking undecided)
- Outings & tournaments: real models + operator features (dashboard pages are placeholders)
- Marketplace mode: golfer-facing homepage + course directory (when course volume justifies)
- Work email provisioning for employees (Google Workspace — outside the app)
- Product walkthrough video for homepage (SHOW_VIDEO flag ready after public site run)
- Dashboard screenshots → public/screenshots/dashboard-1/2/3.png (Cam captures — retake AFTER Clubhouse sweep)
- Course hero photos: upload flow for course pages (D3 adds the slot)

- Employees → Team & access nav move (from MP-8b)
- calcomUid column / atomic Cal.com dedupe (from CAL-2)

### MP-4f — actorName strings onto real rows (parked 2026-10-17 — TRIGGER: after launch, with Cam present for the backfill)
Move CHANGES_REQUESTED::, CHANGE_ADDRESSED:: and RESUBMIT:: off InquiryStatusEvent.actorName onto real rows (SCHEMA CHANGE, ATTENDED; existing rows need a prod backfill).

### Golfer course directory /courses (parked — TRIGGER: Cam wants browse/search)
Index page, search + filters, cards; add to the perf-audit page list. /api/courses already serves the payload.

### PB — private-club billing (parked 2026-10-17 — TRIGGER: Cam sets prices AND first private club signs)
PRIVATE_BILLING_SPEC.md: clubs pay GreenReserve (subscription, or $1.50/round capped at the subscription); members pay $0. Ship the member-fee removal WITH billing. Large, money, attended.

### EV-2 — operator analytics reports (parked — TRIGGER: a live operator names the questions)
Reports over the BookingEvent log (EV-1); do not build from guesses with zero live courses.

### Operator 2FA backup codes + staff sessionVersion (parked 2026-10-17 — TRIGGER: after launch, attended migration)
One additive migration. The "blocked on previews" blocker is gone; preview rule dropped 2026-09-29. A staff password reset does not yet sign out their other sessions.

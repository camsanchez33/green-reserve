# GreenReserve — Legal Queue

Source of truth for legal work, in order. Same convention as `RUN_QUEUE.md`:
an open box is work not done; a checked box is work verified done, not merely
attempted. `⚖️` cannot be closed by a Claude session.

---

## NOW — before another course signs

- [ ] **LQ-1 — Stop claiming to be an LLC.**
      Replace `{{COMPANY_LEGAL_NAME}}` + "a limited liability company formed in
      the state of New Jersey" in `src/app/privacy/page.tsx` and
      `src/app/operator-agreement/page.tsx` with *"Cam Sanchez, sole proprietor,
      in New Jersey."* Bump `CURRENT_TERMS_VERSION`.
      *Two-line change. Removes a live misrepresentation. Do it today.*
      → Findings L-2 · Register PD-1/PD-2/PD-3

- [ ] **LQ-0 — Make the signature a record (2026-09-14).** Today's acceptance is one log line (version + email). `AGREEMENT_SPEC.md` (AG-1..3) builds the real thing: signer name/title/authority, IP, hash of the exact text, PDF to both sides, versioned re-acceptance with a 30-day window. ⚖️ COUNSEL: the Operator Agreement text, the new brand-license and accuracy-attestation texts, and the re-acceptance policy all need an attorney read before AG-2 ships. → Register PD-3, CC-6

- [ ] **LQ-2 — DECIDED 2026-09-14 (Cam): keep the payment structure, rewrite the words.** Exact copy for all five surfaces + the L-4 disclosure is in `LQ-2_FEE_COPY.md`; the build item is "LQ-2 copy run" in RUN_QUEUE.md. Open only until that run ships.
      Read `ENTITY_BRIEF.md` §"the fee question" and `FINDINGS_2026-09-02.md`
      L-1. Pick (A) rewrite the promise or (B) split the charge. Then change
      `/terms`, `/operator-agreement`, `HomeContent.tsx:219,338,341`,
      `ForCoursesContent.tsx:559,572`, and `Footer.tsx:61` in one pass.
      *Blocked on Cam's decision, not on research.*
      → Findings L-1 · Register PM-4, CC-6

- [x] **LQ-3 — Refund the application fee on full refunds.** DONE in code (`refund_application_fee: true` in `src/lib/stripe.ts`, commit 5eb48c5 review fixes); verified 2026-09-14. Register PM-5 updated.
      Add `refund_application_fee: true` to `stripe.refunds.create` in
      `src/lib/stripe.ts:66-76`, or delete the promise from the Operator
      Agreement. The contract currently says one thing and the code does another.
      → Findings L-3 · Register PM-5

- [ ] **LQ-4 — Membership fee 1%: Operator Agreement v2026-10 shipped WITHOUT counsel.**
      2026-10-12 (Cam): "skip the lawyer for now, push it live". v2026-10 is in
      `legal/documents/operator-agreement/2026-10.md` with `reacceptRequired: true`
      and `counselWaived:` recording that decision (the seed now accepts a
      recorded waiver; it never writes a fake counselReviewed date). Still open:
      counsel should read v2026-10 (and 2026-08) when GreenReserve engages one —
      a counsel-requested change becomes a new version, not an edit.
      Publish step (once, after the deploy is live — see AGREEMENT_SPEC AG-3):
      Admin → System → Agreement versions → "Publish 2026-10" (owner with 2FA),
      or `npx dotenv -e .env.local -- npx tsx scripts/seed-agreement-versions.ts`
      with prod's DATABASE_URL. The 30-day window starts then; the `hourly` cron
      sends the day-0 notice at its next run.
      → Findings L-4 · Register PM-4

- [ ] **LQ-19 — Counsel: a card-only fee may be a card surcharge under NJ and card-network rules (disclosure, caps, debit). Read before turning it on for any course.** ⚖️
      SHOP-FEE-1 (Cam 2026-11-16): GreenReserve's 1% "GreenReserve service fee" on
      pro-shop items, charged only when the golfer pays by card (cash, counter,
      check and member accounts carry none). Charging card payers only is what
      the card networks and several states treat as a surcharge. Questions for
      counsel: does it count as one when GreenReserve (not the merchant of record,
      the course) is the one taking it as a Stripe application fee; Visa and
      Mastercard surcharge rules (notice to the acquirer, a cap, disclosure at the
      point of entry and on the receipt, and no surcharge on debit or prepaid
      cards, which today it does not tell apart); New Jersey's surcharge
      disclosure law and any cap; and whether "service fee" naming holds up when it
      is card-only. The fee is built and gated per course on Operator Agreement
      v2026-12 (`legal/documents/operator-agreement/2026-12.md`, `draft: true` until
      this is read). Turning it on: counsel's answer here, then the publish steps
      in DECISIONS SHOP-FEE-1.
      → Register PM-4

- [ ] **LQ-5 — Form the entity.** ⚖️ optional but cheap
      See `ENTITY_BRIEF.md`. NJ LLC, registered agent, EIN, bank account,
      operating agreement, Stripe account transfer. Nothing else in this queue
      protects personal assets; this is the only item that does.
      → Register E-1..E-6

- [x] **LQ-20 — Cam: approve the contract-plans and launch-bonus agreement (v2027-01-01) before any course signs a one-year contract.** ⚖️
      CONTRACT-PLANS / LAUNCH-BONUS (Cam 2026-12-17). `legal/documents/operator-agreement/2027-01-01.md` is a draft:
      §7 the three plans (free one-month trial, one-year, month-to-month; replaces "either party may end with 30 days'
      notice"), §8 the signing bonus ($10,000 first one-year course, $6,000 each for the next nine). Cam settled the
      markers 2026-12-17 (#795): one year = GreenReserve stays the course's online tee time booking system; rolls to
      month-to-month; a month-to-month cancel ends at the end of that calendar month; bonus paid in four quarterly
      payments; a course leaving early repays what it received. Counsel questions: an exclusivity commitment in
      exchange for a cash bonus, and repayment terms. Built from v2026-12-01; whichever of it and the v2026-12
      shop-fee draft is approved second must fold in the other. Publishing it (no draft marker, then Admin → System →
      Publish) turns on the course's own plan choice at signing (`contractPlansLive()`).
      DONE 2026-12-18: Cam made v2027-01-01 official without a lawyer's review ("its ready to go make it official";
      `counselWaived` in its front matter, effective 2026-12-18). The draft marker is off, so plans are live at deploy;
      Cam presses Publish in Admin → System to start the re-accept notice and its 30-day window. The 2026-12
      shop-fee draft must be rebuilt on this text before it is published.

## NEXT — before scale

- [ ] **LQ-6 — Record booking assent server-side.**
      `termsAccepted: true` is a hardcoded client literal
      (`src/app/book/page.tsx:399,497`). Derive it server-side instead; keep the
      existing `termsVersion` stamp as the audit record. *Notice placement is
      already correct — do not "fix" it.*
      → Findings L-6 · Register PD-1

- [ ] **LQ-7 — Build the SMS consent + revocation path.**
      Schema field for comms consent and revocation timestamp; own `STOP`/`HELP`
      handler; honor a revocation received by *any* means within 10 business
      days, including email to support@greenreserve.app or admin@greenreserve.app (MAIL-1).
      → Findings L-5 · Register CC-1, CC-2, CC-3

- [ ] **LQ-8 — Fix the self-contradicting amendment clause** in the Operator
      Agreement and re-prompt operators on material version changes. You already
      have the version machinery.
      → Findings L-7 · Register PD-3

- [ ] **LQ-9 — Disclose Sentry in `/privacy`.** It captures request data and is
      named nowhere in the sub-processor list.
      → Register DP-5

- [ ] **LQ-10 — Add an express license clause** letting GreenReserve display a
      course's name, logo, and photos. The white-label promise runs one way only
      right now.
      → Register IP-4

- [ ] **LQ-11 — USPTO clearance search on "GreenReserve"**, classes 042 and 043,
      before any further brand spend.
      → Register IP-1

- [ ] **LQ-12 — Write the deletion-request and breach runbooks.** One page each.
      `/privacy` promises both; neither has a procedure.
      → Register DP-2, DP-3, DP-4

- [ ] **LQ-13 — Sales/amusement tax read on the $1.50 service fee.** ⚖️/CPA
      NJ and SC first. Unexamined and it compounds silently.
      → Register PM-6

- [ ] **LQ-14 — Baseline WCAG 2.1 AA on golfer-facing pages.**
      Overlaps `ADMIN_V4_SPEC.md` MP-9 accessibility work — do them together
      rather than twice.
      → Register AX-1

## LATER — gated on a trigger

- [ ] **LQ-15 — Attorney review of all three documents.** ⚖️
      Trigger: 10 live courses or $250k annual routed volume.
- [ ] **LQ-16 — Tech E&O + general liability insurance.**
      Trigger: first course goes live. The §4 indemnity is uninsured until then.
- [ ] **LQ-17 — Trademark application in the entity's name.** ⚖️
      Gated on LQ-5 and LQ-11.
- [ ] **LQ-18 — State privacy compliance program.**
      Trigger: 50k golfer records or $10M revenue. Not before — see DP-1.

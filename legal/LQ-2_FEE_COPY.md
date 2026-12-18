# LQ-2 — Fee-flow decision and the exact copy (2026-09-14)

**Decision (Cam, 2026-09-14): keep the payment structure, rewrite the words.**
One Stripe direct charge on the course's connected account for green fee + cart +
GreenReserve's $1.50 per player; the course is merchant of record; Stripe's
processing fee applies to the whole payment and the course bears it; GreenReserve's
fee is then taken as a Stripe `application_fee`. Cam's reasoning, on record: the
course covers Stripe's few cents on the service-fee portion because GreenReserve
charges courses nothing to run their tee sheet. Option B (second PaymentIntent) and
the "absorb the 17¢" variant were both declined.

**What that means in numbers** (for the docs, the FAQ, and every sales call — do
not put the arithmetic on the marketing pages, put the sentence):
4 players × $60 → golfer pays $246.00 · Stripe 2.9% + 30¢ = $7.43 · GreenReserve
$6.00 · **course receives $232.57**. The same foursome with no GreenReserve, taken on
the course's own Stripe account: $232.74. The difference — 17¢ — is Stripe's
percentage on GreenReserve's $6, and it is the course's cost. Say so if asked.

**Banned phrases from this point on** (every surface, including new copy):
"keep 100%" · "never touches your Stripe account" · "never deducted from what you
receive" · "not part of your payout" · "you are never responsible for it" · "our
only fee" (see L-4 below) · any sentence implying the course nets its listed green
fee to the cent.

**Allowed, true sentences** (use these, or ones that say strictly less):
- "Courses pay no software fees: no setup fee, no monthly fee, no commission on your green fees." (FEE-COPY-2,
  Cam 2026-12-17: "courses pay no software fees"; the $1.50 stays named the booking fee, per player.)
- "Golfers pay a $1.50 booking fee per player on each online booking, added to your price."
- "Stripe's standard card-processing fee still applies to the payment and is paid by the course."
- "Golfers pay $1.50 per player on each online booking, added to your price."
- "Your green fee and our fee are collected in one card payment to your own Stripe
  account; our $1.50 per player is then passed to GreenReserve."
- "Stripe's standard card-processing fee applies to the payment, the same as any
  card you take today. GreenReserve charges you nothing on top of it."
- "No setup fee, no monthly fee, no commission on your green fees."

**Superseded 2026-10-08 (Cam: "1 percent fee on membership, paid by golfers whatever that price may be"):** the membership fee is now 1% of the dues, added to what the member pays (`membershipFeeCents()` in `src/lib/stripe.ts`); /terms and /for-courses say so. Every "$0.50 / 50¢" below now reads "1% of the dues". Historic note — L-4 folded in here (assumption — Cam had not ruled on it): the $0.50 taken on
each membership-dues payment (`MEMBERSHIP_FEE_CENTS`) stays and is DISCLOSED in the
same pass. If Cam would rather delete that fee, delete the sentence and the
constant together — never one without the other.

**Added 2026-11-16 (SHOP-FEE-1, Cam: a 1% "GreenReserve service fee" on pro-shop items, card only):**
once Operator Agreement v2026-12 is in effect, GreenReserve's fees are exactly three, and every surface that
lists fees lists all three:
- $1.50 per player on each online booking, added to the course's price;
- 1% of membership dues (and any initiation fee) collected through GreenReserve, added to what the member pays;
- 1% of each card payment for pro-shop items, on the items before sales tax, added to what the golfer pays.
  Range-ball buckets bought with a round (online with the tee time, or added at checkout) count as pro-shop
  items for it (amended 2026-12-13, #749, RANGE-TAX: Cam "Amend draft, then turn on"). It applies on every
  round paid by card, whatever the channel: rounds staff enter by phone or at the counter carry no $1.50
  booking fee, but their card-paid items and range balls carry the 1% (Cam 2026-12-13, "Everything should be
  charged that fee but cash"). Never on the rest of the round (green fees, carts, the $1.50 per player);
  never on cash, "paid at the counter", a member's account or a check.

Allowed, true sentences for it (use these, or ones that say strictly less):
- "Pro-shop items paid by card carry a GreenReserve service fee of 1% of the items; cash carries none."
- "When you pay for pro-shop items by card, a GreenReserve service fee of 1% of the items, before sales tax,
  is added and shown before you pay."
- "Range balls bought with your round (with your tee time or added by the course's staff) and paid by card
  carry the same GreenReserve service fee of 1%, before sales tax, shown before you pay." (#749)
- Golfer-facing name on totals (pay pages, receipts, emails): "Service fee" (`SHOP_FEE_LABEL`), listed with the sales
  tax and the booking fee under one collapsed "Fees and taxes" row (FEES-DROPDOWN, #757, Cam 2026-12-13: "most places
  just say service fee"; replaces "GreenReserve service fee (1% of shop items)"). Staff views that explain who gets it
  (the register) keep "GreenReserve service fee (1% of shop items)" (`SHOP_FEE_STAFF_LABEL`). The $1.50 per player
  reads "Booking fee ($1.50 × N)" on golfer totals. The sentences above still name GreenReserve where they explain
  who charges the fee. Never "processing fee", "card fee",
  "convenience fee" or "surcharge" (LQ-19: counsel reads whether a card-only fee is a surcharge first).

Until v2026-12 is in effect, no surface names the shop fee (the /terms sentence is shown only then; the
"no commission on your green fees" line on /for-courses and in `faq.ts` is true either way and stays). Any
sentence calling the booking fee and dues fee GreenReserve's "only" fees is banned from that day too.

/terms §2, the sentence added after the membership-fee sentence (shown once v2026-12 is in effect; amended
2026-12-13, #749, to cover range balls bought with a tee time or added by staff, on any round paid by card
whoever booked it, before it was ever shown):
> When you pay by card for pro-shop items (on a pay link, on the course's card reader, or with your round) or
> for range balls with your round (bought with your tee time or added by the course's staff), a **GreenReserve
> service fee of 1% of the items**, before sales tax, is added and shown before you pay, whether you booked
> online or the course booked the round for you. It is never charged on green fees, carts or the booking fee, and
> items or range balls paid in cash, at the counter or on a member's account carry no GreenReserve fee. If a
> walk-up card payment for items is refunded, or the whole payment for your round is refunded, the fee is
> refunded in the same proportion.

/terms §2, the staff-entered sentence in the first paragraph follows the same switch (RANGE-FEE-ON, Cam
2026-12-13: staff-entered rounds paid by card carry the 1%, so it may not say they carry no GreenReserve fee
once the shop fee is in effect). Until v2026-12 is in effect, unchanged:
> Bookings the course enters for you by phone or at the counter carry no GreenReserve fee.

Once v2026-12 is in effect:
> Bookings the course enters for you by phone or at the counter carry no booking fee.

---

## The copy, surface by surface

### 1. `src/app/HomeContent.tsx` — pricing section

Sub line under "Free for courses.":
> No setup fee, no monthly fee, no contract. Golfers pay $1.50 per player on each
> online booking, added to your price — they see it before they book. Stripe's
> card-processing fee applies to the payment, the same as any card you take today.

Delete the LQ-2 placeholder `<div className={s.note}>` and the "FROZEN" comment
block at the top of the file (lines ~15–18). Tile bullets stay. The "Your money"
story beat ("A card holds the time. Golfers pay when they check in, and it lands in
your own Stripe account on its normal schedule.") is true and stays.

### 2. `src/app/for-courses/ForCoursesContent.tsx`

Line ~255 (hero sub):
> Free to list. $0 / month. Golfers pay our $1.50 per player — added to their
> total, not taken from your green fee.

Stat label ~550: `'Per player, added to the golfer's total'`.

Box ~562:
> You set your green fee; the golfer pays it plus our $1.50 per player in one card
> payment to your own Stripe account. Stripe's standard processing fee (currently
> 2.9% + 30¢ per payment) comes out of that payment, as with any card you take —
> GreenReserve charges you nothing on top of it. Our $1.50 per player is then passed
> to GreenReserve. That, plus 1% of each membership-dues payment collected through
> GreenReserve, is our only revenue: no setup fee, no monthly fee, no commission on
> your green fees.

FAQ ~574 "What does it cost to list my course?":
> Nothing. $0 to set up, $0/month, no long-term contract. Golfers pay $1.50 per
> player at checkout, on top of your price.

FAQ ~575 "Who pays the $1.50?":
> The golfer, as a line on their checkout above your green fee. It's collected in
> the same card payment as your green fee and passed to GreenReserve, so your listed
> price isn't reduced. Stripe's normal processing fee applies to the payment as a
> whole, like any card you take today.

### 3. `src/app/terms/page.tsx` — "Service fee"

> GreenReserve charges a **$1.50 per-player service fee** on every online booking,
> shown to the golfer and added to the course's price at the time of booking or
> check-in depending on the course's payment flow. The fee is collected within the
> same card payment as the green fee, on the course's Stripe account, and passed to
> GreenReserve. Where a course collects membership dues through GreenReserve, a
> **GreenReserve service fee of 1% of the dues** is added to each dues payment the member makes. GreenReserve charges
> courses no listing, subscription, or commission fees. Stripe's processing fees
> apply to each payment under the course's own Stripe agreement.

Bump `CURRENT_TERMS_VERSION` in `src/lib/terms.ts`.

### 4. `src/app/operator-agreement/page.tsx`

§1, replace the "only fee … never deducted" sentence:
> Listing is free. GreenReserve's fees are a $1.50 per-player service fee on each
> online booking and a fee of 1% of each membership-dues payment collected through
> GreenReserve; both are added to what the golfer or member pays, not deducted from
> your listed prices.

§2 "Payments and Stripe Connect", replace the whole first paragraph:
> Green fees, cart fees and GreenReserve's service fee are collected in one card
> payment on your Stripe Connect account; **you are the merchant of record.
> GreenReserve never holds, pools, or delays green-fee funds** — they settle to your
> Stripe account on Stripe's normal schedule. Stripe's standard processing fees apply
> to the full payment, including the service-fee portion, and are borne by you as
> they are for any card payment you accept; GreenReserve charges you no fees on top
> of Stripe's. GreenReserve's service fee is then transferred from that payment to
> GreenReserve as a Stripe application fee. When a booking is refunded in full, the
> service fee is refunded to the golfer together with the green fee.

Disputes paragraph: keep as is (it is still true).

### 5. `src/components/Footer.tsx`

No fee copy returns to the footer. Delete the "FROZEN behind the LQ-2 placeholder"
comment; leave the footer without a fee line.

### 6. `UI_REVISE_SPEC.md` §0.6 / §5 item 8

Mark the fee-copy freeze lifted by this file.

---

## Run

One small run, no migration: **`LQ-2 copy run`** in RUN_QUEUE. Verify by grepping
the five surfaces for every banned phrase (expect zero hits), reading each new
sentence against `src/lib/checkin-booking.ts` + `src/lib/stripe.ts` (application
fee on a direct charge; `refund_application_fee: true` on refunds), and bumping the
terms version. Then: Register PM-4 → MET, CC-6 → MET, PM-5 → MET (L-3 was already
fixed in code — the register lagged). ⚖️ COUNSEL stays on the Operator Agreement
until an attorney reads it; this pass makes the words true, it does not make them
reviewed.

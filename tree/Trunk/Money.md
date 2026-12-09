---
type: trunk
owner: build
model: fable
tags: [trunk, money]
---
# Money

Every dollar that moves. Build only; never delegated to a cheaper model. Part of [[Build]].

- **The ledger.** Every move goes through `recordMove()` in `src/lib/money-ledger.ts` (LEDGER-1). Revenue and analytics money figures read the ledger views, never sums of their own.
- **Stripe Connect.** Express accounts, direct charges on the course's account (`src/lib/stripe.ts`, the codemap's `money-movement` concept). GreenReserve's fee is the application fee.
- **Deferred payments.** A card is saved at booking only when the course's policy can charge it (`cardRequired()` in `src/lib/cancel-policy.ts`, SP-B); the round is charged at check-in (`performCheckIn()`, `src/lib/checkin-booking.ts`).
- **Holds.** The cancellation-window hold is charged when the cutoff passes (hourly cron, [[Crons]]) and given back at check-in (`hold-back.ts`, HOLD-RETRY-CUTOFF).
- **The register.** Cash goes through the register; `settleAtCounter()` (`src/lib/counter-pay.ts`) skips `performCheckIn()`, so anything every check-in needs must cover it.
- **Admin never charges, retries, refunds or cancels a golfer's booking**; the course is the seller.
- Golfer-facing policy wording only from `describePolicy()`.
- Review: [[final-reviewer]] on every change; [[security-auditor]] sweeps payment integrity.

## Libs in this system
<!-- generated -->
| Lib | Lines | Imported by |
|---|---|---|
| `src/lib/access-fee.ts` | 192 | 13 |
| `src/lib/booking-fee.ts` | 126 | 3 |
| `src/lib/booking-fees.ts` | 88 | 25 |
| `src/lib/cancel-booking.ts` | 348 | 4 |
| `src/lib/cancel-confirm.ts` | 44 | 1 |
| `src/lib/cancel-fee-reason.ts` | 29 | 1 |
| `src/lib/cancel-policy.ts` | 331 | 36 |
| `src/lib/card-reader.ts` | 389 | 10 |
| `src/lib/checkin-booking.ts` | 593 | 5 |
| `src/lib/checkout-extras.ts` | 116 | 1 |
| `src/lib/counter-pay.ts` | 363 | 4 |
| `src/lib/counter-register.ts` | 32 | 2 |
| `src/lib/course-checkin.ts` | 106 | 6 |
| `src/lib/cutoff-hold.ts` | 146 | 2 |
| `src/lib/dispute-evidence.ts` | 122 | 1 |
| `src/lib/dues-payment.ts` | 134 | 2 |
| `src/lib/dues-reader.ts` | 237 | 5 |
| `src/lib/dues-year.ts` | 35 | 1 |
| `src/lib/earned-terms.ts` | 41 | 1 |
| `src/lib/event-hold.ts` | 36 | 3 |
| `src/lib/event-invoices.ts` | 48 | 1 |
| `src/lib/event-payments.ts` | 485 | 5 |
| `src/lib/fees-by-day.ts` | 28 | 1 |
| `src/lib/hold-back.ts` | 222 | 4 |
| `src/lib/hold-key.ts` | 20 | 2 |
| `src/lib/hold-noshow.ts` | 146 | 2 |
| `src/lib/ledger-labels.ts` | 13 | 2 |
| `src/lib/ledger-view.ts` | 294 | 8 |
| `src/lib/ledger-words.ts` | 4 | 1 |
| `src/lib/member-statements.ts` | 221 | 4 |
| `src/lib/membership-autorenew.ts` | 226 | 7 |
| `src/lib/membership-dues.ts` | 155 | 6 |
| `src/lib/membership-pay-link.ts` | 47 | 1 |
| `src/lib/money-ledger.ts` | 106 | 28 |
| `src/lib/money-problems.ts` | 95 | 11 |
| `src/lib/money.ts` | 50 | 25 |
| `src/lib/no-fee-labels.ts` | 13 | 3 |
| `src/lib/no-show-def.ts` | 33 | 13 |
| `src/lib/no-show-fee.ts` | 506 | 13 |
| `src/lib/no-show-plan.ts` | 15 | 2 |
| `src/lib/payment-detail.ts` | 112 | 1 |
| `src/lib/payment-domains.ts` | 93 | 0 |
| `src/lib/payout-detail.ts` | 107 | 1 |
| `src/lib/payouts-read.ts` | 32 | 2 |
| `src/lib/platform-fees.ts` | 57 | 7 |
| `src/lib/platform-stripe.ts` | 58 | 4 |
| `src/lib/promo-codes.ts` | 123 | 6 |
| `src/lib/reader-catalog.ts` | 113 | 4 |
| `src/lib/reader-orders.ts` | 447 | 7 |
| `src/lib/reader-rounds.ts` | 273 | 4 |
| `src/lib/reader-switch.ts` | 24 | 5 |
| `src/lib/receipt-charges.ts` | 118 | 1 |
| `src/lib/refund-booking.ts` | 143 | 10 |
| `src/lib/register-close-group.ts` | 31 | 3 |
| `src/lib/register-close.ts` | 307 | 5 |
| `src/lib/register-open.ts` | 160 | 10 |
| `src/lib/register.ts` | 131 | 3 |
| `src/lib/revenue-extras.ts` | 704 | 5 |
| `src/lib/revenue-period.ts` | 273 | 3 |
| `src/lib/round-shop-tax.ts` | 147 | 7 |
| `src/lib/sales-tax.ts` | 193 | 4 |
| `src/lib/setup-stripe-step.ts` | 20 | 3 |
| `src/lib/shop-fee.ts` | 79 | 3 |
| `src/lib/shop-sales.ts` | 938 | 8 |
| `src/lib/split-booking-db.ts` | 159 | 6 |
| `src/lib/split-booking.ts` | 73 | 2 |
| `src/lib/staff-refund.ts` | 140 | 1 |
| `src/lib/statement-name-sync.ts` | 158 | 5 |
| `src/lib/statement-name.ts` | 80 | 1 |
| `src/lib/stripe-errors.ts` | 27 | 2 |
| `src/lib/stripe-match.ts` | 25 | 1 |
| `src/lib/stripe-return.ts` | 37 | 4 |
| `src/lib/stripe.ts` | 181 | 45 |
| `src/lib/takes-cash.ts` | 23 | 10 |
| `src/lib/tax-categories.ts` | 21 | 7 |
| `src/lib/who-pays.ts` | 112 | 1 |
<!-- /generated -->

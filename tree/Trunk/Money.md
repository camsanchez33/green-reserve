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
- `src/lib/access-fee.ts`
- `src/lib/booking-fee.ts`
- `src/lib/booking-fees.ts`
- `src/lib/cancel-booking.ts`
- `src/lib/cancel-confirm.ts`
- `src/lib/cancel-fee-reason.ts`
- `src/lib/cancel-policy.ts`
- `src/lib/card-reader.ts`
- `src/lib/checkin-booking.ts`
- `src/lib/checkout-extras.ts`
- `src/lib/counter-pay.ts`
- `src/lib/counter-register.ts`
- `src/lib/course-checkin.ts`
- `src/lib/cutoff-hold.ts`
- `src/lib/dispute-evidence.ts`
- `src/lib/dues-payment.ts`
- `src/lib/dues-reader.ts`
- `src/lib/dues-year.ts`
- `src/lib/earned-terms.ts`
- `src/lib/event-hold.ts`
- `src/lib/event-invoices.ts`
- `src/lib/event-payments.ts`
- `src/lib/fees-by-day.ts`
- `src/lib/hold-back.ts`
- `src/lib/hold-key.ts`
- `src/lib/hold-noshow.ts`
- `src/lib/ledger-labels.ts`
- `src/lib/ledger-view.ts`
- `src/lib/ledger-words.ts`
- `src/lib/member-statements.ts`
- `src/lib/membership-autorenew.ts`
- `src/lib/membership-dues.ts`
- `src/lib/membership-pay-link.ts`
- `src/lib/money-ledger.ts`
- `src/lib/money-problems.ts`
- `src/lib/money.ts`
- `src/lib/no-fee-labels.ts`
- `src/lib/no-show-def.ts`
- `src/lib/no-show-fee.ts`
- `src/lib/no-show-plan.ts`
- `src/lib/payment-detail.ts`
- `src/lib/payment-domains.ts`
- `src/lib/payout-detail.ts`
- `src/lib/payouts-read.ts`
- `src/lib/platform-fees.ts`
- `src/lib/platform-stripe.ts`
- `src/lib/promo-codes.ts`
- `src/lib/reader-catalog.ts`
- `src/lib/reader-orders.ts`
- `src/lib/reader-rounds.ts`
- `src/lib/reader-switch.ts`
- `src/lib/receipt-charges.ts`
- `src/lib/refund-booking.ts`
- `src/lib/register-close-group.ts`
- `src/lib/register-close.ts`
- `src/lib/register-drawer.ts`
- `src/lib/register-open.ts`
- `src/lib/register-submit.ts`
- `src/lib/register.ts`
- `src/lib/revenue-extras.ts`
- `src/lib/revenue-period.ts`
- `src/lib/round-shop-tax.ts`
- `src/lib/sales-tax.ts`
- `src/lib/setup-stripe-step.ts`
- `src/lib/shop-fee.ts`
- `src/lib/shop-sales.ts`
- `src/lib/split-booking-db.ts`
- `src/lib/split-booking.ts`
- `src/lib/staff-refund.ts`
- `src/lib/statement-name-sync.ts`
- `src/lib/statement-name.ts`
- `src/lib/stripe-errors.ts`
- `src/lib/stripe-match.ts`
- `src/lib/stripe-return.ts`
- `src/lib/stripe.ts`
- `src/lib/takes-cash.ts`
- `src/lib/tax-categories.ts`
- `src/lib/who-pays.ts`
<!-- /generated -->

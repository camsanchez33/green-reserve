// @brain money-movement
// Every charge, refund and SetupIntent GreenReserve makes goes through here.
import Stripe from 'stripe';
import { feeBackCents } from './money-ledger';

if (!process.env.STRIPE_SECRET_KEY) {
  console.warn('STRIPE_SECRET_KEY not set — payments will not work');
}

export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_placeholder', {
  apiVersion: '2024-06-20',
});

// Perf (cold start): the fee constants live in the client-safe lib/booking-fees, so a module that needs
// only a number (every email, through email-golfer) no longer loads the Stripe SDK. Re-exported here so
// every existing import keeps working; ACCESS_FEE_CENTS was the same 150 in both files and is now one.
export { ACCESS_FEE_CENTS, MEMBERSHIP_FEE_RATE, membershipFeeCents } from './booking-fees';

/**
 * Charges a card the platform saved (via SetupIntent on a platform Customer)
 * directly on a course's connected Stripe account — a "direct charge". The
 * course's connected account is the merchant of record and bears Stripe's
 * processing fee; GreenReserve's cut is taken via applicationFeeCents on the
 * same charge instead of a separate transfer.
 *
 * Connect doesn't let you charge a platform Customer's PaymentMethod directly
 * on a connected account, so this first clones the PaymentMethod onto the
 * connected account's books (detached, not owned by any Customer there), then
 * charges that clone off-session. This is Stripe's documented pattern for
 * "use a saved card across multiple connected accounts" — see
 * https://docs.stripe.com/connect/charges#single-customer-charges-different-connected-accounts
 */
export async function chargeOnConnectedAccount(opts: {
  customerId: string;
  paymentMethodId: string;
  connectedAccountId: string;
  amountCents: number;
  applicationFeeCents: number;
  description: string;
  /**
   * Dedup key so a double-click, race, or overlapping cron run can never
   * charge the same booking twice — Stripe returns the original request's
   * result for a repeated key instead of creating a second charge. Include
   * the PaymentMethod id in the key at the call site so a legitimate retry
   * with a NEW card (walk-up decline -> different card) gets a fresh key.
   */
  idempotencyKey?: string;
  metadata?: Record<string, string>;
}) {
  // The clone must be idempotent too: on a retry, a fresh clone would change
  // the PaymentIntent params under the same key, which Stripe rejects.
  const clonedPaymentMethod = await stripe.paymentMethods.create(
    { customer: opts.customerId, payment_method: opts.paymentMethodId },
    { stripeAccount: opts.connectedAccountId, idempotencyKey: opts.idempotencyKey ? `${opts.idempotencyKey}-pm` : undefined }
  );

  return stripe.paymentIntents.create(
    {
      amount: opts.amountCents,
      currency: 'usd',
      payment_method: clonedPaymentMethod.id,
      confirm: true,
      off_session: true,
      application_fee_amount: opts.applicationFeeCents > 0 ? opts.applicationFeeCents : undefined,
      description: opts.description,
      // Review: lets a retry find a charge that succeeded but never reported back.
      metadata: opts.metadata,
    },
    { stripeAccount: opts.connectedAccountId, idempotencyKey: opts.idempotencyKey }
  );
}

/**
 * MEM-ACCT hardening (Cam 2026-10-31): ONE PaymentIntent per thing being paid (a statement), on the
 * course's account, created once (its own idempotency key) and stored by the caller — every attempt,
 * with any card, confirms that same intent. Stripe lets an intent succeed only once, so a retry after
 * a crash or a timeout, a second tab, or a new card can never be a second charge. A thrown error is
 * checked against the intent before it counts as a decline (a timeout may have charged).
 */
export async function chargeOneIntent(opts: {
  existingIntentId: string; intentKey: string; onCreated: (id: string) => Promise<unknown>;
  customerId: string; paymentMethodId: string; connectedAccountId: string;
  amountCents: number; applicationFeeCents: number; description: string; metadata?: Record<string, string>;
}): Promise<{ id: string; amount: number; status: string; application_fee_amount?: number | null }> {
  const acct = { stripeAccount: opts.connectedAccountId };
  let pi = opts.existingIntentId
    ? await stripe.paymentIntents.retrieve(opts.existingIntentId, {}, acct)
    : await stripe.paymentIntents.create({
        amount: opts.amountCents, currency: 'usd', payment_method_types: ['card'],
        application_fee_amount: opts.applicationFeeCents > 0 ? opts.applicationFeeCents : undefined,
        description: opts.description, metadata: opts.metadata,
      }, { ...acct, idempotencyKey: opts.intentKey });
  if (!opts.existingIntentId) await opts.onCreated(pi.id);
  // The amount changed since it was made (a course edited its dues): an unpaid intent is stopped and
  // replaced below, never confirmed at the old price.
  if (pi.status !== 'canceled' && pi.status !== 'succeeded' && pi.status !== 'processing' && pi.amount !== opts.amountCents) {
    pi = await stripe.paymentIntents.cancel(pi.id, {}, acct);
  }
  // Stopped (staff took cash, then the mark didn't happen; or the amount changed): a canceled intent
  // can't be paid, so a fresh one replaces it — still one live intent, and the old one can never charge.
  if (pi.status === 'canceled') {
    pi = await stripe.paymentIntents.create({
      amount: opts.amountCents, currency: 'usd', payment_method_types: ['card'],
      application_fee_amount: opts.applicationFeeCents > 0 ? opts.applicationFeeCents : undefined,
      description: opts.description, metadata: opts.metadata,
    }, { ...acct, idempotencyKey: `${opts.intentKey}-after-${pi.id}` });
    await opts.onCreated(pi.id);
  }
  if (pi.status === 'succeeded' || pi.status === 'processing') return pi;
  try {
    const cloned = await stripe.paymentMethods.create({ customer: opts.customerId, payment_method: opts.paymentMethodId }, { ...acct, idempotencyKey: `${pi.id}-${opts.paymentMethodId}-pm` });
    pi = await stripe.paymentIntents.confirm(pi.id, { payment_method: cloned.id, off_session: true }, { ...acct, idempotencyKey: `${pi.id}-${opts.paymentMethodId}-confirm` });
    return pi;
  } catch (err) {
    // A timeout or a lost reply may still have charged: the intent says.
    const now = await stripe.paymentIntents.retrieve(pi.id, {}, acct).catch(() => null);
    if (now && (now.status === 'succeeded' || now.status === 'processing')) return now;
    throw err;
  }
}

/** What Stripe holds on a PaymentIntent's charge: what it took, GreenReserve's application fee on it, and what has gone back. */
export type ChargeFacts = { chargedCents: number; appFeeCents: number; refundedCents: number };

/** Reads a charge's own figures from Stripe, on the account that made it. Throws when the intent never charged. */
export async function chargeFacts(paymentIntentId: string, connectedAccountId: string): Promise<ChargeFacts> {
  const pi = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] }, { stripeAccount: connectedAccountId });
  const charge = pi.latest_charge && typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
  // A definite no, as Stripe's own refusal of such a refund would be (callers tell a refusal from a lost reply by the error's class).
  if (!charge) throw new Stripe.errors.StripeInvalidRequestError({ message: 'This payment has no charge on it to refund.', type: 'invalid_request_error' } as never);
  return { chargedCents: charge.amount, appFeeCents: Math.max(0, charge.application_fee_amount ?? 0), refundedCents: charge.amount_refunded ?? 0 };
}

/** A refund, with GreenReserve's share of it that Stripe gave back (0 when the charge carried no application fee, or the fee is kept). */
export type ConnectedRefund = Stripe.Refund & { platformFeeBackCents: number };

/**
 * THE refund of a charge on a course's account (every refund path goes through here; must be issued
 * against the same connected account, not the platform account).
 *
 * `refund_application_fee` is decided from the charge itself, never assumed: Stripe REFUSES a refund
 * that asks for the application fee back on a charge that has none ("has no application fee to refund")
 * — it is not a no-op. Holds, late fees and rounds on a no-fee course carry none, so every one of those
 * refunds failed while the flag was sent always (2026-12-07). The flag goes only when the charge's
 * application_fee_amount is above 0; Stripe then gives the fee back pro rata, and platformFeeBackCents
 * is that share (money-ledger's feeBackCents), so the ledger records what Stripe actually did.
 *
 * platformFee 'keep' (a course's own refund of a round; the fee follows its own rules): the flag is
 * never sent, which is Stripe's default, and nothing is read first.
 */
export async function refundOnConnectedAccount(opts: {
  paymentIntentId: string;
  connectedAccountId: string;
  amountCents?: number; // omit to refund in full
  /** AUDIT-1: a stable key per (booking, charge, purpose) so a retry or a double tap never refunds twice — a PARTIAL refund would otherwise succeed again. */
  idempotencyKey?: string;
  metadata?: Record<string, string>;
  /** 'back' (default): GreenReserve's fee goes back pro rata when the charge has one. 'keep': it stays. */
  platformFee?: 'back' | 'keep';
  /**
   * Paths that used to send the flag always: a request under their key for a charge with no fee was
   * always refused by Stripe, and Stripe refuses a key reused with different params for 24 hours. So
   * the flag-less request goes under `<key>-nofee` — a refund owed from before the fix goes through at
   * once, and it can never be a second refund (no request under the bare key ever succeeded on such a
   * charge). A path that never sent the flag on a no-fee charge keeps its key as it is ('same').
   */
  noFeeKey?: 'suffix' | 'same';
  /** The charge's figures, when the caller already read them (saves the lookup). */
  facts?: ChargeFacts;
}): Promise<ConnectedRefund> {
  const keep = opts.platformFee === 'keep';
  const facts = keep ? null : opts.facts ?? await chargeFacts(opts.paymentIntentId, opts.connectedAccountId);
  const feeBack = !!facts && facts.appFeeCents > 0;
  const key = !opts.idempotencyKey ? undefined : keep || feeBack || opts.noFeeKey === 'same' ? opts.idempotencyKey : `${opts.idempotencyKey}-nofee`;
  const refund = await stripe.refunds.create(
    { payment_intent: opts.paymentIntentId, amount: opts.amountCents, ...(feeBack ? { refund_application_fee: true } : {}), ...(opts.metadata ? { metadata: opts.metadata } : {}) },
    { stripeAccount: opts.connectedAccountId, ...(key ? { idempotencyKey: key } : {}) }
  );
  return Object.assign(refund, { platformFeeBackCents: feeBack && facts ? feeBackCents(refund.amount, facts.chargedCents, facts.appFeeCents) : 0 });
}

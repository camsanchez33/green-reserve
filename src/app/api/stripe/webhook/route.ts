import { endPacksRefundedOutside } from '@/lib/round-packs';
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { stripe } from '@/lib/stripe';
import { prisma } from '@/lib/prisma';
import { findBookingByStripeId, recordPaymentEvent } from '@/lib/refund-booking';
import { bookingIdForFeeCharge } from '@/lib/access-fee';
import { logStripeWebhook } from '@/lib/cron-log';
import { mirrorMove } from '@/lib/money-ledger';
import { stampStripeStep } from '@/lib/setup-stripe-step';
import { syncStatementName } from '@/lib/statement-name-sync';
import { settleReaderSession, expireReaderSession, closeRefundedReaderOrder } from '@/lib/reader-orders';

// MP-6b: this handled exactly ONE event type (account.updated), so the first
// chargeback was invisible until the bank letter, and a refund issued from the
// Stripe dashboard never reached the ledger. Charges live on the courses'
// connected accounts, so this endpoint must be registered in Stripe as a
// CONNECT webhook ("listen to events on connected accounts") for the charge,
// refund and dispute events to arrive at all — `event.account` is set on those.
//
// READER-1 (Cam 2026-12-07): a course pays GreenReserve for its card reader with a Checkout Session on
// GreenReserve's OWN account, so its events are platform events: they come from a second Stripe endpoint ("Your
// account", not Connect) that points at this same URL and has its own signing secret,
// STRIPE_PLATFORM_WEBHOOK_SECRET. A payload is accepted when either secret verifies it. That endpoint must send:
//   checkout.session.completed, checkout.session.expired   the order is paid, or its Checkout ran out unpaid
//   charge.refunded                                         the refund's ledger row (mirrorMove); a full refund closes the order
//   charge.dispute.funds_withdrawn, charge.dispute.funds_reinstated   a dispute's money out, and back, in the ledger
// The Checkout events are handled only when they carry no `event.account` (a connected account's Checkout is never
// a reader order). The refund and dispute cases are the existing ones: mirrorMove finds the reader's charge by its
// PaymentIntent and writes the row as 'hardware' on GreenReserve's account.

const piOf = (v: string | Stripe.PaymentIntent | null | undefined) => (typeof v === 'string' ? v : v?.id ?? '');

export async function POST(req: NextRequest) {
  const payload = await req.text();
  const sig = req.headers.get('stripe-signature') ?? '';
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error('STRIPE_WEBHOOK_SECRET not set');
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 });
  }

  let event: Stripe.Event | null = null;
  let invalid = 'Unknown error';
  // The Connect endpoint's secret, then the platform endpoint's (READER-1), when it is set.
  for (const s of [secret, process.env.STRIPE_PLATFORM_WEBHOOK_SECRET]) {
    if (!s) continue;
    try { event = stripe.webhooks.constructEvent(payload, sig, s); break; } catch (err) { invalid = err instanceof Error ? err.message : 'Unknown error'; }
  }
  if (!event) return NextResponse.json({ error: `Webhook signature invalid: ${invalid}` }, { status: 400 });

  try {
    switch (event.type) {
      case 'account.updated': {
        const account = event.data.object as Stripe.Account;
        const isActive = account.charges_enabled && account.payouts_enabled &&
          account.capabilities?.card_payments === 'active';
        // Before the flag is written: a setup whose Get paid step this flips has moved (lib/setup-stripe-step; never throws).
        await stampStripeStep({ stripeAccountId: account.id, stripeAccountActive: !isActive });
        await prisma.course.updateMany({ where: { stripeAccountId: account.id }, data: { stripeAccountActive: isActive } });
        // STATEMENT-NAME: an account with no name for card statements gets one from the course name; a name already
        // there (the owner's) is only recorded (lib/statement-name-sync; never throws).
        await syncStatementName({ stripeAccountId: account.id }, { account });
        break;
      }

      // A refund that we did not issue (Stripe dashboard, a dispute settlement)
      // — or one we did, arriving a second time. Dedupe on the refund id.
      case 'charge.refunded': {
        const charge = event.data.object as Stripe.Charge;
        // Since Stripe API 2022-11-15 a charge in an event carries no refund list: ask for it
        // (on the course's account when the charge is theirs).
        const refundList = charge.refunds?.data ?? (await stripe.refunds.list({ charge: charge.id, limit: 100 }, event.account ? { stripeAccount: event.account } : undefined)).data;
        // LEDGER-1: every refund of a charge on the ledger — shop, dues and events too, not only bookings.
        for (const r of refundList) {
          if (r.status === 'failed' || r.status === 'canceled') continue;
          await mirrorMove(piOf(charge.payment_intent), { direction: 'out', amountCents: r.amount, stripeId: r.id, note: `refunded in Stripe (${r.reason ?? 'no reason given'})` });
        }
        // PRICE-3: a round pack sale refunded outside the register ends its packs (ours carry shopRefundId).
        if (refundList.some(r => r.status !== 'failed' && r.status !== 'canceled' && !r.metadata?.shopRefundId)) {
          const ended = await endPacksRefundedOutside(piOf(charge.payment_intent));
          if (ended) console.log(JSON.stringify({ ev: 'round_packs.ended_by_outside_refund', paymentIntentId: piOf(charge.payment_intent), lines: ended }));
        }
        // READER-1: a card reader's charge (GreenReserve's own account) refunded in full closes its order.
        if (!event.account && charge.refunded) await closeRefundedReaderOrder(piOf(charge.payment_intent));
        const booking = await bookingForPi(piOf(charge.payment_intent));
        if (!booking) break;
        // FB-3: a refund of GreenReserve's separately-charged fee is a
        // fee_refunded row, so admin revenue's separate-fee line stays true.
        const isFee = !!(await bookingIdForFeeCharge(piOf(charge.payment_intent)));
        // A no-show fee whose "still coming" refund failed, refunded here by hand,
        // is a no_show_fee_refunded row, so liveNoShowCharge sees it as given back.
        // Only that case: our own successful refunds record themselves (no-show-fee.ts).
        const pi = piOf(charge.payment_intent);
        const [noShowFee, refundFailed] = !isFee && pi ? await Promise.all([
          prisma.paymentEvent.findFirst({ where: { bookingId: booking.id, stripeId: pi, kind: 'no_show_fee' }, select: { id: true } }),
          prisma.paymentEvent.findFirst({ where: { bookingId: booking.id, stripeId: pi, kind: 'refund_failed' }, select: { id: true } }),
        ]) : [null, null];
        // Only a refund of the round's own charge is a 'refund' (money back on the round); any other
        // charge this booking holds — the cutoff hold or late fee, or a race charge named only by its
        // refund_failed row — is a hold_refunded row, so it never lowers what's left to refund on the round.
        const kind = isFee ? 'fee_refunded' : noShowFee && refundFailed ? 'no_show_fee_refunded' : pi && pi === booking.roundPaymentIntentId ? 'refund' : 'hold_refunded';
        for (const r of refundList) {
          const seen = await prisma.paymentEvent.findFirst({ where: { stripeId: r.id }, select: { id: true } });
          if (seen) continue;
          await recordPaymentEvent({
            bookingId: booking.id, kind, amountCents: r.amount, stripeId: r.id, actor: 'stripe',
            detail: `Refund recorded from Stripe (${r.reason ?? 'no reason given'})`,
          });
        }
        // FEE-AT-BOOKING: a refund of the booking-time fee (ours, or from the Stripe dashboard)
        // leaves the booking holding exactly what Stripe still has.
        // Only ever down: an older event delivered late can't put refunded cents back.
        if (piOf(charge.payment_intent)) await prisma.booking.updateMany({ where: { id: booking.id, feePaymentIntentId: piOf(charge.payment_intent), feePaidCents: { gt: Math.max(0, charge.amount - charge.amount_refunded) } }, data: { feePaidCents: Math.max(0, charge.amount - charge.amount_refunded) } });
        // Fully refunded round charge → the booking's paymentStatus says so.
        if (charge.refunded && piOf(charge.payment_intent) === booking.roundPaymentIntentId) {
          await prisma.booking.update({ where: { id: booking.id }, data: { paymentStatus: 'refunded' } });
        }
        break;
      }

      // LEDGER-1: a dispute takes the money out of the course's balance, and gives it back if the course wins.
      case 'charge.dispute.funds_withdrawn':
      case 'charge.dispute.funds_reinstated': {
        const dispute = event.data.object as Stripe.Dispute;
        const back = event.type === 'charge.dispute.funds_reinstated';
        await mirrorMove(piOf(dispute.payment_intent), { direction: back ? 'in' : 'out', amountCents: dispute.amount, stripeId: `${dispute.id}:${back ? 'reinstated' : 'withdrawn'}`, note: back ? 'dispute won — money back' : `disputed: ${dispute.reason}` });
        break;
      }

      case 'charge.dispute.created':
      case 'charge.dispute.updated':
      case 'charge.dispute.closed': {
        const dispute = event.data.object as Stripe.Dispute;
        const booking = await bookingForPi(piOf(dispute.payment_intent));
        if (!booking) break;
        const closed = event.type === 'charge.dispute.closed';
        const kind = closed ? 'dispute_closed' : 'dispute_opened';
        // One row per (dispute, state) — Stripe retries deliveries.
        const marker = `${dispute.id}:${closed ? 'closed' : 'open'}`;
        const seen = await prisma.paymentEvent.findFirst({ where: { stripeId: marker }, select: { id: true } });
        if (seen && !closed) break; // an update on an already-recorded open dispute
        if (!seen) {
          await recordPaymentEvent({
            bookingId: booking.id, kind, amountCents: dispute.amount, stripeId: marker, actor: 'stripe',
            detail: closed ? `Dispute ${dispute.status}` : `Dispute opened: ${dispute.reason}${dispute.evidence_details?.due_by ? ` · evidence due ${new Date(dispute.evidence_details.due_by * 1000).toISOString().slice(0, 10)}` : ''}`,
          });
        }
        break;
      }

      // The card was tried (check-in, late fee, retry) and declined. The
      // check-in path already stamps checkInFailReason; this makes the ledger
      // complete for charges made outside it.
      case 'payment_intent.payment_failed': {
        const pi = event.data.object as Stripe.PaymentIntent;
        const booking = await bookingForPi(pi.id);
        if (!booking) break;
        const marker = `${pi.id}:failed:${pi.last_payment_error?.code ?? 'unknown'}`;
        const seen = await prisma.paymentEvent.findFirst({ where: { stripeId: marker }, select: { id: true } });
        if (seen) break;
        await recordPaymentEvent({
          bookingId: booking.id, kind: 'charge_failed', amountCents: pi.amount, stripeId: marker, actor: 'stripe',
          detail: pi.last_payment_error?.message ?? 'Card declined',
        });
        break;
      }

      // READER-1: a course paid GreenReserve for its card reader (GreenReserve's own account only). Settling is
      // idempotent: the order is claimed once and the ledger row is keyed by the PaymentIntent.
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        if (event.account) break;
        await settleReaderSession(event.data.object as Stripe.Checkout.Session);
        break;
      }
      case 'checkout.session.expired': {
        if (event.account) break;
        await expireReaderSession(event.data.object as Stripe.Checkout.Session);
        break;
      }

      default:
        // Unhandled types are acknowledged so Stripe stops retrying them.
        break;
    }
  } catch (err) {
    // A handler bug must not make Stripe retry forever; log with the event id
    // so it can be replayed from the dashboard.
    console.error(JSON.stringify({ ev: 'webhook.handler.fail', eventId: event.id, type: event.type, error: err instanceof Error ? err.message : String(err) }));
    await logStripeWebhook(event.type, event.id, err instanceof Error ? err.message : String(err));
    return NextResponse.json({ error: 'Handler failed' }, { status: 500 });
  }

  // MP-8b: a real receipt for Admin → System (verified events only).
  await logStripeWebhook(event.type, event.id);
  return NextResponse.json({ received: true });
}

// FB-3: a separately-charged booking fee is cleared from the booking once
// refunded, so a later dispute on it is found through the ledger instead.
async function bookingForPi(pi: string) {
  const b = await findBookingByStripeId(pi);
  if (b) return b;
  // A charge made on a booking that changed meanwhile, whose refund then failed
  // (cutoff-hold, cancel-booking), is on no booking field — only its refund_failed
  // row names it. Without this, refunding it in the Stripe dashboard records
  // nothing and its admin Problem never clears.
  const id = (await bookingIdForFeeCharge(pi))
    ?? (pi ? (await prisma.paymentEvent.findFirst({ where: { stripeId: pi, kind: 'refund_failed' }, select: { bookingId: true } }))?.bookingId : null);
  return id ? { id, roundPaymentIntentId: '', cancellationFeeChargeId: '', totalAmount: 0, cancellationFeeTotal: 0 } : null;
}


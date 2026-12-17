import { NextRequest, NextResponse } from 'next/server';
import { bookingLookOf } from '@/lib/booking-look';
import { prisma } from '@/lib/prisma';
import { performCheckIn, cartAddOnCentsFor } from '@/lib/checkin-booking';
import { rateLimit, clientIp } from '@/lib/rate-limit';
import { golferCheckInError } from '@/lib/checkin-errors';
import { roundChargeCents, roundChargedTotal, shopLinesFor } from '@/lib/shop';
import { ensureShopTax } from '@/lib/round-shop-tax';
import { payLinkOpensOn } from '@/lib/course-time';
import { checkInTermsNeeded, recordCheckInTerms } from '@/lib/checkin-terms';

// Launch walk (Cam 2026-10-31, "pay link opens on the day"): paying here checks the group in, so the
// link opens from the start of the round's day in the course's time zone — never days ahead.
const opensOn = (b: { teeTime: { date: string }; course: { timezone: string } }) => payLinkOpensOn(b.course.timezone, b.teeTime.date);

// Public, token-gated check-in endpoint — the golfer doesn't need to be
// logged in (they may be checking in from a different device than they
// booked on). The checkInToken in the URL (sent in the reminder/confirmation
// emails) is the only proof of ownership; treat it like a magic link.
async function authorize(bookingId: string, token: string | null) {
  if (!token) return null;
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      teeTime: { select: { date: true, time: true, holes: true, cartFeeCents: true, productId: true, product: { select: { label: true } } } },
      course: { select: { name: true, slug: true, phone: true, address: true, city: true, state: true, brandColor: true, bookingLook: true, bookingAccent: true, heroImageUrl: true, logoUrl: true, timezone: true } },
    },
  });
  if (!booking || booking.checkInToken !== token) return null;
  return booking;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  // HARDENING_SPEC §B: token endpoints rate-limit repeated misses.
  // Keyed on the booking (plus a loose per-IP ceiling): a clubhouse wifi full
  // of golfers must not lock each other out, and token guessing is per-booking.
  if (!(await rateLimit('checkin:get:' + bookingId, 30, 300)) || !(await rateLimit('checkin:get:ip:' + clientIp(req), 300, 300))) {
    return NextResponse.json({ error: 'Too many requests — try again in a few minutes.' }, { status: 429 });
  }
  const token = req.nextUrl.searchParams.get('token');
  const booking = await authorize(bookingId, token);
  if (!booking) return NextResponse.json({ error: 'Invalid or expired check-in link.' }, { status: 404 });
  // W2-7 B2: the total shown is the total charged — bring the shop items' sales tax up to date first.
  const tax = await ensureShopTax(booking.id);
  if (tax.ok) booking.shopTaxCents = tax.shopTaxCents;

  return NextResponse.json({
    golferName: booking.golferName,
    courseName: booking.course.name,
    courseSlug: booking.course.slug,
    courseAddress: `${booking.course.address}, ${booking.course.city}, ${booking.course.state}`,
    coursePhone: booking.course.phone.trim(),
    brandColor: booking.course.brandColor,
    // Booking page look (BOOKING-LOOK-1): accent null until the course sets one; the page then uses brandColor.
    booking_look: bookingLookOf(booking.course),
    heroImageUrl: booking.course.heroImageUrl || '',
    logoUrl: booking.course.logoUrl || '',
    date: booking.teeTime.date,
    time: booking.teeTime.time,
    players: booking.players,
    holes: booking.teeTime.holes,
    productLabel: booking.teeTime.product?.label ?? null,
    status: booking.status,
    opensOn: booking.status === 'confirmed' ? opensOn(booking) : null,
    // R-GOLF-011: a round paid in cash at the counter is never "charged to your card".
    paidOffline: booking.paidOffline,
    // MEM-ACCT: on a member's account — nothing was charged to a card.
    onAccount: booking.paymentStatus === 'on_account',
    // POS-1a: what the card will be charged — the round plus any pro-shop items
    // the course added and their fee — with those lines listed.
    totalAmount: roundChargedTotal(booking),
    shopLines: booking.shopTotalCents > 0 ? (await shopLinesFor(booking.id)).map(({ name, unitPriceCents, quantity }) => ({ name, unitPriceCents, quantity })) : [],
    shopFeeCents: booking.shopFeeCents,
    shopTaxCents: booking.shopTaxCents,
    // The tax couldn't be worked out just now — the page says so; paying re-tries it.
    taxError: tax.ok ? '' : tax.error,
    greenFeeTotal: booking.greenFeeTotal,
    cartFeeTotal: booking.cartFeeTotal,
    rangeBallsTotal: booking.rangeBallsTotal,
    accessFeeTotal: booking.accessFeeTotal,
    // A saved card that was definitely declined isn't offered again — the golfer gets Apple Pay / Google Pay and the
    // card form (performCheckIn lets a fresh card win). Only a definite decline lifts the claim (shopLockedAt); after a
    // charge that may have gone through (timeout, lost reply) the claim stays, and so does the saved card — retrying it
    // reuses the same key and replays the first result, so it can't charge twice (stress test review 2026-11-10).
    hasCard: !!booking.stripePaymentMethodId && !(booking.checkInFailReason && !booking.shopLockedAt),
    // B-5: a cart can be added at check-in when the booking has none, the
    // round is not yet paid, and a cart is priced — at the member's tier
    // rate when they have one. Same helper the charge uses.
    cartAddOnCents: await cartAddOnCentsFor(booking),
    // PHONE-TERMS (#760): a phone or counter round never ticked the terms box; the pay step asks for it.
    termsNeeded: checkInTermsNeeded(booking),
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  if (!(await rateLimit('checkin:post:' + bookingId, 10, 300)) || !(await rateLimit('checkin:post:ip:' + clientIp(req), 100, 300))) {
    return NextResponse.json({ error: 'Too many attempts — wait a few minutes, or check in at the pro shop.' }, { status: 429 });
  }
  const { token, paymentMethodId, addCart, expectedTotalCents, termsAccepted } = await req.json().catch(() => ({ token: null, paymentMethodId: undefined, addCart: false, expectedTotalCents: undefined, termsAccepted: false }));
  const booking = await authorize(bookingId, token);
  if (!booking) return NextResponse.json({ error: 'Invalid or expired check-in link.' }, { status: 404 });
  if (booking.status === 'confirmed' && opensOn(booking)) return NextResponse.json({ error: 'Check-in opens on the day of your round.' }, { status: 409 });
  // PHONE-TERMS (#760): the page only hides the pay buttons; the server refuses without the tick.
  const termsNeeded = checkInTermsNeeded(booking);
  if (termsNeeded && termsAccepted !== true) {
    return NextResponse.json({ error: 'Agree to the terms to pay here, or pay at the pro shop.' }, { status: 400 });
  }
  // B-5: a cart cannot be added online once the round is paid — say so rather
  // than checking in silently without it.
  if (addCart === true && (await cartAddOnCentsFor(booking)) === 0) {
    return NextResponse.json({ error: 'A cart can\'t be added to this booking online — ask at the pro shop and check in there.' }, { status: 409 });
  }

  // POS-1a (security review): the golfer pays the total they were shown. The
  // charge path checks it again AFTER freezing the shop items (no gap); this
  // early check just answers before any card work. The cart add-on is part of
  // what they were shown and of the charge (it is on the booking by then).
  // W2-7 B2: never charge on a stale shop-tax figure.
  const tax = await ensureShopTax(booking.id);
  if (!tax.ok) return NextResponse.json({ error: tax.error }, { status: 503 });
  booking.shopTaxCents = tax.shopTaxCents;
  let expectedRound: number | undefined;
  if (expectedTotalCents != null && booking.status === 'confirmed' && !(booking.paymentStatus === 'paid' && booking.roundPaymentIntentId)) {
    const cartCents = addCart === true ? await cartAddOnCentsFor(booking) : 0;
    if (Number(expectedTotalCents) !== roundChargeCents(booking) + cartCents) {
      return NextResponse.json({ error: 'Your total changed since this page loaded — the course updated your round. Refresh to see the new total, then pay.' }, { status: 409 });
    }
    expectedRound = Number(expectedTotalCents);
  }

  const result = await performCheckIn(bookingId, { type: 'golfer' }, { externalPaymentMethodId: paymentMethodId || undefined, addCart: addCart === true, expectedTotalCents: expectedRound });
  if ('error' in result) return NextResponse.json({ error: golferCheckInError(result.error ?? 'Check-in failed.') }, { status: result.status });
  // PHONE-TERMS (#760): recorded only once the pay went through (a declined card records nothing).
  if (termsNeeded) {
    // The money has moved by now: a failed write must not turn a paid check-in into an error the golfer retries.
    try { await recordCheckInTerms(bookingId); } catch (err) { console.error('[checkin] terms record failed', bookingId, err); }
  }
  return NextResponse.json(result);
}


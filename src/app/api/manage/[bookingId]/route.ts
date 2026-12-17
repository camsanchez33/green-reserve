import { NextRequest, NextResponse } from 'next/server';
import { bookingLookOf } from '@/lib/booking-look';
import { prisma } from '@/lib/prisma';
import { rateLimit, clientIp } from '@/lib/rate-limit';
import { teeToUtcMs } from '@/lib/tee-time-utils';
import { canManageBooking } from '@/lib/manage-access';
import { bookingWindowHours } from '@/lib/cancel-policy';
import { liveNoShowCharge } from '@/lib/no-show-fee';
import { bookingRefLabel } from '@/lib/booking-ref';

const TOKEN_GRACE_MS = 24 * 60 * 60 * 1000; // 24h after tee time

export async function GET(req: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  const token = req.nextUrl.searchParams.get('token') || '';
  // Cam 2026-11-18: the emailed link's token is the only way in (no golfer accounts).
  if (!token) return NextResponse.json({ error: 'Missing token' }, { status: 400 });
  const ip = clientIp(req);
  const ok = await rateLimit('manage:get:' + ip, 30, 300);
  if (!ok) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      teeTime: { select: { date: true, time: true, holes: true, greenFeeCents: true, cartFeeCents: true, product: { select: { label: true } } } },
      course: {
        select: {
          name: true, number: true, slug: true, address: true, city: true, state: true, phone: true,
          timezone: true, cancellationHours: true, brandColor: true, bookingLook: true, bookingAccent: true, heroImageUrl: true, logoUrl: true,
        },
      },
    },
  });

  if (!booking) return NextResponse.json({ error: 'Invalid or expired link' }, { status: 404 });

  const authorized = canManageBooking(booking, token);
  if (!authorized) {
    return NextResponse.json({ error: 'Invalid or expired link' }, { status: 404 });
  }

  const tz = booking.course.timezone || 'America/New_York';
  const teeMs = teeToUtcMs(booking.teeTime.date, booking.teeTime.time, tz);
  if (Date.now() > teeMs + TOKEN_GRACE_MS) {
    return NextResponse.json({ error: 'expired' }, { status: 410 });
  }

  const windowHours = bookingWindowHours(booking, booking.course);
  const cutoffMs = teeMs - windowHours * 60 * 60 * 1000;
  const windowOpen = Date.now() < cutoffMs;

  return NextResponse.json({
    bookingId: booking.id,
    bookingRef: bookingRefLabel(booking),
    golferName: booking.golferName,
    courseName: booking.course.name,
    courseSlug: booking.course.slug,
    courseAddress: `${booking.course.address}, ${booking.course.city}, ${booking.course.state}`,
    // The course is who a golfer calls about their round (/contact sends them here).
    coursePhone: booking.course.phone || '',
    brandColor: booking.course.brandColor,
    // Booking page look (BOOKING-LOOK-1): accent null until the course sets one; the page then uses brandColor.
    booking_look: bookingLookOf(booking.course),
    heroImageUrl: booking.course.heroImageUrl || '',
    logoUrl: booking.course.logoUrl || '',
    date: booking.teeTime.date,
    time: booking.teeTime.time,
    holes: booking.teeTime.holes,
    productLabel: booking.teeTime.product?.label ?? null,
    players: booking.players,
    greenFeeTotal: booking.greenFeeTotal,
    cartFeeTotal: booking.cartFeeTotal,
    rangeBallsTotal: booking.rangeBallsTotal,
    accessFeeTotal: booking.accessFeeTotal,
    // The change-players preview prices a new party size as the server will (lib/member-rates partyFees).
    party: { residentPlayers: booking.residentPlayers, residentRateCents: booking.residentRateCents, memberRateCents: booking.memberRateCents, memberCartCents: booking.memberCartCents, publicGreenCents: booking.teeTime.greenFeeCents, publicCartCents: booking.teeTime.cartFeeCents, cartSelected: booking.cartSelected, cartUnitCents: booking.cartUnitCents, cartRiders: booking.cartRiders },
    totalAmount: booking.totalAmount,
    // POS-1a: pro-shop items the course added, with GreenReserve's fee on them.
    shopChargeCents: booking.shopTotalCents + booking.shopFeeCents + booking.shopTaxCents,
    // RANGE-TAX + #749: the items, GreenReserve's 1% fee and the sales tax, each on its own line (the fee under
    // SHOP_FEE_LABEL, never inside a tax line); shopChargeCents is their sum.
    shopItemsCents: booking.shopTotalCents,
    shopFeeCents: booking.shopFeeCents,
    shopTaxCents: booking.shopTaxCents,
    cancellationHours: windowHours,
    cancellationFeeTotal: booking.cancellationFeeTotal,
    cancellationFeeCharged: booking.paymentStatus === 'cancellation_fee_charged',
    status: booking.status,
    paymentStatus: booking.paymentStatus,
    windowOpen,
    // Cam 2026-10-27: after the tee time a booking can't be cancelled (performCancellation refuses).
    teedOff: Date.now() >= teeMs,
    // R-GOLF-008: what the manage page needs to word a cancel truthfully.
    lateFeeTiming: booking.lateFeeTimingAtBooking ?? null,
    hasCard: !!booking.stripeCustomerId && !!booking.stripePaymentMethodId,
    // A live no-show charge is kept by any cancel — the page must not call cancelling free.
    noShowKept: !!booking.noShowAt && !!(await liveNoShowCharge(booking.id)),
  });
}

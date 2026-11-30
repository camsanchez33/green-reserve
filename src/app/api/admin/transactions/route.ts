import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { centsToDollarsOr0 } from '@/lib/money';
import { resolveAdminSession, requireRole, SUPPORT_PLUS, areaGate } from '@/lib/admin-session';
import { roundChargedTotal, roundApplicationFeeCents } from '@/lib/shop';
import { ciContains } from '@/lib/like-exact';
import { startOfDayKey } from '@/lib/admin-day';
import { addDaysStr, DEFAULT_TZ, isValidTimezone } from '@/lib/course-time';

const PAGE_SIZE = 50;
// MP-10: two sources merged by date, each
// bounded to its newest `page × PAGE_SIZE` rows in the DB, search pushed into
// the WHERE instead of filtering the whole course history in memory.
const MAX_PAGE = 200;

/** Every whitespace-separated token must match at least one of the fields
 *  (so "john smith" still finds John Smith, as the old concatenated-string
 *  filter did). */
function tokenFilter<T>(search: string, fieldsFor: (token: string) => T[]): { AND: { OR: T[] }[] } | undefined {
  const tokens = search.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return undefined;
  return { AND: tokens.map(t => ({ OR: fieldsFor(t) })) };
}

export async function GET(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'money');
  if (noArea) return noArea;
  if (!requireRole(session, SUPPORT_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { searchParams } = req.nextUrl;
  const courseId = searchParams.get('courseId');
  if (!courseId) return NextResponse.json({ error: 'Missing courseId' }, { status: 400 });

  const page = Math.min(MAX_PAGE, Math.max(1, parseInt(searchParams.get('page') || '1') || 1));
  const fromStr = searchParams.get('from') || '';
  const toStr = searchParams.get('to') || '';
  const search = (searchParams.get('search') || '').trim();

  // The days picked are the course's own days (its timezone), as its tee sheet and the admin Bookings page read
  // them — not UTC days, which ended at 7pm Eastern. `to` runs to the course's midnight after it.
  const course = fromStr || toStr ? await prisma.course.findUnique({ where: { id: courseId }, select: { timezone: true } }) : null;
  const tz = course?.timezone && isValidTimezone(course.timezone) ? course.timezone : DEFAULT_TZ;
  const fromDate = fromStr ? startOfDayKey(fromStr, tz) ?? undefined : undefined;
  const toDate = toStr && startOfDayKey(toStr, tz) ? startOfDayKey(addDaysStr(toStr, 1), tz) ?? undefined : undefined;
  const dateFilter = {
    ...(fromDate ? { gte: fromDate } : {}),
    ...(toDate ? { lt: toDate } : {}),
  };
  const take = page * PAGE_SIZE;

  const bookingWhere: Prisma.BookingWhereInput = {
    courseId,
    ...(fromDate || toDate ? { createdAt: dateFilter } : {}),
    ...(tokenFilter<Prisma.BookingWhereInput>(search, t => [
      { golferName: ciContains(t) },
      { golferEmail: ciContains(t) },
    ]) ?? {}),
  };
  const paymentWhere: Prisma.CourseMembershipWhereInput = {
    courseId,
    paymentStatus: { in: ['paid', 'paid_offline'] },
    ...(fromDate || toDate ? { lastPaidAt: dateFilter } : {}),
    ...(tokenFilter<Prisma.CourseMembershipWhereInput>(search, t => [
      { inviteName: ciContains(t) },
      { inviteEmail: ciContains(t) },
      { golfer: { firstName: ciContains(t) } },
      { golfer: { lastName: ciContains(t) } },
      { golfer: { email: ciContains(t) } },
    ]) ?? {}),
  };

  const [bookings, memberPayments, nBookings, nPayments] = await Promise.all([
    prisma.booking.findMany({
      where: bookingWhere,
      select: {
        id: true, golferName: true, golferEmail: true, players: true,
        totalAmount: true, accessFeeTotal: true, cancellationFeeTotal: true, shopTotalCents: true, shopFeeCents: true, shopTaxCents: true, roundChargedCents: true,
        paymentStatus: true, status: true, createdAt: true,
        teeTime: { select: { date: true, time: true } },
      },
      // The merged list sorts on the play date, so bound by that, not by createdAt.
      orderBy: [{ teeTime: { date: 'desc' } }, { createdAt: 'desc' }],
      take,
    }),
    prisma.courseMembership.findMany({
      where: paymentWhere,
      select: {
        id: true, inviteName: true, inviteEmail: true, lastPaidAt: true,
        golfer: { select: { firstName: true, lastName: true, email: true } },
        tier: { select: { name: true, annualFeeCents: true } },
      },
      orderBy: [{ lastPaidAt: { sort: 'desc', nulls: 'last' } }],
      take,
    }),
    prisma.booking.count({ where: bookingWhere }),
    prisma.courseMembership.count({ where: paymentWhere }),
  ]);

  function bookingStatus(b: { status: string; paymentStatus: string; cancellationFeeTotal: number }) {
    if (b.status === 'cancelled') return b.cancellationFeeTotal > 0 ? 'fee_charged' : 'cancelled';
    // MP-6b: a refunded round is not "completed" money any more.
    if (b.paymentStatus === 'refunded') return 'refunded';
    if (b.status === 'completed') return 'completed';
    if (b.paymentStatus === 'manual') return 'manual';
    return 'card_saved';
  }

  const merged = [
    ...bookings.map(b => ({
      id: b.id,
      type: 'booking' as const,
      golferName: b.golferName,
      golferEmail: b.golferEmail,
      amount: b.cancellationFeeTotal > 0 && b.status === 'cancelled' ? b.cancellationFeeTotal / 100 : roundChargedTotal(b) / 100,
      platformFee: roundApplicationFeeCents(b) / 100,
      status: bookingStatus(b),
      date: b.teeTime.date,
      detail: b.cancellationFeeTotal > 0 && b.status === 'cancelled'
        ? `Late-cancel fee · ${b.teeTime.date} at ${b.teeTime.time}`
        : `${b.teeTime.date} at ${b.teeTime.time} · ${b.players}p`,
    })),
    ...memberPayments.map(p => {
      const name = p.golfer ? `${p.golfer.firstName} ${p.golfer.lastName}` : (p.inviteName || '—');
      const email = p.golfer?.email || p.inviteEmail || '';
      return {
        id: `pay_${p.id}`,
        type: 'membership_payment' as const,
        golferName: name,
        golferEmail: email,
        // MP-3 B2a: cents at rest; `amount` here is dollars (line 70 divides).
        amount: centsToDollarsOr0(p.tier?.annualFeeCents),
        platformFee: 0,
        status: 'paid',
        date: (p.lastPaidAt ?? new Date()).toISOString(),
        detail: p.tier?.name ? `Dues — ${p.tier.name}` : 'Membership dues',
      };
    }),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const total = nBookings + nPayments;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const items = merged.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return NextResponse.json({ items, total, page, pages });
}

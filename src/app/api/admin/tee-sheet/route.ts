import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { cartCharge, cartRuleOf } from '@/lib/cart-pricing';
import { resolveAdminSession, requireRole, MANAGER_PLUS, SUPPORT_PLUS, areaGate } from '@/lib/admin-session';
import { claimTeeTime, TeeTimeClaimError, LATE_ADD_MESSAGE } from '@/lib/claim-tee-time';
import { COMPLETED_BOOKING_STATUSES } from '@/lib/course-metrics';
import { setTeeTimeBlocked } from '@/lib/schedule-service';
import { closeFreeTime } from '@/lib/tee-time-close';
import { auditAdmin } from '@/lib/admin-audit';
import { DUPLICATE_BOOKING_MESSAGE } from '@/lib/counter-pay';

// GET /api/admin/tee-sheet?courseId=X&date=Y
export async function GET(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'courses');
  if (noArea) return noArea;
  // MP-2c: returns golferName/Email/Phone + totalAmount for any course; PATCH/POST here are already MANAGER_PLUS.
  if (!requireRole(session, SUPPORT_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const courseId = req.nextUrl.searchParams.get('courseId');
  const date = req.nextUrl.searchParams.get('date');
  if (!courseId || !date) return NextResponse.json({ error: 'Missing params' }, { status: 400 });

  const teeTimes = await prisma.teeTime.findMany({
    where: { courseId, date },
    orderBy: { time: 'asc' },
    include: {
      // L2: the product label rides along so the admin sheet can say which round a slot sells.
      product: { select: { label: true } },
      bookings: {
        // MP-5a: 'confirmed' only meant a booking vanished from the admin day
        // view the moment it was checked in — the sheet emptied as the day
        // succeeded, and the slot chips undercounted. A cancelled booking is
        // still excluded; those really have left the slot.
        where: { status: { in: COMPLETED_BOOKING_STATUSES } },
        select: { id: true, golferName: true, golferEmail: true, golferPhone: true, players: true, totalAmount: true, paymentStatus: true, createdAt: true },
      },
    },
  });

  return NextResponse.json(teeTimes);
}

// PATCH — block/unblock
export async function PATCH(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'courses');
  if (noArea) return noArea;
  if (!requireRole(session, MANAGER_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json();

  // Cam 2026-11-12: GreenReserve never cancels a golfer's booking (an admin cancel inside the window
  // charged the golfer's card). The course or the golfer cancels; nothing here does.
  if (body.action === 'block' || body.action === 'unblock') {
    // MP-5d: same service the operator dashboard's Block button calls.
    if (!body.teeTimeId) return NextResponse.json({ error: 'Missing teeTimeId' }, { status: 400 });
    const tt = await prisma.teeTime.findUnique({ where: { id: String(body.teeTimeId) }, select: { courseId: true } });
    if (!tt) return NextResponse.json({ error: 'Tee time not found' }, { status: 404 });
    if (body.action === 'block') {
      // TT-CLOSE (Cam 2026-11-12, Build): the same rule as the course dashboard — a time with a group booked on it
      // can't be closed; one Serializable check-and-write (lib/tee-time-close).
      const r = await closeFreeTime(tt.courseId, String(body.teeTimeId));
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    } else {
      const row = await setTeeTimeBlocked(body.teeTimeId, false);
      if (!row) return NextResponse.json({ error: 'Tee time not found' }, { status: 404 });
    }
    await auditAdmin(session, { action: body.action === 'block' ? 'tee_time_block' : 'tee_time_unblock', targetType: 'tee_time', targetId: String(body.teeTimeId), courseId: tt.courseId });
    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}

// POST — manually add a booking (admin tee-sheet)
export async function POST(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'courses');
  if (noArea) return noArea;
  if (!requireRole(session, MANAGER_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const { teeTimeId, golferName, golferEmail, golferPhone, players, allowDuplicate } = await req.json();
  if (!teeTimeId || !golferName || !golferEmail || !players) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
  }

  const teeTime = await prisma.teeTime.findUnique({ where: { id: teeTimeId }, include: { course: { select: { cartPricing: true } } } });
  if (!teeTime) return NextResponse.json({ error: 'Tee time not found' }, { status: 404 });

  // MP-3 B2c: rates are cents; the x100 is gone.
  const greenFeeTotal = teeTime.greenFeeCents * players;
  // CART-2: the course's cart rule (per player or per cart of two); marked as a cart so a later party change keeps it.
  const cart = cartCharge({ rule: cartRuleOf(teeTime.course.cartPricing), cart: teeTime.cartFeeCents > 0, players, unitCents: teeTime.cartFeeCents, perPlayerTotal: teeTime.cartFeeCents * players });
  const cartFeeTotal = cart.cartFeeTotal;
  const accessFeeTotal = 150 * players;
  const totalAmount = greenFeeTotal + cartFeeTotal + accessFeeTotal;

  try {
    const claimed = await claimTeeTime({
      teeTimeId,
      courseId: teeTime.courseId,
      golferName,
      golferEmail,
      golferPhone: golferPhone || '',
      players,
      appliedRate: 'standard',
      greenFeeTotal,
      cartFeeTotal, cartSelected: cartFeeTotal > 0, cartUnitCents: cart.cartUnitCents, cartRiders: cart.cartRiders,
      accessFeeTotal,
      totalAmount,
      paymentStatus: 'manual',
      status: 'confirmed',
      // The column's default, written out so the duplicate guard below can match an admin booking ('online').
      source: 'online',
    }, { type: 'admin', id: session.adminId }, {
      // DUP-GUARD-2 (Cam 2026-12-11): the same booking added seconds ago (same tee time, name, party) is refused,
      // as on the tee sheet (lib/claim-tee-time findCounterRepeat), unless admin chose "Add it anyway".
      refuseRepeat: allowDuplicate !== true,
    });
    await auditAdmin(session, { action: 'booking_add', targetType: 'booking', targetId: claimed.id, courseId: teeTime.courseId, after: { teeTimeId, golferName, players } });
    return NextResponse.json({ success: true, bookingId: claimed.id });
  } catch (err) {
    if (err instanceof TeeTimeClaimError) {
      if (err.code === 'NOT_FOUND') return NextResponse.json({ error: 'Tee time not found' }, { status: 404 });
      if (err.code === 'FULL' || err.code === 'CONFLICT') return NextResponse.json({ error: 'That time just filled up.' }, { status: 409 });
      if (err.code === 'SPOTS') return NextResponse.json({ error: `Only ${err.spotsLeft} spot${err.spotsLeft === 1 ? '' : 's'} left.` }, { status: 409 });
      if (err.code === 'BLOCKED') return NextResponse.json({ error: 'This tee time is blocked.' }, { status: 409 });
      if (err.code === 'PAST') return NextResponse.json({ error: LATE_ADD_MESSAGE }, { status: 409 });
      if (err.code === 'DUPLICATE') return NextResponse.json({ error: DUPLICATE_BOOKING_MESSAGE, code: 'duplicate_booking' }, { status: 409 });
    }
    console.error('Admin manual booking error:', err);
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 });
  }
}

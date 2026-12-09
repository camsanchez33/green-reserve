import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { requestApproval, isBookingAction } from '@/lib/counter-approval';
import { rateLimit, clientIp } from '@/lib/rate-limit';
import { securityEvent } from '@/lib/security-events';
import { COUNTER_DEVICE_COOKIE, COUNTER_SESSION_COOKIE, CLEAR_COOKIE } from '@/lib/counter-session';

// COUNTER-MODE part 4a: a manager's PIN approving ONE action for the counter session on this tablet (lib/counter-
// approval). The session must be a counter session that can't do the action itself; the PIN goes through the PIN pad's
// own counting and lockout on this tablet; no session is opened for the manager. Answers:
//   200 { approval, expiresAt, approvedBy }   the token to send once with the action (no-store)
//   401 { error: "That PIN isn’t right." }     any PIN that doesn't approve (counted as a wrong PIN)
//   429 { error, retry }                       the pad is locked, or too many tries from this address
//   410 { error, gone: true }                  this device no longer works (its cookies are cleared)
//   400 / 404 / 409 { error }                  the request itself (unknown action, not this course's sale or booking, not needed)
// Part 4b: also the tee sheet's cancel, no-show, undo no-show, round refund and late-fee give-back (`bookingId`,
// `waiveFee`, `amountCents`), at a counter that shows the tee sheet.
export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  // The PIN pad's own per-address limit, the same bucket: approvals and pad PINs share it.
  if (!(await rateLimit(`counter:pin:${clientIp(req)}`, 30, 60))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'course', detail: 'counter approval: too many tries from this address' });
    return NextResponse.json({ error: 'Too many tries. Wait a minute and try again.' }, { status: 429 });
  }
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!session.counter) return NextResponse.json({ error: 'A manager’s PIN is asked for only at a counter tablet.' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  // Part 4b: a tee-sheet action is asked from the tee sheet (See the tee sheet), a shop one from the Register (Sell).
  { const denied = requirePermission(session, isBookingAction(String(body?.action ?? '')) ? 'sheet.view' : 'shop.sell'); if (denied) return denied; }
  const now = new Date();
  const r = await requestApproval(req, session, req.cookies.get(COUNTER_DEVICE_COOKIE)?.value, body ?? {}, now);
  if (r.ok) return NextResponse.json({ approval: r.token, expiresAt: r.expiresAt.toISOString(), approvedBy: r.approvedBy }, { headers: NO_STORE });
  if (r.status === 410) {
    const res = NextResponse.json({ error: r.error, gone: true }, { status: 410 });
    res.cookies.set(COUNTER_DEVICE_COOKIE, '', CLEAR_COOKIE);
    res.cookies.set(COUNTER_SESSION_COOKIE, '', CLEAR_COOKIE);
    return res;
  }
  if (r.status === 429 && 'pin' in r && r.pin.reason === 'locked') {
    const moment = r.pin.until.getTime() - now.getTime() < 5_000;
    return NextResponse.json({ error: moment ? 'Try again.' : r.error, retry: moment }, { status: 429 });
  }
  return NextResponse.json({ error: r.error }, { status: r.status });
}

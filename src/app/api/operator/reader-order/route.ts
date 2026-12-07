import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';
import { readerSwitch } from '@/lib/reader-switch';
import { startReaderCheckout, confirmReaderCheckout } from '@/lib/reader-orders';

// READER-1 (Cam 2026-12-07): the owner buys the course's card reader from GreenReserve in setup
// (lib/reader-orders). Answers 404 to everything while READER_SALES_ON is off (lib/reader-switch), checked before
// the session, so nothing can be charged until Cam turns it on. The course is the session's, never the body's.
//
// POST { action: 'checkout', model, shipTo }  the OWNER only (a manager gets 403: it is the owner's card and the
//        owner's hardware). Answers { url }: Stripe's Checkout page on GreenReserve's own account. One open order
//        per course and one live Checkout per order; pressing twice never makes two.
// POST { action: 'confirm', sessionId }       the return from Checkout. Reads Stripe's own session for this course's
//        order and records it if Stripe says it was paid (the webhook does the same; whichever is first wins, and
//        the other writes nothing). A login that can open setup ('settings.edit') may ask; it moves no money.
// The page reads the order itself from GET /api/operator/setup (`reader`).

export const dynamic = 'force-dynamic';

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });

export async function POST(req: NextRequest) {
  if (!readerSwitch.salesOn()) return notFound();
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = requirePermission(session, 'settings.edit');
  if (denied) return denied;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

  if (body.action === 'checkout') {
    if (session.isStaff || !session.operatorId) return NextResponse.json({ error: 'Only the course owner can order the card reader.' }, { status: 403 });
    if (!(await rateLimit(`reader-order:${session.courseId}`, 12, 3600))) return NextResponse.json({ error: 'Too many tries. Wait a few minutes and try again.' }, { status: 429 });
    const r = await startReaderCheckout(session.courseId, { operatorId: session.operatorId, email: session.email }, { model: body.model, shipTo: body.shipTo });
    if (!r.ok) return r.status === 404 ? notFound() : NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ url: r.value.url });
  }

  if (body.action === 'confirm') {
    const r = await confirmReaderCheckout(session.courseId, body.sessionId);
    if (!r.ok) return r.status === 404 ? notFound() : NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ paid: r.value.paid });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}

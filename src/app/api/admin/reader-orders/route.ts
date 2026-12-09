import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireRole, areaGate, MANAGER_PLUS, type AdminSession } from '@/lib/admin-session';
import { auditAdmin } from '@/lib/admin-audit';
import { readerSwitch } from '@/lib/reader-switch';
import { adminReaderOrders, adminCourseReaderFacts, markReaderOrder, makeReaderLocation, requestReader, READER_MARKS, type ReaderMark } from '@/lib/reader-orders';
import { registerReader } from '@/lib/card-reader';

// READER-1 (Cam 2026-12-07), then READER-LEND (Cam 2026-12-08): admin's "Readers to order" (the course page's Setup
// tab and Pipeline). GreenReserve lends every course its reader free: it buys the reader from Stripe by hand
// (Stripe's hardware ordering API is preview only: Stripe Dashboard -> Terminal -> Shop), ships it to the course
// registered to the course's location, and owns it. Answers 404 to everything while READER_LEND_ON is off.
//
// Gate: manager or above, with the Courses area (the reader sits on the course's Setup tab).
// GET             every request GreenReserve still owes a reader on (requested, ordered, shipped), real courses only.
// GET ?courseId=  that course's requests (all of them), plus `facts` (lib/reader-orders adminCourseReaderFacts):
//                 whether admin may ask for a reader for it, its address, and the readers Mark registered can name.
// POST { action: 'ordered' | 'shipped' | 'registered' | 'cancelled' | 'returned', orderId, orderNumber?, readerId? }
//                 the next mark, once (lib/reader-orders markReaderOrder). 'registered' names a reader that Stripe
//                 shows on the course's location (one pre-registered before Mark shipped).
// POST { action: 'request', courseId, model, shipTo }  ask for a reader on the course's behalf (a course set up the
//                 old way has no setup page to ask from). One open request per course.
// POST { action: 'location', courseId }  make the course's Terminal location, to pre-register the reader to.
// POST { action: 'register', courseId, code, label? }  the reader's registration code, through the same
//                 registerReader Settings uses (lib/card-reader), on the course's own Stripe account.
// Every change is recorded in the admin audit log. Nothing here charges, refunds or cancels a payment: a loan has none.

export const dynamic = 'force-dynamic';

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });
const answer = (r: { ok: false; status: number; error: string }) => (r.status === 404 ? notFound() : NextResponse.json({ error: r.error }, { status: r.status }));

type Gate = { session: AdminSession } | { res: NextResponse };
async function gate(): Promise<Gate> {
  const session = await resolveAdminSession();
  if (!session) return { res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const noArea = areaGate(session, 'courses');
  if (noArea) return { res: noArea };
  if (!requireRole(session, MANAGER_PLUS)) return { res: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { session };
}

export async function GET(req: NextRequest) {
  if (!readerSwitch.lendOn()) return notFound();
  const g = await gate();
  if ('res' in g) return g.res;
  const courseId = req.nextUrl.searchParams.get('courseId') || undefined;
  if (!courseId) return NextResponse.json({ orders: await adminReaderOrders() });
  const facts = await adminCourseReaderFacts(courseId);
  if (!facts) return notFound();
  return NextResponse.json({ orders: await adminReaderOrders({ courseId }), facts });
}

export async function POST(req: NextRequest) {
  if (!readerSwitch.lendOn()) return notFound();
  const g = await gate();
  if ('res' in g) return g.res;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

  if ((READER_MARKS as readonly unknown[]).includes(body.action)) {
    if (typeof body.orderId !== 'string' || !body.orderId) return NextResponse.json({ error: 'Missing order' }, { status: 400 });
    const r = await markReaderOrder(g.session, body.orderId, body.action as ReaderMark, { orderNumber: body.orderNumber, readerId: body.readerId });
    if (!r.ok) return answer(r);
    return NextResponse.json({ status: r.value.status });
  }

  if (typeof body.courseId !== 'string' || !body.courseId) return NextResponse.json({ error: body.action === 'request' || body.action === 'location' || body.action === 'register' ? 'Missing course' : 'Unknown action' }, { status: 400 });
  const courseId = body.courseId;

  if (body.action === 'request') {
    const r = await requestReader(courseId, { kind: 'admin', admin: g.session }, { model: body.model, shipTo: body.shipTo });
    if (!r.ok) return answer(r);
    return NextResponse.json(r.value);
  }

  if (body.action === 'location') {
    const r = await makeReaderLocation(g.session, courseId);
    if (!r.ok) return answer(r);
    return NextResponse.json(r.value);
  }

  if (body.action === 'register') {
    const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true } });
    if (!course) return notFound();
    const r = await registerReader(course.id, { code: body.code, label: body.label });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    await auditAdmin(g.session, { action: 'reader_register', targetType: 'course', targetId: course.id, courseId: course.id, after: { readerId: r.value.id, label: r.value.label }, detail: `Card reader ${r.value.label} registered` });
    return NextResponse.json({ reader: { id: r.value.id, label: r.value.label, online: r.value.online } });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}

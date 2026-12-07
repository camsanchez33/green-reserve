import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireRole, areaGate, MANAGER_PLUS, type AdminSession } from '@/lib/admin-session';
import { auditAdmin } from '@/lib/admin-audit';
import { readerSwitch } from '@/lib/reader-switch';
import { adminReaderOrders, markReaderOrder } from '@/lib/reader-orders';
import { registerReader } from '@/lib/card-reader';

// READER-1 (Cam 2026-12-07): admin's "Readers to order" (the course page's Setup tab and Pipeline). A course paid
// GreenReserve for a card reader in setup; ordering is by hand for now (Stripe's hardware ordering API is preview
// only): Stripe Dashboard -> Terminal -> Shop, shipped to the course, registered to the course's location.
// Answers 404 to everything while READER_SALES_ON is off (lib/reader-switch).
//
// Gate: manager or above, with the Courses area (the reader is the course's hardware and sits on its Setup tab).
// GET             every order GreenReserve still owes a reader on (paid, ordered, shipped), real courses only.
// GET ?courseId=  that course's orders, the registered ones too (a test course shows on its own page).
// POST { action: 'ordered' | 'shipped', orderId, orderNumber? }  the next mark, once (lib/reader-orders markReaderOrder).
// POST { action: 'refunded', orderId }  "Mark refunded / cancelled": the sale was refunded in Stripe's Dashboard or
//                 called off. It closes the order and frees the course to order again. It moves no money itself.
// POST { action: 'register', courseId, code, label? }  the reader's registration code, through the same
//                 registerReader Settings uses (lib/card-reader): it registers the reader to the course's location
//                 on the course's own Stripe account. Nothing here charges, refunds or cancels anything.
// Every change is recorded in the admin audit log.

export const dynamic = 'force-dynamic';

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });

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
  if (!readerSwitch.salesOn()) return notFound();
  const g = await gate();
  if ('res' in g) return g.res;
  const courseId = req.nextUrl.searchParams.get('courseId') || undefined;
  return NextResponse.json({ orders: await adminReaderOrders({ courseId }) });
}

export async function POST(req: NextRequest) {
  if (!readerSwitch.salesOn()) return notFound();
  const g = await gate();
  if ('res' in g) return g.res;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

  if (body.action === 'ordered' || body.action === 'shipped' || body.action === 'refunded') {
    if (typeof body.orderId !== 'string' || !body.orderId) return NextResponse.json({ error: 'Missing order' }, { status: 400 });
    const r = await markReaderOrder(g.session, body.orderId, body.action, body.orderNumber);
    if (!r.ok) return r.status === 404 ? notFound() : NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ status: r.value.status });
  }

  if (body.action === 'register') {
    if (typeof body.courseId !== 'string' || !body.courseId) return NextResponse.json({ error: 'Missing course' }, { status: 400 });
    const course = await prisma.course.findUnique({ where: { id: body.courseId }, select: { id: true } });
    if (!course) return notFound();
    const r = await registerReader(course.id, { code: body.code, label: body.label });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    await auditAdmin(g.session, { action: 'reader_register', targetType: 'course', targetId: course.id, courseId: course.id, after: { readerId: r.value.id, label: r.value.label }, detail: `Card reader ${r.value.label} registered` });
    return NextResponse.json({ reader: { id: r.value.id, label: r.value.label, online: r.value.online } });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}

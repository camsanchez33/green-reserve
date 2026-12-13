// READER-1 (Cam 2026-12-07: "The reader is a big part of set up so it needs to be there"), then READER-LEND
// (Cam 2026-12-08): GreenReserve LENDS every course its card reader for free. Behind READER_LEND_ON
// (lib/reader-switch).
//
// No money. The owner picks a reader and where to send it and presses "Request my reader": that makes a
// ReaderOrder with status 'requested', and nothing else (no Stripe call, no charge, no ledger row). GreenReserve buys
// the reader from Stripe itself; that purchase is GreenReserve's own expense and is not recorded here (DECISIONS
// READER-LEND, the Finance question). For a course set up the old way (no setup frame) admin can ask for one on the
// course's behalf, audited.
//
// Never twice. A course has one open request at a time (ReaderOrder.openKey is unique). Pressing again while it is
// still 'requested' only changes the reader or the address; once ordered it is admin's to change.
//
// After the request the order is admin's to do by hand (Stripe's hardware ordering API is preview only): order it
// in Stripe's Dashboard shop, ship it to the course, registered to the course's Terminal location (admin makes the
// location from the list, lib/card-reader ensureTerminalLocation). requested -> ordered -> shipped are admin's marks,
// each audited; registered is set when the reader is registered with its code (lib/card-reader registerReader, the
// same code Settings uses), when a reader the course did not have when the order shipped appears on its location
// (never whatever reader happens to be there: readersAtShip), or by admin's audited Mark registered naming the
// reader (one pre-registered before Mark shipped). Admin's Cancel request closes one that has not shipped; Mark
// returned closes the loan when a course leaves and sends the reader back. Each frees the course's open slot.
import { prisma } from './prisma';
import { readerSwitch } from './reader-switch';
import { REAL_COURSE } from './real-courses';
import { auditAdmin } from './admin-audit';
import type { AdminSession } from './admin-session';
import { ensureTerminalLocation, listReaders, type ReaderView } from './card-reader';
import {
  READERS, OPEN_ORDER_STATUSES, isReaderModel, parseShipTo, shipToLine,
  type ReaderModel, type ReaderOrderStatus, type ReaderStepView, type ShipTo,
} from './reader-catalog';

type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string };
const fail = (status: number, error: string) => ({ ok: false as const, status, error });
const log = (ev: string, d: Record<string, unknown>) => console.error(JSON.stringify({ ev, ...d }));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isUnique = (e: unknown) => (e as { code?: string } | null)?.code === 'P2002';

const BUSY = 'Your request changed at the same moment. Refresh and try again.';
const LOCKED = 'Your reader is already ordered. To change it or where it goes, write to GreenReserve.';
const NEED_STRIPE = 'Connect Stripe on Get paid first. Your reader is set up on your own Stripe account.';
/** Every status the app writes now (READER-1's sale statuses are never shown). */
const KNOWN: readonly ReaderOrderStatus[] = ['requested', 'ordered', 'shipped', 'registered', 'cancelled', 'returned'];
const isKnown = (s: string): s is ReaderOrderStatus => (KNOWN as readonly string[]).includes(s);
const modelName = (m: string) => READERS[m as ReaderModel]?.name ?? 'Card reader';

type OrderRow = NonNullable<Awaited<ReturnType<typeof prisma.readerOrder.findUnique>>>;
const shipOf = (o: Pick<OrderRow, 'shipName' | 'shipLine1' | 'shipLine2' | 'shipCity' | 'shipState' | 'shipZip'>): ShipTo =>
  ({ name: o.shipName, line1: o.shipLine1, line2: o.shipLine2, city: o.shipCity, state: o.shipState, zip: o.shipZip });
const shipData = (s: ShipTo) => ({ shipName: s.name, shipLine1: s.line1, shipLine2: s.line2, shipCity: s.city, shipState: s.state, shipZip: s.zip });

export type ReaderRequester = { kind: 'owner'; operatorId: string } | { kind: 'admin'; admin: Pick<AdminSession, 'adminId' | 'name'> };

/**
 * "Request my reader" (the owner, from setup) or admin's request for a course: one open request per course. Nothing
 * is charged and Stripe is not called. While the request is still 'requested', asking again changes the reader and
 * the address; after that it is refused. The owner's route checks the login; here the course must be this owner's.
 * An admin request is audited.
 */
export async function requestReader(courseId: string, by: ReaderRequester, input: { model: unknown; shipTo: unknown }, now = new Date()): Promise<Result<{ id: string; status: 'requested'; changed: boolean }>> {
  if (!readerSwitch.lendOn()) return fail(404, 'Not found');
  if (!isReaderModel(input.model)) return fail(400, 'Pick a reader first.');
  const ship = parseShipTo(input.shipTo);
  if (!ship.ok) return fail(400, ship.error);
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { operatorId: true, stripeAccountId: true, stripeAccountActive: true } });
  if (!course) return by.kind === 'owner' ? fail(403, 'Forbidden') : fail(404, 'Not found');
  if (by.kind === 'owner' && course.operatorId !== by.operatorId) return fail(403, 'Forbidden');
  // The reader is registered to the course's own Stripe account, so it must have one.
  if (!course.stripeAccountId || !course.stripeAccountActive) return fail(409, NEED_STRIPE);
  const model = input.model;
  const audit = (id: string, before: unknown, changed: boolean) => by.kind === 'admin'
    ? auditAdmin(by.admin, {
        action: 'reader_order_requested', targetType: 'reader_order', targetId: id, courseId,
        before, after: { status: 'requested', model, shipTo: shipToLine(ship.value) },
        detail: `${modelName(model)} ${changed ? 'request changed' : 'requested'} for the course, to ${shipToLine(ship.value)}`,
      })
    : Promise.resolve();

  const open = await prisma.readerOrder.findUnique({ where: { openKey: courseId } });
  if (open) {
    if (open.status !== 'requested') return fail(409, LOCKED);
    const r = await prisma.readerOrder.updateMany({ where: { id: open.id, status: 'requested' }, data: { model, ...shipData(ship.value) } });
    if (r.count !== 1) return fail(409, LOCKED);
    await audit(open.id, { status: open.status, model: open.model, shipTo: shipToLine(shipOf(open)) }, true);
    return { ok: true, value: { id: open.id, status: 'requested', changed: true } };
  }
  let order: OrderRow;
  try {
    order = await prisma.readerOrder.create({ data: {
      courseId, openKey: courseId, model, status: 'requested', priceCents: 0, createdAt: now,
      orderedById: by.kind === 'owner' ? by.operatorId : `admin:${by.admin.adminId}`, ...shipData(ship.value),
    } });
  } catch (e) {
    if (isUnique(e)) return fail(409, BUSY);
    throw e;
  }
  await audit(order.id, null, false);
  return { ok: true, value: { id: order.id, status: 'requested', changed: false } };
}

/**
 * A reader was registered with its code just now (lib/card-reader registerReader), so after the order shipped: the
 * course's shipped order is done, unless that reader is already another order's. Never throws.
 */
export async function noteReaderRegistered(courseId: string, readerId: string, now = new Date()): Promise<void> {
  try {
    if (!readerId || (await prisma.readerOrder.count({ where: { courseId, readerId } })) > 0) return;
    await prisma.readerOrder.updateMany({ where: { openKey: courseId, status: 'shipped' }, data: { status: 'registered', registeredAt: now, readerId, openKey: null } });
  } catch (e) {
    log('reader_order.registered.fail', { courseId, error: errText(e) });
  }
}

/** Pure: Go live's reader facts from what the course row holds (lib/course-golive). Every course, v2 or not;
 *  undefined (no row, no gate) while READER_REQUIRED is off and for a test course. */
export function readerGate(c: { isTest: boolean; readerOnlineAt: Date | null; readerOrders: { status: string }[] }): { ready: boolean; order: 'none' | 'waiting' | 'shipped' } | undefined {
  if (!readerSwitch.required() || c.isTest) return undefined;
  const open = c.readerOrders.find(o => (OPEN_ORDER_STATUSES as readonly string[]).includes(o.status));
  return { ready: !!c.readerOnlineAt, order: !open ? 'none' : open.status === 'shipped' ? 'shipped' : 'waiting' };
}

/**
 * Ask Stripe for the course's readers so Course.readerOnlineAt is current (listReaders stamps it), and close a
 * shipped order whose reader is now on the course's location. For goLive() and the owner's page. Never throws;
 * a Stripe error leaves what was last known.
 */
export async function refreshReaderOnline(courseId: string): Promise<{ hasReader: boolean; online: boolean } | null> {
  try {
    const r = await listReaders(courseId, { quick: true });
    if (!r.ok) return null;
    await closeShippedOrder(courseId, r.value.map(x => x.id));
    return { hasReader: r.value.length > 0, online: r.value.some(x => x.online) };
  } catch (e) {
    log('reader_order.refresh.fail', { courseId, error: errText(e) });
    return null;
  }
}

/**
 * A reader sent already registered needs no code. A shipped order closes on a reader that is on the course's
 * location now, was NOT there when the order was marked shipped (readersAtShip) and is not another order's reader.
 * When what the course had at shipping is not known, nothing is guessed: a code registration or admin's Mark
 * registered closes it.
 */
async function closeShippedOrder(courseId: string, readerIds: string[]): Promise<void> {
  if (!readerIds.length) return;
  const open = await prisma.readerOrder.findUnique({ where: { openKey: courseId }, select: { status: true, readersAtShip: true } });
  if (open?.status !== 'shipped' || !Array.isArray(open.readersAtShip)) return;
  const before = new Set(open.readersAtShip.map(String));
  const linked = await linkedReaderIds(courseId);
  const fresh = readerIds.find(id => !before.has(id) && !linked.has(id));
  if (fresh) await noteReaderRegistered(courseId, fresh);
}

/** Readers already tied to one of the course's orders (a reader is one order's, never two). */
const linkedReaderIds = async (courseId: string) =>
  new Set((await prisma.readerOrder.findMany({ where: { courseId, readerId: { not: '' } }, select: { readerId: true } })).map(o => o.readerId));

/** The owner's "Your card reader" page, or null while READER_LEND_ON is off (the page does not exist). */
export async function readerStepView(courseId: string): Promise<ReaderStepView | null> {
  if (!readerSwitch.lendOn()) return null;
  const read = () => Promise.all([
    prisma.course.findUnique({ where: { id: courseId }, select: { isTest: true, name: true, address: true, city: true, state: true, zipCode: true, stripeAccountId: true, stripeAccountActive: true, terminalLocationId: true, readerOnlineAt: true } }),
    prisma.readerOrder.findFirst({ where: { courseId, status: { in: ['requested', 'ordered', 'shipped', 'registered'] } }, orderBy: { createdAt: 'desc' } }),
  ]);
  let [course, order] = await read();
  if (!course) return null;
  const stripeReady = !!course.stripeAccountId && course.stripeAccountActive;
  // Stripe is asked only while the answer can change something: a location with no reader seen online yet, or a
  // reader on its way. Once one has been online the stamp stands (Settings and the register keep it current).
  let hasReader = !!course.readerOnlineAt;
  if (stripeReady && course.terminalLocationId && (!course.readerOnlineAt || order?.status === 'shipped')) {
    const now = await refreshReaderOnline(courseId);
    if (now) { hasReader = now.hasReader; [course, order] = await read(); if (!course) return null; }
  }
  const o = order && isReaderModel(order.model) && isKnown(order.status) ? order : null;
  return {
    required: readerSwitch.required() && !course.isTest,
    ready: !!course.readerOnlineAt,
    hasReader,
    passed: !!o || hasReader,
    stripeReady,
    order: o ? { id: o.id, model: o.model as ReaderModel, status: o.status as ReaderOrderStatus, shipTo: shipOf(o), requestedAt: o.createdAt.toISOString(), shippedAt: o.shippedAt?.toISOString() ?? null } : null,
    defaultShipTo: { name: course.name, line1: course.address, line2: '', city: course.city, state: course.state, zip: course.zipCode },
  };
}

// ---- Admin: Readers to order ----

export type AdminReaderOrder = {
  id: string; courseId: string; courseName: string; isTest: boolean;
  model: ReaderModel; modelName: string; status: ReaderOrderStatus;
  shipTo: string;
  /** Asked for by admin on the course's behalf (an old-setup course), not by the owner. */
  byAdmin: boolean;
  requestedAt: string; orderedAt: string | null; shippedAt: string | null; registeredAt: string | null;
  cancelledAt: string | null; returnedAt: string | null;
  stripeOrderNumber: string; readerId: string;
  /** The course's Terminal location to register the reader to ("" = none yet: admin makes it from the list). */
  locationId: string;
  /** The course's Stripe account, to find it in the Dashboard. */
  stripeAccountId: string;
};

/**
 * Requests GreenReserve still owes a reader on (requested, ordered, shipped), oldest first; with `courseId`, that
 * course's whole history (registered, cancelled and returned too). Platform-wide a test course is left out
 * (TEST-2); on its own page it shows.
 */
export async function adminReaderOrders(opts: { courseId?: string } = {}): Promise<AdminReaderOrder[]> {
  const rows = await prisma.readerOrder.findMany({
    where: opts.courseId
      ? { courseId: opts.courseId, status: { in: [...KNOWN] } }
      : { status: { in: [...OPEN_ORDER_STATUSES] }, course: { ...REAL_COURSE } },
    orderBy: { createdAt: 'asc' }, take: 200,
    include: { course: { select: { name: true, isTest: true, terminalLocationId: true, stripeAccountId: true } } },
  });
  return rows.filter(r => isReaderModel(r.model) && isKnown(r.status)).map(r => ({
    id: r.id, courseId: r.courseId, courseName: r.course.name, isTest: r.course.isTest,
    model: r.model as ReaderModel, modelName: READERS[r.model as ReaderModel].name, status: r.status as ReaderOrderStatus,
    shipTo: shipToLine(shipOf(r)), byAdmin: r.orderedById.startsWith('admin:'),
    requestedAt: r.createdAt.toISOString(), orderedAt: r.orderedAt?.toISOString() ?? null, shippedAt: r.shippedAt?.toISOString() ?? null, registeredAt: r.registeredAt?.toISOString() ?? null,
    cancelledAt: r.cancelledAt?.toISOString() ?? null, returnedAt: r.returnedAt?.toISOString() ?? null,
    stripeOrderNumber: r.stripeOrderNumber, readerId: r.readerId, locationId: r.course.terminalLocationId, stripeAccountId: r.course.stripeAccountId,
  }));
}

/**
 * What admin's course page needs besides the list: whether admin may ask for a reader for this course (no open
 * request, Stripe connected), the course's own address to start from, and, while a request is ordered or shipped,
 * the readers on the course's location (from Stripe) that no order holds yet, for Mark registered.
 */
export async function adminCourseReaderFacts(courseId: string): Promise<{ canRequest: boolean; defaultShipTo: ShipTo; candidates: Pick<ReaderView, 'id' | 'label' | 'serial' | 'online'>[] | null } | null> {
  const [course, open] = await Promise.all([
    prisma.course.findUnique({ where: { id: courseId }, select: { name: true, address: true, city: true, state: true, zipCode: true, stripeAccountId: true, stripeAccountActive: true } }),
    prisma.readerOrder.findUnique({ where: { openKey: courseId }, select: { status: true } }),
  ]);
  if (!course) return null;
  let candidates: Pick<ReaderView, 'id' | 'label' | 'serial' | 'online'>[] | null = null;
  if (open && (open.status === 'ordered' || open.status === 'shipped')) {
    const r = await listReaders(courseId, { quick: true }).catch(() => null);
    if (r?.ok) {
      const linked = await linkedReaderIds(courseId);
      candidates = r.value.filter(x => !linked.has(x.id)).map(x => ({ id: x.id, label: x.label, serial: x.serial, online: x.online }));
    }
  }
  return {
    canRequest: !open && !!course.stripeAccountId && course.stripeAccountActive,
    defaultShipTo: { name: course.name, line1: course.address, line2: '', city: course.city, state: course.state, zip: course.zipCode },
    candidates,
  };
}

/** Readers requested and not ordered yet, real courses only: the daily digest's line (lib/admin-digest). */
export async function readersRequestedNotOrdered(now = new Date()): Promise<{ course: string; model: string; days: number; href: string }[]> {
  const rows = await prisma.readerOrder.findMany({
    where: { status: 'requested', course: { ...REAL_COURSE } }, orderBy: { createdAt: 'asc' }, take: 100,
    select: { courseId: true, model: true, createdAt: true, course: { select: { name: true } } },
  });
  return rows.map(r => ({
    course: r.course.name, model: modelName(r.model),
    days: Math.max(0, Math.floor((now.getTime() - r.createdAt.getTime()) / 86_400_000)),
    href: `/admin/courses/${encodeURIComponent(r.courseId)}?tab=setup`,
  }));
}

export type ReaderMark = 'ordered' | 'shipped' | 'registered' | 'cancelled' | 'returned';
export const READER_MARKS: readonly ReaderMark[] = ['ordered', 'shipped', 'registered', 'cancelled', 'returned'];
/** Which statuses each mark may move from. */
const FROM: Record<ReaderMark, readonly ReaderOrderStatus[]> = {
  ordered: ['requested'],
  shipped: ['requested', 'ordered'],
  // A reader pre-registered to the course's location before Mark shipped can't close the order by itself (it is in
  // readersAtShip), so admin names it here.
  registered: ['ordered', 'shipped'],
  // Called off before it shipped (a shipped reader comes back: Mark returned).
  cancelled: ['requested', 'ordered'],
  // The course left GreenReserve and sent the reader back (on its way back, or after it was registered).
  returned: ['shipped', 'registered'],
};
const NOT_FROM: Record<string, string> = {
  requested: 'This reader isn’t ordered yet.', ordered: 'This reader hasn’t shipped yet.', shipped: 'This reader has already shipped.',
  registered: 'This reader is already registered.', cancelled: 'This request was cancelled.', returned: 'This reader was returned.',
};

/**
 * Admin marks a request: ordered (with Stripe's order number if they have it), shipped, registered (naming the
 * reader, which Stripe must show on the course's location and no other order may hold), cancelled or returned. One
 * conditional write, so two presses are one change; each change is audited. Nothing is charged, refunded or moved:
 * there is no money in a loan. Shipped also notes which readers the course already has, so only a reader that
 * appears later closes the order by itself. Registered, cancelled and returned free the course's open slot.
 */
export async function markReaderOrder(admin: Pick<AdminSession, 'adminId' | 'name'>, orderId: string, to: ReaderMark, opts: { orderNumber?: unknown; readerId?: unknown } = {}, now = new Date()): Promise<Result<{ status: ReaderOrderStatus }>> {
  const order = await prisma.readerOrder.findUnique({ where: { id: orderId }, select: { id: true, courseId: true, status: true, stripeOrderNumber: true, model: true, readerId: true } });
  if (!order) return fail(404, 'Not found');
  const from = FROM[to];
  if (!(from as readonly string[]).includes(order.status)) return fail(409, order.status === to ? `Already marked ${to}.` : NOT_FROM[order.status] ?? 'This request can’t be marked that way.');
  const number = typeof opts.orderNumber === 'string' ? opts.orderNumber.trim().slice(0, 60) : '';

  let readerId = '';
  if (to === 'registered') {
    readerId = typeof opts.readerId === 'string' ? opts.readerId.trim() : '';
    if (!/^tmr_[A-Za-z0-9_]+$/.test(readerId)) return fail(400, 'Pick the reader that arrived.');
    const listed = await listReaders(order.courseId);
    if (!listed.ok) return fail(502, 'Stripe didn’t answer. Try again.');
    if (!listed.value.some(r => r.id === readerId)) return fail(409, 'That reader isn’t on this course’s Stripe location.');
    if ((await linkedReaderIds(order.courseId)).has(readerId)) return fail(409, 'That reader already belongs to another request.');
  }
  let atShip: string[] | null = null;
  if (to === 'shipped') { const had = await listReaders(order.courseId).catch(() => null); atShip = had?.ok ? had.value.map(x => x.id) : null; }

  const data =
    to === 'ordered' ? { status: 'ordered', orderedAt: now, ...(number ? { stripeOrderNumber: number } : {}) }
    : to === 'shipped' ? { status: 'shipped', shippedAt: now, ...(atShip ? { readersAtShip: atShip } : {}), ...(number ? { stripeOrderNumber: number } : {}) }
    : to === 'registered' ? { status: 'registered', registeredAt: now, readerId, openKey: null }
    : to === 'cancelled' ? { status: 'cancelled', cancelledAt: now, openKey: null }
    : { status: 'returned', returnedAt: now, openKey: null };
  const r = await prisma.readerOrder.updateMany({ where: { id: orderId, status: { in: [...from] } }, data });
  if (r.count !== 1) return fail(409, 'This request changed at the same moment. Refresh and try again.');
  await auditAdmin(admin, {
    action: `reader_order_${to}`, targetType: 'reader_order', targetId: orderId, courseId: order.courseId,
    before: { status: order.status, stripeOrderNumber: order.stripeOrderNumber, readerId: order.readerId },
    after: { status: to, stripeOrderNumber: number || order.stripeOrderNumber, readerId: readerId || order.readerId },
    detail: `${modelName(order.model)} marked ${to}${number ? ` (order ${number})` : ''}${readerId ? ` (reader ${readerId})` : ''}`,
  });
  return { ok: true, value: { status: to } };
}

/**
 * Admin makes the course's Terminal location (on the course's own Stripe account), so a reader ordered for it can be
 * pre-registered there. Audited when it is made; "" when it can't be yet (Stripe not connected, no city/state/ZIP).
 */
export async function makeReaderLocation(admin: Pick<AdminSession, 'adminId' | 'name'>, courseId: string): Promise<Result<{ locationId: string }>> {
  const before = await prisma.course.findUnique({ where: { id: courseId }, select: { terminalLocationId: true } });
  if (!before) return fail(404, 'Not found');
  if (before.terminalLocationId) return { ok: true, value: { locationId: before.terminalLocationId } };
  const locationId = await ensureTerminalLocation(courseId);
  if (!locationId) return fail(409, 'Stripe can’t make the location yet: the course needs Stripe connected and its city, state and ZIP.');
  await auditAdmin(admin, { action: 'reader_location', targetType: 'course', targetId: courseId, courseId, before: { terminalLocationId: '' }, after: { terminalLocationId: locationId }, detail: `Card reader location ${locationId} made on the course’s Stripe account` });
  return { ok: true, value: { locationId } };
}

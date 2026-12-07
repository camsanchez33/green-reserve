// READER-1 (Cam 2026-12-07: "The reader is a big part of set up so it needs to be there"): a course buys its
// card reader from GreenReserve near the end of setup. Behind READER_SALES_ON (lib/reader-switch).
//
// The money. GreenReserve is the seller, so this is the one payment a COURSE makes to GreenReserve: a Stripe
// Checkout Session on GreenReserve's own account (no stripeAccount, no application fee: that fee is for golfer
// payments on the course's account). Sales tax is Stripe Tax's line only while READER_TAX_ON is on. The payment
// is confirmed by Stripe, never by the browser: the platform webhook (checkout.session.completed) and the owner's
// return from Checkout both land in settleReaderSession, which reads Stripe's own session, claims the order once
// (pending -> paid) and writes the ledger with recordMove (what 'hardware', GreenReserve's account; the
// PaymentIntent id is unique, so the two can never record it twice).
//
// Never twice. A course has one open order at a time (ReaderOrder.openKey is unique). Each order has one Checkout
// Session, made with the idempotency key reader-order-<order id>. Pressing pay again reuses that session, or, when
// the reader or address changed, first asks Stripe to expire it and goes on only when Stripe says it is expired
// (an expired session can never be paid); a session Stripe says is paid is settled instead.
//
// After the payment the order is admin's to do by hand (Stripe's hardware ordering API is preview only): order it
// in Stripe's Dashboard shop, ship it to the course, registered to the course's Terminal location (made here once
// the order is paid, lib/card-reader ensureTerminalLocation). paid -> ordered -> shipped are admin's marks, each
// audited; registered is set when the reader is registered with its code (lib/card-reader registerReader, the
// same code Settings uses) or when a reader the course did not have when the order shipped appears on its location
// (never whatever reader happens to be there: readersAtShip). An order that is refunded or called off is closed by
// admin's mark or by Stripe's charge.refunded, which frees the course's open slot.
//
// The payment is confirmed by the platform webhook, so the pay button refuses until STRIPE_PLATFORM_WEBHOOK_SECRET
// is set. And a pending order is never called unpaid on our word: the owner's page reads its Checkout Session from
// Stripe (syncPending) and settles it, closes it, or says it is still being checked.
import Stripe from 'stripe';
import { prisma } from './prisma';
import { stripe } from './stripe';
import { recordMove, HARDWARE } from './money-ledger';
import { readerSwitch } from './reader-switch';
import { REAL_COURSE } from './real-courses';
import { auditAdmin } from './admin-audit';
import type { AdminSession } from './admin-session';
import { ensureTerminalLocation, listReaders, QUICK } from './card-reader';
import {
  READERS, READER_SAY, OWED_ORDER_STATUSES, isReaderModel, parseShipTo, shipToLine,
  type ReaderModel, type ReaderOrderStatus, type ReaderStepView, type ShipTo,
} from './reader-catalog';

type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string };
const fail = (status: number, error: string) => ({ ok: false as const, status, error });
const log = (ev: string, d: Record<string, unknown>) => console.error(JSON.stringify({ ev, ...d }));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isUnique = (e: unknown) => (e as { code?: string } | null)?.code === 'P2002';

export const READER_ORDER_KIND = 'reader_order';
/** How long a page view leaves a pending order with no Checkout Session alone (a pay press may still be saving it). */
export const PENDING_GRACE_MS = 2 * 60_000;
const ALREADY = 'Your reader is already paid for. Nothing more was charged.';
const BUSY = 'Your order changed at the same moment. Refresh and try again.';
const STRIPE_DOWN = 'Stripe didn’t answer. Nothing was charged. Try again.';

type OrderRow = NonNullable<Awaited<ReturnType<typeof prisma.readerOrder.findUnique>>>;
const shipOf = (o: Pick<OrderRow, 'shipName' | 'shipLine1' | 'shipLine2' | 'shipCity' | 'shipState' | 'shipZip'>): ShipTo =>
  ({ name: o.shipName, line1: o.shipLine1, line2: o.shipLine2, city: o.shipCity, state: o.shipState, zip: o.shipZip });
const sameShip = (a: ShipTo, b: ShipTo) => (Object.keys(a) as (keyof ShipTo)[]).every(k => a[k] === b[k]);
const piOf = (s: Stripe.Checkout.Session) => (typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? '');
const sessionPaid = (s: Stripe.Checkout.Session) => s.payment_status === 'paid' || (s.status === 'complete' && s.payment_status !== 'unpaid');

/** A pending order's Checkout was never paid and can no longer be: free the course's open slot. */
const cancelPending = (id: string, now = new Date()) =>
  prisma.readerOrder.updateMany({ where: { id, status: 'pending' }, data: { status: 'cancelled', openKey: null, cancelledAt: now } });

/**
 * Stripe says this Checkout Session was paid: claim its order once and write the ledger. Called by the platform
 * webhook and by the owner's return; safe to call any number of times. The course comes from the ORDER row, never
 * from the session's metadata alone (the two must agree). Always runs, whatever READER_SALES_ON says now: the
 * money has moved.
 */
export async function settleReaderSession(session: Stripe.Checkout.Session, now = new Date()): Promise<{ settled: boolean; orderId?: string }> {
  if (session.metadata?.kind !== READER_ORDER_KIND) return { settled: false };
  if (!sessionPaid(session)) return { settled: false };
  const orderId = session.metadata.orderId || session.client_reference_id || '';
  const order = orderId ? await prisma.readerOrder.findUnique({ where: { id: orderId } }) : null;
  if (!order || order.courseId !== session.metadata.courseId || (order.checkoutSessionId && order.checkoutSessionId !== session.id)) {
    // Money GreenReserve can't place: loud, for a person to look at in Stripe. Never guessed onto a course.
    log('reader_order.settle.no_order', { sessionId: session.id, orderId });
    return { settled: false };
  }
  const pi = piOf(session);
  const amountCents = session.amount_total ?? order.priceCents;
  const taxCents = Math.max(0, session.total_details?.amount_tax ?? 0);
  const paid = { status: 'paid', paidAt: now, amountCents, taxCents, paymentIntentId: pi || null, checkoutSessionId: session.id };

  let first = (await prisma.readerOrder.updateMany({ where: { id: order.id, status: 'pending' }, data: paid })).count === 1;
  if (!first && order.status === 'cancelled') {
    // Paid after we closed it (Stripe should never allow it: we close only an expired session). Keep the money's
    // order: open again if the course has no other open order, else paid beside it. Loud either way.
    log('reader_order.settle.paid_after_cancel', { orderId: order.id, courseId: order.courseId });
    try {
      first = (await prisma.readerOrder.updateMany({ where: { id: order.id, status: 'cancelled' }, data: { ...paid, openKey: order.courseId, cancelledAt: null } })).count === 1;
    } catch (e) {
      if (!isUnique(e)) throw e;
      first = (await prisma.readerOrder.updateMany({ where: { id: order.id, status: 'cancelled' }, data: { ...paid, cancelledAt: null } })).count === 1;
    }
  }
  // LEDGER-1: the PaymentIntent id is unique, so the webhook and the owner's return write one row between them.
  await recordMove({
    courseId: order.courseId, what: HARDWARE, direction: 'in', method: 'card', account: 'platform',
    amountCents, stripeId: pi || session.id, actor: 'system', at: now,
    note: `${READERS[order.model as ReaderModel]?.name ?? 'Card reader'}, paid to GreenReserve${taxCents ? ` (includes ${(taxCents / 100).toFixed(2)} sales tax)` : ''}`,
  });
  // The reader is sent already registered to the course's location: make it now, so admin has its id.
  if (first) await ensureTerminalLocation(order.courseId);
  return { settled: true, orderId: order.id };
}

/** Stripe says this Checkout Session expired unpaid (webhook): its pending order is closed. */
export async function expireReaderSession(session: Stripe.Checkout.Session): Promise<void> {
  if (session.metadata?.kind !== READER_ORDER_KIND || sessionPaid(session)) return;
  await prisma.readerOrder.updateMany({ where: { checkoutSessionId: session.id, status: 'pending' }, data: { status: 'cancelled', openKey: null, cancelledAt: new Date() } });
}

/**
 * What Stripe says of a pending order's Checkout Session, acted on: 'paid' (settled here), 'closed' (expired at
 * Stripe, or never handed out: cancelled here), 'open' (still payable, not paid), or 'unknown' (Stripe could not be
 * read: nobody may say it was or was not charged).
 */
async function syncPending(open: Pick<OrderRow, 'id' | 'checkoutSessionId' | 'createdAt'>, opts: { view?: boolean } = {}): Promise<{ state: 'paid' | 'closed' | 'unknown' } | { state: 'open'; session: Stripe.Checkout.Session }> {
  // No session id: Checkout was never handed to the browser (the id is saved before the link is returned). A page
  // view leaves such an order alone for PENDING_GRACE_MS: a pay press may be between making the order and saving
  // its session, and reading the page must not pull the order from under it.
  if (!open.checkoutSessionId) {
    if (opts.view && Date.now() - open.createdAt.getTime() < PENDING_GRACE_MS) return { state: 'unknown' };
    await cancelPending(open.id);
    return { state: 'closed' };
  }
  let s: Stripe.Checkout.Session;
  // One quick try, no retry: a timeout is 'unknown' (the page says the payment is being checked).
  try { s = await stripe.checkout.sessions.retrieve(open.checkoutSessionId, {}, QUICK); } catch (e) { log('reader_order.session.read_fail', { orderId: open.id, error: errText(e) }); return { state: 'unknown' }; }
  if (sessionPaid(s)) return (await settleReaderSession(s)).settled ? { state: 'paid' } : { state: 'unknown' };
  if (s.status === 'open') return { state: 'open', session: s };
  if (s.status !== 'expired') return { state: 'unknown' };
  await cancelPending(open.id);
  return { state: 'closed' };
}

/**
 * What to do with the course's pending order before a new Checkout: 'paid' (Stripe says it was paid: settled),
 * a url (the same reader and address: carry on with the same session), 'closed' (expired at Stripe and cancelled
 * here), or 'unknown' (Stripe could not say: nothing new may be started).
 */
async function closeOrReusePending(open: OrderRow, want: { model: ReaderModel; shipTo: ShipTo }): Promise<'paid' | 'closed' | 'unknown' | { url: string }> {
  const read = async () => stripe.checkout.sessions.retrieve(open.checkoutSessionId!);
  const now = await syncPending(open);
  if (now.state !== 'open') return now.state;
  let s = now.session;
  if (s.url && open.model === want.model && sameShip(shipOf(open), want.shipTo)) return { url: s.url };
  try {
    s = await stripe.checkout.sessions.expire(open.checkoutSessionId!);
  } catch {
    // Expire refuses a session that just completed: ask again what it is.
    try { s = await read(); } catch (e) { log('reader_order.session.read_fail', { orderId: open.id, error: errText(e) }); return 'unknown'; }
  }
  if (sessionPaid(s)) { await settleReaderSession(s); return 'paid'; }
  if (s.status !== 'expired') return 'unknown';
  await cancelPending(open.id);
  return 'closed';
}

/**
 * The owner's pay button: the Checkout link for this course's reader. Owner only (the route checks the login;
 * here the course must be this owner's). Never makes a second open order or a second live session.
 */
export async function startReaderCheckout(courseId: string, owner: { operatorId: string; email: string }, input: { model: unknown; shipTo: unknown }): Promise<Result<{ url: string }>> {
  if (!readerSwitch.salesOn()) return fail(404, 'Not found');
  if (!isReaderModel(input.model)) return fail(400, 'Pick a reader first.');
  const ship = parseShipTo(input.shipTo);
  if (!ship.ok) return fail(400, ship.error);
  const base = (process.env.NEXT_PUBLIC_URL || '').replace(/\/+$/, '');
  if (!base) return fail(500, 'Server misconfigured: NEXT_PUBLIC_URL is not set.');
  // The payment is confirmed by the platform webhook: without its signing secret nothing may be sold.
  if (!process.env.STRIPE_PLATFORM_WEBHOOK_SECRET) { log('reader_order.checkout.no_platform_webhook', { courseId }); return fail(503, READER_SAY.notOpen); }
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { name: true, operatorId: true, stripeAccountId: true, stripeAccountActive: true } });
  if (!course || course.operatorId !== owner.operatorId) return fail(403, 'Forbidden');
  if (!course.stripeAccountId || !course.stripeAccountActive) return fail(409, 'Connect Stripe on Get paid first. Your reader is set up on your own Stripe account.');
  const model = input.model;
  const info = READERS[model];

  const open = await prisma.readerOrder.findUnique({ where: { openKey: courseId } });
  if (open) {
    if (open.status !== 'pending') return fail(409, ALREADY);
    const was = await closeOrReusePending(open, { model, shipTo: ship.value });
    if (was === 'paid') return fail(409, ALREADY);
    if (was === 'unknown') return fail(502, STRIPE_DOWN);
    if (was !== 'closed') return { ok: true, value: was };
  }

  let order: OrderRow;
  try {
    order = await prisma.readerOrder.create({ data: {
      courseId, openKey: courseId, model, status: 'pending', priceCents: info.priceCents, orderedById: owner.operatorId,
      shipName: ship.value.name, shipLine1: ship.value.line1, shipLine2: ship.value.line2, shipCity: ship.value.city, shipState: ship.value.state, shipZip: ship.value.zip,
    } });
  } catch (e) {
    if (isUnique(e)) return fail(409, BUSY);
    throw e;
  }

  const taxOn = readerSwitch.taxOn();
  const metadata = { kind: READER_ORDER_KIND, orderId: order.id, courseId, model };
  const address = { line1: ship.value.line1, line2: ship.value.line2 || undefined, city: ship.value.city, state: ship.value.state, postal_code: ship.value.zip, country: 'US' };
  let session: Stripe.Checkout.Session;
  try {
    // Tax is worked out for where the reader is shipped: Stripe Tax reads the customer's shipping address.
    const customer = taxOn
      ? (await stripe.customers.create({ email: owner.email || undefined, name: ship.value.name, address, shipping: { name: ship.value.name, address }, metadata }, { idempotencyKey: `reader-order-${order.id}-customer` })).id
      : undefined;
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      client_reference_id: order.id,
      ...(customer ? { customer } : { customer_email: owner.email || undefined }),
      line_items: [{ quantity: 1, price_data: {
        currency: 'usd', unit_amount: info.priceCents,
        product_data: { name: info.name, description: `Card reader for ${course.name.slice(0, 80)}. Shipped to ${shipToLine(ship.value)}.`.slice(0, 500) },
        ...(taxOn ? { tax_behavior: 'exclusive' as const } : {}),
      } }],
      ...(taxOn ? { automatic_tax: { enabled: true } } : {}),
      metadata,
      payment_intent_data: { metadata, description: `${info.name} for ${course.name}`.slice(0, 200) },
      success_url: `${base}/dashboard/setup?step=reader&paid={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/dashboard/setup?step=reader&paid=cancelled`,
    }, { idempotencyKey: `reader-order-${order.id}` });
  } catch (e) {
    log('reader_order.checkout.fail', { orderId: order.id, courseId, error: errText(e) });
    await cancelPending(order.id); // no session was handed out, so nothing can be paid
    return fail(502, STRIPE_DOWN);
  }
  if (!session.url) { await stripe.checkout.sessions.expire(session.id).catch(() => {}); await cancelPending(order.id); return fail(502, STRIPE_DOWN); }
  try {
    const saved = await prisma.readerOrder.updateMany({ where: { id: order.id, status: 'pending' }, data: { checkoutSessionId: session.id } });
    if (saved.count !== 1) throw new Error('order no longer pending');
  } catch (e) {
    // The link is never returned without its id saved: close the session so it can't be paid.
    log('reader_order.checkout.save_fail', { orderId: order.id, courseId, error: errText(e) });
    await stripe.checkout.sessions.expire(session.id).catch(() => {});
    await cancelPending(order.id);
    return fail(502, STRIPE_DOWN);
  }
  return { ok: true, value: { url: session.url } };
}

/** The owner came back from Checkout with ?paid=<session id>: read Stripe's session for THIS course's order and settle it. */
export async function confirmReaderCheckout(courseId: string, sessionId: unknown): Promise<Result<{ paid: boolean }>> {
  if (typeof sessionId !== 'string' || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return fail(400, 'Unknown payment.');
  const order = await prisma.readerOrder.findFirst({ where: { courseId, checkoutSessionId: sessionId }, select: { id: true, status: true } });
  if (!order) return fail(404, 'Not found');
  if (order.status !== 'pending') return { ok: true, value: { paid: order.status !== 'cancelled' } };
  try {
    const s = await stripe.checkout.sessions.retrieve(sessionId);
    const r = await settleReaderSession(s);
    return { ok: true, value: { paid: r.settled } };
  } catch (e) {
    log('reader_order.confirm.fail', { orderId: order.id, error: errText(e) });
    return fail(502, 'Stripe didn’t answer. If you paid, it will show here in a minute.');
  }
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

/** Pure: Go live's reader facts from what the course row holds (lib/course-golive setupProgressFor). */
export function readerGate(c: { isTest: boolean; readerOnlineAt: Date | null; readerOrders: { status: string }[] }): { ready: boolean; order: 'none' | 'waiting' | 'shipped' } | undefined {
  if (!readerSwitch.required() || c.isTest) return undefined;
  const open = c.readerOrders.find(o => (OWED_ORDER_STATUSES as readonly string[]).includes(o.status));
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
 * When what the course had at shipping is not known, nothing is guessed: only a code registration closes it.
 */
async function closeShippedOrder(courseId: string, readerIds: string[]): Promise<void> {
  if (!readerIds.length) return;
  const open = await prisma.readerOrder.findUnique({ where: { openKey: courseId }, select: { status: true, readersAtShip: true } });
  if (open?.status !== 'shipped' || !Array.isArray(open.readersAtShip)) return;
  const before = new Set(open.readersAtShip.map(String));
  const linked = new Set((await prisma.readerOrder.findMany({ where: { courseId, readerId: { not: '' } }, select: { readerId: true } })).map(o => o.readerId));
  const fresh = readerIds.find(id => !before.has(id) && !linked.has(id));
  if (fresh) await noteReaderRegistered(courseId, fresh);
}

/** The owner's "Your card reader" page, or null while READER_SALES_ON is off (the page does not exist). */
export async function readerStepView(courseId: string): Promise<ReaderStepView | null> {
  if (!readerSwitch.salesOn()) return null;
  const read = () => Promise.all([
    prisma.course.findUnique({ where: { id: courseId }, select: { isTest: true, name: true, address: true, city: true, state: true, zipCode: true, stripeAccountId: true, stripeAccountActive: true, terminalLocationId: true, readerOnlineAt: true } }),
    prisma.readerOrder.findFirst({ where: { courseId, status: { notIn: ['cancelled', 'refunded'] } }, orderBy: { createdAt: 'desc' } }),
  ]);
  let [course, order] = await read();
  if (!course) return null;
  // A pending order is what Stripe says it is, never what we assume: paid is settled, expired is closed.
  let unsure = false;
  if (order?.status === 'pending') {
    const now = await syncPending(order, { view: true });
    unsure = now.state === 'unknown';
    if (now.state === 'paid' || now.state === 'closed') { [course, order] = await read(); if (!course) return null; }
  }
  const stripeReady = !!course.stripeAccountId && course.stripeAccountActive;
  // Stripe is asked only while the answer can change something: a location with no reader seen online yet, or a
  // reader on its way. Once one has been online the stamp stands (Settings and the register keep it current).
  let hasReader = !!course.readerOnlineAt;
  if (stripeReady && course.terminalLocationId && (!course.readerOnlineAt || order?.status === 'shipped')) {
    const now = await refreshReaderOnline(courseId);
    if (now) { hasReader = now.hasReader; [course, order] = await read(); if (!course) return null; }
  }
  const o = order && isReaderModel(order.model) ? order : null;
  const paidFor = !!o && o.status !== 'pending';
  return {
    required: readerSwitch.required() && !course.isTest,
    ready: !!course.readerOnlineAt,
    hasReader,
    passed: paidFor || hasReader,
    stripeReady,
    order: o ? { id: o.id, model: o.model as ReaderModel, status: o.status as ReaderOrderStatus, ...(unsure ? { unsure: true } : {}), amountCents: o.amountCents, taxCents: o.taxCents, shipTo: shipOf(o), paidAt: o.paidAt?.toISOString() ?? null, shippedAt: o.shippedAt?.toISOString() ?? null } : null,
    defaultShipTo: { name: course.name, line1: course.address, line2: '', city: course.city, state: course.state, zip: course.zipCode },
    taxOn: readerSwitch.taxOn(),
  };
}

// ---- Admin: Readers to order ----

export type AdminReaderOrder = {
  id: string; courseId: string; courseName: string; isTest: boolean;
  model: ReaderModel; modelName: string; status: ReaderOrderStatus;
  amountCents: number; taxCents: number; shipTo: string;
  paidAt: string | null; orderedAt: string | null; shippedAt: string | null; registeredAt: string | null;
  stripeOrderNumber: string;
  /** The course's Terminal location to register the reader to ("" = none yet: Stripe needs the course's city, state and ZIP). */
  locationId: string;
  /** The course's Stripe account, to find it in the Dashboard. */
  stripeAccountId: string;
};

/**
 * Orders GreenReserve owes a reader on (paid, ordered, shipped), oldest paid first; with `courseId`, that course's
 * orders, the registered ones too. Platform-wide a test course is left out (TEST-2); on its own page it shows.
 */
export async function adminReaderOrders(opts: { courseId?: string } = {}): Promise<AdminReaderOrder[]> {
  const rows = await prisma.readerOrder.findMany({
    where: opts.courseId
      ? { courseId: opts.courseId, status: { in: [...OWED_ORDER_STATUSES, 'registered', 'refunded'] } }
      : { status: { in: [...OWED_ORDER_STATUSES] }, course: { ...REAL_COURSE } },
    orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }], take: 200,
    include: { course: { select: { name: true, isTest: true, terminalLocationId: true, stripeAccountId: true } } },
  });
  return rows.filter(r => isReaderModel(r.model)).map(r => ({
    id: r.id, courseId: r.courseId, courseName: r.course.name, isTest: r.course.isTest,
    model: r.model as ReaderModel, modelName: READERS[r.model as ReaderModel].name, status: r.status as ReaderOrderStatus,
    amountCents: r.amountCents, taxCents: r.taxCents, shipTo: shipToLine(shipOf(r)),
    paidAt: r.paidAt?.toISOString() ?? null, orderedAt: r.orderedAt?.toISOString() ?? null, shippedAt: r.shippedAt?.toISOString() ?? null, registeredAt: r.registeredAt?.toISOString() ?? null,
    stripeOrderNumber: r.stripeOrderNumber, locationId: r.course.terminalLocationId, stripeAccountId: r.course.stripeAccountId,
  }));
}

/** Readers paid for and not ordered yet, real courses only: the daily digest's line (lib/admin-digest). */
export async function readersPaidNotOrdered(now = new Date()): Promise<{ course: string; model: string; days: number; href: string }[]> {
  const rows = await prisma.readerOrder.findMany({
    where: { status: 'paid', course: { ...REAL_COURSE } }, orderBy: { paidAt: 'asc' }, take: 100,
    select: { courseId: true, model: true, paidAt: true, course: { select: { name: true } } },
  });
  return rows.map(r => ({
    course: r.course.name, model: READERS[r.model as ReaderModel]?.name ?? 'Card reader',
    days: Math.max(0, Math.floor((now.getTime() - (r.paidAt ?? now).getTime()) / 86_400_000)),
    href: `/admin/courses/${encodeURIComponent(r.courseId)}?tab=setup`,
  }));
}

/**
 * Admin marks an order ordered (from paid, with Stripe's order number if they have it), shipped (from paid or
 * ordered) or refunded (from paid, ordered or shipped: the sale was refunded in Stripe or called off; the course's
 * open slot is freed so it can order again). One conditional write, so two presses are one change; each change is
 * audited. No money moves here: a refund itself is made in Stripe's Dashboard, on GreenReserve's own account.
 * Shipped also notes which readers the course already has, so only a reader that appears later closes the order.
 */
export async function markReaderOrder(admin: Pick<AdminSession, 'adminId' | 'name'>, orderId: string, to: 'ordered' | 'shipped' | 'refunded', orderNumber?: unknown, now = new Date()): Promise<Result<{ status: ReaderOrderStatus }>> {
  const order = await prisma.readerOrder.findUnique({ where: { id: orderId }, select: { id: true, courseId: true, status: true, stripeOrderNumber: true, model: true } });
  if (!order) return fail(404, 'Not found');
  const from = to === 'ordered' ? ['paid'] : to === 'shipped' ? ['paid', 'ordered'] : ['paid', 'ordered', 'shipped'];
  const number = typeof orderNumber === 'string' ? orderNumber.trim().slice(0, 60) : '';
  let atShip: string[] | null = null;
  if (to === 'shipped') { const had = await listReaders(order.courseId).catch(() => null); atShip = had?.ok ? had.value.map(x => x.id) : null; }
  const r = await prisma.readerOrder.updateMany({
    where: { id: orderId, status: { in: from } },
    data: to === 'ordered' ? { status: 'ordered', orderedAt: now, ...(number ? { stripeOrderNumber: number } : {}) }
      : to === 'shipped' ? { status: 'shipped', shippedAt: now, ...(atShip ? { readersAtShip: atShip } : {}), ...(number ? { stripeOrderNumber: number } : {}) }
      : { status: 'refunded', cancelledAt: now, openKey: null },
  });
  if (r.count !== 1) {
    return fail(409, order.status === to ? `Already marked ${to}.` : order.status === 'registered' ? 'This reader is already registered.' : order.status === 'refunded' ? 'This order was refunded.' : order.status === 'shipped' ? 'This reader has already shipped.' : 'This order isn’t paid.');
  }
  await auditAdmin(admin, {
    action: `reader_order_${to}`, targetType: 'reader_order', targetId: orderId, courseId: order.courseId,
    before: { status: order.status, stripeOrderNumber: order.stripeOrderNumber }, after: { status: to, stripeOrderNumber: number || order.stripeOrderNumber },
    detail: `${READERS[order.model as ReaderModel]?.name ?? 'Card reader'} marked ${to}${number ? ` (order ${number})` : ''}`,
  });
  return { ok: true, value: { status: to } };
}

/**
 * Stripe says the reader's charge was refunded in full (the platform webhook's charge.refunded): the order is
 * closed and the course's open slot freed. The money's way back is the ledger's own mirror row (mirrorMove).
 * A registered order stays registered (the course has the reader). Never throws.
 */
export async function closeRefundedReaderOrder(paymentIntentId: string, now = new Date()): Promise<boolean> {
  if (!paymentIntentId) return false;
  try {
    const r = await prisma.readerOrder.updateMany({ where: { paymentIntentId, status: { in: [...OWED_ORDER_STATUSES] } }, data: { status: 'refunded', cancelledAt: now, openKey: null } });
    if (r.count) log('reader_order.refunded_in_stripe', { paymentIntentId });
    return r.count === 1;
  } catch (e) {
    log('reader_order.refund_close.fail', { paymentIntentId, error: errText(e) });
    return false;
  }
}

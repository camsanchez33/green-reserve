// READER-1 (Cam 2026-12-07): the card reader step, through the real route handlers.
//  1. Switches off (as shipped): the owner and admin routes answer 404 before any session; the setup API has no
//     reader page; Go live has no reader row; the frame's pages are unchanged; the digest has no reader section.
//  2. Access to pay: signed out 401; a login without settings.edit 403; a manager 403 (the owner's alone); another
//     course's owner pays only for their own course.
//  3. The payment: a Checkout Session on GreenReserve's own account (no stripeAccount, no application fee, no tax
//     line unless READER_TAX_ON), keyed per order; pressing again reuses it; a changed order expires the old session
//     first; one open order per course; a session Stripe says is paid is settled, never paid again.
//  4. The platform webhook confirms it (signed with the platform secret), idempotently, and writes the ledger with
//     recordMove (what 'hardware', GreenReserve's account) once; a connected account's event is ignored; the owner's
//     return settles it when the webhook has not; the fee totals and the course's own ledger leave the row out.
//  5. Tenant isolation: course B can't confirm, see or pay for course A's order.
//  6. Admin: manager or above with the Courses area only; the list (test courses left out platform-wide); mark
//     ordered / shipped once each, audited; the registration code goes through lib/card-reader on the course's own
//     Stripe account and closes the order.
//  7. Go live: no gate while READER_REQUIRED is off; on, "Card reader set up" blocks askToGoLive and goLive until a
//     registered reader has been online (asked of Stripe in the gate); a test course is never held; the row says why.
//  8. The daily digest's line, and the launch wipe's table list.
// Real database; Stripe and Resend are stubbed. Run: npx tsx scripts/reader-order-db-test.ts
import { NextRequest } from 'next/server';

let jar: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
nextHeaders.cookies = async () => ({
  get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined),
  getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })),
  has: (n: string) => n in jar,
  set: () => {},
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };
const sent: { to: string; subject: string }[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: { to: string; subject: string }) => { sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };

process.env.NEXT_PUBLIC_URL = 'https://greenreserve.test';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_reader_connect';
process.env.STRIPE_PLATFORM_WEBHOOK_SECRET = 'whsec_test_reader_platform';

import { prisma } from '../src/lib/prisma';
import { stripe } from '../src/lib/stripe';
import { signToken, signStaffToken } from '../src/lib/auth';
import { signAdminToken } from '../src/lib/admin-session';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { readerSwitch, READER_SALES_ON, READER_REQUIRED, READER_TAX_ON } from '../src/lib/reader-switch';
import { READERS } from '../src/lib/reader-catalog';
import { READER_ROW_LABEL, READER_ROW_WAIT, READER_ROW_ORDER, READER_ROW_OFFLINE } from '../src/lib/setup-steps';
import { currentVersion } from '../src/lib/agreements';
import { ALL_KEYS } from '../src/lib/staff-permissions';
import { goLive } from '../src/lib/course-golive';
import { sendSetupReminder, nextReminderPreview } from '../src/lib/setup-remind';
import { platformFeesCents, OURS } from '../src/lib/platform-fees';
import { ledgerRowsRange } from '../src/lib/ledger-view';
import { buildDailyDigest } from '../src/lib/admin-digest';
import { adminDailyDigestEmail, type DailyDigest } from '../src/lib/email-staff';
import { WIPED_TABLES, KEPT_TABLES } from '../src/lib/data-reset';
import { FRAME_PAGES, framePages, nextPage, prevPage, startPage, pageDone, pagePassed, pageOpen, firstOpenPage, lockReason, type FrameView } from '../src/components/dashboard/setup/setup-pages';
import { GET as setupGET, POST as setupPOST } from '../src/app/api/operator/setup/route';
import { POST as orderPOST } from '../src/app/api/operator/reader-order/route';
import { GET as adminGET, POST as adminPOST } from '../src/app/api/admin/reader-orders/route';
import { POST as webhookPOST } from '../src/app/api/stripe/webhook/route';
import { GET as readersGET, POST as readersPOST } from '../src/app/api/operator/card-readers/route';

const TAG = 'readerordertest';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const jpost = (url: string, body: unknown) => new NextRequest(url, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const order = (b: unknown) => orderPOST(jpost('http://localhost/api/operator/reader-order', b));
const aGet = (q = '') => adminGET(new NextRequest(`http://localhost/api/admin/reader-orders${q}`));
const aPost = (b: unknown) => adminPOST(jpost('http://localhost/api/admin/reader-orders', b));
const sGet = async () => (await setupGET()).json();
const hook = (evt: Record<string, unknown>, secret = process.env.STRIPE_PLATFORM_WEBHOOK_SECRET as string) => {
  const payload = JSON.stringify(evt);
  const sig = stripe.webhooks.generateTestHeaderString({ payload, secret });
  return webhookPOST(new NextRequest('http://localhost/api/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': sig } }));
};

// ---- Stripe, stubbed ----
type Sess = { id: string; url: string | null; status: 'open' | 'complete' | 'expired'; payment_status: 'paid' | 'unpaid'; payment_intent: string | null; amount_total: number; total_details: { amount_tax: number }; metadata: Record<string, string>; client_reference_id: string };
const sessions = new Map<string, Sess>();
const created: { params: Record<string, unknown>; opts: Record<string, unknown> | undefined }[] = [];
const customers: { params: Record<string, unknown>; opts: Record<string, unknown> | undefined }[] = [];
let expireCalls = 0, expireFails = false, retrieveFails = false, n = 0, taxCents = 0;
let readers: { id: string; label: string; status: string; device_type: string; serial_number: string; location: string }[] = [];
const readerCreates: { params: Record<string, unknown>; opts: Record<string, unknown> | undefined }[] = [];
const locationCreates: { opts: Record<string, unknown> | undefined }[] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const s = stripe as unknown as Record<string, any>;
s.checkout.sessions.create = async (params: Record<string, unknown>, opts?: Record<string, unknown>) => {
  created.push({ params, opts });
  const id = `cs_test_${TAG}_${++n}`;
  const price = ((params.line_items as { price_data: { unit_amount: number } }[])[0]).price_data.unit_amount;
  const se: Sess = { id, url: `https://checkout.stripe.test/${id}`, status: 'open', payment_status: 'unpaid', payment_intent: null, amount_total: price + taxCents, total_details: { amount_tax: taxCents }, metadata: params.metadata as Record<string, string>, client_reference_id: params.client_reference_id as string };
  sessions.set(id, se);
  return se;
};
const seen: { retrieve?: Record<string, unknown>; list?: Record<string, unknown> } = {};
/** What the stubs were last called with (read through a function: the stubs set it, so TypeScript can't narrow it). */
const got = (k: 'retrieve' | 'list'): Record<string, unknown> | undefined => seen[k];
s.checkout.sessions.retrieve = async (id: string, _p?: unknown, o?: Record<string, unknown>) => { seen.retrieve = o; if (retrieveFails) throw new Error('stripe down'); const se = sessions.get(id); if (!se) throw new Error('no such session'); return se; };
s.checkout.sessions.expire = async (id: string) => {
  expireCalls++;
  if (expireFails) throw new Error('stripe down');
  const se = sessions.get(id)!;
  if (se.status !== 'open') throw new Error('only open sessions can be expired');
  se.status = 'expired'; se.url = null;
  return se;
};
s.customers.create = async (params: Record<string, unknown>, opts?: Record<string, unknown>) => { customers.push({ params, opts }); return { id: `cus_${TAG}_${customers.length}` }; };
s.accounts.retrieve = async () => ({ details_submitted: true, charges_enabled: true, payouts_enabled: true, capabilities: { card_payments: 'active' } });
s.terminal.locations.create = async (_p: unknown, opts?: Record<string, unknown>) => { locationCreates.push({ opts }); return { id: `tml_${TAG}_${String(opts?.stripeAccount).slice(-1)}` }; };
s.terminal.readers.list = async (_p: unknown, o?: Record<string, unknown>) => { seen.list = o; return { data: readers }; };
s.terminal.readers.create = async (params: Record<string, unknown>, opts?: Record<string, unknown>) => {
  readerCreates.push({ params, opts });
  const r = { id: `tmr_${TAG}${readerCreates.length}`, label: String(params.label), status: 'online', device_type: 'stripe_s700', serial_number: 'S7-1', location: String(params.location) };
  readers = [...readers, r];
  return r;
};
const pay = (id: string) => { const se = sessions.get(id)!; se.status = 'complete'; se.payment_status = 'paid'; se.payment_intent = `pi_${id}`; return se; };
const refundedEvt = (pi: string, amount: number, refundId: string) => ({ id: `evt_${refundId}`, object: 'event', type: 'charge.refunded', data: { object: { id: `ch_${pi}`, object: 'charge', payment_intent: pi, amount, amount_refunded: amount, refunded: true, refunds: { data: [{ id: refundId, amount, status: 'succeeded', reason: 'requested_by_customer', metadata: {} }] } } } });
const completed = (se: Sess, account?: string) => ({ id: `evt_${se.id}_${Math.random()}`, object: 'event', type: 'checkout.session.completed', ...(account ? { account } : {}), data: { object: se } });

const EMPTY_DIGEST: DailyDigest = { date: '2031-03-10', summary: '', problems: [], calls: [], replies: [], stuck: [], stuckDays: 7, ready: [], needs: [],
  fees: { day: '2031-03-09', rounds: 0, cents: 0, byCourse: [] }, money: { daysIn: 10, volume: 0, volumeLastMonth: 0, fees: 0, feesLastMonth: 0, net: 0, netLastMonth: 0 }, pipeline: [] };
const SCHEDULE = { tierName: 'standard', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '07:00', endTime: '17:00', intervalMinutes: 10, greenFeeWeekdayCents: 4000, greenFeeWeekendCents: 5000 };
const SHIP = { name: 'Pine Hollow Pro Shop', line1: '12 Fairway Dr', line2: '', city: 'Troy', state: 'ny', zip: '12180' };

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.adminAuditLog.deleteMany({ where: { OR: [{ courseId: { in: ids } }, { actorName: { startsWith: TAG } }] } });
  await prisma.adminAlert.deleteMany({ where: { key: { startsWith: 'daily-digest:2031' } } }).catch(() => {});
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'reader-order:' } } }).catch(() => {});
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.readerOrder.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseSettingChange.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  await cleanup();
  setupV2Switch.isOn = () => true;
  const now = new Date();
  const mkCourse = async (key: string, extra: Record<string, unknown> = {}) => {
    const op = await prisma.courseOperator.create({ data: { name: `Owner ${key}`, email: MAIL(key), password: 'x' } });
    const c = await prisma.course.create({ data: {
      name: `${TAG} ${key}`, slug: `${TAG}-${key}`, operatorId: op.id, address: '1 Club Rd', city: 'Albany', state: 'NY', zipCode: '12203',
      stripeAccountId: `acct_${TAG}_${key}`, stripeAccountActive: true,
      setup: { create: { basicsDoneAt: now, ratesDoneAt: now, cancelDoneAt: now, lookDoneAt: now, extrasDoneAt: now, hasMemberships: false, runsEvents: false } }, ...extra,
    } });
    await prisma.teeTimeSchedule.create({ data: { ...SCHEDULE, courseId: c.id } });
    await prisma.agreementAcceptance.create({ data: { courseId: c.id, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: 'Jo', signerTitle: 'Owner', signerEmail: MAIL('sig') } });
    return { op, c };
  };
  const A = await mkCourse('a');
  const B = await mkCourse('b');
  const T = await mkCourse('t', { isTest: true });
  const manager = await prisma.courseStaff.create({ data: { courseId: A.c.id, email: MAIL('mgr'), password: 'x', name: 'Mo Manager', preset: 'manager', permissions: ALL_KEYS.filter(k => k !== 'money.refund_rounds'), permissionsSetAt: now } });
  const starter = await prisma.courseStaff.create({ data: { courseId: A.c.id, email: MAIL('starter'), password: 'x', name: 'Sam Starter', preset: 'starter', permissions: ['sheet.view', 'sheet.checkin'], permissionsSetAt: now } });
  const asOwner = async (x: { op: { id: string; email: string } }) => { jar = { gr_operator: await signToken({ operatorId: x.op.id, email: x.op.email, sv: 0 }) }; };
  const asStaff = async (st: { id: string; courseId: string; email: string }) => { jar = { gr_operator: await signStaffToken({ staffId: st.id, courseId: st.courseId, email: st.email, sv: 0 }) }; };
  const mkAdmin = (role: string, areas: string[]) => prisma.adminUser.create({ data: { name: `${TAG} ${role} ${areas.join('')}`, email: MAIL(`admin-${role}-${areas.join('') || 'none'}`), passwordHash: 'x', role, active: true, areas, areasSetAt: now } });
  const [adminMgr, adminNoArea, adminSupport] = [await mkAdmin('manager', ['courses']), await mkAdmin('manager', ['pipeline']), await mkAdmin('support', ['courses'])];
  const asAdmin = async (a: { id: string; email: string; name: string; role: string }) => { jar = { admin_session: await signAdminToken({ adminId: a.id, email: a.email, name: a.name, role: a.role, mfa: true, sv: 0 }) }; };
  const orders = (courseId: string) => prisma.readerOrder.findMany({ where: { courseId }, orderBy: { createdAt: 'asc' } });
  const moves = (courseId: string) => prisma.moneyMove.findMany({ where: { courseId } });
  const glRow = (v: { progress: { goLive: { key: string; line: string; note?: string; ready: boolean }[] } }) => v.progress.goLive.find(r => r.key === 'reader');
  const step = (v: { progress: { steps: { key: string; state: string }[] } }, k: string) => v.progress.steps.find(x => x.key === k)?.state;

  // ---------- 1. Switches off, as shipped ----------
  ok('the three switches ship off', READER_SALES_ON === false && READER_REQUIRED === false && READER_TAX_ON === false);
  jar = {};
  ok('off: the owner route is a 404 before any session', (await order({ action: 'checkout', model: 's700', shipTo: SHIP })).status === 404 && (await order({ action: 'confirm', sessionId: 'cs_x' })).status === 404);
  ok('off: the admin route is a 404 before any session', (await aGet()).status === 404 && (await aPost({ action: 'ordered', orderId: 'x' })).status === 404);
  await asOwner(A);
  ok('off: a signed-in owner gets 404 too, and nothing reaches Stripe', (await order({ action: 'checkout', model: 's700', shipTo: SHIP })).status === 404 && created.length === 0 && (await orders(A.c.id)).length === 0);
  const off = await sGet();
  ok('off: the setup API has no reader page and Go live no reader row', off.reader === null && !glRow(off) && off.progress.canGoLive === true, off.progress.goLive);
  ok('off: the frame has its pages as before (no "Your card reader")', framePages(false) === FRAME_PAGES && !FRAME_PAGES.some(p => p.id === 'reader') && nextPage('devices') === 'live' && startPage(off as FrameView, 'reader') !== 'reader');
  ok('off: the daily digest has no reader section', (await buildDailyDigest(now)).readers === undefined && !adminDailyDigestEmail(EMPTY_DIGEST).text.includes('Card readers'));

  // ---------- 2. Access to pay ----------
  readerSwitch.salesOn = () => true;
  jar = {};
  ok('signed out → 401', (await order({ action: 'checkout', model: 's700', shipTo: SHIP })).status === 401);
  await asStaff(starter);
  ok('a login without settings.edit → 403', (await order({ action: 'checkout', model: 's700', shipTo: SHIP })).status === 403 && (await order({ action: 'confirm', sessionId: 'cs_x' })).status === 403);
  await asStaff(manager);
  const mgr = await order({ action: 'checkout', model: 's700', shipTo: SHIP });
  ok('a manager → 403: only the owner orders the reader', mgr.status === 403 && (await mgr.json()).error === 'Only the course owner can order the card reader.' && created.length === 0);
  await asOwner(A);
  ok('an unknown reader (the M2) → 400', (await order({ action: 'checkout', model: 'm2', shipTo: SHIP })).status === 400);
  const badShip = await order({ action: 'checkout', model: 's700', shipTo: { ...SHIP, zip: 'abc' } });
  ok('an address we can’t ship to → 400 with the reason, nothing made', badShip.status === 400 && (await badShip.json()).error === 'Add a 5-digit ZIP code.' && created.length === 0 && (await orders(A.c.id)).length === 0);
  await prisma.course.update({ where: { id: A.c.id }, data: { stripeAccountActive: false } });
  const noStripe = await order({ action: 'checkout', model: 's700', shipTo: SHIP });
  ok('without Stripe connected → 409, nothing made', noStripe.status === 409 && created.length === 0 && (await orders(A.c.id)).length === 0);
  await prisma.course.update({ where: { id: A.c.id }, data: { stripeAccountActive: true } });

  // ---------- 3. The payment ----------
  const on = await sGet();
  ok('on: the setup API returns the reader page, shipping to the course’s address by default', on.reader && on.reader.order === null && on.reader.passed === false && on.reader.required === false && on.reader.stripeReady === true && on.reader.taxOn === false
    && JSON.stringify(on.reader.defaultShipTo) === JSON.stringify({ name: `${TAG} a`, line1: '1 Club Rd', line2: '', city: 'Albany', state: 'NY', zip: '12203' }), on.reader);
  const withReader = framePages(true);
  ok('on: "Your card reader" is the page after Set up your devices and before Go live, in step 6', nextPage('devices', withReader) === 'reader' && nextPage('reader', withReader) === 'live' && prevPage('live', withReader) === 'reader' && withReader.find(p => p.id === 'reader')?.stepIndex === 5 && startPage(on as FrameView, 'reader') === 'reader' && pageDone(on as FrameView, 'reader') === false);
  ok('on, not required: still no Go live row, and step 6 is as before', !glRow(on) && step(on, 'devices') === 'later');
  ok('on, not required: the order rule never holds anyone on the reader page', pagePassed(on as FrameView, 'reader') && pageOpen(on as FrameView, 'live') && lockReason(on as FrameView, 'reader') === null);
  // The payment is confirmed by the platform webhook: with no signing secret for it, nothing is sold.
  const secret = process.env.STRIPE_PLATFORM_WEBHOOK_SECRET;
  delete process.env.STRIPE_PLATFORM_WEBHOOK_SECRET;
  const noHook = await order({ action: 'checkout', model: 's700', shipTo: SHIP });
  ok('STRIPE_PLATFORM_WEBHOOK_SECRET unset → 503, no order, nothing reaches Stripe', noHook.status === 503 && created.length === 0 && (await orders(A.c.id)).length === 0, await noHook.json());
  process.env.STRIPE_PLATFORM_WEBHOOK_SECRET = secret;

  const c1 = await order({ action: 'checkout', model: 's700', shipTo: SHIP });
  const c1j = await c1.json();
  const [o1] = await orders(A.c.id);
  const p1 = created[0]?.params as { mode: string; line_items: { quantity: number; price_data: { unit_amount: number; currency: string; product_data: { name: string } } }[]; metadata: Record<string, string>; payment_intent_data: Record<string, unknown>; success_url: string; cancel_url: string; automatic_tax?: unknown; customer?: string; customer_email?: string; payment_method_types: string[] };
  ok('the owner gets Stripe’s Checkout link', c1.status === 200 && c1j.url === `https://checkout.stripe.test/${o1.checkoutSessionId}`, c1j);
  ok('…one pending order: the reader, $299, the address as typed (state upper-cased), by this owner', o1.status === 'pending' && o1.openKey === A.c.id && o1.model === 's700' && o1.priceCents === 29900 && o1.shipState === 'NY' && o1.shipLine1 === '12 Fairway Dr' && o1.orderedById === A.op.id && o1.amountCents === 0, o1);
  ok('…on GreenReserve’s own account: no stripeAccount, no application fee, no transfer', created.length === 1 && !('stripeAccount' in (created[0].opts ?? {})) && !('application_fee_amount' in p1.payment_intent_data) && !('transfer_data' in p1.payment_intent_data) && !('on_behalf_of' in p1.payment_intent_data), created[0]);
  ok('…keyed per order, so a retry is the same session', created[0].opts?.idempotencyKey === `reader-order-${o1.id}`);
  ok('…one $299 card line for the S700, and no tax line while READER_TAX_ON is off', p1.mode === 'payment' && p1.line_items.length === 1 && p1.line_items[0].quantity === 1 && p1.line_items[0].price_data.unit_amount === 29900 && p1.line_items[0].price_data.product_data.name === READERS.s700.name && p1.automatic_tax === undefined && p1.customer === undefined && customers.length === 0 && JSON.stringify(p1.payment_method_types) === '["card"]', p1);
  ok('…it names its order and course, and returns to the reader page', p1.metadata.kind === 'reader_order' && p1.metadata.orderId === o1.id && p1.metadata.courseId === A.c.id && p1.success_url === 'https://greenreserve.test/dashboard/setup?step=reader&paid={CHECKOUT_SESSION_ID}' && p1.cancel_url.endsWith('step=reader&paid=cancelled'));
  ok('…nothing is recorded as money yet', (await moves(A.c.id)).length === 0);
  const pend = await sGet();
  ok('…the page shows the unpaid order; Continue is not passed', pend.reader.order.status === 'pending' && pend.reader.passed === false);

  const c2 = await order({ action: 'checkout', model: 's700', shipTo: SHIP });
  ok('pressing pay again: the same link, no second session, no second order', (await c2.json()).url === c1j.url && created.length === 1 && expireCalls === 0 && (await orders(A.c.id)).length === 1);
  const twice = await Promise.all([order({ action: 'checkout', model: 's700', shipTo: SHIP }), order({ action: 'checkout', model: 's700', shipTo: SHIP })]);
  ok('two presses at once: both get that link', twice.every(r => r.status === 200) && created.length === 1);

  const c3 = await order({ action: 'checkout', model: 's710', shipTo: SHIP });
  const c3j = await c3.json();
  const after3 = await orders(A.c.id);
  ok('changing to the S710: Stripe expires the old session first, the old order is cancelled, one new open order', c3.status === 200 && expireCalls === 1 && sessions.get(o1.checkoutSessionId!)!.status === 'expired' && after3.length === 2 && after3[0].status === 'cancelled' && after3[0].openKey === null && after3[1].status === 'pending' && after3[1].model === 's710' && after3[1].openKey === A.c.id && c3j.url !== c1j.url, after3.map(o => [o.status, o.model]));
  const o2 = after3[1];

  expireFails = true; retrieveFails = false;
  const c4 = await order({ action: 'checkout', model: 's700', shipTo: SHIP });
  ok('Stripe can’t expire the old session (and it is still open) → 502, nothing new is started', c4.status === 502 && created.length === 2 && (await orders(A.c.id)).length === 2 && (await orders(A.c.id))[1].status === 'pending');
  retrieveFails = true;
  ok('Stripe can’t be read at all → 502, nothing new is started', (await order({ action: 'checkout', model: 's700', shipTo: SHIP })).status === 502 && created.length === 2);
  expireFails = false; retrieveFails = false;

  // ---------- 4. Stripe confirms it ----------
  const paidSess = pay(o2.checkoutSessionId!);
  ok('a webhook with a wrong signature → 400, nothing recorded', (await hook(completed(paidSess), 'whsec_wrong')).status === 400 && (await orders(A.c.id))[1].status === 'pending');
  ok('a connected account’s Checkout event is not a reader order: ignored', (await hook(completed(paidSess, `acct_${TAG}_a`), process.env.STRIPE_WEBHOOK_SECRET as string)).status === 200 && (await orders(A.c.id))[1].status === 'pending' && (await moves(A.c.id)).length === 0);
  const h1 = await hook(completed(paidSess));
  const paid = (await orders(A.c.id))[1];
  const m1 = await moves(A.c.id);
  ok('the platform webhook (its own signing secret) marks the order paid', h1.status === 200 && paid.status === 'paid' && !!paid.paidAt && paid.amountCents === 29900 && paid.taxCents === 0 && paid.paymentIntentId === `pi_${paid.checkoutSessionId}` && paid.openKey === A.c.id, paid);
  ok('…and recordMove writes one row: hardware, in, card, GreenReserve’s account, the whole amount', m1.length === 1 && m1[0].what === 'hardware' && m1[0].direction === 'in' && m1[0].method === 'card' && m1[0].account === 'platform' && m1[0].amountCents === 29900 && m1[0].platformFeeCents === 29900 && m1[0].stripeId === paid.paymentIntentId && m1[0].bookingId === null, m1);
  ok('…the course’s Terminal location is made on its own Stripe account, for the pre-registered reader', locationCreates.length === 1 && locationCreates[0].opts?.stripeAccount === `acct_${TAG}_a` && (await prisma.course.findUniqueOrThrow({ where: { id: A.c.id } })).terminalLocationId === `tml_${TAG}_a`);
  const h2 = await hook(completed(paidSess));
  await asOwner(A);
  const conf = await order({ action: 'confirm', sessionId: paid.checkoutSessionId });
  ok('the webhook again, then the owner’s return: still one paid order and one ledger row', h2.status === 200 && conf.status === 200 && (await conf.json()).paid === true && (await moves(A.c.id)).length === 1 && (await orders(A.c.id)).filter(o => o.status === 'paid').length === 1 && locationCreates.length === 1);
  const again = await order({ action: 'checkout', model: 's700', shipTo: SHIP });
  ok('paying again with a reader on order → 409, no new session: never charged twice', again.status === 409 && created.length === 2 && (await orders(A.c.id)).length === 2, await again.json());
  const paidView = await sGet();
  ok('the owner’s page: paid, Continue may move on', paidView.reader.order.status === 'paid' && paidView.reader.passed === true && paidView.reader.order.amountCents === 29900 && pageDone(paidView as FrameView, 'reader') === true);
  const day = now.toISOString().slice(0, 10);
  const wide = { from: new Date(now.getTime() - 86_400_000), to: new Date(now.getTime() + 86_400_000) };
  ok('the reader is not a GreenReserve fee: the fee totals leave it out (one course, and platform-wide)', (await platformFeesCents(wide.from, wide.to, A.c.id)) === 0 && (await prisma.moneyMove.count({ where: { ...OURS, courseId: A.c.id } })) === 0);
  const prev = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10), next = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
  ok('…and it is not money the course took: its own ledger leaves it out', ((await ledgerRowsRange(A.c.id, prev, next)) ?? [{}]).length === 0, day);

  // The owner's return settles it when the webhook has not arrived (course B), and a paid session met at the pay button is settled, not paid again.
  await asOwner(B);
  const b1 = await (await order({ action: 'checkout', model: 's700', shipTo: SHIP })).json();
  const [ob] = await orders(B.c.id);
  ok('course B starts its own order', typeof b1.url === 'string' && ob.courseId === B.c.id && created.length === 3);
  ok('confirm before paying: not paid, nothing recorded', (await (await order({ action: 'confirm', sessionId: ob.checkoutSessionId })).json()).paid === false && (await moves(B.c.id)).length === 0);
  pay(ob.checkoutSessionId!);
  const expiresBefore = expireCalls;
  const bAgain = await order({ action: 'checkout', model: 's710', shipTo: SHIP });
  ok('pay pressed after Stripe took the payment: settled from Stripe, 409, no expire, no new session', bAgain.status === 409 && (await orders(B.c.id)).length === 1 && (await orders(B.c.id))[0].status === 'paid' && (await moves(B.c.id)).length === 1 && created.length === 3 && expireCalls === expiresBefore);
  ok('…then the webhook for it writes nothing more', (await hook(completed(sessions.get(ob.checkoutSessionId!)!))).status === 200 && (await moves(B.c.id)).length === 1);

  // ---------- 5. Tenant isolation ----------
  ok('course B can’t confirm course A’s payment (404), and sees only its own order', (await order({ action: 'confirm', sessionId: paid.checkoutSessionId })).status === 404 && (await sGet()).reader.order.id === ob.id);
  await asOwner(A);
  ok('course A sees only its own order', (await sGet()).reader.order.id === paid.id);
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'reader-order:' } } });
  ok('the course in the body is ignored: the order is the session’s course', (await order({ action: 'checkout', model: 's700', shipTo: SHIP, courseId: T.c.id })).status === 409 && (await orders(T.c.id)).length === 0);
  // An event whose metadata names another course than the order's is refused.
  const forged = { ...paidSess, id: 'cs_test_forged', payment_intent: 'pi_forged', metadata: { ...paidSess.metadata, courseId: B.c.id } };
  ok('a session whose course does not match its order is never settled', (await hook(completed(forged as Sess))).status === 200 && (await moves(B.c.id)).length === 1 && (await moves(A.c.id)).length === 1);

  // Tax on: Stripe Tax on the session, worked out for the ship-to address, and the tax is recorded.
  readerSwitch.taxOn = () => true; taxCents = 2392;
  await asOwner(T);
  await order({ action: 'checkout', model: 's710', shipTo: SHIP });
  const [ot] = await orders(T.c.id);
  const pt = created[3].params as { automatic_tax?: { enabled: boolean }; customer?: string; line_items: { price_data: { tax_behavior?: string } }[] };
  ok('READER_TAX_ON: automatic_tax on the session, a customer with the ship-to address, tax on top of $299', pt.automatic_tax?.enabled === true && pt.customer === `cus_${TAG}_1` && pt.line_items[0].price_data.tax_behavior === 'exclusive' && (customers[0].params.shipping as { address: { postal_code: string; state: string } }).address.postal_code === '12180' && customers[0].opts?.idempotencyKey === `reader-order-${ot.id}-customer`, pt);
  await hook(completed(pay(ot.checkoutSessionId!)));
  const [otPaid] = await orders(T.c.id);
  ok('…the order holds what was paid and the tax inside it; the ledger has the whole amount', otPaid.status === 'paid' && otPaid.amountCents === 32292 && otPaid.taxCents === 2392 && (await moves(T.c.id))[0].amountCents === 32292, otPaid);
  readerSwitch.taxOn = () => false; taxCents = 0;

  // ---------- 6. Admin ----------
  jar = {};
  ok('admin, signed out → 401', (await aGet()).status === 401 && (await aPost({ action: 'ordered', orderId: paid.id })).status === 401);
  await asAdmin(adminSupport);
  ok('admin, support with Courses → 403 (manager or above)', (await aGet()).status === 403 && (await aPost({ action: 'ordered', orderId: paid.id })).status === 403);
  await asAdmin(adminNoArea);
  const noArea = await aGet();
  ok('admin, a manager without the Courses area → 403 naming the area', noArea.status === 403 && (await noArea.json()).code === 'area' && (await aPost({ action: 'shipped', orderId: paid.id })).status === 403);
  ok('…and nothing changed', (await orders(A.c.id))[1].status === 'paid');
  await asAdmin(adminMgr);
  const list = (await (await aGet()).json()).orders as { id: string; courseId: string; modelName: string; shipTo: string; paidAt: string; status: string; locationId: string; amountCents: number }[];
  const mine = list.filter(o => [A.c.id, B.c.id, T.c.id].includes(o.courseId));
  const rowA = mine.find(o => o.id === paid.id)!;
  ok('Readers to order: the paid orders of real courses (the cancelled one and the test course left out)', mine.length === 2 && mine.every(o => o.status === 'paid') && !mine.some(o => o.courseId === T.c.id), mine);
  ok('…with the model, ship-to, paid date and the location to pre-register to', rowA.modelName === READERS.s710.name && rowA.shipTo === 'Pine Hollow Pro Shop, 12 Fairway Dr, Troy, NY 12180' && !!rowA.paidAt && rowA.locationId === `tml_${TAG}_a` && rowA.amountCents === 29900, rowA);
  const tList = (await (await aGet(`?courseId=${T.c.id}`)).json()).orders;
  ok('…a test course’s order shows on its own course page', tList.length === 1 && tList[0].id === otPaid.id);
  const digestPaid = (await buildDailyDigest(now)).readers ?? [];
  ok('the daily digest lists readers paid and not ordered (real courses only)', digestPaid.filter(r => r.course.startsWith(TAG)).length === 2 && !digestPaid.some(r => r.course === `${TAG} t`) && digestPaid.find(r => r.course === `${TAG} a`)?.href === `/admin/courses/${A.c.id}?tab=setup`, digestPaid);
  const mail = adminDailyDigestEmail({ ...EMPTY_DIGEST, readers: [{ course: 'Pine Hollow', model: READERS.s710.name, days: 2, href: '/admin/courses/x?tab=setup' }] });
  ok('…worded in the email', mail.text.toLowerCase().includes('card readers to order (1)') && mail.text.includes('Stripe Reader S710 · paid 2 days ago · not ordered yet'), mail.text.slice(0, 900));

  const mo = await aPost({ action: 'ordered', orderId: paid.id, orderNumber: ' HW-1001 ' });
  const ordered = (await orders(A.c.id))[1];
  const audit = () => prisma.adminAuditLog.findMany({ where: { courseId: A.c.id }, orderBy: { createdAt: 'asc' } });
  ok('mark ordered (with Stripe’s order number): once', mo.status === 200 && ordered.status === 'ordered' && !!ordered.orderedAt && ordered.stripeOrderNumber === 'HW-1001');
  ok('…audited', (await audit()).length === 1 && (await audit())[0].action === 'reader_order_ordered' && (await audit())[0].adminId === adminMgr.id && (await audit())[0].targetId === paid.id);
  ok('mark ordered again → 409, no second audit row', (await aPost({ action: 'ordered', orderId: paid.id })).status === 409 && (await audit()).length === 1);
  ok('the digest no longer lists it', !((await buildDailyDigest(now)).readers ?? []).some(r => r.course === `${TAG} a`));
  const ms = await aPost({ action: 'shipped', orderId: paid.id });
  ok('mark shipped: once, audited; marking it ordered afterwards → 409', ms.status === 200 && (await orders(A.c.id))[1].status === 'shipped' && (await audit()).length === 2 && (await audit())[1].action === 'reader_order_shipped' && (await aPost({ action: 'shipped', orderId: paid.id })).status === 409 && (await aPost({ action: 'ordered', orderId: paid.id })).status === 409 && (await audit()).length === 2);
  ok('an unknown order → 404; the cancelled (never paid) order can’t be marked → 409', (await aPost({ action: 'ordered', orderId: 'nope' })).status === 404 && (await aPost({ action: 'ordered', orderId: o1.id })).status === 409);
  ok('admin marks move no money', (await moves(A.c.id)).length === 1);

  // ---------- 7. Go live ----------
  // Not required: course B (paid, no reader) can be set live exactly as before.
  await asOwner(B);
  ok('READER_REQUIRED off: no reader row; a course with no reader goes live', !glRow(await sGet()) && (await goLive(B.c.id, { kind: 'admin', adminId: 'x', name: 'x' })).ok === true);
  await prisma.course.update({ where: { id: B.c.id }, data: { active: false, liveStatus: 'building', firstWentLiveAt: null } });

  readerSwitch.required = () => true;
  const reqB = await sGet();
  ok('required, paid and not shipped: "Card reader set up" is Blocking and says why they wait', glRow(reqB)?.line === 'Blocking' && glRow(reqB)?.ready === false && glRow(reqB)?.note === READER_ROW_WAIT && reqB.progress.goLive.find((r: { key: string }) => r.key === 'reader').label === READER_ROW_LABEL && reqB.progress.canGoLive === false && reqB.canPressGoLive === false && reqB.reader.required === true, glRow(reqB));
  ok('…the row’s Fix opens the reader page, and step 6 is Waiting (not Optional)', reqB.fix.reader === 'reader' && step(reqB, 'devices') === 'waiting');
  ok('…a waiting step 6 does not trap the owner: the reader page is passed, Go live opens and shows the row', pagePassed(reqB as FrameView, 'reader') && pagePassed(reqB as FrameView, 'devices') && firstOpenPage(reqB as FrameView) === 'live' && startPage(reqB as FrameView, 'live') === 'live' && lockReason(reqB as FrameView, 'reader') === null);
  // Nothing to remind them of while the reader is on its way: the cron, a manual send and the preview share the rule.
  await prisma.courseSetup.update({ where: { courseId: B.c.id }, data: { lastReminderAt: null } });
  sent.length = 0;
  const remB = await sendSetupReminder(B.c.id, { sentBy: null });
  ok('…no setup reminder goes while step 6 waits on the reader (send and preview)', !remB.ok && remB.reason === 'nothing_left' && sent.length === 0 && (await nextReminderPreview(B.c.id)) === null, remB);
  const askB = await setupPOST(jpost('http://localhost/api/operator/setup', { action: 'ready' }));
  const askBj = await askB.json();
  ok('…the owner’s We’re ready to go live is refused, naming the row', askB.status === 400 && JSON.stringify(askBj.blocking) === JSON.stringify([READER_ROW_LABEL]), askBj);
  const liveB = await goLive(B.c.id, { kind: 'admin', adminId: 'x', name: 'x' });
  ok('…and admin’s goLive is refused server-side (the course stays offline)', liveB.ok === false && liveB.missing === 'setup' && JSON.stringify(liveB.blocking) === JSON.stringify([READER_ROW_LABEL]) && !(await prisma.course.findUniqueOrThrow({ where: { id: B.c.id } })).active, liveB);

  // No order at all: the row tells them to order.
  const N = await mkCourse('n');
  await asOwner(N);
  const reqN = await sGet();
  ok('…the order rule holds them on the reader page (not on the optional devices page), Go live stays shut', pagePassed(reqN as FrameView, 'devices') && firstOpenPage(reqN as FrameView) === 'reader' && !pageOpen(reqN as FrameView, 'live') && startPage(reqN as FrameView, 'live') === 'reader' && lockReason(reqN as FrameView, 'reader') === 'Order your card reader first, or connect one you already have.' && firstOpenPage(reqN as FrameView, id => id === 'reader') === 'live', { first: firstOpenPage(reqN as FrameView), dev: pagePassed(reqN as FrameView, 'devices'), steps: reqN.progress.steps.map((x: { key: string; state: string }) => x.key + ':' + x.state), reader: reqN.reader });
  const remN = await sendSetupReminder(N.c.id, { sentBy: null });
  ok('…and they are still reminded (the step is theirs to do)', remN.ok === true && remN.nextStep === 'Set up your devices', remN);
  ok('required, nothing ordered: Blocking, "order your card reader", step 6 is To do', glRow(reqN)?.line === 'Blocking' && glRow(reqN)?.note === READER_ROW_ORDER && step(reqN, 'devices') === 'todo' && reqN.reader.passed === false, reqN.progress.steps);

  // A test course is never held.
  await asOwner(T);
  const reqT = await sGet();
  ok('a test course is exempt: no row, not required, and goLive passes with no reader', !glRow(reqT) && reqT.reader.required === false && reqT.progress.canGoLive === true && (await goLive(T.c.id, { kind: 'admin', adminId: 'x', name: 'x' })).ok === true);

  // Course A: shipped. Admin registers it with its code, through lib/card-reader, on the course's own account.
  await asOwner(A);
  const shippedView = await sGet();
  ok('required, shipped and not online yet: Blocking, "turn your reader on", step 6 is To do again', glRow(shippedView)?.line === 'Blocking' && glRow(shippedView)?.note === READER_ROW_OFFLINE && step(shippedView, 'devices') === 'todo' && shippedView.reader.order.status === 'shipped');
  await asAdmin(adminNoArea);
  ok('the registration code: a manager without Courses → 403', (await aPost({ action: 'register', courseId: A.c.id, code: 'apple-grape-orange' })).status === 403 && readerCreates.length === 0);
  await asAdmin(adminMgr);
  const reg = await aPost({ action: 'register', courseId: A.c.id, code: 'Apple-Grape-Orange', label: 'Pro shop' });
  const regd = (await orders(A.c.id))[1];
  ok('admin enters the code: registered through lib/card-reader on the COURSE’s Stripe account and its location', reg.status === 200 && readerCreates.length === 1 && readerCreates[0].opts?.stripeAccount === `acct_${TAG}_a` && readerCreates[0].params.location === `tml_${TAG}_a` && readerCreates[0].params.registration_code === 'apple-grape-orange', readerCreates);
  ok('…the order is registered (its open slot is free), audited', regd.status === 'registered' && !!regd.registeredAt && regd.readerId === 'tmr_readerordertest1' && regd.openKey === null && (await audit()).some(a => a.action === 'reader_register'));
  ok('…Stripe said it is online, so the course is stamped', !!(await prisma.course.findUniqueOrThrow({ where: { id: A.c.id } })).readerOnlineAt);
  ok('an unknown course → 404; no code → 400', (await aPost({ action: 'register', courseId: 'nope', code: 'x' })).status === 404 && (await aPost({ action: 'register', courseId: A.c.id, code: '' })).status === 400);
  await asOwner(A);
  const readyA = await sGet();
  ok('the owner’s page and Go live: Ready, nothing blocks, step 6 no longer waits on the reader', glRow(readyA)?.line === 'Ready' && glRow(readyA)?.note === undefined && readyA.progress.canGoLive === true && readyA.reader.ready === true && readyA.reader.hasReader === true && step(readyA, 'devices') === 'later');

  // goLive asks Stripe: a reader switched off still counts (it was online); no reader left does not.
  readers = readers.map(r => ({ ...r, status: 'offline' }));
  ok('the reader is switched off tonight: still set up (it was seen online), goLive passes', (await goLive(A.c.id, { kind: 'admin', adminId: 'x', name: 'x' })).ok === true);
  await prisma.course.update({ where: { id: A.c.id }, data: { active: false, liveStatus: 'building', firstWentLiveAt: null } });
  readers = [];
  const gone = await goLive(A.c.id, { kind: 'admin', adminId: 'x', name: 'x' });
  ok('the reader was removed in Stripe: goLive asks Stripe, clears the stamp and refuses', gone.ok === false && JSON.stringify(gone.blocking) === JSON.stringify([READER_ROW_LABEL]) && (await prisma.course.findUniqueOrThrow({ where: { id: A.c.id } })).readerOnlineAt === null && !(await prisma.course.findUniqueOrThrow({ where: { id: A.c.id } })).active);

  // The owner connects one in setup with Settings' own route (the same registerReader): Ready again.
  const own = await readersPOST(jpost('http://localhost/api/operator/card-readers', { code: 'kiwi-plum-pear', label: 'Front counter' }));
  ok('the owner enters a code on Settings’ own route (no second copy): the reader is on their account', own.status === 200 && readerCreates.length === 2 && readerCreates[1].opts?.stripeAccount === `acct_${TAG}_a` && (await (await readersGET()).json()).readers.length === 1);
  ok('…Go live’s row is Ready again and goLive passes', glRow(await sGet())?.line === 'Ready' && (await goLive(A.c.id, { kind: 'admin', adminId: 'x', name: 'x' })).ok === true);
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'reader-order:' } } });
  ok('a registered order frees the slot: the course may order another reader (a second counter)', (await order({ action: 'checkout', model: 's700', shipTo: SHIP })).status === 200 && (await orders(A.c.id)).filter(o => o.openKey).length === 1);

  // A reader pre-registered by GreenReserve needs no code: once shipped, it shows on the location and the order closes.
  await asAdmin(adminMgr);
  await aPost({ action: 'shipped', orderId: ob.id });
  readers = [{ id: 'tmr_prereg1', label: 'Pro shop', status: 'online', device_type: 'stripe_s700', serial_number: 'S7-2', location: `tml_${TAG}_b` }];
  await prisma.course.update({ where: { id: B.c.id }, data: { terminalLocationId: `tml_${TAG}_b` } });
  await asOwner(B);
  const pre = await sGet();
  ok('a pre-registered reader that comes online: no code needed, the order is registered and Go live is Ready', pre.reader.ready === true && pre.reader.order.status === 'registered' && glRow(pre)?.line === 'Ready' && (await orders(B.c.id))[0].readerId === 'tmr_prereg1' && (await goLive(B.c.id, { kind: 'admin', adminId: 'x', name: 'x' })).ok === true);

  // ---------- 7b. A pending order is what Stripe says, never "nothing was charged" on our word ----------
  readerSwitch.required = () => false;
  const P = await mkCourse('p');
  await asOwner(P);
  readers = [];
  await order({ action: 'checkout', model: 's700', shipTo: SHIP });
  const [op1] = await orders(P.c.id);
  ok('pending and still open at Stripe: shown as unpaid, not unsure', (await sGet()).reader.order.status === 'pending' && (await sGet()).reader.order.unsure === undefined);
  retrieveFails = true;
  const unsure = await sGet();
  ok('pending and Stripe can’t be read: flagged unsure (the page never says nothing was charged)', unsure.reader.order.status === 'pending' && unsure.reader.order.unsure === true);
  retrieveFails = false;
  pay(op1.checkoutSessionId!); // paid at Stripe; the webhook never arrives and the owner never returns through ?paid=
  const healed = await sGet();
  ok('pending but PAID at Stripe (no webhook, no return): opening the page settles it', healed.reader.order.status === 'paid' && healed.reader.passed === true && (await orders(P.c.id))[0].status === 'paid' && (await moves(P.c.id)).length === 1 && (await moves(P.c.id))[0].what === 'hardware');
  ok('…and reading it again writes nothing more', (await sGet()).reader.order.status === 'paid' && (await moves(P.c.id)).length === 1);

  // Refunded or called off: admin's mark, or Stripe's charge.refunded, closes the order and frees the slot.
  await asAdmin(adminNoArea);
  ok('mark refunded: a manager without Courses → 403', (await aPost({ action: 'refunded', orderId: op1.id })).status === 403 && (await orders(P.c.id))[0].status === 'paid');
  await asAdmin(adminMgr);
  const rf = await aPost({ action: 'refunded', orderId: op1.id });
  const rfd = (await orders(P.c.id))[0];
  ok('admin marks it refunded / cancelled: closed, slot freed, audited, no money moved by the mark', rf.status === 200 && rfd.status === 'refunded' && rfd.openKey === null && !!rfd.cancelledAt && (await prisma.adminAuditLog.count({ where: { courseId: P.c.id, action: 'reader_order_refunded', targetId: op1.id } })) === 1 && (await moves(P.c.id)).length === 1);
  ok('…again → 409; and it can’t be marked ordered or shipped', (await aPost({ action: 'refunded', orderId: op1.id })).status === 409 && (await aPost({ action: 'ordered', orderId: op1.id })).status === 409 && (await aPost({ action: 'shipped', orderId: op1.id })).status === 409);
  await asOwner(P);
  const afterRefund = await sGet();
  const reorder = await order({ action: 'checkout', model: 's710', shipTo: SHIP });
  ok('…the owner’s page is back to picking, and they can order again', afterRefund.reader.order === null && afterRefund.reader.passed === false && reorder.status === 200 && (await orders(P.c.id)).filter(o => o.openKey).length === 1);
  const op2 = (await orders(P.c.id))[1];
  await hook(completed(pay(op2.checkoutSessionId!)));
  const h3 = await hook(refundedEvt(`pi_${op2.checkoutSessionId}`, 29900, `re_${TAG}_1`));
  const mp = await moves(P.c.id);
  ok('Stripe’s charge.refunded (platform webhook) closes the order and frees the slot', h3.status === 200 && (await orders(P.c.id))[1].status === 'refunded' && (await orders(P.c.id))[1].openKey === null);
  ok('…and the money back is its own ledger row (hardware, out), still outside the fee totals', mp.length === 3 && mp.filter(m => m.direction === 'out' && m.what === 'hardware' && m.amountCents === 29900 && m.stripeId === `re_${TAG}_1`).length === 1 && (await platformFeesCents(wide.from, wide.to, P.c.id)) === 0, mp.map(m => [m.what, m.direction, m.amountCents]));
  ok('…the same event again changes nothing', (await hook(refundedEvt(`pi_${op2.checkoutSessionId}`, 29900, `re_${TAG}_1`))).status === 200 && (await moves(P.c.id)).length === 3);

  // ---------- 7c. A course that already has a reader: its old reader never closes the new order ----------
  const E = await mkCourse('e', { terminalLocationId: `tml_${TAG}_e`, readerOnlineAt: now });
  const oldReader = { id: 'tmr_old1', label: 'Old', status: 'online', device_type: 'stripe_s700', serial_number: 'S7-0', location: `tml_${TAG}_e` };
  readers = [oldReader];
  await asOwner(E);
  await order({ action: 'checkout', model: 's700', shipTo: SHIP });
  const [oe] = await orders(E.c.id);
  await hook(completed(pay(oe.checkoutSessionId!)));
  await asAdmin(adminMgr);
  await aPost({ action: 'shipped', orderId: oe.id });
  ok('marked shipped: the readers the course already had are noted on the order', JSON.stringify((await orders(E.c.id))[0].readersAtShip) === '["tmr_old1"]');
  await asOwner(E);
  const stillShipped = await sGet();
  ok('the reader it already had does NOT close the shipped order', stillShipped.reader.order.status === 'shipped' && (await orders(E.c.id))[0].status === 'shipped' && (await orders(E.c.id))[0].readerId === '');
  readers = [oldReader, { ...oldReader, id: 'tmr_new1', label: 'New', serial_number: 'S7-9' }];
  const closed = await sGet();
  ok('the reader that appears after it shipped does, and is the one linked', closed.reader.order.status === 'registered' && (await orders(E.c.id))[0].readerId === 'tmr_new1');
  // And when what the course had at shipping is not known, nothing is guessed.
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'reader-order:' } } });
  await order({ action: 'checkout', model: 's710', shipTo: SHIP });
  const oe2 = (await orders(E.c.id))[1];
  await hook(completed(pay(oe2.checkoutSessionId!)));
  await prisma.readerOrder.update({ where: { id: oe2.id }, data: { status: 'shipped', shippedAt: now } });
  readers = [...readers, { ...oldReader, id: 'tmr_new2', label: 'Unknown' }];
  ok('shipped with the earlier readers unknown: a reader on the location never closes it by itself', (await sGet()).reader.order.status === 'shipped');
  const byCode = await readersPOST(jpost('http://localhost/api/operator/card-readers', { code: 'fig-lime-date', label: 'Second counter' }));
  const linkedIds = (await orders(E.c.id)).map(o => o.readerId);
  ok('…a code registration does, with the reader just registered (never one already linked)', byCode.status === 200 && (await orders(E.c.id))[1].status === 'registered' && linkedIds[1].startsWith('tmr_readerordertest') && linkedIds[1] !== linkedIds[0]);
  // A dispute on a reader's charge is in the ledger too (the platform endpoint must send these events).
  const pie = `pi_${oe.checkoutSessionId}`;
  const disp = (type: string) => hook({ id: `evt_dp_${type}`, object: 'event', type, data: { object: { id: `dp_${TAG}_1`, object: 'dispute', payment_intent: pie, amount: 29900, reason: 'fraudulent' } } });
  const before = (await moves(E.c.id)).length;
  const d1 = await disp('charge.dispute.funds_withdrawn');
  const d2 = await disp('charge.dispute.funds_reinstated');
  await disp('charge.dispute.funds_withdrawn');
  const dm = (await moves(E.c.id)).filter(m => m.stripeId?.startsWith(`dp_${TAG}_1`));
  ok('a dispute on the reader’s charge: money out and back are mirrored as hardware rows on GreenReserve’s account, once each', d1.status === 200 && d2.status === 200 && (await moves(E.c.id)).length === before + 2 && dm.length === 2 && dm.every(m => m.what === 'hardware' && m.account === 'platform' && m.amountCents === 29900) && dm.some(m => m.direction === 'out') && dm.some(m => m.direction === 'in') && (await platformFeesCents(wide.from, wide.to, E.c.id)) === 0, dm);

  // Page-view reads of Stripe are one quick try (8 s, no retry); the register's own reader list is not.
  seen.retrieve = seen.list = undefined;
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'reader-order:' } } });
  const Q = await mkCourse('q', { terminalLocationId: `tml_${TAG}_q` });
  await asOwner(Q);
  await order({ action: 'checkout', model: 's700', shipTo: SHIP });
  seen.retrieve = undefined;
  await sGet();
  ok('the owner’s page reads the pending session and the readers with { timeout: 8000, maxNetworkRetries: 0 }', got('retrieve')?.timeout === 8000 && got('retrieve')?.maxNetworkRetries === 0 && got('list')?.timeout === 8000 && got('list')?.maxNetworkRetries === 0 && got('list')?.stripeAccount === `acct_${TAG}_q`, seen);
  await readersGET();
  ok('…Settings’ and the register’s reader list is unchanged (no short timeout)', got('list')?.timeout === undefined && got('list')?.stripeAccount === `acct_${TAG}_q`);
  readerSwitch.required = () => true;
  seen.list = undefined;
  await goLive(Q.c.id, { kind: 'admin', adminId: 'x', name: 'x' });
  ok('…and so does the go-live gate’s reader check', got('list')?.timeout === 8000 && got('list')?.maxNetworkRetries === 0);
  readerSwitch.required = () => false;
  // A pending order with no session yet (a pay press between making it and saving its session) is left alone by a page view for 2 minutes.
  const [oq] = await orders(Q.c.id);
  await prisma.readerOrder.update({ where: { id: oq.id }, data: { checkoutSessionId: null } });
  const young = await sGet();
  ok('a page view does not cancel a fresh pending order that has no session yet (shown as being checked)', young.reader.order?.id === oq.id && young.reader.order.unsure === true && (await orders(Q.c.id))[0].status === 'pending');
  await prisma.readerOrder.update({ where: { id: oq.id }, data: { createdAt: new Date(Date.now() - 3 * 60_000) } });
  const old = await sGet();
  ok('…once it is older than 2 minutes, the page view closes it', old.reader.order === null && (await orders(Q.c.id))[0].status === 'cancelled' && (await orders(Q.c.id))[0].openKey === null);

  readers = [];
  readerSwitch.required = () => true;

  // The pay button is capped per course (12 an hour), so a stuck page can't keep opening Stripe sessions.
  await asOwner(N);
  const tries: number[] = [];
  for (let i = 0; i < 13; i++) tries.push((await order({ action: 'checkout', model: 'm2', shipTo: SHIP })).status);
  ok('the 13th try in an hour → 429', tries.slice(0, 12).every(x => x === 400) && tries[12] === 429, tries);

  // ---------- 8. The launch wipe ----------
  ok('ReaderOrder is in exactly one of the wipe lists (wiped with its course)', (WIPED_TABLES as readonly string[]).includes('ReaderOrder') && !(KEPT_TABLES as readonly string[]).includes('ReaderOrder'));

  readerSwitch.salesOn = () => READER_SALES_ON; readerSwitch.required = () => READER_REQUIRED; readerSwitch.taxOn = () => READER_TAX_ON;
  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

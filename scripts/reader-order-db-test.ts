// READER-1 (Cam 2026-12-07), then READER-LEND (Cam 2026-12-08: GreenReserve LENDS every course its card reader free):
// the card reader step, through the real route handlers.
//  1. Switches off (as shipped): the owner and admin routes answer 404 before any session; the setup API has no
//     reader page; Go live has no reader row (a v2 course or an old-setup one); the digest has no reader section.
//     READER-1's sale is gone: no Checkout code, no reader Checkout branch in the webhook (its platform endpoint stays,
//     for GreenReserve's own booking-fee refunds and disputes).
//  2. Access to ask: signed out 401; a login without settings.edit 403; a manager 403 (the owner's alone); the course
//     is the session's; a reader we don't lend, an address we can't ship to, no Stripe: refused, nothing made.
//  3. The request: one 'requested' order, no price, no Stripe call, no ledger row; pressing again while requested
//     changes it (same order); two presses at once make one; the owner's page shows it and passes.
//  4. Admin: manager or above with the Courses area, for every read and every action; the list (test courses left out
//     platform-wide); Make the location; Mark ordered / shipped once each; Cancel request; Mark registered naming a
//     reader pre-registered before Mark shipped; Mark returned; the registration code; asking for a reader for an
//     old-setup course. Every change audited; nothing charged.
//  5. Go live: no gate while READER_REQUIRED is off; on, "Card reader set up" holds a v2 course AND an old-setup
//     course (no CourseSetup row) until a registered reader has been online (asked of Stripe in the gate); a course's
//     own reader connected in Settings satisfies it; a test course (v2 or old) is never held.
//  6. The daily digest's line, the rate limit, and the launch wipe's table list.
// Real database; Stripe and Resend are stubbed. Run: npx tsx scripts/reader-order-db-test.ts
import { NextRequest } from 'next/server';
import { readFileSync } from 'node:fs';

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
process.env.STRIPE_PLATFORM_WEBHOOK_SECRET = 'whsec_test_reader_platform'; // the "Your account" endpoint (booking-fee refunds, disputes)

import { prisma } from '../src/lib/prisma';
import { setCounterModeForTests } from '../src/lib/counter-mode';
// COUNTER-ON (2026-12-11): written for counter mode off (steps 4-6 as answers); pinned off for this run.
setCounterModeForTests(false);
import { stripe } from '../src/lib/stripe';
import { signToken, signStaffToken } from '../src/lib/auth';
import { signAdminToken } from '../src/lib/admin-session';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { readerSwitch, READER_LEND_ON, READER_REQUIRED } from '../src/lib/reader-switch';
import { READERS } from '../src/lib/reader-catalog';
import { READER_ROW_LABEL, READER_ROW_WAIT, READER_ROW_ORDER, READER_ROW_OFFLINE } from '../src/lib/setup-steps';
import { currentVersion } from '../src/lib/agreements';
import { ALL_KEYS } from '../src/lib/staff-permissions';
import { goLive } from '../src/lib/course-golive';
import { oldGate } from '../src/lib/old-golive';
import { oldGateWaiting } from '../src/lib/inquiry-status';
import { sendSetupReminder, nextReminderPreview } from '../src/lib/setup-remind';
import { buildDailyDigest } from '../src/lib/admin-digest';
import { adminDailyDigestEmail, type DailyDigest } from '../src/lib/email-staff';
import { WIPED_TABLES, KEPT_TABLES } from '../src/lib/data-reset';
import { FRAME_PAGES, framePages, nextPage, startPage, pagePassed, pageOpen, firstOpenPage, lockReason, type FrameView } from '../src/components/dashboard/setup/setup-pages';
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
const hook = (evt: Record<string, unknown>, secret: string) => {
  const payload = JSON.stringify(evt);
  const sig = stripe.webhooks.generateTestHeaderString({ payload, secret });
  return webhookPOST(new NextRequest('http://localhost/api/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': sig } }));
};

// ---- Stripe, stubbed ----
// Anything that could move money is a failure if it is ever called: a loan has no payment.
const moneyCalls: string[] = [];
let readers: { id: string; label: string; status: string; device_type: string; serial_number: string; location: string }[] = [];
const readerCreates: { params: Record<string, unknown>; opts: Record<string, unknown> | undefined }[] = [];
const locationCreates: { opts: Record<string, unknown> | undefined }[] = [];
let listCalls = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const s = stripe as unknown as Record<string, any>;
for (const [res, fn] of [['checkout.sessions', 'create'], ['checkout.sessions', 'retrieve'], ['checkout.sessions', 'expire'], ['paymentIntents', 'create'], ['paymentIntents', 'capture'], ['customers', 'create'], ['refunds', 'create'], ['charges', 'create'], ['invoices', 'create']] as const) {
  const obj = res.split('.').reduce((o, k) => o[k], s);
  obj[fn] = async () => { moneyCalls.push(`${res}.${fn}`); throw new Error(`${res}.${fn} must never be called for a lent reader`); };
}
s.accounts.retrieve = async () => ({ details_submitted: true, charges_enabled: true, payouts_enabled: true, capabilities: { card_payments: 'active' } });
s.terminal.locations.create = async (_p: unknown, opts?: Record<string, unknown>) => { locationCreates.push({ opts }); return { id: `tml_${TAG}_${String(opts?.stripeAccount).split('_').pop()}` }; };
s.terminal.readers.list = async () => { listCalls++; return { data: readers }; };
s.terminal.readers.create = async (params: Record<string, unknown>, opts?: Record<string, unknown>) => {
  readerCreates.push({ params, opts });
  const r = { id: `tmr_${TAG}${readerCreates.length}`, label: String(params.label), status: 'online', device_type: 'stripe_s700', serial_number: 'S7-1', location: String(params.location) };
  readers = [...readers, r];
  return r;
};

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
  /** A course ready to go live but for its reader. `old`: set up the old way (no CourseSetup row). */
  const mkCourse = async (key: string, extra: Record<string, unknown> = {}, opts: { old?: boolean } = {}) => {
    const op = await prisma.courseOperator.create({ data: { name: `Owner ${key}`, email: MAIL(key), password: 'x' } });
    const c = await prisma.course.create({ data: {
      name: `${TAG} ${key}`, slug: `${TAG}-${key}`, operatorId: op.id, address: '1 Club Rd', city: 'Albany', state: 'NY', zipCode: '12203',
      stripeAccountId: `acct_${TAG}_${key}`, stripeAccountActive: true,
      ...(opts.old ? {} : { setup: { create: { basicsDoneAt: now, ratesDoneAt: now, cancelDoneAt: now, lookDoneAt: now, extrasDoneAt: now, hasMemberships: false, runsEvents: false } } }), ...extra,
    } });
    await prisma.teeTimeSchedule.create({ data: { ...SCHEDULE, courseId: c.id } });
    await prisma.agreementAcceptance.create({ data: { courseId: c.id, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: 'Jo', signerTitle: 'Owner', signerEmail: MAIL('sig') } });
    return { op, c };
  };
  const A = await mkCourse('a');
  const B = await mkCourse('b');
  const T = await mkCourse('t', { isTest: true });
  const O = await mkCourse('o', {}, { old: true });
  const TO = await mkCourse('to', { isTest: true }, { old: true });
  const NS = await mkCourse('ns', { stripeAccountId: '', stripeAccountActive: false });
  const manager = await prisma.courseStaff.create({ data: { courseId: A.c.id, email: MAIL('mgr'), password: 'x', name: 'Mo Manager', preset: 'manager', permissions: ALL_KEYS.filter(k => k !== 'money.refund_rounds'), permissionsSetAt: now } });
  const starter = await prisma.courseStaff.create({ data: { courseId: A.c.id, email: MAIL('starter'), password: 'x', name: 'Sam Starter', preset: 'starter', permissions: ['sheet.view', 'sheet.checkin'], permissionsSetAt: now } });
  const asOwner = async (x: { op: { id: string; email: string } }) => { jar = { gr_operator: await signToken({ operatorId: x.op.id, email: x.op.email, sv: 0 }) }; };
  const asStaff = async (st: { id: string; courseId: string; email: string }) => { jar = { gr_operator: await signStaffToken({ staffId: st.id, courseId: st.courseId, email: st.email, sv: 0 }) }; };
  const mkAdmin = (role: string, areas: string[]) => prisma.adminUser.create({ data: { name: `${TAG} ${role} ${areas.join('')}`, email: MAIL(`admin-${role}-${areas.join('') || 'none'}`), passwordHash: 'x', role, active: true, areas, areasSetAt: now } });
  const [adminMgr, adminNoArea, adminSupport] = [await mkAdmin('manager', ['courses']), await mkAdmin('manager', ['pipeline']), await mkAdmin('support', ['courses'])];
  const asAdmin = async (a: { id: string; email: string; name: string; role: string }) => { jar = { admin_session: await signAdminToken({ adminId: a.id, email: a.email, name: a.name, role: a.role, mfa: true, sv: 0 }) }; };
  const orders = (courseId: string) => prisma.readerOrder.findMany({ where: { courseId }, orderBy: { createdAt: 'asc' } });
  const allMoves = async () => prisma.moneyMove.count({ where: { course: { slug: { startsWith: TAG } } } });
  const audit = (courseId: string) => prisma.adminAuditLog.findMany({ where: { courseId }, orderBy: { createdAt: 'asc' } });
  const glRow = (v: { progress: { goLive: { key: string; line: string; note?: string; ready: boolean }[] } }) => v.progress.goLive.find(r => r.key === 'reader');
  const step = (v: { progress: { steps: { key: string; state: string }[] } }, k: string) => v.progress.steps.find(x => x.key === k)?.state;
  const admin = { kind: 'admin' as const, adminId: 'x', name: 'x' };
  const offline = (id: string) => prisma.course.update({ where: { id }, data: { active: false, liveStatus: 'building', firstWentLiveAt: null } });

  // ---------- 1. Switches off, as shipped; the sale is gone ----------
  ok('the two switches ship off', READER_LEND_ON === false && READER_REQUIRED === false);
  jar = {};
  ok('off: the owner route is a 404 before any session', (await order({ action: 'request', model: 's700', shipTo: SHIP })).status === 404);
  ok('off: the admin route is a 404 before any session', (await aGet()).status === 404 && (await aPost({ action: 'ordered', orderId: 'x' })).status === 404 && (await aPost({ action: 'request', courseId: A.c.id, model: 's700', shipTo: SHIP })).status === 404);
  await asOwner(A);
  ok('off: a signed-in owner gets 404 too, and nothing is made', (await order({ action: 'request', model: 's700', shipTo: SHIP })).status === 404 && (await orders(A.c.id)).length === 0);
  const off = await sGet();
  ok('off: the setup API has no reader page and Go live no reader row', off.reader === null && !glRow(off) && off.progress.canGoLive === true, off.progress.goLive);
  ok('off: the frame has its pages as before (no "Your card reader")', framePages(false) === FRAME_PAGES && !FRAME_PAGES.some(p => p.id === 'reader') && nextPage('devices') === 'live' && startPage(off as FrameView, 'reader') !== 'reader');
  ok('off: the daily digest has no reader section', (await buildDailyDigest(now)).readers === undefined && !adminDailyDigestEmail(EMPTY_DIGEST).text.includes('Card readers'));
  ok('off: an old-setup course’s gate has no reader check', (await oldGate(O.c.id)).reader === undefined);
  const lib = readFileSync('src/lib/reader-orders.ts', 'utf8');
  const wh = readFileSync('src/app/api/stripe/webhook/route.ts', 'utf8');
  ok('the sale is gone: lib/reader-orders imports neither Stripe nor the ledger, and has no Checkout', !/from '\.\/stripe'|from 'stripe'|money-ledger|recordMove|checkout\.sessions/.test(lib));
  ok('…the webhook has no reader branch (the platform endpoint’s secret stays, for booking-fee refunds and disputes)', !/reader-orders|checkout\.session\.completed|closeRefundedReaderOrder/.test(wh) && wh.includes('process.env.STRIPE_PLATFORM_WEBHOOK_SECRET'));
  const platformSigned = await hook({ id: 'evt_rl_1', object: 'event', type: 'checkout.session.completed', data: { object: { id: 'cs_x', metadata: { kind: 'reader_order' } } } }, process.env.STRIPE_PLATFORM_WEBHOOK_SECRET!);
  const connectSigned = await hook({ id: 'evt_rl_2', object: 'event', type: 'checkout.session.completed', data: { object: { id: 'cs_x', metadata: { kind: 'reader_order' } } } }, process.env.STRIPE_WEBHOOK_SECRET!);
  ok('…a payload signed with neither secret → 400', (await hook({ id: 'evt_rl_3', object: 'event', type: 'checkout.session.completed', data: { object: { id: 'cs_x' } } }, 'whsec_not_ours')).status === 400);
  ok('…a Checkout event, platform-signed or Connect-signed, is acknowledged and does nothing (no order, no ledger)', platformSigned.status === 200 && connectSigned.status === 200 && moneyCalls.length === 0 && (await allMoves()) === 0 && (await prisma.readerOrder.count({ where: { course: { slug: { startsWith: TAG } } } })) === 0);

  // ---------- 2. Access to ask ----------
  readerSwitch.lendOn = () => true;
  jar = {};
  ok('signed out → 401', (await order({ action: 'request', model: 's700', shipTo: SHIP })).status === 401);
  await asStaff(starter);
  ok('a login without settings.edit → 403', (await order({ action: 'request', model: 's700', shipTo: SHIP })).status === 403);
  await asStaff(manager);
  const mgr = await order({ action: 'request', model: 's700', shipTo: SHIP });
  ok('a manager → 403: only the owner asks for the reader', mgr.status === 403 && (await mgr.json()).error === 'Only the course owner can ask for the card reader.' && (await orders(A.c.id)).length === 0);
  await asOwner(A);
  ok('an unknown action → 400; READER-1’s checkout action is gone', (await order({ action: 'checkout', model: 's700', shipTo: SHIP })).status === 400 && (await order({ action: 'confirm', sessionId: 'cs_x' })).status === 400);
  ok('a reader we don’t lend (the M2) → 400', (await order({ action: 'request', model: 'm2', shipTo: SHIP })).status === 400);
  const badShip = await order({ action: 'request', model: 's700', shipTo: { ...SHIP, zip: 'abc' } });
  ok('an address we can’t ship to → 400 with the reason, nothing made', badShip.status === 400 && (await badShip.json()).error === 'Add a 5-digit ZIP code.' && (await orders(A.c.id)).length === 0);
  await asOwner(NS);
  const noStripe = await order({ action: 'request', model: 's700', shipTo: SHIP });
  ok('no Stripe yet → 409 (the reader is registered to the course’s own account)', noStripe.status === 409 && (await orders(NS.c.id)).length === 0);

  // ---------- 3. The request ----------
  await asOwner(A);
  const pageA0 = await sGet();
  ok('the page: no order yet, the course’s address to start from, not passed', pageA0.reader.order === null && pageA0.reader.passed === false && pageA0.reader.defaultShipTo.line1 === '1 Club Rd' && !('taxOn' in pageA0.reader));
  const r1 = await order({ action: 'request', model: 's710', shipTo: SHIP });
  const r1j = await r1.json();
  const [o1] = await orders(A.c.id);
  ok('Request my reader → 200, one order, status requested', r1.status === 200 && r1j.status === 'requested' && r1j.changed === false && (await orders(A.c.id)).length === 1 && o1.status === 'requested', r1j);
  ok('…no price and no payment: priceCents 0, amount 0, no Checkout or PaymentIntent, nothing paid', o1.priceCents === 0 && o1.amountCents === 0 && o1.taxCents === 0 && o1.checkoutSessionId === null && o1.paymentIntentId === null && o1.paidAt === null);
  ok('…held for the course (one open slot), asked by the owner, sent where they said', o1.openKey === A.c.id && o1.orderedById === A.op.id && o1.model === 's710' && o1.shipState === 'NY' && o1.shipLine1 === '12 Fairway Dr');
  ok('…no Stripe call at all, and nothing on the ledger', moneyCalls.length === 0 && locationCreates.length === 0 && (await allMoves()) === 0);
  const pageA1 = await sGet();
  ok('the page shows the request and is passed', pageA1.reader.order.status === 'requested' && pageA1.reader.order.model === 's710' && !!pageA1.reader.order.requestedAt && pageA1.reader.passed === true && pagePassed(pageA1 as FrameView, 'reader'));
  const r2 = await order({ action: 'request', model: 's700', shipTo: { ...SHIP, line2: 'Suite 2' } });
  const [o1b] = await orders(A.c.id);
  ok('pressing again while requested changes the same order (reader and address)', r2.status === 200 && (await r2.json()).changed === true && (await orders(A.c.id)).length === 1 && o1b.id === o1.id && o1b.model === 's700' && o1b.shipLine2 === 'Suite 2');
  await asOwner(B);
  const both = await Promise.all([order({ action: 'request', model: 's700', shipTo: SHIP }), order({ action: 'request', model: 's710', shipTo: SHIP })]);
  ok('two presses at once: one open order', both.every(x => x.status === 200 || x.status === 409) && (await orders(B.c.id)).length === 1 && (await orders(B.c.id))[0].openKey === B.c.id, both.map(x => x.status));
  await asOwner(T);
  ok('a test course may ask too (it shows on its own admin page)', (await order({ action: 'request', model: 's700', shipTo: SHIP })).status === 200);

  // ---------- 4. Admin ----------
  const [oB] = await orders(B.c.id);
  jar = {};
  ok('admin, signed out → 401', (await aGet()).status === 401 && (await aPost({ action: 'ordered', orderId: o1.id })).status === 401);
  await asAdmin(adminSupport);
  ok('admin, support with Courses → 403 for every read and action (manager or above)', (await aGet()).status === 403 && (await aGet(`?courseId=${A.c.id}`)).status === 403
    && (await Promise.all([
      aPost({ action: 'ordered', orderId: o1.id }), aPost({ action: 'shipped', orderId: o1.id }), aPost({ action: 'registered', orderId: o1.id, readerId: 'tmr_x' }),
      aPost({ action: 'cancelled', orderId: o1.id }), aPost({ action: 'returned', orderId: o1.id }), aPost({ action: 'request', courseId: O.c.id, model: 's700', shipTo: SHIP }),
      aPost({ action: 'location', courseId: A.c.id }), aPost({ action: 'register', courseId: A.c.id, code: 'x' }),
    ])).every(r => r.status === 403));
  await asAdmin(adminNoArea);
  const noArea = await aGet();
  ok('admin, a manager without the Courses area → 403 naming the area, for every action too', noArea.status === 403 && (await noArea.json()).code === 'area'
    && (await Promise.all([
      aPost({ action: 'ordered', orderId: o1.id }), aPost({ action: 'shipped', orderId: o1.id }), aPost({ action: 'registered', orderId: o1.id, readerId: 'tmr_x' }),
      aPost({ action: 'cancelled', orderId: o1.id }), aPost({ action: 'returned', orderId: o1.id }), aPost({ action: 'request', courseId: O.c.id, model: 's700', shipTo: SHIP }),
      aPost({ action: 'location', courseId: A.c.id }), aPost({ action: 'register', courseId: A.c.id, code: 'x' }),
    ])).every(r => r.status === 403));
  ok('…and nothing changed, nothing audited, nothing reached Stripe', (await orders(A.c.id))[0].status === 'requested' && (await orders(O.c.id)).length === 0 && (await audit(A.c.id)).length === 0 && locationCreates.length === 0 && readerCreates.length === 0);

  await asAdmin(adminMgr);
  const list = (await (await aGet()).json()).orders as { id: string; courseId: string; status: string; modelName: string; shipTo: string; requestedAt: string; locationId: string; byAdmin: boolean }[];
  const mine = list.filter(o => [A.c.id, B.c.id, T.c.id].includes(o.courseId));
  const rowA = mine.find(o => o.courseId === A.c.id)!;
  ok('Readers to order: the requested orders of real courses (the test course left out)', mine.length === 2 && mine.every(o => o.status === 'requested') && !mine.some(o => o.courseId === T.c.id), mine);
  ok('…with the model, ship-to and requested date; no location yet', rowA.modelName === READERS.s700.name && rowA.shipTo === 'Pine Hollow Pro Shop, 12 Fairway Dr, Suite 2, Troy, NY 12180' && !!rowA.requestedAt && rowA.locationId === '' && rowA.byAdmin === false && !('amountCents' in rowA), rowA);
  const tView = await (await aGet(`?courseId=${T.c.id}`)).json();
  ok('…a test course’s request shows on its own course page', tView.orders.length === 1 && tView.facts.canRequest === false);
  const loc = await aPost({ action: 'location', courseId: A.c.id });
  ok('Make the location: on the course’s own Stripe account, audited once', loc.status === 200 && (await loc.json()).locationId === `tml_${TAG}_a` && locationCreates.length === 1 && locationCreates[0].opts?.stripeAccount === `acct_${TAG}_a` && (await audit(A.c.id)).filter(a => a.action === 'reader_location').length === 1);
  ok('…pressed again: the same location, no second one, no second audit row', (await aPost({ action: 'location', courseId: A.c.id })).status === 200 && locationCreates.length === 1 && (await audit(A.c.id)).filter(a => a.action === 'reader_location').length === 1);

  const digest = (await buildDailyDigest(now)).readers ?? [];
  ok('the daily digest lists readers requested and not ordered (real courses only)', digest.filter(r => r.course.startsWith(TAG)).length === 2 && !digest.some(r => r.course === `${TAG} t`) && digest.find(r => r.course === `${TAG} a`)?.href === `/admin/courses/${A.c.id}?tab=setup`, digest);
  const mail = adminDailyDigestEmail({ ...EMPTY_DIGEST, readers: [{ course: 'Pine Hollow', model: 'Stripe Reader S710', days: 2, href: '/admin/courses/x?tab=setup' }] });
  ok('…worded in the email', mail.text.toLowerCase().includes('card readers to order (1)') && mail.text.includes('Stripe Reader S710 · requested 2 days ago · not ordered yet'), mail.text.slice(0, 900));

  const mo = await aPost({ action: 'ordered', orderId: o1.id, orderNumber: ' HW-1001 ' });
  const oOrd = (await orders(A.c.id))[0];
  ok('Mark ordered (with Stripe’s order number): once, audited', mo.status === 200 && oOrd.status === 'ordered' && !!oOrd.orderedAt && oOrd.stripeOrderNumber === 'HW-1001' && (await audit(A.c.id)).some(a => a.action === 'reader_order_ordered' && a.adminId === adminMgr.id && a.targetId === o1.id));
  ok('…again → 409, no second audit row', (await aPost({ action: 'ordered', orderId: o1.id })).status === 409 && (await audit(A.c.id)).filter(a => a.action === 'reader_order_ordered').length === 1);
  ok('…the digest no longer lists it; the owner can no longer change it', !((await buildDailyDigest(now)).readers ?? []).some(r => r.course === `${TAG} a`));
  await asOwner(A);
  const locked = await order({ action: 'request', model: 's710', shipTo: SHIP });
  ok('…the owner pressing again now → 409, nothing changed', locked.status === 409 && (await orders(A.c.id))[0].model === 's700' && (await orders(A.c.id)).length === 1);
  await asAdmin(adminMgr);

  // Cancel request (B, still requested): closed, slot freed, audited.
  const cx = await aPost({ action: 'cancelled', orderId: oB.id });
  const oBx = (await orders(B.c.id))[0];
  ok('Cancel request: cancelled, slot freed, audited', cx.status === 200 && oBx.status === 'cancelled' && oBx.openKey === null && !!oBx.cancelledAt && (await audit(B.c.id)).some(a => a.action === 'reader_order_cancelled'));
  ok('…again → 409; it can’t be marked ordered, shipped or returned', (await aPost({ action: 'cancelled', orderId: oB.id })).status === 409 && (await aPost({ action: 'ordered', orderId: oB.id })).status === 409 && (await aPost({ action: 'shipped', orderId: oB.id })).status === 409 && (await aPost({ action: 'returned', orderId: oB.id })).status === 409);
  ok('…an unknown order → 404; an unknown mark → 400', (await aPost({ action: 'ordered', orderId: 'nope' })).status === 404 && (await aPost({ action: 'refunded', orderId: o1.id })).status === 400);
  await asOwner(B);
  const afterCancel = await sGet();
  ok('…the owner’s page is back to picking, and they can ask again', afterCancel.reader.order === null && afterCancel.reader.passed === false && (await order({ action: 'request', model: 's700', shipTo: SHIP })).status === 200 && (await orders(B.c.id)).filter(o => o.openKey).length === 1);
  await asAdmin(adminMgr);

  // A: GreenReserve pre-registers the reader to the course's location when it orders it, so it is there BEFORE Mark
  // shipped and can't close the order by itself; admin names it with Mark registered.
  readers = [{ id: 'tmr_pre1', label: 'Pro shop', status: 'offline', device_type: 'stripe_s700', serial_number: 'S7-PRE', location: `tml_${TAG}_a` }];
  ok('Mark registered before it is named → 400; a reader not on the location → 409', (await aPost({ action: 'registered', orderId: o1.id })).status === 400 && (await aPost({ action: 'registered', orderId: o1.id, readerId: 'tmr_elsewhere' })).status === 409 && (await orders(A.c.id))[0].status === 'ordered');
  const ms = await aPost({ action: 'shipped', orderId: o1.id });
  const oShip = (await orders(A.c.id))[0];
  ok('Mark shipped: once, audited, the readers already there noted', ms.status === 200 && oShip.status === 'shipped' && JSON.stringify(oShip.readersAtShip) === '["tmr_pre1"]' && (await audit(A.c.id)).some(a => a.action === 'reader_order_shipped') && (await aPost({ action: 'shipped', orderId: o1.id })).status === 409);
  ok('…a shipped reader can’t be cancelled (it comes back: Mark returned)', (await aPost({ action: 'cancelled', orderId: o1.id })).status === 409);
  await asOwner(A);
  const shippedView = await sGet();
  ok('the pre-registered reader does NOT close the shipped order by itself', shippedView.reader.order.status === 'shipped' && (await orders(A.c.id))[0].status === 'shipped');
  await asAdmin(adminMgr);
  const facts = (await (await aGet(`?courseId=${A.c.id}`)).json()).facts;
  ok('admin’s course page offers that reader for Mark registered (and no new request while one is open)', facts.canRequest === false && facts.candidates.length === 1 && facts.candidates[0].id === 'tmr_pre1' && facts.candidates[0].serial === 'S7-PRE', facts);
  const mr = await aPost({ action: 'registered', orderId: o1.id, readerId: 'tmr_pre1' });
  const oReg = (await orders(A.c.id))[0];
  ok('Mark registered: the order is registered with that reader, slot freed, audited', mr.status === 200 && oReg.status === 'registered' && oReg.readerId === 'tmr_pre1' && !!oReg.registeredAt && oReg.openKey === null && (await audit(A.c.id)).some(a => a.action === 'reader_order_registered'));
  ok('…again → 409', (await aPost({ action: 'registered', orderId: o1.id, readerId: 'tmr_pre1' })).status === 409);

  // ---------- 5. Go live ----------
  // Not required: course B (requested, no reader) and the old-setup course O go live exactly as before.
  await asOwner(B);
  ok('READER_REQUIRED off: no reader row; a v2 course with no reader goes live', !glRow(await sGet()) && (await goLive(B.c.id, admin)).ok === true);
  ok('…and so does an old-setup course', (await goLive(O.c.id, admin)).ok === true);
  await offline(B.c.id); await offline(O.c.id);

  readerSwitch.required = () => true;
  readers = [];
  const reqB = await sGet();
  ok('required, requested and not shipped: "Card reader set up" is Blocking and says why they wait', glRow(reqB)?.line === 'Blocking' && glRow(reqB)?.ready === false && glRow(reqB)?.note === READER_ROW_WAIT && reqB.progress.goLive.find((r: { key: string }) => r.key === 'reader').label === READER_ROW_LABEL && reqB.progress.canGoLive === false && reqB.reader.required === true, glRow(reqB));
  ok('…the row’s Fix opens the reader page, and step 6 is Waiting', reqB.fix.reader === 'reader' && step(reqB, 'devices') === 'waiting');
  ok('…a waiting step 6 does not trap the owner: the reader page is passed, Go live opens', pagePassed(reqB as FrameView, 'reader') && firstOpenPage(reqB as FrameView) === 'live' && lockReason(reqB as FrameView, 'reader') === null);
  await prisma.courseSetup.update({ where: { courseId: B.c.id }, data: { lastReminderAt: null } });
  sent.length = 0;
  const remB = await sendSetupReminder(B.c.id, { sentBy: null });
  ok('…no setup reminder goes while step 6 waits on the reader', !remB.ok && remB.reason === 'nothing_left' && sent.length === 0 && (await nextReminderPreview(B.c.id)) === null, remB);
  const askB = await setupPOST(jpost('http://localhost/api/operator/setup', { action: 'ready' }));
  const askBj = await askB.json();
  ok('…the owner’s We’re ready to go live is refused, naming the row', askB.status === 400 && JSON.stringify(askBj.blocking) === JSON.stringify([READER_ROW_LABEL]), askBj);
  const liveB = await goLive(B.c.id, admin);
  ok('…and admin’s goLive is refused server-side (the course stays offline)', liveB.ok === false && liveB.missing === 'setup' && JSON.stringify(liveB.blocking) === JSON.stringify([READER_ROW_LABEL]) && !(await prisma.course.findUniqueOrThrow({ where: { id: B.c.id } })).active, liveB);

  const N = await mkCourse('n');
  await asOwner(N);
  const reqN = await sGet();
  ok('required, nothing asked for: Blocking, "ask for your card reader", step 6 To do, held on the reader page', glRow(reqN)?.line === 'Blocking' && glRow(reqN)?.note === READER_ROW_ORDER && step(reqN, 'devices') === 'todo' && reqN.reader.passed === false && firstOpenPage(reqN as FrameView) === 'reader' && !pageOpen(reqN as FrameView, 'live') && lockReason(reqN as FrameView, 'reader') === 'Ask for your card reader first, or connect one you already have.');

  // An old-setup course is held too (Cam: "every single course").
  const liveO = await goLive(O.c.id, admin);
  ok('required: an OLD-SETUP course (no CourseSetup row) with no reader is refused, with the same words', liveO.ok === false && liveO.missing === 'setup' && JSON.stringify(liveO.blocking) === JSON.stringify([READER_ROW_LABEL]) && liveO.error === 'Before this course can go live: card reader set up.' && !(await prisma.course.findUniqueOrThrow({ where: { id: O.c.id } })).active, liveO);
  const gO = await oldGate(O.c.id);
  ok('…admin’s old-setup gate says so before Set live (never more hopeful than goLive)', gO.reader === false && oldGateWaiting(gO) === 'the card reader', gO);
  await asAdmin(adminMgr);
  const reqO = await aPost({ action: 'request', courseId: O.c.id, model: 's710', shipTo: SHIP });
  const [oO] = await orders(O.c.id);
  ok('admin asks for a reader for the old-setup course: requested, marked as admin’s, audited, nothing charged', reqO.status === 200 && oO.status === 'requested' && oO.orderedById === `admin:${adminMgr.id}` && oO.priceCents === 0 && (await audit(O.c.id)).some(a => a.action === 'reader_order_requested' && a.adminId === adminMgr.id) && moneyCalls.length === 0);
  ok('…pressed again it changes the same request, audited again', (await aPost({ action: 'request', courseId: O.c.id, model: 's700', shipTo: SHIP })).status === 200 && (await orders(O.c.id)).length === 1 && (await orders(O.c.id))[0].model === 's700' && (await audit(O.c.id)).filter(a => a.action === 'reader_order_requested').length === 2);
  ok('…an unknown course → 404; a missing course → 400', (await aPost({ action: 'request', courseId: 'nope', model: 's700', shipTo: SHIP })).status === 404 && (await aPost({ action: 'request', model: 's700', shipTo: SHIP })).status === 400);
  ok('…still refused while the reader is on its way', (await goLive(O.c.id, admin)).ok === false);
  await aPost({ action: 'location', courseId: O.c.id });
  await aPost({ action: 'shipped', orderId: oO.id });
  ok('the registration code: a manager without Courses → 403', await (async () => { await asAdmin(adminNoArea); const r = await aPost({ action: 'register', courseId: O.c.id, code: 'apple-grape-orange' }); await asAdmin(adminMgr); return r.status === 403 && readerCreates.length === 0; })());
  const reg = await aPost({ action: 'register', courseId: O.c.id, code: 'Apple-Grape-Orange', label: 'Pro shop' });
  const oOreg = (await orders(O.c.id))[0];
  ok('admin enters the code: registered on the COURSE’s Stripe account and location; the order is registered, audited', reg.status === 200 && readerCreates.length === 1 && readerCreates[0].opts?.stripeAccount === `acct_${TAG}_o` && readerCreates[0].params.location === `tml_${TAG}_o` && readerCreates[0].params.registration_code === 'apple-grape-orange' && oOreg.status === 'registered' && oOreg.openKey === null && (await audit(O.c.id)).some(a => a.action === 'reader_register'), readerCreates);
  ok('…the old-setup course now goes live (asked of Stripe in the gate)', (await goLive(O.c.id, admin)).ok === true && (await oldGate(O.c.id)).reader === true);
  await offline(O.c.id);

  // Test courses, v2 and old, are never held.
  await asOwner(T);
  const reqT = await sGet();
  ok('a test course is exempt: no row, not required, goLive passes with no reader', !glRow(reqT) && reqT.reader.required === false && reqT.progress.canGoLive === true && (await goLive(T.c.id, admin)).ok === true);
  ok('…an old-setup test course too', (await goLive(TO.c.id, admin)).ok === true && (await oldGate(TO.c.id)).reader === undefined);

  // A's lent reader (Mark registered above) comes online: Ready.
  readers = [{ id: 'tmr_pre1', label: 'Pro shop', status: 'online', device_type: 'stripe_s700', serial_number: 'S7-PRE', location: `tml_${TAG}_a` }];
  await asOwner(A);
  const readyA = await sGet();
  ok('the lent reader online: Ready, nothing blocks, step 6 no longer waits', glRow(readyA)?.line === 'Ready' && readyA.progress.canGoLive === true && readyA.reader.ready === true && readyA.reader.hasReader === true && step(readyA, 'devices') === 'later', readyA.reader);
  ok('…goLive passes', (await goLive(A.c.id, admin)).ok === true);
  await offline(A.c.id);
  readers = [];
  const gone = await goLive(A.c.id, admin);
  ok('the reader was removed in Stripe: goLive asks Stripe, clears the stamp and refuses', gone.ok === false && JSON.stringify(gone.blocking) === JSON.stringify([READER_ROW_LABEL]) && (await prisma.course.findUniqueOrThrow({ where: { id: A.c.id } })).readerOnlineAt === null);
  const offView = await sGet();
  ok('…with the lent reader still registered and not online: Blocking, "turn your reader on" only once shipped (here: ask)', glRow(offView)?.line === 'Blocking' && [READER_ROW_ORDER, READER_ROW_OFFLINE].includes(glRow(offView)!.note!));

  // A course with its own Stripe reader connects it in Settings (CardReaderCard's route): that meets the requirement.
  const E = await mkCourse('e');
  await prisma.course.update({ where: { id: E.c.id }, data: { terminalLocationId: `tml_${TAG}_e` } });
  await asOwner(E);
  const own = await readersPOST(jpost('http://localhost/api/operator/card-readers', { code: 'kiwi-plum-pear', label: 'Front counter' }));
  const ownView = await sGet();
  ok('a course’s own reader, connected on Settings’ own route: Ready with no request at all, goLive passes', own.status === 200 && (await (await readersGET()).json()).readers.length >= 1 && glRow(ownView)?.line === 'Ready' && ownView.reader.passed === true && ownView.reader.order === null && (await orders(E.c.id)).length === 0 && (await goLive(E.c.id, admin)).ok === true);
  await offline(E.c.id);

  // A course leaves GreenReserve and sends the reader back.
  await asAdmin(adminMgr);
  const ret = await aPost({ action: 'returned', orderId: o1.id });
  const oRet = (await orders(A.c.id))[0];
  ok('Mark returned: the loan is closed, audited', ret.status === 200 && oRet.status === 'returned' && !!oRet.returnedAt && oRet.openKey === null && (await audit(A.c.id)).some(a => a.action === 'reader_order_returned'));
  ok('…again → 409; a requested one can’t be marked returned', (await aPost({ action: 'returned', orderId: o1.id })).status === 409 && (await aPost({ action: 'returned', orderId: (await orders(B.c.id)).find(o => o.openKey)!.id })).status === 409);
  const aHist = (await (await aGet(`?courseId=${A.c.id}`)).json()).orders;
  ok('…the course page keeps its history (returned), and admin may ask for a reader again', aHist.length === 1 && aHist[0].status === 'returned' && !!aHist[0].returnedAt && (await (await aGet(`?courseId=${A.c.id}`)).json()).facts.canRequest === true);
  ok('every admin change on A was audited by the admin who made it', (await audit(A.c.id)).map(a => a.action).filter(a => a.startsWith('reader_')).join(',') === 'reader_location,reader_order_ordered,reader_order_shipped,reader_order_registered,reader_order_returned' && (await audit(A.c.id)).every(a => a.adminId === adminMgr.id));

  // ---------- 6. Nothing charged; rate limit; launch wipe ----------
  ok('nothing was charged anywhere: no money call reached Stripe and no ledger row was written', moneyCalls.length === 0 && (await allMoves()) === 0, moneyCalls);
  ok('the go-live gate and the owner’s page asked Stripe for the readers', listCalls > 0);
  readerSwitch.required = () => false;
  await asOwner(N);
  const tries: number[] = [];
  for (let i = 0; i < 13; i++) tries.push((await order({ action: 'request', model: 'm2', shipTo: SHIP })).status);
  ok('the 13th try in an hour → 429', tries.slice(0, 12).every(x => x === 400) && tries[12] === 429, tries);
  ok('ReaderOrder is in exactly one of the wipe lists (wiped with its course)', (WIPED_TABLES as readonly string[]).includes('ReaderOrder') && !(KEPT_TABLES as readonly string[]).includes('ReaderOrder'));

  readerSwitch.lendOn = () => READER_LEND_ON; readerSwitch.required = () => READER_REQUIRED;
  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

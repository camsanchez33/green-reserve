// Cross-surface consistency (Cam 2026-11-30, the audit that ran the real route handlers on a local DB): the same
// activity must read the same on every surface. One real course (R) and one test course (T), the same activity
// on each, through the real routes and libs, then every surface read and compared:
//   • GreenReserve's fees: Home (todayMoney) == Revenue == the course page's Money tab == Golf Courses profile,
//     the course's all time >= this month (lib/platform-fees, the ledger).
//   • A paid round refunded by cancelling is a PaymentEvent 'refund': the admin golfer record nets it out.
//   • A group that paid separately (split) is one booking on Revenue and the course page.
//   • admin Bookings opens a test course's single booking (the list still leaves it out).
//   • the dashboard's Money strip shows Analytics' ledger Revenue for the same dates.
//   • "today" is the platform / course day, never the UTC day; a tee time gone off today is not "upcoming".
//   • NS-DEF (Cam 2026-11-30): a no-show is a booking marked one — Nora (marked) is 1 no-show everywhere;
//     Una and Sid's group (past, never checked in, not marked) are "not checked in", never no-shows.
//   • a late cancel's "Fee kept" on admin Bookings is the course's fee, as on Revenue.
// Stripe, email and texts are stubbed (no network). Local database only.
// Run: npx tsx scripts/cross-surface-consistency-db-test.ts
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import { readFileSync } from 'fs';

if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? '')) { console.error('Refusing: DATABASE_URL is not a local database.'); process.exit(2); }
process.env.RESEND_API_KEY = '';
for (const k of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER']) delete process.env[k];

// ── next/headers: a cookie jar; resend: no email ──
const jar = new Map<string, string>();
const nextHeaders = require('next/headers');
nextHeaders.cookies = async () => ({ get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n) } : undefined), getAll: () => [...jar].map(([name, value]) => ({ name, value })), has: (n: string) => jar.has(n), set: () => {}, delete: () => {} });
nextHeaders.headers = async () => new Headers({ 'user-agent': 'consistency-test', 'x-forwarded-for': '127.0.0.1', host: 'localhost:3000' });
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };
const resendPath = require.resolve('resend');
require.cache[resendPath] = { id: resendPath, filename: resendPath, loaded: true, exports: {
  Resend: class { emails = { send: async () => ({ data: { id: 'em_test' }, error: null }) }; },
} } as any;
const { NextRequest } = nextServer;

const TAG = 'xsurfacetest';
// One saved card holds one booking (a SetupIntent is rate-limited to one use), so each run's are new.
const RUN = Date.now().toString(36);
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === undefined ? '' : ' — ' + JSON.stringify(detail)}`); if (!ok) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

async function call(mod: any, method: string, url: string, body?: unknown, ctx?: unknown) {
  const req = new NextRequest('http://localhost:3000' + url, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-forwarded-for': `127.0.0.${1 + Math.floor(Math.random() * 250)}` } } : {}) });
  const res = await mod[method](req, ctx);
  const text = await res.text();
  let json: any; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status as number, json };
}

async function mockStripe() {
  const { stripe } = await import('../src/lib/stripe');
  const s = stripe as any;
  let n = 0;
  const pis = new Map<string, any>();
  s.setupIntents.retrieve = async (id: string) => ({ id, status: 'succeeded', customer: 'cus_' + id, payment_method: { id: 'pm_' + id, customer: 'cus_' + id } });
  s.paymentMethods.attach = async () => ({});
  s.paymentMethods.create = async () => ({ id: `pm_${TAG}_clone_${++n}` });
  s.customers.update = async () => ({});
  s.customers.create = async () => ({ id: `cus_${TAG}_${++n}` });
  s.paymentIntents.create = async (p: any) => {
    const pi = { id: `pi_${TAG}_${++n}_${Date.now()}`, amount: p.amount, amount_received: p.amount, application_fee_amount: p.application_fee_amount ?? null, status: 'succeeded', created: Math.floor(Date.now() / 1000), latest_charge: 'ch_' + n, metadata: p.metadata ?? {} };
    pis.set(pi.id, pi); return pi;
  };
  s.paymentIntents.retrieve = async (id: string) => pis.get(id) ?? { id, status: 'succeeded', amount: 0 };
  // lib/stripe reads the charge before a refund (is there an application fee to give back?).
  (await import('./stripe-charge-stub')).stubChargeFacts(id => { const p = pis.get(id); return p ? { amount: p.amount, fee: p.application_fee_amount ?? 0 } : null; });
  s.paymentIntents.search = async () => ({ data: [] });
  s.paymentIntents.list = async () => ({ data: [] });
  s.refunds.create = async (p: any) => ({ id: `re_${TAG}_${++n}_${Date.now()}`, amount: p.amount ?? pis.get(p.payment_intent)?.amount ?? 0, status: 'succeeded' });
  s.refunds.list = async () => ({ data: [] });
  s.balanceTransactions.list = async () => ({ data: [], has_more: false });
  s.payouts.list = async () => ({ data: [], has_more: false, autoPagingToArray: async () => [] });
  s.charges.list = async () => ({ data: [], has_more: false });
  s.applicationFees.list = async () => ({ data: [], has_more: false });
  if (s.tax?.calculations) s.tax.calculations.create = async () => ({ id: `taxcalc_${++n}`, tax_amount_exclusive: 0, amount_total: 0 });
  if (s.tax?.transactions) s.tax.transactions.createFromCalculation = async () => ({ id: `taxtx_${++n}` });
}

async function main() {
  await mockStripe();
  const { prisma } = await import('../src/lib/prisma');
  const cleanup = async () => {
    const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
    if (ids.length) {
      await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
      await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
      await prisma.booking.updateMany({ where: { courseId: { in: ids } }, data: { splitFromId: null } });
      await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
      await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
      await prisma.courseMembership.deleteMany({ where: { courseId: { in: ids } } });
      await prisma.membershipTier.deleteMany({ where: { courseId: { in: ids } } });
      await prisma.course.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
    await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
    await prisma.rateLimit.deleteMany({ where: { key: { contains: TAG } } });
  };
  await cleanup();
  try { await run(prisma); } finally { await cleanup().catch(e => console.error('cleanup failed', e)); await prisma.$disconnect(); }
}

async function run(prisma: typeof import('../src/lib/prisma').prisma) {
  const { signToken } = await import('../src/lib/auth');
  const { signAdminToken } = await import('../src/lib/admin-session');
  const { todayIn, addDaysStr } = await import('../src/lib/course-time');
  const { dayKey, startOfPlatformMonth } = await import('../src/lib/admin-day');
  const { openRegister } = await import('../src/lib/register-open');
  const { collectPayment } = await import('../src/lib/checkin-booking');
  const { markNoShow } = await import('../src/lib/no-show-fee');
  const { payDuesByCard } = await import('../src/lib/dues-payment');
  const { amountsDue } = await import('../src/lib/membership-dues');
  const { golferKey } = await import('../src/lib/golfer-key');
  const { todayMoney } = await import('../src/lib/admin-today');
  const pubBookings = await import('../src/app/api/bookings/route');
  const opBookings = await import('../src/app/api/operator/bookings/route');
  const shopRoute = await import('../src/app/api/operator/bookings/shop/route');
  const analytics = await import('../src/app/api/operator/analytics/route');
  const noShows = await import('../src/app/api/operator/analytics/no-shows/route');
  const moneyOverview = await import('../src/app/api/operator/money/overview/route');
  const opGolfer = await import('../src/app/api/operator/golfers/[key]/route');
  const revenue = await import('../src/app/api/admin/revenue/route');
  const courseDetail = await import('../src/app/api/admin/course-detail/route');
  const directory = await import('../src/app/api/admin/courses/directory/route');
  const adminBookings = await import('../src/app/api/admin/bookings/route');
  const adminGolfers = await import('../src/app/api/admin/golfers/route');
  const txExport = await import('../src/app/api/admin/transactions/export/route');
  const { runAskTool } = await import('../src/lib/admin-ask');
  const { startOfDayKey } = await import('../src/lib/admin-day');

  const tz = 'America/New_York';
  const today = todayIn(tz);
  const yesterday = addDaysStr(today, -1);
  const tomorrow = addDaysStr(today, 1);

  const admin = await prisma.adminUser.create({ data: { email: `${TAG}-admin@test.local`, name: 'Consistency Admin', passwordHash: 'x', role: 'manager' } });
  jar.set('admin_session', await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role: 'manager', mfa: true, sv: 0 } as any));

  const mkCourse = async (key: 'R' | 'T') => {
    const op = await prisma.courseOperator.create({ data: { name: `Op ${key}`, email: `${TAG}-op-${key}@test.local`, password: 'x' } });
    const c = await prisma.course.create({ data: {
      name: `${TAG} ${key === 'R' ? 'Real' : 'Test'}`, slug: `${TAG}-${key.toLowerCase()}`, operatorId: op.id, address: '1 Test Dr', city: 'T', state: 'NJ', zipCode: '07000', holes: 18,
      // 72h, not 24h: tomorrow's tee times (up to ~48h away just after midnight) must always be inside the window, so
      // the late cancel below is late at every hour of the day (24h made it fail from course midnight until 9am).
      liveStatus: 'live', active: true, timezone: tz, cancellationHours: 72, isTest: key === 'T',
      stripeAccountId: `acct_${TAG}_${key}`, stripeAccountActive: true, firstWentLiveAt: new Date(Date.now() - 40 * 86400000),
      lateCancellationFeeCents: 2000, lateFeeTiming: 'late_cancel', publicAdvanceDays: 14,
    } as any });
    const tt: Record<string, string> = {};
    const slots: [string, string, string][] = [
      ['y-0700', yesterday, '07:00'], ['y-0710', yesterday, '07:10'], ['y-0720', yesterday, '07:20'], ['y-0730', yesterday, '07:30'],
      // 00:01 today has always gone off (bar the first minute of the day); 23:58 never has.
      ['t-0001', today, '00:01'], ['t-2358', today, '23:58'],
      ['m-0800', tomorrow, '08:00'], ['m-0900', tomorrow, '09:00'], ['m-1000', tomorrow, '10:00'], ['m-1100', tomorrow, '11:00'], ['m-1200', tomorrow, '12:00'],
    ];
    for (const [k, d, t] of slots) tt[k] = (await prisma.teeTime.create({ data: { courseId: c.id, date: d, time: t, holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 0, status: 'available' } })).id;
    return { op, c, tt };
  };
  const R = await mkCourse('R');
  const T = await mkCourse('T');
  const asOperator = async (x: typeof R) => { jar.set('gr_operator', await signToken({ operatorId: x.op.id, email: x.op.email, sv: 0 } as any)); };
  const email = (who: string, key: string) => `${TAG}-${who}-${key}@test.local`;
  const ids: Record<'R' | 'T', Record<string, string>> = { R: {}, T: {} };

  for (const [key, X] of [['R', R], ['T', T]] as const) {
    await asOperator(X);
    await openRegister(X.c.id, { startingCashCents: 10000 }, 'test', 'open');
    const online = async (slot: string, who: string, players: number) => {
      const r = await call(pubBookings, 'POST', '/api/bookings', { teeTimeId: X.tt[slot], players, golferName: who, golferEmail: email(who, key), golferPhone: '', setupIntentId: `seti_${TAG}${RUN}${key}${slot.replace(/\W/g, '')}`, termsAccepted: true });
      if (r.status !== 200) console.log('online booking', key, slot, r.status, JSON.stringify(r.json));
      return r.json.bookingId as string;
    };
    // A round paid by card at check-in, with a shop item (GreenReserve's 1% shop fee rides it).
    ids[key].olive = await online('m-0800', 'olive', 2);
    const item = await prisma.shopItem.create({ data: { courseId: X.c.id, name: 'Sleeve of balls', priceCents: 1500 } as any });
    await call(shopRoute, 'POST', '/api/operator/bookings/shop', { bookingId: ids[key].olive, shopItemId: item.id, quantity: 1 });
    const ci = await call(opBookings, 'PATCH', '/api/operator/bookings', { id: ids[key].olive, action: 'checkin' });
    if (ci.status !== 200) console.log('checkin', key, ci.status, JSON.stringify(ci.json));
    // Cancelled inside the window: the course's $20 late fee and our $3 booking fee kept.
    ids[key].cal = await online('m-0900', 'cal', 2);
    await call(opBookings, 'PATCH', '/api/operator/bookings', { id: ids[key].cal, action: 'cancel' });
    // Paid ahead (collect payment), then cancelled with the fee waived: the round is refunded.
    ids[key].pat = await online('m-1000', 'pat', 2);
    const col = await collectPayment(ids[key].pat, { type: 'golfer', id: null });
    if ('error' in col) console.log('collect', key, col);
    const cx = await call(opBookings, 'PATCH', '/api/operator/bookings', { id: ids[key].pat, action: 'cancel', waiveFee: true });
    if (cx.status !== 200) console.log('cancel paid', key, cx.status, JSON.stringify(cx.json));
    // A four-ball that pays separately: two split off into their own booking.
    const sp = await call(opBookings, 'POST', '/api/operator/bookings', { teeTimeId: X.tt['m-1100'], golferName: 'Sam Split', golferEmail: email('sam', key), players: 4 });
    ids[key].splitParent = sp.json.bookingId;
    const sp1 = await call(opBookings, 'PATCH', '/api/operator/bookings', { id: ids[key].splitParent, action: 'split', splitPlayers: 2, splitName: 'Sam Friend' });
    if (sp1.status !== 200) console.log('split', key, sp1.status, JSON.stringify(sp1.json));
    ids[key].splitChild = sp1.json.newBookingId;
    // Yesterday: Nora marked a no-show; Una and Sid's group never checked in and nobody marked them.
    const past = (slot: string, who: string, name: string, players: number) => prisma.booking.create({ data: {
      teeTimeId: X.tt[slot], courseId: X.c.id, golferName: name, golferEmail: email(who, key), players, greenFeeTotal: 5000 * players, cartFeeTotal: 0, accessFeeTotal: 0,
      totalAmount: 5000 * players, status: 'confirmed', paymentStatus: 'manual', source: 'phone', createdAt: new Date(Date.now() - 3 * 86400000),
    } as any });
    ids[key].nora = (await past('y-0700', 'nora', 'Nora Noshow', 3)).id;
    await markNoShow(ids[key].nora, { type: 'staff', id: null });
    ids[key].una = (await past('y-0710', 'una', 'Una Unpaid', 2)).id;
    ids[key].sid = (await past('y-0720', 'sid', 'Sid Group', 4)).id;
    // Today: one time gone off (never checked in), one still ahead — the same golfer.
    ids[key].early = (await past('t-0001', 'tess', 'Tess Today', 1)).id;
    ids[key].late = (await past('t-2358', 'tess', 'Tess Today', 1)).id;
    // Marked a no-show, then taken off the sheet (a waived cancel): a cancellation, never a no-show.
    const cnx = await past('y-0730', 'cora', 'Cora Cancelled', 2);
    await prisma.booking.update({ where: { id: cnx.id }, data: { noShowAt: new Date(Date.now() - 86400000), status: 'cancelled', cancelledAt: new Date() } });
    ids[key].cora = cnx.id;
  }
  // Dues paid by card on R: GreenReserve's 1%.
  {
    const tier = await prisma.membershipTier.create({ data: { courseId: R.c.id, name: 'Annual', annualFeeCents: 50000 } as any });
    const m = await prisma.courseMembership.create({ data: { courseId: R.c.id, tierId: tier.id, inviteEmail: email('dues', 'R'), inviteName: 'Dan Dues', status: 'awaiting_payment', paymentStatus: 'unpaid' } as any });
    const full = await prisma.courseMembership.findUniqueOrThrow({ where: { id: m.id }, include: { tier: true } });
    const due = amountsDue(full as any) as any;
    const paid = await payDuesByCard({ membershipId: m.id, courseId: R.c.id, paymentMethodId: `pm_${TAG}_dues`, expectedTotalCents: due.totalCents ?? due.duesCents + due.feeCents, by: 'staff' } as any);
    check('setup: dues paid by card on the real course (a fee that is not a round\'s)', !!(paid as any).ok, paid);
  }
  const ledger = await prisma.moneyMove.findMany({ where: { courseId: R.c.id }, select: { what: true, direction: true, platformFeeCents: true } });
  const ledgerFees = ledger.reduce((t, m) => t + (m.direction === 'out' ? -1 : 1) * m.platformFeeCents, 0);
  check('setup: the real course\'s ledger holds round, shop, late-cancel, refund and dues money with GreenReserve fees on it',
    ['round', 'booking_fee', 'dues', 'late_fee'].every(w => ledger.some(m => m.what === w)) && ledger.some(m => m.direction === 'out') && ledgerFees > 0, ledger);

  // ── 1, 2. GreenReserve's fees: one number on every admin surface ──
  const now = new Date();
  const home = await todayMoney(now, false);
  const rv = (await call(revenue, 'GET', '/api/admin/revenue?period=month')).json;
  const cdR = (await call(courseDetail, 'GET', `/api/admin/course-detail?courseId=${R.c.id}`)).json;
  const cdT = (await call(courseDetail, 'GET', `/api/admin/course-detail?courseId=${T.c.id}`)).json;
  const dirR = (await call(directory, 'GET', `/api/admin/courses/directory?id=${R.c.id}`)).json;
  const dirList = (await call(directory, 'GET', '/api/admin/courses/directory')).json;
  const revR = rv.byCourse?.find((c: any) => c.courseId === R.c.id);
  const monthFees = await prisma.moneyMove.findMany({ where: { courseId: R.c.id, platformFeeCents: { gt: 0 }, at: { gte: startOfPlatformMonth(now), lt: now } }, select: { direction: true, platformFeeCents: true } });
  const ledgerMonth = monthFees.reduce((t, m) => t + (m.direction === 'out' ? -1 : 1) * m.platformFeeCents, 0);
  check('fees: Home "Revenue this month" == the Revenue page (platform-wide)', Math.round(home.current.fees * 100) === rv.revenue?.cents, { home: home.current.fees, revenue: rv.revenue });
  check('fees: the real course on Revenue == its Money tab == Golf Courses == its ledger (dues 1%, shop and booking fees, less refunds)',
    revR?.revenueCents === ledgerMonth && Math.round(cdR.money?.feesThisMonth * 100) === ledgerMonth && dirR.money?.feesCents === ledgerMonth
    && dirList.rows?.find((r: any) => r.id === R.c.id)?.feesCents === ledgerMonth,
    { revenue: revR?.revenueCents, moneyTab: cdR.money?.feesThisMonth, directory: dirR.money?.feesCents, ledgerMonth });
  check('fees: the test course stays out of Revenue (TEST-2) but its own page counts it', !rv.byCourse?.some((c: any) => c.courseId === T.c.id) && Math.round(cdT.money?.feesThisMonth * 100) > 0, { t: cdT.money?.feesThisMonth });
  check('fees: the course page\'s all time is never less than this month', cdR.relationship?.earnedCents >= Math.round(cdR.money?.feesThisMonth * 100) && cdR.relationship?.earnedCents === ledgerFees, { allTime: cdR.relationship?.earnedCents, month: cdR.money?.feesThisMonth });

  // ── 3. A round refunded by cancelling is on the golfer record ──
  const patEvents = await prisma.paymentEvent.findMany({ where: { bookingId: ids.R.pat, kind: 'refund' } });
  const patOut = await prisma.moneyMove.findFirst({ where: { bookingId: ids.R.pat, what: 'round', direction: 'out' } });
  check('refund: cancelling a paid round writes its PaymentEvent refund, with the ledger row\'s Stripe refund id', patEvents.length === 1 && !!patOut && patEvents[0].stripeId === patOut.stripeId && patEvents[0].amountCents === patOut.amountCents, { patEvents, patOut });
  const agPat = (await call(adminGolfers, 'GET', `/api/admin/golfers?guest=${encodeURIComponent(email('pat', 'R'))}`)).json;
  check('refund: the admin golfer record shows it refunded, nothing collected', agPat.golfer?.trust?.refunded === patOut?.amountCents! / 100 && agPat.golfer?.trust?.lifetimeCollected === 0, agPat.golfer?.trust);

  // ── 6. A group that paid separately is one booking ──
  const madeR = await prisma.booking.count({ where: { courseId: R.c.id, status: { in: ['confirmed', 'completed'] }, splitFromId: null, createdAt: { gte: startOfPlatformMonth(now) } } });
  check('split: a split-off part exists (setup)', !!ids.R.splitChild && !!(await prisma.booking.findUnique({ where: { id: ids.R.splitChild } }))?.splitFromId);
  check('split: Revenue "booked" counts the group once', revR?.booked === madeR, { booked: revR?.booked, madeR });
  // The course page counts over its own windows (the last 30 days, all time), not the platform month: on the first days
  // of a month the fixtures made last month fall outside madeR, so compare each figure with its own window.
  const madeWhere = { courseId: R.c.id, status: { in: ['confirmed', 'completed'] }, splitFromId: null };
  const made30R = await prisma.booking.count({ where: { ...madeWhere, createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } } });
  const madeAllR = await prisma.booking.count({ where: madeWhere });
  check('split: the course page\'s 30-day count and all-time count count it once', cdR.bookings30d === made30R && cdR.totalBookings === madeAllR, { b30: cdR.bookings30d, total: cdR.totalBookings, made30R, madeAllR });
  check('split: the Finance page leaves split-off parts out (source)', /b\."splitFromId" IS NULL/.test(read('src/app/api/admin/finance/route.ts')) && /splitFromId: null, createdAt: \{ gte: p\.prior\.start/.test(read('src/app/api/admin/finance/route.ts')));

  // ── 7. One test-course booking opens; the list still leaves test courses out ──
  const one = await call(adminBookings, 'GET', `/api/admin/bookings?id=${ids.T.olive}`);
  check('admin Bookings opens a test course\'s single booking', one.status === 200 && one.json.id === ids.T.olive, one.status);
  const listT = (await call(adminBookings, 'GET', `/api/admin/bookings?q=${encodeURIComponent(TAG + ' Test')}`)).json;
  check('…while the list and its counts still leave the test course out (TEST-2)', listT.rows?.length === 0 && listT.counts?.all === 0, listT.counts);
  check('the course page lists cancelled bookings, labelled', cdR.recentBookings?.some((b: any) => b.id === ids.R.cal && b.status === 'cancelled'));
  check('…each row opens admin Bookings at ?id=', /href=\{`\/admin\/bookings\?id=\$\{encodeURIComponent\(b\.id\)\}`\}/.test(read('src/app/admin/courses/[id]/_parts/BookingsTab.tsx')));

  // ── 9. A late cancel's "Fee kept" is the course's fee ──
  const listR = (await call(adminBookings, 'GET', `/api/admin/bookings?q=${encodeURIComponent(TAG + ' Real')}&filter=cancelled`)).json;
  const calRow = listR.rows?.find((r: any) => r.id === ids.R.cal);
  const calLate = rv.moneyInMotion?.lateCancelFees?.find((r: any) => r.bookingId === ids.R.cal);
  check('late cancel: admin Bookings "Fee kept" is the course\'s $20, as Revenue\'s late fees', calRow?.pay?.short === 'Fee kept' && calRow.amountCents === 2000 && Math.round(calLate?.fee * 100) === 2000, { calRow, calLate });

  // ── 5. The Money strip is Analytics' Revenue for the same dates ──
  await asOperator(R);
  const strip = (await call(moneyOverview, 'GET', '/api/operator/money/overview')).json;
  const an = (await call(analytics, 'GET', `/api/operator/analytics?from=${strip.week.from}&to=${strip.week.to}`)).json;
  check('Money strip paid == Analytics Revenue (the ledger) for the same 7 days', strip.paidCents === an.ledger?.grossCents && strip.paidCents > 0, { strip: strip.paidCents, analytics: an.ledger?.grossCents });

  // ── 4 + NS-DEF. One day basis and one no-show rule ──
  check('day basis: Revenue\'s today is the platform day (as admin Bookings), not the UTC day', rv.moneyInMotion?.todayStr === dayKey(now), { today: rv.moneyInMotion?.todayStr, platform: dayKey(now) });
  const anWeek = (await call(analytics, 'GET', `/api/operator/analytics?from=${yesterday}&to=${today}`)).json;
  const ns = (await call(noShows, 'GET', `/api/operator/analytics/no-shows?from=${yesterday}&to=${today}`)).json;
  check('NS-DEF: Analytics counts the one marked no-show (Nora), not Una or Sid\'s group', anWeek.noShows?.count === 1 && anWeek.noShows.rows?.every((r: any) => r.name === 'Nora Noshow'), anWeek.noShows?.rows);
  check('NS-DEF: the No-shows report counts the same one', ns.totals?.noShows === 1, ns.totals);
  const rec = async (who: string) => (await call(opGolfer, 'GET', '/api/operator/golfers/x', undefined, { params: Promise.resolve({ key: golferKey({ golferEmail: email(who, 'R') }) }) })).json;
  const [nora, una, sid, tess] = await Promise.all([rec('nora'), rec('una'), rec('sid'), rec('tess')]);
  check('NS-DEF: the course golfer record — Nora 1 no-show; Una and Sid not checked in, 0 no-shows',
    nora.counts?.noShows === 1 && una.counts?.noShows === 0 && sid.counts?.noShows === 0 && una.bookings?.[0]?.state === 'not_checked_in' && sid.bookings?.[0]?.state === 'not_checked_in',
    { nora: nora.counts, una: una.bookings, sid: sid.bookings });
  check('day basis: a tee time gone off earlier today is "not checked in", never "upcoming"; the later one is upcoming',
    tess.counts?.upcoming === 1 && tess.bookings?.find((b: any) => b.time === '00:01')?.state === 'not_checked_in' && tess.bookings?.find((b: any) => b.time === '23:58')?.state === 'upcoming', tess.bookings);
  const ag = async (who: string) => (await call(adminGolfers, 'GET', `/api/admin/golfers?guest=${encodeURIComponent(email(who, 'R'))}`)).json.golfer;
  const [aNora, aUna, aSid, aTess] = await Promise.all([ag('nora'), ag('una'), ag('sid'), ag('tess')]);
  check('NS-DEF: the admin golfer strip — Nora 1 no-show; Una and Sid 0', aNora?.trust?.noShows === 1 && aUna?.trust?.noShows === 0 && aSid?.trust?.noShows === 0, { nora: aNora?.trust, una: aUna?.trust, sid: aSid?.trust });
  check('day basis: the admin golfer record calls only the later tee time upcoming (the course\'s day and clock)', aTess?.trust?.upcoming === 1 && aTess.bookings?.find((b: any) => b.teeTime === '00:01')?.notCheckedIn === true, aTess?.trust);
  const nsList = (await call(adminBookings, 'GET', `/api/admin/bookings?q=${encodeURIComponent(TAG + ' Real')}&filter=noshows`)).json;
  check('NS-DEF: admin Bookings\' No-shows is Nora alone', nsList.counts?.noshows === 1 && nsList.rows?.[0]?.id === ids.R.nora, nsList.counts);
  const missed = rv.problems?.missedCheckIn?.filter((m: any) => m.courseId === R.c.id).map((m: any) => m.bookingId) ?? [];
  check('NS-DEF: Revenue\'s missed check-ins are Una and Sid, never the marked no-show', missed.includes(ids.R.una) && missed.includes(ids.R.sid) && !missed.includes(ids.R.nora), missed);
  const aCora = await ag('cora');
  const cora = await rec('cora');
  check('NS-DEF: a marked booking later cancelled is not a no-show anywhere (admin strip, course record, admin Bookings, Analytics)',
    aCora?.trust?.noShows === 0 && aCora.bookings?.[0]?.noShow === false && cora.counts?.noShows === 0 && cora.bookings?.[0]?.state !== 'no_show'
    && !nsList.rows?.some((r: any) => r.id === ids.R.cora) && anWeek.noShows?.count === 1, { aCora: aCora?.trust, cora: cora.counts });

  // ── The transactions export: a paid-ahead round refunded on cancel nets to zero; a checked-in round once ──
  {
    const csv = (await (await txExport.GET(new NextRequest('http://localhost:3000/api/admin/transactions/export?period=month'))).text()).split('\n').slice(2);
    const cells = (line: string) => { const out: string[] = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const ch = line[i]; if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
    const rowsFor = (id: string) => csv.map(cells).filter(c => c[16] === id);
    const pat = rowsFor(ids.R.pat), olive = rowsFor(ids.R.olive);
    const sum = (rs: string[][], col: number) => Math.round(rs.reduce((t, c) => t + Number(c[col]) * 100, 0));
    check('export: Pat (paid ahead, refunded on cancel) has the charge and the refund, netting to zero, GreenReserve\'s part too',
      pat.filter(c => c[1] === 'round_charge').length === 1 && pat.filter(c => c[1] === 'refund').length === 1 && sum(pat, 8) === 0 && sum(pat, 12) === 0, pat.map(c => [c[1], c[8], c[12]]));
    check('export: a checked-in card round appears once, never twice', olive.filter(c => c[1] === 'round_charge').length === 1, olive.map(c => [c[1], c[8]]));

    // A round paid ahead ten days ago and checked in today: one charge, in the export of the day it was charged —
    // before and after the check-in. A dispute's bank movements on it never add a charge row.
    const exportRows = async (from: string, to: string, id: string) =>
      (await (await txExport.GET(new NextRequest(`http://localhost:3000/api/admin/transactions/export?from=${from}&to=${to}`))).text()).split('\n').slice(2).map(cells).filter(c => c[16] === id && c[1] === 'round_charge');
    const paidOn = new Date(Date.now() - 10 * 86400000);
    const dayA = paidOn.toISOString().slice(0, 10), dayB = new Date().toISOString().slice(0, 10);
    const pi = `pi_${TAG}_${RUN}_ahead`;
    const early = await prisma.booking.create({ data: {
      teeTimeId: R.tt['m-1200'], courseId: R.c.id, golferName: 'Abe Ahead', golferEmail: email('abe', 'R'), players: 2, greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300,
      totalAmount: 10300, status: 'confirmed', paymentStatus: 'paid', roundPaymentIntentId: pi, paidAt: paidOn, source: 'online', createdAt: new Date(paidOn.getTime() - 86400000),
    } as any });
    await prisma.moneyMove.create({ data: { courseId: R.c.id, at: paidOn, what: 'round', direction: 'in', method: 'card', account: 'course', amountCents: 10300, platformFeeCents: 300, stripeId: pi, bookingId: early.id } });
    const before = [(await exportRows(dayA, dayA, early.id)).length, (await exportRows(dayB, dayB, early.id)).length];
    await prisma.booking.update({ where: { id: early.id }, data: { status: 'completed', checkedInAt: new Date() } });
    const after = [(await exportRows(dayA, dayA, early.id)).length, (await exportRows(dayB, dayB, early.id)).length];
    check('export: a paid-ahead round stays in the period it was charged, before and after check-in (one $103 charge, never two)', before.join() === '1,0' && after.join() === '1,0', { before, after });
    await prisma.moneyMove.createMany({ data: [
      { courseId: R.c.id, at: new Date(), what: 'round', direction: 'out', method: 'card', account: 'course', amountCents: 10300, platformFeeCents: 0, stripeId: `dp_${TAG}_${RUN}:withdrawn`, bookingId: early.id },
      { courseId: R.c.id, at: new Date(), what: 'round', direction: 'in', method: 'card', account: 'course', amountCents: 10300, platformFeeCents: 0, stripeId: `dp_${TAG}_${RUN}:reinstated`, bookingId: early.id },
    ] });
    const disputed = [(await exportRows(dayA, dayA, early.id)).length, (await exportRows(dayB, dayB, early.id)).length];
    check('export: a dispute withdrawn and won adds no charge row', disputed.join() === '1,0', disputed);
  }

  // ── Admin Ask's fees agree with Home (the ledger) ──
  {
    const ask = JSON.parse((await runAskTool('bookings_by_course', { from: yesterday, to: today }, 'manager')).content);
    const askR = ask.courses?.find((c: any) => c.course === R.c.name);
    const win = await prisma.moneyMove.findMany({ where: { courseId: R.c.id, platformFeeCents: { gt: 0 }, at: { gte: startOfDayKey(yesterday)!, lt: startOfDayKey(addDaysStr(today, 1))! } }, select: { direction: true, platformFeeCents: true } });
    const cents = win.reduce((t, m) => t + (m.direction === 'out' ? -1 : 1) * m.platformFeeCents, 0);
    check('Ask: a course\'s fees collected are the ledger\'s for those days (Home\'s definition)', Math.round(askR?.feesCollected * 100) === cents && cents > 0, { ask: askR?.feesCollected, cents });
  }
  check('day keys: month 00/13, day 00 and impossible days are refused; real ones, leap days included, are not',
    ['2026-13-01', '2026-00-10', '2026-02-30', '2026-04-31', '2026-11-00', 'x'].every(k => startOfDayKey(k) === null) && !!startOfDayKey('2028-02-29') && !!startOfDayKey(today));
  check('NS-DEF: one shared helper (lib/no-show-def) behind every surface (source)',
    ['src/lib/analytics.ts', 'src/lib/analytics-page.ts', 'src/lib/golfer-record.ts', 'src/lib/money-problems.ts', 'src/app/api/admin/golfers/route.ts', 'src/app/api/admin/golfers/list.ts'].every(f => /from '(\.\/|@\/lib\/)no-show-def'/.test(read(f))));
}

main().catch(e => { console.error(e); failed++; }).finally(() => { console.log(failed ? `\n${failed} FAILED` : '\nALL PASS'); process.exit(failed ? 1 : 0); });

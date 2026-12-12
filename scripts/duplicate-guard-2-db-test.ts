// DUP-GUARD-2 (Cam 2026-12-11, "Yes, guard all of them"): the seconds-apart duplicate guard #700 gave the tee
// sheet's Add booking and pay links now covers admin's Add booking and receipts, through the REAL routes, with the
// same mechanisms (no second copy):
//  admin Add booking (POST /api/admin/tee-sheet): the same tee time, golfer name and party made in the last 2 minutes
//    is refused 409 duplicate_booking (lib/claim-tee-time findCounterRepeat, inside the claim), unless admin sends
//    allowDuplicate exactly true ("Add it anyway"). The admin form now sends the fields the route reads.
//  round receipt (PATCH /api/operator/bookings send_receipt) and register sale receipt (PATCH
//    /api/operator/shop-sales receipt): the same receipt to the same number or address within 2 minutes is refused
//    409 just_sent before it is counted or sent (lib/send-caps claimSendOnce); a corrected address goes; a send that
//    definitely didn't go gives the claim back; one whose fate is unknown keeps it. At the same instant, one goes.
// (Register walk-ins have had the guard since #704: scripts/register-submit-db-test.ts.)
// Real database. Run: npx tsx scripts/duplicate-guard-2-db-test.ts
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
import { readFileSync } from 'fs';

process.env.RESEND_API_KEY = 're_test';
Object.assign(process.env, { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'test', TWILIO_FROM_NUMBER: '+12025550100' });

let jar: Record<string, string> = {};
const nextHeaders = require('next/headers');
nextHeaders.cookies = async () => ({ get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined), getAll: () => [], has: (n: string) => n in jar, set: () => {} });
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };
// No provider is reached. A send "goes" unless `refuse` says how it fails: 'definite' (4xx) or 'ambiguous' (no answer).
let refuse: false | 'definite' | 'ambiguous' = false;
const sends: { via: 'email' | 'sms'; to: string; html?: string }[] = [];
const resendPath = require.resolve('resend');
require.cache[resendPath] = { id: resendPath, filename: resendPath, loaded: true, exports: {
  Resend: class { emails = { send: async (o: { to: string; html?: string }) => { sends.push({ via: 'email', to: String(o.to), html: String(o.html ?? '') }); await new Promise(r => setTimeout(r, 30)); return refuse === 'definite' ? { data: null, error: { name: 'validation_error', message: 'refused (test)', statusCode: 422 } } : refuse === 'ambiguous' ? { data: null, error: { name: 'application_error', message: 'Unable to fetch data (test)', statusCode: null } } : { data: { id: 'em_test' }, error: null }; } }; },
} } as any;
const twilioPath = require.resolve('twilio');
const fakeTwilio = () => ({ messages: { create: async (o: { to: string }) => { sends.push({ via: 'sms', to: String(o.to) }); await new Promise(r => setTimeout(r, 30)); if (refuse === 'definite') throw Object.assign(new Error('refused (test)'), { status: 400 }); if (refuse === 'ambiguous') throw new Error('socket hang up (test)'); return { sid: 'SM_test', status: 'queued' }; } } });
require.cache[twilioPath] = { id: twilioPath, filename: twilioPath, loaded: true, exports: Object.assign(fakeTwilio, { default: fakeTwilio, __esModule: true }) } as any;
const { NextRequest } = nextServer;

// Loaded after the mocks above (a static import would be hoisted above them and load the real providers).
const { prisma } = require('../src/lib/prisma') as typeof import('../src/lib/prisma');
const { signToken } = require('../src/lib/auth') as typeof import('../src/lib/auth');
const { signAdminToken } = require('../src/lib/admin-session') as typeof import('../src/lib/admin-session');
const { sendOnceKey, PAY_LINK_REPEAT_SECONDS, payLinkOnceKey } = require('../src/lib/send-caps') as typeof import('../src/lib/send-caps');
const { recordSmsConsent } = require('../src/lib/sms-consent') as typeof import('../src/lib/sms-consent');
const bookingsRoute = require('../src/app/api/operator/bookings/route');
const shopRoute = require('../src/app/api/operator/shop-sales/route');
const adminTeeSheet = require('../src/app/api/admin/tee-sheet/route');
const adminGolfers = require('../src/app/api/admin/golfers/route');

const TAG = 'dupguard2dbtest';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

async function call(mod: any, path: string, method: 'POST' | 'PATCH', body: unknown) {
  const res = await mod[method](new NextRequest(`http://localhost${path}`, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  let json: any = null; try { json = await res.json(); } catch { /* none */ }
  return { status: res.status as number, json };
}

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  const bookingIds = (await prisma.booking.findMany({ where: { courseId: { in: ids } }, select: { id: true } })).map(b => b.id);
  const saleIds = (await prisma.shopSale.findMany({ where: { courseId: { in: ids } }, select: { id: true } })).map(s => s.id);
  await prisma.rateLimit.deleteMany({ where: { OR: [...[...ids, ...bookingIds, ...saleIds].map(id => ({ key: { contains: id } }))] } });
  await prisma.sentMessage.deleteMany({ where: { OR: [{ courseId: { in: ids } }, { bookingId: { in: bookingIds } }] } });
  await prisma.shortLink.deleteMany({ where: { courseId: { in: ids } } }).catch(() => {});
  await prisma.shopSale.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.adminAuditLog.deleteMany({ where: { courseId: { in: ids } } }).catch(() => {});
  await prisma.adminAuditLog.deleteMany({ where: { targetId: { in: bookingIds } } }).catch(() => {});
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.smsConsent.deleteMany({ where: { phone: { startsWith: '+120255514' } } });
}

(async () => {
  // ── Source guards ──
  const bookings = read('src/app/api/operator/bookings/route.ts');
  const shop = read('src/app/api/operator/shop-sales/route.ts');
  const admin = read('src/app/api/admin/tee-sheet/route.ts');
  const form = read('src/app/admin/courses/[id]/_parts/useCourseDetail.tsx');
  for (const via of ['sms', 'email'] as const) {
    const at = bookings.indexOf(`claimSendOnce('receipt', id, '${via}'`);
    const cap = bookings.indexOf(`kind: 'receipt', via: '${via}'`);
    const send = via === 'sms' ? bookings.indexOf('await sendSms(to, roundReceiptText(') : bookings.indexOf('await sendRoundReceiptLinkEmail(');
    ok(`round receipt (${via}): the claim is taken before the hourly caps and before anything is sent`, at > 0 && at < cap && at < send);
  }
  {
    const at = shop.indexOf("claimSendOnce('shop_receipt', id, via,");
    ok('sale receipt: the claim is taken before the hourly caps and before anything is sent', at > 0 && at < shop.indexOf('shop-receipt:course:') && at < shop.indexOf('await sendSms(phone, shopReceiptText(') && at < shop.indexOf('await sendShopReceiptEmail('));
  }
  ok('admin Add booking: refuses a repeat unless allowDuplicate is exactly true', /refuseRepeat: allowDuplicate !== true/.test(admin));
  ok('admin form: sends golferName / golferEmail / golferPhone (the names the route reads)', /golferName: manualForm\.name/.test(form) && /golferEmail: manualForm\.email/.test(form));
  {
    const sendTry = shop.indexOf("await sendSms(phone, shopReceiptText(");
    const urlAt = shop.indexOf('await shopReceiptUrl(g.session.courseId, s.id)');
    const innerTry = shop.lastIndexOf('try {', sendTry);
    ok('sale receipt: the receipt link is made before the send’s try (a database error there gives the claim back)', urlAt > 0 && urlAt < innerTry);
  }
  ok('admin resend receipt: guarded with the same claim', /claimSendOnce\('receipt', booking\.id, 'email', booking\.golferEmail\)/.test(read('src/app/api/admin/golfers/route.ts')));
  ok('pay links keep their claim key (no change for #700)', payLinkOnceKey('b1', 'sms') === 'send:once:pay_link:sms:b1' && sendOnceKey('pay_link', 'b1', 'email') === 'send:once:pay_link:email:b1');

  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'Dup2 Owner', email: `${TAG}+a@t.local`, password: 'x', emailVerified: true } });
  const course = await prisma.course.create({ data: { name: 'Dup2 course', slug: `${TAG}-a`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: 'UTC', liveStatus: 'live', active: true } });
  const asOwner = await signToken({ operatorId: op.id, email: op.email, sv: 0 });
  const adm = await prisma.adminUser.create({ data: { name: `${TAG} admin`, email: `${TAG}+admin@t.local`, passwordHash: 'x', role: 'manager', active: true, areas: ['courses', 'golfers'], areasSetAt: new Date() } });
  const asAdmin = await signAdminToken({ adminId: adm.id, email: adm.email, name: adm.name, role: 'manager', mfa: true, sv: 0 });

  let n = 0;
  const slot = () => prisma.teeTime.create({ data: { courseId: course.id, date: '2031-08-01', time: `${String(6 + Math.floor(n / 6)).padStart(2, '0')}:${n++ % 6}0`, holes: 18, greenFeeCents: 4000, cartFeeCents: 0, playersAvailable: 8, playersBooked: 0, status: 'available' } });

  // ── admin Add booking ──
  jar = { admin_session: asAdmin };
  {
    const t = await slot();
    const add = (extra: Record<string, unknown> = {}) => call(adminTeeSheet, '/api/admin/tee-sheet', 'POST', { teeTimeId: t.id, golferName: 'Ann Admin', golferEmail: 'ann@example.com', players: 2, ...extra });
    const count = () => prisma.booking.count({ where: { teeTimeId: t.id, status: { not: 'cancelled' } } });
    const a = await add();
    const b = await add({ golferName: ' ann   ADMIN ' });
    ok('admin: the first books, the same booking again is 409 duplicate_booking', a.status === 200 && b.status === 409 && b.json?.code === 'duplicate_booking' && b.json?.error === 'This looks like the same booking made a moment ago.' && (await count()) === 1, { a, b });
    ok('…the refused repeat took no spots', (await prisma.teeTime.findUniqueOrThrow({ where: { id: t.id } })).playersBooked === 2);
    const c = await add({ allowDuplicate: true });
    ok('admin: allowDuplicate true ("Add it anyway") books the second group', c.status === 200 && (await count()) === 2, c);
    const d = await add({ allowDuplicate: 'true' });
    ok('admin: allowDuplicate must be exactly true', d.status === 409 && d.json?.code === 'duplicate_booking', d);
    const e = await add({ players: 3 });
    ok('admin: a different party size is a different booking', e.status === 200, e);
    await prisma.booking.updateMany({ where: { teeTimeId: t.id }, data: { createdAt: new Date(Date.now() - 3 * 60_000) } });
    await prisma.teeTime.update({ where: { id: t.id }, data: { playersAvailable: 20 } });
    const f = await add();
    ok('admin: after two minutes the same booking goes', f.status === 200, f);
  }
  {
    const t = await slot();
    const add = () => call(adminTeeSheet, '/api/admin/tee-sheet', 'POST', { teeTimeId: t.id, golferName: 'Bo Same', golferEmail: 'bo@example.com', players: 1 });
    const [x, y] = await Promise.all([add(), add()]);
    const st = [x.status, y.status].sort();
    ok('admin: two at the same instant: one books, the other is 409 duplicate_booking', st[0] === 200 && st[1] === 409 && (await prisma.booking.count({ where: { teeTimeId: t.id } })) === 1, { x, y });
  }

  // ── round receipts ──
  jar = { gr_operator: asOwner };
  let pn = 0;
  const paid = async () => {
    const phone = `+120255514${String(pn).padStart(2, '0')}`;
    await recordSmsConsent(phone, 'opt_in', { method: 'web_booking' } as any);
    const t = await slot();
    return prisma.booking.create({ data: { teeTimeId: t.id, courseId: course.id, golferName: 'Rita Receipt', golferEmail: `${TAG}+g${pn++}@example.com`, golferPhone: phone, players: 1, greenFeeTotal: 4000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 4000, status: 'confirmed', paymentStatus: 'paid_offline', source: 'phone', checkInToken: `tok-${TAG}-${pn}-${Date.now()}` } });
  };
  const receipt = (id: string, via: 'sms' | 'email', to?: string) => call(bookingsRoute, '/api/operator/bookings', 'PATCH', { id, action: 'send_receipt', via, ...(to ? { to } : {}) });
  for (const via of ['email', 'sms'] as const) {
    {
      const b = await paid();
      const before = sends.length;
      const a = await receipt(b.id, via);
      const again = await receipt(b.id, via);
      ok(`round receipt ${via}: the first sends, the same again is 409 just_sent, one send`, a.status === 200 && again.status === 409 && again.json?.code === 'just_sent' && again.json?.error === 'This receipt was just sent.' && sends.length - before === 1, { a, again });
      const used = await prisma.rateLimit.findUnique({ where: { key: `send:receipt:${via}:booking:${b.id}` } });
      ok(`round receipt ${via}: the refused repeat used none of the hourly cap`, used?.count === 1, used);
      const other = await receipt(b.id, via, via === 'sms' ? '+12025551499' : 'someone.else@example.com');
      if (via === 'sms') await recordSmsConsent('+12025551499', 'opt_in', { method: 'web_booking' } as any);
      const other2 = via === 'sms' ? await receipt(b.id, via, '+12025551499') : other;
      ok(`round receipt ${via}: a different ${via === 'sms' ? 'number' : 'address'} is a different send and goes`, other2.status === 200, { other, other2 });
      const key = sendOnceKey('receipt', b.id, via, via === 'sms' ? b.golferPhone : b.golferEmail);
      await prisma.rateLimit.update({ where: { key }, data: { windowStart: new Date(Date.now() - (PAY_LINK_REPEAT_SECONDS + 5) * 1000) } });
      const later = await receipt(b.id, via);
      ok(`round receipt ${via}: after two minutes the same send goes again`, later.status === 200, later);
    }
    {
      const b = await paid();
      const before = sends.length;
      const [x, y] = await Promise.all([receipt(b.id, via), receipt(b.id, via)]);
      const st = [x.status, y.status].sort();
      ok(`round receipt ${via}: two at the same instant send once`, st[0] === 200 && st[1] === 409 && sends.length - before === 1, { x, y });
    }
    {
      const b = await paid();
      refuse = 'definite';
      const r1 = await receipt(b.id, via);
      refuse = false;
      const r2 = await receipt(b.id, via);
      ok(`round receipt ${via}: a send the provider refused gives its claim back (a retry goes)`, r1.status === 502 && /didn’t send/.test(r1.json?.error ?? '') && r2.status === 200, { r1, r2 });
    }
    {
      const b = await paid();
      refuse = 'ambiguous';
      const r1 = await receipt(b.id, via);
      refuse = false;
      const r2 = await receipt(b.id, via);
      ok(`round receipt ${via}: a send whose fate is unknown keeps its claim (a fast retry is refused)`, r1.status === 502 && /couldn’t confirm/.test(r1.json?.error ?? '') && r2.status === 409 && r2.json?.code === 'just_sent', { r1, r2 });
    }
  }

  // ── register sale receipts ──
  const sale = () => prisma.shopSale.create({ data: { courseId: course.id, status: 'paid_card', totalCents: 2500, paidAt: new Date(), customerEmail: `${TAG}+buyer@example.com` } });
  const saleReceipt = (id: string, via: 'sms' | 'email', to?: string) => call(shopRoute, '/api/operator/shop-sales', 'PATCH', { id, action: 'receipt', via, ...(to ? { to } : {}) });
  await recordSmsConsent('+12025551450', 'opt_in', { method: 'web_booking' } as any);
  for (const via of ['email', 'sms'] as const) {
    const to = via === 'sms' ? '+12025551450' : undefined;
    {
      const s = await sale();
      const before = sends.length;
      const a = await saleReceipt(s.id, via, to);
      const again = await saleReceipt(s.id, via, to);
      ok(`sale receipt ${via}: the first sends, the same again is 409 just_sent, one send`, a.status === 200 && again.status === 409 && again.json?.code === 'just_sent' && sends.length - before === 1, { a, again });
      const used = await prisma.rateLimit.findUnique({ where: { key: `shop-receipt:sale:${s.id}` } });
      ok(`sale receipt ${via}: the refused repeat used none of the hourly cap`, used?.count === 1, used);
      const other = await saleReceipt(s.id, via, via === 'sms' ? '+12025551499' : 'other.buyer@example.com');
      ok(`sale receipt ${via}: a corrected ${via === 'sms' ? 'number' : 'address'} goes`, other.status === 200, other);
    }
    {
      const s = await sale();
      const before = sends.length;
      const [x, y] = await Promise.all([saleReceipt(s.id, via, to), saleReceipt(s.id, via, to)]);
      const st = [x.status, y.status].sort();
      ok(`sale receipt ${via}: two at the same instant send once`, st[0] === 200 && st[1] === 409 && sends.length - before === 1, { x, y });
    }
    {
      const s = await sale();
      refuse = 'definite';
      const r1 = await saleReceipt(s.id, via, to);
      refuse = false;
      const r2 = await saleReceipt(s.id, via, to);
      ok(`sale receipt ${via}: a refused send gives its claim back`, r1.status === 502 && r2.status === 200, { r1, r2 });
    }
    {
      const s = await sale();
      refuse = 'ambiguous';
      const r1 = await saleReceipt(s.id, via, to);
      refuse = false;
      const r2 = await saleReceipt(s.id, via, to);
      ok(`sale receipt ${via}: a send whose fate is unknown keeps its claim`, r1.status === 502 && /couldn’t confirm/.test(r1.json?.error ?? '') && r2.status === 409, { r1, r2 });
    }
  }
  {
    const s = await sale();
    const before = sends.length;
    const a = await saleReceipt(s.id, 'sms', '+12025551450');
    const b = await saleReceipt(s.id, 'sms', '(202) 555-1450');
    ok('sale receipt: one number typed two ways is the same destination (the second is just_sent)', a.status === 200 && b.status === 409 && b.json?.code === 'just_sent' && sends.length - before === 1, { a, b });
  }
  {
    const s = await sale();
    const bad = await saleReceipt(s.id, 'email', 'not-an-address');
    const good = await saleReceipt(s.id, 'email', 'not-an-address');
    ok('sale receipt: a bad address is refused 400 and gives its claim back (the same typo gets the same 400, not just_sent)', bad.status === 400 && good.status === 400, { bad, good });
  }

  // ── admin's Resend receipt ──
  jar = { admin_session: asAdmin };
  {
    const t = await slot();
    const b = await prisma.booking.create({ data: { teeTimeId: t.id, courseId: course.id, golferName: 'Ada Admin', golferEmail: `${TAG}+ada@example.com`, players: 1, greenFeeTotal: 4000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 4000, status: 'completed', paymentStatus: 'paid', source: 'online', checkInToken: `tok-${TAG}-ada-${Date.now()}` } });
    const resend = () => call(adminGolfers, '/api/admin/golfers', 'POST', { bookingId: b.id, action: 'resend_receipt' });
    const before = sends.length;
    const [x, y] = await Promise.all([resend(), resend()]);
    const st = [x.status, y.status].sort();
    ok('admin Resend receipt: a double click sends once, the other is 409 just_sent', st[0] === 200 && st[1] === 409 && [x, y].some(r => r.json?.code === 'just_sent') && sends.length - before === 1, { x, y });
    await prisma.rateLimit.deleteMany({ where: { key: { contains: b.id } } });
    refuse = 'definite';
    const r1 = await resend();
    refuse = false;
    const r2 = await resend();
    ok('admin Resend receipt: a refused send gives its claim back', r1.status === 502 && r2.status === 200, { r1, r2 });
  }

  // ── admin's Resend confirmation (audit 2026-12-11): the price the golfer's own confirmation gave, range tax included ──
  {
    await prisma.course.update({ where: { id: course.id }, data: { shopTaxOn: true } });
    const bucket = [{ itemId: 'item-test', name: 'Large bucket', balls: 100, unitCents: 1000, qty: 1, taxed: true }];
    const mk = async (tag: string, shopTaxCents: number, shopTaxCalculationId: string) => prisma.booking.create({ data: { teeTimeId: (await slot()).id, courseId: course.id, golferName: `Rae ${tag}`, golferEmail: `${TAG}+rae-${tag}@example.com`, players: 1,
      greenFeeTotal: 4000, cartFeeTotal: 0, rangeBallsTotal: 1000, rangeBuckets: bucket, shopTaxCents, shopTaxCalculationId, accessFeeTotal: 0, totalAmount: 5000, status: 'confirmed', source: 'online', checkInToken: `tok-${TAG}-rae-${tag}-${Date.now()}` } });
    const confirm = async (id: string) => { const before = sends.length; const r = await call(adminGolfers, '/api/admin/golfers', 'POST', { bookingId: id, action: 'resend_confirmation' }); return { r, html: sends.slice(before).map(x => x.html).join('') }; };
    const quoted = await confirm((await mk('quoted', 80, 'taxcalc_test')).id);
    ok('admin Resend confirmation: the round plus its range buckets\u2019 tax ($50.80), as the golfer was told', quoted.r.status === 200 && quoted.html.includes('$50.80') && !quoted.html.includes('plus sales tax'), quoted.r);
    const later = await confirm((await mk('later', 0, '')).id);
    ok('admin Resend confirmation: an unquoted range tax reads "plus sales tax"', later.r.status === 200 && later.html.includes('$50.00 plus sales tax'), later.r);
    const paid = await mk('paid', 0, '');
    await prisma.booking.update({ where: { id: paid.id }, data: { paymentStatus: 'paid' } }); // paid on the pay link, still confirmed
    const paidR = await confirm(paid.id);
    ok('admin Resend confirmation: a paid round never reads "plus sales tax"', paidR.r.status === 200 && paidR.html.includes('$50.00') && !paidR.html.includes('plus sales tax'), paidR.r);
    const stale = await mk('stale', 80, 'taxcalc_test');
    await prisma.course.update({ where: { id: course.id }, data: { shopTaxOn: false } });
    const staleR = await confirm(stale.id);
    ok('admin Resend confirmation: an open round\u2019s stored tax is dropped once the course turns tax off', staleR.r.status === 200 && staleR.html.includes('$50.00') && !staleR.html.includes('$50.80'), staleR.r);
    const paidTax = await mk('paidtax', 80, 'taxcalc_test');
    await prisma.booking.update({ where: { id: paidTax.id }, data: { paymentStatus: 'paid' } });
    const paidTaxR = await confirm(paidTax.id);
    ok('admin Resend confirmation: a paid round keeps the tax it was charged after the course turns tax off', paidTaxR.r.status === 200 && paidTaxR.html.includes('$50.80'), paidTaxR.r);
  }

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });

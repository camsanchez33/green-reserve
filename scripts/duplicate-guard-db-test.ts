// DUPLICATE-GUARD (Build 2026-12-08, backing the Caddie confirm-once fix): nothing on the server refused an exact
// duplicate made seconds apart. Now, through the REAL routes:
//  add_booking (POST /api/operator/bookings): the same course, tee time, golfer name (trimmed, spaces collapsed, any
//    case), party size and source, still live and made in the last 2 minutes, is refused 409 duplicate_booking —
//    sequential or at the same instant — unless staff send allowDuplicate ("Add it anyway"). An assistant card can
//    never carry allowDuplicate (BODY_RULES).
//  send_pay_link (PATCH): the same booking's pay link on the same channel within 2 minutes is refused 409 just_sent,
//    before any text or email goes — sequential or at the same instant; a send that didn't go gives its claim back.
// Real database. Run: npx tsx scripts/duplicate-guard-db-test.ts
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
// Email and texts: no provider is reached. A send "goes" unless `refuse` says how it fails: 'definite' (the provider
// answered 4xx) or 'ambiguous' (no answer: a timeout, a dropped connection). Each attempt is counted.
let refuse: false | 'definite' | 'ambiguous' = false;
const sends: { via: 'email' | 'sms'; to: string }[] = [];
const resendPath = require.resolve('resend');
require.cache[resendPath] = { id: resendPath, filename: resendPath, loaded: true, exports: {
  Resend: class { emails = { send: async (o: { to: string }) => { sends.push({ via: 'email', to: String(o.to) }); await new Promise(r => setTimeout(r, 30)); return refuse === 'definite' ? { data: null, error: { name: 'validation_error', message: 'refused (test)', statusCode: 422 } } : refuse === 'ambiguous' ? { data: null, error: { name: 'application_error', message: 'Unable to fetch data (test)', statusCode: null } } : { data: { id: 'em_test' }, error: null }; } }; },
} } as any;
const twilioPath = require.resolve('twilio');
const fakeTwilio = () => ({ messages: { create: async (o: { to: string }) => { sends.push({ via: 'sms', to: String(o.to) }); await new Promise(r => setTimeout(r, 30)); if (refuse === 'definite') throw Object.assign(new Error('refused (test)'), { status: 400 }); if (refuse === 'ambiguous') throw new Error('socket hang up (test)'); return { sid: 'SM_test', status: 'queued' }; } } });
require.cache[twilioPath] = { id: twilioPath, filename: twilioPath, loaded: true, exports: Object.assign(fakeTwilio, { default: fakeTwilio, __esModule: true }) } as any;
const { NextRequest } = nextServer;

// Loaded after the mocks above (a static import would be hoisted above them and load the real providers).
import type * as Route from '../src/app/api/operator/bookings/route';
const { prisma } = require('../src/lib/prisma') as typeof import('../src/lib/prisma');
const { signToken } = require('../src/lib/auth') as typeof import('../src/lib/auth');
const { COUNTER_REPEAT_MS, repeatName } = require('../src/lib/claim-tee-time') as typeof import('../src/lib/claim-tee-time');
const { PAY_LINK_REPEAT_SECONDS, payLinkOnceKey, SENDS_PER_BOOKING_HOUR, claimPayLinkSend, releasePayLinkSend, sendDefinitelyRefused } = require('../src/lib/send-caps') as typeof import('../src/lib/send-caps');
const { isProposalCard } = require('../src/lib/birdie/proposal-types') as typeof import('../src/lib/birdie/proposal-types');
const { runProposeTool } = require('../src/lib/birdie/proposals') as typeof import('../src/lib/birdie/proposals');
const { todayIn } = require('../src/lib/course-time') as typeof import('../src/lib/course-time');
const { recordSmsConsent } = require('../src/lib/sms-consent') as typeof import('../src/lib/sms-consent');
const bookingsRoute = require('../src/app/api/operator/bookings/route') as typeof Route;

const TAG = 'dupguarddbtest';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

async function call(method: 'POST' | 'PATCH', body: unknown) {
  const res = await (bookingsRoute as any)[method](new NextRequest('http://localhost/api/operator/bookings', { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  let json: any = null; try { json = await res.json(); } catch { /* none */ }
  return { status: res.status as number, json };
}

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  const bookingIds = (await prisma.booking.findMany({ where: { courseId: { in: ids } }, select: { id: true } })).map(b => b.id);
  await prisma.rateLimit.deleteMany({ where: { OR: [...ids.map(id => ({ key: { contains: id } })), ...bookingIds.map(id => ({ key: { contains: id } }))] } });
  await prisma.sentMessage.deleteMany({ where: { OR: [{ courseId: { in: ids } }, { bookingId: { in: bookingIds } }] } });
  await prisma.shortLink.deleteMany({ where: { courseId: { in: ids } } }).catch(() => {});
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.smsConsent.deleteMany({ where: { phone: { startsWith: '+120255513' } } });
}

(async () => {
  // ── Source guards ──
  const route = read('src/app/api/operator/bookings/route.ts');
  const types = read('src/lib/birdie/proposal-types.ts');
  ok('route: add_booking refuses a repeat unless allowDuplicate is exactly true', /refuseRepeat: body\.allowDuplicate !== true/.test(route));
  for (const via of ['sms', 'email'] as const) {
    const at = route.indexOf(`claimPayLinkSend(id, '${via}')`);
    const send = via === 'sms' ? route.indexOf('await sendSms(to, payLinkText(') : route.indexOf('await sendCheckInAvailableEmail(');
    const cap = route.indexOf(`kind: 'pay_link', via: '${via}'`);
    ok(`route: the ${via} pay-link claim is taken before the hourly caps and before anything is sent`, at > 0 && at < send && at < cap);
  }
  ok('BODY_RULES: an assistant card can never carry allowDuplicate', /!\('allowDuplicate' in body\)/.test(types));
  ok('windows are two minutes', COUNTER_REPEAT_MS === 120_000 && PAY_LINK_REPEAT_SECONDS === 120);

  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'Dup Owner', email: `${TAG}+a@t.local`, password: 'x', emailVerified: true } });
  const opB = await prisma.courseOperator.create({ data: { name: 'Dup Owner B', email: `${TAG}+b@t.local`, password: 'x', emailVerified: true } });
  const mkCourse = (slug: string, operatorId: string) => prisma.course.create({ data: { name: `Dup ${slug}`, slug: `${TAG}-${slug}`, operatorId, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: 'UTC', liveStatus: 'live', active: true } });
  const course = await mkCourse('a', op.id);
  const courseB = await mkCourse('b', opB.id);
  const asA = await signToken({ operatorId: op.id, email: op.email, sv: 0 });
  const asB = await signToken({ operatorId: opB.id, email: opB.email, sv: 0 });
  jar = { gr_operator: asA };

  const DAY = '2031-08-01';
  let n = 0;
  const slot = (courseId = course.id, date = DAY, time?: string, playersAvailable = 8) => prisma.teeTime.create({ data: { courseId, date, time: time ?? `${String(6 + Math.floor(n / 6)).padStart(2, '0')}:${n++ % 6}0`, holes: 18, greenFeeCents: 4000, cartFeeCents: 0, playersAvailable, playersBooked: 0, status: 'available' } });
  const add = (teeTimeId: string, extra: Record<string, unknown> = {}) => call('POST', { teeTimeId, golferName: 'Jane Doe', players: 2, source: 'phone', ...extra });
  const count = (teeTimeId: string) => prisma.booking.count({ where: { teeTimeId, status: { not: 'cancelled' } } });

  // ── add_booking ──
  {
    const t = await slot();
    const a = await add(t.id);
    const b = await add(t.id, { golferName: '  jane   DOE ' });
    ok('sequential: the first books, the same booking again is 409 duplicate_booking (name trimmed, spaces collapsed, any case)',
      a.status === 200 && b.status === 409 && b.json?.code === 'duplicate_booking' && b.json?.error === 'This looks like the same booking made a moment ago.' && (await count(t.id)) === 1, { a, b });
    const tt = await prisma.teeTime.findUniqueOrThrow({ where: { id: t.id }, select: { playersBooked: true } });
    ok('…the refused repeat took no spots', tt.playersBooked === 2, tt);
    const c = await add(t.id, { allowDuplicate: true });
    ok('allowDuplicate: true ("Add it anyway") books the second group', c.status === 200 && (await count(t.id)) === 2, c);
    const d = await add(t.id, { allowDuplicate: 'true' });
    ok('allowDuplicate must be exactly true (a string is still refused)', d.status === 409 && d.json?.code === 'duplicate_booking', d);
  }
  {
    // Final review 2026-12-08: a no-break space (and other Unicode spaces) is a space on both sides.
    const t = await slot();
    const a = await add(t.id, { golferName: 'Jane Doe' });
    const b = await add(t.id, { golferName: 'Jane\u00a0Doe' });
    const c = await add(t.id, { golferName: '\u00a0jane\u2009\u00a0doe\u3000' });
    ok('a no-break space in the repeat is the same name (409)', a.status === 200 && b.status === 409 && b.json?.code === 'duplicate_booking', { a, b });
    ok('…other Unicode spaces, leading and trailing, too (409)', c.status === 409 && c.json?.code === 'duplicate_booking', c);
    const t2 = await slot();
    const d = await add(t2.id, { golferName: 'Ann\u00a0\u00a0Lee' });
    const e = await add(t2.id, { golferName: 'ann lee' });
    ok('a stored name with no-break spaces matches a plain-space repeat (409)', d.status === 200 && e.status === 409, { d, e });
    ok('repeatName folds Unicode spaces as the SQL does', repeatName('\u00a0Jane\u2009\u00a0DOE\u3000') === 'jane doe' && repeatName('  ') === '');
  }
  for (let round = 1; round <= 6; round++) {
    const t = await slot();
    const [a, b] = await Promise.all([add(t.id), add(t.id)]);
    const statuses = [a.status, b.status].sort();
    const tt = await prisma.teeTime.findUniqueOrThrow({ where: { id: t.id }, select: { playersBooked: true } });
    ok(`concurrent round ${round}: two identical requests at once — one booking, the other 409 duplicate_booking`,
      statuses[0] === 200 && statuses[1] === 409 && [a, b].some(r => r.json?.code === 'duplicate_booking') && (await count(t.id)) === 1 && tt.playersBooked === 2, { a, b, tt });
  }
  {
    const t = await slot();
    const [a, b] = await Promise.all([add(t.id, { allowDuplicate: true }), add(t.id, { allowDuplicate: true })]);
    ok('concurrent with allowDuplicate: both book', a.status === 200 && b.status === 200 && (await count(t.id)) === 2, { a, b });
  }
  {
    const t = await slot();
    await add(t.id);
    const name = await add(t.id, { golferName: 'Jane Doe-Smith' });
    const players = await add(t.id, { players: 1 });
    const source = await add(t.id, { source: 'walk_in' });
    const t2 = await slot();
    const time = await add(t2.id);
    ok('a different name is allowed', name.status === 200, name);
    ok('a different party size is allowed', players.status === 200, players);
    ok('a different source (walk-in vs phone) is allowed', source.status === 200, source);
    ok('a different tee time is allowed', time.status === 200, time);
  }
  {
    const t = await slot();
    const a = await add(t.id);
    await prisma.booking.update({ where: { id: a.json.bookingId }, data: { createdAt: new Date(Date.now() - COUNTER_REPEAT_MS - 1000) } });
    const b = await add(t.id);
    ok('the same booking more than two minutes later is allowed', b.status === 200 && (await count(t.id)) === 2, b);
  }
  {
    const t = await slot();
    const a = await add(t.id);
    const cancel = await call('PATCH', { id: a.json.bookingId, action: 'cancel' });
    const b = await add(t.id);
    ok('once the first is cancelled (not live), the same booking again is allowed', cancel.status === 200 && b.status === 200, { cancel, b });
  }
  {
    // A repeat of a group that filled the time reads as the same booking, not "full".
    const t = await slot(course.id, DAY, undefined, 4);
    await add(t.id, { players: 4 });
    const again = await add(t.id, { players: 4 });
    ok('a repeat of a group that filled the time is duplicate_booking, not "full"', again.status === 409 && again.json?.code === 'duplicate_booking', again);
  }
  {
    // Tenant isolation: course B, same day, time, name, party and source, right after course A's.
    const tA = await slot(course.id, DAY, '15:00');
    const tB = await slot(courseB.id, DAY, '15:00');
    const a = await add(tA.id);
    jar = { gr_operator: asB };
    const b = await add(tB.id);
    const cross = await add(tA.id);
    jar = { gr_operator: asA };
    ok('another course\'s identical booking is unaffected', a.status === 200 && b.status === 200, { a, b });
    ok('…and course B can\'t reach course A\'s tee time (404, not a duplicate answer)', cross.status === 404 && !cross.json?.code, cross);
  }

  // ── The assistant's confirm card ──
  {
    const t = await slot(course.id, DAY, '16:00');
    const ctx = { courseId: course.id, timezone: 'UTC', can: () => true } as any;
    const out: any = await runProposeTool('propose_add_booking', { date: DAY, time: '16:00', golfer: 'Card Golfer', players: 2, source: 'phone', allowDuplicate: true } as any, ctx);
    const card = out?.card ?? out?.proposal ?? out;
    const body = card?.call?.body ?? {};
    ok('a drafted add_booking card never carries allowDuplicate (even when the model sends one)', isProposalCard(card) && !('allowDuplicate' in body), out);
    for (const v of [true, false, 'true', 1]) {
      ok(`a card whose body has allowDuplicate: ${JSON.stringify(v)} is refused by BODY_RULES`, !isProposalCard({ ...card, call: { ...card.call, body: { ...body, allowDuplicate: v } } }));
      ok(`…also as one of several calls (${JSON.stringify(v)})`, !isProposalCard({ ...card, calls: [card.call, { ...card.call, body: { ...body, allowDuplicate: v } }] }));
    }
    const first = await call(card.call.method, card.call.body);
    const second = await call(card.call.method, card.call.body);
    ok('the card applied twice books once; the second is 409 duplicate_booking', first.status === 200 && second.status === 409 && second.json?.code === 'duplicate_booking' && (await count(t.id)) === 1, { first, second });
  }

  // ── send_pay_link ──
  const today = todayIn('UTC');
  let pn = 0;
  // Each booking its own number (the per-number hourly cap is 6), each agreed to texts.
  const due = async (courseId = course.id) => {
    const phone = `+120255513${String(pn).padStart(2, '0')}`;
    await recordSmsConsent(phone, 'opt_in', { method: 'web_booking' } as any);
    const tt = await prisma.teeTime.create({ data: { courseId, date: today, time: `23:${String(10 + pn++).padStart(2, '0')}`, holes: 18, greenFeeCents: 4000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 1 } });
    return prisma.booking.create({ data: { teeTimeId: tt.id, courseId, golferName: 'Pat Payer', golferEmail: `${TAG}+golfer${pn}@example.com`, golferPhone: phone, players: 1, greenFeeTotal: 4000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 4000, status: 'confirmed', paymentStatus: 'manual', source: 'phone', checkInToken: `tok-${TAG}-${pn}-${Date.now()}` } });
  };
  const link = (id: string, via: 'sms' | 'email') => call('PATCH', { id, action: 'send_pay_link', via });
  const sent = (bookingId: string) => prisma.sentMessage.count({ where: { bookingId, status: 'sent', kind: { in: ['pay_link_text', 'check_in_available_email'] } } });
  for (const via of ['email', 'sms'] as const) {
    {
      const b = await due();
      const a = await link(b.id, via);
      const again = await link(b.id, via);
      ok(`${via}: sequential — the first sends, the same send again is 409 just_sent`, a.status === 200 && again.status === 409 && again.json?.code === 'just_sent' && again.json?.error === 'A pay link was just sent to this golfer.' && (await sent(b.id)) === 1, { a, again, sent: await sent(b.id) });
      const used = await prisma.rateLimit.findUnique({ where: { key: `send:pay_link:${via}:booking:${b.id}` } });
      ok(`${via}: the refused repeat used none of the hourly cap (${SENDS_PER_BOOKING_HOUR} per booking)`, used?.count === 1, used);
      await prisma.rateLimit.update({ where: { key: payLinkOnceKey(b.id, via) }, data: { windowStart: new Date(Date.now() - (PAY_LINK_REPEAT_SECONDS + 5) * 1000) } });
      const later = await link(b.id, via);
      ok(`${via}: after two minutes the same send goes again`, later.status === 200 && (await sent(b.id)) === 2, later);
    }
    for (let round = 1; round <= 4; round++) {
      const b = await due();
      const before = sends.length;
      const [x, y] = await Promise.all([link(b.id, via), link(b.id, via)]);
      const statuses = [x.status, y.status].sort();
      ok(`${via} concurrent round ${round}: one send, the other 409 just_sent`, statuses[0] === 200 && statuses[1] === 409 && [x, y].some(r => r.json?.code === 'just_sent') && sends.length - before === 1 && (await sent(b.id)) === 1, { x, y, attempts: sends.length - before });
    }
    {
      const b1 = await due();
      const b2 = await due();
      const r1 = await link(b1.id, via);
      const r2 = await link(b2.id, via);
      ok(`${via}: a different booking is allowed`, r1.status === 200 && r2.status === 200, { r1, r2 });
    }
    {
      // A send the provider definitely refused (4xx) gives the claim back: the retry is a real send.
      const b = await due();
      refuse = 'definite';
      const bad = await link(b.id, via);
      refuse = false;
      const retry = await link(b.id, via);
      ok(`${via}: a send the provider refused (4xx) doesn't block the retry`, bad.status === 502 && retry.status === 200 && (await sent(b.id)) === 1, { bad, retry });
    }
    {
      // A send whose fate is unknown (no answer) keeps the claim: a fast retry can't send twice.
      const b = await due();
      const before = sends.length;
      refuse = 'ambiguous';
      const bad = await link(b.id, via);
      refuse = false;
      const retry = await link(b.id, via);
      ok(`${via}: after an unanswered send the claim is kept — the fast retry is 409 just_sent, one attempt in all`,
        bad.status === 502 && /Wait two minutes/.test(bad.json?.error ?? '') && retry.status === 409 && retry.json?.code === 'just_sent' && sends.length - before === 1, { bad, retry, attempts: sends.length - before });
    }
  }
  {
    // Email and text are different sends; a text then an email for one booking both go.
    const b = await due();
    const s = await link(b.id, 'sms');
    const e = await link(b.id, 'email');
    ok('a text then an email for the same booking both go (different channels)', s.status === 200 && e.status === 200, { s, e });
  }
  {
    // The hourly cap still holds behind the new guard.
    const b = await due();
    await prisma.rateLimit.create({ data: { key: `send:pay_link:email:booking:${b.id}`, count: SENDS_PER_BOOKING_HOUR } });
    const capped = await link(b.id, 'email');
    const after = await prisma.rateLimit.findUnique({ where: { key: payLinkOnceKey(b.id, 'email') } });
    ok('the per-hour cap still refuses (429), and that refusal gives the claim back', capped.status === 429 && after === null, { capped, after });
  }
  {
    // Release only takes back this request's own claim, never one another request has since taken over.
    const b = await due();
    const first = await claimPayLinkSend(b.id, 'email');
    await prisma.rateLimit.update({ where: { key: payLinkOnceKey(b.id, 'email') }, data: { windowStart: new Date(Date.now() - (PAY_LINK_REPEAT_SECONDS + 5) * 1000) } });
    // In production a takeover comes PAY_LINK_REPEAT_SECONDS after the first claim, so the two never share a
    // windowStart. Here the expiry is faked, so the second claim could land in the first's millisecond (the column
    // keeps milliseconds) and the release would rightly match it: wait until the database clock has passed it.
    while (!(await prisma.$queryRaw<{ past: boolean }[]>`SELECT now()::timestamp(3) > ${first!.windowStart} AS "past"`)[0].past) { /* under a millisecond */ }
    const second = await claimPayLinkSend(b.id, 'email');
    ok('the takeover claim has its own windowStart (not the first holder\'s millisecond)', !!first && !!second && second.windowStart.getTime() > first.windowStart.getTime(), { first, second });
    await releasePayLinkSend(first!);
    const still = await prisma.rateLimit.findUnique({ where: { key: payLinkOnceKey(b.id, 'email') } });
    ok('an expired claim taken over by another request is not released by the first holder', !!first && !!second && still?.windowStart.getTime() === second!.windowStart.getTime(), { first, second, still });
    await releasePayLinkSend(second!);
    ok('…and its new holder can release it', (await prisma.rateLimit.findUnique({ where: { key: payLinkOnceKey(b.id, 'email') } })) === null);
    ok('sendDefinitelyRefused: notSent, 4xx status or statusCode are definite; no status, null, 5xx and non-errors are not',
      sendDefinitelyRefused({ notSent: true }) && sendDefinitelyRefused(new (require('../src/lib/twilio').SmsNoConsentError)()) && sendDefinitelyRefused({ status: 400 }) && sendDefinitelyRefused({ statusCode: 429 })
      && !sendDefinitelyRefused(new Error('timeout')) && !sendDefinitelyRefused({ statusCode: null }) && !sendDefinitelyRefused({ status: 503 }) && !sendDefinitelyRefused(null) && !sendDefinitelyRefused('x'));
  }
  {
    // Tenant isolation: course B can't send course A's link (404, no claim taken), and its own goes.
    const a = await due();
    const bB = await due(courseB.id);
    jar = { gr_operator: asB };
    const cross = await link(a.id, 'email');
    const own = await link(bB.id, 'email');
    jar = { gr_operator: asA };
    const claimA = await prisma.rateLimit.findUnique({ where: { key: payLinkOnceKey(a.id, 'email') } });
    const mine = await link(a.id, 'email');
    ok('another course gets 404 for this course\'s booking and takes no claim', cross.status === 404 && claimA === null, { cross, claimA });
    ok('…its own pay link goes, and this course\'s first send still goes', own.status === 200 && mine.status === 200, { own, mine });
  }
})().catch(e => { console.error(e); failed++; })
  .finally(async () => { await cleanup().catch(e => console.error('cleanup', e)); await prisma.$disconnect(); console.log(failed ? `\n${failed} FAILED` : '\nALL PASS'); process.exit(failed ? 1 : 0); });

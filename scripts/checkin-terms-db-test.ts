// PHONE-TERMS (Cam 2026-12-17, #760) against a real database: the check-in pay route asks a phone or counter
// round's golfer for the terms tick, refuses without it, and records it only once the pay went through.
// Run: npx tsx scripts/checkin-terms-db-test.ts
import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/prisma';
import { todayIn } from '../src/lib/course-time';
import { termsVersionNow } from '../src/lib/terms';
import { GET, POST } from '../src/app/api/checkin/[bookingId]/route';

const TAG = 'chkterms';
let failed = 0;
const ok = (l: string, c: boolean, i: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || !i ? '' : ' — ' + JSON.stringify(i)}`); if (!c) failed++; };
const ip = () => `10.7.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const params = (id: string) => ({ params: Promise.resolve({ bookingId: id }) });
const get = (id: string, tok: string) => GET(new NextRequest(`http://localhost/api/checkin/${id}?token=${tok}`, { headers: { 'x-forwarded-for': ip() } }), params(id));
const post = (id: string, body: Record<string, unknown>) => POST(new NextRequest(`http://localhost/api/checkin/${id}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-forwarded-for': ip() } }), params(id));

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  const bids = (await prisma.booking.findMany({ where: { courseId: { in: ids } }, select: { id: true } })).map(b => b.id);
  await prisma.bookingEvent.deleteMany({ where: { bookingId: { in: bids } } });
  await prisma.sentMessage.deleteMany({ where: { bookingId: { in: bids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: `${TAG}@t.local` } });
}

(async () => {
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'x', email: `${TAG}@t.local`, password: 'x' } });
  const c = await prisma.course.create({ data: { name: 'Terms GC', slug: `${TAG}-c`, operatorId: op.id, address: '1 Main', city: 'X', state: 'NJ', zipCode: '07001', holes: 18, timezone: 'America/New_York', active: true, liveStatus: 'live' } });
  const today = todayIn('America/New_York');
  let n = 0;
  const mk = async (extra: Record<string, unknown>) => {
    const tt = await prisma.teeTime.create({ data: { courseId: c.id, date: today, time: `23:${String(40 + n).padStart(2, '0')}`, holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4 } });
    const tok = `tok-${TAG}-${++n}`;
    return { tok, b: await prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: 'Pat', golferEmail: '', players: 1, greenFeeTotal: 5000, accessFeeTotal: 0, totalAmount: 5000, checkInToken: tok, status: 'confirmed', source: 'manual', paymentStatus: 'unpaid', ...extra } }) };
  };
  const stamp = async (id: string) => prisma.booking.findUnique({ where: { id }, select: { termsAcceptedAt: true, termsVersion: true, status: true } });

  // An online booking already agreed: no box.
  const online = await mk({ source: 'online', termsAcceptedAt: new Date(), termsVersion: '2026-12-12' });
  ok('an online booking gets termsNeeded false', (await (await get(online.b.id, online.tok)).json()).termsNeeded === false);

  // A phone booking: the box, and a refusal without the tick.
  const phone = await mk({});
  ok('a phone booking gets termsNeeded true', (await (await get(phone.b.id, phone.tok)).json()).termsNeeded === true);
  const r1 = await post(phone.b.id, { token: phone.tok });
  ok('paying without the tick is refused with 400', r1.status === 400, r1.status);
  const r1b = await post(phone.b.id, { token: phone.tok, termsAccepted: 'true' });
  ok('only a real true counts', r1b.status === 400, r1b.status);
  let s = await stamp(phone.b.id);
  ok('the refusal records nothing and leaves the round open', !s?.termsAcceptedAt && !s?.termsVersion && s?.status === 'confirmed');

  // Ticked, but the pay fails (no card saved, none given): nothing recorded.
  const r2 = await post(phone.b.id, { token: phone.tok, termsAccepted: true });
  ok('a ticked pay that fails is an error', !r2.ok, r2.status);
  s = await stamp(phone.b.id);
  ok('a failed pay records no agreement', !s?.termsAcceptedAt && !s?.termsVersion && s?.status === 'confirmed');

  // Ticked and the check-in goes through (already paid, so no Stripe call): the agreement is recorded.
  const paid = await mk({ paymentStatus: 'paid', paidAt: new Date(), roundPaymentIntentId: `pi_${TAG}` });
  const r3 = await post(paid.b.id, { token: paid.tok, termsAccepted: true });
  ok('a ticked check-in goes through', r3.ok, [r3.status, r3.ok ? '' : await r3.json()]);
  s = await stamp(paid.b.id);
  ok('the agreement is recorded with the current terms version', !!s?.termsAcceptedAt && s?.termsVersion === await termsVersionNow(), s);

  // Never overwrites an online agreement.
  const before = await stamp(online.b.id);
  await prisma.booking.update({ where: { id: online.b.id }, data: { paymentStatus: 'paid', paidAt: new Date(), roundPaymentIntentId: `pi_${TAG}_o` } });
  const r4 = await post(online.b.id, { token: online.tok });
  ok('an online booking pays without the tick', r4.ok, r4.status);
  const after = await stamp(online.b.id);
  ok('its agreement is untouched', after?.termsAcceptedAt?.getTime() === before?.termsAcceptedAt?.getTime() && after?.termsVersion === '2026-12-12');

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

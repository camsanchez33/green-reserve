// HOLD-AFTER-NOSHOW (Cam 2026-12-08, "Charge only the difference"): a cutoff hold that lands after the no-show charge
// (the hold failed until midnight, or the 09:00 daily cron's hold raced the hourly run's no-show charge) keeps only
// what the no-show charge doesn't cover. Under the Dec 1 terms the course takes at most the larger of the no-show
// fee and the hold, never both; older terms keep the hold plus the full fee, as they said.
// Real database and the real chargeCutoffHold / markNoShow / chargeNoShow; Stripe stubbed.
// Run: npx tsx scripts/hold-after-noshow-db-test.ts   (needs DATABASE_URL — a local Postgres, never prod)
process.env.RESEND_API_KEY = 're_test_fake';
process.env.NEXT_PUBLIC_URL = 'https://greenreserve.test';
const mails: { to: string[]; subject: string; text: string }[] = [];
globalThis.fetch = (async (_u: unknown, init?: { body?: unknown }) => {
  const b = JSON.parse(String(init?.body ?? '{}'));
  mails.push({ to: Array.isArray(b.to) ? b.to : [b.to], subject: b.subject, text: b.text ?? '' });
  return new Response(JSON.stringify({ id: `em_${mails.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

import { prisma } from '../src/lib/prisma';
import { stripe } from '../src/lib/stripe';
import { chargeCutoffHold } from '../src/lib/cutoff-hold';
import { markNoShow, chargeNoShow } from '../src/lib/no-show-fee';
import { trimHoldAfterNoShow, holdNetNote } from '../src/lib/hold-noshow';
import { holdChargeKey } from '../src/lib/hold-key';
import { CURRENT_TERMS_VERSION } from '../src/lib/terms';
import { stubChargeFacts } from './stripe-charge-stub';

type Kind = 'hold' | 'course' | 'gr' | 'round';
let n = 0;
const charges: { bookingId: string; amount: number; kind: Kind; id: string; key?: string }[] = [];
const refunds: { pi: string; amount: number; key?: string }[] = [];
const piAmount = new Map<string, number>();
const onPi: Partial<Record<Kind, () => Promise<void>>> = {};
let holdDeclines = false;
const st = stripe as unknown as Record<string, Record<string, unknown>>;
st.paymentMethods.create = async () => ({ id: `pm_clone_${++n}` });
st.paymentIntents.search = async () => ({ data: [] });
st.paymentIntents.create = async (p: { amount: number; description?: string; metadata?: { bookingId?: string } }, o?: { idempotencyKey?: string }) => {
  const d = p.description ?? '';
  const bookingId = p.metadata?.bookingId ?? /booking (\S+)/.exec(d)?.[1] ?? '?';
  const kind: Kind = /^Late-cancellation fee/.test(d) ? 'hold' : /^No-show fee/.test(d) ? 'course' : /GreenReserve booking fee/.test(d) ? 'gr' : 'round';
  if (kind === 'hold' && holdDeclines) throw new Error('Your card was declined.');
  { const f = onPi[kind]; if (f) { delete onPi[kind]; await f(); } }
  const id = `pi_han_${++n}`;
  charges.push({ bookingId, amount: p.amount, kind, id, key: o?.idempotencyKey });
  piAmount.set(id, p.amount);
  return { id, amount: p.amount, status: 'succeeded', created: Math.floor(Date.now() / 1000), latest_charge: `ch_${n}` };
};
st.refunds.create = async (p: { payment_intent: string; amount?: number }, o?: { idempotencyKey?: string }) => {
  const amount = p.amount ?? piAmount.get(p.payment_intent) ?? 0;
  refunds.push({ pi: p.payment_intent, amount, key: o?.idempotencyKey });
  return { id: `re_han_${++n}`, amount, status: 'succeeded' };
};
stubChargeFacts(id => ({ amount: piAmount.get(id) ?? 0, fee: 0 }));

const TAG = 'holdafterns';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)?.slice(0, 700)}`); if (!c) failed++; };

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.paymentEvent.deleteMany({ where: { booking: { courseId: { in: ids } } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

/** What the course's account kept on this booking, from Stripe's side of the stub: holds and no-show fees, less refunds. */
const courseNet = (id: string) => {
  const mine = charges.filter(c => c.bookingId === id && (c.kind === 'hold' || c.kind === 'course'));
  const back = refunds.filter(r => mine.some(c => c.id === r.pi)).reduce((s, r) => s + r.amount, 0);
  return mine.reduce((s, c) => s + c.amount, 0) - back;
};
/** The same from the ledger (every dollar through recordMove). */
const ledgerNet = async (id: string) => (await prisma.moneyMove.findMany({ where: { bookingId: id, what: { in: ['hold', 'no_show_fee'] } } }))
  .reduce((s, m) => s + (m.direction === 'in' ? m.amountCents : -m.amountCents), 0);
const holdsOf = (id: string) => charges.filter(c => c.bookingId === id && c.kind === 'hold');
const noShowsOf = (id: string) => charges.filter(c => c.bookingId === id && c.kind === 'course');

(async () => {
  if (/neon\.tech|greenreserve\.app/.test(process.env.DATABASE_URL ?? '')) { console.error('Refusing: DATABASE_URL looks like prod.'); process.exit(1); }
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'Owner', email: `${TAG}+owner@t.local`, password: 'x', emailVerified: true } });
  const course = await prisma.course.create({ data: {
    name: 'Hold After GC', slug: `${TAG}-a`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '0', holes: 18, timezone: 'UTC',
    cancellationHours: 24, stripeAccountId: 'acct_test_han', stripeAccountActive: true } });
  // Tee time three hours ago: the 24-hour cutoff has passed, the hold is still inside HOLD_STALE_MS, a no-show can be marked.
  let t = 0;
  const book = async (hold: number, noShow: number, o: Record<string, unknown> = {}) => {
    const at = new Date(Date.now() - 3 * 3600_000 - (t++) * 60_000);
    const tt = await prisma.teeTime.create({ data: { courseId: course.id, date: at.toISOString().slice(0, 10), time: at.toISOString().slice(11, 16), holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 2 } });
    return prisma.booking.create({ data: {
      courseId: course.id, teeTimeId: tt.id, golferName: `Golfer ${++n}`, golferEmail: `${TAG}+g${n}@t.local`, players: 2,
      greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 10000, status: 'confirmed', paymentStatus: 'card_on_file', source: 'online',
      stripeCustomerId: 'cus_han', stripePaymentMethodId: 'pm_han', cancellationHoursAtBooking: 24, lateFeeTimingAtBooking: 'hold_at_cutoff',
      cancellationFeeTotal: hold, cancellationFeeApplies: true, noShowFeeTotal: noShow, termsAcceptedAt: new Date(), termsVersion: CURRENT_TERMS_VERSION, ...o } });
  };
  const staff = { type: 'staff' as const, id: 'x' };
  /** The double-charge sequence: the hold fails at the cutoff, the no-show is marked and charged, then the hold goes through. */
  const holdAfterNoShow = async (hold: number, noShow: number, o: Record<string, unknown> = {}) => {
    const b = await book(hold, noShow, o);
    holdDeclines = true;
    const first = await chargeCutoffHold(b.id);
    holdDeclines = false;
    await markNoShow(b.id, staff);
    const ns = await chargeNoShow(b.id);
    const later = await chargeCutoffHold(b.id);
    return { b, first, ns, later, after: await prisma.booking.findUniqueOrThrow({ where: { id: b.id } }) };
  };

  // ── 1. Hold $20, no-show fee $40: the no-show charge already covers the hold — nothing more is charged ──
  {
    const { b, first, ns, later, after } = await holdAfterNoShow(2000, 4000);
    ok('1. the hold fails at the cutoff', first === 'declined', first);
    ok('1. midnight charges the full no-show fee (no hold kept yet)', ns.courseFee.charged && ns.courseFee.amountCents === 4000, ns);
    ok('1. the hold that goes through later charges nothing ($40 − $40 covered)', later === 'not_due' && holdsOf(b.id).length === 0, { later, holds: holdsOf(b.id) });
    ok('1. no hold email (nothing was charged)', !mails.some(m => m.to.includes(b.golferEmail)), mails.length);
    ok('1. the booking is left as it was (card on file; the crons stop at HOLD_STALE_MS)', after.paymentStatus === 'card_on_file' && !after.cancellationFeeChargeId && after.cancellationFeeTotal === 2000, after);
    ok('1. the course kept $40 = max(no-show fee, hold), on Stripe and on the ledger', courseNet(b.id) === 4000 && (await ledgerNet(b.id)) === 4000, { s: courseNet(b.id), l: await ledgerNet(b.id) });
  }

  // ── 2. Hold $40, no-show fee $20: the hold takes the $20 still missing ──
  {
    const { b, ns, later, after } = await holdAfterNoShow(4000, 2000);
    const hold = holdsOf(b.id)[0];
    const noShowPi = noShowsOf(b.id)[0]?.id;
    ok('2. midnight charges the $20 no-show fee', ns.courseFee.charged && ns.courseFee.amountCents === 2000, ns);
    ok('2. the hold charges only the $20 difference', later === 'charged' && holdsOf(b.id).length === 1 && hold.amount === 2000, { later, holds: holdsOf(b.id) });
    ok('2. …under its own idempotency key (a saved full-amount request is never replayed)', hold.key === `${await holdChargeKey(b.id, 'pm_han')}-net-${noShowPi}` && hold.key !== `cancelfee-${b.id}-pm_han`, hold.key);
    ok('2. the booking keeps $20 as its hold', after.paymentStatus === 'cancellation_fee_charged' && after.cancellationFeeChargeId === hold.id && after.cancellationFeeTotal === 2000, after);
    const mv = await prisma.moneyMove.findFirst({ where: { bookingId: b.id, what: 'hold', direction: 'in' } });
    ok('2. the hold is on the ledger at $20, marked as net of the no-show charge', mv?.amountCents === 2000 && mv.note === holdNetNote(noShowPi), mv);
    ok('2. the course kept $40 = max(no-show fee, hold)', courseNet(b.id) === 4000 && (await ledgerNet(b.id)) === 4000, { s: courseNet(b.id), l: await ledgerNet(b.id) });
    const mail = mails.filter(m => m.to.includes(b.golferEmail));
    ok('2. the golfer is told the $20 that was charged, not the $40 hold', mail.length === 1 && mail[0].text.includes('$20') && !mail[0].text.includes('$40'), mail.map(m => m.text.slice(0, 400)));
    ok('2. trimming again does nothing (already netted)', (await trimHoldAfterNoShow(b.id)) === 'none' && refunds.filter(r => r.pi === hold.id).length === 0);
    ok('2. the crons don\'t charge it again', (await chargeCutoffHold(b.id)) === 'changed' && holdsOf(b.id).length === 1);
  }

  // ── 3. The 09:00 race: the hold lands while the no-show charge is at Stripe — the excess comes back ──
  for (const [hold, noShow, keep] of [[2000, 4000, 0], [4000, 2000, 2000]] as const) {
    const b = await book(hold, noShow);
    await markNoShow(b.id, staff);
    let raced: string = '';
    onPi.course = async () => { raced = await chargeCutoffHold(b.id); }; // the daily cron's hold, mid no-show charge
    const ns = await chargeNoShow(b.id);
    const h = holdsOf(b.id)[0];
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    const back = refunds.filter(r => r.pi === h?.id);
    ok(`3. race (hold $${hold / 100}, no-show $${noShow / 100}): the no-show charge read no hold and took the full fee`, raced === 'charged' && ns.courseFee.charged && ns.courseFee.amountCents === noShow, { raced, ns });
    ok(`3. race (hold $${hold / 100}, no-show $${noShow / 100}): the hold gives back $${(hold - keep) / 100} once, the booking keeps $${keep / 100}`, back.length === 1 && back[0].amount === hold - keep
      && (keep > 0 ? after.cancellationFeeTotal === keep && after.paymentStatus === 'cancellation_fee_charged' : after.paymentStatus === 'card_on_file' && !after.cancellationFeeChargeId && after.cancellationFeeTotal === hold), { back, after });
    if (!keep) ok('3. race, hold fully given back: a later cron run charges nothing (the no-show charge covers it)', (await chargeCutoffHold(b.id)) === 'not_due' && holdsOf(b.id).length === 1);
    ok(`3. race (hold $${hold / 100}, no-show $${noShow / 100}): the course kept max(no-show fee, hold), on Stripe and on the ledger`, courseNet(b.id) === Math.max(hold, noShow) && (await ledgerNet(b.id)) === Math.max(hold, noShow), { s: courseNet(b.id), l: await ledgerNet(b.id) });
    const ev = await prisma.paymentEvent.findMany({ where: { bookingId: b.id, kind: 'hold_refunded' } });
    ok(`3. race (hold $${hold / 100}, no-show $${noShow / 100}): one hold_refunded row`, ev.length === 1 && ev[0].amountCents === hold - keep, ev);
    ok(`3. race (hold $${hold / 100}, no-show $${noShow / 100}): trimming again does nothing`, (await trimHoldAfterNoShow(b.id)) === 'none' && refunds.filter(r => r.pi === h.id).length === 1);
  }

  // ── 3b. The other interleaving: the whole no-show charge runs while the hold is at Stripe ──
  {
    const b = await book(2000, 4000);
    await markNoShow(b.id, staff);
    let ns: Awaited<ReturnType<typeof chargeNoShow>> | null = null;
    onPi.hold = async () => { ns = await chargeNoShow(b.id); };
    const r = await chargeCutoffHold(b.id);
    const h = holdsOf(b.id)[0];
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } });
    ok('3b. the hold that was at Stripe during the no-show charge gives its excess back after recording', r === 'charged' && (ns as unknown as { courseFee: { amountCents: number } })?.courseFee.amountCents === 4000 && refunds.filter(x => x.pi === h.id).length === 1 && after.paymentStatus === 'card_on_file' && !after.cancellationFeeChargeId, { r, ns, after });
    ok('3b. the course kept $40', courseNet(b.id) === 4000 && (await ledgerNet(b.id)) === 4000, { s: courseNet(b.id), l: await ledgerNet(b.id) });
  }

  // ── 4. Older terms: the hold plus the full no-show fee, as they said — unchanged ──
  {
    const { b, ns, later, after } = await holdAfterNoShow(2000, 4000, { termsVersion: '2026-11-29' });
    ok('4. older terms: midnight charges the full $40', ns.courseFee.charged && ns.courseFee.amountCents === 4000, ns);
    ok('4. older terms: the hold still charges its full $20 under the plain key', later === 'charged' && holdsOf(b.id)[0]?.amount === 2000 && holdsOf(b.id)[0]?.key === `cancelfee-${b.id}-pm_han` && after.cancellationFeeTotal === 2000, { later, holds: holdsOf(b.id) });
    ok('4. older terms: nothing is trimmed', refunds.every(r => r.pi !== holdsOf(b.id)[0].id) && (await trimHoldAfterNoShow(b.id)) === 'none' && courseNet(b.id) === 6000);
  }

  // ── 5. The normal order is unchanged: hold first, then the no-show fee less the hold ──
  {
    const b = await book(2000, 4000);
    const r = await chargeCutoffHold(b.id);
    await markNoShow(b.id, staff);
    const ns = await chargeNoShow(b.id);
    ok('5. normal order: the full $20 hold under the plain key', r === 'charged' && holdsOf(b.id)[0]?.amount === 2000 && holdsOf(b.id)[0]?.key === `cancelfee-${b.id}-pm_han`, holdsOf(b.id));
    ok('5. normal order: midnight charges $40 − $20 = $20, nothing refunded', ns.courseFee.charged && ns.courseFee.amountCents === 2000 && refunds.every(x => x.pi !== holdsOf(b.id)[0].id), ns);
    ok('5. normal order: the course kept $40', courseNet(b.id) === 4000 && (await ledgerNet(b.id)) === 4000);
    const big = await book(4000, 2000);
    await chargeCutoffHold(big.id);
    await markNoShow(big.id, staff);
    const ns2 = await chargeNoShow(big.id);
    ok('5. normal order with a hold above the no-show fee: no no-show charge, the $40 hold stands', !ns2.courseFee.charged && courseNet(big.id) === 4000 && (await trimHoldAfterNoShow(big.id)) === 'none', ns2);
  }

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

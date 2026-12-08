// HOLD-AFTER-NOSHOW (Cam 2026-12-08, "Charge only the difference"): a cutoff hold that lands after the no-show charge
// (the hold failed until midnight, or the 09:00 daily cron's hold raced the hourly run's no-show charge) keeps only
// what the no-show charge doesn't cover. Under the Dec 1 terms the course takes at most the larger of the no-show
// fee and the hold, never both; older terms keep the hold plus the full fee, as they said.
// Real database and the real chargeCutoffHold / markNoShow / chargeNoShow / refundNoShowFee / holdsIn; Stripe and
// Resend stubbed.
// Run: npx tsx scripts/hold-after-noshow-db-test.ts   (needs DATABASE_URL — a local Postgres, never prod)
process.env.RESEND_API_KEY = 're_test_fake';
process.env.NEXT_PUBLIC_URL = 'https://greenreserve.test';
const mails: { to: string[]; subject: string; text: string }[] = [];
globalThis.fetch = (async (_u: unknown, init?: { body?: unknown }) => {
  const b = JSON.parse(String(init?.body ?? '{}'));
  mails.push({ to: Array.isArray(b.to) ? b.to : [b.to], subject: b.subject ?? '', text: b.text ?? '' });
  return new Response(JSON.stringify({ id: `em_${mails.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

import { prisma } from '../src/lib/prisma';
import { stripe } from '../src/lib/stripe';
import { chargeCutoffHold } from '../src/lib/cutoff-hold';
import { markNoShow, chargeNoShow, refundNoShowFee } from '../src/lib/no-show-fee';
import { trimHoldAfterNoShow, holdNetKey } from '../src/lib/hold-noshow';
import { holdChargeKey } from '../src/lib/hold-key';
import { holdOfNetNote, holdNetNote, noShowCourseCents } from '../src/lib/cancel-policy';
import { holdsIn } from '../src/lib/revenue-extras';
import { CURRENT_TERMS_VERSION } from '../src/lib/terms';
import { receiptCharges, chargedNowCents } from '../src/lib/receipt-charges';
import { splitOffLateArrivals } from '../src/lib/split-booking-db';
import { performCheckIn } from '../src/lib/checkin-booking';
import { stubChargeFacts } from './stripe-charge-stub';

type Kind = 'hold' | 'course' | 'gr' | 'round';
let n = 0;
const charges: { bookingId: string; amount: number; kind: Kind; id: string; key?: string }[] = [];
const refunds: { pi: string; amount: number; key?: string }[] = [];
const piAmount = new Map<string, number>();
const onPi: Partial<Record<Kind, () => Promise<void>>> = {};
let holdDeclines = false;
/** One-shot hook while a refund is at Stripe. */
let onRefund: (() => Promise<void>) | null = null;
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
// Stripe-like idempotency: a key in flight answers "in progress", a key reused with other parameters is refused,
// a finished key replays its refund.
const inFlight = new Set<string>();
const done = new Map<string, { id: string; amount: number; pi: string }>();
st.refunds.create = async (p: { payment_intent: string; amount?: number }, o?: { idempotencyKey?: string }) => {
  const key = o?.idempotencyKey;
  const amount = p.amount ?? piAmount.get(p.payment_intent) ?? 0;
  if (key && inFlight.has(key)) throw new Error('There is currently another in-progress request using this Stripe API key\'s idempotency key. Please try again later.');
  if (key && done.has(key)) {
    const was = done.get(key)!;
    if (was.amount !== amount || was.pi !== p.payment_intent) throw new Error('Keys for idempotent requests can only be used with the same parameters they were first used with.');
    return { id: was.id, amount: was.amount, status: 'succeeded' };
  }
  if (key) inFlight.add(key);
  try {
    { const f = onRefund; if (f) { onRefund = null; await f(); } }
    refunds.push({ pi: p.payment_intent, amount, key });
    const r = { id: `re_han_${++n}`, amount, status: 'succeeded' };
    if (key) done.set(key, { id: r.id, amount, pi: p.payment_intent });
    return r;
  } finally { if (key) inFlight.delete(key); }
};
stubChargeFacts(id => ({ amount: piAmount.get(id) ?? 0, fee: 0 }));
// A failing ledger write for a hold coming in (the net hold's row and its note are best effort).
let failHoldLedger = false;
(prisma as unknown as { $use: (f: (p: { model?: string; action: string; args: { data?: unknown } }, next: (p: unknown) => Promise<unknown>) => Promise<unknown>) => void }).$use(async (params, next) => {
  if (failHoldLedger && params.model === 'MoneyMove' && params.action === 'createMany') {
    const rows = (params.args?.data ?? []) as { what?: string; direction?: string }[];
    if (rows.some(r => r.what === 'hold' && r.direction === 'in')) throw new Error('ledger write failed (test)');
  }
  return next(params);
});

const TAG = 'holdafterns';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)?.slice(0, 700)}`); if (!c) failed++; };

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  const bids = (await prisma.booking.findMany({ where: { courseId: { in: ids } }, select: { id: true } })).map(b => b.id);
  await prisma.rateLimit.deleteMany({ where: { OR: bids.flatMap(id => [{ key: { startsWith: `hold-net:${id}:` } }, { key: { startsWith: `hold-email:${id}:` } }, { key: { startsWith: `hold-email-fix:${id}:` } }]) } });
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
const holdsOfB = (id: string) => charges.filter(c => c.bookingId === id && c.kind === 'hold');
const noShowsOf = (id: string) => charges.filter(c => c.bookingId === id && c.kind === 'course');
const mailTo = (email: string) => mails.filter(m => m.to.includes(email));
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

(async () => {
  if (/neon\.tech|greenreserve\.app/.test(process.env.DATABASE_URL ?? '')) { console.error('Refusing: DATABASE_URL looks like prod.'); process.exit(1); }
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'Owner', email: `${TAG}+owner@t.local`, password: 'x', emailVerified: true } });
  const mkCourse = (slug: string) => prisma.course.create({ data: {
    name: `Hold After GC ${slug}`, slug: `${TAG}-${slug}`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '0', holes: 18, timezone: 'UTC',
    cancellationHours: 24, stripeAccountId: 'acct_test_han', stripeAccountActive: true } });
  const course = await mkCourse('a');
  // Tee time three hours ago: the 24-hour cutoff has passed, the hold is still inside HOLD_STALE_MS, a no-show can be marked.
  let t = 0;
  const book = async (hold: number, noShow: number, o: Record<string, unknown> = {}, courseId = course.id) => {
    const at = new Date(Date.now() - 3 * 3600_000 - (t++) * 60_000);
    const tt = await prisma.teeTime.create({ data: { courseId, date: at.toISOString().slice(0, 10), time: at.toISOString().slice(11, 16), holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 2 } });
    return prisma.booking.create({ data: {
      courseId, teeTimeId: tt.id, golferName: `Golfer ${++n}`, golferEmail: `${TAG}+g${n}@t.local`, players: 2,
      greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: 10000, status: 'confirmed', paymentStatus: 'card_on_file', source: 'online',
      stripeCustomerId: 'cus_han', stripePaymentMethodId: 'pm_han', cancellationHoursAtBooking: 24, lateFeeTimingAtBooking: 'hold_at_cutoff',
      cancellationFeeTotal: hold, cancellationFeeApplies: true, noShowFeeTotal: noShow, termsAcceptedAt: new Date(), termsVersion: CURRENT_TERMS_VERSION, ...o } });
  };
  const staff = { type: 'staff' as const, id: 'x' };
  const get = (id: string) => prisma.booking.findUniqueOrThrow({ where: { id } });
  /** The double-charge sequence: the hold fails at the cutoff, the no-show is marked and charged, then the hold goes through. */
  const holdAfterNoShow = async (hold: number, noShow: number, o: Record<string, unknown> = {}) => {
    const b = await book(hold, noShow, o);
    holdDeclines = true;
    const first = await chargeCutoffHold(b.id);
    holdDeclines = false;
    await markNoShow(b.id, staff);
    const ns = await chargeNoShow(b.id);
    const later = await chargeCutoffHold(b.id);
    return { b, first, ns, later, after: await get(b.id) };
  };
  /** "Undo no-show" as the route does it (clear the flag, refund the no-show charge), then a new mark and its charge. */
  const undoAndRemark = async (id: string) => {
    await prisma.booking.update({ where: { id }, data: { noShowAt: null } });
    await refundNoShowFee(id, 'test');
    await markNoShow(id, staff);
    return chargeNoShow(id);
  };

  ok('the hold-net note names its hold and reads back', holdOfNetNote(holdNetNote('pi_ns', 'pi_hold')) === 'pi_hold' && holdOfNetNote('the booking changed while the hold was charged') === null);
  ok('the no-show part is min(N, max(N, L) − kept): the normal order is unchanged, a trimmed hold still brings the course to max(N, L)',
    noShowCourseCents({ noShowFeeTotal: 4000, cancellationFeeTotal: 2000, paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: 'pi', holdKeptCents: null }) === 2000
    && noShowCourseCents({ noShowFeeTotal: 2000, cancellationFeeTotal: 4000, paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: 'pi', holdKeptCents: null }) === 0
    && noShowCourseCents({ noShowFeeTotal: 2000, cancellationFeeTotal: 4000, paymentStatus: 'cancellation_fee_charged', cancellationFeeChargeId: 'pi', holdKeptCents: 2000 }) === 2000
    && noShowCourseCents({ noShowFeeTotal: 2000, cancellationFeeTotal: 4000, paymentStatus: 'card_on_file', cancellationFeeChargeId: '', holdKeptCents: null }) === 2000);

  // ── 1. Hold $20, no-show fee $40: the no-show charge already covers the hold — nothing more is charged ──
  {
    const { b, first, ns, later, after } = await holdAfterNoShow(2000, 4000);
    ok('1. the hold fails at the cutoff', first === 'declined', first);
    ok('1. midnight charges the full no-show fee (no hold kept yet)', ns.courseFee.charged && ns.courseFee.amountCents === 4000, ns);
    ok('1. the hold that goes through later charges nothing ($40 − $40 covered)', later === 'not_due' && holdsOfB(b.id).length === 0, { later, holds: holdsOfB(b.id) });
    ok('1. no hold email (nothing was charged)', !mailTo(b.golferEmail).length, mailTo(b.golferEmail));
    ok('1. the booking is left as it was (card on file; the crons stop at HOLD_STALE_MS)', after.paymentStatus === 'card_on_file' && !after.cancellationFeeChargeId && after.cancellationFeeTotal === 2000 && after.holdKeptCents === null, after);
    ok('1. the course kept $40 = max(no-show fee, hold), on Stripe and on the ledger', courseNet(b.id) === 4000 && (await ledgerNet(b.id)) === 4000, { s: courseNet(b.id), l: await ledgerNet(b.id) });
  }

  // ── 2. Hold $40, no-show fee $20: the hold takes the $20 still missing; Undo + a new mark keeps the course at $40 ──
  {
    const { b, ns, later, after } = await holdAfterNoShow(4000, 2000);
    const hold = holdsOfB(b.id)[0];
    const noShowPi = noShowsOf(b.id)[0]?.id;
    ok('2. midnight charges the $20 no-show fee', ns.courseFee.charged && ns.courseFee.amountCents === 2000, ns);
    ok('2. the hold charges only the $20 difference', later === 'charged' && holdsOfB(b.id).length === 1 && hold.amount === 2000, { later, holds: holdsOfB(b.id) });
    ok('2. …under its own idempotency key (a saved full-amount request is never replayed)', hold.key === `${await holdChargeKey(b.id, 'pm_han')}-net-${noShowPi}` && hold.key !== `cancelfee-${b.id}-pm_han`, hold.key);
    ok('2. the booking keeps $20 of the hold; the $40 agreed stays as agreed', after.paymentStatus === 'cancellation_fee_charged' && after.cancellationFeeChargeId === hold.id && after.cancellationFeeTotal === 4000 && after.holdKeptCents === 2000, after);
    const mail = mailTo(b.golferEmail);
    ok('2. the golfer is told the $20 that was charged, not the $40 hold, and nothing else', mail.length === 1 && mail[0].text.includes('$20') && !mail[0].text.includes('$40'), mail.map(m => m.text.slice(0, 300)));
    ok('2. the course kept $40 = max(no-show fee, hold)', courseNet(b.id) === 4000 && (await ledgerNet(b.id)) === 4000, { s: courseNet(b.id), l: await ledgerNet(b.id) });
    const rc = await receiptCharges(b.id);
    ok('2. the receipt totals what the card was really charged ($40: the $20 hold charge and the $20 no-show fee)', chargedNowCents(rc) === courseNet(b.id) && courseNet(b.id) === 4000 && rc.some(c => /hold|Late-cancellation/.test(c.label) && c.amountCents === 2000), rc);
    ok('2. trimming again does nothing', (await trimHoldAfterNoShow(b.id)) === 'none' && !refunds.some(r => r.pi === hold.id));
    ok('2. the crons don\'t charge it again', (await chargeCutoffHold(b.id)) === 'changed' && holdsOfB(b.id).length === 1);
    const re = await undoAndRemark(b.id);
    ok('2. Undo no-show then a new mark: the new charge is $40 − $20 kept = $20, so the course is back at $40', re.courseFee.charged && re.courseFee.amountCents === 2000 && courseNet(b.id) === 4000 && (await ledgerNet(b.id)) === 4000, { re, s: courseNet(b.id) });
    ok('2. …and that new charge trims nothing', !refunds.some(r => r.pi === hold.id) && (await get(b.id)).holdKeptCents === 2000);
  }

  // ── 2b. The net hold's ledger row is lost: still no second trim (the excess is worked out from the fees, not a note) ──
  {
    const b = await book(4000, 2000);
    holdDeclines = true; await chargeCutoffHold(b.id); holdDeclines = false;
    await markNoShow(b.id, staff);
    await chargeNoShow(b.id);
    failHoldLedger = true;
    const r = await chargeCutoffHold(b.id);
    failHoldLedger = false;
    const h = holdsOfB(b.id)[0];
    ok('2b. the net hold is charged though its ledger row failed', r === 'charged' && h?.amount === 2000 && !(await prisma.moneyMove.findFirst({ where: { bookingId: b.id, what: 'hold', direction: 'in' } })), r);
    ok('2b. no trim follows, now or later', (await trimHoldAfterNoShow(b.id)) === 'none' && !refunds.some(x => x.pi === h.id) && (await get(b.id)).holdKeptCents === 2000);
  }

  // ── 3. The 09:00 race: the whole hold lands while the no-show charge is at Stripe — the excess comes back once ──
  for (const [hold, noShow, keep] of [[2000, 4000, 0], [4000, 2000, 2000]] as const) {
    const b = await book(hold, noShow);
    await markNoShow(b.id, staff);
    let raced = '';
    onPi.course = async () => { raced = await chargeCutoffHold(b.id); }; // the daily cron's hold, mid no-show charge
    const ns = await chargeNoShow(b.id);
    const h = holdsOfB(b.id)[0];
    const after = await get(b.id);
    const back = refunds.filter(r => r.pi === h?.id);
    const tag = `3. race (hold ${usd(hold)}, no-show ${usd(noShow)})`;
    ok(`${tag}: the no-show charge read no hold and took the full fee; the hold took its full amount`, raced === 'charged' && h?.amount === hold && ns.courseFee.charged && ns.courseFee.amountCents === noShow, { raced, ns });
    ok(`${tag}: ${usd(hold - keep)} of the hold comes back once; the booking keeps its hold charge and ${usd(keep)} of it`, back.length === 1 && back[0].amount === hold - keep
      && after.paymentStatus === 'cancellation_fee_charged' && after.cancellationFeeChargeId === h.id && after.holdKeptCents === keep && after.cancellationFeeTotal === hold, { back, after });
    ok(`${tag}: the course kept max(no-show fee, hold), on Stripe and on the ledger`, courseNet(b.id) === Math.max(hold, noShow) && (await ledgerNet(b.id)) === Math.max(hold, noShow), { s: courseNet(b.id), l: await ledgerNet(b.id) });
    const ev = await prisma.paymentEvent.findMany({ where: { bookingId: b.id, kind: { in: ['hold_refunded', 'refund_failed'] } } });
    const rc = await receiptCharges(b.id);
    ok(`${tag}: the receipt totals ${usd(Math.max(hold, noShow))} (the hold charge, the no-show fee, the part refunded)`, chargedNowCents(rc) === Math.max(hold, noShow), rc);
    ok(`${tag}: one hold_refunded row, no refund_failed`, ev.length === 1 && ev[0].kind === 'hold_refunded' && ev[0].amountCents === hold - keep, ev);
    const mail = mailTo(b.golferEmail);
    ok(`${tag}: the hold email said ${usd(hold)} (sent before the trim) and one refund email says ${usd(hold - keep)} came back`,
      mail.length === 2 && mail[0].text.includes(usd(hold)) && /Refund/.test(mail[1].subject) && mail[1].text.includes(usd(hold - keep)), mail.map(m => [m.subject, m.text.slice(0, 200)]));
    ok(`${tag}: trimming again does nothing; the crons leave it`, (await trimHoldAfterNoShow(b.id)) === 'none' && refunds.filter(r => r.pi === h.id).length === 1 && (await chargeCutoffHold(b.id)) === 'changed');
    if (!keep) {
      const re = await undoAndRemark(b.id);
      ok(`${tag}: Undo no-show then a new mark charges the full ${usd(noShow)} again (nothing of the hold kept) — the course is at ${usd(noShow)}`, re.courseFee.charged && re.courseFee.amountCents === noShow && courseNet(b.id) === noShow, { re, s: courseNet(b.id) });
    }
  }

  // ── 3b. The other interleaving: the whole no-show charge runs while the hold is at Stripe ──
  {
    const b = await book(2000, 4000);
    await markNoShow(b.id, staff);
    let ns: Awaited<ReturnType<typeof chargeNoShow>> | null = null;
    onPi.hold = async () => { ns = await chargeNoShow(b.id); };
    const r = await chargeCutoffHold(b.id);
    const h = holdsOfB(b.id)[0];
    const after = await get(b.id);
    ok('3b. the hold that was at Stripe during the no-show charge gives its excess back after recording', r === 'charged' && (ns as unknown as { courseFee: { amountCents: number } })?.courseFee.amountCents === 4000
      && refunds.filter(x => x.pi === h.id).length === 1 && after.cancellationFeeChargeId === h.id && after.holdKeptCents === 0, { r, ns, after });
    ok('3b. the course kept $40', courseNet(b.id) === 4000 && (await ledgerNet(b.id)) === 4000, { s: courseNet(b.id), l: await ledgerNet(b.id) });
    ok('3b. no hold email and no refund email (the trim ran before the email: nothing kept)', !mailTo(b.golferEmail).length, mailTo(b.golferEmail).map(m => m.subject));
  }

  // ── 3c. A second trim from inside the first one's refund (Stripe would answer "in progress" or "mismatch") ──
  for (const second of ['while the refund is in flight', 'with the excess worked out again'] as const) {
    const b = await book(4000, 2000);
    await markNoShow(b.id, staff);
    onPi.course = async () => { await chargeCutoffHold(b.id); };
    let nested = '';
    // The second trim runs inside the first trim's refund call (the no-show side's), as the hold side's would.
    onRefund = async () => {
      if (second === 'with the excess worked out again') await prisma.booking.updateMany({ where: { id: b.id }, data: { holdKeptCents: 3000 } }); // a stale read would refund another amount
      nested = await trimHoldAfterNoShow(b.id);
      if (second === 'with the excess worked out again') await prisma.booking.updateMany({ where: { id: b.id }, data: { holdKeptCents: null } });
    };
    await chargeNoShow(b.id);
    const h = holdsOfB(b.id)[0];
    const after = await get(b.id);
    const ev = await prisma.paymentEvent.count({ where: { bookingId: b.id, kind: 'refund_failed' } });
    ok(`3c. a second trim ${second} stops at the claim: exactly one refund, the booking keeps its hold and charge id, no refund_failed`,
      nested === 'none' && refunds.filter(r => r.pi === h.id).length === 1 && after.cancellationFeeChargeId === h.id && after.paymentStatus === 'cancellation_fee_charged' && after.holdKeptCents === 2000 && ev === 0
      && !!(await prisma.rateLimit.findUnique({ where: { key: holdNetKey(b.id, h.id, noShowsOf(b.id)[0].id) } })), { nested, refunds: refunds.filter(r => r.pi === h.id), after, ev });
  }

  // ── 4. Older terms: the hold plus the full no-show fee, as they said — unchanged ──
  {
    const { b, ns, later, after } = await holdAfterNoShow(2000, 4000, { termsVersion: '2026-11-29' });
    ok('4. older terms: midnight charges the full $40', ns.courseFee.charged && ns.courseFee.amountCents === 4000, ns);
    ok('4. older terms: the hold still charges its full $20 under the plain key', later === 'charged' && holdsOfB(b.id)[0]?.amount === 2000 && holdsOfB(b.id)[0]?.key === `cancelfee-${b.id}-pm_han` && after.cancellationFeeTotal === 2000 && after.holdKeptCents === null, { later, holds: holdsOfB(b.id) });
    ok('4. older terms: nothing is trimmed', refunds.every(r => r.pi !== holdsOfB(b.id)[0].id) && (await trimHoldAfterNoShow(b.id)) === 'none' && courseNet(b.id) === 6000);
    ok('4. older terms: the hold email states the $20', mailTo(b.golferEmail).length === 1 && mailTo(b.golferEmail)[0].text.includes('$20'));
  }

  // ── 5. The normal order is unchanged: hold first, then the no-show fee less the hold ──
  {
    const b = await book(2000, 4000);
    const r = await chargeCutoffHold(b.id);
    await markNoShow(b.id, staff);
    const ns = await chargeNoShow(b.id);
    ok('5. normal order: the full $20 hold under the plain key', r === 'charged' && holdsOfB(b.id)[0]?.amount === 2000 && holdsOfB(b.id)[0]?.key === `cancelfee-${b.id}-pm_han` && (await get(b.id)).holdKeptCents === null, holdsOfB(b.id));
    ok('5. normal order: midnight charges $40 − $20 = $20, nothing refunded', ns.courseFee.charged && ns.courseFee.amountCents === 2000 && refunds.every(x => x.pi !== holdsOfB(b.id)[0].id), ns);
    ok('5. normal order: the course kept $40; one hold email, no refund email', courseNet(b.id) === 4000 && (await ledgerNet(b.id)) === 4000 && mailTo(b.golferEmail).length === 1);
    const big = await book(4000, 2000);
    await chargeCutoffHold(big.id);
    await markNoShow(big.id, staff);
    const ns2 = await chargeNoShow(big.id);
    ok('5. normal order with a hold above the no-show fee: no no-show charge, the $40 hold stands', !ns2.courseFee.charged && courseNet(big.id) === 4000 && (await trimHoldAfterNoShow(big.id)) === 'none', ns2);
  }

  // ── 6. Holds reporting (HOLDS-NOT-REVENUE): a trimmed hold reads as the smaller hold, not a kept hold plus a refund ──
  {
    const rep = await mkCourse('rep');
    const b = await book(4000, 2000, {}, rep.id);
    await markNoShow(b.id, staff);
    onPi.course = async () => { await chargeCutoffHold(b.id); };
    await chargeNoShow(b.id);
    const from = new Date(Date.now() - 3 * 86_400_000), to = new Date(Date.now() + 86_400_000);
    const { kept, held } = await holdsIn(rep.id, from, to);
    const inK = kept.filter(k => k.direction === 'in').reduce((s, k) => s + k.amountCents, 0), outK = kept.filter(k => k.direction === 'out').reduce((s, k) => s + k.amountCents, 0);
    ok('6. reporting: the trimmed hold counts as $20 taken and $20 kept, nothing given back or refunded after it was kept',
      held.takenCents === 2000 && held.keptCents === 2000 && held.givenBackCents === 0 && held.heldCents === 0 && inK === 2000 && outK === 0, { held, kept });
    const full = await book(2000, 4000, {}, rep.id);
    await markNoShow(full.id, staff);
    onPi.course = async () => { await chargeCutoffHold(full.id); };
    await chargeNoShow(full.id);
    const r2 = await holdsIn(rep.id, from, to);
    ok('6. reporting: a hold trimmed to nothing adds nothing taken, kept or refunded', r2.held.takenCents === 2000 && r2.held.keptCents === 2000 && r2.held.givenBackCents === 0 && r2.kept.every(k => k.direction === 'in') && r2.kept.reduce((s, k) => s + k.amountCents, 0) === 2000, r2);
  }

  // ── 7. PARTIAL-1 receipts: a cron-charged per-player $40 hold shared by a late-arrival split shows each part's share ──
  {
    const sp = await mkCourse('split');
    await prisma.course.update({ where: { id: sp.id }, data: { lateFeeBasis: 'player', noShowFeeBasis: 'player' } });
    const b = await book(4000, 0, {}, sp.id);
    const r = await chargeCutoffHold(b.id);
    const split = await splitOffLateArrivals(sp.id, b.id, 1, staff);
    const lateId = split.ok ? split.newBookingId : '';
    const [booker, latePart] = await Promise.all([get(b.id), lateId ? get(lateId) : null]);
    ok('7. split: the $40 hold is charged once and shared $20 / $20', r === 'charged' && split.ok && booker.cancellationFeeTotal === 2000 && latePart?.cancellationFeeTotal === 2000 && latePart?.cancellationFeeChargeId === booker.cancellationFeeChargeId, { r, split, booker: booker.cancellationFeeTotal, late: latePart?.cancellationFeeTotal });
    const [rb, rl] = await Promise.all([receiptCharges(b.id), receiptCharges(lateId)]);
    ok('7. split: each part\'s receipt shows its $20 share, not the whole $40 charge', chargedNowCents(rb) === 2000 && chargedNowCents(rl) === 2000, { rb, rl });
    const ci = await performCheckIn(b.id, staff);
    const rb2 = await receiptCharges(b.id), rl2 = await receiptCharges(lateId);
    const holdLine = rb2.find(c => /Late-cancellation/.test(c.label));
    ok('7. split: after the booker checks in, its hold line is $20 given back and the late part still shows $20', 'success' in ci && !!holdLine && holdLine.amountCents === 2000 && holdLine.refunded && chargedNowCents(rl2) === 2000
      && refunds.filter(x => x.pi === booker.cancellationFeeChargeId).reduce((t, x) => t + x.amount, 0) === 2000, { ci, rb2, rl2 });
  }

  // ── 8. A hold kept at less than the fee agreed is never split: after Undo no-show the group checks in whole ──
  for (const shape of ['trimmed', 'net'] as const) {
    const b = await book(4000, 2000);
    if (shape === 'trimmed') {
      await markNoShow(b.id, staff);
      onPi.course = async () => { await chargeCutoffHold(b.id); };
      await chargeNoShow(b.id);
    } else {
      holdDeclines = true; await chargeCutoffHold(b.id); holdDeclines = false;
      await markNoShow(b.id, staff);
      await chargeNoShow(b.id);
      await chargeCutoffHold(b.id);
    }
    // Staff "Undo no-show" (as the route does it).
    await prisma.booking.update({ where: { id: b.id }, data: { noShowAt: null } });
    await refundNoShowFee(b.id, 'test');
    const before = await get(b.id);
    const sp = await splitOffLateArrivals(course.id, b.id, 1, staff);
    ok(`8. ${shape}: the hold keeps $20 of $40, and a late-arrival split is refused with a plain reason`, before.holdKeptCents === 2000 && !sp.ok && /hold was already refunded/.test(sp.ok ? '' : sp.error), { before: before.holdKeptCents, sp });
    const holdId = before.cancellationFeeChargeId;
    const ci = shape === 'trimmed' ? await performCheckIn(b.id, staff, { checkedInPlayers: 1 }) : await performCheckIn(b.id, staff);
    const after = await get(b.id);
    const parts = await prisma.booking.count({ where: { splitFromId: b.id } });
    const back = refunds.filter(r => r.pi === holdId).reduce((t, r) => t + r.amount, 0);
    ok(`8. ${shape}: check-in ${shape === 'trimmed' ? 'of fewer players falls back to' : 'takes'} the whole group — no part split off, the $20 still held comes back once`,
      'success' in ci && after.status === 'completed' && parts === 0 && back === (shape === 'trimmed' ? 4000 : 2000), { ci, status: after.status, parts, back });
  }

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

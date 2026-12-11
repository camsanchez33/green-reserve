// A refund of the cutoff hold or late fee is a 'hold_refunded' row, never a 'refund': every reader takes
// 'refund' as money back on the ROUND, so a refunded $20 hold used to cut what was left to refund on the
// round by $20 and lower the admin golfer record's "collected".
//  1. The webhook copy of a hold refund doesn't lower the round's refundable amount (refund-booking, staff-refund).
//  2. The admin golfer record's "collected" is unchanged by it.
//  3. A refund of the round's own charge still records 'refund'.
//  4. Webhook replays don't add rows, and a round refund the webhook ledgered first is recorded once.
//  5. The transactions export shows a hold refund as its own row with no GreenReserve fee; the receipt shows
//     a late fee refunded from the Stripe dashboard as "Refunded to your card"; a refunded duplicate reader
//     payment doesn't count as a round refund either.
// Real database; Stripe is stubbed. Run: npx tsx scripts/hold-refund-kind-db-test.ts
import { NextRequest } from 'next/server';

// next/headers only works inside a real request: route handlers here read this jar instead.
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

import { prisma } from '../src/lib/prisma';
import { stripe } from '../src/lib/stripe';
import { stubChargeFacts } from './stripe-charge-stub';
import { refundBooking } from '../src/lib/refund-booking';
import { refundRound } from '../src/lib/staff-refund';
import { signAdminToken } from '../src/lib/admin-session';
import { receiptCharges } from '../src/lib/receipt-charges';
import { recordMove } from '../src/lib/money-ledger';
import { recordPaymentEvent } from '../src/lib/refund-booking';

const TAG = 'holdrefkind';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

const calls: { pi: string; amount?: number }[] = [];
let beforeReturn: null | ((refundId: string) => Promise<void>) = null; // runs once, just before Stripe "answers"
// A round here is $103 with GreenReserve's $3 on it; a hold or late fee carries no application fee.
stubChargeFacts(id => id.includes('_hold_') ? { amount: 2000 } : { amount: 10300, fee: 300 });
(stripe.refunds as unknown as { create: unknown }).create = async (p: { payment_intent: string; amount?: number }) => {
  calls.push({ pi: p.payment_intent, amount: p.amount });
  const id = `re_${TAG}_${calls.length}`;
  if (beforeReturn) { const f = beforeReturn; beforeReturn = null; await f(id); }
  return { id, amount: p.amount ?? 0 };
};

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.paymentEvent.deleteMany({ where: { booking: { courseId: { in: ids } } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminAuditLog.deleteMany({ where: { admin: { email: { startsWith: TAG } } } }).catch(() => {});
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } }).catch(() => {});
}

(async () => {
  await cleanup();
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_hold_refund_kind';
  const { POST: webhook } = await import('../src/app/api/stripe/webhook/route');
  const { GET: golfers } = await import('../src/app/api/admin/golfers/route');
  const deliver = async (id: string, pi: string, refundId: string, amount: number, chargeAmount: number) => {
    const evt = JSON.stringify({ id, object: 'event', type: 'charge.refunded', data: { object: {
      id: `ch_${refundId}`, object: 'charge', payment_intent: pi, amount: chargeAmount, amount_refunded: amount, refunded: amount >= chargeAmount,
      refunds: { object: 'list', data: [{ id: refundId, object: 'refund', amount, reason: null, status: 'succeeded' }] } } } });
    const sig = stripe.webhooks.generateTestHeaderString({ payload: evt, secret: process.env.STRIPE_WEBHOOK_SECRET as string });
    return webhook(new NextRequest('http://localhost/api/stripe/webhook', { method: 'POST', body: evt, headers: { 'stripe-signature': sig } }));
  };

  const op = await prisma.courseOperator.create({ data: { name: 'x', email: `${TAG}@t.local`, password: 'x' } });
  const c = await prisma.course.create({ data: { name: 'Hold GC', slug: `${TAG}-a`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '0', holes: 18, timezone: 'UTC', stripeAccountId: 'acct_test_hold', stripeAccountActive: true, liveStatus: 'live', active: true } });
  let minute = 0;
  const email = `${TAG}+g@t.local`;
  // A round of $103 paid by card at check-in ($100 the course's, $3 GreenReserve's), after a $20 cutoff hold was taken.
  const book = async (n: string) => {
    const tt = await prisma.teeTime.create({ data: { courseId: c.id, date: '2031-05-13', time: `08:${String(minute++).padStart(2, '0')}`, holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 2 } });
    return prisma.booking.create({ data: { teeTimeId: tt.id, courseId: c.id, golferName: 'Pat Hold', golferEmail: email, players: 2,
      greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300, roundChargedCents: 10300, status: 'completed', paymentStatus: 'paid', checkedInAt: new Date(),
      roundPaymentIntentId: `pi_${TAG}_round_${n}`, cancellationFeeTotal: 2000, cancellationFeeChargeId: `pi_${TAG}_hold_${n}`, cancellationFeeChargedAt: new Date() } });
  };

  // The hold given back at check-in: the product refunds it, then the webhook ledgers Stripe's copy.
  const a = await book('a');
  let res = await deliver('evt_hold_a', a.cancellationFeeChargeId, `re_${TAG}_hold_a`, 2000, 2000);
  let rows = await prisma.paymentEvent.findMany({ where: { bookingId: a.id } });
  ok('the webhook records a hold refund as hold_refunded, not a round refund', res.status === 200 && rows.length === 1 && rows[0].kind === 'hold_refunded' && rows[0].amountCents === 2000, rows);
  res = await deliver('evt_hold_a', a.cancellationFeeChargeId, `re_${TAG}_hold_a`, 2000, 2000);
  await deliver('evt_hold_a2', a.cancellationFeeChargeId, `re_${TAG}_hold_a`, 2000, 2000);
  ok('webhook replays (same event, or a new event for the same refund) add no row', res.status === 200 && (await prisma.paymentEvent.count({ where: { bookingId: a.id } })) === 1);
  ok('…and the round stays paid', (await prisma.booking.findUniqueOrThrow({ where: { id: a.id } })).paymentStatus === 'paid');

  // refund-booking: the whole $103 round charge is still there to refund.
  const full = await refundBooking(a.id, { reason: 'Rained off', actor: 'admin', actorName: 'tester' });
  ok('refund-booking still refunds the whole round after a hold refund ($103, not $83)', full.ok && full.amountCents === 10300 && calls.at(-1)?.amount === 10300 && calls.at(-1)?.pi === a.roundPaymentIntentId, { full, call: calls.at(-1) });

  // staff-refund: the course's whole $100 share is still there to refund.
  const b = await book('b');
  await deliver('evt_hold_b', b.cancellationFeeChargeId, `re_${TAG}_hold_b`, 2000, 2000);
  const share = await refundRound(c.id, b.id, { reason: 'Two holes closed', actorName: 'desk', actor: { type: 'staff', id: null } });
  ok('staff-refund still gives back the course\'s whole $100 share after a hold refund', share.ok && (share as { amountCents: number }).amountCents === 10000, share);

  // The admin golfer record: the hold refund doesn't lower what was collected on the round.
  const d = await book('d');
  await deliver('evt_hold_d', d.cancellationFeeChargeId, `re_${TAG}_hold_d`, 2000, 2000);
  // …and a second card-reader payment on it, given back in full (reader-rounds), isn't a round refund either.
  await prisma.paymentEvent.create({ data: { bookingId: d.id, kind: 'duplicate_refunded', amountCents: 10300, stripeId: `re_${TAG}_dup_d`, actor: 'system', detail: 'Card reader payment refunded' } });
  const admin = await prisma.adminUser.create({ data: { name: 'Hold Mgr', email: `${TAG}+admin@t.local`, passwordHash: 'x', role: 'manager', active: true } });
  jar = { admin_session: await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role: 'manager', mfa: true, sv: 0 }) };
  const g = await golfers(new NextRequest(`http://localhost/api/admin/golfers?guest=${encodeURIComponent(email)}`));
  const gj = ((await g.json()) as { golfer?: { trust: { lifetimeCollected: number; refunded: number }; bookings: { id: string; refundedTotal: number }[] } }).golfer ?? null;
  const dRow = gj?.bookings.find(x => x.id === d.id);
  ok('admin golfers: a hold refund leaves the round\'s refunded total at $0', g.status === 200 && dRow?.refundedTotal === 0, { status: g.status, dRow });
  // a: $103 refunded in full; b: $100 refunded; d: nothing refunded → collected = 0 + 3 + 103.
  ok('admin golfers: "collected" counts only round refunds ($106), not the hold refund', gj?.trust.lifetimeCollected === 106 && gj?.trust.refunded === 203, gj?.trust);
  // A round paid in cash at the counter ('paid_offline', as settleAtCounter leaves it: no card charge) is in "Paid in
  // total" at what the counter took: the $100 round, never the $3 GreenReserve fee the counter doesn't collect.
  const cashTT = await prisma.teeTime.create({ data: { courseId: c.id, date: '2031-05-14', time: '09:00', holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 2 } });
  const cash = await prisma.booking.create({ data: { teeTimeId: cashTT.id, courseId: c.id, golferName: 'Pat Hold', golferEmail: email, players: 2,
    greenFeeTotal: 10000, cartFeeTotal: 0, accessFeeTotal: 300, totalAmount: 10300, status: 'completed', paymentStatus: 'paid_offline', paidOffline: true, paidAt: new Date(), checkedInAt: new Date(), checkedInPlayers: 2 } });
  const trustNow = async () => ((await (await golfers(new NextRequest(`http://localhost/api/admin/golfers?guest=${encodeURIComponent(email)}`))).json()) as { golfer?: { trust: { lifetimeCollected: number } } }).golfer?.trust.lifetimeCollected;
  let tot = await trustNow();
  ok('admin golfers: a cash round counts in "Paid in total" at what the counter took ($100, no GreenReserve fee)', tot === 106 + 100, tot);
  // A group of 4 where only 2 showed and paid in cash: the counter priced 2 players ($50 each), not the group.
  const partTT = await prisma.teeTime.create({ data: { courseId: c.id, date: '2031-05-14', time: '09:10', holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4, playersBooked: 4 } });
  const part = await prisma.booking.create({ data: { teeTimeId: partTT.id, courseId: c.id, golferName: 'Pat Hold', golferEmail: email, players: 4,
    greenFeeTotal: 20000, cartFeeTotal: 0, accessFeeTotal: 600, totalAmount: 20600, status: 'completed', paymentStatus: 'paid_offline', paidOffline: true, paidAt: new Date(), checkedInAt: new Date(), checkedInPlayers: 2 } });
  tot = await trustNow();
  ok('admin golfers: a part group paid in cash counts only the players who showed ($100)', tot === 106 + 100 + 100, tot);
  // A round refunded to the card in full and then paid again in cash: the card nets to $0, the cash counts.
  const again = await book('again');
  await prisma.paymentEvent.create({ data: { bookingId: again.id, kind: 'refund', amountCents: 10300, stripeId: `re_${TAG}_again`, actor: 'staff', detail: 'test: refunded to the card' } });
  await prisma.booking.update({ where: { id: again.id }, data: { paymentStatus: 'paid_offline', paidOffline: true, paidAt: new Date(), checkedInPlayers: 2 } });
  tot = await trustNow();
  ok('admin golfers: refunded to the card, then paid in cash: card $0 + cash $100', tot === 106 + 100 + 100 + 100, tot);
  await prisma.booking.updateMany({ where: { id: { in: [cash.id, part.id, again.id] } }, data: { status: 'cancelled', paymentStatus: 'card_on_file', paidOffline: false, paidAt: null, cancelledAt: new Date() } });

  // A card-reader payment that went through on a round cancelled meanwhile, given back in full — written exactly as
  // reader-rounds writes it: the charge in, the refund out (its GreenReserve fee back), and a duplicate_refunded row.
  // Its fee ($4.50) is not the booking's own ($3), so only the ledger's figure nets it.
  const x = await book('x');
  await prisma.booking.update({ where: { id: x.id }, data: { status: 'cancelled', paymentStatus: 'card_on_file', roundPaymentIntentId: '', checkedInAt: null, cancelledAt: new Date(), cancellationFeeTotal: 0, cancellationFeeChargeId: '', cancellationFeeChargedAt: null } });
  await recordMove({ courseId: c.id, what: 'round', direction: 'in', method: 'card_present', account: 'course', amountCents: 10300, platformFeeCents: 450, stripeId: `pi_${TAG}_dup_x`, bookingId: x.id, actor: 'staff', note: 'card reader, a second payment' });
  await recordMove({ courseId: c.id, what: 'round', direction: 'out', method: 'card_present', account: 'course', amountCents: 10300, platformFeeCents: 450, stripeId: `re_${TAG}_dup_x`, bookingId: x.id, actor: 'system', note: 'card reader, a second payment given back' });
  await recordPaymentEvent({ bookingId: x.id, kind: 'duplicate_refunded', amountCents: 10300, stripeId: `re_${TAG}_dup_x`, actor: 'system', detail: 'Card reader payment refunded — the round was already paid or cancelled' });

  // The transactions export: the hold refund is its own row, the course's money, no GreenReserve fee in it.
  const { GET: exportTx } = await import('../src/app/api/admin/transactions/export/route');
  const today = new Date().toISOString().slice(0, 10);
  const csv = await (await exportTx(new NextRequest(`http://localhost/api/admin/transactions/export?from=${today}&to=${today}`))).text();
  const dLines = csv.split('\n').filter(l => l.endsWith(`,${d.id}`)).map(l => l.split(','));
  const holdLines = dLines.filter(l => l[1] === 'late_cancellation_fee_refund');
  ok('export: one late_cancellation_fee_refund row at -20.00 with GreenReserve fee 0.00 and course net -20.00', holdLines.length === 1 && holdLines[0][8] === '-20.00' && holdLines[0][12] === '0.00' && holdLines[0][13] === '-20.00', dLines);
  ok('export: no round refund row for the hold', !dLines.some(l => l[1] === 'refund'), dLines);
  // …and the duplicate reader payment nets to nothing: its ledger charge row and its own refund row, fee from the ledger.
  const xLines = csv.split('\n').filter(l => l.endsWith(`,${x.id}`)).map(l => l.split(','));
  const sum = (i: number) => xLines.reduce((t, l) => t + Math.round(Number(l[i]) * 100), 0);
  ok('export: a refunded duplicate reader payment is a charge row and a duplicate_payment_refund row that sum to 0.00 gross and 0.00 fee',
    xLines.length === 2 && xLines.some(l => l[1] === 'round_charge' && l[8] === '103.00' && l[12] === '4.50') && xLines.some(l => l[1] === 'duplicate_payment_refund' && l[8] === '-103.00' && l[12] === '-4.50') && sum(8) === 0 && sum(12) === 0 && sum(13) === 0, xLines);

  // The receipt: a late fee kept on a cancel, refunded from the Stripe dashboard, is money back on the card.
  const f = await book('f');
  await prisma.booking.update({ where: { id: f.id }, data: { status: 'cancelled', paymentStatus: 'cancellation_fee_charged', roundPaymentIntentId: '', checkedInAt: null, cancelledAt: new Date(), lateFeeTimingAtBooking: 'late_cancel' } });
  await deliver('evt_late_f', f.cancellationFeeChargeId, `re_${TAG}_late_f`, 2000, 2000);
  const fr = await receiptCharges(f.id);
  ok('receipt: a late fee refunded from the Stripe dashboard shows "Refunded to your card" at -$20', fr.some(x => x.label === 'Refunded to your card' && x.amountCents === -2000), fr);

  // A round refund the webhook ledgered before refundBooking got Stripe's answer: one row, and the round reads refunded.
  const gb = await book('g');
  await prisma.booking.update({ where: { id: gb.id }, data: { shopLockedAt: new Date() } });
  beforeReturn = async (id) => { await deliver('evt_round_g', gb.roundPaymentIntentId, id, 10300, 10300); };
  const gr = await refundBooking(gb.id, { reason: 'Rained off', actor: 'admin', actorName: 'tester' });
  const gRows = await prisma.paymentEvent.findMany({ where: { bookingId: gb.id } });
  ok('a round refund the webhook recorded first is recorded once', gr.ok && gRows.length === 1 && gRows[0].kind === 'refund' && gRows[0].stripeId === gr.refundId, gRows);
  const gAfter = await prisma.booking.findUniqueOrThrow({ where: { id: gb.id } });
  ok('…and the round still reads refunded, its charge claim cleared', gAfter.paymentStatus === 'refunded' && gAfter.shopLockedAt === null, gAfter);
  ok('…and the row says who refunded it and why, not just "stripe"', gRows[0]?.actor === 'admin' && gRows[0]?.actorName === 'tester' && gRows[0]?.detail === 'Rained off', gRows[0]);

  // Staff refund the course's whole share while the webhook ledgers it first: still one row, taken over by staff,
  // and the round still reads refunded, gets its Timeline event and its email.
  const hb = await book('h');
  beforeReturn = async (id) => { await deliver('evt_round_h', hb.roundPaymentIntentId, id, 10000, 10300); };
  const errs: string[] = [];
  const origErr = console.error;
  console.error = (...a: unknown[]) => { errs.push(a.map(String).join(' ')); };
  const hr = await refundRound(c.id, hb.id, { reason: 'Closed course', actorName: 'desk', actor: { type: 'staff', id: null } });
  console.error = origErr;
  const hRows = await prisma.paymentEvent.findMany({ where: { bookingId: hb.id } });
  const hAfter = await prisma.booking.findUniqueOrThrow({ where: { id: hb.id } });
  ok('staff refund the webhook recorded first: one refund row, now the desk\'s with its reason', hr.ok && hRows.length === 1 && hRows[0].kind === 'refund' && hRows[0].actor === 'operator' && hRows[0].actorName === 'desk' && hRows[0].detail === 'Closed course', { hr, hRows });
  ok('…the round reads refunded and is on the Timeline', hAfter.paymentStatus === 'refunded' && !!(await prisma.bookingEvent.findFirst({ where: { bookingId: hb.id, type: 'round_refunded' } })), hAfter.paymentStatus);
  ok('…and the golfer\'s email is sent (here it fails without a mail key, which shows it was tried)', errs.some(e => e.includes('staff_refund.email.fail') && e.includes(hb.id)), errs);

  // A refund of the round's own charge from the Stripe dashboard is still a 'refund', once.
  const e = await book('e');
  await deliver('evt_round_e', e.roundPaymentIntentId, `re_${TAG}_round_e`, 5000, 10300);
  await deliver('evt_round_e', e.roundPaymentIntentId, `re_${TAG}_round_e`, 5000, 10300);
  const eRows = await prisma.paymentEvent.findMany({ where: { bookingId: e.id } });
  ok('a refund of the round\'s charge still records \'refund\' (and only once on replay)', eRows.length === 1 && eRows[0].kind === 'refund' && eRows[0].amountCents === 5000, eRows);
  const rest = await refundBooking(e.id, { reason: 'Rest of it', actor: 'admin', actorName: 'tester' });
  ok('…and it does lower what is left to refund on the round ($53)', rest.ok && rest.amountCents === 5300, rest);

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

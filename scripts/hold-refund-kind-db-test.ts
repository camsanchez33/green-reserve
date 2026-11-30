// A refund of the cutoff hold or late fee is a 'hold_refunded' row, never a 'refund': every reader takes
// 'refund' as money back on the ROUND, so a refunded $20 hold used to cut what was left to refund on the
// round by $20 and lower the admin golfer record's "collected".
//  1. The webhook copy of a hold refund doesn't lower the round's refundable amount (refund-booking, staff-refund).
//  2. The admin golfer record's "collected" is unchanged by it.
//  3. A refund of the round's own charge still records 'refund'.
//  4. Webhook replays don't add rows.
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
import { refundBooking } from '../src/lib/refund-booking';
import { refundRound } from '../src/lib/staff-refund';
import { signAdminToken } from '../src/lib/admin-session';

const TAG = 'holdrefkind';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

const calls: { pi: string; amount?: number }[] = [];
(stripe.refunds as unknown as { create: unknown }).create = async (p: { payment_intent: string; amount?: number }) => {
  calls.push({ pi: p.payment_intent, amount: p.amount });
  return { id: `re_${TAG}_${calls.length}`, amount: p.amount ?? 0 };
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
  const admin = await prisma.adminUser.create({ data: { name: 'Hold Mgr', email: `${TAG}+admin@t.local`, passwordHash: 'x', role: 'manager', active: true } });
  jar = { admin_session: await signAdminToken({ adminId: admin.id, email: admin.email, name: admin.name, role: 'manager', mfa: true, sv: 0 }) };
  const g = await golfers(new NextRequest(`http://localhost/api/admin/golfers?guest=${encodeURIComponent(email)}`));
  const gj = ((await g.json()) as { golfer?: { trust: { lifetimeCollected: number; refunded: number }; bookings: { id: string; refundedTotal: number }[] } }).golfer ?? null;
  const dRow = gj?.bookings.find(x => x.id === d.id);
  ok('admin golfers: a hold refund leaves the round\'s refunded total at $0', g.status === 200 && dRow?.refundedTotal === 0, { status: g.status, dRow });
  // a: $103 refunded in full; b: $100 refunded; d: nothing refunded → collected = 0 + 3 + 103.
  ok('admin golfers: "collected" counts only round refunds ($106), not the hold refund', gj?.trust.lifetimeCollected === 106 && gj?.trust.refunded === 203, gj?.trust);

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

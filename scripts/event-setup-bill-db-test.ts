// "Bill at Save" (Cam 2026-12-13, #751), against a real database: setup's Save makes the organizer's one bill, through
// createPayLink (kind balance, the headcount and $1.50/player fee as the Payments tab works them out), and a later
// save keeps it, makes it again at the new amount (the old unpaid link cancelled), or cancels it when it no longer
// applies. Never a second bill: not on a re-save, not on two saves at once, not after the course billed the organizer
// itself, not after it's paid. No Stripe connected: refused, nothing made. Another course: not found.
// Nothing is charged or sent (no PaymentIntent is made until a card is used). Needs a database.
// Run: npx tsx scripts/event-setup-bill-db-test.ts
import { prisma } from '../src/lib/prisma';
import { createEvent, updateEvent } from '../src/lib/course-events';
import { organizerBillAtSave, createPayLink, settleOpenPayment, eventFeeFor, SETUP_BILL_ACTOR, BILL_EXISTS } from '../src/lib/event-payments';
import { ACCESS_FEE_CENTS } from '../src/lib/booking-fees';

const TAG = 'evsetupbilltest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const courseId = { in: courses.map(c => c.id) };
  await prisma.moneyMove.deleteMany({ where: { courseId } });
  await prisma.teeTime.deleteMany({ where: { courseId } });
  await prisma.courseEvent.deleteMany({ where: { courseId } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function main() {
  await cleanup();
  const mk = async (n: number, stripe: boolean) => {
    const op = await prisma.courseOperator.create({ data: { name: 'B', email: `${TAG}${n}@test.local`, password: 'x' } });
    return prisma.course.create({ data: { name: `Bill ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'T', state: 'NJ', zipCode: '07000', holes: 18, liveStatus: 'live', active: true, timezone: 'UTC',
      ...(stripe ? { stripeAccountId: `acct_${TAG}${n}`, stripeAccountActive: true } : {}) } });
  };
  const a = await mk(1, true), b = await mk(2, true), noStripe = await mk(3, false);
  const input = { kind: 'outing', name: 'Rotary', date: '2031-09-06', format: 'shotgun', startTime: '08:00', players: 72, payer: 'organizer', pricePerPlayer: 85,
    organizerName: 'Pat Organizer', organizerEmail: 'Pat@Example.com', organizerPhone: '' } as Record<string, unknown>;
  const live = (eventId: string) => prisma.courseEventPayment.findMany({ where: { eventId, playerId: null, status: { in: ['open', 'paying', 'paid'] } }, orderBy: { createdAt: 'asc' } });
  const event = (id: string) => prisma.courseEvent.findUniqueOrThrow({ where: { id } });

  // Made at Save.
  const { event: ev } = await createEvent(a.id, input, 'o');
  const r1 = await organizerBillAtSave(a.id, ev.id);
  const bills1 = await live(ev.id);
  check('Save makes the organizer’s one bill', r1.ok && r1.value.state === 'made' && bills1.length === 1, r1);
  const bill = bills1[0];
  check('…a balance for the players expected at the price: 72 × $85', bill.kind === 'balance' && bill.headcount === 72 && bill.amountCents === 72 * 8500 && bill.method === 'link' && bill.status === 'open', bill);
  check('…GreenReserve’s fee as the Payments tab works it out (eventFeeFor balance: $1.50 a player when the fee is on)', bill.feeCents === eventFeeFor('balance', 72) && eventFeeFor('balance', 72, true) === 72 * ACCESS_FEE_CENTS);
  check('…to the organizer, labelled, made by setup, with a pay link', bill.payerEmail === 'pat@example.com' && bill.payerName === 'Pat Organizer' && bill.label === 'Bill for 72 players' && bill.createdBy === SETUP_BILL_ACTOR && !!bill.payToken
    && r1.ok && !!r1.value.bill?.payUrl?.includes(`/pay/event/${bill.id}?token=`), bill);
  check('…the headcount it bills is confirmed, as a balance sent from the Payments tab does', (await event(ev.id)).finalHeadcount === 72);
  check('…nothing is charged: no PaymentIntent, nothing on the ledger', !bill.paymentIntentId && (await prisma.moneyMove.count({ where: { courseId: a.id } })) === 0);

  // Re-save: never a second bill.
  const r2 = await organizerBillAtSave(a.id, ev.id);
  check('saving again keeps the same bill (no duplicate)', r2.ok && r2.value.state === 'kept' && r2.value.bill?.id === bill.id && (await live(ev.id)).length === 1, r2);
  const { event: race } = await createEvent(a.id, { ...input, name: 'Two saves at once' }, 'o');
  const both = await Promise.all([organizerBillAtSave(a.id, race.id), organizerBillAtSave(a.id, race.id), organizerBillAtSave(a.id, race.id)]);
  check('three saves at once on a new event make one bill', both.every(x => x.ok) && (await live(race.id)).length === 1, both);
  await updateEvent(a.id, race.id, { ...input, name: 'Two saves at once', players: 60 });
  const again = await Promise.all([organizerBillAtSave(a.id, race.id), organizerBillAtSave(a.id, race.id)]);
  const raced = await live(race.id);
  check('…and two at once after a change leave one bill, at the new amount', again.every(x => x.ok) && raced.length === 1 && raced[0].amountCents === 60 * 8500, { again, raced });
  const guard = await createPayLink(a.id, ev.id, { kind: 'balance', headcount: 72, amount: '6120' }, SETUP_BILL_ACTOR, { organizerBill: true });
  check('createPayLink’s organizerBill guard refuses a second bill under the event’s lock', !guard.ok && guard.status === 409 && guard.error === BILL_EXISTS, guard);

  // Change details: a new headcount makes it again; the old unpaid link is cancelled.
  await updateEvent(a.id, ev.id, { ...input, players: 80 });
  const r3 = await organizerBillAtSave(a.id, ev.id);
  const bills3 = await live(ev.id);
  check('more players expected: the unpaid bill is made again at 80 × $85', r3.ok && r3.value.state === 'remade' && bills3.length === 1 && bills3[0].amountCents === 80 * 8500 && bills3[0].headcount === 80, { r3, bills3 });
  check('…the old link is cancelled and can’t be paid', (await prisma.courseEventPayment.findUniqueOrThrow({ where: { id: bill.id } })).status === 'void');
  check('…and the confirmed headcount follows', (await event(ev.id)).finalHeadcount === 80);
  await updateEvent(a.id, ev.id, { ...input, players: 80, pricePerPlayer: 90 });
  const r4 = await organizerBillAtSave(a.id, ev.id);
  check('a new price makes it again too', r4.ok && r4.value.state === 'remade' && (await live(ev.id)).map(p => p.amountCents).join() === String(80 * 9000), r4);
  await updateEvent(a.id, ev.id, { ...input, players: 80, pricePerPlayer: 90, organizerEmail: 'new@example.com', organizerName: 'New Organizer' });
  const r5 = await organizerBillAtSave(a.id, ev.id);
  const bills5 = await live(ev.id);
  check('a new organizer gets the bill (the old organizer’s link is cancelled)', r5.ok && r5.value.state === 'remade' && bills5.length === 1 && bills5[0].payerEmail === 'new@example.com', { r5, bills5 });

  // The list and the guarantee, as the Payments tab counts them.
  const { event: ev2 } = await createEvent(a.id, { ...input, name: 'From a list' }, 'o');
  await prisma.courseEventPlayer.createMany({ data: Array.from({ length: 30 }, (_, i) => ({ eventId: ev2.id, name: `P${i}`, sortOrder: i })) });
  const l1 = await organizerBillAtSave(a.id, ev2.id);
  check('a list on the event: the bill counts the players on it (30), as the Payments tab does', l1.ok && l1.value.bill?.headcount === 30 && l1.value.bill?.amountCents === 30 * 8500, l1);
  await prisma.courseEvent.update({ where: { id: ev2.id }, data: { guaranteedPlayers: 40 } });
  const l2 = await organizerBillAtSave(a.id, ev2.id);
  check('…a guarantee above the list bills the guarantee (40)', l2.ok && l2.value.state === 'remade' && l2.value.bill?.headcount === 40 && (await live(ev2.id)).length === 1, l2);

  // Paid: kept, never a second bill; what's left is said.
  const paidId = (await live(ev2.id))[0].id;
  const paid = await settleOpenPayment(a.id, paidId, { method: 'check' });
  check('(the organizer pays the bill by check)', paid.ok, paid);
  await prisma.courseEvent.update({ where: { id: ev2.id }, data: { guaranteedPlayers: 44 } });
  const p1 = await organizerBillAtSave(a.id, ev2.id);
  check('a paid bill is kept; no second bill; the 4 more players’ $340 is what’s left', p1.ok && p1.value.state === 'kept' && p1.value.why === 'paid' && p1.value.leftCents === 4 * 8500 && (await live(ev2.id)).length === 1, p1);

  // The course billed the organizer itself: setup leaves the bill to the Payments tab.
  const { event: ev3 } = await createEvent(a.id, { ...input, name: 'Staff billed' }, 'o');
  const dep = await createPayLink(a.id, ev3.id, { kind: 'deposit', amount: '500', payerEmail: 'pat@example.com' }, 'staff@course');
  const s1 = await organizerBillAtSave(a.id, ev3.id);
  check('a deposit link the course sent: no setup bill beside it', dep.ok && s1.ok && s1.value.state === 'kept' && s1.value.why === 'staff' && (await live(ev3.id)).length === 1, s1);

  // No longer applies: cancelled.
  const { event: ev4 } = await createEvent(a.id, { ...input, name: 'Payer changes' }, 'o');
  await organizerBillAtSave(a.id, ev4.id);
  await updateEvent(a.id, ev4.id, { ...input, name: 'Payer changes', payer: 'players' });
  const c1 = await organizerBillAtSave(a.id, ev4.id);
  check('players pay now: setup’s unpaid bill is cancelled', c1.ok && c1.value.state === 'cancelled' && (await live(ev4.id)).length === 0, c1);
  check('…and the headcount it confirmed goes with it', (await event(ev4.id)).finalHeadcount === null);
  const c2 = await organizerBillAtSave(a.id, ev4.id);
  check('…saving again does nothing more', c2.ok && c2.value.state === 'none', c2);
  const { event: ev5 } = await createEvent(a.id, { ...input, name: 'Payments off', paymentsOn: false }, 'o');
  const off = await organizerBillAtSave(a.id, ev5.id);
  check('payments off: no bill', off.ok && off.value.state === 'none' && (await live(ev5.id)).length === 0, off);
  const { event: ev6 } = await createEvent(a.id, { ...input, name: 'Turned off later' }, 'o');
  await organizerBillAtSave(a.id, ev6.id);
  const u6 = await updateEvent(a.id, ev6.id, { ...input, name: 'Turned off later', paymentsOn: false });
  const o6 = await organizerBillAtSave(a.id, ev6.id);
  check('payments turned off later: the bill is cancelled with the other links', !!u6 && u6.linksVoided === 1 && o6.ok && o6.value.state === 'none' && (await live(ev6.id)).length === 0, { u6: u6?.linksVoided, o6 });

  // Refused.
  const { event: ns } = await createEvent(noStripe.id, input, 'o');
  const n1 = await organizerBillAtSave(noStripe.id, ns.id);
  check('no Stripe connected: refused with the reason, nothing made', !n1.ok && n1.status === 409 && /Connect Stripe/.test(n1.error) && (await live(ns.id)).length === 0, n1);
  const x1 = await organizerBillAtSave(b.id, ev.id);
  check('another course: not found, nothing made', !x1.ok && x1.status === 404 && (await live(ev.id)).length === 1, x1);
  const { event: big } = await createEvent(a.id, { ...input, name: 'Too big', players: 1000, pricePerPlayer: 150 }, 'o');
  const g1 = await organizerBillAtSave(a.id, big.id);
  check('over $100,000: refused with the reason, nothing made', !g1.ok && /100,000/.test(g1.error) && (await live(big.id)).length === 0, g1);
  await prisma.courseEvent.update({ where: { id: ev.id }, data: { status: 'cancelled' } });
  check('a cancelled event: refused', !(await organizerBillAtSave(a.id, ev.id)).ok);

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
}
main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

// "Bill at Save" (Cam 2026-12-13, #751), against a real database: setup's Save makes the organizer's bill, through
// createPayLink, and a later save keeps it, makes it again at the new amount (the old unpaid link cancelled), or cancels
// it when it no longer applies. Cam's answers (2026-12-13): the bill is for the players expected when an organizer runs
// it (the guarantee once given; it grows only when more are on the list, never shrinks to a list still being filled
// in), and none when the course hosts it and players pay; the course chooses one payment or a deposit now (an amount
// or a percent). Setup's bill never confirms the headcount (finalHeadcount), so the guarantee still counts.
// Never a second bill: not on a re-save, not on two saves at once, not beside a link staff send from Payments (refused
// while setup's is waiting), not after money is recorded (setup's bill is cancelled first and made again for what's
// left), not after it's paid. A refusal leaves the old bill in place. No Stripe connected: refused, nothing made.
// Another course: not found. Nothing is charged or sent (no PaymentIntent is made until a card is used). Needs a database.
// Run: npx tsx scripts/event-setup-bill-db-test.ts
import { prisma } from '../src/lib/prisma';
import { createEvent, updateEvent, setGuarantee } from '../src/lib/course-events';
import { organizerBillAtSave, createPayLink, settleOpenPayment, recordCoursePayment, refundPayment, eventFeeFor, eventMoney, parseBillPlan, setupBillNote, BILL_EXISTS } from '../src/lib/event-payments';
import { isSetupBill, organizerBillHeadcount } from '../src/lib/event-shared';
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

const ME = 'owner@course.test';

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
  const waiting = (eventId: string) => prisma.courseEventPayment.findMany({ where: { eventId, playerId: null, status: { in: ['open', 'paying'] } }, orderBy: { createdAt: 'asc' } });
  const event = (id: string) => prisma.courseEvent.findUniqueOrThrow({ where: { id } });
  const addPlayers = (eventId: string, n: number, from = 0) => prisma.courseEventPlayer.createMany({ data: Array.from({ length: n }, (_, i) => ({ eventId, name: `P${from + i}`, sortOrder: from + i })) });
  const total = async (eventId: string) => (await waiting(eventId)).reduce((n, p) => n + p.amountCents, 0);

  // Pure: the bill's size (Cam 2026-12-13).
  check('size: the players expected when few are on the list yet', organizerBillHeadcount({ players: 72, guaranteedPlayers: null }, 3) === 72);
  check('…more on the list than expected: the list', organizerBillHeadcount({ players: 72, guaranteedPlayers: null }, 80) === 80);
  check('…a guarantee replaces the expected number (above or below it), still never below the list', organizerBillHeadcount({ players: 72, guaranteedPlayers: 60 }, 10) === 60
    && organizerBillHeadcount({ players: 72, guaranteedPlayers: 90 }, 10) === 90 && organizerBillHeadcount({ players: 72, guaranteedPlayers: 60 }, 65) === 65);
  const pp = (b: Record<string, unknown>) => parseBillPlan(b);
  check('plan: none given keeps the bill’s own; one; a deposit in dollars or a whole percent 1 to 99', (() => { const x = pp({}); return x.ok && x.value === null; })()
    && (() => { const x = pp({ plan: 'one' }); return x.ok && x.value?.kind === 'one'; })()
    && (() => { const x = pp({ plan: 'deposit', deposit: '500' }); return x.ok && x.value?.kind === 'deposit' && x.value.cents === 50000; })()
    && (() => { const x = pp({ plan: 'deposit', depositPercent: '25' }); return x.ok && x.value?.kind === 'deposit' && x.value.percent === 25; })()
    && !pp({ plan: 'deposit', depositPercent: '100' }).ok && !pp({ plan: 'deposit', depositPercent: '2.5' }).ok && !pp({ plan: 'deposit' }).ok && !pp({ plan: 'x' }).ok);

  // Made at Save, by the person saving; the headcount is not confirmed.
  const { event: ev } = await createEvent(a.id, input, 'o');
  await addPlayers(ev.id, 3);
  const r1 = await organizerBillAtSave(a.id, ev.id, ME, { plan: { kind: 'one' } });
  const bills1 = await live(ev.id);
  check('Save makes the organizer’s one bill', r1.ok && r1.value.state === 'made' && bills1.length === 1, r1);
  const bill = bills1[0];
  check('…for the players expected (72), not the 3 entered so far: 72 × $85, one payment', bill.kind === 'balance' && bill.headcount === 72 && bill.amountCents === 72 * 8500 && bill.method === 'link' && bill.status === 'open', bill);
  check('…GreenReserve’s fee as the Payments tab works it out (eventFeeFor balance: $1.50 a player when the fee is on)', bill.feeCents === eventFeeFor('balance', 72) && eventFeeFor('balance', 72, true) === 72 * ACCESS_FEE_CENTS);
  check('…to the organizer, labelled, made by the person who saved (at setup), with a pay link', bill.payerEmail === 'pat@example.com' && bill.payerName === 'Pat Organizer' && bill.label === 'Bill for 72 players'
    && bill.createdBy === `${ME} at setup` && isSetupBill(bill) && !!bill.payToken && r1.ok && !!r1.value.bill?.payUrl?.includes(`/pay/event/${bill.id}?token=`), bill);
  check('…the headcount is NOT confirmed (finalHeadcount stays empty, so a guarantee still counts)', (await event(ev.id)).finalHeadcount === null);
  check('…nothing is charged: no PaymentIntent, nothing on the ledger', !bill.paymentIntentId && (await prisma.moneyMove.count({ where: { courseId: a.id } })) === 0);
  check('…the page’s note says what was made', r1.ok && setupBillNote(r1.value) === `The organizer’s bill was made: $${((bill.amountCents + bill.feeCents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}.`, r1.ok && setupBillNote(r1.value));

  // Re-save: never a second bill; more on the list than expected grows it.
  const r2 = await organizerBillAtSave(a.id, ev.id, ME);
  check('saving again keeps the same bill (no duplicate)', r2.ok && r2.value.state === 'kept' && r2.value.bill?.id === bill.id && (await live(ev.id)).length === 1, r2);
  await addPlayers(ev.id, 7, 3);
  const r2b = await organizerBillAtSave(a.id, ev.id, ME);
  check('a part-entered list (10 of 72) never shrinks it', r2b.ok && r2b.value.state === 'kept' && (await live(ev.id))[0].amountCents === 72 * 8500, r2b);
  const { event: race } = await createEvent(a.id, { ...input, name: 'Two saves at once' }, 'o');
  const both = await Promise.all([organizerBillAtSave(a.id, race.id, ME), organizerBillAtSave(a.id, race.id, ME), organizerBillAtSave(a.id, race.id, ME)]);
  check('three saves at once on a new event make one bill', both.every(x => x.ok) && (await live(race.id)).length === 1, both);
  await updateEvent(a.id, race.id, { ...input, name: 'Two saves at once', players: 60 });
  const again = await Promise.all([organizerBillAtSave(a.id, race.id, ME), organizerBillAtSave(a.id, race.id, ME)]);
  const raced = await live(race.id);
  check('…and two at once after a change leave one bill, at the new amount', again.every(x => x.ok) && raced.length === 1 && raced[0].amountCents === 60 * 8500, { again, raced });
  const guard = await createPayLink(a.id, ev.id, { kind: 'balance', headcount: 72, amount: '6120' }, `${ME} at setup`, { organizerBill: { kind: 'one' } });
  check('createPayLink’s organizerBill guard refuses a second bill under the event’s lock', !guard.ok && guard.status === 409 && guard.error === BILL_EXISTS, guard);

  // Change details: a new headcount, price or organizer makes it again; the old unpaid link is cancelled.
  await updateEvent(a.id, ev.id, { ...input, players: 80 });
  const r3 = await organizerBillAtSave(a.id, ev.id, ME);
  const bills3 = await live(ev.id);
  check('more players expected: the unpaid bill is made again at 80 × $85', r3.ok && r3.value.state === 'remade' && bills3.length === 1 && bills3[0].amountCents === 80 * 8500 && bills3[0].headcount === 80, { r3, bills3 });
  check('…the old link is cancelled and can’t be paid', (await prisma.courseEventPayment.findUniqueOrThrow({ where: { id: bill.id } })).status === 'void');
  check('…still no confirmed headcount', (await event(ev.id)).finalHeadcount === null);
  await updateEvent(a.id, ev.id, { ...input, players: 80, pricePerPlayer: 90 });
  const r4 = await organizerBillAtSave(a.id, ev.id, ME);
  check('a new price makes it again too', r4.ok && r4.value.state === 'remade' && (await live(ev.id)).map(p => p.amountCents).join() === String(80 * 9000), r4);
  await updateEvent(a.id, ev.id, { ...input, players: 80, pricePerPlayer: 90, organizerEmail: 'new@example.com', organizerName: 'New Organizer' });
  const r5 = await organizerBillAtSave(a.id, ev.id, ME);
  const bills5 = await live(ev.id);
  check('a new organizer gets the bill (the old organizer’s link is cancelled)', r5.ok && r5.value.state === 'remade' && bills5.length === 1 && bills5[0].payerEmail === 'new@example.com', { r5, bills5 });

  // Validated before the old bill is cancelled: a refusal leaves it in place.
  const before = (await waiting(ev.id))[0];
  const bad1 = await organizerBillAtSave(a.id, ev.id, ME, { plan: { kind: 'deposit', cents: 80 * 9000 } });
  check('a deposit as big as the whole bill: refused, the old bill still waiting', !bad1.ok && bad1.status === 400 && (await waiting(ev.id)).map(p => p.id).join() === before.id, bad1);
  await prisma.course.update({ where: { id: a.id }, data: { stripeAccountActive: false } });
  await updateEvent(a.id, ev.id, { ...input, players: 81, pricePerPlayer: 90, organizerEmail: 'new@example.com', organizerName: 'New Organizer' });
  const bad2 = await organizerBillAtSave(a.id, ev.id, ME);
  check('Stripe off when it would be made again: refused, the old bill not cancelled', !bad2.ok && bad2.status === 409 && (await waiting(ev.id)).map(p => p.id).join() === before.id, bad2);
  await prisma.course.update({ where: { id: a.id }, data: { stripeAccountActive: true } });

  // A deposit now (Cam: "it's up to course how they want the organizer to pay").
  const { event: dv } = await createEvent(a.id, { ...input, name: 'Deposit' }, 'o');
  const d1 = await organizerBillAtSave(a.id, dv.id, ME, { plan: { kind: 'deposit', percent: 25 } });
  const dBill = (await waiting(dv.id))[0];
  check('a 25% deposit: one link for a quarter of 72 × $85, kind deposit, no fee', d1.ok && d1.value.state === 'made' && dBill?.kind === 'deposit' && dBill.amountCents === Math.round(72 * 8500 / 4) && dBill.feeCents === 0 && dBill.label === 'Deposit', dBill);
  const d2 = await organizerBillAtSave(a.id, dv.id, ME);
  check('…saving again without a plan keeps the deposit', d2.ok && d2.value.state === 'kept' && (await waiting(dv.id)).length === 1, d2);
  const d3 = await organizerBillAtSave(a.id, dv.id, ME, { plan: { kind: 'deposit', cents: 100000 } });
  check('…a new amount ($1,000) makes it again', d3.ok && d3.value.state === 'remade' && (await total(dv.id)) === 100000, d3);
  const dPaid = await settleOpenPayment(a.id, (await waiting(dv.id))[0].id, { method: 'check' });
  const d4 = await organizerBillAtSave(a.id, dv.id, ME, { plan: { kind: 'deposit', cents: 100000 } });
  check('…once the deposit is paid it is kept; the rest is what’s left, sent from Payments', dPaid.ok && d4.ok && d4.value.state === 'kept' && d4.value.why === 'paid' && d4.value.leftCents === 72 * 8500 - 100000, d4);
  const rest = await createPayLink(a.id, dv.id, { kind: 'balance', headcount: 72, amount: ((72 * 8500 - 100000) / 100).toFixed(2) }, 'staff@course');
  check('…and the Payments tab sends the balance as today (it confirms the headcount)', rest.ok && (await event(dv.id)).finalHeadcount === 72, rest);

  // Save, then a deposit link from Payments: refused while setup's bill waits, so never two bills over the total.
  const { event: sd } = await createEvent(a.id, { ...input, name: 'Save then deposit' }, 'o');
  await organizerBillAtSave(a.id, sd.id, ME);
  const sdDep = await createPayLink(a.id, sd.id, { kind: 'deposit', amount: '500', payerEmail: 'pat@example.com' }, 'staff@course');
  check('Save then a deposit link from Payments: refused with the reason, one bill waiting', !sdDep.ok && sdDep.status === 409 && /Cancel it first/.test(sdDep.error) && (await waiting(sd.id)).length === 1, sdDep);
  const sdBoth = await Promise.all([organizerBillAtSave(a.id, sd.id, ME, { plan: { kind: 'deposit', cents: 30000 } }),
    createPayLink(a.id, sd.id, { kind: 'deposit', amount: '500' }, 'staff@course')]);
  check('…a save and a staff link at once still leave one bill waiting', (await waiting(sd.id)).length === 1, sdBoth);
  await settleOpenPayment(a.id, (await waiting(sd.id))[0].id, 'void');
  const sdDep2 = await createPayLink(a.id, sd.id, { kind: 'deposit', amount: '500', payerEmail: 'pat@example.com' }, 'staff@course');
  const sdSave = await organizerBillAtSave(a.id, sd.id, ME);
  check('…once staff cancel setup’s bill their deposit goes, and setup then leaves the billing to them', sdDep2.ok && sdSave.ok && sdSave.value.state === 'kept' && sdSave.value.why === 'staff' && (await waiting(sd.id)).length === 1, sdSave);

  // Save, then a check recorded: setup's bill is cancelled first and made again for what's left.
  const { event: sc } = await createEvent(a.id, { ...input, name: 'Save then check' }, 'o');
  const sc0 = await organizerBillAtSave(a.id, sc.id, ME);
  const check1 = await recordCoursePayment(a.id, sc.id, { amount: '1000', method: 'check', kind: 'deposit' }, ME);
  const scLive = await waiting(sc.id);
  check('Save then a $1,000 check: recorded, setup’s bill cancelled and made again for what’s left', check1.ok && sc0.ok && scLive.length === 1 && scLive[0].amountCents === 72 * 8500 - 100000
    && isSetupBill(scLive[0]) && (await prisma.courseEventPayment.findUniqueOrThrow({ where: { id: sc0.ok ? sc0.value.bill!.id : '' } })).status === 'void', { check1, scLive });
  check('…the check is on the ledger once; nothing waiting plus kept goes past the total', check1.ok && (await prisma.moneyMove.count({ where: { courseId: a.id, eventPaymentId: check1.value.id } })) === 1
    && (await total(sc.id)) + 100000 === 72 * 8500);
  check('…and the page is told', check1.ok && !!check1.value.bill && /now/.test(setupBillNote(check1.value.bill)), check1);
  const check2 = await recordCoursePayment(a.id, sc.id, { amount: String((72 * 8500 - 100000) / 100), method: 'check', kind: 'balance' }, ME);
  check('…a check for the rest: setup’s bill is cancelled, nothing left waiting', check2.ok && (await waiting(sc.id)).length === 0, check2);
  const { event: sx } = await createEvent(a.id, { ...input, name: 'Check while paying' }, 'o');
  await organizerBillAtSave(a.id, sx.id, ME);
  await prisma.courseEventPayment.updateMany({ where: { eventId: sx.id, status: 'open' }, data: { status: 'paying', chargeStartedAt: new Date() } });
  const check3 = await recordCoursePayment(a.id, sx.id, { amount: '1000', method: 'check' }, ME);
  check('a check while the organizer is paying setup’s bill: refused, nothing recorded', !check3.ok && check3.status === 409 && (await prisma.courseEventPayment.count({ where: { eventId: sx.id, method: 'check' } })) === 0, check3);
  const { event: sdp } = await createEvent(a.id, { ...input, name: 'Deposit then check' }, 'o');
  await organizerBillAtSave(a.id, sdp.id, ME, { plan: { kind: 'deposit', cents: 100000 } });
  const check4 = await recordCoursePayment(a.id, sdp.id, { amount: '400', method: 'check' }, ME);
  const sdpLive = await waiting(sdp.id);
  check('a setup deposit of $1,000, then a $400 check: the deposit link is made again for the other $600', check4.ok && sdpLive.length === 1 && sdpLive[0].kind === 'deposit' && sdpLive[0].amountCents === 60000, sdpLive);

  // The guarantee (recorded on the Payments tab) still counts: the waiting bill follows it.
  const { event: ev2 } = await createEvent(a.id, { ...input, name: 'Guarantee' }, 'o');
  await addPlayers(ev2.id, 30);
  await organizerBillAtSave(a.id, ev2.id, ME);
  await setGuarantee(a.id, ev2.id, 40, ME);
  const l2 = await organizerBillAtSave(a.id, ev2.id, ME, { onlyIfOpen: true });
  check('a guarantee of 40 (below the 72 expected): the waiting bill follows it', l2.ok && l2.value.state === 'remade' && l2.value.bill?.headcount === 40 && (await live(ev2.id)).length === 1, l2);
  const e2 = await prisma.courseEvent.findUniqueOrThrow({ where: { id: ev2.id }, include: { payments: true } });
  check('…and the Payments tab’s figures use the guarantee (no headcount was confirmed behind it)', eventMoney({ ...e2, entrants: 30 }, e2.payments).headcount === 40 && !eventMoney({ ...e2, entrants: 30 }, e2.payments).headcountConfirmed);
  const { event: none } = await createEvent(a.id, { ...input, name: 'No bill yet' }, 'o');
  const n0 = await organizerBillAtSave(a.id, none.id, ME, { onlyIfOpen: true });
  check('a guarantee on an event with no setup bill makes none', n0.ok && n0.value.state === 'none' && (await live(none.id)).length === 0, n0);

  // Paid: kept, never a second bill; what's left is said. Fully refunded: not paid.
  const paidId = (await live(ev2.id))[0].id;
  const paid = await settleOpenPayment(a.id, paidId, { method: 'check' });
  check('(the organizer pays the bill by check)', paid.ok, paid);
  await setGuarantee(a.id, ev2.id, 44, ME);
  const p1 = await organizerBillAtSave(a.id, ev2.id, ME);
  check('a paid bill is kept; no second bill; the 4 more players’ $340 is what’s left', p1.ok && p1.value.state === 'kept' && p1.value.why === 'paid' && p1.value.leftCents === 4 * 8500 && (await live(ev2.id)).length === 1, p1);
  const rf = await refundPayment(a.id, paidId, { amount: String(40 * 85), reason: 'Called off and rebooked' }, ME);
  const p2 = await organizerBillAtSave(a.id, ev2.id, ME);
  check('a fully refunded setup bill is not "paid": saving makes the bill again for what’s owed', rf.ok && p2.ok && p2.value.state === 'made' && p2.value.bill?.amountCents === 44 * 8500, { rf, p2 });

  // The course billed the organizer itself before setup did: setup leaves the bill to the Payments tab.
  const { event: ev3 } = await createEvent(a.id, { ...input, name: 'Staff billed' }, 'o');
  const dep = await createPayLink(a.id, ev3.id, { kind: 'deposit', amount: '500', payerEmail: 'pat@example.com' }, 'staff@course');
  const s1 = await organizerBillAtSave(a.id, ev3.id, ME);
  check('a deposit link the course sent: no setup bill beside it', dep.ok && s1.ok && s1.value.state === 'kept' && s1.value.why === 'staff' && (await live(ev3.id)).length === 1, s1);

  // No longer applies: cancelled. The course hosts it (players pay): no organizer bill.
  const { event: ev4 } = await createEvent(a.id, { ...input, name: 'Payer changes' }, 'o');
  await organizerBillAtSave(a.id, ev4.id, ME);
  await updateEvent(a.id, ev4.id, { ...input, name: 'Payer changes', payer: 'players' });
  const c1 = await organizerBillAtSave(a.id, ev4.id, ME);
  check('players pay now (the course hosts it): setup’s unpaid bill is cancelled', c1.ok && c1.value.state === 'cancelled' && (await live(ev4.id)).length === 0, c1);
  const c2 = await organizerBillAtSave(a.id, ev4.id, ME);
  check('…saving again does nothing more', c2.ok && c2.value.state === 'none', c2);
  const { event: hosted } = await createEvent(a.id, { ...input, name: 'Course hosted', payer: 'players' }, 'o');
  const h1 = await organizerBillAtSave(a.id, hosted.id, ME);
  check('a course-hosted event (players pay): no organizer bill at Save', h1.ok && h1.value.state === 'none' && (await live(hosted.id)).length === 0, h1);
  const { event: ev5 } = await createEvent(a.id, { ...input, name: 'Payments off', paymentsOn: false }, 'o');
  const off = await organizerBillAtSave(a.id, ev5.id, ME);
  check('payments off: no bill', off.ok && off.value.state === 'none' && (await live(ev5.id)).length === 0, off);
  const { event: ev6 } = await createEvent(a.id, { ...input, name: 'Turned off later' }, 'o');
  await organizerBillAtSave(a.id, ev6.id, ME);
  const u6 = await updateEvent(a.id, ev6.id, { ...input, name: 'Turned off later', paymentsOn: false });
  const o6 = await organizerBillAtSave(a.id, ev6.id, ME);
  check('payments turned off later: the bill is cancelled with the other links', !!u6 && u6.linksVoided === 1 && o6.ok && o6.value.state === 'none' && (await live(ev6.id)).length === 0, { u6: u6?.linksVoided, o6 });

  // Refused.
  const { event: ns } = await createEvent(noStripe.id, input, 'o');
  const n1 = await organizerBillAtSave(noStripe.id, ns.id, ME);
  check('no Stripe connected: refused with the reason, nothing made', !n1.ok && n1.status === 409 && /Connect Stripe/.test(n1.error) && (await live(ns.id)).length === 0, n1);
  const x1 = await organizerBillAtSave(b.id, ev.id, ME);
  check('another course: not found, nothing made', !x1.ok && x1.status === 404 && (await live(ev.id)).length === 1, x1);
  const { event: big } = await createEvent(a.id, { ...input, name: 'Too big', players: 1000, pricePerPlayer: 150 }, 'o');
  const g1 = await organizerBillAtSave(a.id, big.id, ME);
  check('over $100,000: refused with the reason, nothing made', !g1.ok && /100,000/.test(g1.error) && (await live(big.id)).length === 0, g1);
  await prisma.courseEvent.update({ where: { id: ev.id }, data: { status: 'cancelled' } });
  check('a cancelled event: refused', !(await organizerBillAtSave(a.id, ev.id, ME)).ok);

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
}
main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

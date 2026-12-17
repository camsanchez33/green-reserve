// #751 review fixes for "Bill at Save", against a real database and the real event route. (1) Setup's bill is worked
// out under the event's lock, so a save at the same moment as a recorded check never bills past the total. (2) When
// the organizer pays, eventMoney() bills the players expected (organizerBillHeadcount), so the organizer page's "Still
// owed" and the Payments strip match setup's bill. (3) Change details (PATCH action 'update') brings the bill up to
// date on the server, without the browser's own call. Nothing is charged or sent. Needs a database.
// Run: npx tsx scripts/event-setup-bill-review-db-test.ts
import { NextRequest } from 'next/server';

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
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async () => ({ data: { id: 'stub' }, error: null }) }; };
process.env.RESEND_API_KEY ||= 're_test';

import { prisma } from '../src/lib/prisma';
import { signToken } from '../src/lib/auth';
import { currentVersion } from '../src/lib/agreements';
import { createEvent } from '../src/lib/course-events';
import { organizerBillAtSave, createPayLink, recordCoursePayment, eventMoney, settleOpenPayment, feeStillDue, eventFeeFor, NOTHING_LEFT, BALANCE_OPEN, STAFF_CANCELLED } from '../src/lib/event-payments';
import { PATCH as eventPATCH } from '../src/app/api/operator/events/[id]/route';
import { POST as paymentsPOST } from '../src/app/api/operator/events/[id]/payments/route';
import { setupBillCancelled } from '../src/lib/event-shared';

const TAG = 'evbillreviewtest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  if (!ok) failed++;
};

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const courseId = { in: courses.map(c => c.id) };
  await prisma.agreementAcceptance.deleteMany({ where: { courseId } });
  await prisma.moneyMove.deleteMany({ where: { courseId } });
  await prisma.teeTime.deleteMany({ where: { courseId } });
  await prisma.courseEvent.deleteMany({ where: { courseId } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

const ME = 'owner@course.test';

async function main() {
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'R', email: `${TAG}1@test.local`, password: 'x' } });
  const a = await prisma.course.create({ data: { name: 'Review 1', slug: `${TAG}-1`, operatorId: op.id, address: '1', city: 'T', state: 'NJ', zipCode: '07000', holes: 18, liveStatus: 'live', active: true, timezone: 'UTC',
    stripeAccountId: `acct_${TAG}1`, stripeAccountActive: true } });
  await prisma.agreementAcceptance.create({ data: { courseId: a.id, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: 'R', signerTitle: 'GM', signerEmail: op.email, ip: '203.0.113.9' } });
  jar = { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) };
  const input = { kind: 'outing', name: 'Rotary', date: '2031-09-06', format: 'shotgun', startTime: '08:00', players: 72, payer: 'organizer', pricePerPlayer: 85,
    organizerName: 'Pat Organizer', organizerEmail: 'pat@example.com', organizerPhone: '' } as Record<string, unknown>;
  const TOTAL = 72 * 8500;
  const waiting = (eventId: string) => prisma.courseEventPayment.findMany({ where: { eventId, playerId: null, status: { in: ['open', 'paying'] } } });
  const keptOf = async (eventId: string) => (await prisma.courseEventPayment.findMany({ where: { eventId, status: 'paid' } })).reduce((n, p) => n + p.amountCents - p.refundedCents, 0);
  const patch = async (eventId: string, body: Record<string, unknown>) => {
    const res = await eventPATCH(new NextRequest(`http://localhost/api/operator/events/${eventId}`, { method: 'PATCH', body: JSON.stringify(body) }), { params: Promise.resolve({ id: eventId }) });
    return { status: res!.status, body: await res!.json() as Record<string, unknown> };
  };

  // (1) The bill is worked out under the event's lock from the payments as they are then.
  const { event: e1 } = await createEvent(a.id, { ...input, name: 'Check first' }, 'o');
  const chk = await recordCoursePayment(a.id, e1.id, { amount: '1000', method: 'check', kind: 'deposit' }, ME);
  const direct = await createPayLink(a.id, e1.id, { kind: 'balance', amount: '6120', headcount: 72 }, `${ME} at setup`, { organizerBill: { kind: 'one' } });
  check('setup’s bill made after a check bills only what’s left (the amount passed in is ignored)', chk.ok && direct.ok && direct.value.amountCents === TOTAL - 100000, direct);
  const { event: e2 } = await createEvent(a.id, { ...input, name: 'Paid in full' }, 'o');
  await recordCoursePayment(a.id, e2.id, { amount: String(TOTAL / 100), method: 'check' }, ME);
  const none = await createPayLink(a.id, e2.id, { kind: 'balance' }, `${ME} at setup`, { organizerBill: { kind: 'one' } });
  check('…and nothing at all once it’s all paid', !none.ok && none.error === NOTHING_LEFT && (await waiting(e2.id)).length === 0, none);

  // Saves and checks at the same moment: never billed past the total.
  let worst = 0, bad = 0;
  for (let i = 0; i < 12; i++) {
    const { event: r } = await createEvent(a.id, { ...input, name: `Race ${i}` }, 'o');
    if (i % 2) await organizerBillAtSave(a.id, r.id, ME);
    await Promise.all([
      organizerBillAtSave(a.id, r.id, ME),
      recordCoursePayment(a.id, r.id, { amount: '1000', method: 'check' }, ME),
      organizerBillAtSave(a.id, r.id, ME),
    ]);
    const w = await waiting(r.id);
    const sum = w.reduce((n, p) => n + p.amountCents, 0) + (await keptOf(r.id));
    worst = Math.max(worst, sum);
    if (w.length > 1 || sum > TOTAL) bad++;
  }
  check('12 races of two saves and a check: one bill at most, waiting plus kept never past the total', bad === 0, { bad, worst, TOTAL });

  // A deposit that would cover all that's left is billed as the balance (it finishes the bill, so it carries the fee).
  const { event: e6 } = await createEvent(a.id, { ...input, name: 'Deposit past what’s left' }, 'o');
  await organizerBillAtSave(a.id, e6.id, ME, { plan: { kind: 'one' } });
  await recordCoursePayment(a.id, e6.id, { amount: '5500', method: 'check' }, ME);
  const dl = await organizerBillAtSave(a.id, e6.id, ME, { plan: { kind: 'deposit', cents: 100000 } });
  const dlw = await waiting(e6.id);
  check('a $1,000 deposit when only $620 is left: one balance link for the $620', dl.ok && dlw.length === 1 && dlw[0].kind === 'balance' && dlw[0].amountCents === TOTAL - 550000, { dl, dlw });

  // (2) eventMoney bills the players expected when the organizer pays.
  const m = eventMoney({ pricePerPlayerCents: 8500, finalHeadcount: null, players: 72, entrants: 3, payer: 'organizer', guaranteedPlayers: null }, []);
  check('organizer pays, 3 of 72 on the list: owed is for 72 (matches setup’s bill)', m.headcount === 72 && m.owedCents === TOTAL, m);
  const mg = eventMoney({ pricePerPlayerCents: 8500, finalHeadcount: null, players: 72, entrants: 3, payer: 'organizer', guaranteedPlayers: 60 }, []);
  check('…a guarantee replaces the expected number', mg.headcount === 60, mg);
  const mp = eventMoney({ pricePerPlayerCents: 8500, finalHeadcount: null, players: 72, entrants: 3, payer: 'players', guaranteedPlayers: null }, []);
  check('players pay: still the list, as before', mp.headcount === 3, mp);
  const mf = eventMoney({ pricePerPlayerCents: 8500, finalHeadcount: 50, players: 72, entrants: 3, payer: 'organizer', guaranteedPlayers: null }, []);
  check('a confirmed headcount still wins', mf.headcount === 50, mf);

  // (3) Change details brings the bill up to date on the server.
  const { event: e3 } = await createEvent(a.id, { ...input, name: 'Change details' }, 'o');
  const u1 = await patch(e3.id, { ...input, name: 'Change details', action: 'update', plan: 'one' });
  const w1 = await waiting(e3.id);
  check('PATCH update with no bill yet: the server makes it (72 × $85), and says so', u1.status === 200 && w1.length === 1 && w1[0].amountCents === TOTAL && /made/.test(String(u1.body.billNote)), { u1: u1.body.billNote, w1 });
  const u2 = await patch(e3.id, { ...input, name: 'Change details', players: 80, action: 'update' });
  const w2 = await waiting(e3.id);
  check('…more players expected: the server makes it again at 80, the old link cancelled', u2.status === 200 && w2.length === 1 && w2[0].amountCents === 80 * 8500 && w2[0].id !== w1[0].id, w2);
  const u3 = await patch(e3.id, { ...input, name: 'Change details', players: 80, action: 'update', plan: 'deposit', depositPercent: '25' });
  const w3 = await waiting(e3.id);
  check('…a 25% deposit chosen: the deposit link', u3.status === 200 && w3.length === 1 && w3[0].kind === 'deposit' && w3[0].amountCents === 80 * 8500 / 4, w3);
  const u4 = await patch(e3.id, { ...input, name: 'Change details', players: 80, action: 'update', plan: 'deposit', depositPercent: '150' });
  check('…a bad plan refuses the save, nothing changed', u4.status === 400 && (await waiting(e3.id)).map(p => p.id).join() === w3[0].id, u4);
  const u5 = await patch(e3.id, { ...input, name: 'Change details', players: 80, payer: 'players', action: 'update' });
  check('…players pay now: the server cancels the organizer’s bill', u5.status === 200 && (await waiting(e3.id)).length === 0, u5.body.billNote);
  const { event: e4 } = await createEvent(a.id, { ...input, name: 'Hosted', payer: 'players' }, 'o');
  const u6 = await patch(e4.id, { ...input, name: 'Hosted', payer: 'players', action: 'update' });
  check('a course-hosted event saved: no bill, nothing said', u6.status === 200 && (await waiting(e4.id)).length === 0 && !u6.body.billNote, u6.body.billNote);
  await prisma.course.update({ where: { id: a.id }, data: { stripeAccountActive: false } });
  const { event: e5 } = await createEvent(a.id, { ...input, name: 'No Stripe' }, 'o');
  const u7 = await patch(e5.id, { ...input, name: 'No Stripe now', action: 'update', plan: 'one' });
  check('Stripe off: the save stands, the bill error is said', u7.status === 200 && u7.body.billError === true && /Connect Stripe/.test(String(u7.body.billNote))
    && (await prisma.courseEvent.findUniqueOrThrow({ where: { id: e5.id } })).name === 'No Stripe now', u7.body);

  await prisma.course.update({ where: { id: a.id }, data: { stripeAccountActive: true } });

  // An edit in place (notes, terms, what's included) says nothing about how the organizer pays: it only keeps a waiting
  // bill up to date, never makes one, and never brings back one staff cancelled.
  const { event: e7 } = await createEvent(a.id, { ...input, name: 'Cancelled by hand' }, 'o');
  await organizerBillAtSave(a.id, e7.id, ME, { plan: { kind: 'one' } });
  const c7 = await settleOpenPayment(a.id, (await waiting(e7.id))[0].id, 'void');
  const i7 = await patch(e7.id, { ...input, name: 'Cancelled by hand', notes: 'Lunch at noon', action: 'update' });
  check('staff cancel setup’s bill, then an edit in place: no bill comes back', c7.ok && i7.status === 200 && (await waiting(e7.id)).length === 0 && !i7.body.billNote, i7.body.billNote);
  const { event: e8 } = await createEvent(a.id, { ...input, name: 'Saved before' }, 'o');
  const i8 = await patch(e8.id, { ...input, name: 'Saved before', notes: 'x', action: 'update' });
  check('an event with no bill yet, edited in place: none is made', i8.status === 200 && (await waiting(e8.id)).length === 0, i8.body.billNote);
  await organizerBillAtSave(a.id, e8.id, ME, { plan: { kind: 'one' } });
  const i9 = await patch(e8.id, { ...input, name: 'Saved before', players: 80, notes: 'y', action: 'update' });
  const w9 = await waiting(e8.id);
  check('…but a waiting bill still follows the edit (80 players expected)', i9.status === 200 && w9.length === 1 && w9[0].amountCents === 80 * 8500, w9);

  // One balance at a time: a second while one waits could be paid too (the amount and the fee twice).
  const { event: e10 } = await createEvent(a.id, { ...input, name: 'Two balances' }, 'o');
  const b1 = await createPayLink(a.id, e10.id, { kind: 'balance', headcount: 20, amount: '1700' }, 'staff@course');
  const b2 = await createPayLink(a.id, e10.id, { kind: 'balance', headcount: 24, amount: '2040' }, 'staff@course');
  check('a second balance while one is waiting: refused, one waiting', b1.ok && !b2.ok && b2.status === 409 && b2.error === BALANCE_OPEN && (await waiting(e10.id)).length === 1, b2);
  const dep = await createPayLink(a.id, e10.id, { kind: 'deposit', amount: '200' }, 'staff@course');
  check('…a deposit beside it is still allowed, as before', dep.ok, dep);
  const rc = await recordCoursePayment(a.id, e10.id, { amount: '1700', method: 'check', kind: 'balance' }, ME);
  check('a check recorded while a staff link waits: refused (mark the link paid instead), nothing recorded', !rc.ok && rc.status === 409 && /mark that link paid/.test(rc.error)
    && (await prisma.courseEventPayment.count({ where: { eventId: e10.id, method: 'check' } })) === 0, rc);

  // An edit in place on a course without Stripe, no bill waiting: nothing to say.
  await prisma.course.update({ where: { id: a.id }, data: { stripeAccountActive: false } });
  const { event: e11 } = await createEvent(a.id, { ...input, name: 'No Stripe edit' }, 'o');
  const i11 = await patch(e11.id, { ...input, name: 'No Stripe edit', notes: 'z', action: 'update' });
  check('an edit in place without Stripe and no bill: saved, no error', i11.status === 200 && !i11.body.billError && !i11.body.billNote, i11.body);
  await prisma.course.update({ where: { id: a.id }, data: { stripeAccountActive: true } });

  // A headcount confirmed on a balance still wins: setup's bill follows it, as "owed" does.
  const { event: e12 } = await createEvent(a.id, { ...input, name: 'Confirmed 60' }, 'o');
  const c60 = await createPayLink(a.id, e12.id, { kind: 'balance', headcount: 60, amount: '5100' }, 'staff@course');
  await settleOpenPayment(a.id, c60.ok ? c60.value.id : '', 'void');
  const i12 = await patch(e12.id, { ...input, name: 'Confirmed 60', action: 'update', plan: 'one' });
  const w12 = await waiting(e12.id);
  const ev12 = await prisma.courseEvent.findUniqueOrThrow({ where: { id: e12.id }, include: { payments: true } });
  check('a headcount of 60 confirmed on a balance: setup’s bill is for 60, matching owed', i12.status === 200 && w12.length === 1 && w12[0].amountCents === 60 * 8500 && w12[0].headcount === 60
    && eventMoney({ ...ev12, entrants: 0 }, ev12.payments).owedCents === 60 * 8500, { w12, note: i12.body.billNote });

  // #768 (Cam 2026-12-17, "No, only from the Payments tab"): staff cancel setup's bill, and Change details never makes it again.
  const pay = async (eventId: string, body: Record<string, unknown>) => {
    const res = await paymentsPOST(new NextRequest(`http://localhost/api/operator/events/${eventId}/payments`, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id: eventId }) });
    return { status: res!.status, body: await res!.json() as Record<string, unknown> };
  };
  const { event: e13 } = await createEvent(a.id, { ...input, name: 'Staff cancel' }, 'o');
  const b13 = await organizerBillAtSave(a.id, e13.id, ME, { plan: { kind: 'one' } });
  const bill13 = (await waiting(e13.id))[0];
  const v13 = await pay(e13.id, { action: 'void', paymentId: bill13?.id });
  const all13 = await prisma.courseEventPayment.findMany({ where: { eventId: e13.id }, orderBy: { createdAt: 'asc' } });
  check('#768 staff cancel setup’s bill on Payments: it is marked as theirs', b13.ok && b13.value.state === 'made' && v13.status === 200 && setupBillCancelled(all13), { b13, v13, all13 });
  check('…with the stored marker text, which must never change', all13.find(p => p.id === bill13?.id)?.note === 'Cancelled by staff.');
  const p13 = await patch(e13.id, { ...input, name: 'Staff cancel', players: 80, action: 'update', plan: 'one' });
  check('…then Change details with a plan and more players: saved, no bill made', p13.status === 200 && !p13.body.billError && (await waiting(e13.id)).length === 0, p13.body);
  const p13b = await patch(e13.id, { ...input, name: 'Staff cancel', action: 'update' });
  check('…and without a plan: still none', p13b.status === 200 && (await waiting(e13.id)).length === 0, p13b.body);
  const s13 = await pay(e13.id, { action: 'link', kind: 'balance', amount: '6800', headcount: 80 });
  check('…the Payments tab still sends one', s13.status === 200 && (await waiting(e13.id)).length === 1, s13.body);
  const { event: e14 } = await createEvent(a.id, { ...input, name: 'Check after cancel' }, 'o');
  await organizerBillAtSave(a.id, e14.id, ME, { plan: { kind: 'one' } });
  await pay(e14.id, { action: 'void', paymentId: (await waiting(e14.id))[0]?.id });
  const r14 = await recordCoursePayment(a.id, e14.id, { amount: '1000', method: 'check', kind: 'deposit' }, ME);
  const g14 = await organizerBillAtSave(a.id, e14.id, ME, { onlyIfOpen: true });
  check('…money recorded after the cancel is kept and makes no bill; a guarantee neither', r14.ok && (await keptOf(e14.id)) === 100000 && g14.ok && (await waiting(e14.id)).length === 0, { r14, g14 });
  const d13 = await createPayLink(a.id, e14.id, { kind: 'balance' }, `${ME} at setup`, { organizerBill: { kind: 'one' } });
  check('…setup’s bill made straight through createPayLink is refused under the lock too', !d13.ok && d13.error === STAFF_CANCELLED, d13);
  // Staff cancel at the same moment as a save with a plan: the bill never comes back, whichever lands first.
  let raced = 0, back = 0;
  for (let i = 0; i < 8; i++) {
    const { event: er } = await createEvent(a.id, { ...input, name: `Race cancel ${i}` }, 'o');
    await organizerBillAtSave(a.id, er.id, ME, { plan: { kind: 'one' } });
    const id = (await waiting(er.id))[0]?.id;
    const [v, s2] = await Promise.all([pay(er.id, { action: 'void', paymentId: id }), patch(er.id, { ...input, name: `Race cancel ${i}`, players: 90, action: 'update', plan: 'one' })]);
    if (v.status === 200) { raced++; if ((await waiting(er.id)).length) back++; }
    if (s2.status !== 200) back++;
  }
  check('a staff cancel racing a save with a plan never leaves a new setup bill', back === 0, { raced, back });
  // The same race forced: staff's cancel lands after the save read the bill as open, before the save cancels it itself.
  const { event: ef } = await createEvent(a.id, { ...input, name: 'Forced race' }, 'o');
  await organizerBillAtSave(a.id, ef.id, ME, { plan: { kind: 'one' } });
  const fid = (await waiting(ef.id))[0]?.id;
  const realCount = prisma.courseEventPlayer.count.bind(prisma.courseEventPlayer);
  let fv = 0;
  (prisma.courseEventPlayer as unknown as { count: unknown }).count = async (...args: Parameters<typeof realCount>) => {
    (prisma.courseEventPlayer as unknown as { count: unknown }).count = realCount;
    fv = (await pay(ef.id, { action: 'void', paymentId: fid })).status;
    return realCount(...args);
  };
  const rf = await organizerBillAtSave(a.id, ef.id, ME, { plan: { kind: 'deposit', cents: 50000 } });
  (prisma.courseEventPlayer as unknown as { count: unknown }).count = realCount;
  check('…forced: staff cancel lands mid-save, the save makes nothing and says cancelled', fv === 200 && rf.ok && rf.value.state === 'cancelled' && rf.value.why === 'cancelled' && (await waiting(ef.id)).length === 0, { fv, rf });
  // A bill cancelled by a save (not staff) is not "cancelled by staff": a later save may bill again.
  const { event: e15 } = await createEvent(a.id, { ...input, name: 'Save cancel' }, 'o');
  await organizerBillAtSave(a.id, e15.id, ME, { plan: { kind: 'one' } });
  await patch(e15.id, { ...input, name: 'Save cancel', payer: 'players', action: 'update' });
  const p15 = await patch(e15.id, { ...input, name: 'Save cancel', action: 'update', plan: 'one' });
  check('a bill a save cancelled (players paid for a while) is made again when the organizer pays again', p15.status === 200 && (await waiting(e15.id)).length === 1, { p15: p15.body, w: await waiting(e15.id) });

  // The fee is once per player across the organizer's balances (Cam 2026-12-17: the fee rides on the balance).
  const fee = (h: number) => eventFeeFor('balance', h, true);
  check('fee once: a balance for 80 after one for 72 carries the fee for 8', feeStillDue(fee(80), [{ feeCents: fee(72) }]) === fee(8));
  check('…for 60 after 72: none', feeStillDue(fee(60), [{ feeCents: fee(72) }]) === 0);
  check('…after one paid another way (no fee on it): the whole fee', feeStillDue(fee(80), [{ feeCents: 0 }]) === fee(80));
  check('…with no earlier balance: the whole fee', feeStillDue(fee(72), []) === fee(72));

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
}
main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

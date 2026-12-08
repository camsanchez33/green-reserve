// REGISTER-FIX (2026-12-01): the register close-out audit's confirmed bugs, against a real database.
//  1. Blind count: nothing that says what the drawer should hold is sent until THIS session (each open or reopen) has a count.
//  2. Close-outs belong to their session: a morning shift's close stands on its own; the day is the sum of its sessions.
//  3. A late close of a day nobody opened: refused without shop.open_fix, and never the "last close-out" (business day first).
//  4. One close per session: two first close-outs sent at once can't both land; a recount still saves.
//  5. A voided cash sale never happened: it is in neither What was sold nor How it was paid, and every Revenue card keeps
//     ONE total (REVENUE-1); refunds are as before. The close-out's card is split counter / online.
//  Plus: people by name, and the cash-refund wording on a closed register.
// Run: npx tsx scripts/register-closeout-db-test.ts (needs DATABASE_URL)
import { readFileSync } from 'fs';
import { prisma } from '../src/lib/prisma';
import { daySummary, closeDay, recentCloses, drawerBase, blindSummary, sessionCloses, lastDayClose } from '../src/lib/register-close';
import { groupCloses } from '../src/lib/register-close-group';
import { openRegister, registerOpenFor, requireRegisterOpen } from '../src/lib/register-open';
import { createSale, voidCashSale, refundSale } from '../src/lib/shop-sales';
import { allSegments } from '../src/lib/revenue-extras';
import { ledgerDays } from '../src/lib/ledger-view';
import { recordMove } from '../src/lib/money-ledger';
import { todayIn, addDaysStr } from '../src/lib/course-time';

const TAG = 'regcloseoutfix';
let failed = 0;
const ok = (l: string, c: boolean, i: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || !i ? '' : ' — ' + (typeof i === 'string' ? i : JSON.stringify(i))}`); if (!c) failed++; };
const STAFF = { mayCloseUnopened: false }, OWNER = { mayCloseUnopened: true };

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.registerOpen.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.registerClose.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.shopSale.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.shopItem.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}
const cashSale = (courseId: string, cents: number) => prisma.shopSale.create({ data: { courseId, status: 'paid_cash', paidAt: new Date(), totalCents: cents, soldBy: 't' } as never });

(async () => {
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'Owner Olive', email: `${TAG}@t.local`, password: 'x' } });
  const mk = (n: string) => prisma.course.create({ data: { name: `Closeout ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: 'UTC' } });
  const today = todayIn('UTC');

  // ── 2 (and 1). Two shifts on one day ──────────────────────────────────────────────────────────────────────────
  const c = await mk('a');
  await prisma.courseStaff.create({ data: { courseId: c.id, email: `${TAG}+pat@t.local`, password: 'x', name: 'Pat Lee' } });
  await openRegister(c.id, { startingCashCents: 10000 }, `${TAG}+pat@t.local`, 'open');
  await cashSale(c.id, 13849);
  let base = await drawerBase(c.id, today);
  ok('1. before the morning count the session has no count — blind', base.opened && base.openSeq === 0 && base.sessionCloses === 0, base);
  const sum = await daySummary(c.id);
  const blind = sum.ok ? blindSummary(sum.value) as Record<string, unknown> : {};
  ok('1. the blind summary carries no cash figure, cash payment or expected — card stays', sum.ok && !('cashSales' in blind) && !('cashTakenCents' in blind) && !('cashMoves' in blind) && !('cashRefunds' in blind) && !('otherCash' in blind) && 'card' in blind && blind.day === today, Object.keys(blind));
  const am = await closeDay(c.id, { countedCashCents: 23849, leaveInCents: 0, note: 'AM', closes: 0 }, `${TAG}+pat@t.local`, STAFF);
  ok('2. the morning close: $238.49 expected and counted, deposit $238.49', am.ok && am.value.expectedCashCents === 23849 && am.value.differenceCents === 0 && am.value.depositCents === 23849 && am.value.session === 0 && am.value.closeSeq === 0, am);
  base = await drawerBase(c.id, today);
  ok('1. once counted, the session is revealed', base.sessionCloses === 1);
  // Reopen the same day: a new session, blind again until it is counted.
  const re = await openRegister(c.id, { startingCashCents: 0 }, 'afternoon@t.local', 'open');
  ok('reopened with $0 (what was left)', re.ok && re.value.status === 'open' && re.value.current?.kind === 'reopen', re);
  base = await drawerBase(c.id, today);
  ok('1. "revealed" is per session: the reopened session has no count yet, so it is blind again', base.openSeq === 1 && base.sessionCloses === 0 && base.takenBaseCents === 13849, base);
  await cashSale(c.id, 5000);
  const pm = await closeDay(c.id, { countedCashCents: 4900, leaveInCents: 0, closes: 0 }, 'afternoon@t.local', STAFF);
  ok('2. the afternoon close counts only what came in since: $50 expected, $1 short', pm.ok && pm.value.expectedCashCents === 5000 && pm.value.differenceCents === -100 && pm.value.session === 1 && pm.value.closeSeq === 0, pm);
  const pmRecount = await closeDay(c.id, { countedCashCents: 5000, leaveInCents: 0, closes: 1 }, 'afternoon@t.local', STAFF);
  ok('4. a recount still saves (the next count of the same session)', pmRecount.ok && pmRecount.value.session === 1 && pmRecount.value.closeSeq === 1, pmRecount);
  const recent = await recentCloses(c.id);
  const [day] = groupCloses(recent);
  ok('2. the day has two sessions; the morning close is its own, not an "earlier count" under the afternoon',
    day.sessions.length === 2 && day.sessions[0].close.id === (am.ok ? am.value.id : '') && day.sessions[0].earlier.length === 0
    && day.sessions[1].close.id === (pmRecount.ok ? pmRecount.value.id : '') && day.sessions[1].earlier.length === 1, day.sessions.map(s => [s.session, s.close.depositCents, s.earlier.length]));
  ok('2. the day is the sum of its sessions: deposit $288.49, even', day.depositCents === 23849 + 5000 && day.differenceCents === 0, day);
  const morning = await sessionCloses(c.id, today, 0);
  ok('2. a session\'s own counts: the morning session has just its close', morning.length === 1 && morning[0].depositCents === 23849);
  const last = await lastDayClose(c.id);
  ok('2. Revenue\'s last close-out is the day: both sessions, deposit summed, even', !!last && last.day === today && last.sessions === 2 && last.depositCents === 28849 && last.differenceCents === 0, last);
  ok('names: the person shows by their staff name, not their email', recent.some(r => r.closedBy === 'Pat Lee') && !recent.some(r => r.closedBy === `${TAG}+pat@t.local`));
  const tomorrow = await registerOpenFor(c.id, addDaysStr(today, 1));
  ok('names: the next opening\'s handoff shows a name where there is one (an unknown address stays as it is)', tomorrow.ok && tomorrow.value.handoff?.closedBy === 'afternoon@t.local');
  const todayView = await registerOpenFor(c.id);
  ok('names: the opener shows by name', todayView.ok && todayView.value.history[0].openedBy === 'Pat Lee');

  // A close-out from before sessions were recorded (openSeq null) falls back to the session open when it was made.
  const legacy = await prisma.registerClose.create({ data: { courseId: c.id, day: today, openingFloatCents: 0, cashSalesCents: 0, counterRoundsCents: 0, cashRefundsCents: 0, expectedCashCents: 0, countedCashCents: 0, differenceCents: 0, cardCents: 0 } });
  ok('2. an old close-out with no session falls into the session open when it was made', (await recentCloses(c.id)).find(r => r.id === legacy.id)?.session === 1);
  await prisma.registerClose.delete({ where: { id: legacy.id } });

  // ── 3. A late close of a day nobody opened ────────────────────────────────────────────────────────────────────
  const older = addDaysStr(today, -3);
  const refused = await closeDay(c.id, { day: older, openingFloatCents: 5000, countedCashCents: 5000 }, 'desk@t.local', STAFF);
  ok('3. a day nobody opened: refused without shop.open_fix', !refused.ok && refused.status === 409 && /Nobody opened/.test(refused.error), refused);
  const unopenedToday = await mk('u');
  const refusedToday = await closeDay(unopenedToday.id, { openingFloatCents: 0, countedCashCents: 0 }, 'desk@t.local', STAFF);
  ok('3. today, not opened: refused — open it first', !refusedToday.ok && /open it before closing out/.test(refusedToday.error), refusedToday);
  const lateOwner = await closeDay(c.id, { day: older, openingFloatCents: 5000, countedCashCents: 4000 }, `${TAG}@t.local`, OWNER);
  ok('3. the owner (shop.open_fix) can close it out, typing the starting cash', lateOwner.ok && lateOwner.value.openingFloatCents === 5000 && lateOwner.value.session === -1, lateOwner);
  const after = await recentCloses(c.id);
  ok('3. close-outs are by business day, then time: today first, the late one of an older day after it', after[0].day === today && after[after.length - 1].day === older, after.map(r => r.day));
  const last2 = await lastDayClose(c.id);
  ok('3. the late close is not Revenue\'s "Last close-out" — today is', !!last2 && last2.day === today && last2.differenceCents === 0, last2);
  ok('names: the owner shows by name', after.some(r => r.closedBy === 'Owner Olive'));
  const handoff = (await registerOpenFor(unopenedToday.id)).ok;
  ok('3. the course with no openings still reads', handoff);

  // ── 4. Two first close-outs at once ───────────────────────────────────────────────────────────────────────────
  const r = await mk('r');
  await openRegister(r.id, { startingCashCents: 10000 }, 'a', 'open');
  await cashSale(r.id, 2000);
  const both = await Promise.all([
    closeDay(r.id, { countedCashCents: 12000, leaveInCents: 10000 }, 'a', STAFF),
    closeDay(r.id, { countedCashCents: 11000, leaveInCents: 10000 }, 'b', STAFF),
  ]);
  ok('4. two first close-outs sent at once: exactly one lands', both.filter(x => x.ok).length === 1 && (await prisma.registerClose.count({ where: { courseId: r.id } })) === 1, both.map(x => x.ok ? 'ok' : x.error));
  const loser = both.find(x => !x.ok);
  ok('4. …the other is told someone just closed it out', !!loser && !loser.ok && loser.status === 409 && /just closed out/.test(loser.error), loser);
  const stale = await closeDay(r.id, { countedCashCents: 12000, leaveInCents: 10000, closes: 0 }, 'c', STAFF);
  ok('4. a close-out sent by a screen that saw no count, after one landed, is refused (not saved as a recount)', !stale.ok && stale.status === 409 && (await prisma.registerClose.count({ where: { courseId: r.id } })) === 1, stale);
  const five = await Promise.all(Array.from({ length: 5 }, (_, i) => closeDay(r.id, { countedCashCents: 12000, leaveInCents: 10000, closes: 1 }, `r${i}`, STAFF)));
  ok('4. five recounts at once: exactly one lands', five.filter(x => x.ok).length === 1 && (await prisma.registerClose.count({ where: { courseId: r.id } })) === 2, five.map(x => x.ok ? 'ok' : x.error));
  const src = readFileSync('src/lib/register-close.ts', 'utf8');
  ok('4. the session and its count number are written on the row (the unique index holds it)', src.includes('openSeq: base.openSeq, closeSeq: base.sessionCloses') && readFileSync('prisma/schema.prisma', 'utf8').includes('@@unique([courseId, drawer, day, openSeq, closeSeq])'));

  // ── 5. How it was paid, and card for reference ────────────────────────────────────────────────────────────────
  const v = await mk('v');
  const hat = await prisma.shopItem.create({ data: { courseId: v.id, name: 'Hat', priceCents: 2500 } });
  const s1 = await createSale({ courseId: v.id, lines: [{ shopItemId: hat.id, quantity: 1 }], pay: 'cash', soldBy: 't' });
  const s2 = await createSale({ courseId: v.id, lines: [{ shopItemId: hat.id, quantity: 2 }], pay: 'cash', soldBy: 't' });
  const voided = s2.ok ? await voidCashSale(v.id, s2.value.id) : null;
  ok('5. set up: a $25 cash sale and a $50 cash sale voided', s1.ok && !!voided?.ok, { s1: s1.ok, voided });
  const all = await allSegments(v.id, 'UTC', { from: today, to: today }, { from: addDaysStr(today, -1), to: addDaysStr(today, -1) });
  const sumOf = (o: Record<string, number>) => Object.values(o).reduce((x, y) => x + y, 0);
  ok('5. How it was paid · Cash: the voided sale is not cash in — $25, not $75', all.paid.cashCents === 2500, all.paid);
  ok('5. …nor in What was sold, nor a refund: Revenue $25, refunds $0', all.grossCents === 2500 && sumOf(all.segments) === 2500 && all.refundsCents === 0, { gross: all.grossCents, refunds: all.refundsCents, seg: all.segments });
  ok('5. …What was sold and How it was paid are one total (REVENUE-1)', sumOf(all.segments) === all.grossCents && sumOf(all.paid) === all.grossCents, { seg: all.segments, paid: all.paid });
  const led = await ledgerDays(v.id, today, today);
  const ledDay = led?.days[0];
  ok('5. …and the Ledger\'s day agrees: cash in $25, nothing out for the void', !!ledDay && ledDay.cashInCents === 2500 && ledDay.outCents === 0 && ledDay.cardInCents + ledDay.cashInCents + ledDay.otherInCents === all.grossCents, ledDay);
  await recordMove({ courseId: v.id, what: 'shop', direction: 'in', method: 'card', account: 'course', amountCents: 3000, stripeId: `pi_${TAG}_on`, actor: 'golfer' });
  await recordMove({ courseId: v.id, what: 'shop', direction: 'out', method: 'card', account: 'course', amountCents: 1000, stripeId: `re_${TAG}_on`, actor: 'staff' });
  const all2 = await allSegments(v.id, 'UTC', { from: today, to: today }, { from: addDaysStr(today, -1), to: addDaysStr(today, -1) });
  ok('5. a refund is as before: its own Refunds line, How it was paid still money in (one total)', all2.refundsCents === 1000 && all2.paid.onlineCents === 3000 && sumOf(all2.paid) === all2.grossCents && all2.netCents === all2.grossCents - 1000, all2);

  // A refund whose typed reason is "voided" is still a refund: a void is decided from the sale (status 'void'), never the note.
  const vr = await mk('vr');
  const cap = await prisma.shopItem.create({ data: { courseId: vr.id, name: 'Cap', priceCents: 3000 } });
  const cs = await createSale({ courseId: vr.id, lines: [{ shopItemId: cap.id, quantity: 2 }], pay: 'cash', soldBy: 't' });
  const cr = cs.ok ? await refundSale(vr.id, cs.value.id, { amountCents: 1000, reason: 'voided' }, 't') : null;
  ok('5. set up: a $60 cash sale, $10 refunded in cash with the reason "voided"', cs.ok && !!cr?.ok && (await prisma.moneyMove.count({ where: { courseId: vr.id, direction: 'out', note: 'voided' } })) === 1, cr);
  // A card sale refunded by card with the reason "voided" (the row refundSale writes once Stripe confirms; no Stripe here).
  const cardSale = await prisma.shopSale.create({ data: { courseId: vr.id, totalCents: 4000, refundedCents: 1500, status: 'paid_card', paidAt: new Date(), lines: { create: [{ name: 'Glove', unitPriceCents: 4000, quantity: 1 }] } } });
  const ledBefore = (await ledgerDays(vr.id, today, today))?.days[0];
  await recordMove({ courseId: vr.id, what: 'shop', direction: 'in', method: 'card', account: 'course', amountCents: 4000, stripeId: `pi_${TAG}_vr`, saleId: cardSale.id, actor: 'golfer' });
  await recordMove({ courseId: vr.id, what: 'shop', direction: 'out', method: 'card', account: 'course', amountCents: 1500, stripeId: `re_${TAG}_vr`, saleId: cardSale.id, actor: 'staff', note: 'voided' });
  const vAll = await allSegments(vr.id, 'UTC', { from: today, to: today }, { from: addDaysStr(today, -1), to: addDaysStr(today, -1) });
  ok('5. a partial cash refund with the reason "voided" stays: the sale in gross, the refund in Refunds', vAll.paid.cashCents === 6000 && vAll.refundsCents === 1000 + 1500, vAll);
  ok('5. a card refund with the reason "voided" stays: the card sale in gross and Card online, its refund in Refunds', vAll.grossCents === 6000 + 4000 && vAll.paid.onlineCents === 4000 && sumOf(vAll.paid) === vAll.grossCents, vAll);
  const ledAfter = (await ledgerDays(vr.id, today, today))?.days[0];
  ok('5. …and the Ledger keeps both: card in $40, out $25 (cash $10 + card $15), course card net $25 (no false Stripe mismatch)', !!ledAfter && ledAfter.cardInCents === 4000 && ledAfter.cashInCents === 6000 && ledAfter.outCents === 2500 && ledAfter.courseCardNetCents === 2500 && (ledBefore?.courseCardNetCents ?? 0) === 0, { ledBefore, ledAfter });
  // A real void, on the same course, still drops out of both sides.
  const vv = await createSale({ courseId: vr.id, lines: [{ shopItemId: cap.id, quantity: 1 }], pay: 'cash', soldBy: 't' });
  const vvd = vv.ok ? await voidCashSale(vr.id, vv.value.id) : null;
  const vAll2 = await allSegments(vr.id, 'UTC', { from: today, to: today }, { from: addDaysStr(today, -1), to: addDaysStr(today, -1) });
  const ledVoid = (await ledgerDays(vr.id, today, today))?.days[0];
  ok('5. a real void still drops out of both sides: nothing changes in Revenue or the Ledger\'s day', !!vvd?.ok && vAll2.grossCents === vAll.grossCents && vAll2.refundsCents === vAll.refundsCents && vAll2.paid.cashCents === vAll.paid.cashCents
    && !!ledVoid && ledVoid.cashInCents === 6000 && ledVoid.outCents === 2500, { vvd: vvd?.ok, vAll2, ledVoid });
  ok('5. voids are decided from the sale, never the note', !/note === 'voided'/.test(readFileSync('src/lib/ledger-view.ts', 'utf8')) && readFileSync('src/lib/ledger-view.ts', 'utf8').includes("status: 'void'"));

  // Card for reference: a reader sale and a round on the reader are at the counter; a pay-link sale and a round paid online are online.
  await prisma.shopSale.create({ data: { courseId: v.id, totalCents: 4000, status: 'paid_card', paidAt: new Date(), readerId: 'tmr_1', lines: { create: [{ name: 'Glove', unitPriceCents: 4000, quantity: 1 }] } } });
  await prisma.shopSale.create({ data: { courseId: v.id, totalCents: 1500, status: 'paid_card', paidAt: new Date(), lines: { create: [{ name: 'Balls', unitPriceCents: 1500, quantity: 1 }] } } });
  const tt = await prisma.teeTime.create({ data: { courseId: v.id, date: today, time: '23:50', holes: 18, greenFeeCents: 5000, playersAvailable: 4, playersBooked: 2 } });
  const tt2 = await prisma.teeTime.create({ data: { courseId: v.id, date: today, time: '23:51', holes: 18, greenFeeCents: 5000, playersAvailable: 4, playersBooked: 2 } });
  const mkRound = (teeTimeId: string, pi: string, cents: number) => prisma.booking.create({ data: { teeTimeId, courseId: v.id, golferName: 'G', golferEmail: `${TAG}+${pi}@t.local`, players: 2, greenFeeTotal: cents, cartFeeTotal: 0, accessFeeTotal: 0, totalAmount: cents, status: 'completed', paymentStatus: 'paid', roundPaymentIntentId: pi, roundChargedCents: cents, paidAt: new Date() } });
  await mkRound(tt.id, `pi_${TAG}_rdr`, 8000);
  await mkRound(tt2.id, `pi_${TAG}_web`, 6000);
  await recordMove({ courseId: v.id, what: 'round', direction: 'in', method: 'card_present', account: 'course', amountCents: 8000, stripeId: `pi_${TAG}_rdr`, actor: 'staff' });
  const ds = await daySummary(v.id);
  ok('5. card for reference: at the counter $120 (reader sale $40 + round on the reader $80), online $75 (pay link $15 + round online $60)', ds.ok && ds.value.card.counterCents === 12000 && ds.value.card.onlineCents === 7500 && ds.value.card.cents === 19500, ds.ok ? ds.value.card : ds);

  // ── Wording and wiring ───────────────────────────────────────────────────────────────────────────────────────
  const w = await mk('w');
  await openRegister(w.id, { startingCashCents: 0 }, 'a', 'open');
  await closeDay(w.id, { countedCashCents: 0 }, 'a', STAFF);
  ok('a cash refund on a closed register says "before giving refunds"', /reopen it before giving refunds/.test((await requireRegisterOpen(w.id, 'refunds')) ?? '') && /before taking payments/.test((await requireRegisterOpen(w.id)) ?? ''));
  const route = readFileSync('src/app/api/operator/register-close/route.ts', 'utf8');
  ok('1. the route withholds the figures until the session is counted', route.includes('revealed ? s.value : blindSummary(s.value)') && route.includes('takenBaseCents: revealed ? base.takenBaseCents : null'));
  // The screen is blind for everyone until this session's count is saved — even a money.payments login, whose data
  // the server does send (Revenue already shows it that cash).
  const screen = readFileSync('src/components/dashboard/RegisterClose.tsx', 'utf8');
  ok('1. the count screen stays blind for every login until the session is counted (owners and managers too)',
    screen.includes('const revealed = !!summary && revealedServer && summary.cashTakenCents !== undefined && sessionList.length > 0;')
    && screen.includes("const show = (c: number) => (revealed ? usd(c) : '—');")
    && screen.includes('{revealed && diff !== null ?') && !/can\('money\.payments'\)/.test(screen));
  ok('3. the route lets only shop.open_fix close out a day nobody opened', route.includes("{ mayCloseUnopened: can(g.session, 'shop.open_fix'), drawer: (await registerFor(g.session)).drawer }") && route.includes("requirePermission(session, 'shop.close')"));
  ok('2. Revenue\'s drawer is the day, not the newest row', readFileSync('src/app/api/operator/money/sales/route.ts', 'utf8').includes('lastDayClose(session.courseId)'));
  ok('6. the sales list hides Void on a cash sale unless the register is open (and cash is on, CASH-OFF-REGISTER)', readFileSync('src/app/dashboard/shop/page.tsx', 'utf8').includes("(s.status === 'paid_cash' && regStatus === 'open' && takesCash !== false)"));

  await cleanup(); await prisma.$disconnect();
  if (failed) { console.error(`${failed} failed`); process.exit(1); }
  console.log('register-closeout-db: all passed');
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

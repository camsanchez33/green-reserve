// Takes cash (Cam 2026-11-17: "Takes cash" OFF means no cash anywhere). Both
// states against a real database: on, cash works as before; off, every cash
// path refuses with the plain error and nothing that already moved changes;
// card-only paths and checks are untouched. Run: npx tsx scripts/takes-cash-db-test.ts
import { readFileSync } from 'fs';
import { prisma } from '../src/lib/prisma';
import { ringUpCash } from '../src/lib/register';
import { createCounterBooking, settleAtCounter } from '../src/lib/counter-pay';
import { createSale, settleOpenSale, voidCashSale, refundSale } from '../src/lib/shop-sales';
import { markDuesPaidAtCourse } from '../src/lib/membership-dues';
import { markStatementPaidOffline } from '../src/lib/member-statements';
import { recordCoursePayment, settleOpenPayment, refundPayment } from '../src/lib/event-payments';
import { requireRegisterOpen } from '../src/lib/register-open';
import { cashRefused, CASH_OFF, cashOr, courseTakesCash } from '../src/lib/takes-cash';
import { todayIn } from '../src/lib/course-time';

const TAG = 'takescash';
let failed = 0;
const ok = (l: string, c: boolean, i: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || !i ? '' : ' — ' + (typeof i === 'string' ? i : JSON.stringify(i))}`); if (!c) failed++; };
const STAFF = { type: 'staff' as const, id: null };
const refusedOff = (r: { ok: boolean; status?: number; error?: string }) => !r.ok && r.status === 409 && r.error === CASH_OFF;

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseEventRefund.deleteMany({ where: { payment: { courseId: { in: ids } } } });
  await prisma.courseEventPayment.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseMembership.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.membershipTier.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.memberCharge.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.shopSale.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.shopItem.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.bookingEvent.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTime.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  // Static: the switch is the owner's.
  const settings = readFileSync('src/app/api/operator/settings/route.ts', 'utf8');
  // Routes that change state before reaching the lib refuse cash FIRST (review 2026-11-17).
  const bk = readFileSync('src/app/api/operator/bookings/route.ts', 'utf8'), sales = readFileSync('src/app/api/operator/shop-sales/route.ts', 'utf8');
  const split = bk.slice(bk.indexOf("if (action === 'split')"));
  ok('Pay separately + cash is refused before the group is split', split.indexOf('cashRefused(session.courseId') > -1 && split.indexOf('cashRefused(session.courseId') < split.indexOf('splitBooking('));
  ok('a walk-in paying cash now is refused before the booking is made', bk.indexOf('if (checkInNow) { const off = await cashRefused(') > -1 && bk.indexOf('if (checkInNow) { const off = await cashRefused(') < bk.indexOf('createCounterBooking('));
  const pc = sales.slice(sales.indexOf("if (body.action === 'paid_cash') {"));
  ok('Take cash on an open sale is refused before its card payment is stopped', pc.indexOf('cashRefused(g.session.courseId') > -1 && pc.indexOf('cashRefused(g.session.courseId') < pc.indexOf('cancelSaleIntent(') && pc.indexOf('cashRefused(g.session.courseId') < pc.indexOf('reconcileStuckSale('));
  const sw = readFileSync('src/components/dashboard/settings/PaymentsArea.tsx', 'utf8');
  ok('the Settings switch says what Off does and only the owner can flip it', sw.includes('Off: cash is refused everywhere') && sw.includes('disabled={!ctx.owner || cashBusy}') && !sw.includes('except Takes cash'));
  ok('staff cannot change Takes cash', /session\.isStaff && 'takesCash' in body\) return NextResponse\.json\([^)]*\{ status: 403 \}/.test(settings));

  // CASH-OFF-REGISTER (Cam 2026-12-07): with cash off there is no register to open or count, and the shop offers no cash.
  const roRoute = readFileSync('src/app/api/operator/register-open/route.ts', 'utf8');
  const rcRoute = readFileSync('src/app/api/operator/register-close/route.ts', 'utf8');
  const openReg = readFileSync('src/components/dashboard/OpenRegister.tsx', 'utf8');
  const regClose = readFileSync('src/components/dashboard/RegisterClose.tsx', 'utf8');
  const shopPage = readFileSync('src/app/dashboard/shop/page.tsx', 'utf8');
  ok('register-open GET returns takesCash, read from the course', /select: \{[^}]*takesCash: true/.test(roRoute) && roRoute.includes('takesCash: !!course?.takesCash'));
  ok('register-close GET returns takesCash and keeps its shop.close gate', rcRoute.includes('takesCash: !!course?.takesCash') && rcRoute.includes("requirePermission(session, 'shop.close')"));
  ok('OpenRegister renders nothing with cash off', openReg.includes('if (!data || data.takesCash === false ||'));
  ok("OpenRegister reports 'open' with cash off (card sales ring up) and tells the page", openReg.includes("statusCb.current?.(r.data.takesCash === false ? 'open' : r.data.status)") && openReg.includes('cashCb.current?.(r.data.takesCash !== false)'));
  ok('the Pro shop learns takesCash from OpenRegister and the Sales read', shopPage.includes('onTakesCash={setTakesCash}') && shopPage.includes('setTakesCash(!off)'));
  // COUNTER-MODE part 4a: at a counter tablet the tab stays, but with cash off it holds only Close for the day (a lock), never a count.
  ok('the Close out tab is not offered with cash off (a counter tablet gets only Close for the day, no count)', shopPage.includes("access.can('shop.close') && (takesCash !== false || !!access.counter) ? [['close', 'Close out']")
    && shopPage.includes("{view === 'close' && access.can('shop.close') && takesCash !== false && !counterNoCash && <RegisterClose page />}")
    && shopPage.includes("const counterNoCash = !!access.counter && (!access.counter.takesCash || takesCash === false);"));
  ok('the ring-up offers no Cash with cash off (On account stays)', shopPage.includes('const cashOn = (canCash || shopCashHere) && takesCash !== false;') && shopPage.includes(".filter(k => (k !== 'cash' || cashOn) &&") && shopPage.includes("(k !== 'account' || (canCash && accountsOn))"));
  ok('no other cash button on the shop with cash off', shopPage.includes("onReader.state !== 'waiting' && cashOn &&") && shopPage.includes("{cashOn && <button type=\"button\" onClick={() => act(s, 'paid_cash')}") && !/\{canCash && <button[^>]*paid_cash/.test(shopPage));
  ok('RegisterClose says there is nothing to count instead of the count', regClose.includes("{cashOff ? 'This course' : 'This counter'} takes card only, so there&apos;s nothing to count.") /* CASH-OFF-WORDS */ && regClose.includes('{summary && takesCash && ('));

  // #458 follow-up: a server message that offers cash as the way out goes through cashOr (Course.takesCash), so with
  // cash off it never says "take cash". Every such line in these files must carry the cashOr call.
  for (const f of ['src/app/api/operator/shop-sales/route.ts', 'src/lib/shop-sales.ts', 'src/lib/card-reader.ts', 'src/lib/reader-rounds.ts', 'src/lib/dues-reader.ts', 'src/lib/membership-dues.ts']) {
    const lines = readFileSync(f, 'utf8').split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l));
    const offers = lines.filter(l => /take (this one as |it as )?cash|take cash|cash works|only cash|paid in cash or by card|paid in cash at the register/i.test(l));
    const bare = offers.filter(l => !l.includes('cashOr('));
    ok(`${f}: every "take cash" message follows takesCash`, offers.length > 0 && bare.length === 0, bare.map(l => l.trim().slice(0, 120)));
  }

  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'x', email: `${TAG}@t.local`, password: 'x' } });
  const c = await prisma.course.create({ data: { name: 'Cash GC', slug: `${TAG}-a`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '0', holes: 18, timezone: 'UTC' } });
  ok('a new course takes cash unless the owner turns it off', c.takesCash === true && (await cashRefused(c.id)) === null);
  const today = todayIn('UTC');
  const tt = await prisma.teeTime.create({ data: { courseId: c.id, date: today, time: '23:50', holes: 18, greenFeeCents: 5000, cartFeeCents: 0, playersAvailable: 4 } });
  const item = await prisma.shopItem.create({ data: { courseId: c.id, name: 'Balls', priceCents: 1000, stockCount: 50 } });
  const tee = await prisma.shopItem.create({ data: { courseId: c.id, name: 'Tee', priceCents: 30, stockCount: 50 } });
  const ACCT_TIER = await prisma.membershipTier.create({ data: { courseId: c.id, name: 'Account', accountOn: true, accountLimitCents: 100000 } });
  const acctMember = await prisma.courseMembership.create({ data: { courseId: c.id, tierId: ACCT_TIER.id, inviteName: 'Acct Member', inviteEmail: `${TAG}+acct@t.local`, status: 'active' } });
  const SAYS_CASH = /(?<!doesn’t )take (this one as |it as )?cash/i; // offers cash; "doesn’t take cash" only says it's off

  // ON: cash works.
  const b1 = await createCounterBooking(c.id, { teeTimeId: tt.id, golferName: 'On Group', players: 1 }, STAFF);
  const on1 = b1.ok ? await ringUpCash(c.id, { lines: [], bookingIds: [b1.id], walkIns: [], soldBy: 'staff', actor: STAFF }) : null;
  ok('on: a group’s round is rung up in cash', !!on1?.ok, on1);
  const paidSale = await createSale({ courseId: c.id, lines: [{ shopItemId: item.id, quantity: 2 }], pay: 'cash', soldBy: 'staff' });
  ok('on: a cash sale at the register', paidSale.ok && paidSale.value.status === 'paid_cash', paidSale);
  const refundable = await createSale({ courseId: c.id, lines: [{ shopItemId: item.id, quantity: 1 }], pay: 'cash', soldBy: 'staff' });
  ok('on: the register must be open for a card at the counter', (await requireRegisterOpen(c.id)) !== null);
  // A register sale whose round was settled in cash just before the owner turned cash off (ringUpCash settles first).
  const b3 = await createCounterBooking(c.id, { teeTimeId: tt.id, golferName: 'Mid Sale', players: 1 }, STAFF);
  const s3 = b3.ok ? await settleAtCounter(c.id, b3.id, { actor: STAFF, actorName: 'staff' }) : null;
  ok('on: a round settles at the counter in cash', !!s3?.ok, s3);
  ok('on: courseTakesCash is true and cashOr offers cash', (await courseTakesCash(c.id)) && (await cashOr(c.id, 'A', 'B')) === 'A');
  const tinyOn = await createSale({ courseId: c.id, lines: [{ shopItemId: tee.id, quantity: 1 }], pay: 'reader', soldBy: 'staff' });
  ok('on: a reader sale under $0.50 says take it as cash', !tinyOn.ok && tinyOn.error === 'Card payments start at $0.50 — take this one as cash.', tinyOn);

  // OFF.
  await prisma.course.update({ where: { id: c.id }, data: { takesCash: false } });
  const movesBefore = await prisma.moneyMove.count({ where: { courseId: c.id } });
  const salesBefore = JSON.stringify(await prisma.shopSale.findMany({ where: { courseId: c.id }, orderBy: { id: 'asc' }, select: { id: true, status: true, totalCents: true, refundedCents: true } }));

  const b2 = await createCounterBooking(c.id, { teeTimeId: tt.id, golferName: 'Off Group', players: 1 }, STAFF);
  ok('off: a walk-in can still be booked', b2.ok, b2);
  const r1 = await ringUpCash(c.id, { lines: [], bookingIds: [b2.ok ? b2.id : ''], walkIns: [], soldBy: 'staff', actor: STAFF });
  ok('off: Take cash / split + cash / walk-in cash (ringUpCash) refuse', refusedOff(r1), r1);
  ok('…and the group still owes', b2.ok && (await prisma.booking.findUniqueOrThrow({ where: { id: b2.id } })).paymentStatus === 'manual');
  ok('off: settleAtCounter’s cash path refuses', b2.ok && refusedOff(await settleAtCounter(c.id, b2.id, { actor: STAFF, actorName: 'staff' })));
  ok('off: a cash sale at the register refuses', refusedOff(await createSale({ courseId: c.id, lines: [{ shopItemId: item.id, quantity: 1 }], pay: 'cash', soldBy: 'staff' })));
  const open = await prisma.shopSale.create({ data: { courseId: c.id, status: 'open', totalCents: 1000, soldBy: 'staff' } });
  ok('off: taking cash for an open sale refuses', refusedOff(await settleOpenSale(c.id, open.id, 'paid_cash')) && (await prisma.shopSale.findUniqueOrThrow({ where: { id: open.id } })).status === 'open');
  ok('off: voiding a cash sale (cash back from the drawer) refuses', paidSale.ok && refusedOff(await voidCashSale(c.id, paidSale.value.id)));
  ok('off: refunding a cash sale in cash refuses', refundable.ok && refusedOff(await refundSale(c.id, refundable.value.id, {}, 'staff')));
  ok('off: voiding an open sale still works (no money moves)', (await settleOpenSale(c.id, open.id, 'void')).ok);

  const tier = await prisma.membershipTier.create({ data: { courseId: c.id, name: 'Full', annualFeeCents: 50000 } });
  const m = await prisma.courseMembership.create({ data: { courseId: c.id, tierId: tier.id, inviteName: 'M One' } });
  ok('off: dues in cash refuse', refusedOff(await markDuesPaidAtCourse(c.id, m.id, { method: 'cash' })));
  ok('off: dues with no method (which meant cash) refuse', refusedOff(await markDuesPaidAtCourse(c.id, m.id, {})));
  ok('off: dues by check still work', (await markDuesPaidAtCourse(c.id, m.id, { method: 'check' })).ok);
  ok('off: a statement paid in cash refuses', refusedOff(await markStatementPaidOffline(c.id, 'none', 'cash')));
  ok('off: …a statement by check is not refused for cash', (await markStatementPaidOffline(c.id, 'none', 'check')).error !== CASH_OFF);

  const ev = await prisma.courseEvent.create({ data: { courseId: c.id, name: 'Outing', date: today, startTime: '08:00', holdFrom: '08:00', holdTo: '12:00' } });
  ok('off: event cash refuses', refusedOff(await recordCoursePayment(c.id, ev.id, { amount: 50, method: 'cash' }, 'staff')));
  ok('off: event by check still works', (await recordCoursePayment(c.id, ev.id, { amount: 50, method: 'check' }, 'staff')).ok);
  ok('off: marking an open event payment paid in cash refuses', refusedOff(await settleOpenPayment(c.id, 'none', { method: 'cash' })));
  const cashPaid = await prisma.courseEventPayment.create({ data: { eventId: ev.id, courseId: c.id, label: 'Earlier cash', amountCents: 5000, method: 'cash', status: 'paid', paidAt: new Date() } });
  ok('off: refunding an event cash payment in cash refuses', refusedOff(await refundPayment(c.id, cashPaid.id, { amount: 10 }, 'staff')));

  ok('off: the register needn’t be open for a card', (await requireRegisterOpen(c.id)) === null);

  const salesAfter = JSON.stringify(await prisma.shopSale.findMany({ where: { courseId: c.id, id: { not: open.id } }, orderBy: { id: 'asc' }, select: { id: true, status: true, totalCents: true, refundedCents: true } }));
  ok('turning it off changed no sale that had already moved money', salesAfter === JSON.stringify(JSON.parse(salesBefore).filter((s: { id: string }) => s.id !== open.id)));
  const cashMovesAfter = await prisma.moneyMove.count({ where: { courseId: c.id, method: 'cash' } });
  const cashMovesBefore = movesBefore; // every move before OFF was cash
  ok('no cash moved while it was off', cashMovesAfter === cashMovesBefore, { cashMovesAfter, cashMovesBefore });

  // Checked after the "nothing moved" checks: this round's cash was taken while cash was on.
  // ringUpCash checked before settling; createSale must not strand a round already settled.
  const midSale = b3.ok && s3?.ok ? await createSale({ courseId: c.id, lines: [], pay: 'cash', soldBy: 'staff', rounds: [{ bookingId: b3.id, name: 'round', amountCents: s3.amountCents }] }) : null;
  ok('off mid-sale: the sale for a round already settled in cash is still recorded', !!midSale?.ok && midSale.value.status === 'paid_cash', midSale);
  ok('off: items with an empty rounds list are refused', refusedOff(await createSale({ courseId: c.id, lines: [{ shopItemId: item.id, quantity: 1 }], pay: 'cash', soldBy: 'staff', rounds: [] })));
  const salesRoute = readFileSync('src/app/api/operator/shop-sales/route.ts', 'utf8');
  const routeCall = salesRoute.slice(salesRoute.indexOf('await createSale({'), salesRoute.indexOf('});', salesRoute.indexOf('await createSale({')));
  ok('only ringUpCash passes rounds to createSale (the register route never does)', routeCall.length > 0 && !/\brounds\b/.test(routeCall) && (readFileSync('src/lib/register.ts', 'utf8').match(/rounds/g) ?? []).length > 0);
  // #458 follow-ups: with cash off no server message suggests cash, and charge to account still settles.
  ok('off: courseTakesCash is false and cashOr gives the no-cash words', !(await courseTakesCash(c.id)) && (await cashOr(c.id, 'A', 'B')) === 'B');
  ok('a course that isn’t found is never offered cash', !(await courseTakesCash('no-such-course')));
  const rr = readFileSync('src/lib/reader-rounds.ts', 'utf8');
  ok('a round that owes nothing is sent to Check in, not to cash or an account', rr.indexOf("if (amount === 0)") > -1 && rr.indexOf("if (amount === 0)") < rr.indexOf('if (amount < 50)') && rr.includes('Nothing is owed on this round — check them in from the tee sheet.'));
  ok('off: counter staff taking dues are not told to take cash', await (async () => { const r = await markDuesPaidAtCourse(c.id, m.id, { method: 'check' }, new Date(), { listedPriceOnly: true }); return !r.ok && r.error; })() === 'This course doesn’t take cash — a manager’s PIN can record a check.');
  const tinyOff = await createSale({ courseId: c.id, lines: [{ shopItemId: tee.id, quantity: 1 }], pay: 'reader', soldBy: 'staff' });
  ok('off: a reader sale under $0.50 never says take cash', !tinyOff.ok && tinyOff.status === 400 && !SAYS_CASH.test(tinyOff.error) && tinyOff.error.includes('$0.50'), tinyOff);
  const onAcct = await createSale({ courseId: c.id, lines: [{ shopItemId: item.id, quantity: 1 }], pay: 'account', membershipId: acctMember.id, soldBy: 'staff' });
  ok('off: a shop sale charged to a member’s account settles', onAcct.ok && onAcct.value.status === 'paid_account', onAcct);
  ok('…and its line is on the account', onAcct.ok && !!(await prisma.memberCharge.findUnique({ where: { shopSaleId: onAcct.value.id } })));
  const b4 = await createCounterBooking(c.id, { teeTimeId: tt.id, golferName: 'Acct Group', players: 1 }, STAFF);
  const s4 = b4.ok ? await settleAtCounter(c.id, b4.id, { actor: STAFF, actorName: 'staff', onAccount: { membershipId: acctMember.id } }) : null;
  ok('off: a round charged to a member’s account settles at the counter', !!s4?.ok, s4);
  ok('…the round is on account and its line is on the account', b4.ok && (await prisma.booking.findUniqueOrThrow({ where: { id: b4.id } })).paymentStatus === 'on_account' && !!(await prisma.memberCharge.findUnique({ where: { bookingId: b4.id } })));
  ok('a course that doesn’t exist is never let through', (await requireRegisterOpen('no-such-course')) !== null);

  // ON again.
  await prisma.course.update({ where: { id: c.id }, data: { takesCash: true } });
  const back = await ringUpCash(c.id, { lines: [], bookingIds: [b2.ok ? b2.id : ''], walkIns: [], soldBy: 'staff', actor: STAFF });
  ok('turned back on, cash works again', back.ok, back);

  await cleanup(); await prisma.$disconnect();
  if (failed) { console.error(`${failed} failed`); process.exit(1); }
  console.log('takes-cash-db: all passed');
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

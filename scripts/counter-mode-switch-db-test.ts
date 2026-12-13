// COUNTER-MODE part 4b final review (Build 2026-12-09), against a database, through the real routes:
//   1. Counter mode OFF (lib/counter-mode, as in production until part 4c): a course that HAS counters works for its
//      email logins exactly as before counter mode: no drawer pick, cash into the course register ('') without one,
//      the course register opens, closes out and reopens, the register's read gate is Sell's, a void is as before, the
//      assistant reads the course register, my-courses says counterMode false, and no tablet can be paired.
//   2. Counter mode ON: the same course is in it (the pick, the wider read gate, counterMode true).
//   3. A counter can't be archived while its drawer is open or has a day not closed out (409 "Close out its register
//      first."); after its close-out it can, and the course's last close-out shows no false over or short. A counter
//      drawer left open by a counter archived some other way never lets an email login fall back to the course register.
//   4. A tablet paired while counter mode was on works at the course register once it is off (as in part 4a).
// Run: npx tsx scripts/counter-mode-switch-db-test.ts   (needs DATABASE_URL — a local Postgres, never prod)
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

import { prisma } from '../src/lib/prisma';
import { setCounterModeForTests, counterModeOn, TABLETS_OFF } from '../src/lib/counter-mode';
import { signToken, signStaffToken } from '../src/lib/auth';
import { resolveDashboardSession } from '../src/lib/session';
import { PRESETS, type PermissionKey } from '../src/lib/staff-permissions';
import { registerFor, registerAt, PICK_DRAWER } from '../src/lib/register-drawer';
import { CLOSE_OUT_FIRST } from '../src/lib/counter-pin';
import { lastDayClose } from '../src/lib/register-close';
import { runReadTool } from '../src/lib/birdie/tools';
import { todayIn, addDaysStr } from '../src/lib/course-time';
import { POST as countersPost } from '../src/app/api/operator/counters/route';
import { POST as pairPost } from '../src/app/api/counter/pair/route';
import { POST as pinPost } from '../src/app/api/counter/pin/route';
import { GET as padGet } from '../src/app/api/counter/pad/route';
import { COUNTER_DEVICE_COOKIE, COUNTER_SESSION_COOKIE } from '../src/lib/counter-session';
import { GET as myCoursesGet } from '../src/app/api/operator/my-courses/route';
import { GET as drawerGet, POST as drawerPost } from '../src/app/api/operator/register-drawer/route';
import { POST as shopSalesPost, PATCH as shopSalesPatch } from '../src/app/api/operator/shop-sales/route';
import { GET as registerOpenGet, POST as registerOpenPost } from '../src/app/api/operator/register-open/route';
import { GET as registerCloseGet, POST as registerClosePost } from '../src/app/api/operator/register-close/route';

const TAG = 'ctrmodeswitchtest';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const keysOf = (k: string) => PRESETS.find(p => p.key === k)!.keys as PermissionKey[];
const RUN = Math.floor(Math.random() * 200) + 1;
let ipN = 0;
const as = (cookies: Record<string, string>, url: string, method = 'GET', body?: unknown) => {
  jar = Object.fromEntries(Object.entries(cookies).filter(([, v]) => v));
  const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  return new NextRequest(`http://localhost${url}`, {
    method, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.19.${RUN}.${(ipN++ % 240) + 1}`, 'user-agent': 'test-browser', ...(cookie ? { cookie } : {}) },
  });
};
const setCookie = (res: Response, name: string) => {
  const raw = res.headers.getSetCookie().find(c => c.startsWith(`${name}=`));
  return raw ? decodeURIComponent(raw.slice(name.length + 1).split(';')[0]) : null;
};
const sessionFor = async (cookies: Record<string, string>) => { as(cookies, '/'); return (await resolveDashboardSession())!; };
const call = async (res: Promise<Response | undefined> | Response) => { const r = (await res)!; const text = await r.text(); let body: Record<string, unknown> = {}; try { body = JSON.parse(text); } catch { /* none */ } return { status: r.status, body, res: r }; };

async function cleanup() {
  const courses = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.securityEvent.deleteMany({ where: { ip: { startsWith: `198.19.${RUN}.` } } });
  await prisma.rateLimit.deleteMany({ where: { key: { contains: `198.19.${RUN}.` } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.shopSaleLine.deleteMany({ where: { sale: { courseId: { in: courses } } } });
  await prisma.shopSale.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.shopItem.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counterApproval.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.registerClose.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.registerOpen.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counterDevice.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counterPerson.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counter.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

async function seed(n: string) {
  const op = await prisma.courseOperator.create({ data: { name: `Owner ${n}`, email: `${TAG}-${n}@t.local`, password: 'x', emailVerified: true, onboardingStep: 3 } });
  const course = await prisma.course.create({ data: { name: `Switch GC ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: 'UTC', takesCash: true, hasProShop: true } });
  const staff = async (who: string, permissions: PermissionKey[]) => {
    const s = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-${who}@t.local`, password: 'x', name: `${who} ${n}`, permissions, permissionsSetAt: new Date() } });
    return { gr_operator: await signStaffToken({ staffId: s.id, courseId: course.id, email: s.email, sv: 0 }) };
  };
  const hat = await prisma.shopItem.create({ data: { courseId: course.id, name: 'Logo hat', priceCents: 2500, stockCount: 50 } });
  return {
    course, hat,
    owner: { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) },
    desk: await staff('desk', keysOf('front_desk')),
    // Origin's register read gate is Sell: these hold cash keys but not Sell.
    payOnly: await staff('payonly', ['sheet.view', 'sheet.counter_payment', 'members.counter'] as PermissionKey[]),
    openOnly: await staff('openonly', ['shop.open', 'shop.close'] as PermissionKey[]),
  };
}

(async () => {
  await cleanup();
  setCounterModeForTests(false); // as in production until part 4c
  const today = todayIn('UTC');
  const A = await seed('a');
  const add = async (body: Record<string, unknown>) => (await call(countersPost(as(A.owner, '/api/operator/counters', 'POST', body)))).body;
  // Team → Counters works with counter mode off: the course sets its counters up ahead of time.
  const pro = (await add({ action: 'add_counter', name: 'Pro shop', tabs: ['teesheet', 'shop'], takesCash: true })).counterId as string;
  const cafe = (await add({ action: 'add_counter', name: 'Cafe', tabs: ['shop'], takesCash: false })).counterId as string;
  ok('off: counters can be added on Team', !!pro && !!cafe);

  // ── 1. Counter mode OFF: email logins exactly as before ──
  ok('off: the switch reads off', counterModeOn() === false);
  const pair = await call(pairPost(as(A.owner, '/api/counter/pair', 'POST', { counterId: pro, name: 'Tablet' })));
  ok('off: no browser can be made a counter tablet (409), no device made', pair.status === 409 && pair.body.error === TABLETS_OFF && (await prisma.counterDevice.count({ where: { courseId: A.course.id } })) === 0, pair.body);
  as(A.owner, '/'); const mcOwnerOff = await call(myCoursesGet());
  ok('off: my-courses says counterMode false (owner)', mcOwnerOff.body.counterMode === false, mcOwnerOff.body);
  as(A.desk, '/'); const mcDeskOff = await call(myCoursesGet());
  ok('off: my-courses says counterMode false (staff)', mcDeskOff.body.counterMode === false, mcDeskOff.body);
  ok('off: an email login works at the course register (\'\')', (await registerFor(await sessionFor(A.desk))).drawer === '' && (await registerFor(await sessionFor(A.owner))).drawer === '');
  as(A.desk, '/api/operator/register-drawer'); const dg = await call(drawerGet());
  ok('off: no drawer to pick (none)', dg.status === 200 && dg.body.none === true, dg.body);
  const dp = await call(drawerPost(as(A.desk, '/api/operator/register-drawer', 'POST', { counterId: pro })));
  ok('off: picking a counter\'s drawer is refused (404), no cookie', dp.status === 404 && !setCookie(dp.res, 'gr_drawer'), dp.body);
  as(A.owner, '/'); const roOwner = await call(registerOpenGet());
  ok('off: the register card reads the course register, no pick', roOwner.status === 200 && roOwner.body.status === 'not_open' && (roOwner.body.drawerPick ?? null) === null && roOwner.body.takesCash === true, roOwner.body);
  // Origin's read gates: Sell only.
  as(A.payOnly, '/'); const roPay = await call(registerOpenGet());
  ok('off: Mark paid / Add members without Sell can\'t read the register (403, as before)', roPay.status === 403, roPay.body);
  as(A.openOnly, '/'); const roOpen = await call(registerOpenGet());
  ok('off: Open the register brings Sell with it (staff-permissions requires), so it reads the card as before', roOpen.status === 200 && (await sessionFor(A.openOnly)).permissions.includes('shop.sell'), roOpen.body);
  // The course register opens without a pick, takes cash, closes out, and reopens.
  const opened = await call(registerOpenPost(as(A.owner, '/api/operator/register-open', 'POST', { counts: { d20: 5 } })));
  ok('off: the owner opens the course register without a pick', opened.status === 200 && (await prisma.registerOpen.count({ where: { courseId: A.course.id, drawer: '' } })) === 1, opened.body);
  const cash = await call(shopSalesPost(as(A.desk, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  const cashSale = cash.body.sale as { id: string } | undefined;
  ok('off: front desk takes cash with no pick, into the course register (\'\')', cash.status === 200 && !!cashSale && (await prisma.shopSale.findUniqueOrThrow({ where: { id: cashSale.id } })).drawer === '', cash.body);
  const cash2 = await call(shopSalesPost(as(A.desk, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  const v = await call(shopSalesPatch(as(A.desk, '/api/operator/shop-sales', 'PATCH', { action: 'void_cash', id: (cash2.body.sale as { id: string }).id })));
  ok('off: front desk voids a cash sale with no pick (200, as before)', v.status === 200, v.body);
  const reg = await runReadTool('get_register', {}, { courseId: A.course.id, timezone: 'UTC', can: () => true });
  const regBody = JSON.parse(reg.content) as Record<string, unknown>;
  ok('off: the assistant reads the course register (no per-counter list)', !reg.isError && 'register' in regBody && !('registers' in regBody), regBody);
  const rc = await call(registerCloseGet(as(A.owner, '/api/operator/register-close')));
  ok('off: the close-out reads the course register, no pick', rc.status === 200 && (rc.body.drawerPick ?? null) === null, rc.body);
  const closed = await call(registerClosePost(as(A.owner, '/api/operator/register-close', 'POST', { counts: { d20: 6, d5: 1 }, leaveInCents: 10000 })));
  ok('off: the owner closes out the course register', closed.status === 200 && (await prisma.registerClose.count({ where: { courseId: A.course.id, drawer: '' } })) === 1, closed.body);
  const reopened = await call(registerOpenPost(as(A.owner, '/api/operator/register-open', 'POST', { counts: { d20: 5 } })));
  ok('off: the course register reopens after its close-out (as before)', reopened.status === 200 && reopened.body.status === 'open', reopened.body);
  const lc = await lastDayClose(A.course.id);
  ok('off: the close-out is right (no over or short)', !!lc && lc.differenceCents === 0, lc);
  const closed2 = await call(registerClosePost(as(A.owner, '/api/operator/register-close', 'POST', { counts: { d20: 5 }, leaveInCents: 10000, closes: 0 })));
  ok('off: the reopened course register closes out again', closed2.status === 200, closed2.body);

  // ── 2. Counter mode ON: the same course is in it ──
  setCounterModeForTests(true);
  as(A.desk, '/'); const mcDeskOn = await call(myCoursesGet());
  ok('on: my-courses says counterMode true', mcDeskOn.body.counterMode === true, mcDeskOn.body);
  ok('on: an email login without a pick has no drawer (no silent course register)', (await registerFor(await sessionFor(A.desk))).drawer === PICK_DRAWER);
  as(A.payOnly, '/'); const roPayOn = await call(registerOpenGet());
  ok('on: Mark paid / Add members without Sell reads the register card, which offers the pick', roPayOn.status === 200 && Array.isArray((roPayOn.body.drawerPick as { counters?: unknown[] } | null)?.counters), roPayOn.body);
  const reopenCourse = await call(registerOpenPost(as(A.owner, '/api/operator/register-open', 'POST', { counts: { d20: 5 } })));
  ok('on: no pick, no opening (409)', reopenCourse.status === 409, reopenCourse.body);

  // ── 3. Archive refused while the drawer is open or not closed out ──
  const pick = await call(drawerPost(as(A.owner, '/api/operator/register-drawer', 'POST', { counterId: pro })));
  const ownerAt = { ...A.owner, gr_drawer: setCookie(pick.res, 'gr_drawer') ?? '' };
  ok('on: the owner picks the Pro shop', pick.status === 200 && !!ownerAt.gr_drawer, pick.body);
  const proOpen = await call(registerOpenPost(as(ownerAt, '/api/operator/register-open', 'POST', { counts: { d50: 3 } })));
  ok('on: the Pro shop drawer opens with $150', proOpen.status === 200 && (await prisma.registerOpen.count({ where: { courseId: A.course.id, drawer: pro } })) === 1, proOpen.body);
  const arch1 = await add({ action: 'archive_counter', counterId: pro });
  ok('archive refused while its drawer is open (409 "Close out its register first."), counter still live', arch1.error === CLOSE_OUT_FIRST && (await prisma.counter.findUniqueOrThrow({ where: { id: pro } })).archivedAt === null, arch1);
  // A day not closed out: the opening moved to yesterday, never closed out.
  await prisma.registerOpen.updateMany({ where: { courseId: A.course.id, drawer: pro }, data: { day: addDaysStr(today, -1), createdAt: new Date(Date.now() - 24 * 3600_000) } });
  const arch2 = await add({ action: 'archive_counter', counterId: pro });
  ok('archive refused while its drawer has a day not closed out (409)', arch2.error === CLOSE_OUT_FIRST && (await prisma.counter.findUniqueOrThrow({ where: { id: pro } })).archivedAt === null, arch2);
  const lateClose = await call(registerClosePost(as(ownerAt, '/api/operator/register-close', 'POST', { day: addDaysStr(today, -1), counts: { d50: 3 }, leaveInCents: 15000 })));
  ok('the owner closes out that day at the Pro shop, counted right', lateClose.status === 200 && (await prisma.registerClose.findFirstOrThrow({ where: { courseId: A.course.id, drawer: pro } })).differenceCents === 0, lateClose.body);
  const arch3 = await add({ action: 'archive_counter', counterId: pro });
  ok('after the close-out the counter archives', arch3.success === true && (await prisma.counter.findUniqueOrThrow({ where: { id: pro } })).archivedAt !== null, arch3);
  ok('…the card-only counter (no drawer) archives at once', (await add({ action: 'archive_counter', counterId: cafe })).success === true);
  ok('no counters left, nothing unclosed: the email login is back on the course register', (await registerFor(await sessionFor(ownerAt))).drawer === '');
  const lc2 = await lastDayClose(A.course.id);
  ok('no false over or short in the last close-out', !!lc2 && lc2.differenceCents === 0, lc2);

  // A counter drawer left open by a counter archived another way (here directly): never a silent course register.
  const bar = (await add({ action: 'add_counter', name: 'Bar', tabs: ['shop'], takesCash: true })).counterId as string;
  const pickBar = await call(drawerPost(as(A.owner, '/api/operator/register-drawer', 'POST', { counterId: bar })));
  const ownerBar = { ...A.owner, gr_drawer: setCookie(pickBar.res, 'gr_drawer') ?? '' };
  const barOpen = await call(registerOpenPost(as(ownerBar, '/api/operator/register-open', 'POST', { counts: { d50: 3 } })));
  ok('the Bar drawer opens', barOpen.status === 200, barOpen.body);
  await prisma.counter.update({ where: { id: bar }, data: { archivedAt: new Date() } });
  ok('a stranded counter drawer: the email login has no drawer, not the course register', (await registerFor(await sessionFor(A.owner))).drawer === PICK_DRAWER);
  const cashBefore = await prisma.shopSale.count({ where: { courseId: A.course.id, drawer: '' } });
  const strandedCash = await call(shopSalesPost(as(A.desk, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 1 }] })));
  ok('…and cash is refused rather than landing in the course register', strandedCash.status === 409 && (await prisma.shopSale.count({ where: { courseId: A.course.id, drawer: '' } })) === cashBefore, strandedCash.body);
  const ownerClose = await call(registerClosePost(as(A.owner, '/api/operator/register-close', 'POST', { counts: { d50: 3 } })));
  ok('…and the owner\'s close-out never lands on the course register', ownerClose.status >= 400 && (await prisma.registerClose.count({ where: { courseId: A.course.id, drawer: '', day: today } })) === 2, ownerClose.body);


  // ── 4. A tablet paired while counter mode was on, then the switch off (fourth final review 2026-12-09): it works at
  //    the course's one register (''), as in part 4a, so the owner's count of the one drawer reconciles. ──
  const desk = (await add({ action: 'add_counter', name: 'Tee desk', tabs: ['teesheet', 'shop'], takesCash: true })).counterId as string;
  const deskPin = await add({ action: 'add_pin', kind: 'shared', counterId: desk });
  const dev = setCookie((await pairPost(as(A.owner, '/api/counter/pair', 'POST', { counterId: desk })))!, COUNTER_DEVICE_COOKIE)!;
  ok('on: a tablet is paired', !!dev && /^\d{6}$/.test(String(deskPin.pin)));
  setCounterModeForTests(false);
  const unlock = await call(pinPost(as({ [COUNTER_DEVICE_COOKIE]: dev }, '/api/counter/pin', 'POST', { pin: deskPin.pin })));
  const TS = { [COUNTER_DEVICE_COOKIE]: dev, [COUNTER_SESSION_COOKIE]: setCookie(unlock.res, COUNTER_SESSION_COOKIE) ?? '' };
  const tabSession = await sessionFor(TS);
  ok('off: the tablet\'s PIN opens a session at the course register (\'\')', unlock.status === 200 && !!tabSession?.counter && registerAt(tabSession).drawer === '' && (await registerFor(tabSession)).drawer === '', unlock.body);
  as(TS, '/'); const mcTab = await call(myCoursesGet());
  ok('off: my-courses says counterMode false at the tablet too', mcTab.body.counterMode === false, mcTab.body);
  const reopenOff = await call(registerOpenPost(as(A.owner, '/api/operator/register-open', 'POST', { startingCashCents: 10000 })));
  ok('off: the owner reopens the course register with a typed $100', reopenOff.status === 200 && reopenOff.body.status === 'open', reopenOff.body);
  const tabSale = await call(shopSalesPost(as(TS, '/api/operator/shop-sales', 'POST', { pay: 'cash', lines: [{ shopItemId: A.hat.id, quantity: 2 }] })));
  const tabSaleId = (tabSale.body.sale as { id: string } | undefined)?.id ?? '';
  ok('off: the tablet\'s cash sale goes in the course register (\'\'), not its counter\'s drawer', tabSale.status === 200 && (await prisma.shopSale.findUniqueOrThrow({ where: { id: tabSaleId } })).drawer === '' && (await prisma.registerOpen.count({ where: { courseId: A.course.id, drawer: desk } })) === 0, tabSale.body);
  as(TS, '/'); const tabReg = await call(registerOpenGet());
  ok('off: the tablet reads the course register, open', tabReg.status === 200 && tabReg.body.status === 'open', tabReg.body);
  const tabClose = await call(registerClosePost(as(TS, '/api/operator/register-close', 'POST', { countedCashCents: 15000, leaveInCents: 10000, closes: 0 })));
  const tabCloseRow = await prisma.registerClose.findFirst({ where: { courseId: A.course.id, closedBy: { startsWith: 'counter:' } }, orderBy: { createdAt: 'desc' } });
  ok('off: the tablet\'s close-out counts the course register (\'\'), $0 over or short', tabClose.status === 200 && tabCloseRow?.drawer === '' && tabCloseRow.differenceCents === 0, tabClose.body);
  const padOff = await call(padGet(as({ [COUNTER_DEVICE_COOKIE]: dev }, '/api/counter/pad')));
  ok('off: the pad says Closed for today from the course register', padOff.body.closedToday === true, padOff.body);
  const ownerRecount = await call(registerClosePost(as(A.owner, '/api/operator/register-close', 'POST', { countedCashCents: 15000, leaveInCents: 10000, closes: 1 })));
  const ownerRow = await prisma.registerClose.findFirst({ where: { courseId: A.course.id, drawer: '' }, orderBy: { createdAt: 'desc' } });
  ok('off: the owner\'s count of the one drawer reconciles to $0', ownerRecount.status === 200 && ownerRow?.differenceCents === 0 && (await lastDayClose(A.course.id))?.differenceCents === 0, ownerRecount.body);
  ok('off: the tablet\'s counter (its drawer never used) archives', (await add({ action: 'archive_counter', counterId: desk })).success === true);

  // Archive with the switch off: an unclosed counter drawer that holds nothing never blocks; one holding cash does.
  setCounterModeForTests(true);
  const kiosk = (await add({ action: 'add_counter', name: 'Kiosk', tabs: ['shop'], takesCash: true })).counterId as string;
  const snack = (await add({ action: 'add_counter', name: 'Snack', tabs: ['shop'], takesCash: true })).counterId as string;
  const openAt = async (id: string, cents: number) => {
    const pk = await call(drawerPost(as(A.owner, '/api/operator/register-drawer', 'POST', { counterId: id })));
    return call(registerOpenPost(as({ ...A.owner, gr_drawer: setCookie(pk.res, 'gr_drawer') ?? '' }, '/api/operator/register-open', 'POST', { startingCashCents: cents })));
  };
  ok('on: the Kiosk opens empty and the Snack bar with $20', (await openAt(kiosk, 0)).status === 200 && (await openAt(snack, 2000)).status === 200);
  setCounterModeForTests(false);
  ok('off: an open but empty counter drawer doesn\'t block archiving', (await add({ action: 'archive_counter', counterId: kiosk })).success === true);
  ok('off: one holding cash still does (409)', (await add({ action: 'archive_counter', counterId: snack })).error === CLOSE_OUT_FIRST);

  setCounterModeForTests(null);
  await cleanup();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  await prisma.$disconnect();
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });

// COUNTER-MODE part 4a, against a database, through the real routes: a manager's PIN approving a return, a refund or a
// void for a counter-staff PIN (single use, bound to the tablet, the person, the sale and the exact terms; counted
// against the pad's lockout with the pad's one answer; no session for the manager), the first PIN of the day opening a
// cash counter's register (never a card-only counter's), Close for the day then Lock, and nothing across courses.
// Email logins are checked to work exactly as before.
// Run: npx tsx scripts/counter-approval-db-test.ts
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
import { setCounterModeForTests } from '../src/lib/counter-mode';
import { DRAWER_NOT_PICKED } from '../src/lib/drawer-words';
import { signToken, signStaffToken } from '../src/lib/auth';
import { resolveDashboardSession } from '../src/lib/session';
import { PIN_WRONG, PIN_LOCKED } from '../src/lib/counter-pin';
import { approvalTerms, needsApproval } from '../src/lib/counter-approval';
import { COUNTER_DEVICE_COOKIE, COUNTER_SESSION_COOKIE } from '../src/lib/counter-session';
import { PRESETS, ALL_KEYS, type PermissionKey } from '../src/lib/staff-permissions';
import { createSale } from '../src/lib/shop-sales';
import { WIPED_TABLES } from '../src/lib/data-reset';
import { KIND } from '../src/app/admin/security/logic';
import { todayIn } from '../src/lib/course-time';
import { POST as countersPost } from '../src/app/api/operator/counters/route';
import { POST as pairPost } from '../src/app/api/counter/pair/route';
import { GET as padGet } from '../src/app/api/counter/pad/route';
import { POST as pinPost } from '../src/app/api/counter/pin/route';
import { POST as lockPost } from '../src/app/api/counter/lock/route';
import { POST as approvePost } from '../src/app/api/counter/approve/route';
import { PATCH as shopSalesPatch } from '../src/app/api/operator/shop-sales/route';
import { POST as registerOpenPost } from '../src/app/api/operator/register-open/route';
import { POST as registerClosePost } from '../src/app/api/operator/register-close/route';
import { POST as drawerPost } from '../src/app/api/operator/register-drawer/route';

const TAG = 'ctrapprovetest';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const secrets: string[] = [];
const keysOf = (k: string) => PRESETS.find(p => p.key === k)!.keys as PermissionKey[];

let ipN = 0;
const RUN = Math.floor(Math.random() * 200) + 1;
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
const sessionFor = async (cookies: Record<string, string>) => { as(cookies, '/'); return resolveDashboardSession(); };

async function cleanup() {
  const courses = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  const people = (await prisma.counterPerson.findMany({ where: { courseId: { in: courses } }, select: { id: true } })).map(p => p.id);
  await prisma.securityEvent.deleteMany({ where: { OR: [{ ip: { startsWith: `198.19.${RUN}.` } }, { accountId: { in: people } }] } });
  await prisma.rateLimit.deleteMany({ where: { key: { contains: `198.19.${RUN}.` } } });
  await prisma.counterApproval.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.moneyMove.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.shopSale.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.shopItem.deleteMany({ where: { courseId: { in: courses } } });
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
  const course = await prisma.course.create({ data: { name: `Approve GC ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1', city: 'X', state: 'NJ', zipCode: '9', holes: 18, timezone: 'UTC', takesCash: true } });
  const mgr = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-mgr@t.local`, password: 'x', name: `Manager ${n}`, permissions: keysOf('manager'), permissionsSetAt: new Date() } });
  // A manager-level login with neither Return items nor Issue refunds: it can't approve a return.
  const noret = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-noret@t.local`, password: 'x', name: `Noret ${n}`, permissions: keysOf('manager').filter(k => k !== 'shop.return' && k !== 'money.refund'), permissionsSetAt: new Date() } });
  const desk = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-desk@t.local`, password: 'x', name: `Desk ${n}`, permissions: keysOf('front_desk'), permissionsSetAt: new Date() } });
  const hat = await prisma.shopItem.create({ data: { courseId: course.id, name: 'Logo hat', priceCents: 2500, stockCount: 50 } });
  return {
    course, op, mgr, noret, desk, hat,
    ownerCookie: { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) },
    deskCookie: { gr_operator: await signStaffToken({ staffId: desk.id, courseId: course.id, email: desk.email, sv: 0 }) },
  };
}

const call = async (res: Promise<Response | undefined> | Response) => { const r = (await res)!; const text = await r.text(); let body: Record<string, unknown> = {}; try { body = JSON.parse(text); } catch { /* none */ } return { status: r.status, body, text, res: r }; };

(async () => {
  setCounterModeForTests(true); // counter mode switched on for this run (lib/counter-mode; off in production until part 4c)
  await cleanup();
  const A = await seed('a');
  const B = await seed('b');

  // ── pure ──
  ok('the new table is listed for the launch wipe', (WIPED_TABLES as readonly string[]).includes('CounterApproval'));
  ok('the counter_approved event has words in Admin → Security', !!KIND.counter_approved?.[0]);
  const t1 = approvalTerms('shop.refund', { lines: [{ lineId: 'b', quantity: 1 }, { lineId: 'a', quantity: 2 }] });
  const t2 = approvalTerms('shop.refund', { lines: [{ lineId: 'a', quantity: 2 }, { lineId: 'b', quantity: 1 }], restock: true });
  ok('terms: the same items in any order are the same terms', t1.ok && t2.ok && t1.terms === t2.terms);
  const t3 = approvalTerms('shop.refund', { lines: [{ lineId: 'a', quantity: 3 }, { lineId: 'b', quantity: 1 }] });
  ok('…another count is other terms', t3.ok && t1.ok && t3.terms !== t1.terms);
  ok('…a typed refund needs its amount (never "whatever is left")', !approvalTerms('shop.refund', {}).ok && !approvalTerms('shop.refund', { amountCents: '' }).ok);
  ok('…and restock is part of a typed refund\'s terms', (approvalTerms('shop.refund', { amountCents: 500 }) as { terms: string }).terms !== (approvalTerms('shop.refund', { amountCents: 500, restock: true }) as { terms: string }).terms);
  ok('an email login never needs an approval', !needsApproval({ isStaff: true, permissions: [], counter: undefined }, 'shop.refund', true));

  // ── counters, PINs, tablets (through Team → Counters and pairing, as the owner) ──
  const add = async (ck: Record<string, string>, body: Record<string, unknown>) => (await call(countersPost(as(ck, '/api/operator/counters', 'POST', body)))).body;
  const pro = (await add(A.ownerCookie, { action: 'add_counter', name: 'Pro shop', tabs: ['teesheet', 'shop'], takesCash: true, overnightCashCents: 10000 })).counterId as string;
  const snack = (await add(A.ownerCookie, { action: 'add_counter', name: 'Snack bar', tabs: ['shop'], takesCash: false })).counterId as string;
  const bPro = (await add(B.ownerCookie, { action: 'add_counter', name: 'Pro shop', tabs: ['teesheet', 'shop'], takesCash: true })).counterId as string;
  const proShared = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: pro });
  const snackShared = await add(A.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: snack });
  const mgrPin = await add(A.ownerCookie, { action: 'add_pin', kind: 'person', staffId: A.mgr.id });
  const noretPin = await add(A.ownerCookie, { action: 'add_pin', kind: 'person', staffId: A.noret.id });
  const ownerPin = await add(A.ownerCookie, { action: 'add_pin', kind: 'person', operatorId: A.op.id });
  const bShared = await add(B.ownerCookie, { action: 'add_pin', kind: 'shared', counterId: bPro });
  const bMgrPin = await add(B.ownerCookie, { action: 'add_pin', kind: 'person', staffId: B.mgr.id });
  const pins = [proShared, snackShared, mgrPin, noretPin, ownerPin, bShared, bMgrPin];
  ok('setup: every PIN given', pins.every(p => /^\d{6}$/.test(String(p.pin))), pins);
  for (const p of pins) secrets.push(String(p.pin));
  const pair = async (ck: Record<string, string>, counterId: string) => setCookie((await pairPost(as(ck, '/api/counter/pair', 'POST', { counterId })))!, COUNTER_DEVICE_COOKIE)!;
  const devPro = await pair(A.ownerCookie, pro);
  const devPro2 = await pair({ gr_operator: (await signToken({ operatorId: A.op.id, email: A.op.email, sv: 0 })) }, pro);
  const devSnack = await pair(A.ownerCookie, snack);
  const devB = await pair(B.ownerCookie, bPro);
  secrets.push(devPro, devPro2, devSnack, devB);
  const deviceRow = async (token: string) => prisma.counterDevice.findFirstOrThrow({ where: { courseId: { in: [A.course.id, B.course.id] }, tokenHash: (await import('../src/lib/token-hash')).hashToken(token) } });
  const proRow = await deviceRow(devPro);
  const clearMisses = () => prisma.counterPinMiss.deleteMany({ where: { device: { courseId: { in: [A.course.id, B.course.id] } } } });
  const pin = async (dev: string, p: unknown) => { const r = await call(pinPost(as({ [COUNTER_DEVICE_COOKIE]: dev }, '/api/counter/pin', 'POST', { pin: p }))); return { ...r, cookies: { [COUNTER_DEVICE_COOKIE]: dev, [COUNTER_SESSION_COOKIE]: setCookie(r.res, COUNTER_SESSION_COOKIE) ?? '' } }; };

  // ── the first PIN of the day opens a cash counter's register ──
  const s0 = await pin(devPro, proShared.pin);
  ok('first PIN of the day on a cash counter: the pad says open the register first', s0.status === 200 && s0.body.openRegister === true, s0.body);
  const pad0 = (await call(padGet(as(s0.cookies, '/api/counter/pad?open=1')))).body;
  const padPoll = (await call(padGet(as(s0.cookies, '/api/counter/pad')))).body;
  ok('…and the pad read says so while the session is open (the pop-up\'s read)', pad0.unlocked === true && pad0.openRegister === true, pad0);
  ok('…only when the pop-up asks (the 30-second idle check\'s read does not work it out)', padPoll.unlocked === true && padPoll.openRegister === false, padPoll);
  const sn0 = await pin(devSnack, snackShared.pin);
  ok('a card-only counter is never asked to open a register', sn0.status === 200 && sn0.body.openRegister === false, sn0.body);
  await prisma.course.update({ where: { id: A.course.id }, data: { takesCash: false } });
  const sOff = await pin(devPro, proShared.pin);
  ok('nor a cash counter at a course that takes no cash (TAKES-CASH-1)', sOff.status === 200 && sOff.body.openRegister === false, sOff.body);
  await prisma.course.update({ where: { id: A.course.id }, data: { takesCash: true } });
  const bFirst = await pin(devB, bShared.pin);
  ok('another course\'s cash counter asks for its own register', bFirst.body.openRegister === true);
  const S = (await pin(devPro, proShared.pin)).cookies;
  const opened = await call(registerOpenPost(as(S, '/api/operator/register-open', 'POST', { startingCashCents: 10000 })));
  ok('the staff PIN opens today\'s register through the existing route (shop.open), recorded as its counter:<id>', opened.status === 200 && opened.body.status === 'open'
    && (await prisma.registerOpen.findFirst({ where: { courseId: A.course.id } }))?.openedBy === `counter:${proShared.personId}`, opened.body);
  const again = await call(registerOpenPost(as(S, '/api/operator/register-open', 'POST', { startingCashCents: 5000 })));
  ok('…and its lock rules hold: a second open is refused (409)', again.status === 409);
  const S2 = await pin(devPro, proShared.pin);
  ok('the next PIN goes straight in (the register is open)', S2.body.openRegister === false);
  const bNow = await pin(devB, bShared.pin);
  ok('…while the other course\'s register is still not open (nothing leaks across courses)', bNow.body.openRegister === true);
  const SS = S2.cookies;
  const staffSession = await sessionFor(SS);
  ok('the counter-staff PIN session holds no return or refund key', !!staffSession?.counter && !staffSession.permissions.includes('shop.return') && !staffSession.permissions.includes('money.refund'));

  // ── a sale to return from ──
  // Part 4b: rung up at the Pro shop counter, so its cash is that counter's drawer.
  const sale = async (qty = 2, drawer = pro) => { const r = await createSale({ courseId: A.course.id, lines: [{ shopItemId: A.hat.id, quantity: qty }], pay: 'cash', soldBy: `counter:${proShared.personId}`, drawer }); if (!r.ok) throw new Error(r.error); return r.value; };
  const S1 = await sale(3);
  const line = S1.lines[0].id;
  const refund = (ck: Record<string, string>, body: Record<string, unknown>) => call(shopSalesPatch(as(ck, '/api/operator/shop-sales', 'PATCH', { action: 'refund', reason: 'wrong size', ...body })));
  const approve = (ck: Record<string, string>, body: Record<string, unknown>) => call(approvePost(as(ck, '/api/counter/approve', 'POST', body)));

  const noAppr = await refund(SS, { id: S1.id, lines: [{ lineId: line, quantity: 1 }] });
  ok('staff PIN: a return without a manager\'s PIN is refused (403, approvalNeeded)', noAppr.status === 403 && noAppr.body.approvalNeeded === true, noAppr.body);
  ok('…and nothing was refunded', (await prisma.shopSaleRefund.count({ where: { saleId: S1.id } })) === 0);

  await clearMisses();
  const missesNow = () => prisma.counterPinMiss.count({ where: { deviceId: proRow.id } });
  const ask = { action: 'shop.refund', saleId: S1.id, lines: [{ lineId: line, quantity: 1 }] };
  const wrong = await approve(SS, { ...ask, pin: '000000' });
  const noret = await approve(SS, { ...ask, pin: noretPin.pin });
  const otherCourse = await approve(SS, { ...ask, pin: bMgrPin.pin });
  const own = await approve(SS, { ...ask, pin: proShared.pin });
  const uniform = (r: { status: number; body: Record<string, unknown> }) => r.status === 401 && r.body.error === PIN_WRONG && Object.keys(r.body).join() === 'error';
  ok('approve: a wrong PIN gets the pad\'s one answer (401)', uniform(wrong), wrong.body);
  ok('approve: a manager login without Return items or Issue refunds can\'t approve — the same answer', uniform(noret), noret.body);
  ok('approve: another course\'s manager can\'t approve — the same answer', uniform(otherCourse), otherCourse.body);
  ok('approve: counter staff\'s own PIN can\'t approve — the same answer', uniform(own), own.body);
  ok('…and each of those four counted as a wrong PIN on this tablet', (await missesNow()) === 4, await missesNow());
  const fifth = await approve(SS, { ...ask, pin: '000001' });
  const padLocked = await pin(devPro, mgrPin.pin);
  const apprLocked = await approve(SS, { ...ask, pin: mgrPin.pin });
  ok('approve: the 5th wrong PIN locks the pad, as on the pad (429)', fifth.status === 429 && fifth.body.error === PIN_LOCKED, fifth.body);
  ok('…the PIN pad is locked too (same device, same rows)', padLocked.status === 429);
  ok('…and so is the approval box, even with the right manager PIN', apprLocked.status === 429);
  ok('a security event for the wrong approval PINs, never the PIN', (await prisma.securityEvent.count({ where: { kind: 'signin_failed', detail: { contains: `counter approval PIN wrong or not allowed to approve, device ${proRow.id}` } } })) >= 4);
  await clearMisses();
  // The pad lock ended the session? No: a lock refuses new PINs only; the staff session stands.
  ok('the staff session still stands after the lock (only new PINs were refused)', !!(await sessionFor(SS)));

  const good = await approve(SS, { ...ask, pin: mgrPin.pin });
  const token = String(good.body.approval ?? '');
  secrets.push(token);
  ok('approve: the manager\'s PIN approves (200, a token, no-store)', good.status === 200 && token.length > 30 && good.body.approvedBy === 'Manager a' && /no-store/.test(good.res.headers.get('cache-control') ?? ''), good.body);
  ok('…no session was opened for the manager: the tablet\'s session is still the staff PIN\'s', !setCookie(good.res, COUNTER_SESSION_COOKIE) && (await sessionFor(SS))?.actorLabel === `counter:${proShared.personId}`);
  ok('…the approval PIN took its own miss back (none left)', (await missesNow()) === 0);
  ok('…a counter_approved event names the action and sale, never the PIN or token', (await prisma.securityEvent.count({ where: { kind: 'counter_approved', accountId: String(mgrPin.personId), detail: { contains: S1.id } } })) === 1);
  const row = await prisma.counterApproval.findUniqueOrThrow({ where: { tokenHash: (await import('../src/lib/token-hash')).hashToken(token) } });
  ok('…the row stores the token\'s hash only, who asked and who approved', row.requestedBy === `counter:${proShared.personId}` && row.approvedBy === `counter:${mgrPin.personId}` && row.approverLogin === `staff:${A.mgr.id}` && !JSON.stringify(row).includes(token));

  const S1b = await sale(1);
  const bigger = await refund(SS, { id: S1.id, lines: [{ lineId: line, quantity: 2 }], approval: token });
  ok('use: more items than approved is refused (403)', bigger.status === 403 && bigger.body.approvalNeeded === true, bigger.body);
  const otherSale = await refund(SS, { id: S1b.id, lines: [{ lineId: S1b.lines[0].id, quantity: 1 }], approval: token });
  ok('use: another sale is refused (403)', otherSale.status === 403);
  const asAmount = await refund(SS, { id: S1.id, amountCents: 2500, approval: token });
  ok('use: a typed amount on an approval for items is refused (403)', asAmount.status === 403);
  const otherTablet = await refund((await pin(devPro2, proShared.pin)).cookies, { id: S1.id, lines: [{ lineId: line, quantity: 1 }], approval: token });
  ok('use: the same person on another tablet is refused (403)', otherTablet.status === 403);
  const SSnow = (await pin(devPro, proShared.pin)).cookies; // the tablet's session again (the other tablet's PIN didn't touch it)
  const done = await refund(SSnow, { id: S1.id, lines: [{ lineId: line, quantity: 1 }], approval: token });
  ok('use: the exact return with the approval is done (200)', done.status === 200, done.body);
  const rf = await prisma.shopSaleRefund.findFirst({ where: { saleId: S1.id } });
  ok('…rung up as the staff PIN (createdBy counter:<staff>), $25 in cash', rf?.createdBy === `counter:${proShared.personId}` && rf.amountCents === 2500 && rf.method === 'cash', rf);
  const used = await prisma.counterApproval.findUniqueOrThrow({ where: { id: row.id } });
  ok('…the approval is used and points at that refund', !!used.usedAt && used.resultId === rf?.id, used);
  const replay = await refund(SSnow, { id: S1.id, lines: [{ lineId: line, quantity: 1 }], approval: token });
  ok('use: replaying the approval is refused (403) and nothing more is refunded', replay.status === 403 && (await prisma.shopSaleRefund.count({ where: { saleId: S1.id } })) === 1);
  const anotherPerson = await approve(SSnow, { ...ask, pin: mgrPin.pin });
  const tok2 = String(anotherPerson.body.approval);
  secrets.push(tok2);
  const mgrSess = (await pin(devPro, mgrPin.pin)).cookies; // a newer PIN on the tablet: the staff session ends
  const byOther = await refund(mgrSess, { id: S1.id, lines: [{ lineId: line, quantity: 1 }], approval: tok2 });
  ok('use: an approval asked by one person is not used by another\'s session (the manager\'s own goes ahead without one)', byOther.status === 200 && !(await prisma.counterApproval.findFirstOrThrow({ where: { tokenHash: (await import('../src/lib/token-hash')).hashToken(tok2) } })).usedAt, byOther.body);
  const notNeeded = await approve(mgrSess, { ...ask, pin: ownerPin.pin });
  ok('approve: a session that holds the key is told it needs none (409)', notNeeded.status === 409);

  // Expired.
  const SS3 = (await pin(devPro, proShared.pin)).cookies;
  const S3 = await sale(2);
  const askExp = { action: 'shop.refund', saleId: S3.id, lines: [{ lineId: S3.lines[0].id, quantity: 1 }] };
  const exp = await approve(SS3, { ...askExp, pin: mgrPin.pin });
  await prisma.counterApproval.updateMany({ where: { targetId: S3.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const expUse = await refund(SS3, { id: S3.id, lines: askExp.lines, approval: exp.body.approval });
  ok('use: an expired approval is refused (403)', exp.status === 200 && expUse.status === 403);

  // A typed refund, approved by the owner's PIN; a different amount is refused.
  const ownerOk = await approve(SS3, { action: 'shop.refund', saleId: S3.id, amountCents: 1000, pin: ownerPin.pin });
  ok('approve: the owner\'s PIN approves a typed refund (200)', ownerOk.status === 200, ownerOk.body);
  const more = await refund(SS3, { id: S3.id, amountCents: 1500, approval: ownerOk.body.approval });
  const fuller = await refund(SS3, { id: S3.id, approval: ownerOk.body.approval });
  ok('use: a bigger amount is refused (403), and so is "whatever is left" (no amount)', more.status === 403 && fuller.status === 403);
  const exact = await refund(SS3, { id: S3.id, amountCents: 1000, approval: ownerOk.body.approval });
  ok('use: the approved amount is refunded (200)', exact.status === 200 && (await prisma.shopSaleRefund.findFirst({ where: { saleId: S3.id } }))?.amountCents === 1000, exact.body);

  // A manager who loses the key in between: the approval stops (a typed refund).
  const S4 = await sale(1);
  const lostOk = await approve(SS3, { action: 'shop.refund', saleId: S4.id, amountCents: 500, pin: mgrPin.pin });
  await prisma.courseStaff.update({ where: { id: A.mgr.id }, data: { permissions: keysOf('manager').filter(k => k !== 'shop.return' && k !== 'money.refund') } });
  const lostUse = await refund(SS3, { id: S4.id, amountCents: 500, approval: lostOk.body.approval });
  ok('use: an approver who lost the key meanwhile can no longer approve (403), nothing refunded', lostOk.status === 200 && lostUse.status === 403 && (await prisma.shopSaleRefund.count({ where: { saleId: S4.id } })) === 0, lostUse.body);
  await prisma.courseStaff.update({ where: { id: A.mgr.id }, data: { permissions: keysOf('manager') } });
  // Part 4b (4a review): an approver whose PIN is reset after approving can no longer approve.
  const resetOk = await approve(SS3, { action: 'shop.refund', saleId: S4.id, amountCents: 400, pin: mgrPin.pin });
  await prisma.counterPerson.update({ where: { id: mgrPin.personId as string }, data: { pinSetAt: new Date(Date.now() + 1000) } });
  const resetUse = await refund(SS3, { id: S4.id, amountCents: 400, approval: resetOk.body.approval });
  ok('use: an approver whose PIN was reset after the approval can no longer approve (403), nothing refunded', resetOk.status === 200 && resetUse.status === 403 && (await prisma.shopSaleRefund.count({ where: { saleId: S4.id } })) === 0, resetUse.body);
  await prisma.counterPerson.update({ where: { id: mgrPin.personId as string }, data: { pinSetAt: new Date(Date.now() - 60_000) } });

  // Part 4b (Cam 2026-12-08, "Front desk can void"): a counter-staff PIN voids a paid sale itself, saying why.
  const askV = { action: 'shop.void_cash', saleId: S4.id };
  const vAsk = await approve(SS3, { ...askV, pin: mgrPin.pin, reason: 'Rang up twice' });
  ok('staff PIN: a void asks for no manager\'s PIN (approve says none is needed, 409)', vAsk.status === 409, vAsk.body);
  const vNoWhy = await call(shopSalesPatch(as(SS3, '/api/operator/shop-sales', 'PATCH', { action: 'void_cash', id: S4.id })));
  ok('staff PIN: a void without a reason is refused (400), the sale stays paid', vNoWhy.status === 400 && (await prisma.shopSale.findUniqueOrThrow({ where: { id: S4.id } })).status === 'paid_cash', vNoWhy.body);
  const movesBefore = await prisma.moneyMove.count({ where: { saleId: S4.id } });
  const voided = await call(shopSalesPatch(as(SS3, '/api/operator/shop-sales', 'PATCH', { action: 'void_cash', id: S4.id, reason: 'Rang up twice' })));
  const vSale = await prisma.shopSale.findUniqueOrThrow({ where: { id: S4.id } });
  const vMove = await prisma.moneyMove.findFirst({ where: { saleId: S4.id, direction: 'out', note: 'voided' } });
  ok('staff PIN: the void is done (200) with no approval, who and why on the sale', voided.status === 200 && vSale.status === 'void' && vSale.voidReason === 'Rang up twice' && vSale.voidedBy === `counter:${proShared.personId}`, voided.body);
  ok('…the cash out is on the ledger once, from the Pro shop counter\'s drawer (the money path unchanged)', !!vMove && vMove.amountCents === vSale.totalCents && vMove.method === 'cash' && vMove.drawer === pro && (await prisma.moneyMove.count({ where: { saleId: S4.id } })) === movesBefore + 1);
  const otherDrawer = await sale(1, '');
  const vElsewhere = await call(shopSalesPatch(as(SS3, '/api/operator/shop-sales', 'PATCH', { action: 'void_cash', id: otherDrawer.id, reason: 'Wrong item' })));
  ok('staff PIN: a cash sale rung up at another register is not voided here (409)', vElsewhere.status === 409 && (await prisma.shopSale.findUniqueOrThrow({ where: { id: otherDrawer.id } })).status === 'paid_cash', vElsewhere.body);

  // Across courses.
  const BS = (await pin(devB, bShared.pin)).cookies;
  const crossAsk = await approve(BS, { action: 'shop.refund', saleId: S3.id, amountCents: 100, pin: bMgrPin.pin });
  ok('another course\'s tablet can\'t ask about this course\'s sale (404)', crossAsk.status === 404);
  const S5 = await sale(1);
  const aTok = await approve(SS3, { action: 'shop.refund', saleId: S5.id, amountCents: 500, pin: mgrPin.pin });
  const crossUse = await refund(BS, { id: S5.id, amountCents: 500, approval: aTok.body.approval });
  ok('…nor use this course\'s approval (refused, nothing refunded)', crossUse.status >= 400 && (await prisma.shopSaleRefund.count({ where: { saleId: S5.id } })) === 0);
  const noCounter = await approve(A.deskCookie, { action: 'shop.refund', saleId: S5.id, amountCents: 500, pin: mgrPin.pin });
  ok('an email login is never asked for (or given) an approval (403)', noCounter.status === 403);

  // Email logins work exactly as before.
  // Part 4b (Cam 2026-12-08, "Pick a counter's drawer"): at a course with counters an email login picks the counter's
  // register it is at (here the Pro shop's, already open) before taking or giving back cash.
  const pickRes = await call(drawerPost(as(A.deskCookie, '/api/operator/register-drawer', 'POST', { counterId: pro })));
  const drawerCk = setCookie(pickRes.res, 'gr_drawer');
  ok('email login: picks the Pro shop register', pickRes.status === 200 && !!drawerCk, pickRes.body);
  const deskAt = { ...A.deskCookie, gr_drawer: drawerCk ?? '' };
  const S6 = await sale(2, '');
  const deskRet = await refund(deskAt, { id: S6.id, lines: [{ lineId: S6.lines[0].id, quantity: 1 }] });
  ok('email login: a front desk return needs no approval (200)', deskRet.status === 200, deskRet.body);
  // Final review (2026-12-09; Build's choice, not yet seen by Cam): in counter mode an email login voids a cash sale
  // only from the drawer it has picked, the same rule as a counter.
  const S7 = await sale(1, '');
  const noPickVoid = await call(shopSalesPatch(as(A.deskCookie, '/api/operator/shop-sales', 'PATCH', { action: 'void_cash', id: S7.id })));
  ok('email login, no pick: a cash void is refused with "pick your counter" (409), the sale stays paid', noPickVoid.status === 409 && noPickVoid.body.error === DRAWER_NOT_PICKED && (await prisma.shopSale.findUniqueOrThrow({ where: { id: S7.id } })).status === 'paid_cash', noPickVoid.body);
  const otherVoid = await call(shopSalesPatch(as(deskAt, '/api/operator/shop-sales', 'PATCH', { action: 'void_cash', id: S7.id })));
  ok('email login at the Pro shop: a cash sale of another register is not voided here (409)', otherVoid.status === 409 && (await prisma.shopSale.findUniqueOrThrow({ where: { id: S7.id } })).status === 'paid_cash', otherVoid.body);
  const S7b = await sale(1);
  const deskVoid = await call(shopSalesPatch(as(deskAt, '/api/operator/shop-sales', 'PATCH', { action: 'void_cash', id: S7b.id })));
  ok('email login: a void of its picked drawer\'s sale needs no approval (200), the cash out of that drawer', deskVoid.status === 200 && (await prisma.moneyMove.count({ where: { saleId: S7b.id, direction: 'out', drawer: pro } })) === 1, deskVoid.body);
  const ownerSession = await sessionFor(A.ownerCookie);
  ok('…and the owner\'s email login is no counter session', !!ownerSession && !ownerSession.counter && ownerSession.permissions.length === ALL_KEYS.length);

  // ── Close for the day ──
  const SC = (await pin(devPro, proShared.pin)).cookies;
  const day = todayIn('UTC');
  const closed = await call(registerClosePost(as(SC, '/api/operator/register-close', 'POST', { day, openingFloatCents: 10000, countedCashCents: 12000, leaveInCents: 10000, note: 'Night', closes: 0 })));
  ok('Close for the day: the staff PIN closes out through the existing route (shop.close), as its counter:<id>', closed.status === 200 && (closed.body.close as { closedBy?: string })?.closedBy === `counter:${proShared.personId}`, closed.body);
  const lockRes = await call(lockPost(as(SC, '/api/counter/lock', 'POST', { reason: 'closed' })));
  ok('…then Lock this counter ends the session', lockRes.status === 200 && setCookie(lockRes.res, COUNTER_SESSION_COOKIE) === '' && (await sessionFor(SC)) === null);
  ok('…with a counter_locked event that says why', (await prisma.securityEvent.count({ where: { kind: 'counter_locked', detail: { contains: `locked after Close for the day, device ${proRow.id}` } } })) === 1);
  const padClosed = (await call(padGet(as({ [COUNTER_DEVICE_COOKIE]: devPro }, '/api/counter/pad')))).body;
  ok('…and the pad says Closed for today', padClosed.unlocked === false && padClosed.closedToday === true, padClosed);
  const padSnack = (await call(padGet(as({ [COUNTER_DEVICE_COOKIE]: devSnack }, '/api/counter/pad')))).body;
  ok('…a card-only counter\'s pad never reads the register (no Closed for today from it)', padSnack.closedToday === false);
  const padB = (await call(padGet(as({ [COUNTER_DEVICE_COOKIE]: devB }, '/api/counter/pad')))).body;
  ok('…nor does the other course\'s pad', padB.closedToday === false);
  const after = await pin(devPro, proShared.pin);
  ok('a PIN after the close-out is not asked to open again as the first PIN of the day', after.status === 200 && after.body.openRegister === false);
  const snackClose = await call(lockPost(as((await pin(devSnack, snackShared.pin)).cookies, '/api/counter/lock', 'POST', { reason: 'closed' })));
  ok('a card-only counter closes for the day by locking (200)', snackClose.status === 200);

  // ── no secret in any event or approval row ──
  const evs = await prisma.securityEvent.findMany({ where: { OR: [{ ip: { startsWith: `198.19.${RUN}.` } }, { detail: { contains: 'counter approval' } }] } });
  ok(`security events (${evs.length}) hold no PIN, device token or approval token`, evs.length > 10 && !evs.some(e => secrets.some(sec => sec && (e.detail.includes(sec) || e.email.includes(sec)))));
  const rows = await prisma.counterApproval.findMany({ where: { courseId: A.course.id } });
  ok('approval rows hold no PIN or token', rows.length > 3 && !rows.some(r => secrets.some(sec => JSON.stringify(r).includes(sec))));

  await cleanup();
  await prisma.$disconnect();
  console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });

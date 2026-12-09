// COUNTER-MODE part 2, against a database: counters, counter PINs and counter devices (lib/counter-pin,
// lib/counter-device). Pins: who may do what (owner adds and resets PINs, owner or manager pairs and removes
// devices), PINs unique per course and stored only as a keyed hash, the PIN pad's one answer for every PIN that
// doesn't open, lockout timing and escalation to removal, device life (90 days absolute, 14 days unused, removed at
// once), cross-course isolation (a device or PIN of course A never resolves at course B), and securityEvent rows
// written for every outcome with no PIN, hash or token in them.
// Needs a database. Run: npx tsx scripts/counter-db-test.ts
import { prisma } from '../src/lib/prisma';
import { setCounterModeForTests } from '../src/lib/counter-mode';
import { createCounter, archiveCounter, addCounterPerson, resetCounterPin, deactivateCounterPerson, enterCounterPin, hashPin, isWeakPin, PIN_WRONG, LOCK_MINUTES } from '../src/lib/counter-pin';
import { pairCounterDevice, validateCounterDevice, revokeCounterDevice, LAST_USED_EVERY_MS } from '../src/lib/counter-device';
import { actorNames, actorDisplay } from '../src/lib/actor';
import { ALL_KEYS, PRESETS } from '../src/lib/staff-permissions';
import type { PermissionKey } from '../src/lib/staff-permissions';

const TAG = 'counterdbtest';
const MIN = 60_000;
const DAY = 86_400_000;
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const secrets: string[] = [];   // every PIN, PIN hash and device token handed out, to look for in the events
const keysOf = (k: string) => PRESETS.find(p => p.key === k)!.keys as PermissionKey[];

let ipSeq = 0;
const RUN = Math.floor(Math.random() * 250) + 1;
const reqFrom = () => { ipSeq++; return new Request('https://greenreserve.test/', { headers: { 'x-real-ip': `198.18.${RUN}.${(ipSeq % 254) + 1}` } }); };

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const ids = courses.map(c => c.id);
  await prisma.counterDevice.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.counterPerson.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.counter.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.rateLimit.deleteMany({ where: { key: { contains: ':198.18.' } } });
}

async function seed(n: string) {
  const op = await prisma.courseOperator.create({ data: { name: `Owner ${n}`, email: `${TAG}-${n}@test.local`, password: 'x' } });
  const course = await prisma.course.create({ data: { name: `Counter ${n}`, slug: `${TAG}-${n}`, operatorId: op.id, address: '1 Test Dr', city: 'T', state: 'CA', zipCode: '90210', holes: 18, timezone: 'UTC', cancellationHours: 24 } });
  const mgr = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-mgr@test.local`, password: 'x', name: `Manager ${n}`, permissions: keysOf('manager'), permissionsSetAt: new Date() } });
  const desk = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-${n}-desk@test.local`, password: 'x', name: `Desk ${n}`, permissions: keysOf('front_desk'), permissionsSetAt: new Date() } });
  const base = { courseId: course.id, actorName: '' };
  return {
    course, op, mgr, desk,
    owner: { ...base, email: op.email, operatorId: op.id, staffId: null, isStaff: false, permissions: ALL_KEYS as PermissionKey[], actorId: op.id, actorLabel: op.email },
    manager: { ...base, email: mgr.email, operatorId: null, staffId: mgr.id, isStaff: true, permissions: keysOf('manager'), actorId: mgr.id, actorLabel: mgr.email },
    frontDesk: { ...base, email: desk.email, operatorId: null, staffId: desk.id, isStaff: true, permissions: keysOf('front_desk'), actorId: desk.id, actorLabel: desk.email },
  };
}

function must<T>(r: { ok: true } & T | { ok: false; status: number; error: string }, label: string): T {
  if (!r.ok) throw new Error(`${label}: ${r.status} ${r.error}`);
  return r as T;
}

async function main() {
  setCounterModeForTests(true); // counter mode switched on for this run (lib/counter-mode; off in production until part 4c)
  await cleanup();
  const started = new Date();
  const A = await seed('a');
  const B = await seed('b');
  let now = new Date('2027-03-01T15:00:00Z');

  // ── counters ──
  const pro = must(await createCounter(A.owner, { name: 'Pro shop', kind: 'pro_shop', takesCash: true, overnightCashCents: 20000, tabs: ['teesheet', 'shop', 'bogus' as never] }), 'pro');
  const snack = must(await createCounter(A.owner, { name: 'Snack bar', kind: 'snack_bar', takesCash: false, overnightCashCents: 999, tabs: ['shop'] }), 'snack');
  const bPro = must(await createCounter(B.owner, { name: 'Pro shop', kind: 'pro_shop' }), 'bpro');
  const proRow = await prisma.counter.findUnique({ where: { id: pro.counterId } });
  const snackRow = await prisma.counter.findUnique({ where: { id: snack.counterId } });
  ok('counter saved with its cash, overnight amount and only known tabs', proRow?.takesCash === true && proRow.overnightCashCents === 20000 && JSON.stringify(proRow.tabs) === '["teesheet","shop"]', proRow);
  ok('a card-only counter keeps no overnight cash', snackRow?.takesCash === false && snackRow.overnightCashCents === 0);
  ok('a manager cannot add a counter (owner only)', !(await createCounter(A.manager, { name: 'X' })).ok);

  // ── people and PINs ──
  const desk403 = await addCounterPerson(null, A.frontDesk, { kind: 'person', name: 'Sam' });
  const mgr403 = await addCounterPerson(null, A.manager, { kind: 'person', name: 'Sam' });
  ok('only the owner adds counter staff (front desk and manager refused)', !desk403.ok && desk403.status === 403 && !mgr403.ok && mgr403.status === 403);
  const shared = must(await addCounterPerson(null, A.owner, { kind: 'shared', counterId: pro.counterId }), 'shared');
  const sam = must(await addCounterPerson(null, A.owner, { kind: 'person', name: '  Sam   Lee ' }), 'sam');
  const snackOnly = must(await addCounterPerson(null, A.owner, { kind: 'person', name: 'Jo', counterId: snack.counterId }), 'jo');
  const mgrPin = must(await addCounterPerson(null, A.owner, { kind: 'person', staffId: A.mgr.id }), 'mgrpin');
  const ownerPin = must(await addCounterPerson(null, A.owner, { kind: 'person', operatorId: A.op.id }), 'ownerpin');
  const bShared = must(await addCounterPerson(null, B.owner, { kind: 'shared', counterId: bPro.counterId }), 'bshared');
  const pins = [shared.pin, sam.pin, snackOnly.pin, mgrPin.pin, ownerPin.pin, bShared.pin];
  secrets.push(...pins);
  ok('every assigned PIN is 6 digits and not weak', pins.every(p => /^\d{6}$/.test(p) && !isWeakPin(p)), pins);
  const people = await prisma.counterPerson.findMany({ where: { courseId: A.course.id } });
  secrets.push(...people.map(p => p.pinHash!).filter(Boolean));
  ok('stored: a keyed hash, never the PIN', people.every(p => p.pinHash && p.pinHash.length === 64 && !pins.some(pin => JSON.stringify(p).includes(pin))));
  ok('the shared PIN takes the counter\'s name; names are tidied; a linked login takes its name', people.find(p => p.id === shared.personId)?.name === 'Pro shop' && people.find(p => p.id === sam.personId)?.name === 'Sam Lee' && people.find(p => p.id === mgrPin.personId)?.name === 'Manager a');
  ok('who set the PIN is recorded (the owner\'s label)', people.every(p => p.pinSetBy === A.op.email));
  const dupShared = await addCounterPerson(null, A.owner, { kind: 'shared', counterId: pro.counterId });
  const dupMgr = await addCounterPerson(null, A.owner, { kind: 'person', staffId: A.mgr.id });
  ok('a second shared PIN for one counter, or a second PIN for one login, is refused (reset instead)', !dupShared.ok && dupShared.status === 409 && !dupMgr.ok && dupMgr.status === 409);
  const otherCourseCounter = await addCounterPerson(null, A.owner, { kind: 'shared', counterId: bPro.counterId });
  const otherCourseStaff = await addCounterPerson(null, A.owner, { kind: 'person', staffId: B.mgr.id });
  const otherOwner = await addCounterPerson(null, A.owner, { kind: 'person', operatorId: B.op.id });
  ok('course A\'s owner cannot use course B\'s counter, staff or owner', !otherCourseCounter.ok && !otherCourseStaff.ok && !otherOwner.ok);

  const snack2 = must(await createCounter(A.owner, { name: 'Halfway', kind: 'other' }), 'halfway');
  const twoAtOnce = await Promise.all([1, 2, 3].map(() => addCounterPerson(null, A.owner, { kind: 'shared', counterId: snack2.counterId })));
  ok('three shared PINs for one counter at the same moment: exactly one lands', twoAtOnce.filter(r => r.ok).length === 1 && twoAtOnce.filter(r => !r.ok && r.status === 409).length === 2, twoAtOnce.map(r => r.ok || r.status));
  for (const r of twoAtOnce) if (r.ok) secrets.push(r.pin);

  // uniqueness among live PINs
  let dupErr = '';
  try { await prisma.counterPerson.create({ data: { courseId: A.course.id, name: 'Clash', pinHash: hashPin(A.course.id, sam.pin) } }); } catch (e) { dupErr = (e as { code?: string }).code ?? 'other'; }
  ok('the database refuses a second live row with the same PIN at one course', dupErr === 'P2002', dupErr);
  const many: string[] = [];
  for (let i = 0; i < 60; i++) many.push(must(await addCounterPerson(null, A.owner, { kind: 'person', name: `Bulk ${i}` }), 'bulk').pin);
  secrets.push(...many);
  const allLive = [...pins.slice(0, 5), ...many];
  ok('65 PINs at one course are all different', new Set(allLive).size === allLive.length);
  const parallel = await Promise.all(Array.from({ length: 12 }, (_, i) => addCounterPerson(null, A.owner, { kind: 'person', name: `Par ${i}` })));
  ok('12 PINs assigned at the same moment all land, all different', parallel.every(r => r.ok) && new Set(parallel.map(r => r.ok ? r.pin : '')).size === 12);
  for (const r of parallel) if (r.ok) secrets.push(r.pin);

  // ── devices ──
  ok('front desk cannot pair a device', (await pairCounterDevice(null, A.frontDesk, { counterId: pro.counterId }, now)).ok === false);
  const mgrPair = await pairCounterDevice(null, A.manager, { counterId: pro.counterId }, now);
  ok('a manager cannot pair a device (Cam 2026-12-07: owner only)', !mgrPair.ok && mgrPair.status === 403);
  const dPro = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId, name: 'Front tablet' }, now), 'dpro');
  const dSnack = must(await pairCounterDevice(null, A.owner, { counterId: snack.counterId }, now), 'dsnack');
  const dB = must(await pairCounterDevice(null, B.owner, { counterId: bPro.counterId }, now), 'db');
  secrets.push(dPro.token, dSnack.token, dB.token);
  ok('the owner pairs devices', !!dPro.deviceId && !!dSnack.deviceId);
  ok('no device was made by the refused tries', (await prisma.counterDevice.count({ where: { courseId: A.course.id, registeredStaff: true } })) === 0);
  const cross = await pairCounterDevice(null, A.owner, { counterId: bPro.counterId }, now);
  ok('course A cannot pair a device to course B\'s counter', !cross.ok && cross.status === 404);
  const devRow = await prisma.counterDevice.findUnique({ where: { id: dPro.deviceId } });
  ok('only the token\'s hash is stored; who paired it is recorded', !!devRow && devRow.tokenHash !== dPro.token && !JSON.stringify(devRow).includes(dPro.token) && devRow.registeredBy === A.op.email && devRow.registeredStaff === false);
  ok('expires 90 days after pairing', devRow!.expiresAt.getTime() === now.getTime() + 90 * DAY);
  ok('a wrong token is nothing', (await validateCounterDevice('nope', now)) === null && (await validateCounterDevice('', now)) === null);
  ok('the right token is the device', (await validateCounterDevice(dPro.token, now))?.id === dPro.deviceId);
  ok('…but not when asked for at course B', (await validateCounterDevice(dPro.token, now, { courseId: B.course.id })) === null);
  let enforced = '';
  try { await prisma.counterDevice.create({ data: { courseId: A.course.id, counterId: bPro.counterId, tokenHash: 'x'.repeat(64), registeredById: 'x', registeredBy: 'x', expiresAt: now } }); } catch (e) { enforced = (e as { code?: string }).code ?? 'other'; }
  ok('the database refuses a device pointing at another course\'s counter (composite key)', enforced === 'P2003', enforced);

  // ── the PIN pad ──
  // A fresh test address per PIN (198.18.0.0/15, the benchmarking range): securityEvent records 'rate_limited' once per
  // 10 minutes per address, so a fixed one (or none) would hide this run's events on a rerun.
  const pad = (token: string, pin: string, at = now) => enterCounterPin(reqFrom(), token, pin, at);
  const r1 = await pad(dPro.token, shared.pin);
  ok('the shared PIN opens its own counter, as counter:<id>', r1.ok && r1.actor.actorLabel === `counter:${shared.personId}` && r1.actor.kind === 'shared' && r1.actor.login === null && r1.actor.courseId === A.course.id && r1.actor.counterId === pro.counterId, r1);
  const r2 = await pad(dSnack.token, shared.pin);
  ok('the pro shop\'s shared PIN does not open the snack bar (same answer as a wrong PIN)', !r2.ok && r2.reason === 'wrong' && r2.error === PIN_WRONG, r2);
  const r3 = await pad(dSnack.token, sam.pin);
  ok('a person\'s own PIN with no counter opens any counter', r3.ok && r3.actor.actorName === 'Sam Lee' && r3.actor.kind === 'person');
  const r4 = await pad(dPro.token, snackOnly.pin);
  ok('a person tied to the snack bar is refused at the pro shop, as a wrong PIN', !r4.ok && r4.reason === 'wrong');
  const r5 = await pad(dPro.token, mgrPin.pin);
  ok('a manager\'s PIN carries their login (opens what their login can)', r5.ok && r5.actor.login?.type === 'staff' && r5.actor.login.id === A.mgr.id && r5.actor.actorName === 'Manager a');
  const r6 = await pad(dPro.token, ownerPin.pin);
  ok('the owner\'s PIN carries the owner', r6.ok && r6.actor.login?.type === 'owner' && r6.actor.login.id === A.op.id);
  ok('actorNames resolves counter labels on their own course', actorDisplay(await actorNames(A.course.id, [`counter:${sam.personId}`, A.mgr.email]), `counter:${sam.personId}`) === 'Sam Lee');
  ok('…and not on another course', (await actorNames(B.course.id, [`counter:${sam.personId}`])).size === 0);
  await prisma.courseStaff.update({ where: { id: A.mgr.id }, data: { disabledAt: now } });
  const r7 = await pad(dPro.token, mgrPin.pin);
  ok('a disabled manager\'s PIN stops at once, as a wrong PIN', !r7.ok && r7.reason === 'wrong');
  await prisma.courseStaff.update({ where: { id: A.mgr.id }, data: { disabledAt: null } });
  await pad(dPro.token, shared.pin);

  // cross-course
  const x1 = await pad(dB.token, shared.pin);
  const x2 = await pad(dPro.token, bShared.pin);
  ok('course A\'s PIN on course B\'s device, and B\'s on A\'s, never open', !x1.ok && x1.reason === 'wrong' && !x2.ok && x2.reason === 'wrong');
  await pad(dB.token, bShared.pin); await pad(dPro.token, shared.pin);

  // reset and remove; a removed login's PIN can be given again (same row, new PIN)
  const reset = must(await resetCounterPin(null, A.owner, sam.personId, now), 'reset');
  secrets.push(reset.pin);
  ok('a manager cannot reset a PIN', !(await resetCounterPin(null, A.manager, sam.personId, now)).ok);
  ok('B\'s owner cannot reset A\'s PIN', !(await resetCounterPin(null, B.owner, sam.personId, now)).ok);
  const old = await pad(dPro.token, sam.pin);
  const fresh = await pad(dPro.token, reset.pin);
  ok('after a reset the old PIN stops and the new one works', !old.ok && fresh.ok && fresh.actor.personId === sam.personId && reset.pin !== sam.pin);
  must(await deactivateCounterPerson(null, A.owner, snackOnly.personId, now), 'deact');
  const gone = await pad(dSnack.token, snackOnly.pin);
  const goneRow = await prisma.counterPerson.findUnique({ where: { id: snackOnly.personId } });
  ok('a removed PIN stops; the row stays for history with no hash', !gone.ok && goneRow?.active === false && goneRow.pinHash === null);
  must(await deactivateCounterPerson(null, A.owner, mgrPin.personId, now), 'deact mgr');
  const resetGone = await resetCounterPin(null, A.owner, mgrPin.personId, now);
  const again = must(await addCounterPerson(null, A.owner, { kind: 'person', staffId: A.mgr.id }), 'again');
  secrets.push(again.pin);
  const againUse = await pad(dPro.token, again.pin);
  const oldMgr = await pad(dSnack.token, mgrPin.pin);
  ok('removed, a manager\'s PIN is given again with Add: same row (same counter:<id>), new PIN that works, old one dead', !resetGone.ok && again.personId === mgrPin.personId && again.pin !== mgrPin.pin && againUse.ok && againUse.actor.login?.type === 'staff' && !oldMgr.ok, { resetGone, againUse });
  ok('…and while it is live, a second Add is still refused', (await addCounterPerson(null, A.owner, { kind: 'person', staffId: A.mgr.id })).ok === false);
  must(await deactivateCounterPerson(null, A.owner, ownerPin.personId, now), 'deact owner');
  const ownerAgain = must(await addCounterPerson(null, A.owner, { kind: 'person', operatorId: A.op.id }), 'owner again');
  secrets.push(ownerAgain.pin);
  ok('the owner\'s removed PIN is given again the same way', ownerAgain.personId === ownerPin.personId);

  // ── lockout ──
  const fresh2 = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId }, now), 'lockdev');
  secrets.push(fresh2.token);
  const wrongPin = (() => { for (;;) { const p = String(100000 + Math.floor(Math.random() * 899999)); if (!allLive.includes(p) && !pins.includes(p) && p !== reset.pin && !isWeakPin(p)) return p; } })();
  const tries: unknown[] = [];
  for (let i = 0; i < 4; i++) tries.push(await pad(fresh2.token, wrongPin));
  ok('four wrong: still wrong, tries count down 4…1', tries.every((t, i) => (t as { reason: string }).reason === 'wrong' && (t as { triesLeft: number }).triesLeft === 4 - i), tries);
  const fifth = await pad(fresh2.token, wrongPin);
  ok('the fifth wrong locks the pad for 15 minutes', !fifth.ok && fifth.reason === 'locked' && fifth.until.getTime() === now.getTime() + 15 * MIN, fifth);
  const duringLock = await pad(fresh2.token, shared.pin, new Date(now.getTime() + 14 * MIN));
  ok('while locked even the right PIN is refused (never compared)', !duringLock.ok && duringLock.reason === 'locked');
  const afterLock = await pad(fresh2.token, shared.pin, new Date(now.getTime() + 15 * MIN));
  ok('at 15 minutes the right PIN opens again', afterLock.ok);
  ok('a right PIN clears nothing: the five wrong ones still count', (await prisma.counterPinMiss.count({ where: { deviceId: fresh2.deviceId } })) === 5);

  // escalation to removal, with a right PIN after every lock
  let t = new Date(now.getTime() + 20 * MIN);
  const seen: number[] = [];
  let last: Awaited<ReturnType<typeof pad>> | null = null;
  for (let lock = 1; lock < LOCK_MINUTES.length; lock++) {   // the first lock (15 min, 5 wrong) is above
    for (let i = 0; i < 5; i++) last = await pad(fresh2.token, wrongPin, t);
    if (last && !last.ok && last.reason === 'locked') { seen.push((last.until.getTime() - t.getTime()) / MIN); t = last.until; }
    const right = await pad(fresh2.token, shared.pin, t);
    if (!right.ok) seen.push(-1);
  }
  ok('with a right PIN after every lock, the next locks still escalate 30, 60, 120, 240 minutes (10, 15, 20, 25 wrong)', JSON.stringify(seen) === '[30,60,120,240]', seen);
  for (let i = 0; i < 5; i++) last = await pad(fresh2.token, wrongPin, t);
  const removed = await prisma.counterDevice.findUnique({ where: { id: fresh2.deviceId } });
  ok('the 30th wrong PIN in 24 hours removes the device', !!last && !last.ok && last.reason === 'device' && !!removed?.revokedAt && removed.revokedReason === 'pin_guessing', { last, removed });
  ok('…and then not even the right PIN opens it', (await pad(fresh2.token, shared.pin, t)).ok === false);

  // an insider interleaving 4 guesses with their own right PIN (the review's probe): locked at 5, removed at 30
  const ins = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId }, now), 'insider');
  secrets.push(ins.token);
  let ti = new Date(now.getTime());
  let compared = 0, lockedAt = -1, insiderLast: Awaited<ReturnType<typeof pad>> | null = null;
  for (let cyc = 0; cyc < 50; cyc++) {
    for (let i = 0; i < 4; i++) {
      let g = 200000 + cyc * 4 + i;
      while (secrets.includes(String(g))) g += 1000;
      const r = await pad(ins.token, String(g), ti);
      insiderLast = r;
      if (!r.ok && r.reason === 'wrong') compared++;
      if (!r.ok && r.reason === 'locked') { if (lockedAt < 0) lockedAt = compared + 1; ti = new Date(r.until.getTime()); }
      if (!r.ok && r.reason === 'device') break;
    }
    if (insiderLast && !insiderLast.ok && insiderLast.reason === 'device') break;
    await pad(ins.token, sam.pin.length ? reset.pin : '', ti);
  }
  const insRow = await prisma.counterDevice.findUnique({ where: { id: ins.deviceId } });
  ok('interleaving right PINs: locked at the 5th wrong, device removed by the 30th, at most 25 wrong ones answered', lockedAt === 5 && !!insRow?.revokedAt && compared <= 25, { lockedAt, compared, revoked: insRow?.revokedAt });

  // the rolling window: wrong PINs older than 24 hours stop counting
  const roll = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId }, now), 'roll');
  secrets.push(roll.token);
  for (let i = 0; i < 4; i++) await pad(roll.token, wrongPin, now);
  const nextDay = new Date(now.getTime() + DAY + MIN);
  await pad(roll.token, shared.pin, new Date(now.getTime() + 12 * DAY / 24)); // keep it in use
  const fifthNextDay = await pad(roll.token, wrongPin, nextDay);
  ok('four wrong yesterday and one today is not a lock (rolling 24 hours)', !fifthNextDay.ok && fifthNextDay.reason === 'wrong' && fifthNextDay.triesLeft === 4, fifthNextDay);
  ok('…and the old rows are deleted as new ones are written', (await prisma.counterPinMiss.count({ where: { deviceId: roll.deviceId } })) === 1);

  // the life cap: 150 wrong over a pairing removes it even under the daily cap
  const lifeCap = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId }, now), 'lifecap');
  secrets.push(lifeCap.token);
  await prisma.counterDevice.update({ where: { id: lifeCap.deviceId }, data: { pinWrongTotal: 149 } });
  const lastLife = await pad(lifeCap.token, wrongPin, now);
  ok('the 150th wrong PIN of a pairing removes the device', !lastLife.ok && lastLife.reason === 'device' && !!(await prisma.counterDevice.findUnique({ where: { id: lifeCap.deviceId } }))?.revokedAt);

  // nothing stuck: a lock is worked out from the wrong PINs, and a removal due but not written is written next time
  const stuck = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId }, now), 'stuck');
  secrets.push(stuck.token);
  await prisma.counterPinMiss.createMany({ data: Array.from({ length: 5 }, (_, i) => ({ deviceId: stuck.deviceId, at: new Date(now.getTime() - (5 - i) * 1000) })) });
  const sLocked = await pad(stuck.token, shared.pin, now);
  const sOpen = await pad(stuck.token, shared.pin, new Date(now.getTime() + 15 * MIN));
  ok('five wrong rows with no lock written: locked for 15 minutes from the last, then open (never locked for good)', !sLocked.ok && sLocked.reason === 'locked' && sOpen.ok, { sLocked, sOpen });
  // a try is counted BEFORE it is compared: a request that dies during the compare stays counted
  const cpDelegate = prisma.counterPerson as unknown as { findUnique: (...a: unknown[]) => Promise<unknown> };
  const origFind = cpDelegate.findUnique;
  const dieDev = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId }, now), 'die');
  secrets.push(dieDev.token);
  let died = '';
  cpDelegate.findUnique = async () => { throw new Error('request died during the compare'); };
  try { await pad(dieDev.token, shared.pin, now); } catch (e) { died = (e as Error).message; } finally { cpDelegate.findUnique = origFind; }
  const dieRow = await prisma.counterDevice.findUnique({ where: { id: dieDev.deviceId } });
  ok('enterCounterPin dying during the compare (even with a right PIN) leaves the try counted as wrong', died === 'request died during the compare' && (await prisma.counterPinMiss.count({ where: { deviceId: dieDev.deviceId } })) === 1 && dieRow?.pinWrongTotal === 1, { died, total: dieRow?.pinWrongTotal });
  // a compare slower than Prisma's 5-second transaction timeout: no transaction is open around it, the try counts
  cpDelegate.findUnique = async (...a: unknown[]) => { await new Promise(r => setTimeout(r, 6000)); return origFind.apply(prisma.counterPerson, a); };
  let slow: Awaited<ReturnType<typeof pad>> | null = null;
  let slowErr = '';
  try { slow = await pad(dieDev.token, wrongPin, now); } catch (e) { slowErr = (e as Error).message; } finally { cpDelegate.findUnique = origFind; }
  ok('a 6-second compare still answers wrong and the try is counted (no transaction timeout around the compare)', !slowErr && !!slow && !slow.ok && slow.reason === 'wrong' && (await prisma.counterPinMiss.count({ where: { deviceId: dieDev.deviceId } })) === 2, { slow, slowErr });
  // a right PIN takes back only its own try
  const rightBack = await pad(dieDev.token, shared.pin, now);
  ok('a right PIN deletes only its own miss row (the 2 wrong ones stay)', rightBack.ok && (await prisma.counterPinMiss.count({ where: { deviceId: dieDev.deviceId } })) === 2 && (await prisma.counterDevice.findUnique({ where: { id: dieDev.deviceId } }))?.pinWrongTotal === 2);
  // busy: while another PIN holds the device's lock, the answer is locked at once and nothing is counted
  let busyPad: Awaited<ReturnType<typeof pad>> | null = null;
  let busyMs = -1;
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`counter-pad:${dieDev.deviceId}`}))`;
    const t0 = Date.now();
    busyPad = await pad(dieDev.token, shared.pin, now);
    busyMs = Date.now() - t0;
  }, { timeout: 20_000 });
  const busyRes = busyPad as Awaited<ReturnType<typeof pad>> | null;
  ok('a busy device lock answers locked at once (no waiting) and counts nothing', !!busyRes && !busyRes.ok && busyRes.reason === 'locked' && busyMs < 1500 && (await prisma.counterPinMiss.count({ where: { deviceId: dieDev.deviceId } })) === 2, { busyRes, busyMs });
  const due = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId }, now), 'due');
  secrets.push(due.token);
  await prisma.counterPinMiss.createMany({ data: Array.from({ length: 30 }, (_, i) => ({ deviceId: due.deviceId, at: new Date(now.getTime() - (30 - i) * 60_000) })) });
  const dueTry = await pad(due.token, shared.pin, now);
  ok('30 wrong rows with the device not yet removed: the next try removes it and compares nothing', !dueTry.ok && dueTry.reason === 'device' && (await prisma.counterDevice.findUnique({ where: { id: due.deviceId } }))?.revokedReason === 'pin_guessing');

  // parallel guesses cannot pass a lock
  const par = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId }, now), 'pardev');
  secrets.push(par.token);
  const burst = await Promise.all(Array.from({ length: 15 }, () => pad(par.token, wrongPin)));
  const wrongs = burst.filter(b => !b.ok && b.reason === 'wrong').length;
  const parMisses = await prisma.counterPinMiss.count({ where: { deviceId: par.deviceId } });
  ok('15 guesses at once: at most 5 counted and compared, at most 4 answered wrong, the rest locked (or busy)', parMisses >= 1 && parMisses <= 5 && wrongs === Math.min(parMisses, 4) && burst.every(b => !b.ok && (b.reason === 'wrong' || b.reason === 'locked')), { wrongs, parMisses });

  // ── device life ──
  const life = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId }, now), 'life');
  secrets.push(life.token);
  const later = new Date(now.getTime() + LAST_USED_EVERY_MS + 1000);
  await validateCounterDevice(life.token, new Date(now.getTime() + 1000));
  ok('a use inside 10 minutes does not write lastUsedAt', (await prisma.counterDevice.findUnique({ where: { id: life.deviceId } }))!.lastUsedAt.getTime() === now.getTime());
  await validateCounterDevice(life.token, later);
  ok('a use after that moves lastUsedAt', (await prisma.counterDevice.findUnique({ where: { id: life.deviceId } }))!.lastUsedAt.getTime() === later.getTime());
  ok('13 days after its last use it still works', (await validateCounterDevice(life.token, new Date(later.getTime() + 13 * DAY))) !== null);
  const idle = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId }, now), 'idle');
  secrets.push(idle.token);
  ok('14 days unused, it is dead', (await validateCounterDevice(idle.token, new Date(now.getTime() + 14 * DAY))) === null);
  const busy = must(await pairCounterDevice(null, A.owner, { counterId: pro.counterId }, now), 'busy');
  secrets.push(busy.token);
  let alive = true;
  for (let d = 10; d < 90; d += 10) alive = alive && (await validateCounterDevice(busy.token, new Date(now.getTime() + d * DAY))) !== null;
  ok('used every 10 days it works up to day 89…', alive && (await validateCounterDevice(busy.token, new Date(now.getTime() + 89 * DAY))) !== null);
  ok('…and is dead at 90 days (absolute)', (await validateCounterDevice(busy.token, new Date(now.getTime() + 90 * DAY))) === null);
  const expiredPin = await pad(busy.token, shared.pin, new Date(now.getTime() + 90 * DAY));
  ok('a PIN on an expired device answers "device", nothing compared', !expiredPin.ok && expiredPin.reason === 'device');

  // revoke
  ok('front desk cannot remove a device', !(await revokeCounterDevice(null, A.frontDesk, life.deviceId, now)).ok);
  const bRevoke = await revokeCounterDevice(null, B.owner, life.deviceId, now);
  ok('course B\'s owner cannot remove course A\'s device', !bRevoke.ok && bRevoke.status === 404);
  ok('the device still works', (await validateCounterDevice(life.token, later)) !== null);
  const mgrRevoke = await revokeCounterDevice(null, A.manager, life.deviceId, later);
  ok('a manager cannot remove a device', !mgrRevoke.ok && mgrRevoke.status === 403 && (await validateCounterDevice(life.token, later)) !== null);
  must(await revokeCounterDevice(null, A.owner, life.deviceId, later), 'revoke');
  ok('removed by the owner, it stops at once', (await validateCounterDevice(life.token, later)) === null && !(await pad(life.token, shared.pin, later)).ok);
  const revRow = await prisma.counterDevice.findUnique({ where: { id: life.deviceId } });
  ok('who removed it is recorded', revRow?.revokedBy === A.op.email && revRow.revokedReason === 'removed');

  // archive
  const arch = must(await pairCounterDevice(null, A.owner, { counterId: snack.counterId }, now), 'arch');
  const snackShared = must(await addCounterPerson(null, A.owner, { kind: 'shared', counterId: snack.counterId }), 'snackshared');
  secrets.push(arch.token, snackShared.pin);
  ok('a manager cannot archive a counter', !(await archiveCounter(null, A.manager, snack.counterId, now)).ok);
  must(await archiveCounter(null, A.owner, snack.counterId, now), 'archive');
  ok('archiving a counter stops its devices and its shared PIN', (await validateCounterDevice(arch.token, now)) === null && (await prisma.counterPerson.findUnique({ where: { id: snackShared.personId } }))?.pinHash === null);
  ok('no device can be paired to an archived counter', !(await pairCounterDevice(null, A.owner, { counterId: snack.counterId }, now)).ok);

  // ── security events ──
  const ids = [A.course.id, B.course.id];
  const devIds = (await prisma.counterDevice.findMany({ where: { courseId: { in: ids } }, select: { id: true } })).map(d => d.id);
  const personIds = (await prisma.counterPerson.findMany({ where: { courseId: { in: ids } }, select: { id: true } })).map(p => p.id);
  const events = await prisma.securityEvent.findMany({ where: { createdAt: { gte: started }, surface: 'course', detail: { startsWith: 'counter' } } });
  const mine = events.filter(e => devIds.some(d => e.detail.includes(d)) || personIds.some(p => e.detail.includes(p) || e.accountId === p) || e.detail.includes(snack.counterId) || e.detail.includes('not paired'));
  const kinds = new Set(mine.map(e => e.kind));
  ok('events written for right PIN, wrong PIN, lock, tries while locked, pairing and removal', ['signin_ok', 'signin_failed', 'locked_out', 'rate_limited', 'new_device', 'access_changed'].every(k => kinds.has(k)), [...kinds]);
  ok('the removal for guessing is on record', mine.some(e => e.kind === 'locked_out' && e.detail.includes('removed for wrong PINs: 30 in 24 hours')));
  ok('a right PIN names the person (accountId), never the PIN', mine.some(e => e.kind === 'signin_ok' && e.accountId === shared.personId));
  const leaked = mine.filter(e => secrets.some(s => s && (e.detail.includes(s) || e.email.includes(s) || e.userAgent.includes(s) || (e.accountId ?? '').includes(s))));
  ok(`no event (${mine.length}) holds a PIN, a PIN hash or a device token`, mine.length > 20 && leaked.length === 0, leaked.slice(0, 3));
  await prisma.securityEvent.deleteMany({ where: { id: { in: mine.map(e => e.id) } } });
}

main()
  .catch(e => { console.error(e); failed++; })
  .finally(async () => {
    await cleanup().catch(e => { console.error('cleanup', e); failed++; });
    await prisma.$disconnect();
    console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
    process.exit(failed ? 1 : 0);
  });

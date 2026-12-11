// COUNTER-MODE part 4c (SETUP-COUNTERS-FORMS: "whoever flips countersBuilt must first re-derive or clear those
// stamps"), against a database, through the real Team → Counters and pairing routes:
//   - counter mode OFF: a course that answered steps 4-6 early reads as before (the two counter rows Answered, not
//     Ready and not Blocking; it can go live on everything else);
//   - counter mode ON, the same course (answer stamps set, no counters, no PINs, no tablets): steps 4-6 are To do,
//     "Counters and PINs set" and "Every counter's device is ready" are Blocking, it cannot go live;
//   - counters made: still Blocking until EVERY live counter has a PIN and a working tablet; a PIN tied to a staff
//     login that is off doesn't count, a removed tablet doesn't, one unused for 14 days doesn't;
//   - every counter with a PIN and a tablet: both Ready, steps 4-6 Done, the course can go live; archiving a counter
//     with neither leaves it Ready.
// Run: npx tsx scripts/counter-setup-golive-db-test.ts   (needs DATABASE_URL — a local Postgres, never prod)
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
import { setCounterModeForTests, counterModeOn, COUNTERS_BUILT } from '../src/lib/counter-mode';
import { setupAnswers } from '../src/lib/setup-answers';
import { signToken } from '../src/lib/auth';
import { setupFacts } from '../src/lib/course-golive';
import { stepRows, COUNTER_ANSWERED, COUNTER_SET_UP } from '../src/app/admin/setup-v2';
import { POST as countersPost } from '../src/app/api/operator/counters/route';
import { POST as pairPost } from '../src/app/api/counter/pair/route';

const TAG = 'ctrsetupgolive';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const RUN = Math.floor(Math.random() * 200) + 1;
let ipN = 0;
const as = (cookies: Record<string, string>, url: string, method = 'GET', body?: unknown) => {
  jar = Object.fromEntries(Object.entries(cookies).filter(([, v]) => v));
  const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  return new NextRequest(`http://localhost${url}`, {
    method, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.18.${RUN}.${(ipN++ % 240) + 1}`, 'user-agent': 'test-browser', ...(cookie ? { cookie } : {}) },
  });
};
const call = async (res: Promise<Response | undefined> | Response) => { const r = (await res)!; const text = await r.text(); let body: Record<string, unknown> = {}; try { body = JSON.parse(text); } catch { /* none */ } return { status: r.status, body }; };

async function cleanup() {
  const courses = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.securityEvent.deleteMany({ where: { ip: { startsWith: `198.18.${RUN}.` } } });
  await prisma.rateLimit.deleteMany({ where: { key: { contains: `198.18.${RUN}.` } } });
  await prisma.counterDevice.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counterPerson.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.counter.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseSetup.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  await cleanup();
  setCounterModeForTests(false);
  const op = await prisma.courseOperator.create({ data: { name: 'Owner', email: `${TAG}@t.local`, password: 'x', emailVerified: true, onboardingStep: 3 } });
  const course = await prisma.course.create({ data: { name: 'Setup GC', slug: `${TAG}-a`, operatorId: op.id, address: '1 Main', city: 'X', state: 'NJ', zipCode: '07001', holes: 18, timezone: 'UTC', logoUrl: 'https://x/logo.png' } });
  await prisma.teeTimeSchedule.create({ data: { courseId: course.id, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '07:00', endTime: '17:00', intervalMinutes: 10, holes: 18, greenFeeWeekdayCents: 5000, greenFeeWeekendCents: 6000 } });
  const T = new Date(Date.now() - 3 * 86400_000);
  // The owner answered every page early, steps 4-6 included: the stamps are set, nothing real exists.
  await prisma.courseSetup.create({ data: { courseId: course.id, basicsDoneAt: T, ratesDoneAt: T, cancelDoneAt: T, lookDoneAt: T, extrasDoneAt: T, countersDoneAt: T, tabsDoneAt: T, pinsDoneAt: T, devicesDoneAt: T, pinsJustMe: true } });
  const owner = { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: 0 }) };
  const facts = async () => (await setupFacts(course.id, { agreementsSigned: true, stripeActive: true }))!.progress!;
  const row = (p: Awaited<ReturnType<typeof facts>>, k: string) => p.goLive.find(r => r.key === k)!;
  const step = (p: Awaited<ReturnType<typeof facts>>, k: string) => p.steps.find(s => s.key === k)!.state;

  // ── Off: as before ──
  const off = await facts();
  ok('off: the counter rows read Answered (not Ready, not Blocking)', row(off, 'counters').line === 'Answered' && row(off, 'devices').line === 'Answered' && !row(off, 'counters').ready, off.goLive);
  ok('off: nothing blocks; the course may go live', off.canGoLive === true, off.goLive.filter(r => r.line === 'Blocking'));
  ok('off: steps 4-6 are Done (answered) and admin says "Answered"', step(off, 'counters') === 'done' && stepRows({ live: false, progress: off }, 'Owner').find(r => r.key === 'pins')!.note === COUNTER_ANSWERED);

  // ── On: the answer stamps no longer count ──
  setCounterModeForTests(true);
  const on0 = await facts();
  ok('on, answered early with no counters/PINs/tablets: "Counters and PINs set" Blocking', row(on0, 'counters').line === 'Blocking' && !row(on0, 'counters').ready, row(on0, 'counters'));
  ok('on: "Every counter’s device is ready" Blocking', row(on0, 'devices').line === 'Blocking', row(on0, 'devices'));
  ok('on: not Ready to go live', on0.canGoLive === false);
  ok('on: steps 4-6 are To do, not Done', ['counters', 'pins', 'devices'].every(k => step(on0, k) === 'todo'), on0.steps.map(s => [s.key, s.state]));
  // COUNTER-ON (2026-12-11): admin's setup answers read the same real rows, not the answer stamps.
  const firstWord = async () => { const a = (await setupAnswers(course.id))!; return (['counters', 'tabs', 'pins', 'devices'] as const).map(k => a.sections[k][0].v); };
  const ans0 = await firstWord();
  ok('on: admin\'s setup answers say steps 4-6 are Not finished (answer stamps ignored)', ans0.every(v => v === 'Not finished'), ans0);
  ok('on: the stamps in the database are untouched (re-derived, not rewritten)', (await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: course.id } })).pinsDoneAt?.getTime() === T.getTime());

  const add = async (body: Record<string, unknown>) => (await call(countersPost(as(owner, '/api/operator/counters', 'POST', body)))).body;
  const pro = (await add({ action: 'add_counter', name: 'Pro shop', tabs: ['teesheet', 'shop'], takesCash: true })).counterId as string;
  const cafe = (await add({ action: 'add_counter', name: 'Cafe', tabs: ['shop'], takesCash: false })).counterId as string;
  ok('two counters made on Team → Counters', !!pro && !!cafe);
  const on1 = await facts();
  ok('counters with no PIN: still Blocking, Your counters step Done', row(on1, 'counters').line === 'Blocking' && step(on1, 'counters') === 'done' && step(on1, 'pins') === 'todo', on1.steps.map(s => [s.key, s.state]));

  // A PIN tied to a staff login that is then turned off doesn't open anything, so it doesn't count.
  const st = await prisma.courseStaff.create({ data: { courseId: course.id, email: `${TAG}-desk@t.local`, password: 'x', name: 'Desk', permissions: [], permissionsSetAt: new Date() } });
  const staffPin = await add({ action: 'add_pin', kind: 'person', staffId: st.id });
  ok('a PIN for a staff login (any counter)', staffPin.success === true, staffPin);
  ok('with it, every counter has a PIN', step(await facts(), 'pins') === 'done');
  await prisma.courseStaff.update({ where: { id: st.id }, data: { disabledAt: new Date() } });
  ok('the staff login turned off: its PIN no longer counts', step(await facts(), 'pins') === 'todo');

  const shared = await add({ action: 'add_pin', kind: 'shared', counterId: pro });
  ok('a shared PIN for the Pro shop only: the Cafe still has none, still Blocking', shared.success === true && row(await facts(), 'counters').line === 'Blocking');
  await add({ action: 'add_pin', kind: 'person', name: 'Sam', counterId: cafe });
  const on2 = await facts();
  ok('every counter has a live PIN: "Counters and PINs set" Ready', row(on2, 'counters').line === 'Ready' && step(on2, 'pins') === 'done', row(on2, 'counters'));
  ok('no tablet yet: devices still Blocking, not Ready to go live', row(on2, 'devices').line === 'Blocking' && on2.canGoLive === false);

  const p1 = await call(pairPost(as(owner, '/api/counter/pair', 'POST', { counterId: pro, name: 'Pro tablet' })));
  ok('the Pro shop tablet paired', p1.status === 200, p1.body);
  ok('one counter without a tablet: still Blocking', row(await facts(), 'devices').line === 'Blocking');
  const p2 = await call(pairPost(as(owner, '/api/counter/pair', 'POST', { counterId: cafe, name: 'Cafe tablet' })));
  ok('the Cafe tablet paired', p2.status === 200, p2.body);
  const on3 = await facts();
  ok('every counter has a PIN and a tablet: both rows Ready', row(on3, 'counters').line === 'Ready' && row(on3, 'devices').line === 'Ready', on3.goLive);
  const ans3 = await firstWord();
  ok('on, all set up: admin\'s setup answers say steps 4-6 are Finished', ans3.every(v => v.startsWith('Finished ')), ans3);
  ok('Ready to go live', on3.canGoLive === true, on3.goLive.filter(r => r.line === 'Blocking'));
  ok('steps 4-6 Done; admin says "Set up on Team → Counters."', ['counters', 'pins', 'devices'].every(k => step(on3, k) === 'done') && stepRows({ live: false, progress: on3 }, 'Owner').find(r => r.key === 'devices')!.note === COUNTER_SET_UP);

  // A tablet that died (14 days unused) or was removed no longer counts.
  const cafeDev = await prisma.counterDevice.findFirstOrThrow({ where: { counterId: cafe } });
  await prisma.counterDevice.update({ where: { id: cafeDev.id }, data: { lastUsedAt: new Date(Date.now() - 15 * 86400_000) } });
  ok('the Cafe tablet unused 15 days: Blocking again', row(await facts(), 'devices').line === 'Blocking');
  await prisma.counterDevice.update({ where: { id: cafeDev.id }, data: { lastUsedAt: new Date() } });
  ok('used again: Ready', row(await facts(), 'devices').line === 'Ready');
  await prisma.counterDevice.update({ where: { id: cafeDev.id }, data: { revokedAt: new Date() } });
  ok('removed: Blocking', row(await facts(), 'devices').line === 'Blocking');
  // Archiving the counter with no tablet leaves only the Pro shop, which has both.
  const arch = await add({ action: 'archive_counter', counterId: cafe });
  ok('the Cafe archived: Ready again', arch.success === true && row(await facts(), 'devices').line === 'Ready' && (await facts()).canGoLive, arch);

  // Switch back off: the answer stamps rule again.
  setCounterModeForTests(false);
  ok('off again: Answered, as before', row(await facts(), 'counters').line === 'Answered');

  setCounterModeForTests(null);
  ok('COUNTER-ON: the switch itself is on (COUNTERS_BUILT, Cam 2026-12-11)', COUNTERS_BUILT === true && counterModeOn() === true);
  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); setCounterModeForTests(null); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });

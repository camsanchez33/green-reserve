// Onboarding v2 PR 3 (Build 2026-12-03): the owner-side API, through the real route handlers.
//  1. Switch off: every new route answers 404, before any session check.
//  2. /api/setup/open and /api/setup/use: only course name, first name and first-password on open; one generic
//     failure for every bad link (no enumeration); weak passwords refused with the password rule; a signed-in
//     owner goes to /dashboard/setup with gr_operator (and the active course) set; a text-code owner goes to
//     /dashboard/login with no cookie; replacing a password sends the changed notice exactly once.
//  3. GET /api/operator/setup: progress from real facts for a v2 course; 404 for a non-v2 course; managers read,
//     staff without settings.edit get 403; stripeStarted read from Stripe (stubbed), errors as not started.
//  4. page_done refuses without real data and stamps with it (rates, cancel, basics, extras); look always stamps and
//     "Logo added" reads the real logo; rates needs schedule.edit; counter-mode
//     pages answer 409; cancel is the owner's alone; every stamp is audited.
//  4b. Steps 4-6 before counter mode (SETUP-COUNTERS-FORMS): counters, pins_just_me / pins_team and the device actions
//      save answers, stamp their pages, are audited, and change nothing else (no Takes cash, no go-live, no sign-in).
//  5. extras saves both answers and stamps.
//  6. ready (We're ready to go live, Cam 2026-12-03: admin approves): a manager gets 403; refusals mapped to the
//     owner's words; success never sets the course live, stamps readyAt once and tells admin@ once; the frame then
//     shows waitingForApproval and no button; admin's goLive sets it live.
//  7. Stripe connect and callback: from=setup returns to /dashboard/setup?step=paid; an unknown from is the default.
//  8. Tenant isolation: an owner of course A can neither read nor write course B.
// Real database; Resend and Stripe are stubbed. Run: npx tsx scripts/setup-owner-db-test.ts
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { countersLine, readCountersAnswers } from '../src/lib/setup-counters';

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
const afterTasks: Promise<unknown>[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { afterTasks.push(Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {})); };
type Sent = { to: string; subject: string; html: string; text: string };
const sent: Sent[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };

process.env.NEXT_PUBLIC_URL = 'https://greenreserve.test';

import { goLive } from '../src/lib/course-golive';
import { termDay } from '../src/lib/contract-plans';
import { sendSetupReminder } from '../src/lib/setup-remind';
import { prisma } from '../src/lib/prisma';
import { setCounterModeForTests } from '../src/lib/counter-mode';
// COUNTER-ON (2026-12-11): written for counter mode off (steps 4-6 as answers); pinned off for this run.
setCounterModeForTests(false);
import { stripe } from '../src/lib/stripe';
import { signToken, signStaffToken } from '../src/lib/auth';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { issueSetupLinkV2, SETUP_LINK_FAILED } from '../src/lib/setup-link';
import { currentVersion } from '../src/lib/agreements';
import { ALL_KEYS } from '../src/lib/staff-permissions';
import { codeVerifiedCookie } from './setup-code-helper';
import { POST as openPOST } from '../src/app/api/setup/open/route';
import { POST as usePOST } from '../src/app/api/setup/use/route';
import { GET as setupGET, POST as setupPOST } from '../src/app/api/operator/setup/route';
import { GET as connectGET } from '../src/app/api/operator/stripe/connect/route';
import { GET as callbackGET } from '../src/app/api/operator/stripe/callback/route';

const TAG = 'setupownerv2';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
const PW = 'Correct-Horse-9-Battery';
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
let ipN = 0;
const ip = () => `203.0.113.${(ipN++ % 250) + 1}`;
const jpost = (url: string, body: unknown, raw = false, cookie = '') => new NextRequest(url, { method: 'POST', body: raw ? String(body) : JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-real-ip': ip(), 'user-agent': 'test-browser', ...(cookie ? { cookie } : {}) } });
const open = (b: unknown, raw = false) => openPOST(jpost('http://localhost/api/setup/open', b, raw));
const use = (b: unknown, cookie = '') => usePOST(jpost('http://localhost/api/setup/use', b, false, cookie));
// SETUP-LINK-CODE (2026-12-07): from the browser that already typed the link's emailed code (that step is tested in
// scripts/setup-link-code-db-test.ts).
const useVerified = async (b: { token: string; password: string }) => use(b, await codeVerifiedCookie(b.token));
const sGet = () => setupGET();
const sPost = (b: unknown) => setupPOST(jpost('http://localhost/api/operator/setup', b));
const tokOf = (url: string) => new URL(url).searchParams.get('t')!;

// Stripe, stubbed.
let retrieveCalls = 0;
let account: Record<string, unknown> | Error = { details_submitted: false, charges_enabled: false };
let linkParams: Record<string, string> | null = null;
const s = stripe as unknown as Record<string, Record<string, unknown>>;
s.accounts.retrieve = async () => { retrieveCalls++; if (account instanceof Error) throw account; return account; };
s.accounts.create = async () => ({ id: `acct_${TAG}_new` });
s.accounts.update = async () => ({});
s.accountLinks.create = async (p: Record<string, string>) => { linkParams = p; return { url: 'https://connect.stripe.test/x' }; };

const SCHEDULE = { tierName: 'standard', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTime: '07:00', endTime: '17:00', intervalMinutes: 10, greenFeeWeekdayCents: 4000, greenFeeWeekendCents: 5000 };

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.securityEvent.deleteMany({ where: { OR: [{ email: { startsWith: TAG } }, { userAgent: 'test-browser' }] } }).catch(() => {});
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'setup-link:' } } }).catch(() => {});
  await prisma.sentMessage.deleteMany({ where: { OR: [{ courseId: { in: ids } }, { to: { startsWith: TAG } }] } }).catch(() => {});
  await prisma.courseSettingChange.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.agreementAcceptance.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.launchBonusClaim.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.courseStaff.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  await cleanup();
  const owner = await prisma.courseOperator.create({ data: { name: 'Jo Park', email: MAIL('owner'), password: 'x' } });
  const course = await prisma.course.create({ data: { name: `${TAG} Pine Hollow`, slug: `${TAG}-a`, operatorId: owner.id, setup: { create: {} } } });
  const ownerB = await prisma.courseOperator.create({ data: { name: 'Bea Other', email: MAIL('ownerb'), password: 'x' } });
  const courseB = await prisma.course.create({ data: { name: `${TAG} Other`, slug: `${TAG}-b`, operatorId: ownerB.id, setup: { create: {} } } });
  const oldOp = await prisma.courseOperator.create({ data: { name: 'Old Owner', email: MAIL('old'), password: 'x' } });
  await prisma.course.create({ data: { name: `${TAG} Old`, slug: `${TAG}-old`, operatorId: oldOp.id } });
  const manager = await prisma.courseStaff.create({ data: { courseId: course.id, email: MAIL('mgr'), password: 'x', name: 'Mo Manager', preset: 'manager', permissions: ALL_KEYS.filter(k => k !== 'money.refund_rounds'), permissionsSetAt: new Date() } });
  const noSched = await prisma.courseStaff.create({ data: { courseId: course.id, email: MAIL('nosched'), password: 'x', name: 'Ned NoSchedule', preset: 'custom', permissions: ['sheet.view', 'settings.edit', 'schedule.view'], permissionsSetAt: new Date() } });
  const starter = await prisma.courseStaff.create({ data: { courseId: course.id, email: MAIL('starter'), password: 'x', name: 'Sam Starter', preset: 'starter', permissions: ['sheet.view', 'sheet.checkin'], permissionsSetAt: new Date() } });
  const asOwner = async (op = owner) => { jar = { gr_operator: await signToken({ operatorId: op.id, email: op.email, sv: (await prisma.courseOperator.findUniqueOrThrow({ where: { id: op.id } })).sessionVersion }) }; };
  const asStaff = async (st: { id: string; courseId: string; email: string }) => { jar = { gr_operator: await signStaffToken({ staffId: st.id, courseId: st.courseId, email: st.email, sv: 0 }) }; };

  // ---------- 1. Switch off ----------
  const tok0 = tokOf((await issueSetupLinkV2(course.id, { operatorId: owner.id })).url);
  jar = {};
  setupV2Switch.isOn = () => false;
  const offs = [await open({ token: tok0 }), await use({ token: tok0, password: PW }), await sGet(), await sPost({ action: 'ready' })];
  ok('switch off: open, use, GET and POST setup all 404 (no session needed to see it)', offs.every(r => r.status === 404), offs.map(r => r.status));
  await asOwner();
  const offsSigned = [await sGet(), await sPost({ action: 'extras', hasMemberships: true, runsEvents: true })];
  ok('switch off: a signed-in owner gets 404 too, and nothing is written', offsSigned.every(r => r.status === 404) && (await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: course.id } })).hasMemberships === null);
  ok('switch off: the link was not opened or spent', !(await prisma.setupLink.findFirstOrThrow({ where: { courseId: course.id } })).openedAt);
  setupV2Switch.isOn = () => true;

  // ---------- 2. open / use through the routes ----------
  const o1 = await open({ token: tok0 });
  const oj = await o1.json();
  ok('open: a working link answers only course name, first name, first-password, the masked email and whether the code was typed here', o1.status === 200 && JSON.stringify(Object.keys(oj).sort()) === JSON.stringify(['codeVerified', 'courseName', 'email', 'firstName', 'firstPassword']) && oj.courseName === `${TAG} Pine Hollow` && oj.firstName === 'Jo' && oj.firstPassword === true && oj.email === 's•••@t.local' && oj.codeVerified === false, oj);
  ok('…no email, course id or token in it', !JSON.stringify(oj).includes(MAIL('owner')) && !JSON.stringify(oj).includes(course.id) && !JSON.stringify(oj).includes(tok0));
  const generic = JSON.stringify({ error: SETUP_LINK_FAILED });
  const fails = [await open({ token: 'A'.repeat(43) }), await open({ token: 'garbage' }), await open({}), await open('not json', true), await open({ token: 42 })];
  const bodies = await Promise.all(fails.map(r => r.text()));
  ok('open: made-up, malformed, missing and non-JSON tokens all get the one 400 answer', fails.every(r => r.status === 400) && bodies.every(b => b === generic), bodies);
  const weak = await use({ token: tok0, password: 'short' });
  ok('use: a weak password is refused with the password rule (as reset-password), link unspent', weak.status === 400 && (await weak.json()).error.startsWith('Password must') && !(await prisma.setupLink.findFirstOrThrow({ where: { courseId: course.id } })).usedAt);
  const missingPw = await use({ token: tok0 });
  ok('use: no password is "Missing fields", as reset-password', missingPw.status === 400 && (await missingPw.json()).error === 'Missing fields');
  sent.length = 0;
  const u1 = await useVerified({ token: tok0, password: PW });
  const uj = await u1.json();
  const cookies = u1.headers.get('set-cookie') ?? '';
  ok('use: a first-time owner is signed in and sent to /dashboard/setup', u1.status === 200 && uj.ok === true && uj.redirect === '/dashboard/setup' && /gr_operator=[^;]+;/.test(cookies), { uj, cookies: cookies.replace(/=[^;]{20,}/g, '=…') });
  ok('…pointed at this course (active course cookie)', cookies.includes(`gr_active_course=${course.id}`));
  ok('…no token in the answer', !JSON.stringify(uj).includes(tok0));
  await Promise.all(afterTasks);
  ok('…a first password sends no "password changed" notice', sent.filter(m => m.to === MAIL('owner')).length === 0, sent.map(m => m.subject));
  const u2 = await use({ token: tok0, password: PW });
  ok('use: the spent link gets the one generic answer', u2.status === 400 && (await u2.text()) === generic);
  const unknownUse = await use({ token: 'C'.repeat(43), password: PW });
  ok('use: a made-up token gets the same answer (no enumeration)', unknownUse.status === 400 && (await unknownUse.text()) === generic);

  // An owner who already signed in: open says not first, use replaces the password, notice once, normal sign-in.
  const tok1 = tokOf((await issueSetupLinkV2(course.id, { operatorId: owner.id })).url);
  const o2 = await (await open({ token: tok1 })).json();
  ok('open: an owner with a password of their own → firstPassword false', o2.firstPassword === false, o2);
  sent.length = 0; afterTasks.length = 0;
  const u3 = await useVerified({ token: tok1, password: PW + 'x' });
  const u3j = await u3.json();
  await Promise.all(afterTasks);
  ok('use: replacing a password sends them to /dashboard/login with no session cookie', u3.status === 200 && u3j.redirect === '/dashboard/login' && !(u3.headers.get('set-cookie') ?? '').includes('gr_operator='), u3j);
  ok('…but still points them at this course (active course cookie) for after they sign in', (u3.headers.get('set-cookie') ?? '').includes(`gr_active_course=${course.id}`));
  ok('…and the "password changed" notice goes exactly once (from useSetupLink, not the route)', sent.filter(m => m.to === MAIL('owner')).length === 1, sent.map(m => `${m.to} ${m.subject}`));
  ok('…the new password is set', await bcrypt.compare(PW + 'x', (await prisma.courseOperator.findUniqueOrThrow({ where: { id: owner.id } })).password));

  // A text-code owner sets the password but signs in normally.
  const smsOp = await prisma.courseOperator.create({ data: { name: 'Text Owner', email: MAIL('sms'), password: 'x', twoFactorMethod: 'sms', phone: '+15185550142' } });
  const smsCourse = await prisma.course.create({ data: { name: `${TAG} Sms`, slug: `${TAG}-sms`, operatorId: smsOp.id, setup: { create: {} } } });
  const u4 = await useVerified({ token: tokOf((await issueSetupLinkV2(smsCourse.id, { operatorId: smsOp.id })).url), password: PW });
  ok('use: an owner with text codes → /dashboard/login, no cookie', u4.status === 200 && (await u4.json()).redirect === '/dashboard/login' && !(u4.headers.get('set-cookie') ?? '').includes('gr_operator='));
  // A manager's link signs them in (staff session), with no active-course cookie.
  const invited = await prisma.courseStaff.create({ data: { courseId: course.id, email: MAIL('inv'), password: 'x', name: 'Ivy Invited', invitedAt: new Date() } });
  const mTok = tokOf((await issueSetupLinkV2(course.id, { staffId: invited.id })).url);
  const mo = await (await open({ token: mTok })).json();
  const mu = await useVerified({ token: mTok, password: PW });
  const muCookies = mu.headers.get('set-cookie') ?? '';
  ok('a manager\'s link: open says Ivy, first password; use signs them in to /dashboard/setup', mo.firstName === 'Ivy' && mo.firstPassword === true && mu.status === 200 && (await mu.json()).redirect === '/dashboard/setup' && muCookies.includes('gr_operator=') && !muCookies.includes('gr_active_course'), mo);

  // ---------- 3. GET progress ----------
  await asOwner();
  const g1 = await sGet();
  const gj = await g1.json();
  ok('GET: a v2 course answers its progress (0 of 7, next Agreements)', g1.status === 200 && gj.courseId === course.id && gj.progress.total === 7 && gj.progress.done === 0 && gj.progress.next.key === 'agreements', gj.progress?.next);
  ok('…per page done, the two switches, and each Fix target', gj.pages.rates === false && gj.pages.basics === false && gj.hasMemberships === null && gj.runsEvents === null && gj.fix.agreements === 'agreements' && gj.fix.stripe === 'paid' && gj.fix.rates === 'rates' && gj.fix.cancel === 'cancel' && gj.fix.logo === 'look' && gj.fix.counters === 'counters' && gj.fix.devices === 'devices' && gj.fix.ownerApp === 'devices', gj.fix);
  ok('…cannot press Go live yet', gj.canPressGoLive === false);
  ok('…Stripe not read when there is no connected account', retrieveCalls === 0);
  const paidState = async () => (await (await sGet()).json()).progress.steps.find((x: { key: string }) => x.key === 'paid').state;
  await prisma.course.update({ where: { id: course.id }, data: { stripeAccountId: `acct_${TAG}_a` } });
  account = { details_submitted: false, charges_enabled: false };
  ok('stripeStarted: an account id alone (nothing submitted) is not started → Get paid To do', (await paidState()) === 'todo' && retrieveCalls === 1);
  account = { details_submitted: true, charges_enabled: false };
  ok('stripeStarted: details submitted, charges not enabled → Get paid Waiting', (await paidState()) === 'waiting');
  account = { details_submitted: true, charges_enabled: true, payouts_enabled: false, capabilities: { card_payments: 'active' } };
  ok('stripeStarted: charging but payouts not enabled (not fully active, as the go-live check) → still Waiting', (await paidState()) === 'waiting');
  account = { details_submitted: true, charges_enabled: true, payouts_enabled: true, capabilities: { card_payments: 'active' } };
  ok('stripeStarted: fully active at Stripe (callback not yet run) → not "under review", To do', (await paidState()) === 'todo');
  account = new Error('Stripe is down');
  ok('stripeStarted: a Stripe error reads as not started → To do, no 500', (await paidState()) === 'todo');
  account = { details_submitted: true, charges_enabled: false };
  jar = {};
  ok('GET: no session → 401', (await sGet()).status === 401);
  await asStaff(manager);
  const mg = await sGet();
  const mgj = await mg.json();
  ok('GET: a manager (settings.edit) reads it, but may not press Go live', mg.status === 200 && mgj.courseId === course.id && mgj.canPressGoLive === false);
  await asStaff(starter);
  const sg = await sGet();
  ok('GET: staff without settings.edit → 403 naming the key', sg.status === 403 && (await sg.json()).permission === 'settings.edit');
  await asOwner(oldOp);
  ok('GET: a course with no CourseSetup row (not v2) → 404', (await sGet()).status === 404);
  ok('POST: and every action 404s for it', (await sPost({ action: 'extras', hasMemberships: true, runsEvents: false })).status === 404);

  // ---------- 4. page_done ----------
  await asOwner();
  const stamp = async (page: string) => prisma.courseSetup.findUniqueOrThrow({ where: { courseId: course.id } }).then(x => (x as unknown as Record<string, Date | null>)[`${page}DoneAt`]);
  const r1 = await sPost({ action: 'page_done', page: 'rates' });
  ok('page_done rates without a bookable schedule → 409, not stamped', r1.status === 409 && !(await stamp('rates')), await r1.json());
  await prisma.teeTimeSchedule.create({ data: { ...SCHEDULE, courseId: course.id, greenFeeWeekdayCents: 0, greenFeeWeekendCents: 0 } });
  ok('…a $0 schedule is not enough', (await sPost({ action: 'page_done', page: 'rates' })).status === 409 && !(await stamp('rates')));
  const sched = await prisma.teeTimeSchedule.create({ data: { ...SCHEDULE, courseId: course.id } });
  await asStaff(noSched);
  const ns = await sPost({ action: 'page_done', page: 'rates' });
  ok('page_done rates by a login with settings.edit but not schedule.edit → 403, not stamped', ns.status === 403 && (await ns.json()).permission === 'schedule.edit' && !(await stamp('rates')));
  await asOwner();
  const r2 = await sPost({ action: 'page_done', page: 'rates' });
  const r2j = await r2.json();
  ok('…with a bookable priced schedule it stamps and answers the new progress', r2.status === 200 && !!(await stamp('rates')) && r2j.pages.rates === true, r2j.pages);
  ok('…audited as a settings change by the owner', (await prisma.courseSettingChange.count({ where: { courseId: course.id, field: 'setup.ratesDone', actorType: 'operator', actorId: owner.id } })) === 1);
  const firstStamp = await stamp('rates');
  await sPost({ action: 'page_done', page: 'rates' });
  ok('…a second press keeps the first stamp and writes no second audit row', (await stamp('rates'))?.getTime() === firstStamp?.getTime() && (await prisma.courseSettingChange.count({ where: { courseId: course.id, field: 'setup.ratesDone' } })) === 1);

  await asStaff(manager);
  const mc = await sPost({ action: 'page_done', page: 'cancel' });
  ok('page_done cancel by a manager → 403 (the policy is the owner\'s), not stamped', mc.status === 403 && !(await stamp('cancel')));
  await asOwner();
  await prisma.course.update({ where: { id: course.id }, data: { lateFeeTiming: 'whenever' } });
  ok('page_done cancel with a policy that isn\'t whole → 409', (await sPost({ action: 'page_done', page: 'cancel' })).status === 409 && !(await stamp('cancel')));
  await prisma.course.update({ where: { id: course.id }, data: { lateFeeTiming: 'hold_at_cutoff' } });
  ok('…with a valid stored policy it stamps', (await sPost({ action: 'page_done', page: 'cancel' })).status === 200 && !!(await stamp('cancel')));

  await prisma.course.update({ where: { id: course.id }, data: { address: '', city: 'Hollow', state: 'VT', zipCode: '' } });
  ok('page_done basics without an address and zip → 409', (await sPost({ action: 'page_done', page: 'basics' })).status === 409 && !(await stamp('basics')));
  await prisma.course.update({ where: { id: course.id }, data: { address: '1 Fairway Rd', zipCode: '05001' } });
  ok('…with name, address, city, state and zip it stamps', (await sPost({ action: 'page_done', page: 'basics' })).status === 200 && !!(await stamp('basics')));

  const lk = await sPost({ action: 'page_done', page: 'look' });
  const lkj = await lk.json();
  const logoRow = (j: { progress: { goLive: { key: string; ready: boolean; line: string }[] } }) => j.progress.goLive.find(r => r.key === 'logo')!;
  ok('page_done look with nothing saved still stamps (Continue always works, as the mockup)', lk.status === 200 && !!(await stamp('look')) && lkj.pages.look === true);
  ok('…but "Logo added" reads the real logo: not ready, Can wait', logoRow(lkj).ready === false && logoRow(lkj).line === 'Can wait', logoRow(lkj));
  await prisma.course.update({ where: { id: course.id }, data: { logoUrl: 'https://cdn.test/logo.png' } });
  ok('…with a logo uploaded "Logo added" is Ready', logoRow(await (await sGet()).json()).ready === true);
  await prisma.courseSetup.update({ where: { courseId: course.id }, data: { lookDoneAt: null } });
  ok('…and it stays Ready with the page not stamped (the row is the logo, not the stamp)', logoRow(await (await sGet()).json()).ready === true);
  await prisma.course.update({ where: { id: course.id }, data: { logoUrl: '' } });
  ok('page_done look again stamps', (await sPost({ action: 'page_done', page: 'look' })).status === 200 && !!(await stamp('look')));

  ok('page_done extras before both switches are answered → 409', (await sPost({ action: 'page_done', page: 'extras' })).status === 409);
  const cm = await sPost({ action: 'page_done', page: 'counters' });
  ok('page_done counters/tabs/pins/devices → 409 "Comes with counter mode"', cm.status === 409 && (await cm.json()).error === 'Comes with counter mode' && (await Promise.all(['tabs', 'pins', 'devices'].map(p => sPost({ action: 'page_done', page: p })))).every(r => r.status === 409));
  ok('page_done of an unknown page → 400', (await sPost({ action: 'page_done', page: 'everything' })).status === 400);
  await asStaff(starter);
  ok('page_done by staff without settings.edit → 403', (await sPost({ action: 'page_done', page: 'basics' })).status === 403);

  // ---------- 4b. steps 4-6 can be answered before counter mode (SETUP-COUNTERS-FORMS, Cam 2026-12-07) ----------
  {
    await asOwner();
    const row = () => prisma.courseSetup.findUniqueOrThrow({ where: { courseId: course.id } });
    const step = (j: { progress: { steps: { key: string; state: string }[] } }, k: string) => j.progress.steps.find(x => x.key === k)!.state;
    const glFull = (j: { progress: { goLive: { key: string; line: string; ready: boolean; note?: string }[] } }, k: string) => j.progress.goLive.find(x => x.key === k)!;
    const glRow = (j: Parameters<typeof glFull>[0], k: string) => glFull(j, k).line;
    const v0 = await (await sGet()).json();
    ok('GET: nothing answered yet: counters null, no devices, steps 4-6 later', v0.counters === null && v0.pinsJustMe === false && Array.isArray(v0.devices) && v0.devices.length === 0 && ['counters', 'pins', 'devices'].every(k => step(v0, k) === 'later'), v0.counters);
    const takesCashBefore = (await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).takesCash;

    // Your counters
    const c0 = await sPost({ action: 'counters', answers: { runs: 'both', proShopRegisters: 2 } });
    ok('counters with a question unanswered → 400 in plain words, nothing saved or stamped', c0.status === 400 && typeof (await c0.json()).error === 'string' && (await row()).countersAnswers === null && !(await stamp('counters')));
    const answers = { runs: 'both', proShopRegisters: 2, snackBarRegisters: 1, payments: 'cash_card', floatCents: 15000, closeOut: 'other', closeOutOther: '  Night drop  box ' };
    const c1 = await sPost({ action: 'counters', answers });
    const c1j = await c1.json();
    const r1 = await row();
    ok('counters saves the whole answer and stamps countersDoneAt and tabsDoneAt', c1.status === 200 && !!r1.countersDoneAt && !!r1.tabsDoneAt && (r1.countersAnswers as Record<string, unknown>).floatCents === 15000 && (r1.countersAnswers as Record<string, unknown>).closeOutOther === 'Night drop box', r1.countersAnswers);
    ok('…the view carries it back, Your counters is done, and Go live is not blocked by it', c1j.counters.runs === 'both' && c1j.pages.counters === true && c1j.pages.tabs === true && step(c1j, 'counters') === 'done' && glRow(c1j, 'counters') === 'Can wait');
    ok('…audited once, in words', (await prisma.courseSettingChange.findMany({ where: { courseId: course.id, field: 'setup.counters' } })).map(x => `${x.before}|${x.after}`).join() === '|Pro shop, 2 registers · Snack bar, 1 register · Cash and card · $150 in each register · Night drop box');
    const firstStamp = r1.countersDoneAt!.getTime();
    const c2 = await sPost({ action: 'counters', answers: { runs: 'pro_shop', proShopRegisters: 1, payments: 'card_only', floatCents: 999, closeOut: 'bank' } });
    const r2 = await row();
    ok('changing the answer later replaces it, keeps the first stamp, drops what no longer applies', c2.status === 200 && r2.countersDoneAt!.getTime() === firstStamp && countersLine(readCountersAnswers(r2.countersAnswers)) === 'Pro shop, 1 register · Card only' && (r2.countersAnswers as Record<string, unknown>).floatCents === null && (r2.countersAnswers as Record<string, unknown>).closeOut === null, r2.countersAnswers);
    ok('…saving the same answer again writes no second change row', (await sPost({ action: 'counters', answers: r2.countersAnswers })).status === 200 && (await prisma.courseSettingChange.count({ where: { courseId: course.id, field: 'setup.counters' } })) === 2);
    ok('…and "card only" here never flips the course\'s Takes cash switch', (await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).takesCash === takesCashBefore);
    await asStaff(manager);
    ok('a manager (settings.edit) may answer Your counters', (await sPost({ action: 'counters', answers: { runs: 'neither' } })).status === 200 && ((await row()).countersAnswers as Record<string, unknown>).runs === 'neither');
    await asStaff(starter);
    ok('staff without settings.edit → 403', (await sPost({ action: 'counters', answers: { runs: 'neither' } })).status === 403 && (await sPost({ action: 'device_add', name: 'x', type: 'phone' })).status === 403 && (await sPost({ action: 'pins_just_me' })).status === 403);

    // Managers and counter PINs. Park this course's staff so "nobody on the team" is real, then bring them back.
    await asStaff(manager);
    ok('pins_just_me and pins_team by a manager → 403 (who works here is the owner\'s)', (await sPost({ action: 'pins_just_me' })).status === 403 && (await sPost({ action: 'pins_team' })).status === 403 && !(await stamp('pins')));
    await asOwner();
    const parked = new Date();
    await prisma.courseStaff.updateMany({ where: { courseId: course.id, removedAt: null }, data: { removedAt: parked } });
    const p0 = await sPost({ action: 'pins_team' });
    ok('pins_team with nobody on the team → 409, not stamped', p0.status === 409 && (await p0.json()).error === 'Add someone first, or choose Just me for now.' && !(await stamp('pins')));
    const p1 = await sPost({ action: 'pins_just_me' });
    const p1j = await p1.json();
    ok('pins_just_me records the choice and stamps pinsDoneAt', p1.status === 200 && p1j.pinsJustMe === true && p1j.pages.pins === true && step(p1j, 'pins') === 'done' && (await row()).pinsJustMe === true);
    ok('…with Your counters and PINs both answered, "Counters and PINs set" reads Answered, never Ready (no PIN exists before counter mode)', glRow(p1j, 'counters') === 'Answered' && glFull(p1j, 'counters').ready === false && glFull(p1j, 'counters').note === 'Used when counter mode arrives', glFull(p1j, 'counters'));
    await prisma.courseStaff.updateMany({ where: { courseId: course.id, removedAt: parked }, data: { removedAt: null } });
    const p2 = await sPost({ action: 'pins_team' });
    ok('pins_team once someone is on the team: the page stays done and Just me is off', p2.status === 200 && (await p2.json()).pinsJustMe === false && (await row()).pinsJustMe === false && !!(await stamp('pins')));
    ok('…audited', (await prisma.courseSettingChange.findMany({ where: { courseId: course.id, field: 'setup.pinsJustMe' }, orderBy: { createdAt: 'asc' } })).map(x => `${x.before}>${x.after}`).join() === '>true,true>false');
    ok('no PIN, hash or sign-in event came of any of it', (await prisma.securityEvent.count({ where: { userAgent: 'test-browser', createdAt: { gte: parked } } })) === 0);

    // Set up your devices
    ok('device_add needs a name and a kind → 400', (await sPost({ action: 'device_add', name: ' ', type: 'computer' })).status === 400 && (await sPost({ action: 'device_add', name: 'Till', type: 'fridge' })).status === 400);
    const d1 = await (await sPost({ action: 'device_add', name: '  Front   desk ', type: 'computer' })).json();
    const d2 = await (await sPost({ action: 'device_add', name: 'My phone', type: 'phone' })).json();
    ok('device_add lists them, not installed, and the page is not done yet', d2.devices.length === 2 && d1.devices[0].name === 'Front desk' && d2.devices.every((d: { installedAt: string | null }) => d.installedAt === null) && d2.pages.devices === false && step(d2, 'devices') === 'later');
    const [desk, phone] = d2.devices as { id: string }[];
    await asStaff(manager);
    const d3 = await (await sPost({ action: 'device_installed', id: phone.id, installed: true })).json();
    ok('Done on this device (a manager, on the phone): the page is done, but it is not the owner\'s own phone', d3.pages.devices === true && step(d3, 'devices') === 'done' && glRow(d3, 'devices') === 'Answered' && glFull(d3, 'devices').ready === false && d3.devices[1].installedByOwner === false && glRow(d3, 'ownerApp') === 'Can wait');
    await asOwner();
    await sPost({ action: 'device_installed', id: phone.id, installed: false });
    ok('undo with no other device installed: not done again', !(await stamp('devices')) && (await (await sGet()).json()).pages.devices === false);
    const d4 = await (await sPost({ action: 'device_installed', id: phone.id, installed: true })).json();
    ok('Done on this device by the owner on a phone: "Your own phone has the app" is Ready', d4.devices[1].installedByOwner === true && glRow(d4, 'ownerApp') === 'Ready' && d4.pages.devices === true);
    const d5 = await (await sPost({ action: 'device_installed', id: desk.id, installed: true })).json();
    const d6 = await (await sPost({ action: 'device_remove', id: phone.id })).json();
    ok('…every device installed: "Every counter’s device is ready" still reads Answered (nothing is paired), and nothing blocks', glRow(d5, 'devices') === 'Answered' && d5.progress.goLive.every((r: { key: string; line: string }) => !['counters', 'devices'].includes(r.key) || r.line !== 'Ready' && r.line !== 'Blocking'));
    ok('removing one device keeps the page done while another is installed', d5.devices.filter((d: { installedAt: string | null }) => d.installedAt).length === 2 && d6.devices.length === 1 && d6.pages.devices === true && glRow(d6, 'ownerApp') === 'Can wait');
    const gone = await sPost({ action: 'device_installed', id: phone.id, installed: true });
    ok('a device no longer on the list → 409; a missing id → 400', gone.status === 409 && (await sPost({ action: 'device_remove' })).status === 400 && (await sPost({ action: 'device_installed', id: desk.id })).status === 400);
    await prisma.courseSetup.update({ where: { courseId: course.id }, data: { devicesList: Array.from({ length: 20 }, (_, i) => ({ id: `d${i}`, name: `Device ${i}`, type: 'tablet', installedAt: null, installedByOwner: false })) } });
    ok('at most 20 devices → 409', (await sPost({ action: 'device_add', name: 'One more', type: 'tablet' })).status === 409);
    ok('…device changes are audited', (await prisma.courseSettingChange.count({ where: { courseId: course.id, field: 'setup.devices' } })) >= 6);
    const liveNow = (await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).active;
    ok('none of it set the course live or pressed ready', liveNow === false && (await row()).readyAt === null);
    // Back to a clean slate for the sections below.
    await prisma.courseSetup.update({ where: { courseId: course.id }, data: { countersAnswers: Prisma.DbNull, pinsJustMe: null, devicesList: Prisma.DbNull, countersDoneAt: null, tabsDoneAt: null, pinsDoneAt: null, devicesDoneAt: null } });
  }

  // ---------- 5. extras ----------
  await asStaff(manager);
  ok('extras with a non-boolean answer → 400', (await sPost({ action: 'extras', hasMemberships: 'yes', runsEvents: false })).status === 400);
  const ex = await sPost({ action: 'extras', hasMemberships: true, runsEvents: false });
  const exj = await ex.json();
  const setupRow = await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: course.id } });
  ok('extras saves both answers and stamps extrasDoneAt (a manager may)', ex.status === 200 && setupRow.hasMemberships === true && setupRow.runsEvents === false && !!setupRow.extrasDoneAt && exj.hasMemberships === true && exj.pages.extras === true);
  ok('…audited per answer, as the manager', (await prisma.courseSettingChange.count({ where: { courseId: course.id, field: { in: ['setup.hasMemberships', 'setup.runsEvents'] }, actorType: 'staff', actorId: manager.id } })) === 2);
  ok('page_done extras now that both are answered → 200', (await sPost({ action: 'page_done', page: 'extras' })).status === 200);

  // ---------- 6. ready (admin approves) ----------
  const gm = await sPost({ action: 'ready' });
  ok('ready by a manager → 403', gm.status === 403 && !(await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).active);
  await asOwner();
  const gl1 = await sPost({ action: 'ready' });
  const gl1j = await gl1.json();
  ok('ready without Stripe → "Connect Stripe before you go live.", fix paid', gl1.status === 400 && gl1j.error === 'Connect Stripe before you go live.' && gl1j.fix === 'paid' && gl1j.missing === 'stripe', gl1j);
  await prisma.course.update({ where: { id: course.id }, data: { stripeAccountActive: true } });
  const gl2j = await (await sPost({ action: 'ready' })).json();
  ok('ready without the agreement → "Sign the agreements before you go live.", fix agreements', gl2j.error === 'Sign the agreements before you go live.' && gl2j.fix === 'agreements', gl2j);
  await prisma.agreementAcceptance.create({ data: { courseId: course.id, document: 'operator_agreement', version: currentVersion('operator_agreement'), textHash: 'x', signerName: 'Jo', signerTitle: 'Owner', signerEmail: MAIL('sig') } });
  await prisma.teeTimeSchedule.update({ where: { id: sched.id }, data: { active: false } });
  const gl3 = await sPost({ action: 'ready' });
  const gl3j = await gl3.json();
  ok('ready with no bookable rates (stamp or not) → 400 naming the blocking row', gl3.status === 400 && gl3j.missing === 'setup' && JSON.stringify(gl3j.blocking) === JSON.stringify(['Rates and tee times set']) && gl3j.error === 'Finish these before you go live: Rates and tee times set.', gl3j);
  await prisma.teeTimeSchedule.update({ where: { id: sched.id }, data: { active: true } });
  const ready = await (await sGet()).json();
  ok('GET now: the owner can press We’re ready to go live', ready.canPressGoLive === true && ready.progress.canGoLive === true, ready.progress.goLive);
  sent.length = 0;
  const gl4 = await sPost({ action: 'ready' });
  const gl4j = await gl4.json();
  const asked = await prisma.course.findUniqueOrThrow({ where: { id: course.id }, include: { setup: true } });
  ok('ready: the owner cannot set the course live; readyAt stamped, the answer says waiting', gl4.status === 200 && gl4j.live === false && gl4j.waitingForApproval === true && gl4j.canPressGoLive === false && !!gl4j.readyAt && !asked.active && !asked.firstWentLiveAt && !!asked.setup?.readyAt, gl4j);
  ok('…tells admin@ once, sends the owner nothing (the route sends nothing of its own)', sent.filter(m => m.to === 'admin@greenreserve.app' && /is ready to go live$/.test(m.subject)).length === 1 && sent.length === 1, sent.map(m => `${m.to}: ${m.subject}`));
  ok('…the settings audit row is askToGoLive\'s', (await prisma.courseSettingChange.count({ where: { courseId: course.id, field: 'setup.readyToGoLive', actorId: owner.id } })) === 1 && (await prisma.courseSettingChange.count({ where: { courseId: course.id, field: 'active' } })) === 0);
  sent.length = 0;
  const gl5 = await sPost({ action: 'ready' });
  ok('ready again → 200, nothing more sent', gl5.status === 200 && sent.length === 0);
  // Something breaks after the press (review): not "waiting" any more, the checklist is back, reminders go again.
  await prisma.teeTimeSchedule.update({ where: { id: sched.id }, data: { active: false } });
  const broke = await (await sGet()).json();
  ok('ready, then rates turned off: not waiting, checklist back (no readyAt shown), no button', broke.waitingForApproval === false && broke.readyAt === null && broke.progress.canGoLive === false && broke.canPressGoLive === false, { w: broke.waitingForApproval, r: broke.readyAt });
  await prisma.courseSetup.update({ where: { courseId: course.id }, data: { lastReminderAt: null } });
  const rem = await sendSetupReminder(course.id, { sentBy: null });
  ok('…and a reminder is not refused as "nothing left"', rem.ok || rem.reason !== 'nothing_left', rem);
  await prisma.teeTimeSchedule.update({ where: { id: sched.id }, data: { active: true } });
  sent.length = 0;
  const fixed = await (await sGet()).json();
  ok('…fixed: waiting again with the same request, nothing sent', fixed.waitingForApproval === true && fixed.readyAt === gl4j.readyAt && sent.length === 0, { w: fixed.waitingForApproval });
  const rem2 = await sendSetupReminder(course.id, { sentBy: null });
  ok('…and now a reminder is refused (nothing left for them)', !rem2.ok && rem2.reason === 'nothing_left', rem2);
  ok('go_live is gone (400 Unknown action), and the course is still not live', (await sPost({ action: 'go_live' })).status === 400 && !(await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).active);
  // Admin approves. The owner chose one year before launch (LAUNCH-BONUS, Cam 2026-12-18): a manager's Set live
  // starts the term that day and leaves the bonus place for Cam to claim.
  await prisma.course.update({ where: { id: course.id }, data: { contractPlan: 'one_year', contractStartedAt: new Date('2026-01-01T00:00:00Z'), contractEndsAt: new Date('2026-12-31T00:00:00Z') } });
  const approved = await goLive(course.id, { kind: 'admin', adminId: 'test-admin', name: 'Test Admin' });
  const termed = await prisma.course.findUniqueOrThrow({ where: { id: course.id }, select: { contractStartedAt: true, firstWentLiveAt: true, timezone: true } });
  const goLiveDay = termed.firstWentLiveAt ? termDay(termed.timezone, termed.firstWentLiveAt) : null;
  // Set live again (already live): the term that started at launch keeps its dates.
  await goLive(course.id, { kind: 'admin', adminId: 'test-admin', name: 'Test Admin' }, null, new Date(Date.now() + 5 * 86_400_000));
  const again = await prisma.course.findUniqueOrThrow({ where: { id: course.id }, select: { contractStartedAt: true } });
  ok('Set live again leaves the one-year term where it started', again.contractStartedAt?.getTime() === termed.contractStartedAt?.getTime(), { again, termed });
  // Review of #796: firstWentLiveAt has no backfill. A live course with no stamp, and an offline welcomed one, are not
  // first launches: their running terms keep their dates.
  const runStart = new Date('2026-06-01T12:00:00Z');
  await prisma.course.update({ where: { id: course.id }, data: { firstWentLiveAt: null, active: true, liveStatus: 'live', contractStartedAt: runStart } });
  await goLive(course.id, { kind: 'admin', adminId: 'test-admin', name: 'Test Admin' });
  const k1 = await prisma.course.findUniqueOrThrow({ where: { id: course.id }, select: { contractStartedAt: true } });
  await prisma.course.update({ where: { id: course.id }, data: { firstWentLiveAt: null, active: false, liveStatus: 'draft', welcomeEmailSentAt: new Date() } });
  await goLive(course.id, { kind: 'admin', adminId: 'test-admin', name: 'Test Admin' });
  const k2 = await prisma.course.findUniqueOrThrow({ where: { id: course.id }, select: { contractStartedAt: true } });
  ok('a live unstamped course, and an offline welcomed one, keep their running term at Set live', k1.contractStartedAt?.getTime() === runStart.getTime() && k2.contractStartedAt?.getTime() === runStart.getTime(), { k1, k2 });
  await prisma.course.update({ where: { id: course.id }, data: { welcomeEmailSentAt: null } });
  const held = await prisma.launchBonusClaim.findFirst({ where: { courseId: course.id, releasedAt: null } });
  const gl = approved.ok ? approved.bonus : null;
  ok('a manager’s goLive on a one-year course takes no bonus place and starts the term that day',
    !!gl && !held && !gl.bonus.claimed && (gl.bonus.why === 'needs_owner' || gl.bonus.why === 'none_left') && !!goLiveDay && termed.contractStartedAt?.getTime() === goLiveDay.getTime() && gl.termStartedAt === goLiveDay.toISOString(), { gl, held, termed });
  const live = await (await sGet()).json();
  ok('admin\'s goLive sets it live; the frame then shows live, not waiting', approved.ok && live.live === true && live.waitingForApproval === false && live.canPressGoLive === false, live);
  const gl6 = await sPost({ action: 'ready' });
  ok('ready once live → 409 "already live"', gl6.status === 409 && (await gl6.json()).error === 'This course is already live.');
  // Taken offline by admin: the checklist is clear, but the owner's press would be refused (live before), so no button.
  ok('…and clears readyAt', (await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: course.id } })).readyAt === null);
  await prisma.course.update({ where: { id: course.id }, data: { active: false, liveStatus: 'offline' } });
  ok('taken offline after approval: not waiting', (await (await sGet()).json()).waitingForApproval === false);
  const off = await (await sGet()).json();
  ok('canPressGoLive: false for a course that has been live before, though the checklist is clear', off.progress.canGoLive === true && off.canPressGoLive === false, { canGoLive: off.progress.canGoLive, canPress: off.canPressGoLive });
  const wentLive = (await prisma.course.findUniqueOrThrow({ where: { id: course.id } })).firstWentLiveAt;
  await prisma.course.update({ where: { id: course.id }, data: { firstWentLiveAt: null, archivedAt: new Date() } });
  ok('canPressGoLive: false for an archived course', (await (await sGet()).json()).canPressGoLive === false);
  await prisma.course.update({ where: { id: course.id }, data: { archivedAt: null } });
  ok('canPressGoLive: true again once neither applies (control)', (await (await sGet()).json()).canPressGoLive === true);
  await prisma.courseSetup.update({ where: { courseId: course.id }, data: { readyAt: new Date() } });
  const waiting = await (await sGet()).json();
  ok('canPressGoLive: false once pressed; waitingForApproval true', waiting.canPressGoLive === false && waiting.waitingForApproval === true);
  await prisma.course.update({ where: { id: course.id }, data: { active: true, liveStatus: 'live', firstWentLiveAt: wentLive } });

  // ---------- 7. Stripe from=setup ----------
  await asOwner(ownerB);
  await prisma.course.update({ where: { id: courseB.id }, data: { stripeAccountId: `acct_${TAG}_b` } });
  account = { details_submitted: false, charges_enabled: false, payouts_enabled: false, capabilities: {} };
  const conn = async (from: string) => { linkParams = null; await connectGET(new NextRequest(`http://localhost/api/operator/stripe/connect${from}`)); return linkParams as Record<string, string> | null; };
  const lp1 = await conn('?from=setup');
  ok('connect from=setup: Stripe returns to the callback with from=setup and refreshes to the setup frame', lp1?.return_url === `https://greenreserve.test/api/operator/stripe/callback?accountId=acct_${TAG}_b&from=setup` && lp1?.refresh_url === 'https://greenreserve.test/dashboard/setup?step=paid&stripe=refresh', lp1);
  const lp2 = await conn('?from=https%3A%2F%2Fevil.test');
  ok('connect with an unknown from: the default (settings / Money), never the given URL', lp2?.return_url.endsWith('&from=settings') === true && lp2?.refresh_url === 'https://greenreserve.test/dashboard/money?tab=payouts&stripe=refresh' && !JSON.stringify(lp2).includes('evil'), lp2);
  const lp3 = await conn('?from=onboarding');
  const lp4 = await conn('');
  ok('connect from=onboarding and no from are unchanged', lp3?.refresh_url === 'https://greenreserve.test/dashboard/onboarding?stripe=refresh' && lp3?.return_url.endsWith('&from=onboarding') && lp4?.refresh_url === 'https://greenreserve.test/dashboard/money?tab=payouts&stripe=refresh' && lp4?.return_url.endsWith('&from=settings') === true, [lp3, lp4]);
  const cb = async (q: string) => (await callbackGET(new NextRequest(`http://localhost/api/operator/stripe/callback?accountId=acct_${TAG}_b${q}`))).headers.get('location');
  ok('callback from=setup lands on /dashboard/setup?step=paid', (await cb('&from=setup')) === 'https://greenreserve.test/dashboard/setup?step=paid&stripe=pending');
  ok('callback with an unknown from lands on Money', (await cb('&from=%2F%2Fevil.test')) === 'https://greenreserve.test/dashboard/money?tab=payouts&stripe=pending');
  ok('callback from=onboarding unchanged', (await cb('&from=onboarding')) === 'https://greenreserve.test/dashboard/onboarding?stripe=pending');
  setupV2Switch.isOn = () => false;
  const lpOff = await conn('?from=setup');
  ok('switch off: connect from=setup is treated as settings (Money), not the setup frame', lpOff?.return_url.endsWith('&from=settings') === true && lpOff?.refresh_url === 'https://greenreserve.test/dashboard/money?tab=payouts&stripe=refresh', lpOff);
  ok('switch off: callback from=setup lands on Money', (await cb('&from=setup')) === 'https://greenreserve.test/dashboard/money?tab=payouts&stripe=pending');
  setupV2Switch.isOn = () => true;

  // ---------- 8. Tenant isolation ----------
  const bBefore = await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: courseB.id } });
  await asOwner(ownerB);
  jar.gr_active_course = course.id; // someone else's course in the switcher cookie is ignored
  const bg = await (await sGet()).json();
  ok('an owner of B reads B, even with A in the active-course cookie', bg.courseId === courseB.id && bg.hasMemberships === null);
  await asOwner();
  jar.gr_active_course = courseB.id;
  const aw = await sPost({ action: 'extras', hasMemberships: false, runsEvents: true, courseId: courseB.id });
  const aj = await aw.json();
  const bAfter = await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: courseB.id } });
  ok('an owner of A writing with courseId B in the body and cookie changes A only', aj.courseId === course.id && bAfter.hasMemberships === bBefore.hasMemberships && bAfter.extrasDoneAt === null && (await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: course.id } })).runsEvents === true);
  const ag = await sPost({ action: 'ready', courseId: courseB.id });
  ok('…and ready with B in the body acts on A (already live → 409), B untouched', ag.status === 409 && !(await prisma.course.findUniqueOrThrow({ where: { id: courseB.id } })).active);

  // Steps 4-6 (SETUP-COUNTERS-FORMS): every new action acts on the login's own course, whatever the body or cookie says.
  {
    const bDevice = { id: 'b-device-1', name: 'B front desk', type: 'computer', installedAt: null, installedByOwner: false };
    await prisma.courseSetup.update({ where: { courseId: courseB.id }, data: { devicesList: [bDevice] } });
    const bRow = () => prisma.courseSetup.findUniqueOrThrow({ where: { courseId: courseB.id } });
    const aRow = () => prisma.courseSetup.findUniqueOrThrow({ where: { courseId: course.id } });
    const bClean = async () => { const b = await bRow(); return b.countersAnswers === null && b.pinsJustMe === null && b.countersDoneAt === null && b.tabsDoneAt === null && b.pinsDoneAt === null && b.devicesDoneAt === null && JSON.stringify(b.devicesList) === JSON.stringify([bDevice]); };
    const B = { courseId: courseB.id };
    await asOwner();
    jar.gr_active_course = courseB.id;
    const ic = await sPost({ action: 'counters', answers: { runs: 'neither' }, ...B });
    ok('counters with B in the body and cookie saves on A only', ic.status === 200 && (await ic.json()).courseId === course.id && ((await aRow()).countersAnswers as Record<string, unknown>).runs === 'neither' && await bClean());
    const ip1 = await sPost({ action: 'pins_just_me', ...B });
    const ip2 = await sPost({ action: 'pins_team', ...B });
    ok('pins_just_me and pins_team with B in the body act on A only', ip1.status === 200 && ip2.status === 200 && (await ip2.json()).courseId === course.id && (await aRow()).pinsJustMe === false && !!(await aRow()).pinsDoneAt && await bClean());
    const ia = await sPost({ action: 'device_add', name: 'A till', type: 'tablet', ...B });
    const iaj = await ia.json();
    ok('device_add with B in the body lists the device on A only', ia.status === 200 && iaj.courseId === course.id && iaj.devices.some((d: { name: string }) => d.name === 'A till') && !iaj.devices.some((d: { id: string }) => d.id === bDevice.id) && await bClean());
    const ii = await sPost({ action: 'device_installed', id: bDevice.id, installed: true, ...B });
    const ir = await sPost({ action: 'device_remove', id: bDevice.id, ...B });
    ok('device_installed and device_remove with B\'s device id → 409 (not on A\'s list), B\'s device untouched', ii.status === 409 && ir.status === 409 && await bClean());
    await asStaff(manager);
    jar.gr_active_course = courseB.id;
    const im = await sPost({ action: 'device_installed', id: bDevice.id, installed: true, ...B });
    const imc = await sPost({ action: 'counters', answers: { runs: 'snack_bar', snackBarRegisters: 1, payments: 'card_only' }, ...B });
    ok('a manager of A is held to A the same way', im.status === 409 && imc.status === 200 && (await imc.json()).courseId === course.id && await bClean());
    await asOwner(ownerB);
    jar.gr_active_course = course.id;
    const bv = await (await sGet()).json();
    ok('B\'s own view shows none of A\'s answers or devices', bv.courseId === courseB.id && bv.counters === null && bv.pinsJustMe === false && bv.devices.length === 1 && bv.devices[0].id === bDevice.id);
    const aTill = (iaj.devices as { id: string; name: string }[]).find(d => d.name === 'A till')!;
    const bi = await sPost({ action: 'device_installed', id: aTill.id, installed: true, courseId: course.id });
    const br = await sPost({ action: 'device_remove', id: aTill.id, courseId: course.id });
    ok('…and B\'s owner cannot install or remove A\'s device by its id', bi.status === 409 && br.status === 409 && JSON.stringify((await aRow()).devicesList).includes(aTill.id) && (await aRow()).devicesDoneAt === null);
    await asOwner();
  }
  ok('no B setting change was written by A', (await prisma.courseSettingChange.count({ where: { courseId: courseB.id } })) === 0);

  await cleanup();
  await prisma.$disconnect();
  if (failed) { console.log(`setup-owner-db: ${failed} FAILED`); process.exit(1); }
  console.log('setup-owner-db: all passed');
})().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });

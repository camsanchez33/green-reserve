// REMINDER-HISTORY (Cam 2026-12-05: "I should be able to see what the message is sending and what it is going to
// send"), through lib/setup-remind and the real GET /api/admin/course-setup:
//  1. A reminder that went writes ONE SetupReminder row: who sent it, the step, to whom, the subject and the plain
//     text exactly as sent with the link replaced by "[setup link]" (the token is never stored).
//  2. A failed send writes none (and gives the slot back, as before).
//  3. GET ?courseId= returns the history (newest first) and the next reminder built by the same email builder;
//     support sees the words, a viewer gets dates, who and the step only.
//  4. The preview is what the next send actually sends, for each reminder's own wording (Cam 2026-12-06: the 1st a
//     nudge, the 2nd what's waiting, the 3rd a call offered by reply, then weekly); none for a live course.
// Real database; Resend is stubbed. Run: npx tsx scripts/setup-reminder-history-db-test.ts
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
type Sent = { to: string; subject: string; html: string; text: string };
const sent: Sent[] = [];
let failNext = false;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { if (failNext) { failNext = false; throw new Error('stubbed failure'); } sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-reminder-history-0123456789abcdef';
process.env.NEXT_PUBLIC_URL = 'https://greenreserve.test';
// Set, to prove the 3rd reminder never carries it (final review 2026-12-06: the call is offered by reply).
const CAL = 'https://cal.com/greenreserve-test/setup-call';
process.env.CALCOM_BOOKING_URL = CAL;

import { prisma } from '../src/lib/prisma';
import { signAdminToken } from '../src/lib/admin-session';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { sendSetupReminder, nextReminderPreview, LINK_PLACEHOLDER } from '../src/lib/setup-remind';
import { WIPED_TABLES, KEPT_TABLES } from '../src/lib/data-reset';
import { GET as setupGET } from '../src/app/api/admin/course-setup/route';

const TAG = 'remhist';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
const DAY = 86_400_000;
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
setupV2Switch.isOn = () => true;

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.sentMessage.deleteMany({ where: { OR: [{ courseId: { in: ids } }, { to: { startsWith: TAG } }] } }).catch(() => {});
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}

type Rem = { id: string; sentAt: string; automatic: boolean; sentByName: string | null; stepKey: string; stepLabel: string; newLink: boolean; to: string | null; subject: string | null; text: string | null };
type Next = { stepKey: string; stepLabel: string; newLink: boolean; to: string | null; subject: string | null; text: string | null } | null;

(async () => {
  await cleanup();
  ok('SetupReminder is in the launch wipe, as CourseSetup is', (WIPED_TABLES as readonly string[]).includes('SetupReminder') && !(KEPT_TABLES as readonly string[]).includes('SetupReminder'));

  const owner = await prisma.courseOperator.create({ data: { name: 'Jo Park', email: MAIL('owner'), password: 'x' } });
  const course = await prisma.course.create({ data: { name: `${TAG} Tall Pines`, slug: `${TAG}-a`, operatorId: owner.id, setup: { create: { startedAt: new Date(Date.now() - 3 * DAY) } } } });
  const liveOwner = await prisma.courseOperator.create({ data: { name: 'Lee Live', email: MAIL('live'), password: 'x' } });
  const live = await prisma.course.create({ data: { name: `${TAG} Live`, slug: `${TAG}-live`, operatorId: liveOwner.id, active: true, liveStatus: 'live', setup: { create: {} } } });
  const mkAdmin = async (n: string, role: string) => {
    const a = await prisma.adminUser.create({ data: { name: `${TAG} ${n}`, email: MAIL(n), passwordHash: 'x', role, active: true, areas: ['courses'], areasSetAt: new Date() } });
    return { id: a.id, token: await signAdminToken({ adminId: a.id, email: a.email, name: a.name, role, mfa: true, sv: 0, areas: ['courses'] }) };
  };
  const cam = await mkAdmin('Cam', 'manager');
  const support = await mkAdmin('support', 'support');
  const viewer = await mkAdmin('viewer', 'viewer');
  const get = async (token: string, id = course.id) => { jar = { admin_session: token }; const r = await setupGET(new NextRequest(`http://localhost/api/admin/course-setup?courseId=${id}`)); return { status: r.status, body: await r.json() }; };

  // ---------- 4a. The preview before anything went ----------
  const before = await get(support.token);
  const pv = before.body.nextReminder as Next;
  ok('GET: no reminders yet, an empty history', before.status === 200 && Array.isArray(before.body.reminders) && before.body.reminders.length === 0, before.body.reminders);
  ok('GET: the next reminder is built (subject, full text, the step, a new link for an owner who never used one)',
    !!pv && pv.subject === `${TAG} Tall Pines: next, Agreements` && pv.stepKey === 'agreements' && pv.stepLabel === 'Agreements' && pv.newLink === true && pv.to === MAIL('owner')
    && !!pv.text && pv.text.includes(`Next for ${TAG} Tall Pines: Agreements.`) && pv.text.includes(LINK_PLACEHOLDER) && pv.text.includes('expires in 7 days'), pv);
  ok('GET: the preview carries no link', !!pv?.text && !/https?:\/\/\S*setup/.test(pv.text), pv?.text);

  // ---------- 1. A reminder that went writes one record ----------
  sent.length = 0;
  const r1 = await sendSetupReminder(course.id, { sentBy: cam.id, sentByName: `${TAG} Cam` });
  const rows1 = await prisma.setupReminder.findMany({ where: { courseId: course.id } });
  const mail1 = sent[0];
  const url1 = mail1?.text.match(/https?:\/\/\S+/)?.[0] ?? '';
  ok('send: the reminder went, with a fresh link', r1.ok && r1.newLink && sent.length === 1 && /setup\?t=[A-Za-z0-9_-]{43}/.test(url1), { r1, url1 });
  ok('send: ONE SetupReminder row for it', rows1.length === 1, rows1.length);
  const rec = rows1[0];
  ok('record: who, the step, to whom, new link, at the claimed time', !!rec && rec.sentBy === cam.id && rec.sentByName === `${TAG} Cam` && rec.stepKey === 'agreements' && rec.stepLabel === 'Agreements'
    && rec.to === MAIL('owner') && rec.newLink === true && rec.sentAt.getTime() === (await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: course.id } })).lastReminderAt?.getTime(), rec);
  ok('record: the subject and text exactly as sent, the link replaced by [setup link]', !!rec && rec.subject === mail1.subject && rec.text === mail1.text.split(url1).join(LINK_PLACEHOLDER) && rec.text.includes(LINK_PLACEHOLDER), rec?.text);
  ok('record: the token and the link are never stored', !!rec && !rec.text.includes(url1) && !rec.text.includes(new URL(url1).searchParams.get('t')!) && !/setup\?t=/.test(rec.text) && !/setup\?t=/.test(rec.subject), rec?.text);
  ok('the preview was what went (same subject and words)', !!pv && pv.subject === rec?.subject && pv.text === rec?.text, { pv: pv?.text, rec: rec?.text });

  // ---------- 2. A failed send writes none ----------
  await prisma.courseSetup.update({ where: { courseId: course.id }, data: { lastReminderAt: new Date(Date.now() - 2 * DAY) } });
  failNext = true;
  const r2 = await sendSetupReminder(course.id, { sentBy: null });
  ok('a failed send is reported and writes no record', !r2.ok && r2.reason === 'send_failed' && (await prisma.setupReminder.count({ where: { courseId: course.id } })) === 1, r2);
  ok('…and gives the slot back (count unchanged)', (await prisma.courseSetup.findUniqueOrThrow({ where: { courseId: course.id } })).reminderCount === 1);
  const pvRetry = await nextReminderPreview(course.id);
  sent.length = 0;
  const retry = await sendSetupReminder(course.id, { sentBy: cam.id, sentByName: `${TAG} Cam` });
  ok('the retry after a failed send goes and is kept', retry.ok && (await prisma.setupReminder.count({ where: { courseId: course.id } })) === 2, retry);
  const rec2 = await prisma.setupReminder.findFirstOrThrow({ where: { courseId: course.id }, orderBy: { sentAt: 'desc' } });
  ok('the 2nd reminder says what is waiting and how many steps are done, and the preview was what went', rec2.subject === `${TAG} Tall Pines is waiting on Agreements`
    && rec2.text.includes('0 of 7 steps done.') && rec2.text.includes('reply to this email') && rec2.text.includes(LINK_PLACEHOLDER) && !/setup\?t=/.test(rec2.text)
    && !!pvRetry && pvRetry.subject === rec2.subject && pvRetry.text === rec2.text && rec2.text === sent[0]?.text.replace(/\S*\/setup\?t=[A-Za-z0-9_-]+/g, LINK_PLACEHOLDER), { pv: pvRetry?.text, rec: rec2.text });
  const again = await sendSetupReminder(course.id, { sentBy: cam.id, sentByName: `${TAG} Cam` });
  ok('a reminder refused inside 24 hours writes no record', !again.ok && again.reason === 'too_soon' && (await prisma.setupReminder.count({ where: { courseId: course.id } })) === 2, again);

  // The daily chase's own send: automatic.
  await prisma.courseSetup.update({ where: { courseId: course.id }, data: { lastReminderAt: new Date(Date.now() - 2 * DAY) } });
  // The owner signed in since: no new link, a plain link to /dashboard/setup, also redacted.
  await prisma.courseOperator.update({ where: { id: owner.id }, data: { lastLoginAt: new Date() } });
  const pv2 = await nextReminderPreview(course.id);
  ok('preview: an owner who signs in gets no new link', !!pv2 && pv2.newLink === false && !pv2.text.includes('expires'), pv2);
  sent.length = 0;
  const r3 = await sendSetupReminder(course.id, { sentBy: null, sentByName: 'ignored' });
  const last = await prisma.setupReminder.findFirstOrThrow({ where: { courseId: course.id }, orderBy: { sentAt: 'desc' } });
  ok('the cron\'s send is kept as automatic (no admin, no name)', r3.ok && last.sentBy === null && last.sentByName === null && last.newLink === false, last);
  ok('…its plain link is redacted too, and it is what the preview said', !last.text.includes('/dashboard/setup') && last.text.includes(LINK_PLACEHOLDER) && last.text === pv2?.text && last.subject === pv2?.subject, last.text);
  ok('the 3rd reminder offers a call by reply, with no Cal.com link, kept as sent', last.subject === `${TAG} Tall Pines: finish your setup on a short call`
    && last.text.includes('reply to this email and we’ll set up a short call') && !sent[0]?.text.includes(CAL) && !sent[0]?.html.includes('cal.com')
    && last.text === sent[0]?.text.split(`${process.env.NEXT_PUBLIC_URL}/dashboard/setup`).join(LINK_PLACEHOLDER), last.text);

  // ---------- 3. GET: history and the words by role ----------
  const sup = await get(support.token);
  const sRem = sup.body.reminders as Rem[];
  ok('GET (support): the history, newest first, with the words', sup.status === 200 && sup.body.reminderWords === true && sRem.length === 3 && sRem[0].automatic === true && sRem[2].automatic === false
    && sRem[2].sentByName === `${TAG} Cam` && sRem[2].text === rec?.text && sRem[2].subject === rec?.subject && sRem[2].to === MAIL('owner')
    && new Date(sRem[0].sentAt).getTime() >= new Date(sRem[2].sentAt).getTime(), sRem.map(r => ({ a: r.automatic, at: r.sentAt })));
  ok('GET (support): the next reminder with its words', !!(sup.body.nextReminder as Next)?.text && (sup.body.nextReminder as Next)?.subject === `${TAG} Tall Pines: setup reminder`, (sup.body.nextReminder as Next)?.subject);
  ok('GET: no answer carries a setup link or token', !/setup\?t=/.test(JSON.stringify(sup.body)));
  const vw = await get(viewer.token);
  const vRem = vw.body.reminders as Rem[];
  const vNext = vw.body.nextReminder as Next;
  ok('GET (viewer): dates, who and the step only — no address, subject or text', vw.status === 200 && vw.body.reminderWords === false && vRem.length === 3
    && vRem.every(r => r.text === null && r.subject === null && r.to === null && !!r.sentAt && !!r.stepLabel) && vRem[2].sentByName === `${TAG} Cam`, vRem);
  ok('GET (viewer): the next reminder\'s step only', !!vNext && vNext.stepLabel === 'Agreements' && vNext.text === null && vNext.subject === null && vNext.to === null, vNext);
  ok('GET (viewer): no reminder words anywhere in the answer', !JSON.stringify(vw.body).includes('Next for ') && !JSON.stringify(vw.body).includes('setup reminder') && !JSON.stringify(vw.body).includes('steps done'));

  // ---------- 4b. None for a live course ----------
  const lv = await get(support.token, live.id);
  ok('a live course: no next reminder', lv.status === 200 && lv.body.nextReminder === null && (await nextReminderPreview(live.id)) === null, lv.body.nextReminder);
  for (let i = 0; i < 22; i++) await prisma.setupReminder.create({ data: { courseId: course.id, sentAt: new Date(Date.now() - (30 + i) * DAY), stepKey: 'agreements', stepLabel: 'Agreements', to: MAIL('owner'), subject: 's', text: 't' } });
  const capped = await get(support.token);
  ok('GET: the last 20, newest first', (capped.body.reminders as Rem[]).length === 20 && (capped.body.reminders as Rem[])[0].id === sRem[0].id);

  // ---------- 4c. The 4th and after: the weekly one, previewed as sent ----------
  await prisma.courseSetup.update({ where: { courseId: course.id }, data: { lastReminderAt: new Date(Date.now() - 8 * DAY) } });
  const pv4 = await nextReminderPreview(course.id);
  sent.length = 0;
  const r4 = await sendSetupReminder(course.id, { sentBy: null });
  const rec4 = await prisma.setupReminder.findFirstOrThrow({ where: { courseId: course.id }, orderBy: { sentAt: 'desc' } });
  ok('the 4th reminder is the weekly one, and the preview was what went', r4.ok && rec4.subject === `${TAG} Tall Pines: setup reminder` && rec4.text.includes('Reply to this email if anything’s in the way.')
    && !!pv4 && pv4.subject === rec4.subject && pv4.text === rec4.text && rec4.text.includes(LINK_PLACEHOLDER) && !rec4.text.includes('/dashboard/setup'), { pv: pv4?.text, rec: rec4.text });

  await cleanup();
  const leftovers = await prisma.setupReminder.count({ where: { courseId: { in: [course.id, live.id] } } });
  ok('deleting the course deletes its reminders (cascade)', leftovers === 0, leftovers);
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });

// REMINDER-CADENCE gap guard (Build 2026-12-05, final review of the faster cadence): through the real chase cron,
// courses part-way through their reminders when the cadence changed from 3/7/14 to 2/4/7 never get two reminders
// closer than the cadence's own step (reminderGapDays: 2, 3, then 7 days), on the v2 path and the old one; and a v2
// course at day 2.5 with none sent IS sent (the new first day). The clock is fixed (final re-review): each "day" is
// one cron run at exactly 14:00:00 UTC on a virtual clock (Date is replaced for the run), and each reminder that
// went is then stamped 5 seconds after its run, as a real run stamps it, so nothing can pass by real-time drift.
// Real database; Resend is stubbed.
// Run: npx tsx scripts/reminder-gap-db-test.ts
import { NextRequest } from 'next/server';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };
type Sent = { to: string; subject: string };
const sent: Sent[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };

process.env.CRON_SECRET = process.env.CRON_SECRET || 'test-cron-secret-reminder-gap';
process.env.NEXT_PUBLIC_URL = process.env.NEXT_PUBLIC_URL || 'https://greenreserve.test';

import { prisma } from '../src/lib/prisma';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { logReminderSent } from '../src/lib/course-timeline';
import { reminderGapDays } from '../src/lib/reminder-cadence';
import { GET as chaseGET } from '../src/app/api/cron/chase-onboarding/route';

// The virtual clock: every new Date() and Date.now() in the cron, the shared reminder path and this test reads it.
const RealDate = Date;
const RUN0 = RealDate.parse('2027-01-04T14:00:00Z');
let clock = RUN0;
class FixedDate extends RealDate {
  constructor(...a: unknown[]) { if (a.length) super(...(a as [number])); else super(clock); }
  static now() { return clock; }
}
(globalThis as unknown as { Date: DateConstructor }).Date = FixedDate as unknown as DateConstructor;
const STAMP_LAG = 5_000;

const TAG = 'remgap';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
const DAY = 86_400_000;
let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
setupV2Switch.isOn = () => true;
type Result = { courseId: string; sent: boolean; reason: string };
const chase = async (): Promise<Result[]> => {
  const r = await chaseGET(new NextRequest('http://localhost/api/cron/chase-onboarding', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
  return ((await r.json()) as { results: Result[] }).results;
};

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  const inqs = (await prisma.courseInquiry.findMany({ where: { email: { startsWith: TAG } }, select: { id: true } })).map(i => i.id);
  await prisma.inquiryStatusEvent.deleteMany({ where: { inquiryId: { in: inqs } } });
  await prisma.courseInquiry.deleteMany({ where: { id: { in: inqs } } });
  await prisma.sentMessage.deleteMany({ where: { OR: [{ courseId: { in: ids } }, { to: { startsWith: TAG } }] } }).catch(() => {});
  await prisma.setupLink.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

/** A course `day` days into setup (v2) or since it was made (old), with reminders already sent on `sentDays`. */
async function make(n: string, kind: 'v2' | 'old', day: number, sentDays: number[]) {
  const now = Date.now();
  const start = new Date(now - day * DAY);
  const last = sentDays.length ? new Date(now - (day - sentDays[sentDays.length - 1]) * DAY) : null;
  const op = await prisma.courseOperator.create({ data: { name: 'Jo Park', email: MAIL(n), password: 'x', emailVerified: true, lastLoginAt: new Date() } });
  const course = await prisma.course.create({ data: {
    slug: `${TAG}-${n}`, name: `${TAG} ${n}`, city: 'T', state: 'VT', operatorId: op.id, createdAt: start,
    ...(kind === 'v2' ? { setup: { create: { startedAt: start, reminderCount: sentDays.length, lastReminderAt: last } } } : {}),
  } });
  const inq = await prisma.courseInquiry.create({ data: { contactName: 'Jo', contactTitle: 'Owner', email: MAIL(`inq-${n}`), phone: '', courseName: 'x', address: '', city: 'T', state: 'VT', zipCode: '', courseType: 'public', status: 'building', builtCourseId: course.id } });
  if (kind === 'old') {
    for (const d of sentDays) {
      await logReminderSent(course.id, `day${d}`);
      const ev = await prisma.inquiryStatusEvent.findFirstOrThrow({ where: { inquiryId: inq.id }, orderBy: { createdAt: 'desc' } });
      await prisma.inquiryStatusEvent.update({ where: { id: ev.id }, data: { createdAt: new Date(now - (day - d) * DAY) } });
    }
  }
  return { id: course.id, inquiryId: inq.id, n, day, pre: sentDays.length, sentDays: [...sentDays] };
}

/** A reminder that went in the run at `run` is stamped STAMP_LAG after it (the real cron stamps it seconds after
 *  its run starts): lastReminderAt and its SetupReminder row (v2), or its timeline event (old, a database default). */
async function stampLate(c: { id: string; inquiryId: string }, kind: 'v2' | 'old', run: number) {
  const at = new RealDate(run + STAMP_LAG);
  if (kind === 'v2') {
    await prisma.courseSetup.update({ where: { courseId: c.id }, data: { lastReminderAt: at } });
    const r = await prisma.setupReminder.findFirstOrThrow({ where: { courseId: c.id }, orderBy: { sentAt: 'desc' } });
    await prisma.setupReminder.update({ where: { id: r.id }, data: { sentAt: at } });
  } else {
    const ev = await prisma.inquiryStatusEvent.findFirstOrThrow({ where: { inquiryId: c.inquiryId }, orderBy: { createdAt: 'desc' } });
    await prisma.inquiryStatusEvent.update({ where: { id: ev.id }, data: { createdAt: at } });
  }
}

(async () => {
  await cleanup();
  // The reviewer's states, sent on the old 3/7/14 days before the change.
  const fresh = await make('fresh', 'v2', 2.5, []);
  const c5 = await make('day5-one', 'v2', 5, [3]);
  const c10 = await make('day10-two', 'v2', 10, [3, 7]);
  const c65 = await make('day6p5-one', 'v2', 6.5, [3]);
  const old10 = await make('old-day10-two', 'old', 10, [3, 7]);
  const all = [fresh, c5, c10, c65, old10];
  const kindOf = (c: typeof fresh) => (c === old10 ? 'old' : 'v2') as 'v2' | 'old';
  const RUNS = 30;
  const runs: Result[][] = [];
  for (let r = 0; r < RUNS; r++) {
    clock = RUN0 + r * DAY; // exactly 14:00:00 UTC
    const res = await chase();
    runs.push(res);
    for (const c of all) if (res.find(x => x.courseId === c.id)?.sent) { c.sentDays.push(c.day + r); await stampLate(c, kindOf(c), clock); }
  }

  ok('a v2 course at day 2.5 with none sent is sent on the first run', !!runs[0].find(x => x.courseId === fresh.id)?.sent, runs[0].find(x => x.courseId === fresh.id));
  ok('day 6.5 with one sent: sent on the first run, not on the next day', !!runs[0].find(x => x.courseId === c65.id)?.sent && !runs[1].find(x => x.courseId === c65.id)?.sent, [runs[0], runs[1]].map(r => r.find(x => x.courseId === c65.id)));
  for (const c of all) {
    const gaps = c.sentDays.slice(1).map((d, i) => ({ after: i + 1, days: d - c.sentDays[i], least: reminderGapDays(i + 1) }));
    const bad = gaps.filter(g => g.days < g.least);
    // Between two sends both made in the runs (index after-1 is at or past the ones made before), the gap is exact.
    const slipped = gaps.filter(g => g.after - 1 >= c.pre && g.days !== g.least);
    ok(`${c.n}: no two reminders closer than the cadence's gap over ${RUNS} daily runs (sent on days ${c.sentDays.join(', ')})`, bad.length === 0, { sentDays: c.sentDays, bad });
    ok(`${c.n}: once caught up, each gap between two sends in the runs is exactly the cadence's step (none slips a day)`, slipped.length === 0, { sentDays: c.sentDays, slipped });
  }
  ok('every test course got at least one reminder in the runs (the guard delays, never stops)', all.every(c => c.sentDays.length > (c === fresh ? 0 : 1)), all.map(c => [c.n, c.sentDays]));
  const held = runs.flatMap(r => r.filter(x => all.some(c => c.id === x.courseId) && /^gap/.test(x.reason)));
  ok('the guard is what held some of them back (reason "gap")', held.length > 0, held.length);

  await cleanup();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await cleanup().catch(() => {}); await prisma.$disconnect(); process.exit(1); });

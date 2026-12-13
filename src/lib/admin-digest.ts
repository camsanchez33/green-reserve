// ADMIN-DAILY-DIGEST (Cam 2026-12-07, through his ops agent: "A daily admin digest email to Cam (calls today, replies
// waiting, setups stuck, ready to go live, fees missed), so the ops agent's morning brief can include admin data
// without a database login."). One email a day to the admin inbox (lib/contact ADMIN_EMAIL), from
// api/cron/admin-digest.
//
// DIGEST-FOLD (Cam 2026-12-07: one morning email, not two): it is also what the 7 AM morning digest was. That one's
// summary, problems, Needs you, month's money and pipeline counts are read here from the same place as before
// (lib/admin-checks digestInputs) and the old send is retired. Nothing is said twice: a problem about a course listed
// under Replies, Setups stuck or Ready is left to that section, and "Also needs you" is only what Needs you holds
// beyond the problems and the replies.
//
// Every section reads the derivation its admin page already uses, so the email never disagrees with the page:
//   Problems               the hourly check's open AdminAlerts (lib/admin-checks), as the Problems page
//   Calls today            Pipeline's calls strip (lib/outreach-server listCalls), plus check-in calls with live courses
//   Replies waiting on us  lib/inquiry-status queueSignal (yourMove), fed as Overview's Needs attention feeds it
//   Setups stuck           lib/setup-index rows not live and not ready, with no step finished for SETUP_STUCK_DAYS
//   Ready to go live       lib/setup-index readyAt (readyAt AND canGoLive AND not live: course-golive's rule)
//   Also needs you         lib/admin-action-queue rows that are not money problems or inquiries
//   Fees missed yesterday  lib/access-fee counterFeesUncollected over yesterday's Eastern day
//   This month so far      lib/admin-today todayMoney
//   Pipeline               lib/admin-today todayOnboarding's count per stage
//   Card readers to order  lib/reader-orders readersRequestedNotOrdered (READER-1 / READER-LEND): a course asked for
//                          its lent reader and it is not ordered yet. The section is there only while READER_LEND_ON
//                          is on, or while one is still waiting.
//
// No golfer is named: Calls and contacts are business people by name and role only, and a problem whose detail names
// a golfer (lib/admin-checks GOLFER_NAMED_PROBLEM_PREFIXES) goes without its detail, in the email and in the facts the
// summary's model is given.
//
// Time: every outside call is bounded so the run fits the route's 120 s: the setups (Stripe, SETUP_INDEX_TIMEOUT_MS,
// 25 s, then the run fails and the next scheduled run retries), the month's net (Stripe, 15 s, then "Stripe didn't
// answer") run side by side, then the summary (the model, 30 s, no retry, then no summary), then the send.
//
// TEST-2: a test course is in none of it, nor (in the sections built here) an inquiry whose course is a test course or
// one made before outreach started (lib/data-reset OUTREACH_START: those are test data and go with the launch wipe).
//
// Once a day: the day's row (AdminAlert, key `daily-digest:<Eastern day>`) is claimed before sending, so the later
// scheduled runs, a retry or two overlapping runs can't send a second one. A failed send releases the claim, and the
// next scheduled run (vercel.json runs the job several times each morning) sends it. A claim left by a run that died
// before sending is taken over after 20 minutes; one whose email went is never taken over: the mark is retried, and a
// stale claim is first checked against the send record (SentMessage, written by getResend).
import { prisma } from './prisma';
import { REAL_COURSE } from './real-courses';
import { dayKey, startOfPlatformDay, startOfPlatformDaysAgo } from './admin-day';
import { ACTIVE_STATUSES, queueSignal, compareQueue, daysSince } from './inquiry-status';
import { nextCall, overdueCall, isSameEasternDay, fmtCallClock } from './inquiry-call';
import { withNewSetup } from './new-setup';
import { listCalls } from './outreach-server';
import { setupIndex } from './setup-index';
import { counterFeesUncollected } from './access-fee';
import { REMINDER_DAYS } from './reminder-cadence';
import { OUTREACH_START } from './data-reset';
import { digestInputs, factsFrom, digestSummary, digestDetail, type Summarizer, type DigestInputs } from './admin-checks';
import { sendAdminDailyDigest, DAILY_DIGEST_KIND } from './email';
import { readerSwitch } from './reader-switch';
import { formatOpensAt } from './booking-open';
import { readersRequestedNotOrdered } from './reader-orders';
import type { DailyDigest } from './email-staff';

/** A setup is stuck once its owner has finished no step for this many days: the day of the last of the first
 *  reminders (REMINDER-CADENCE: day 2, 4, 7), so every early reminder has gone and nothing moved. */
export const SETUP_STUCK_DAYS = REMINDER_DAYS[REMINDER_DAYS.length - 1];
const CLAIM_KIND = 'daily_digest';
const CLAIM_STALE_MS = 20 * 60_000;
const MARK_TRIES = 3;
/** The setup index asks Stripe about each course waiting on Get paid. Past this the run fails and the next scheduled
 *  run tries again, rather than saying "None" about setups it could not read. */
export const SETUP_INDEX_TIMEOUT_MS = 25_000;
const DAY_MS = 86_400_000;
export const dailyDigestKey = (now: Date) => `daily-digest:${dayKey(now)}`;

/** Pure: an inquiry that is test data (TEST-2), given the ids of the test courses. */
export function isTestInquiry(inq: { createdAt: Date; builtCourseId: string | null }, testCourseIds: Set<string>): boolean {
  return inq.createdAt.getTime() < OUTREACH_START.getTime() || (!!inq.builtCourseId && testCourseIds.has(inq.builtCourseId));
}

/** Pure: when a setup last moved: the latest page stamp, move on the Stripe step (CourseSetup.stripeStepAt),
 *  agreement or ask to go live. A reminder we sent is not the owner's progress. */
export function lastSetupProgress(setup: Record<string, unknown> & { startedAt: Date }, agreementsAt: Date[]): Date {
  let last = setup.startedAt.getTime();
  for (const [k, v] of Object.entries(setup)) if ((k.endsWith('DoneAt') || k === 'readyAt' || k === 'stripeStepAt') && v instanceof Date) last = Math.max(last, v.getTime());
  for (const a of agreementsAt) last = Math.max(last, a.getTime());
  return new Date(last);
}

/** `p`, or a rejection after `ms`. */
function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  p.catch(() => {}); // if the timer wins, a later failure of `p` must not go unhandled
  return Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`${what} took longer than ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(timer));
}

/**
 * Pure: "Also needs you" = Needs you's amber rows that no other section already says.
 * Left out: the red rows (money problems: Problems has them), inquiry rows ('iq-': Replies waiting on us), a row that
 * links what Replies, Setups stuck or Ready lists (`listed`), and a check-in row ('ci-') for a course whose check-in
 * call is under Calls today (`called`). Only a check-in row is dropped for a call today: an overdue agreement
 * ('ag-') or an unanswered message for that same course is a different thing to do and stays.
 */
export function alsoNeeds(rows: DigestInputs['needs']['rows'], listed: Set<string>, called: Set<string>): DailyDigest['needs'] {
  return rows
    .filter(r => r.severity === 'warn' && !r.id.startsWith('iq-') && !listed.has(r.href) && !(r.id.startsWith('ci-') && called.has(r.href)))
    .map(r => ({ who: r.who, why: r.why, days: r.ageDays, href: r.href }));
}

/** Everything the digest says, for the Eastern day containing `now`. Reads only. `summarize`: the summary's writer
 *  (left out: the model when it is set up; null: no summary). */
export async function buildDailyDigest(now = new Date(), opts: { summarize?: Summarizer | null } = {}): Promise<DailyDigest> {
  const dayStart = startOfPlatformDay(now);
  const dayEnd = startOfPlatformDay(new Date(dayStart.getTime() + 36 * 3600_000));
  const yesterday = { gte: startOfPlatformDaysAgo(now, 1), lt: dayStart };

  const [testCourses, callList, checkIns, pipeline, setups, fees, older, readersOwed] = await Promise.all([
    prisma.course.findMany({ where: { isTest: true }, select: { id: true } }),
    listCalls({ canSeeContactDetails: false }, now),
    // Check-in calls are with LIVE courses only (active), never a test or archived one.
    prisma.call.findMany({
      where: { kind: 'checkin', outcome: 'scheduled', scheduledAt: { gte: dayStart, lt: dayEnd }, course: { active: true, archivedAt: null, ...REAL_COURSE } },
      select: { id: true, scheduledAt: true, course: { select: { id: true, name: true, operator: { select: { name: true } } } } },
    }),
    // The same read as Overview's Needs attention (lib/admin-action-queue), so both say the same about an inquiry.
    prisma.courseInquiry.findMany({
      where: { status: { in: ACTIVE_STATUSES } },
      select: {
        id: true, courseName: true, status: true, createdAt: true, builtCourseId: true,
        snoozeUntil: true, nextFollowUpAt: true, callInviteSentAt: true,
        calls: { select: { scheduledAt: true, outcome: true }, where: { kind: 'discovery' } },
        events: { select: { fromStatus: true, toStatus: true, actorName: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
      },
    }),
    within(setupIndex({ seesNames: true, now }), SETUP_INDEX_TIMEOUT_MS, 'Reading the setups'),
    counterFeesUncollected(yesterday),
    // DIGEST-FOLD: what the morning digest read (open problems, Needs you, the month's money, the pipeline).
    digestInputs(now),
    readersRequestedNotOrdered(now),
  ]);
  const testIds = new Set(testCourses.map(c => c.id));

  // ---- Calls today ----
  const todays = callList.upcoming.filter(c => { const at = Date.parse(c.scheduledAt); return at >= dayStart.getTime() && at < dayEnd.getTime(); });
  const callInquiries = todays.length
    ? await prisma.courseInquiry.findMany({ where: { id: { in: todays.map(c => c.inquiryId) } }, select: { id: true, createdAt: true, builtCourseId: true } })
    : [];
  const realCallInquiry = new Set(callInquiries.filter(i => !isTestInquiry(i, testIds)).map(i => i.id));
  const calls = [
    ...todays.filter(c => realCallInquiry.has(c.inquiryId)).map(c => ({
      at: Date.parse(c.scheduledAt), time: fmtCallClock(c.scheduledAt), course: c.courseName, who: c.who.name, role: c.who.role, checkIn: false,
      href: `/admin/inquiries/calls/${c.id}`,
    })),
    ...checkIns.filter(c => c.course).map(c => ({
      at: c.scheduledAt.getTime(), time: fmtCallClock(c.scheduledAt), course: c.course!.name, who: c.course!.operator?.name ?? '', role: 'Owner', checkIn: true,
      href: `/admin/courses/${c.course!.id}`,
    })),
  ].sort((a, b) => a.at - b.at).map(({ at: _at, ...c }) => c);

  // ---- Replies waiting on us ----
  const replies = (await withNewSetup(pipeline.filter(i => !isTestInquiry(i, testIds))))
    .map(inq => ({ inq, signal: queueSignal(inq, now) }))
    .filter(({ inq, signal }) => {
      if (!signal.yourMove) return false;
      // A call booked for today is already under Calls today (queueSignal's "Call today"), unless they also wrote in.
      const callToday = signal.resubmits === 0 && !overdueCall(inq.calls, now) && (() => { const n = nextCall(inq.calls, now); return !!n && isSameEasternDay(n.scheduledAt, now); })();
      return !callToday;
    })
    .sort((a, b) => compareQueue(a.signal, b.signal))
    .map(({ inq, signal }) => ({ course: inq.courseName, reason: signal.reason, days: daysSince(signal.enteredAt, now), href: `/admin/inquiries/${inq.id}` }));

  // ---- Setups: stuck, and ready to go live ----
  const open = setups.filter(r => !r.live);
  const facts = open.length ? await prisma.course.findMany({
    where: { id: { in: open.map(r => r.courseId) }, archivedAt: null, ...REAL_COURSE },
    select: { id: true, firstWentLiveAt: true, setup: true, agreements: { select: { acceptedAt: true } } },
  }) : [];
  const byId = new Map(facts.map(c => [c.id, c]));
  const href = (courseId: string) => `/admin/onboarding/${encodeURIComponent(courseId)}`;
  const ready: DailyDigest['ready'] = [];
  const stuck: DailyDigest['stuck'] = [];
  for (const r of open) {
    const c = byId.get(r.courseId);
    if (!c?.setup) continue; // a test course, an archived one, or gone since the index was read
    if (r.readyAt) { ready.push({ course: r.courseName, days: daysSince(new Date(r.readyAt), now), href: href(r.courseId) }); continue; }
    if (c.firstWentLiveAt) continue; // was live and taken offline: not a setup (the chase cron's rule)
    const days = Math.floor((now.getTime() - lastSetupProgress(c.setup, c.agreements.map(a => a.acceptedAt)).getTime()) / DAY_MS);
    if (days < SETUP_STUCK_DAYS) continue;
    stuck.push({ course: r.courseName, step: r.nextStep ?? 'Go live', done: r.done, total: r.total, days, waitingOn: r.waitingOn, reminders: c.setup.reminderCount, href: href(r.courseId) });
  }
  ready.sort((a, b) => b.days - a.days);
  stuck.sort((a, b) => b.days - a.days);

  // ---- OPENS-LATER: booking pages that open today (set live, the page opens later; REAL_COURSE leaves tests out) ----
  const opening: NonNullable<DailyDigest['opening']> = (await prisma.course.findMany({
    where: { active: true, archivedAt: null, bookingOpensAt: { gte: dayStart, lt: dayEnd }, ...REAL_COURSE },
    select: { id: true, name: true, timezone: true, bookingOpensAt: true }, orderBy: { bookingOpensAt: 'asc' },
  })).map(c => ({ course: c.name, text: formatOpensAt(c.bookingOpensAt!, c.timezone), href: `/admin/courses/${c.id}` }));

  // ---- Fees missed yesterday (counterFeesUncollected already leaves test courses out) ----
  const feeCourses = fees.byCourse.size
    ? await prisma.course.findMany({ where: { id: { in: [...fees.byCourse.keys()] }, ...REAL_COURSE }, select: { id: true, name: true } })
    : [];
  const byCourse = feeCourses
    .map(c => ({ course: c.name, ...fees.byCourse.get(c.id)!, href: `/admin/courses/${c.id}` }))
    .sort((a, b) => b.cents - a.cents);

  // ---- DIGEST-FOLD: the morning digest's sections, each thing once ----
  // A problem about a course or inquiry already listed above is left to that line.
  const listed = new Set([...replies, ...stuck, ...ready].map(r => r.href));
  // digestDetail: a chargeback, failed refund or declined hold names the golfer in its detail; the email never does.
  const problems = older.open.filter(a => !listed.has(a.href)).map(a => ({ title: a.title, detail: digestDetail(a), since: dayKey(a.firstSeenAt), href: a.href || '/admin/problems' }));
  const needs = alsoNeeds(older.needs.rows, listed, new Set(calls.filter(c => c.checkIn).map(c => c.href)));
  const summaryFacts = factsFrom(now, older);
  const summary = await digestSummary(summaryFacts, ...(opts.summarize === undefined ? [] : [opts.summarize]));

  return {
    date: dayKey(now), summary, problems, calls, replies, stuck, stuckDays: SETUP_STUCK_DAYS, ready, needs,
    fees: { day: dayKey(yesterday.gte), rounds: fees.rounds, cents: fees.cents, byCourse },
    money: summaryFacts.money,
    pipeline: older.onboarding.stages.map(s => ({ stage: s.label, count: s.count })),
    ...(opening.length ? { opening } : {}),
    ...(readerSwitch.lendOn() || readersOwed.length ? { readers: readersOwed } : {}),
  };
}

export type DailyDigestOutcome = 'sent' | 'already' | 'failed';
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Mark the day's claim sent. Tried a few times: an unmarked claim whose email went must not look dead. */
async function markSent(key: string, at: Date): Promise<boolean> {
  for (let i = 0; i < MARK_TRIES; i++) {
    try {
      const r = await prisma.adminAlert.updateMany({ where: { key, kind: CLAIM_KIND }, data: { alertedAt: at } });
      if (r.count === 1) return true;
      // The row is gone (deleted under us): put it back, already marked.
      await prisma.adminAlert.create({ data: { key, kind: CLAIM_KIND, title: `Daily admin digest ${key.slice(key.indexOf(':') + 1)}`, firstSeenAt: at, lastSeenAt: at, alertedAt: at } });
      return true;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') continue; // someone re-made the row between the two: mark it on the next try
      console.error(JSON.stringify({ ev: 'admin.daily_digest.mark_retry', attempt: i + 1, error: err instanceof Error ? err.message : String(err) }));
      await wait(200 * (i + 1));
    }
  }
  return false;
}

/** Whether the scheduled digest was recorded as sent since `since` (getResend's send record). */
async function sendRecorded(since: Date): Promise<boolean> {
  return !!(await prisma.sentMessage.findFirst({ where: { kind: DAILY_DIGEST_KIND, channel: 'email', status: 'sent', createdAt: { gte: since } }, select: { id: true } }));
}

/**
 * Claim the day. 'mine' = this run sends; 'already' = sent, or another run is sending.
 * A claim that was never marked sent and is 20+ minutes old is a run that died: it is taken over, unless the send
 * record shows its email went (then it is marked sent here instead, and nothing is sent again).
 */
async function claimDay(key: string, now: Date): Promise<'mine' | 'already'> {
  const row = await prisma.adminAlert.findUnique({ where: { key }, select: { kind: true, alertedAt: true, firstSeenAt: true, lastSeenAt: true } });
  if (!row) {
    try {
      await prisma.adminAlert.create({ data: { key, kind: CLAIM_KIND, title: `Daily admin digest ${dayKey(now)}`, firstSeenAt: now, lastSeenAt: now } });
      return 'mine';
    } catch (err) {
      // The unique key: another run claimed it this instant. Anything else is a real failure.
      if ((err as { code?: string }).code === 'P2002') return 'already';
      throw err;
    }
  }
  if (row.alertedAt || row.kind !== CLAIM_KIND) return 'already';
  if (row.lastSeenAt.getTime() >= now.getTime() - CLAIM_STALE_MS) return 'already';
  if (await sendRecorded(row.firstSeenAt)) {
    await markSent(key, now);
    return 'already';
  }
  const takenOver = await prisma.adminAlert.updateMany({ where: { key, kind: CLAIM_KIND, alertedAt: null, lastSeenAt: row.lastSeenAt }, data: { lastSeenAt: now } });
  return takenOver.count === 1 ? 'mine' : 'already';
}

/** Build and send today's digest, once per Eastern day. `send` and `summarize` are swapped in tests. Never throws. */
export async function runDailyDigest(now = new Date(), send: (d: DailyDigest) => Promise<void> = sendAdminDailyDigest, opts: { summarize?: Summarizer | null } = {}): Promise<{ outcome: DailyDigestOutcome; digest?: DailyDigest; error?: string }> {
  const key = dailyDigestKey(now);
  let claimed = false;
  let digest: DailyDigest;
  try {
    if (await claimDay(key, now) === 'already') return { outcome: 'already' };
    claimed = true;
    digest = await buildDailyDigest(now, opts);
    await send(digest);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    // Nothing went out: release the claim so the next scheduled run sends it.
    if (claimed) await prisma.adminAlert.deleteMany({ where: { key, kind: CLAIM_KIND, alertedAt: null } }).catch(() => {});
    console.error(JSON.stringify({ ev: 'admin.daily_digest.fail', error }));
    return { outcome: 'failed', error };
  }
  // It went out. From here the claim is never released, whatever happens to the bookkeeping.
  if (!(await markSent(key, now))) console.error(JSON.stringify({ ev: 'admin.daily_digest.mark_fail', key }));
  return { outcome: 'sent', digest };
}

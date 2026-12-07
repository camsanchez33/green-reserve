// ADMIN-DAILY-DIGEST (Cam 2026-12-07, through his ops agent: "A daily admin digest email to Cam (calls today, replies
// waiting, setups stuck, ready to go live, fees missed), so the ops agent's morning brief can include admin data
// without a database login."). One email a day to the admin inbox (lib/contact ADMIN_EMAIL), from
// api/cron/admin-digest. It is NOT the 7 AM morning digest (lib/admin-checks runMorningDigest: problems, Needs you,
// the month's money); this one is the day's work list, and it goes first.
//
// Every section reads the derivation its admin page already uses, so the email never disagrees with the page:
//   Calls today            Pipeline's calls strip (lib/outreach-server listCalls), plus check-in calls with live courses
//   Replies waiting on us  lib/inquiry-status queueSignal (yourMove), fed as Overview's Needs attention feeds it
//   Setups stuck           lib/setup-index rows not live and not ready, with no step finished for SETUP_STUCK_DAYS
//   Ready to go live       lib/setup-index readyAt (readyAt AND canGoLive AND not live: course-golive's rule)
//   Fees missed yesterday  lib/access-fee counterFeesUncollected over yesterday's Eastern day
//
// TEST-2: a test course is in none of it, nor an inquiry whose course is a test course, nor an inquiry made before
// outreach started (lib/data-reset OUTREACH_START: those are test data and go with the launch wipe).
//
// Once a day: the day's row (AdminAlert, key `daily-digest:<Eastern day>`) is claimed before sending, so a cron retry
// or two overlapping runs can't both send. A failed send releases the claim; a claim left by a run that died is taken
// over after 20 minutes. The same guard as the morning digest.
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
import { sendAdminDailyDigest } from './email';
import type { DailyDigest } from './email-staff';

/** A setup is stuck once its owner has finished no step for this many days: the day of the last of the first
 *  reminders (REMINDER-CADENCE: day 2, 4, 7), so every early reminder has gone and nothing moved. */
export const SETUP_STUCK_DAYS = REMINDER_DAYS[REMINDER_DAYS.length - 1];
const CLAIM_KIND = 'daily_digest';
const CLAIM_STALE_MS = 20 * 60_000;
const DAY_MS = 86_400_000;
export const dailyDigestKey = (now: Date) => `daily-digest:${dayKey(now)}`;

/** Pure: an inquiry that is test data (TEST-2), given the ids of the test courses. */
export function isTestInquiry(inq: { createdAt: Date; builtCourseId: string | null }, testCourseIds: Set<string>): boolean {
  return inq.createdAt.getTime() < OUTREACH_START.getTime() || (!!inq.builtCourseId && testCourseIds.has(inq.builtCourseId));
}

/** Pure: when the owner last finished something in setup: the latest page stamp, agreement or ask to go live. */
export function lastSetupProgress(setup: Record<string, unknown> & { startedAt: Date }, agreementsAt: Date[]): Date {
  let last = setup.startedAt.getTime();
  for (const [k, v] of Object.entries(setup)) if ((k.endsWith('DoneAt') || k === 'readyAt') && v instanceof Date) last = Math.max(last, v.getTime());
  for (const a of agreementsAt) last = Math.max(last, a.getTime());
  return new Date(last);
}

/** Everything the digest says, for the Eastern day containing `now`. Reads only. */
export async function buildDailyDigest(now = new Date()): Promise<DailyDigest> {
  const dayStart = startOfPlatformDay(now);
  const dayEnd = startOfPlatformDay(new Date(dayStart.getTime() + 36 * 3600_000));
  const yesterday = { gte: startOfPlatformDaysAgo(now, 1), lt: dayStart };

  const [testCourses, callList, checkIns, pipeline, setups, fees] = await Promise.all([
    prisma.course.findMany({ where: { isTest: true }, select: { id: true } }),
    listCalls({ canSeeContactDetails: false }, now),
    prisma.call.findMany({
      where: { kind: 'checkin', outcome: 'scheduled', scheduledAt: { gte: dayStart, lt: dayEnd }, course: { archivedAt: null, ...REAL_COURSE } },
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
    setupIndex({ seesNames: true, now }),
    counterFeesUncollected(yesterday),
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

  // ---- Fees missed yesterday (counterFeesUncollected already leaves test courses out) ----
  const feeCourses = fees.byCourse.size
    ? await prisma.course.findMany({ where: { id: { in: [...fees.byCourse.keys()] }, ...REAL_COURSE }, select: { id: true, name: true } })
    : [];
  const byCourse = feeCourses
    .map(c => ({ course: c.name, ...fees.byCourse.get(c.id)!, href: `/admin/courses/${c.id}` }))
    .sort((a, b) => b.cents - a.cents);

  return {
    date: dayKey(now), calls, replies, stuck, stuckDays: SETUP_STUCK_DAYS, ready,
    fees: { day: dayKey(yesterday.gte), rounds: fees.rounds, cents: fees.cents, byCourse },
  };
}

export type DailyDigestOutcome = 'sent' | 'already' | 'failed';

/** Build and send today's digest, once per Eastern day. `send` is swapped in tests. Never throws. */
export async function runDailyDigest(now = new Date(), send: (d: DailyDigest) => Promise<void> = sendAdminDailyDigest): Promise<{ outcome: DailyDigestOutcome; digest?: DailyDigest; error?: string }> {
  const key = dailyDigestKey(now);
  let claimed = false;
  let sent = false;
  try {
    // A claim left by a run that was killed mid-send (never marked sent, 20+ minutes old) is taken over.
    const takenOver = await prisma.adminAlert.updateMany({ where: { key, kind: CLAIM_KIND, alertedAt: null, lastSeenAt: { lt: new Date(now.getTime() - CLAIM_STALE_MS) } }, data: { lastSeenAt: now } });
    if (takenOver.count !== 1) {
      try {
        await prisma.adminAlert.create({ data: { key, kind: CLAIM_KIND, title: `Daily admin digest ${dayKey(now)}`, firstSeenAt: now, lastSeenAt: now } });
      } catch (err) {
        // The unique key: today's is sent or being sent. Anything else is a real failure.
        if ((err as { code?: string }).code === 'P2002') return { outcome: 'already' };
        throw err;
      }
    }
    claimed = true;
    const digest = await buildDailyDigest(now);
    await send(digest);
    sent = true;
    await prisma.adminAlert.update({ where: { key }, data: { alertedAt: now } });
    return { outcome: 'sent', digest };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    if (sent) {
      // It went out; only the bookkeeping failed. Never release, or it would send twice.
      console.error(JSON.stringify({ ev: 'admin.daily_digest.mark_fail', error }));
      return { outcome: 'sent' };
    }
    // Release the claim so a re-run can send it.
    if (claimed) await prisma.adminAlert.deleteMany({ where: { key, kind: CLAIM_KIND, alertedAt: null } }).catch(() => {});
    console.error(JSON.stringify({ ev: 'admin.daily_digest.fail', error }));
    return { outcome: 'failed', error };
  }
}

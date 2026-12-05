import { NextRequest, NextResponse } from 'next/server';
import { cronAuthFailure } from '@/lib/cron-auth';
import { cronRoute } from '@/lib/cron-log';
import { prisma } from '@/lib/prisma';
import { sendOnboardingChaseEmail } from '@/lib/email';
import { getApprovalState } from '@/lib/approval-state';
import { getCourseTimeline, isRemindersPaused, lastReminderSentAt, reminderSentCount, logReminderSent } from '@/lib/course-timeline';
import { agreementStatus } from '@/lib/agreement-gate';
import { setupV2Switch } from '@/lib/onboarding-switch';
import { sendSetupReminder, REMIND_EVERY_MS } from '@/lib/setup-remind';
import { reminderDueDay, reminderNotDue } from '@/lib/reminder-cadence';

// A-05 item 4b — auto-chase reminders for courses that haven't finished
// onboarding: on lib/reminder-cadence's days (REMINDER-CADENCE, Cam 2026-12-05: day 2, 4 and 7 after the course
// record was created, then weekly; was 3, 7, 14).
// Stops the instant the course goes active (that's "completion" here — the
// last checklist step). Per-course kill switch via course-timeline markers.
// Runs once daily (Vercel Hobby cron cap).
//
// AGREEMENT = GO-LIVE GATE item 3 — a SEPARATE, narrower chase also covers
// already-LIVE legacy courses whose operator predates the clickwrap: same
// cadence/pause switch, but the only possible remaining step is accepting
// the agreement (everything else is already done, by definition of being
// live), and "completion" here is acceptance, not going active.
//
// Onboarding v2 (PR 7, only while SETUP_V2_ON is on, lib/onboarding-switch): a course with a CourseSetup row is
// chased through lib/setup-remind's sendSetupReminder, the one path admin's "Email them a reminder" uses: the step
// named is setupV2Progress's next (from real data), at most one reminder per 24 hours across admin and cron (the
// CourseSetup claim), and a fresh setup link only for an owner who has never used one. The same cadence as
// below, counted from CourseSetup.startedAt and reminderCount (admin's presses count too), the same pause marker,
// and, like the old rule, no chase for a course with no linked inquiry (it has no timeline, so it couldn't be
// paused; admin's own "Email them a reminder" still works for it). A course that has been live before (taken
// offline since) is never chased. One course failing is logged and the run goes on. Every other course is chased
// exactly as before.
// The days and the gap are lib/reminder-cadence's (the admin card shows the same constants): due on the cadence's day
// AND at least the cadence's own step after the last reminder of any kind (reminderNotDue), so a course part-way
// through when the cadence changed never gets two a day apart. Index = reminders already sent.
const thresholdFor = reminderDueDay;

function daysBetween(a: Date, b: Date) {
  return (a.getTime() - b.getTime()) / 86400000;
}

function isDue(events: Awaited<ReturnType<typeof getCourseTimeline>>, createdAt: Date, now: Date): { due: false; reason: string } | { due: true; nextThreshold: number } {
  if (!events) return { due: false, reason: 'no linked inquiry' };
  if (isRemindersPaused(events)) return { due: false, reason: 'paused' };
  const lastSent = lastReminderSentAt(events);
  if (lastSent && daysBetween(now, lastSent) < 1) return { due: false, reason: 'sent today' };
  const count = reminderSentCount(events);
  const nextThreshold = thresholdFor(count);
  const why = reminderNotDue({ startedAt: createdAt.getTime(), count, lastAt: lastSent?.getTime() ?? null }, now.getTime());
  if (why) return { due: false, reason: why };
  return { due: true, nextThreshold };
}

type V2Setup = { startedAt: Date; reminderCount: number; lastReminderAt: Date | null };

/** One v2 course: never live, linked to an inquiry, not paused, due by the cadence, not reminded in the last 24 hours, then the shared reminder. */
async function chaseV2(courseId: string, setup: V2Setup, firstWentLiveAt: Date | null, now: Date): Promise<{ courseId: string; sent: boolean; reason: string }> {
  if (firstWentLiveAt) return { courseId, sent: false, reason: 'was live' };
  const events = await getCourseTimeline(courseId);
  if (!events) return { courseId, sent: false, reason: 'no linked inquiry' };
  if (isRemindersPaused(events)) return { courseId, sent: false, reason: 'paused' };
  if (setup.lastReminderAt && now.getTime() - setup.lastReminderAt.getTime() < REMIND_EVERY_MS) return { courseId, sent: false, reason: 'sent today' };
  const nextThreshold = thresholdFor(setup.reminderCount);
  const why = reminderNotDue({ startedAt: setup.startedAt.getTime(), count: setup.reminderCount, lastAt: setup.lastReminderAt?.getTime() ?? null }, now.getTime());
  if (why) return { courseId, sent: false, reason: why };
  // A course whose owner pressed We're ready to go live (and nothing blocks) is refused there as nothing_left.
  const r = await sendSetupReminder(courseId, { sentBy: null });
  if (r.ok) return { courseId, sent: true, reason: `setup day${nextThreshold}: ${r.nextStep}${r.newLink ? ', new link' : ''}` };
  if (r.reason === 'send_failed') console.error('chase-onboarding setup reminder failed for', courseId, r.error);
  return { courseId, sent: false, reason: r.reason === 'too_soon' ? 'sent today' : r.reason };
}

export const GET = cronRoute('chase-onboarding', async (req: NextRequest) => {
  // cronRoute authorises before logging; the check stays here too so every
  // cron route is visibly guarded on its own.
  const denied = cronAuthFailure(req);
  if (denied) return denied;

  const now = new Date();
  const results: { courseId: string; sent: boolean; reason: string }[] = [];
  const v2On = setupV2Switch.isOn();

  const preLive = await prisma.course.findMany({
    where: { active: false, archivedAt: null, operatorId: { not: null } },
    include: {
      operator: { select: { name: true, email: true, emailVerified: true } },
      schedules: { select: { id: true }, take: 1 },
      setup: { select: { startedAt: true, reminderCount: true, lastReminderAt: true } },
    },
  });

  for (const course of preLive) {
    if (!course.operator) continue;
    if (v2On && course.setup) {
      try {
        results.push(await chaseV2(course.id, course.setup, course.firstWentLiveAt, now));
      } catch (e) {
        console.error('chase-onboarding setup reminder failed for', course.id, e);
        results.push({ courseId: course.id, sent: false, reason: 'failed' });
      }
      continue;
    }
    const events = await getCourseTimeline(course.id);
    const status = isDue(events, course.createdAt, now);
    if (!status.due) { results.push({ courseId: course.id, sent: false, reason: status.reason }); continue; }

    const approval = await getApprovalState(course.id);
    const remainingSteps: string[] = [];
    if (!course.operator.emailVerified) remainingSteps.push('Verify your account email');
    if (approval.status !== 'approved') remainingSteps.push('Approve your page (check your email for the preview)');
    if (!course.stripeAccountActive) remainingSteps.push('Connect payments with Stripe');
    if (course.schedules.length === 0) remainingSteps.push('Set your tee time schedule and pricing');
    // AG-2: every signable document, not just the Operator Agreement.
    const agreements = await agreementStatus(course.id);
    if (agreements.missing.length > 0) remainingSteps.push(`Sign the agreements (${agreements.missing.join(', ')})`);
    if (remainingSteps.length === 0) remainingSteps.push('Go live from your dashboard');

    try {
      await sendOnboardingChaseEmail({ operatorName: course.operator.name, operatorEmail: course.operator.email, courseName: course.name, remainingSteps });
      await logReminderSent(course.id, `day${status.nextThreshold}`);
      results.push({ courseId: course.id, sent: true, reason: `day${status.nextThreshold}` });
    } catch (e) {
      console.error('chase-onboarding send failed for', course.id, e);
      results.push({ courseId: course.id, sent: false, reason: 'send failed' });
    }
  }

  // Legacy live courses missing only the agreement.
  const live = await prisma.course.findMany({
    where: { active: true, archivedAt: null, operatorId: { not: null } },
    include: { operator: { select: { name: true, email: true } } },
  });

  for (const course of live) {
    if (!course.operator) continue;
    const events = await getCourseTimeline(course.id);
    // AG-2: the table is the record — legacy lines were migrated into it.
    const agreements = await agreementStatus(course.id);
    // Only an unsigned Operator Agreement makes a live course look unfinished.
    // A Brand License (new in v2026-11) or a re-sign still inside its window is
    // asked for by the dashboard banner, never by a "still waiting to go live"
    // email to a course that is already live (review 2026-10-19).
    const oa = agreements.documents.find(d => d.document === 'operator_agreement');
    if (!oa || oa.signed) continue;
    const status = isDue(events, course.createdAt, now);
    if (!status.due) { results.push({ courseId: course.id, sent: false, reason: status.reason }); continue; }

    try {
      await sendOnboardingChaseEmail({ operatorName: course.operator.name, operatorEmail: course.operator.email, courseName: course.name, remainingSteps: [`Sign the agreements (${agreements.missing.join(', ')})`] });
      await logReminderSent(course.id, `day${status.nextThreshold}`);
      results.push({ courseId: course.id, sent: true, reason: `day${status.nextThreshold} (legacy agreement)` });
    } catch (e) {
      console.error('chase-onboarding (legacy agreement) send failed for', course.id, e);
      results.push({ courseId: course.id, sent: false, reason: 'send failed' });
    }
  }

  return NextResponse.json({ processed: preLive.length + live.length, results });
});

// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"; behind SETUP_V2_ON in
// lib/onboarding-switch): the ONE way a setup reminder goes to a course owner. Admin's "Email them a reminder"
// (POST /api/admin/course-setup action remind, PR 2) and the chase cron (api/cron/chase-onboarding, PR 7) both
// call it, so the two can never send different emails or break each other's limit.
//
// It emails the owner the step they are on (lib/setup-steps' next, built from real data by lib/course-golive's
// setupFacts), at most once per REMIND_EVERY_MS per course: the slot is claimed in CourseSetup (lastReminderAt,
// reminderCount) under withSetupLinkLock BEFORE sending, so two presses, or a press and the cron, send one. An
// owner who has never used a setup link (and never signed in) gets a fresh one, because a stored link can't be
// re-sent (only its hash is kept); everyone else gets a plain link to /dashboard/setup. A failed send gives the
// slot back and revokes the link minted for it; a sent one revokes the owner's older unused links.
// The reminder pause (the course timeline's REMINDERS_PAUSED marker) is the cron's to check: an admin's own press
// is never paused.
import { prisma } from './prisma';
import { setupFacts } from './course-golive';
import { issueSetupLinkV2, revokeEarlierSetupLinks, revokeSetupLinks, withSetupLinkLock, recipientHasPassword, SETUP_V2_LINK_DAYS } from './setup-link';
import { sendSetupReminderEmail } from './email';
import { emailSite } from './email-layout';

export const REMIND_EVERY_MS = 24 * 60 * 60 * 1000;

export type RemindResult =
  | { ok: true; sentTo: string; nextStep: string; newLink: boolean }
  | { ok: false; reason: 'not_found' | 'no_owner' | 'nothing_left' | 'too_soon' | 'send_failed'; status: number; error: string };

/** `sentBy`: the admin who pressed it, or null for the cron. */
export async function sendSetupReminder(courseId: unknown, opts: { sentBy: string | null }): Promise<RemindResult> {
  if (typeof courseId !== 'string' || !courseId) return { ok: false, reason: 'not_found', status: 404, error: 'Not found' };
  const course = await prisma.course.findFirst({ where: { id: courseId, setup: { isNot: null } }, select: { id: true, name: true, operatorId: true, operator: { select: { email: true, lastLoginAt: true } }, setup: { select: { readyAt: true } } } });
  if (!course) return { ok: false, reason: 'not_found', status: 404, error: 'Not found' };
  if (!course.operatorId || !course.operator) return { ok: false, reason: 'no_owner', status: 400, error: 'This course has no owner login' };
  const facts = await setupFacts(course.id);
  // The owner pressed We're ready to go live and nothing blocks: the next move is GreenReserve's Set live, not
  // theirs (Cam 2026-12-03). If something broke since the press, they are reminded as usual (review).
  if (course.setup?.readyAt && facts?.progress?.canGoLive && !facts.live) return { ok: false, reason: 'nothing_left', status: 400, error: 'They are ready to go live. Nothing is left for them to do.' };
  const next = facts?.progress?.next;
  if (!facts?.progress || facts.live || !next) return { ok: false, reason: 'nothing_left', status: 400, error: 'Nothing is left for them to do.' };
  const operatorId = course.operatorId;
  const operator = course.operator;
  const recipient = { operatorId };

  // Claimed before sending, so two presses at once send one reminder. An owner who has never used a link gets a
  // fresh one (a stored link can't be re-sent: only its hash is kept).
  const now = new Date();
  type Claim = { ok: false } | { ok: true; before: Date | null; link: Awaited<ReturnType<typeof issueSetupLinkV2>> | null };
  const claim: Claim = await withSetupLinkLock(course.id, recipient, async tx => {
    const before = (await tx.courseSetup.findUniqueOrThrow({ where: { courseId: course.id }, select: { lastReminderAt: true } })).lastReminderAt;
    const c = await tx.courseSetup.updateMany({
      where: { courseId: course.id, OR: [{ lastReminderAt: null }, { lastReminderAt: { lte: new Date(now.getTime() - REMIND_EVERY_MS) } }] },
      data: { lastReminderAt: now, reminderCount: { increment: 1 } },
    });
    if (c.count !== 1) return { ok: false };
    const usedOne = !!operator.lastLoginAt || (await recipientHasPassword(course.id, recipient, tx));
    const link = usedOne ? null : await issueSetupLinkV2(course.id, recipient, { sentBy: opts.sentBy, revokeEarlier: false, now, db: tx });
    return { ok: true, before, link };
  });
  if (!claim.ok) return { ok: false, reason: 'too_soon', status: 429, error: 'A reminder already went in the last 24 hours.' };
  const { link } = claim;
  try {
    await sendSetupReminderEmail({
      to: operator.email, courseName: course.name, nextStep: next.label,
      url: link ? link.url : `${emailSite()}/dashboard/setup`, linkDays: link ? SETUP_V2_LINK_DAYS : null, courseId: course.id,
    });
  } catch (err) {
    // Not sent: the reminder is not counted, and a link minted for it never works.
    await withSetupLinkLock(course.id, recipient, async tx => {
      await tx.courseSetup.updateMany({ where: { courseId: course.id, lastReminderAt: now }, data: { lastReminderAt: claim.before, reminderCount: { decrement: 1 } } });
      if (link) await revokeSetupLinks({ id: link.linkId, courseId: course.id }, new Date(), tx);
    });
    return { ok: false, reason: 'send_failed', status: 502, error: `The email didn’t send (${err instanceof Error ? err.message : 'unknown error'}). Try again.` };
  }
  if (link) await withSetupLinkLock(course.id, recipient, tx => revokeEarlierSetupLinks(link.linkId, now, tx));
  return { ok: true, sentTo: operator.email, nextStep: next.label, newLink: !!link };
}

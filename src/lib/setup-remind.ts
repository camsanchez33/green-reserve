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
//
// REMINDER-HISTORY (Cam 2026-12-05: "I should be able to see what the message is sending and what it is going to
// send"): a reminder that went is kept as one SetupReminder row (who, the step, to whom, the subject and the plain
// text exactly as sent with the link replaced by "[setup link]"), written after the send succeeded; a failed send
// writes none. nextReminderPreview builds the next one with the same email builder and the same stop rules, so the
// admin card shows what the owner will get.
//
// Cam 2026-12-06: each reminder does a different job by its place in the count (lib/reminder-cadence reminderJob:
// a nudge, what's waiting, a call offer by reply, then weekly). The send takes its number under the
// lock as it claims the slot; the preview takes the count plus one, so the card still shows the words that go.
import { prisma } from './prisma';
import { setupFacts } from './course-golive';
import { issueSetupLinkV2, revokeEarlierSetupLinks, revokeSetupLinks, withSetupLinkLock, recipientHasPassword, SETUP_V2_LINK_DAYS } from './setup-link';
import { sendSetupReminderEmail } from './email';
import { setupReminderEmail } from './email-staff';
import { emailSite } from './email-layout';

type SetupFacts = Awaited<ReturnType<typeof setupFacts>>;

export const REMIND_EVERY_MS = 24 * 60 * 60 * 1000;
/** What a kept reminder (and the preview) shows in place of the link: a setup link's token is never stored. */
export const LINK_PLACEHOLDER = '[setup link]';

/** The text with every exact copy of `url` replaced by LINK_PLACEHOLDER. As a fallback it also replaces any
 *  remaining one-time setup link (an address containing "/setup?t=<token>", lib/setup-link setupLinkUrl), in case
 *  the builder wrote the address differently from `url`. Other links in the text are left as they are. */
export const redactLink = (text: string, url: string) =>
  (url ? text.split(url).join(LINK_PLACEHOLDER) : text).replace(/\S*\/setup\?t=[A-Za-z0-9_-]+/g, LINK_PLACEHOLDER);

export type RemindResult =
  | { ok: true; sentTo: string; nextStep: string; newLink: boolean }
  | { ok: false; reason: 'not_found' | 'no_owner' | 'nothing_left' | 'too_soon' | 'send_failed'; status: number; error: string };

type Refusal = Extract<RemindResult, { ok: false }>;
type Step = { n: number; key: string; label: string };
type Target = { course: { id: string; name: string }; operatorId: string; operator: { email: string; lastLoginAt: Date | null }; next: Step; done: number; total: number; reminderCount: number };

/** The course, its owner and the step a reminder would name, or why none can go (the one set of stop rules for a
 *  send and for the preview). */
async function reminderTarget(courseId: unknown, known?: SetupFacts | null): Promise<{ ok: true; t: Target } | Refusal> {
  if (typeof courseId !== 'string' || !courseId) return { ok: false, reason: 'not_found', status: 404, error: 'Not found' };
  const course = await prisma.course.findFirst({ where: { id: courseId, setup: { isNot: null } }, select: { id: true, name: true, operatorId: true, operator: { select: { email: true, lastLoginAt: true } }, setup: { select: { readyAt: true, reminderCount: true } } } });
  if (!course) return { ok: false, reason: 'not_found', status: 404, error: 'Not found' };
  if (!course.operatorId || !course.operator) return { ok: false, reason: 'no_owner', status: 400, error: 'This course has no owner login' };
  const facts = known !== undefined ? known : await setupFacts(course.id);
  // The owner pressed We're ready to go live and nothing blocks: the next move is GreenReserve's Set live, not
  // theirs (Cam 2026-12-03). If something broke since the press, they are reminded as usual (review).
  if (course.setup?.readyAt && facts?.progress?.canGoLive && !facts.live) return { ok: false, reason: 'nothing_left', status: 400, error: 'They are ready to go live. Nothing is left for them to do.' };
  const next = facts?.progress?.next;
  if (!facts?.progress || facts.live || !next) return { ok: false, reason: 'nothing_left', status: 400, error: 'Nothing is left for them to do.' };
  // READER-1: the step they are on is Waiting on someone else, so there is nothing to remind them of. In practice
  // that is step 6 while their card reader is on its way (the facts read it from the database), for the cron, a
  // manual send and the preview alike. It does NOT stop reminders while Stripe reviews their details: Get paid is
  // Waiting only when the caller's facts were read from Stripe (stripeStarted), which the cron and a send don't do.
  if (facts.progress.steps.find(s => s.key === next.key)?.state === 'waiting') return { ok: false, reason: 'nothing_left', status: 400, error: 'Nothing is left for them to do right now. This step is waiting on someone else.' };
  return { ok: true, t: { course: { id: course.id, name: course.name }, operatorId: course.operatorId, operator: course.operator, next, done: facts.progress.done, total: facts.progress.total, reminderCount: course.setup?.reminderCount ?? 0 } };
}

export type ReminderPreview = { stepKey: string; stepLabel: string; to: string; newLink: boolean; subject: string; text: string };

/** The words a reminder is built from that are not the link: which reminder it is (Cam 2026-12-06, each does a
 *  different job) and the steps done. One place, so the preview and the send can't differ. */
const wording = (t: Target, reminderNumber: number) => ({
  courseName: t.course.name, nextStep: t.next.label, reminderNumber, done: t.done, total: t.total,
});

/** The reminder the owner would get next, built by the same email builder for the step they are on now, with
 *  LINK_PLACEHOLDER in place of the link; null when none would go (the send's own stop rules). Reads only.
 *  `facts`: the course's setupFacts when the caller already has them (saves a second Stripe read). */
export async function nextReminderPreview(courseId: string, facts?: SetupFacts | null): Promise<ReminderPreview | null> {
  const r = await reminderTarget(courseId, facts);
  if (!r.ok) return null;
  const { course, operatorId, operator, next } = r.t;
  // As the send: an owner who has never used a link (and never signed in) gets a fresh one.
  const newLink = !(operator.lastLoginAt || (await recipientHasPassword(course.id, { operatorId })));
  // Built with a stand-in address (the builder keeps only real links) and redacted exactly as a sent one is.
  const url = `${emailSite()}/dashboard/setup`;
  // The next one is the course's count plus one, as the send claims it.
  const e = setupReminderEmail({ ...wording(r.t, r.t.reminderCount + 1), url, linkDays: newLink ? SETUP_V2_LINK_DAYS : null });
  return { stepKey: next.key, stepLabel: next.label, to: operator.email, newLink, subject: redactLink(e.subject, url), text: redactLink(e.text, url) };
}

/** The course's kept reminders, newest first. */
/** How many reminders the course has kept in all (the history returns only the latest). */
export const reminderTotal = (courseId: string) => prisma.setupReminder.count({ where: { courseId } });

export function reminderHistory(courseId: string, take = 20) {
  return prisma.setupReminder.findMany({
    where: { courseId }, orderBy: { sentAt: 'desc' }, take,
    select: { id: true, sentAt: true, sentBy: true, sentByName: true, stepKey: true, stepLabel: true, to: true, subject: true, text: true, newLink: true },
  });
}

/** `sentBy`: the admin who pressed it (and `sentByName`, their name), or null for the cron. */
export async function sendSetupReminder(courseId: unknown, opts: { sentBy: string | null; sentByName?: string | null }): Promise<RemindResult> {
  const target = await reminderTarget(courseId);
  if (!target.ok) return target;
  const { course, operatorId, operator, next } = target.t;
  const recipient = { operatorId };

  // Claimed before sending, so two presses at once send one reminder. An owner who has never used a link gets a
  // fresh one (a stored link can't be re-sent: only its hash is kept).
  const now = new Date();
  type Claim = { ok: false } | { ok: true; before: Date | null; number: number; link: Awaited<ReturnType<typeof issueSetupLinkV2>> | null };
  const claim: Claim = await withSetupLinkLock(course.id, recipient, async tx => {
    const row = await tx.courseSetup.findUniqueOrThrow({ where: { courseId: course.id }, select: { lastReminderAt: true, reminderCount: true } });
    const before = row.lastReminderAt;
    const c = await tx.courseSetup.updateMany({
      where: { courseId: course.id, OR: [{ lastReminderAt: null }, { lastReminderAt: { lte: new Date(now.getTime() - REMIND_EVERY_MS) } }] },
      data: { lastReminderAt: now, reminderCount: { increment: 1 } },
    });
    if (c.count !== 1) return { ok: false };
    const usedOne = !!operator.lastLoginAt || (await recipientHasPassword(course.id, recipient, tx));
    const link = usedOne ? null : await issueSetupLinkV2(course.id, recipient, { sentBy: opts.sentBy, revokeEarlier: false, now, db: tx });
    // This reminder's place in the count (read under the lock, so it is the one just claimed).
    return { ok: true, before, number: row.reminderCount + 1, link };
  });
  if (!claim.ok) return { ok: false, reason: 'too_soon', status: 429, error: 'A reminder already went in the last 24 hours.' };
  const { link } = claim;
  const url = link ? link.url : `${emailSite()}/dashboard/setup`;
  let sentMail: { subject: string; text: string };
  try {
    sentMail = await sendSetupReminderEmail({
      ...wording(target.t, claim.number), to: operator.email,
      url, linkDays: link ? SETUP_V2_LINK_DAYS : null, courseId: course.id,
    });
  } catch (err) {
    // Not sent: the reminder is not counted, and a link minted for it never works.
    await withSetupLinkLock(course.id, recipient, async tx => {
      await tx.courseSetup.updateMany({ where: { courseId: course.id, lastReminderAt: now }, data: { lastReminderAt: claim.before, reminderCount: { decrement: 1 } } });
      if (link) await revokeSetupLinks({ id: link.linkId, courseId: course.id }, new Date(), tx);
    });
    return { ok: false, reason: 'send_failed', status: 502, error: `The email didn’t send (${err instanceof Error ? err.message : 'unknown error'}). Try again.` };
  }
  // Kept once it went (before the older links are turned off below), at the time its slot was claimed
  // (lastReminderAt), the link redacted. The email has gone and
  // is counted either way, so a failed write is logged, never reported as a failed send.
  try {
    await prisma.setupReminder.create({ data: {
      courseId: course.id, sentAt: now, sentBy: opts.sentBy, sentByName: opts.sentBy ? opts.sentByName ?? null : null,
      stepKey: next.key, stepLabel: next.label, to: operator.email,
      subject: redactLink(sentMail.subject, url), text: redactLink(sentMail.text, url), newLink: !!link,
    } });
  } catch (err) {
    console.error('setup reminder sent but not kept for', course.id, err instanceof Error ? err.message : err);
  }
  // After the record, so a failure here can never lose it.
  if (link) await withSetupLinkLock(course.id, recipient, tx => revokeEarlierSetupLinks(link.linkId, now, tx));
  return { ok: true, sentTo: operator.email, nextStep: next.label, newLink: !!link };
}

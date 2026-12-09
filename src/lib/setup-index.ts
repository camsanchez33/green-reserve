// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"; behind SETUP_V2_ON): the
// /admin/onboarding index (PR 6) reads this through GET /api/admin/course-setup?list=1. One row per course with a
// CourseSetup row: x of 7, the next step, who it waits on, when it started, live.
//
// One database read for every course (setupFacts' own select, lib/course-golive SETUP_FACTS_SELECT, plus the
// Operator Agreement rows), and at most one more for the current agreement version's reacceptBy; progress is the
// same pure setupProgressFor setupFacts uses, so the index never disagrees with the Setup tab. Stripe is asked
// (lib/setup-owner stripeStartedFor, in parallel, never throws) only for courses whose next step is Get paid and
// that have a connected account not yet active, so "waiting on Stripe" is the owner frame's own rule.
//
// Agreements: the go-live gate's rule (lib/agreement-gate hasAcceptedAgreement) on the rows read here: a row for
// the current version, or an older one whose current version asks no re-acceptance or not yet. The gate's last
// fallback, a legacy timeline line from before AG-1, is not read: every v2 course was made after AG-1, so it
// can only have signed through AgreementAcceptance. This is a display; goLive() always runs the real gate.
import { isPubliclyBookable, formatOpensAt } from './booking-open';
import { prisma } from './prisma';
import { currentVersion } from './agreements';
import { SETUP_FACTS_SELECT, setupProgressFor } from './course-golive';
import { stripeStartedFor } from './setup-owner';

export type SetupIndexRow = {
  courseId: string;
  courseName: string;
  done: number;
  total: number;
  nextStep: string | null;
  /** The owner's first name (or 'Owner' when the viewer may not see names), 'Stripe', or null (nothing to wait on:
   *  live, nothing left, or ready to go live with only Go live left). Never GreenReserve (Cam 2026-12-07). */
  waitingOn: string | null;
  startedAt: string;
  live: boolean;
  /** The owner pressed We're ready to go live (ISO), or null; admin approves by setting it live (Cam 2026-12-03). */
  readyAt: string | null;
  /** OPENS-LATER: live, but the booking page opens later: when ("Thursday, Dec 10 at 9:00 AM"); null once it has. */
  opensText: string | null;
};

const firstName = (n: string) => n.trim().split(/\s+/)[0] || 'Owner';

/** `seesNames`: the admin may see the owner's name (support+, the GET's rule for contact details). */
export async function setupIndex(opts: { seesNames: boolean; now?: Date }): Promise<SetupIndexRow[]> {
  const now = opts.now ?? new Date();
  const courses = await prisma.course.findMany({
    where: { setup: { isNot: null } },
    select: {
      ...SETUP_FACTS_SELECT, bookingOpensAt: true, timezone: true, id: true, name: true, stripeAccountId: true, stripeAccountActive: true,
      operator: { select: { name: true } },
      agreements: { where: { document: 'operator_agreement' }, select: { version: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
  let current = '';
  try { current = currentVersion('operator_agreement'); } catch { /* no docs on disk: any row passes, as the gate */ }
  const needsVersionRow = !!current && courses.some(c => c.agreements.length && !c.agreements.some(a => a.version === current));
  const versionRow = needsVersionRow
    ? await prisma.agreementVersion.findUnique({ where: { document_version: { document: 'operator_agreement', version: current } }, select: { reacceptBy: true } })
    : null;
  const olderStillCounts = !versionRow || !versionRow.reacceptBy || versionRow.reacceptBy.getTime() > now.getTime();
  const signed = (versions: { version: string }[]) => versions.length > 0 && (!current || versions.some(v => v.version === current) || olderStillCounts);

  const first = courses.map(c => {
    const facts = { agreementsSigned: signed(c.agreements), stripeActive: c.stripeAccountActive };
    return { c, facts, progress: setupProgressFor({ ...c, setup: c.setup! }, facts) };
  });
  // Only a course whose next step is Get paid can be waiting on Stripe.
  const rows = await Promise.all(first.map(async ({ c, facts, progress }) => {
    if (progress.next?.key !== 'paid' || !c.stripeAccountId || c.stripeAccountActive) return progress;
    const stripeStarted = await stripeStartedFor(c);
    return stripeStarted ? setupProgressFor({ ...c, setup: c.setup! }, { ...facts, stripeStarted }) : progress;
  }));

  return first.map(({ c }, i) => {
    const p = rows[i];
    const nextState = p.next ? p.steps.find(s => s.key === p.next!.key)?.state : null;
    const waitingOn = c.active || !p.next ? null
      // Ready to go live with only Go live left: nobody to wait on (the index says Ready to go live). Nothing in setup
      // ever waits on GreenReserve (Cam 2026-12-07): a page still to do is the owner's.
      : c.setup!.readyAt && p.canGoLive && p.next.key === 'live' ? null
      : p.next.key === 'paid' && nextState === 'waiting' ? 'Stripe'
      // READER-LEND: the owner has asked for the reader and it has not shipped yet.
      : p.next.key === 'devices' && nextState === 'waiting' ? 'Card reader'
      : opts.seesNames && c.operator ? firstName(c.operator.name) : 'Owner';
    return {
      courseId: c.id, courseName: c.name, done: p.done, total: p.total, nextStep: p.next?.label ?? null,
      waitingOn, startedAt: c.setup!.startedAt.toISOString(), live: c.active,
      // Ready only while nothing blocks (review): a request that something broke after is not shown as ready.
      readyAt: c.setup!.readyAt && p.canGoLive && !c.active ? c.setup!.readyAt.toISOString() : null,
      opensText: c.active && c.bookingOpensAt && !isPubliclyBookable(c, now) ? formatOpensAt(c.bookingOpensAt, c.timezone) : null,
    };
  });
}

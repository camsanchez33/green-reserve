// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"): ONE goLive() that every path
// that sets a course live goes through: the inquiry's mark_live (api/admin/inquiries), the course page's
// "Set live" (PATCH api/admin/course-detail active:true) and, once the owner API lands, the owner's Go live in
// their setup frame.
//
// The gate (STRIPE RULE FINAL + AGREEMENT = GO-LIVE GATE, RUN_QUEUE): Stripe connected and the Operator
// Agreement accepted — exactly today's two absolutes, same order, same words, no override, ever. A course set up
// through onboarding v2 (it has a CourseSetup row) must also have no Blocking row on Go live's checklist
// (lib/setup-steps): Rates and tee times set and Cancellation policy set — each read from what the course really
// has saved, not from the page's doneAt stamp alone (setupFacts below). A course with no CourseSetup row (every
// course before v2) is gated exactly as before.
//
// What goLive() does after the gate: sets the course live (active, liveStatus 'live') and the two first-go-live
// hooks every path already had (CS-1's first check-in call 14 days out, MP-5e's firstWentLiveAt), each only when
// unset. An admin path keeps everything else it did before itself (its audit entry, its inquiry move, its email),
// so neither admin path changes behaviour. The owner's press (actor 'owner') also writes the course's settings
// audit row, moves a linked inquiry from building to live, sends the go-live email once, and tells admin@.
// The owner's press is the first go-live only: an archived course, or one that has been live before, is set live
// again by admin. The owner's tenant check runs before every other check.
import { prisma } from './prisma';
import type { Prisma } from '@prisma/client';
import { computeStripeGoLiveCheck } from './go-live-preflight';
import { hasAcceptedAgreement } from './agreement-gate';
import { firstCheckInAfterGoLive } from './course-checkin';
import { setupV2Progress, type SetupProgress, type GoLiveCheck } from './setup-steps';
import { policyFrom, describePolicy, isLateFeeTiming, isFeeBasis } from './cancel-policy';
import { CANCELLATION_HOURS_MAX } from './settings-validation';
import { sendCourseLiveOrientationEmail, sendCourseWentLiveAlert } from './email';

export const GO_LIVE_STRIPE_ERROR = 'Stripe must be connected before this course can go live — no exceptions.';
export const GO_LIVE_AGREEMENT_ERROR = 'The operator must accept the Operator Agreement before this course can go live — no exceptions.';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Pure: one schedule golfers can actually book from — on, on at least one day, a real window and interval, and a
 *  public price above $0. A schedule tied to a bookable round counts only while that round is on. */
export function isBookableSchedule(s: {
  active: boolean; daysOfWeek: number[]; startTime: string; endTime: string; intervalMinutes: number;
  greenFeeWeekdayCents: number; greenFeeWeekendCents: number; product?: { active: boolean } | null; productId?: string | null;
}): boolean {
  if (!s.active) return false;
  if (s.productId && !s.product?.active) return false;
  if (!s.daysOfWeek.some(d => Number.isInteger(d) && d >= 0 && d <= 6)) return false;
  if (!HHMM.test(s.startTime) || !HHMM.test(s.endTime) || s.startTime >= s.endTime) return false;
  if (!(s.intervalMinutes > 0)) return false;
  return s.greenFeeWeekdayCents > 0 || s.greenFeeWeekendCents > 0;
}

/**
 * Pure: the course's stored cancellation policy is one Settings could have saved and describePolicy() can word.
 * Every policy column has a default, so no column says "the owner saved this"; that is the page's cancelDoneAt.
 * This is the other half: the stored values themselves are whole and valid (not read through policyFrom's
 * defaults), so a stamp on a broken or half-written policy does not pass.
 */
export function isSavedCancelPolicy(c: {
  cancellationHours: number; lateCancellationFeeCents: number; lateFeeBasis: string; lateFeeTiming: string;
  noShowFeeCents: number; noShowFeeBasis: string; autoNoShowMinutes: number | null; checkInWindowHours: number;
}): boolean {
  const wholeAtLeast0 = (n: number) => Number.isInteger(n) && n >= 0;
  if (!wholeAtLeast0(c.cancellationHours) || c.cancellationHours > CANCELLATION_HOURS_MAX) return false;
  if (!wholeAtLeast0(c.lateCancellationFeeCents) || !wholeAtLeast0(c.noShowFeeCents) || !wholeAtLeast0(c.checkInWindowHours)) return false;
  if (!isLateFeeTiming(c.lateFeeTiming) || !isFeeBasis(c.lateFeeBasis) || !isFeeBasis(c.noShowFeeBasis)) return false;
  if (c.autoNoShowMinutes !== null && !(Number.isInteger(c.autoNoShowMinutes) && c.autoNoShowMinutes > 0)) return false;
  return !!describePolicy(policyFrom(c)).headline;
}

export type SetupFacts = {
  /** null when the course has no CourseSetup row (not an onboarding v2 course). */
  progress: SetupProgress | null;
  hasSetup: boolean;
  /** The course really has a bookable schedule / a valid saved policy (whatever the stamps say). */
  ratesReal: boolean;
  cancelReal: boolean;
  live: boolean;
  operatorId: string | null;
};

/**
 * The setup snapshot built from real data, for goLive() and the admin Setup tab: agreements = today's
 * hasAcceptedAgreement, Stripe = today's go-live check, Rates and Cancellations count as done only when their
 * doneAt is stamped AND the course really has them, Logo added = a logo is uploaded, live = Course.active. null when the course does not exist.
 * `known` passes the two gate facts when the caller has just read them. `extra.stripeStarted`: Stripe is reviewing
 * the owner's details (the owner API reads it from Stripe, lib/setup-owner); it only changes Get paid's state.
 */
export async function setupFacts(courseId: string, known?: { agreementsSigned: boolean; stripeActive: boolean }, extra?: { stripeStarted?: boolean }): Promise<SetupFacts | null> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: SETUP_FACTS_SELECT });
  if (!course) return null;
  const ratesReal = course.schedules.some(isBookableSchedule);
  const cancelReal = isSavedCancelPolicy(course);
  const base = { hasSetup: !!course.setup, ratesReal, cancelReal, live: course.active, operatorId: course.operatorId };
  if (!course.setup) return { ...base, progress: null };
  const [agreementsSigned, stripeActive] = known
    ? [known.agreementsSigned, known.stripeActive]
    : await Promise.all([hasAcceptedAgreement(courseId), computeStripeGoLiveCheck(courseId).then(c => !!c?.ok)]);
  const progress = setupProgressFor({ ...course, setup: course.setup }, { agreementsSigned, stripeActive, stripeStarted: !!extra?.stripeStarted });
  return { ...base, progress };
}

/** What setupFacts reads of a course (the /api/admin/course-setup index reads the same, for every v2 course at once). */
export const SETUP_FACTS_SELECT = {
  active: true, operatorId: true, logoUrl: true,
  cancellationHours: true, lateCancellationFeeCents: true, lateFeeBasis: true, lateFeeTiming: true,
  noShowFeeCents: true, noShowFeeBasis: true, autoNoShowMinutes: true, checkInWindowHours: true,
  setup: true,
  schedules: { select: { active: true, daysOfWeek: true, startTime: true, endTime: true, intervalMinutes: true, greenFeeWeekdayCents: true, greenFeeWeekendCents: true, productId: true, product: { select: { active: true } } } },
} as const;
type SetupFactsCourse = Prisma.CourseGetPayload<{ select: typeof SETUP_FACTS_SELECT }>;

/** Pure: the setup progress of a course read with SETUP_FACTS_SELECT, given the two gate facts. Rates and
 *  Cancellations count only when stamped AND real; "Logo added" reads the real logo. */
export function setupProgressFor(course: SetupFactsCourse & { setup: NonNullable<SetupFactsCourse['setup']> }, f: { agreementsSigned: boolean; stripeActive: boolean; stripeStarted?: boolean }): SetupProgress {
  const ratesReal = course.schedules.some(isBookableSchedule);
  const cancelReal = isSavedCancelPolicy(course);
  const s = course.setup;
  return setupV2Progress({
    setup: { ...s, ratesDoneAt: ratesReal ? s.ratesDoneAt : null, cancelDoneAt: cancelReal ? s.cancelDoneAt : null },
    agreementsSigned: f.agreementsSigned, stripeActive: f.stripeActive, stripeStarted: !!f.stripeStarted, live: course.active, countersBuilt: false,
    // "Logo added" reads the real logo, not the Logo and photos page's doneAt (that page can be passed without one).
    logoAdded: course.logoUrl.trim() !== '',
  });
}

export type GoLiveActor =
  | { kind: 'admin'; adminId: string; name: string }
  | { kind: 'owner'; operatorId: string; name: string };

export type GoLiveRefusal = { ok: false; status: number; error: string; missing: 'stripe' | 'agreement' | 'setup' | 'live' | 'owner'; blocking?: string[] };
export type GoLiveResult = { ok: true } | GoLiveRefusal;

const blockingRows = (p: SetupProgress): GoLiveCheck[] => p.goLive.filter(r => r.line === 'Blocking');

/**
 * Set a course live. Refusals are returned (never thrown) with today's exact words and `missing` code; an admin
 * route answers them as `{ error, missing }` with `status`. `now`: the moment the hooks are stamped with.
 */
export async function goLive(courseId: string, actor: GoLiveActor, now: Date = new Date()): Promise<GoLiveResult> {
  // The owner's tenant check comes first, before anything that would tell them about a course that isn't theirs:
  // a course that doesn't exist and one that belongs to someone else get the same answer.
  if (actor.kind === 'owner') {
    const own = await prisma.course.findUnique({ where: { id: courseId }, select: { operatorId: true } });
    if (!own || own.operatorId !== actor.operatorId) return { ok: false, status: 403, error: 'Forbidden', missing: 'owner' };
  }
  const [stripeCheck, agreementOk] = await Promise.all([
    computeStripeGoLiveCheck(courseId),
    hasAcceptedAgreement(courseId),
  ]);
  if (stripeCheck && !stripeCheck.ok) return { ok: false, status: 400, error: GO_LIVE_STRIPE_ERROR, missing: 'stripe' };
  if (!agreementOk) return { ok: false, status: 400, error: GO_LIVE_AGREEMENT_ERROR, missing: 'agreement' };

  const hasSetup = (await prisma.courseSetup.count({ where: { courseId } })) > 0;
  if (hasSetup || actor.kind === 'owner') {
    const facts = await setupFacts(courseId, { agreementsSigned: agreementOk, stripeActive: !!stripeCheck?.ok });
    if (!facts?.progress) return { ok: false, status: 404, error: 'Not found', missing: 'setup' };
    const blocking = blockingRows(facts.progress);
    if (blocking.length) {
      return { ok: false, status: 400, missing: 'setup', blocking: blocking.map(r => r.label), error: `Before this course can go live: ${blocking.map(r => r.label.toLowerCase()).join(', ')}.` };
    }
  }

  if (actor.kind === 'admin') {
    await prisma.course.update({ where: { id: courseId }, data: { active: true, liveStatus: 'live' } });
    await prisma.course.updateMany({ where: { id: courseId, nextCheckInAt: null }, data: { nextCheckInAt: firstCheckInAfterGoLive(now) } });
    await prisma.course.updateMany({ where: { id: courseId, firstWentLiveAt: null }, data: { firstWentLiveAt: now } });
    return { ok: true };
  }

  // The owner's press is the FIRST go-live only (review of PR 2): a course admin archived, or one that has been
  // live before (admin took it offline), is set live again only by admin. The same conditions are in the write,
  // so a press racing an archive or a second press can't slip through. Everything the go-live changes in the
  // database (live, firstWentLiveAt, the first check-in, the settings audit row, the inquiry's move) is one
  // transaction, so a crash can't leave half of it.
  const state = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, select: { active: true, archivedAt: true, firstWentLiveAt: true } });
  if (state.archivedAt) return { ok: false, status: 409, error: 'This course is archived. Ask GreenReserve to bring it back.', missing: 'live' };
  if (state.firstWentLiveAt || state.active) {
    // A press after a go-live whose email never went (a crash between the two) sends it now; guarded as always.
    if (state.active) await goLiveEmailOnce(courseId);
    return { ok: false, status: 409, error: state.active ? 'This course is already live.' : 'This course has been live before. Ask GreenReserve to set it live again.', missing: 'live' };
  }
  const flipped = await prisma.$transaction(async tx => {
    const r = await tx.course.updateMany({
      where: { id: courseId, operatorId: actor.operatorId, active: false, archivedAt: null, firstWentLiveAt: null },
      data: { active: true, liveStatus: 'live', firstWentLiveAt: now },
    });
    if (r.count !== 1) return false;
    await tx.course.updateMany({ where: { id: courseId, nextCheckInAt: null }, data: { nextCheckInAt: firstCheckInAfterGoLive(now) } });
    await tx.courseSettingChange.create({ data: { courseId, actorType: 'operator', actorId: actor.operatorId, actorName: actor.name.slice(0, 120), field: 'active', before: 'false', after: 'true', createdAt: now } });
    const linked = await tx.courseInquiry.findFirst({ where: { builtCourseId: courseId, status: 'building' }, select: { id: true } });
    if (linked) {
      await tx.courseInquiry.update({ where: { id: linked.id }, data: { status: 'live', wentLiveAt: now } });
      await tx.inquiryStatusEvent.create({ data: { inquiryId: linked.id, fromStatus: 'building', toStatus: 'live', trigger: 'system', actorName: 'Owner went live from setup' } });
    }
    return true;
  });
  if (!flipped) return { ok: false, status: 409, error: 'This course is already live.', missing: 'live' };

  // Emails after the commit, never inside it. Awaited; a failure never undoes the go-live.
  await goLiveEmailOnce(courseId);
  const course = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, select: { name: true } });
  try {
    await sendCourseWentLiveAlert({ courseName: course.name, courseId, ownerName: actor.name });
  } catch (e) {
    console.error('Went-live admin alert failed:', e instanceof Error ? e.message : String(e));
  }
  return { ok: true };
}

/**
 * The go-live email, once only. The send is CLAIMED first (welcomeEmailSentAt set while still null), so two presses
 * a moment apart send one email; if the send fails the claim is put back, so a later press can send it.
 * Never throws.
 */
async function goLiveEmailOnce(courseId: string) {
  const claimedAt = new Date();
  const claim = await prisma.course.updateMany({ where: { id: courseId, welcomeEmailSentAt: null }, data: { welcomeEmailSentAt: claimedAt } });
  if (claim.count !== 1) return;
  const course = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, select: { name: true, slug: true, operator: { select: { name: true, email: true } } } });
  try {
    if (!course.operator) throw new Error('no owner login');
    await sendCourseLiveOrientationEmail({ operatorName: course.operator.name, operatorEmail: course.operator.email, courseName: course.name, courseSlug: course.slug });
  } catch (e) {
    await prisma.course.updateMany({ where: { id: courseId, welcomeEmailSentAt: claimedAt }, data: { welcomeEmailSentAt: null } });
    console.error('Go-live orientation email (owner go-live) failed:', e instanceof Error ? e.message : String(e));
  }
}

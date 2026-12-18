// @brain contract-plans
// CONTRACT-PLANS and LAUNCH-BONUS (Cam 2026-12-17) — server side. Words and tiers: lib/contract-plan-terms.ts.
//
// setContractPlan() is the one writer of Course.contractPlan. A launch-bonus slot is claimed (claimIn, the one place)
// when a real course (never a test or archived course) that is live now is on the one-year contract and has never
// held one, and only by Cam (Cam 2026-12-18, his cards): "Claim bonus place" on the course's admin plan card
// (claimLaunchBonus, the one caller of claimIn that may claim). A plan choice, a signing and Set live never claim: they
// answer needs_owner, and the admin overview lists the live one-year courses waiting, in the order their term began. The cap is enforced by the database (a partial unique index on (tier, slot)
// among unreleased rows, and a CHECK on the slot range), so two courses at the same moment can never share a slot or
// exceed 1 + 9. GreenReserve pays the bonus outside the app; nothing here moves money.
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { BONUS_TIERS, TRIAL_DAYS, PLANS_AGREEMENT_VERSION, isContractPlan, type BonusTier, type ContractPlan } from './contract-plan-terms';
import { currentVersion } from './agreements';
import { todayIn } from './course-time';

/** #795: the plans are offered to courses once the operator agreement that sets them out is the current (non-draft)
 *  version. Publishing that file is the switch. */
export function contractPlansLive(): boolean {
  if (liveForTests !== null) return liveForTests;
  return currentVersion('operator_agreement') >= PLANS_AGREEMENT_VERSION;
}
let liveForTests: boolean | null = null;
/** DB tests only: turn the plans on or off for this process without publishing the agreement. */
export function setContractPlansLiveForTests(on: boolean | null): void {
  if (process.env.NODE_ENV === 'production') throw new Error('contract-plans: the test switch is not for production');
  liveForTests = on;
}

/** The bonus the next one-year course would claim now, or null when none are left. */
export async function nextBonusCents(): Promise<number | null> {
  return (await nextFreeSlot(prisma as unknown as Db))?.amountCents ?? null;
}

/** What a course is told it could get: null for a test or archived course or one that ever held a slot (review of #796). */
export async function bonusQuoteFor(course: { isTest: boolean; archivedAt: Date | null; launchBonus: unknown } & BonusWindow): Promise<number | null> {
  return course.isTest || course.archivedAt || course.launchBonus || !bonusWindowOk(course) ? null : nextBonusCents();
}

/**
 * The bonus choice window (Cam 2026-12-18): a course on a trial may choose one year up to and including the day its
 * trial ends (that day it is already month-to-month) and still qualify; one that started month-to-month has 30 days.
 * Choosing one year later never qualifies. A one-year course qualifies if it chose within its window (or had none);
 * any other course while its window is still open today (its own day).
 */
const DAY = 86_400_000;

// Every field is required (null where unknown) so a caller that forgets to select one fails to compile, not open.
export type BonusWindow = { contractPlan: string; bonusChoiceUntil: Date | null; oneYearChosenAt: Date | null; trialEndsAt: Date | null; contractStartedAt: Date | null; timezone: string | null };
export const BONUS_WINDOW_SELECT = { contractPlan: true, bonusChoiceUntil: true, oneYearChosenAt: true, trialEndsAt: true, contractStartedAt: true, timezone: true } as const;
/** The course's last day to choose one year and qualify. A plan recorded before bonusChoiceUntil existed (review of
 *  #796) reads it from the plan: a trial's end day, or 30 days from a month-to-month start. Null: no deadline. */
export function bonusChoiceEnd(c: BonusWindow): Date | null {
  if (c.bonusChoiceUntil) return c.bonusChoiceUntil;
  if (c.contractPlan === 'trial') return c.trialEndsAt;
  if (c.contractPlan === 'month_to_month' && c.contractStartedAt) return new Date(c.contractStartedAt.getTime() + TRIAL_DAYS * DAY);
  return null;
}
export function bonusWindowOk(c: BonusWindow, now = new Date()): boolean {
  const until = bonusChoiceEnd(c);
  if (!until) return true;
  const day = c.contractPlan === 'one_year' ? c.oneYearChosenAt : termDay(c.timezone, now);
  return !day || day.getTime() <= until.getTime();
}

type Db = Prisma.TransactionClient;


export type BonusSlotsView = {
  tiers: { tier: BonusTier; label: string; slots: number; amountCents: number; claimed: number; remaining: number }[];
  claims: { id: string; courseId: string; courseName: string; courseSlug: string; tier: string; slot: number; amountCents: number; claimedAt: string; claimedBy: string; releasedAt: string | null; releasedBy: string; releaseNote: string }[];
};

/** Slots remaining per tier, and every claim (released ones too, marked). */
export async function bonusSlots(db: Db | typeof prisma = prisma): Promise<BonusSlotsView> {
  const rows = await db.launchBonusClaim.findMany({
    orderBy: [{ claimedAt: 'asc' }],
    include: { course: { select: { name: true, slug: true } } },
  });
  const live = rows.filter(r => !r.releasedAt);
  return {
    tiers: BONUS_TIERS.map(t => {
      const claimed = (t.tier === ONE_TIME_TIER ? rows : live).filter(r => r.tier === t.tier).length;
      return { ...t, claimed, remaining: Math.max(0, t.slots - claimed) };
    }),
    claims: rows.map(r => ({
      id: r.id, courseId: r.courseId, courseName: r.course.name, courseSlug: r.course.slug, tier: r.tier, slot: r.slot,
      amountCents: r.amountCents, claimedAt: r.claimedAt.toISOString(), claimedBy: r.claimedBy,
      releasedAt: r.releasedAt?.toISOString() ?? null, releasedBy: r.releasedBy, releaseNote: r.releaseNote,
    })),
  };
}

/**
 * Cam 2026-12-17: the $10,000 slot is one-time. Once a course has claimed it, it is gone for good, even if freed;
 * after that only the nine $6,000 slots remain. A freed $6,000 slot goes to the next one-year course.
 */
const ONE_TIME_TIER: BonusTier = 'first';

/** The lowest free slot, first tier first; null when every slot is taken. A $6,000 slot is free once released; the $10,000 one never again. */
async function nextFreeSlot(db: Db): Promise<{ tier: BonusTier; slot: number; amountCents: number } | null> {
  const rows = await db.launchBonusClaim.findMany({ select: { tier: true, slot: true, releasedAt: true } });
  for (const t of BONUS_TIERS) {
    const taken = new Set(rows.filter(r => r.tier === t.tier && (t.tier === ONE_TIME_TIER || !r.releasedAt)).map(r => r.slot));
    for (let s = 1; s <= t.slots; s++) if (!taken.has(s)) return { tier: t.tier, slot: s, amountCents: t.amountCents };
  }
  return null;
}

const isUniqueClash = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export type BonusOutcome = { claimed: true; tier: BonusTier; slot: number; amountCents: number } | { claimed: false; why: 'test_course' | 'archived' | 'not_live' | 'not_one_year' | 'already_claimed' | 'none_left' | 'not_found' | 'needs_owner' | 'chosen_late' };

/** Inside a transaction: the next free slot for a course, if it may have one. `mayClaim` (required, Cam 2026-12-18):
 *  true only for Cam's claim (claimLaunchBonus); every other caller passes false and learns why it can't, or needs_owner. */
async function claimIn(tx: Db, courseId: string, by: string, mayClaim: boolean): Promise<BonusOutcome> {
  // Claims and plan changes queue on one transaction-scoped lock, so two at the same moment run in turn instead of
  // racing (the unique index stays the backstop; review of #786 saw a 12-way race exhaust the retries).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('launch_bonus_claim'))`;
  // Security review of #796: the course row is locked too, so an archive or offline change committing at the same
  // moment is either seen here or waits for this claim (and then its admin sees the claim).
  await tx.$queryRaw`SELECT 1 FROM "Course" WHERE "id" = ${courseId} FOR NO KEY UPDATE`;
  const course = await tx.course.findUnique({ where: { id: courseId }, select: { isTest: true, archivedAt: true, active: true, liveStatus: true, ...BONUS_WINDOW_SELECT, launchBonus: { select: { id: true } } } });
  if (!course) return { claimed: false, why: 'not_found' };
  if (course.isTest) return { claimed: false, why: 'test_course' };
  // Security review of #796: an archived course (its owner can still sign in) never takes a slot.
  if (course.archivedAt) return { claimed: false, why: 'archived' };
  // Cam 2026-12-17: a slot is claimed once the course is live on one year, never by signing alone, so a course that
  // signs and never launches takes nothing. Live now (re-review of #796), not "ever live": a course taken offline takes
  // nothing until it is live again.
  if (!(course.active && course.liveStatus === 'live')) return { claimed: false, why: 'not_live' };
  // Only a course on the one-year contract is owed a slot.
  if (course.contractPlan !== 'one_year') return { claimed: false, why: 'not_one_year' };
  // Cam 2026-12-18: one year chosen after the course's last day to choose (trial end, or 30 days of month-to-month).
  if (!bonusWindowOk(course)) return { claimed: false, why: 'chosen_late' };
  // One per course, ever: a released claim stays on the course (the record), so it does not claim again.
  if (course.launchBonus) return { claimed: false, why: 'already_claimed' };
  const free = await nextFreeSlot(tx);
  if (!free) return { claimed: false, why: 'none_left' };
  // Cam 2026-12-18: every place waits for his claim.
  if (!mayClaim) return { claimed: false, why: 'needs_owner' };
  await tx.launchBonusClaim.create({ data: { courseId, tier: free.tier, slot: free.slot, amountCents: free.amountCents, claimedBy: by.slice(0, 120) } });
  return { claimed: true, ...free };
}

/**
 * Run `work` (which may claim a slot) in a short transaction, retrying when a course claiming the same slot at the
 * same instant wins it: the retry reads again and takes the next free one (or finds this course already claimed).
 */
async function withClaimRetry<T>(work: (tx: Db) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await prisma.$transaction(work);
    } catch (e) {
      if (!isUniqueClash(e)) throw e;
    }
  }
  throw new Error('Could not claim a launch bonus slot after 5 tries.');
}

/** Cam's claim of the next free slot for a live one-year course (Cam 2026-12-18: only he takes a place). Its only
 *  caller is the admin claim action, behind the owner gate (second factor) and step-up; contract-plans-gates-test
 *  fails if anything else imports it. */
export function claimLaunchBonus(courseId: string, by: string): Promise<BonusOutcome> {
  return withClaimRetry(tx => claimIn(tx, courseId, by, true));
}

/** Cam frees a claimed slot (a course that did not keep its one-year contract). The row stays, marked released. */
export async function releaseLaunchBonus(claimId: string, by: string, note: string): Promise<boolean> {
  const r = await prisma.launchBonusClaim.updateMany({ where: { id: claimId, releasedAt: null }, data: { releasedAt: new Date(), releasedBy: by.slice(0, 120), releaseNote: note.slice(0, 500) } });
  return r.count === 1;
}

/**
 * from: the plan the caller saw (#796 reviews): checked again under the claim lock, so two owner requests at once
 * can't both pass a check made on the old plan. audit: the owner's change, written to CourseSettingChange in the
 * same transaction (admin changes are audited by their route).
 */
export type PlanChange = { plan: ContractPlan; startedAt?: Date; from?: string; audit?: { type: 'operator' | 'staff'; id: string; name: string } };

/** The course's plan changed since the caller read it. */
export class PlanChangedError extends Error {
  constructor() { super('Your plan just changed. Refresh to see it.'); }
}

/** A course holding a live bonus slot can only stay on one-year: moving it off needs the slot freed first. */
export class HoldsBonusError extends Error {
  constructor() { super('This course holds a launch bonus slot. Free the slot before moving it off the one-year contract.'); }
}

/**
 * Put a course on a plan. trial: starts now (or startedAt) and ends TRIAL_DAYS later. one_year: a one-year term from
 * the start; it never takes a bonus place (Cam claims it), and the outcome says why not (needs_owner when one waits).
 * month_to_month: no end. Changing plan clears the other plan's dates. Returns the plan fields and that outcome.
 */
export async function setContractPlan(courseId: string, change: PlanChange, by: string) {
  if (!isContractPlan(change.plan)) throw new Error('Unknown plan');
  return withClaimRetry(async tx => {
    // Every plan change queues on the claim lock first, so a one-year claim and a move off one-year on the same course
    // can't interleave (re-review of #786: both at once left month-to-month holding a live slot). Re-taken in claimIn; same transaction, so it stacks.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('launch_bonus_claim'))`;
    // Review of #786: a course that leaves one-year must not keep a live slot ("month-to-month … no bonus").
    if (change.plan !== 'one_year' && await tx.launchBonusClaim.findFirst({ where: { courseId, releasedAt: null }, select: { id: true } })) throw new HoldsBonusError();
    const before = await tx.course.findUnique({ where: { id: courseId }, select: BONUS_WINDOW_SELECT });
    if (!before) return null;
    if (change.from !== undefined && before.contractPlan !== change.from) throw new PlanChangedError();
    // Cam 2026-12-18 ("The course's own local day"): a term counts from the course's own calendar day.
    const start = change.startedAt ?? termDay(before.timezone, new Date());
    const data: Prisma.CourseUpdateInput = {
      contractPlan: change.plan,
      contractStartedAt: start,
      trialEndsAt: change.plan === 'trial' ? new Date(start.getTime() + TRIAL_DAYS * DAY) : null,
      contractEndsAt: change.plan === 'one_year' ? oneYearOn(start) : null,
      ...windowChange(before, change.plan, start),
      // The day of the choice, the course's own day today, whatever start date an admin records (review of #796).
      ...(change.plan === 'one_year' && before.contractPlan !== 'one_year' ? { oneYearChosenAt: termDay(before.timezone, new Date()) } : {}),
    };
    const updated = await tx.course.updateMany({ where: { id: courseId }, data: data as Prisma.CourseUpdateManyMutationInput });
    if (updated.count !== 1) return null;
    // Cam 2026-12-18: a plan change never takes a place; the outcome only says whether one waits for him.
    const bonus = change.plan === 'one_year' ? await claimIn(tx, courseId, by, false) : null;
    if (change.audit) {
      await tx.courseSettingChange.create({ data: { courseId, actorType: change.audit.type, actorId: change.audit.id, actorName: change.audit.name.slice(0, 120), field: 'contractPlan', before: before.contractPlan, after: change.plan } });
    }
    return { plan: change.plan, startedAt: start, bonus };
  });
}

/** The bonus choice window (Cam 2026-12-18) on a plan change: it opens once, with the first trial or month-to-month
 *  plan (that trial's end day, or 30 days from the month-to-month start); a trial re-recorded with a new start moves it
 *  to the new end day; a plan recorded before the column existed keeps the day its plan gave it. */
function windowChange(before: BonusWindow, plan: ContractPlan, start: Date): { bonusChoiceUntil?: Date } {
  const fresh = new Date(start.getTime() + TRIAL_DAYS * DAY);
  // Only when the window is that trial's own (review of #796): a new trial after a shut window never reopens it.
  if (plan === 'trial' && before.contractPlan === 'trial' && (!before.bonusChoiceUntil || before.bonusChoiceUntil.getTime() === before.trialEndsAt?.getTime())) return { bonusChoiceUntil: fresh };
  const had = bonusChoiceEnd(before);
  if (had) return before.bonusChoiceUntil ? {} : { bonusChoiceUntil: had };
  return plan === 'one_year' ? {} : { bonusChoiceUntil: fresh };
}

/**
 * goLive(): a one-year course going live (Cam 2026-12-18, his cards). On its first launch (`firstLaunch`: goLive saw
 * no firstWentLiveAt, the course not live and never welcomed; firstWentLiveAt has no backfill, so the stamp alone can't
 * tell) a term chosen before then starts that day, unless the course ever held a bonus place. Set live never takes the
 * place (Cam 2026-12-18): the outcome says needs_owner and he claims it from the plan card. Runs under the claim lock
 * and the course row lock. Never throws: a failure must not undo going live; it is logged and returned as null.
 */
export type GoLiveClaim = { bonus: BonusOutcome; termStartedAt: string | null; termWasFrom: string | null };
export async function claimOnGoLive(courseId: string, by: string, firstLaunch: boolean): Promise<GoLiveClaim | null> {
  try {
    return await withClaimRetry(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('launch_bonus_claim'))`;
      await tx.$queryRaw`SELECT 1 FROM "Course" WHERE "id" = ${courseId} FOR NO KEY UPDATE`;
      const c = await tx.course.findUnique({ where: { id: courseId }, select: { contractPlan: true, contractStartedAt: true, firstWentLiveAt: true, timezone: true, launchBonus: { select: { id: true } } } });
      let termStartedAt: string | null = null;
      let termWasFrom: string | null = null;
      // The go-live day is the course's own calendar day (Cam 2026-12-18), so a 9 PM launch starts that day's term.
      const goLiveDay = c?.firstWentLiveAt ? termDay(c.timezone, c.firstWentLiveAt) : null;
      if (firstLaunch && c?.contractPlan === 'one_year' && !c.launchBonus && goLiveDay && (!c.contractStartedAt || c.contractStartedAt < goLiveDay)) {
        await tx.course.update({ where: { id: courseId }, data: { contractStartedAt: goLiveDay, contractEndsAt: oneYearOn(goLiveDay) } });
        termStartedAt = goLiveDay.toISOString();
        termWasFrom = c.contractStartedAt?.toISOString() ?? null;
      }
      return { bonus: await claimIn(tx, courseId, by, false), termStartedAt, termWasFrom };
    });
  } catch (e) {
    console.error('[go-live] launch bonus or term not recorded', courseId, e);
    return null;
  }
}

/**
 * A term date (Cam 2026-12-18, "The course's own local day"): the course's own calendar day of `at`, stored as that
 * date at 00:00 UTC, so every page that shows a term date in UTC shows the course's day, and a year on is a calendar year.
 */
export function termDay(tz: string | null | undefined, at: Date): Date {
  return new Date(`${todayIn(tz, at)}T00:00:00Z`);
}

/** The last day of a one-year term that starts on `start` (the day before the anniversary). */
export function oneYearOn(start: Date): Date {
  const d = new Date(start);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return new Date(d.getTime() - DAY);
}

/**
 * The contract-trials step of the hourly cron: every trial whose free month has ended moves to month-to-month, the plan a course
 * is on when it has not chosen (no bonus, cancel anytime). Its start is the day the trial ended.
 * The update re-checks the plan and the date, so a course converted by hand in the same moment is left alone.
 */
export async function endTrials(now = new Date()): Promise<{ moved: number }> {
  // trialEndsAt is a term date (termDay): the trial moves once the course's own day reaches it. Look a day ahead of UTC
  // for the zones already on that day, then decide by each course's day.
  const due = await prisma.course.findMany({ where: { contractPlan: 'trial', trialEndsAt: { lte: new Date(now.getTime() + DAY) } }, select: { id: true, trialEndsAt: true, timezone: true, bonusChoiceUntil: true } });
  let moved = 0;
  for (const c of due) {
    if (!c.trialEndsAt || todayIn(c.timezone, now) < c.trialEndsAt.toISOString().slice(0, 10)) continue;
    const r = await prisma.course.updateMany({
      where: { id: c.id, contractPlan: 'trial', trialEndsAt: c.trialEndsAt },
      // A trial recorded before bonusChoiceUntil existed keeps its end day as its last day to choose (review of #796).
      data: { contractPlan: 'month_to_month', contractStartedAt: c.trialEndsAt ?? now, trialEndsAt: null, contractEndsAt: null, ...(c.bonusChoiceUntil ? {} : { bonusChoiceUntil: c.trialEndsAt }) },
    });
    moved += r.count;
  }
  return { moved };
}

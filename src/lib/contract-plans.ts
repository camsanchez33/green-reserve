// @brain contract-plans
// CONTRACT-PLANS and LAUNCH-BONUS (Cam 2026-12-17) — server side. Words and tiers: lib/contract-plan-terms.ts.
//
// setContractPlan() is the one writer of Course.contractPlan. A launch-bonus slot is claimed (claimIn, the one place)
// when a real course (never a test or archived course) that is live now is on the one-year contract and has never
// held one, and only by Cam (Cam 2026-12-18, his cards): his Set live, or "Claim bonus place" on the course's admin plan
// card (claimLaunchBonus). A course's own choice, a manager's Set live and an admin one-year record by anyone else leave
// the place waiting (needs_owner); the admin overview lists the courses waiting, oldest go-live first. The cap is enforced by the database (a partial unique index on (tier, slot)
// among unreleased rows, and a CHECK on the slot range), so two courses at the same moment can never share a slot or
// exceed 1 + 9. GreenReserve pays the bonus outside the app; nothing here moves money.
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { BONUS_TIERS, TRIAL_DAYS, PLANS_AGREEMENT_VERSION, isContractPlan, type BonusTier, type ContractPlan } from './contract-plan-terms';
import { currentVersion } from './agreements';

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
export async function bonusQuoteFor(course: { isTest: boolean; archivedAt: Date | null; launchBonus: unknown }): Promise<number | null> {
  return course.isTest || course.archivedAt || course.launchBonus ? null : nextBonusCents();
}

type Db = Prisma.TransactionClient;

const DAY = 86_400_000;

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

export type BonusOutcome = { claimed: true; tier: BonusTier; slot: number; amountCents: number } | { claimed: false; why: 'test_course' | 'archived' | 'not_live' | 'not_one_year' | 'already_claimed' | 'none_left' | 'not_found' | 'needs_owner' };

/** The bonus a live course was shown is no longer the one it would take (another course took that slot first). */
export class BonusChangedError extends Error {
  constructor(public nowCents: number | null) {
    super(nowCents
      ? `The launch bonus open now is $${(nowCents / 100).toLocaleString('en-US')}. Nothing changed; choose again to accept it.`
      : 'The last launch bonus place was just taken. Nothing changed; choose again if you still want one year.');
  }
}

/** Inside a transaction: claim the next free slot for a course, if it may have one. `expectCents`: the bonus the
 *  owner was shown (a live course claims at the click); a different figure throws BonusChangedError, which rolls the
 *  plan change back. Never compared for a course that would claim nothing (test, archived, not live, held one). */
async function claimIn(tx: Db, courseId: string, by: string, expectCents?: number | null, mayClaim = true): Promise<BonusOutcome> {
  // Claims queue on one transaction-scoped lock, so courses signing at the same moment take slots in turn instead of
  // racing (the unique index stays the backstop; review of #786 saw a 12-way race exhaust the retries).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('launch_bonus_claim'))`;
  // Security review of #796: the course row is locked too, so an archive or offline change committing at the same
  // moment is either seen here or waits for this claim (and then its admin sees the claim).
  await tx.$queryRaw`SELECT 1 FROM "Course" WHERE "id" = ${courseId} FOR NO KEY UPDATE`;
  const course = await tx.course.findUnique({ where: { id: courseId }, select: { isTest: true, archivedAt: true, active: true, liveStatus: true, contractPlan: true, launchBonus: { select: { id: true } } } });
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
  // One per course, ever: a released claim stays on the course (the record), so it does not claim again.
  if (course.launchBonus) return { claimed: false, why: 'already_claimed' };
  const free = await nextFreeSlot(tx);
  if (expectCents !== undefined && (free?.amountCents ?? null) !== expectCents) throw new BonusChangedError(free?.amountCents ?? null);
  if (!free) return { claimed: false, why: 'none_left' };
  // Cam 2026-12-18: Set live never claims; the course is told the place waits for Cam.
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

/** Claim the next free slot for a course on its own (the plan already recorded). */
export function claimLaunchBonus(courseId: string, by: string): Promise<BonusOutcome> {
  return withClaimRetry(tx => claimIn(tx, courseId, by));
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
export type PlanChange = { plan: ContractPlan; startedAt?: Date; from?: string; audit?: { type: 'operator' | 'staff'; id: string; name: string }; quotedCents?: number | null; mayClaim?: boolean };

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
 * the start, and a launch-bonus claim if the course may have one. month_to_month: no end. Changing plan clears the
 * other plan's dates. Returns the course's plan fields and the bonus outcome (one_year only).
 */
export async function setContractPlan(courseId: string, change: PlanChange, by: string) {
  if (!isContractPlan(change.plan)) throw new Error('Unknown plan');
  const start = change.startedAt ?? new Date();
  const data: Prisma.CourseUpdateInput = {
    contractPlan: change.plan,
    contractStartedAt: start,
    trialEndsAt: change.plan === 'trial' ? new Date(start.getTime() + TRIAL_DAYS * DAY) : null,
    contractEndsAt: change.plan === 'one_year' ? oneYearOn(start) : null,
  };
  // The plan and its bonus claim are one step: a one-year course never ends up without the slot it was owed.
  return withClaimRetry(async tx => {
    // Every plan change queues on the claim lock first, so a one-year claim and a move off one-year on the same course
    // can't interleave (re-review of #786: both at once left month-to-month holding a live slot). Re-taken in claimIn; same transaction, so it stacks.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('launch_bonus_claim'))`;
    // Review of #786: a course that leaves one-year must not keep a live slot ("month-to-month … no bonus").
    if (change.plan !== 'one_year' && await tx.launchBonusClaim.findFirst({ where: { courseId, releasedAt: null }, select: { id: true } })) throw new HoldsBonusError();
    const before = await tx.course.findUnique({ where: { id: courseId }, select: { contractPlan: true } });
    if (!before) return null;
    if (change.from !== undefined && before.contractPlan !== change.from) throw new PlanChangedError();
    const updated = await tx.course.updateMany({ where: { id: courseId }, data: data as Prisma.CourseUpdateManyMutationInput });
    if (updated.count !== 1) return null;
    // Cam 2026-12-18: only he takes a place; every other caller passes mayClaim false and gets needs_owner.
    const bonus = change.plan === 'one_year' ? await claimIn(tx, courseId, by, change.quotedCents, change.mayClaim ?? false) : null;
    if (change.audit) {
      await tx.courseSettingChange.create({ data: { courseId, actorType: change.audit.type, actorId: change.audit.id, actorName: change.audit.name.slice(0, 120), field: 'contractPlan', before: before.contractPlan, after: bonus?.claimed ? `${change.plan} (bonus ${bonus.tier} slot ${bonus.slot})` : change.plan } });
    }
    return { plan: change.plan, startedAt: start, bonus };
  });
}

/**
 * goLive(): a one-year course going live (Cam 2026-12-18, his cards). On its first launch (`firstLaunch`: goLive saw
 * no firstWentLiveAt, the course not live and never welcomed; firstWentLiveAt has no backfill, so the stamp alone can't
 * tell) a term chosen before then starts that day, unless the course ever held a bonus place. The bonus place is claimed only when `mayClaim` (Cam himself); otherwise the
 * outcome says needs_owner and Cam claims it from the plan card. Everything runs under the claim lock and the course
 * row lock. Never throws: a failure must not undo going live; it is logged and returned as null.
 */
export type GoLiveClaim = { bonus: BonusOutcome; termStartedAt: string | null; termWasFrom: string | null };
export async function claimOnGoLive(courseId: string, by: string, mayClaim: boolean, firstLaunch: boolean): Promise<GoLiveClaim | null> {
  try {
    return await withClaimRetry(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('launch_bonus_claim'))`;
      await tx.$queryRaw`SELECT 1 FROM "Course" WHERE "id" = ${courseId} FOR NO KEY UPDATE`;
      const c = await tx.course.findUnique({ where: { id: courseId }, select: { contractPlan: true, contractStartedAt: true, firstWentLiveAt: true, launchBonus: { select: { id: true } } } });
      let termStartedAt: string | null = null;
      let termWasFrom: string | null = null;
      if (firstLaunch && c?.contractPlan === 'one_year' && !c.launchBonus && c.firstWentLiveAt && (!c.contractStartedAt || c.contractStartedAt < c.firstWentLiveAt)) {
        await tx.course.update({ where: { id: courseId }, data: { contractStartedAt: c.firstWentLiveAt, contractEndsAt: oneYearOn(c.firstWentLiveAt) } });
        termStartedAt = c.firstWentLiveAt.toISOString();
        termWasFrom = c.contractStartedAt?.toISOString() ?? null;
      }
      return { bonus: await claimIn(tx, courseId, by, undefined, mayClaim), termStartedAt, termWasFrom };
    });
  } catch (e) {
    console.error('[go-live] launch bonus or term not recorded', courseId, e);
    return null;
  }
}

/** The last day of a one-year term that starts on `start` (the day before the anniversary). */
export function oneYearOn(start: Date): Date {
  const d = new Date(start);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return new Date(d.getTime() - DAY);
}

/**
 * The daily contract-trials cron: every trial whose free month has ended moves to month-to-month, the plan a course
 * is on when it has not chosen (no bonus, cancel anytime). Its start is the day the trial ended.
 * The update re-checks the plan and the date, so a course converted by hand in the same moment is left alone.
 */
export async function endTrials(now = new Date()): Promise<{ moved: number }> {
  const due = await prisma.course.findMany({ where: { contractPlan: 'trial', trialEndsAt: { lte: now } }, select: { id: true, trialEndsAt: true } });
  let moved = 0;
  for (const c of due) {
    const r = await prisma.course.updateMany({
      where: { id: c.id, contractPlan: 'trial', trialEndsAt: { lte: now } },
      data: { contractPlan: 'month_to_month', contractStartedAt: c.trialEndsAt ?? now, trialEndsAt: null, contractEndsAt: null },
    });
    moved += r.count;
  }
  return { moved };
}

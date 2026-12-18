// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"), PR 3: the owner side of setup,
// read and written by /api/operator/setup (behind SETUP_V2_ON, lib/onboarding-switch). The step list itself is
// lib/setup-steps; the real facts (agreements, Stripe, live, real rates and policy) come from lib/course-golive's
// setupFacts, so the owner's frame, admin's Setup tab and goLive() never disagree.
//
// What is added here:
//   - stripeStarted: the owner has submitted their details and Stripe is reviewing them. Read from Stripe itself
//     (accounts.retrieve on the connected account: details_submitted && not fully active, where fully active is
//     the callback's own test that sets stripeAccountActive, lib/stripe-return isStripeFullyActive). A bare stripeAccountId
//     is never "started" (the connect route saves it the moment Connect is clicked), and a Stripe error reads as
//     not started, so a Stripe outage can only show Get paid as To do, never block anything.
//   - pageDataMissing: when a page may be stamped done (page_done); see its comment for each page.
//   - FIX_PAGE: the page each Go live row's Fix opens (the mockup's checks(), 4th column).
import { prisma } from './prisma';
import { stripe } from './stripe';
import { counterSetupGaps, isBookableSchedule, isSavedCancelPolicy, nameAddressComplete, setupFacts, SETUP_FACTS_SELECT, type CounterGaps, type SetupFacts } from './course-golive';
import type { GoLiveRowKey, PageKey } from './setup-steps';
import { isStripeFullyActive } from './stripe-return';
import { readCountersAnswers, readDevices, type CountersAnswers, type SetupDevice } from './setup-counters';
import { readerStepView } from './reader-orders';
import type { ReaderStepView } from './reader-catalog';

/** Where a Go live row's Fix goes: a page of step 2, a counter-mode page, or the one-fact steps. */
export type FixTarget = PageKey | 'agreements' | 'paid' | 'reader';
export const FIX_PAGE: Record<GoLiveRowKey, FixTarget> = {
  agreements: 'agreements', stripe: 'paid', basics: 'basics', rates: 'rates', cancel: 'cancel',
  // READER-1: "Your card reader", the frame's last page of Set up your devices (only while READER_LEND_ON).
  reader: 'reader',
  counters: 'counters', devices: 'devices', logo: 'look', ownerApp: 'devices',
};

/** Pages the owner's page_done may stamp today. counters, tabs, pins and devices are never stamped by page_done:
 *  each is stamped by its own action once it is answered (SETUP-COUNTERS-FORMS, Cam 2026-12-07; the setup route's
 *  counters, pins_just_me, pins_team and device_* actions), and what they set up comes with counter mode. */
export const SETUP_PAGES_NOW = ['basics', 'rates', 'cancel', 'look', 'extras'] as const;
export const SETUP_PAGES_LATER = ['counters', 'tabs', 'pins', 'devices'] as const;
export type SetupPageNow = typeof SETUP_PAGES_NOW[number];
export const COMES_WITH_COUNTER_MODE = 'Comes with counter mode';

export const isPageNow = (p: unknown): p is SetupPageNow => typeof p === 'string' && (SETUP_PAGES_NOW as readonly string[]).includes(p);
export const isPageLater = (p: unknown): boolean => typeof p === 'string' && (SETUP_PAGES_LATER as readonly string[]).includes(p);

/** The Course fields the page checks read. */
export type PageCourse = {
  name: string; address: string; city: string; state: string; zipCode: string;
  bookingAccent: string | null; logoUrl: string;
  cancellationHours: number; lateCancellationFeeCents: number; lateFeeBasis: string; lateFeeTiming: string;
  noShowFeeCents: number; noShowFeeBasis: string; autoNoShowMinutes: number | null; checkInWindowHours: number;
  schedules: Parameters<typeof isBookableSchedule>[0][];
};
export type PageSetup = { hasMemberships: boolean | null; runsEvents: boolean | null };

/**
 * Pure: why this page can't be marked done yet (the owner-facing reason), or null when it can.
 *   basics: name, address, city, state and zip are all set.
 *   rates:  a bookable priced schedule exists (goLive's own isBookableSchedule).
 *   cancel: the stored policy is whole and valid (goLive's own isSavedCancelPolicy). The stamp records that the
 *           owner reviewed and accepted the policy shown to them (worded by describePolicy()) by pressing Continue,
 *           as in the mockup, defaults included. It does NOT prove they edited or saved anything.
 *   look:   always passes. As in the mockup, Continue on Logo and photos always succeeds, even with nothing saved:
 *           "Logo added" is a Can wait row and reads the real logo (Course.logoUrl, in setupFacts), not this stamp.
 *   extras: both switches are answered.
 */
export function pageDataMissing(page: SetupPageNow, c: PageCourse, s: PageSetup): string | null {
  switch (page) {
    case 'basics':
      return nameAddressComplete(c) ? null : 'Add the course’s name and full address first.';
    case 'rates':
      return c.schedules.some(isBookableSchedule) ? null : 'Add at least one bookable schedule with a price first.';
    case 'cancel':
      return isSavedCancelPolicy(c) ? null : 'Save your cancellation policy first.';
    case 'look':
      return null;
    case 'extras':
      return s.hasMemberships != null && s.runsEvents != null ? null : 'Answer both questions first.';
  }
}

/** Pure: the Stripe account object says the owner submitted their details and Stripe is reviewing them. */
export function stripeAccountUnderReview(a: (Parameters<typeof isStripeFullyActive>[0] & { details_submitted?: boolean | null }) | null | undefined): boolean {
  return !!a && a.details_submitted === true && !isStripeFullyActive(a);
}

/**
 * Get paid is waiting on Stripe. Reads the connected account from Stripe only when there is one and the course is
 * not already active (an active course's Get paid is done, so the call would change nothing). Never throws.
 */
export async function stripeStartedFor(c: { stripeAccountId: string | null; stripeAccountActive: boolean }): Promise<boolean> {
  if (!c.stripeAccountId || c.stripeAccountActive) return false;
  try {
    return stripeAccountUnderReview(await stripe.accounts.retrieve(c.stripeAccountId));
  } catch (e) {
    console.error('[setup] Stripe account read failed:', e instanceof Error ? e.message : String(e));
    return false;
  }
}

export const PAGE_COURSE_SELECT = {
  name: true, address: true, city: true, state: true, zipCode: true, bookingAccent: true, logoUrl: true,
  cancellationHours: true, lateCancellationFeeCents: true, lateFeeBasis: true, lateFeeTiming: true,
  noShowFeeCents: true, noShowFeeBasis: true, autoNoShowMinutes: true, checkInWindowHours: true,
  schedules: { select: { active: true, daysOfWeek: true, startTime: true, endTime: true, intervalMinutes: true, greenFeeWeekdayCents: true, greenFeeWeekendCents: true, productId: true, product: { select: { active: true } } } },
} as const;

export type OwnerSetupView = {
  courseId: string;
  live: boolean;
  progress: NonNullable<SetupFacts['progress']>;
  /** Each page of step 2 (and the counter-mode pages) with whether it is done. */
  pages: Record<PageKey, boolean>;
  hasMemberships: boolean | null;
  runsEvents: boolean | null;
  /** SETUP-COUNTERS-FORMS: what was answered on steps 4-6 (lib/setup-counters). null / false / [] = not answered. */
  counters: CountersAnswers | null;
  pinsJustMe: boolean;
  devices: SetupDevice[];
  /** READER-1: the "Your card reader" page (lib/reader-orders readerStepView); null while READER_LEND_ON is off,
   *  and then the frame has no such page. */
  reader: ReaderStepView | null;
  /** #778: with counter mode on, what is still missing on Team → Counters (lib/course-golive counterSetupGaps), so
   *  steps 4-6 say what to do; null with counter mode off. */
  counterGaps: CounterGaps | null;
  /** The page each Go live row's Fix opens, keyed by the row. */
  fix: Record<GoLiveRowKey, FixTarget>;
  /** Only the owner presses We're ready to go live (a manager sees the checklist), only for the first go-live of
   *  a course that is not archived (askToGoLive's own refusals), and only until they have pressed it. */
  canPressGoLive: boolean;
  /** The owner pressed We're ready to go live and admin has not set the course live yet (Cam 2026-12-03). */
  waitingForApproval: boolean;
  /** When the owner pressed it (ISO), or null. */
  readyAt: string | null;
};

/** The owner's frame's state for one course, or null when it is not a v2 course (no CourseSetup row). */
export async function ownerSetupView(courseId: string, opts: { isOwner: boolean }): Promise<OwnerSetupView | null> {
  const [course, setup] = await Promise.all([
    prisma.course.findUnique({ where: { id: courseId }, select: { stripeAccountId: true, stripeAccountActive: true, firstWentLiveAt: true, archivedAt: true } }),
    prisma.courseSetup.findUnique({ where: { courseId }, select: { hasMemberships: true, runsEvents: true, readyAt: true, countersAnswers: true, pinsJustMe: true, devicesList: true } }),
  ]);
  if (!course || !setup) return null;
  const stripeStarted = await stripeStartedFor(course);
  // READER-1: read first (it may ask Stripe about the course's readers), so the facts below see what it found.
  const reader = await readerStepView(courseId);
  const facts = await setupFacts(courseId, undefined, { stripeStarted });
  if (!facts?.progress) return null;
  const pages = {} as Record<PageKey, boolean>;
  for (const step of facts.progress.steps) for (const p of step.pages) pages[p.key] = p.done;
  const rows = facts.progress.countersBuilt
    ? await prisma.course.findUnique({ where: { id: courseId }, select: { operatorId: true, counters: SETUP_FACTS_SELECT.counters, counterPeople: SETUP_FACTS_SELECT.counterPeople, staff: SETUP_FACTS_SELECT.staff } })
    : null;
  return {
    courseId,
    live: facts.live,
    progress: facts.progress,
    pages,
    hasMemberships: setup.hasMemberships,
    runsEvents: setup.runsEvents,
    counters: readCountersAnswers(setup.countersAnswers),
    pinsJustMe: setup.pinsJustMe === true,
    devices: readDevices(setup.devicesList),
    reader,
    counterGaps: rows ? counterSetupGaps(rows) : null,
    fix: FIX_PAGE,
    // askToGoLive's refusals: an archived course, or one live before, is set live again only by admin.
    // Waiting only while the request stands AND nothing blocks (review): if something breaks after the press, the
    // owner sees the checklist again; once fixed, the request stands again with no second press or email.
    canPressGoLive: opts.isOwner && facts.progress.canGoLive && !course.firstWentLiveAt && !course.archivedAt && !setup.readyAt,
    waitingForApproval: !!setup.readyAt && !facts.live && facts.progress.canGoLive,
    readyAt: setup.readyAt && facts.progress.canGoLive ? setup.readyAt.toISOString() : null,
  };
}

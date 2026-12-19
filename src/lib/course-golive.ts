// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"): ONE goLive() that every path
// that sets a course live goes through: Set live on the one page per course and on the course page, both
// PATCH api/admin/course-detail active:true (the inquiry's old mark_live is retired, RETIRE-OLD-INQUIRY). Only admin sets a course live (Cam 2026-12-03: "admin
// approved first"): the owner's setup frame asks with askToGoLive(), which stamps CourseSetup.readyAt and tells
// admin@, and admin's Set live is the approval.
//
// The gate (STRIPE RULE FINAL + AGREEMENT = GO-LIVE GATE, RUN_QUEUE): Stripe connected and the Operator
// Agreement accepted — exactly today's two absolutes, same order, same words, no override, ever. A course set up
// through onboarding v2 (it has a CourseSetup row) must also have no Blocking row on Go live's checklist
// (lib/setup-steps): Rates and tee times set and Cancellation policy set — each read from what the course really
// has saved, not from the page's doneAt stamp alone (setupFacts below). A course with no CourseSetup row (every
// course before v2) is gated exactly as before.
//
// What goLive() does after the gate: sets the course live (active, liveStatus 'live') and the two first-go-live
// READER-1 (Cam 2026-12-07), READER-LEND (Cam 2026-12-08: "every single course no course has been set up without
// it"): while READER_REQUIRED is on (lib/reader-switch), EVERY course that is not a test course must also have a
// card reader set up, a course from the old setup (no CourseSetup row) too: for a v2 course it is the Blocking row
// "Card reader set up" (lib/setup-steps); for an old-setup course, the same check on its own (oldSetupReaderRefusal),
// with the same words. Both read Course.readerOnlineAt after asking Stripe for the course's readers
// (refreshReaderOnline), so it is what Stripe says now, or, if Stripe can't be reached, the last time it said one
// was online.
//
// hooks every path already had (CS-1's first check-in call 14 days out, MP-5e's firstWentLiveAt), each only when
// unset, and it clears CourseSetup.readyAt (the owner's request is answered). An admin path keeps everything else it did before itself (its audit entry, its inquiry move, its email),
// so neither admin path changes behaviour.
import { prisma } from './prisma';
import { claimOnGoLive, type GoLiveClaim } from './contract-plans';
import { counterModeOn } from './counter-mode';
import type { Prisma } from '@prisma/client';
import { computeStripeGoLiveCheck } from './go-live-preflight';
import { hasAcceptedAgreement } from './agreement-gate';
import { firstCheckInAfterGoLive } from './course-checkin';
import { setupV2Progress, READER_ROW_LABEL, type SetupProgress, type GoLiveCheck } from './setup-steps';
import { ownerAppInstalled } from './setup-devices';
import { policyFrom, describePolicy, isLateFeeTiming, isFeeBasis } from './cancel-policy';
import { CANCELLATION_HOURS_MAX } from './settings-validation';
import { sendCourseReadyToGoLiveAlert } from './email';
import { readerSwitch } from './reader-switch';
import { isPubliclyBookable } from './booking-open';
import { readerGate, refreshReaderOnline } from './reader-orders';
import { deviceDeadReason } from './counter-device';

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
  name: true, address: true, city: true, state: true, zipCode: true,
  // READER-1: the reader facts Go live's row reads (lib/reader-orders readerGate).
  isTest: true, readerOnlineAt: true, readerOrders: { where: { openKey: { not: null } }, select: { status: true } },
  cancellationHours: true, lateCancellationFeeCents: true, lateFeeBasis: true, lateFeeTiming: true,
  noShowFeeCents: true, noShowFeeBasis: true, autoNoShowMinutes: true, checkInWindowHours: true,
  setup: true,
  // COUNTER-MODE part 4c: with counter mode on, steps 4-6 are read from these real rows (counterSetupPages), never
  // from the answer stamps. Live counters, their tablets not removed, live PINs and the staff logins still on.
  counters: { where: { archivedAt: null }, select: { id: true, tabs: true, createdAt: true, devices: { where: { revokedAt: null }, select: { revokedAt: true, expiresAt: true, lastUsedAt: true, createdAt: true } } } },
  counterPeople: { where: { active: true, pinHash: { not: null } }, select: { kind: true, counterId: true, staffId: true, operatorId: true, pinSetAt: true } },
  staff: { where: { active: true, disabledAt: null, removedAt: null }, select: { id: true } },
  // #802: the dashboard devices that ran as the installed app ("Your own phone has the app" reads the owner's).
  operatorDevices: { where: { revokedAt: null, installedAt: { not: null } }, select: { operatorId: true, browser: true } },
  schedules: { select: { active: true, daysOfWeek: true, startTime: true, endTime: true, intervalMinutes: true, greenFeeWeekdayCents: true, greenFeeWeekendCents: true, productId: true, product: { select: { active: true } } } },
} as const;
type SetupFactsCourse = Prisma.CourseGetPayload<{ select: typeof SETUP_FACTS_SELECT }>;

/**
 * COUNTER-MODE part 4c (SETUP-COUNTERS-FORMS: "whoever flips countersBuilt must first re-derive or clear those
 * stamps"): with counter mode on, the four counter pages of steps 4-6 are worked out from real data, never from the
 * owner's answer stamps (which only ever meant "answered"). Pure. A page's date is the moment the real thing became
 * true, or null:
 *   counters  at least one live (not archived) counter;
 *   tabs      every live counter shows at least one tab;
 *   pins      every live counter can be opened by a live PIN: a shared PIN of that counter, or a person's PIN for any
 *             counter or that one, the person active, and a PIN tied to a staff login only while that login is on
 *             (active, not disabled or removed), one tied to the owner only while they still own the course
 *             (the same rules the PIN pad applies, lib/counter-pin personFor);
 *   devices   every live counter has a working tablet: paired and not removed, within its 90 days, and used in the
 *             last 14 (lib/counter-device deviceDeadReason, the check every PIN makes).
 * Build's choice, not yet seen by Cam: EVERY live counter needs its PIN and its tablet, a card-only one and a cash
 * one alike (a counter is a register station with its own tablet, COUNTER-MODE part 2); a course with no counter at
 * all cannot pass "Counters and PINs set".
 */
export type CounterSetupRows = Pick<SetupFactsCourse, 'counters' | 'counterPeople' | 'staff' | 'operatorId'>;
/** Each live counter with its live PINs and working tablets (the rules counterSetupPages reads). Pure. */
function counterReadiness(c: CounterSetupRows, now: Date) {
  const staffOn = new Set(c.staff.map(s => s.id));
  const pinOk = (p: CounterSetupRows['counterPeople'][number]) =>
    (p.staffId ? staffOn.has(p.staffId) : true) && (p.operatorId ? p.operatorId === c.operatorId : true);
  const pinsFor = (counterId: string) => c.counterPeople.filter(p => pinOk(p) && (p.kind === 'shared' ? p.counterId === counterId : p.counterId == null || p.counterId === counterId));
  return c.counters.map(k => ({ counter: k, pins: pinsFor(k.id), tablets: k.devices.filter(d => deviceDeadReason(d, now) === null) }));
}

export function counterSetupPages(c: CounterSetupRows, now: Date = new Date()): { countersDoneAt: Date | null; tabsDoneAt: Date | null; pinsDoneAt: Date | null; devicesDoneAt: Date | null } {
  const live = c.counters;
  if (!live.length) return { countersDoneAt: null, tabsDoneAt: null, pinsDoneAt: null, devicesDoneAt: null };
  const latest = (ds: Date[]) => new Date(Math.max(...ds.map(d => d.getTime())));
  const ready = counterReadiness(c, now);
  const countersDoneAt = latest(live.map(k => k.createdAt));
  const tabsDoneAt = live.every(k => k.tabs.length > 0) ? countersDoneAt : null;
  const pins = ready.map(r => r.pins);
  const pinsDoneAt = pins.every(ps => ps.length > 0) ? latest(pins.map(ps => new Date(Math.min(...ps.map(p => (p.pinSetAt ?? countersDoneAt).getTime()))))) : null;
  const tablets = ready.map(r => r.tablets);
  const devicesDoneAt = tablets.every(ts => ts.length > 0) ? latest(tablets.map(ts => new Date(Math.min(...ts.map(d => d.createdAt.getTime()))))) : null;
  return { countersDoneAt, tabsDoneAt, pinsDoneAt, devicesDoneAt };
}

/** What is still missing for steps 4-6 with counter mode on, by the same rules as counterSetupPages: how many live
 *  counters there are, and how many have no tab, no live PIN or no working tablet. Pure. (#778: setup says what to do.) */
export type CounterGaps = { counters: number; noTabs: number; noPin: number; noTablet: number };
export function counterSetupGaps(c: CounterSetupRows, now: Date = new Date()): CounterGaps {
  const ready = counterReadiness(c, now);
  return {
    counters: ready.length,
    noTabs: ready.filter(r => r.counter.tabs.length === 0).length,
    noPin: ready.filter(r => r.pins.length === 0).length,
    noTablet: ready.filter(r => r.tablets.length === 0).length,
  };
}

/** Pure: the setup progress of a course read with SETUP_FACTS_SELECT, given the two gate facts. Rates and
 *  Cancellations count only when stamped AND real; "Logo added" reads the real logo. */
export function setupProgressFor(course: SetupFactsCourse & { setup: NonNullable<SetupFactsCourse['setup']> }, f: { agreementsSigned: boolean; stripeActive: boolean; stripeStarted?: boolean }, now: Date = new Date()): SetupProgress {
  const ratesReal = course.schedules.some(isBookableSchedule);
  const cancelReal = isSavedCancelPolicy(course);
  const s = course.setup;
  const basicsReal = nameAddressComplete(course);
  const countersOn = counterModeOn(); // lib/counter-mode: the one switch
  return setupV2Progress({
    // Course basics, like Rates and Cancellations, counts only when stamped AND real (a cleared address undoes it).
    // COUNTER-MODE part 4c: with counter mode on, steps 4-6 come from the real counters, PINs and tablets, and the
    // answer stamps are ignored (a course that answered early is not Ready until they exist); off, the stamps as before.
    setup: { ...s, basicsDoneAt: basicsReal ? s.basicsDoneAt : null, ratesDoneAt: ratesReal ? s.ratesDoneAt : null, cancelDoneAt: cancelReal ? s.cancelDoneAt : null,
      ...(countersOn ? counterSetupPages(course, now) : {}) },
    // GO-LIVE-ADDRESS (Cam 2026-12-07): "Name and full address set" blocks going live, read from the course itself.
    nameAddressSet: basicsReal,
    agreementsSigned: f.agreementsSigned, stripeActive: f.stripeActive, stripeStarted: !!f.stripeStarted, live: course.active, countersBuilt: countersOn,
    // "Logo added" reads the real logo, not the Logo and photos page's doneAt (that page can be passed without one).
    logoAdded: course.logoUrl.trim() !== '',
    // "Your own phone has the app": #802 (Beast 2026-12-18), one of the owner's own phones was seen running as the
    // installed app (lib/setup-devices), no longer a button pressed on a typed list. A Can wait row, so it never
    // gates going live.
    ownerAppInstalled: ownerAppInstalled(course),
    // READER-1: undefined (no row, no gate) unless READER_REQUIRED is on and this is not a test course.
    reader: readerGate(course),
  });
}

/** GO-LIVE-ADDRESS: the course has its name and full address (street, city, state, ZIP). The one test, for Course
 *  basics' page_done (lib/setup-owner pageDataMissing) and the Go live gate. */
export function nameAddressComplete(c: { name: string; address: string; city: string; state: string; zipCode: string }): boolean {
  return [c.name, c.address, c.city, c.state, c.zipCode].every(v => typeof v === 'string' && v.trim() !== '');
}

/** Who sets a course live: admin only (Cam 2026-12-03: "it should be admin approved first"). The owner asks
 *  with askToGoLive() below; admin's Set live (course-detail PATCH) is the approval. */
export type GoLiveActor = { kind: 'admin'; adminId: string; name: string };

export type GoLiveRefusal = { ok: false; status: number; error: string; missing: 'stripe' | 'agreement' | 'setup' | 'live' | 'owner'; blocking?: string[] };
export type GoLiveResult = { ok: true; bonus?: GoLiveClaim | null } | GoLiveRefusal;

const blockingRows = (p: SetupProgress): GoLiveCheck[] => p.goLive.filter(r => r.line === 'Blocking');

/** The go-live gate every path shares: Stripe, then the agreement (today's exact words), then — for a v2 course,
 *  or whenever `requireSetup` — no Blocking row on Go live's checklist; for an old-setup course, the card reader alone
 *  (READER-LEND, only while READER_REQUIRED). null when the course may go live. */
async function goLiveGate(courseId: string, requireSetup: boolean): Promise<GoLiveRefusal | null> {
  const [stripeCheck, agreementOk] = await Promise.all([
    computeStripeGoLiveCheck(courseId),
    hasAcceptedAgreement(courseId),
  ]);
  if (stripeCheck && !stripeCheck.ok) return { ok: false, status: 400, error: GO_LIVE_STRIPE_ERROR, missing: 'stripe' };
  if (!agreementOk) return { ok: false, status: 400, error: GO_LIVE_AGREEMENT_ERROR, missing: 'agreement' };

  const hasSetup = (await prisma.courseSetup.count({ where: { courseId } })) > 0;
  // READER-1: ask Stripe now, so "Card reader set up" is read from a fresh Course.readerOnlineAt below.
  if (readerSwitch.required()) await refreshReaderOnline(courseId);
  if (!hasSetup && !requireSetup) return oldSetupReaderRefusal(courseId);
  const facts = await setupFacts(courseId, { agreementsSigned: agreementOk, stripeActive: !!stripeCheck?.ok });
  if (!facts?.progress) return { ok: false, status: 404, error: 'Not found', missing: 'setup' };
  const blocking = blockingRows(facts.progress);
  if (blocking.length) {
    return { ok: false, status: 400, missing: 'setup', blocking: blocking.map(r => r.label), error: `Before this course can go live: ${blocking.map(r => r.label.toLowerCase()).join(', ')}.` };
  }
  return null;
}

/** READER-LEND: a course from the old setup has no checklist, but needs a card reader all the same (while
 *  READER_REQUIRED is on; never a test course). The refusal reads as the v2 row's does. */
async function oldSetupReaderRefusal(courseId: string): Promise<GoLiveRefusal | null> {
  if (!readerSwitch.required()) return null;
  const c = await prisma.course.findUnique({ where: { id: courseId }, select: { isTest: true, readerOnlineAt: true, readerOrders: { where: { openKey: { not: null } }, select: { status: true } } } });
  const gate = c ? readerGate(c) : undefined;
  if (!gate || gate.ready) return null;
  return { ok: false, status: 400, missing: 'setup', blocking: [READER_ROW_LABEL], error: `Before this course can go live: ${READER_ROW_LABEL.toLowerCase()}.` };
}

/**
 * Set a course live (admin only). Refusals are returned (never thrown) with today's exact words and `missing` code;
 * an admin route answers them as `{ error, missing }` with `status`. `opensAt`: when the booking page opens to golfers
 * (OPENS-LATER; null: now). `now`: the moment the hooks are stamped with.
 * The calling admin route keeps its own audit entry, inquiry move and go-live email.
 */
export async function goLive(courseId: string, actor: GoLiveActor, opensAt: Date | null = null, now: Date = new Date()): Promise<GoLiveResult> {
  const refused = await goLiveGate(courseId, false);
  if (refused) return refused;
  // OPENS-LATER (Cam 2026-12-07): the dashboard opens now, the booking page at `opensAt` (the time chosen in the Set live
  // review; null: open now). A course whose page golfers can already book from keeps it open: pressing Set live on it
  // again never closes the page.
  const was = await prisma.course.findUnique({ where: { id: courseId }, select: { active: true, bookingOpensAt: true, welcomeEmailSentAt: true } });
  const keepOpen = !!was && isPubliclyBookable(was, now);
  await prisma.course.update({ where: { id: courseId }, data: { active: true, liveStatus: 'live', ...(keepOpen ? {} : { bookingOpensAt: opensAt }) } });
  await prisma.course.updateMany({ where: { id: courseId, nextCheckInAt: null }, data: { nextCheckInAt: firstCheckInAfterGoLive(now) } });
  const first = await prisma.course.updateMany({ where: { id: courseId, firstWentLiveAt: null }, data: { firstWentLiveAt: now } });
  // LAUNCH-BONUS (Cam 2026-12-18): a one-year course's term starts at its first launch; Set live never takes its bonus
  // place (Cam claims it from the plan card). The outcome goes to the admin route's response and audit.
  const firstLaunch = first.count === 1 && !was?.active && !was?.welcomeEmailSentAt;
  const bonus = await claimOnGoLive(courseId, `Set live by ${actor.name}`, firstLaunch);
  // The owner's request is answered: a course taken offline later never reads as "ready to go live" again
  // (the request stays in the settings audit row).
  await prisma.courseSetup.updateMany({ where: { courseId, readyAt: { not: null } }, data: { readyAt: null } });
  return { ok: true, bonus };
}

/**
 * The owner's "We're ready to go live" (Cam 2026-12-03: admin approves first). It never sets the course live.
 * Order: the owner's tenant check first (a course that doesn't exist and one that isn't theirs get the same 403),
 * then the same gate as goLive() (a v2 course is required), then the first-go-live conditions (an archived course,
 * or one live before, is set live again by admin). Then CourseSetup.readyAt is stamped while still null, with the
 * course's settings audit row, in one transaction; a second press is ok and sends nothing. After the commit,
 * admin@ is emailed (awaited; a failure is logged, never undoes the stamp).
 */
export async function askToGoLive(courseId: string, owner: { operatorId: string; name: string }, now: Date = new Date()): Promise<GoLiveResult> {
  const own = await prisma.course.findUnique({ where: { id: courseId }, select: { operatorId: true } });
  if (!own || own.operatorId !== owner.operatorId) return { ok: false, status: 403, error: 'Forbidden', missing: 'owner' };
  const refused = await goLiveGate(courseId, true);
  if (refused) return refused;

  const state = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, select: { name: true, active: true, archivedAt: true, firstWentLiveAt: true } });
  if (state.archivedAt) return { ok: false, status: 409, error: 'This course is archived. Ask GreenReserve to bring it back.', missing: 'live' };
  if (state.active) return { ok: false, status: 409, error: 'This course is already live.', missing: 'live' };
  if (state.firstWentLiveAt) return { ok: false, status: 409, error: 'This course has been live before. Ask GreenReserve to set it live again.', missing: 'live' };

  const stamped = await prisma.$transaction(async tx => {
    // The first-go-live conditions are in the write too (review): a Set live or an archive landing between the
    // read above and here must not leave a request (and an email) on a course that is live or archived.
    const r = await tx.courseSetup.updateMany({
      where: { courseId, readyAt: null, course: { is: { operatorId: owner.operatorId, active: false, archivedAt: null, firstWentLiveAt: null } } },
      data: { readyAt: now },
    });
    if (r.count !== 1) return false;
    await tx.courseSettingChange.create({ data: { courseId, actorType: 'operator', actorId: owner.operatorId, actorName: owner.name.slice(0, 120), field: 'setup.readyToGoLive', before: '', after: now.toISOString(), createdAt: now } });
    return true;
  });
  if (!stamped) {
    // Already asked (a second press: ok, nothing sent), or the course changed under us: answer as the read would.
    const again = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, select: { active: true, archivedAt: true, firstWentLiveAt: true } });
    if (again.archivedAt) return { ok: false, status: 409, error: 'This course is archived. Ask GreenReserve to bring it back.', missing: 'live' };
    if (again.active) return { ok: false, status: 409, error: 'This course is already live.', missing: 'live' };
    if (again.firstWentLiveAt) return { ok: false, status: 409, error: 'This course has been live before. Ask GreenReserve to set it live again.', missing: 'live' };
    return { ok: true };
  }

  // After the commit, never inside it. Awaited; a failure never undoes the request.
  try {
    await sendCourseReadyToGoLiveAlert({ courseName: state.name, courseId, ownerName: owner.name });
  } catch (e) {
    console.error('Ready-to-go-live admin alert failed:', e instanceof Error ? e.message : String(e));
  }
  return { ok: true };
}

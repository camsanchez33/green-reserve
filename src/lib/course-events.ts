// W2-9 Events (Cam 2026-10-21: "help walk through a course working how to
// input an outing or tournament, help with organization and preparation";
// decisions 2026-10-22: the tab is Events; owner + staff with "Run events";
// a default prep checklist; a shotgun holds tee times by round length).
//
// An event HOLDS its tee times: every open tee time in its window is blocked
// with TeeTime.eventId set, so golfers can't book them and the tee sheet can
// name the event. Times generated later (the event is weeks out) are created
// already held (lib/tee-sheet-engine generateTeeTimes reads heldBy()).
// Cancelling or moving the event releases only the times it holds — a time the
// staff blocked by hand is never touched, and a booked time is never held
// (the course is told which ones to move).
//
// Slice (a): setup, hold, contact and price, checklist, players and pairings.
// Payments are slice (b) onward.
import { randomBytes } from 'crypto';
import { prisma } from './prisma';
import { todayIn, addDaysStr } from './course-time';
import { desiredSlots, generateTeeTimes } from './tee-sheet-engine';
import { heldBy, ninesByProduct, eventDays, MAX_LEAGUE_WEEKS, type HoldEvent, type DaysEvent } from './event-hold';
import { cleanTerms } from './event-terms';
import { voidOpenLinks } from './event-payments';
import { requestsOf, followsOf, cleanPlayWith } from './event-groups';
export { heldBy };
// The helpers the event pages run in the browser live in a pure file, so those pages don't
// pull this file's database code into the bundle (security audit 2026-11-24).
import { DEFAULT_TASKS, shotgunWindow, HEADCOUNT_TASK, shotgunLabels, groupStartTime } from './event-shared';
export { DEFAULT_TASKS, shotgunWindow, HEADCOUNT_TASK, shotgunLabels, groupStartTime };

export const EVENT_KINDS = ['outing', 'tournament', 'league', 'other'] as const;
export type EventKind = typeof EVENT_KINDS[number];
export const KIND_LABEL: Record<EventKind, string> = { outing: 'Outing', tournament: 'Tournament', league: 'League night', other: 'Other' };

/** Event setup, simpler (Cam 2026-12-02): a tournament's "How they play". */
export const PLAY_FORMATS = ['scramble', 'best_ball', 'stroke', 'stableford', 'match'] as const;
export const PLAY_FORMAT_LABEL: Record<typeof PLAY_FORMATS[number], string> = { scramble: 'Scramble', best_ball: 'Best ball', stroke: 'Stroke play', stableford: 'Stableford', match: 'Match play' };

export const isTime = (t: unknown): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
export const isDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T12:00:00Z'));

/** The day the organizer's guaranteed headcount is due; null = the course doesn't ask for one. */
export const guaranteeDue = (e: { date: string; guaranteeDaysBefore: number | null }) =>
  e.guaranteeDaysBefore != null ? addDaysStr(e.date, -e.guaranteeDaysBefore) : null;

/**
 * Record (or clear, with '') the number the organizer guaranteed. The course
 * decides what to do with a late or lowered number — nothing is refused for
 * the date. Ticks the "Confirm the headcount" item.
 */
export async function setGuarantee(courseId: string, id: string, value: unknown, actor: string) {
  const event = await prisma.courseEvent.findFirst({ where: { id, courseId }, select: { id: true, status: true } });
  if (!event) return null;
  if (event.status !== 'planned') throw new EventError('This event was cancelled.');
  if (value === '' || value == null) {
    await prisma.courseEvent.update({ where: { id }, data: { guaranteedPlayers: null, guaranteedAt: null, guaranteedBy: '' } });
    return { guaranteedPlayers: null };
  }
  const n = int(value, 1, 1000);
  if (n === null) throw new EventError('The guaranteed headcount has to be a whole number from 1 to 1,000.');
  await prisma.$transaction([
    prisma.courseEvent.update({ where: { id }, data: { guaranteedPlayers: n, guaranteedAt: new Date(), guaranteedBy: actor } }),
    prisma.courseEventTask.updateMany({ where: { eventId: id, label: HEADCOUNT_TASK, doneAt: null }, data: { doneAt: new Date(), doneBy: actor } }),
  ]);
  return { guaranteedPlayers: n };
}

/** The due date of a default task. */
export const dueFor = (date: string, daysBefore: number) => addDaysStr(date, -daysBefore);

/**
 * Tee times: the event takes `groups` consecutive tee times from its first one,
 * on the round it is for (or every round). Read from what the schedule makes
 * that day, so it works before the day's tee times exist.
 */
export async function teeTimesWindow(courseId: string, date: string, start: string, groups: number, productId: string | null): Promise<{ from: string; to: string; found: number }> {
  const [schedules, products] = await Promise.all([
    prisma.teeTimeSchedule.findMany({ where: { courseId, active: true } }),
    prisma.courseProduct.findMany({ where: { courseId }, select: { id: true, holes: true, active: true, nineIds: true } }),
  ]);
  const times = [...new Set([...desiredSlots(date, schedules, products).values()]
    .filter(s => !productId || s.productId === productId).map(s => s.time).filter(t => t >= start))].sort();
  const n = Math.max(1, groups);
  const taken = times.slice(0, n);
  return { from: start, to: taken[taken.length - 1] ?? start, found: taken.length };
}

/** productId → nines, for this course (heldBy's slotNines). */
async function courseNines(courseId: string) {
  return ninesByProduct(await prisma.courseProduct.findMany({ where: { courseId }, select: { id: true, nineIds: true } }));
}

export type HoldReport = { held: number; booked: { date?: string; time: string; golfers: string }[] };

/**
 * Hold the event's window: block every OPEN tee time in it (no players, no
 * bookings, not already blocked) and mark it as the event's. Booked times are
 * left alone and reported so the course can move those groups.
 */
export async function applyHold(event: HoldEvent & DaysEvent & { courseId: string }): Promise<HoldReport> {
  if (event.status !== 'planned') return { held: 0, booked: [] };
  // Event setup, simpler: every day it holds — each week of a league, and the rain date.
  const slots = await prisma.teeTime.findMany({
    where: { courseId: event.courseId, date: { in: eventDays(event) }, time: { gte: event.holdFrom, lte: event.holdTo } },
    select: { id: true, date: true, time: true, productId: true, status: true, playersBooked: true, eventId: true,
      bookings: { where: { status: { not: 'cancelled' } }, select: { golferName: true } } },
  });
  const ninesOf = await courseNines(event.courseId);
  const inScope = slots.filter(s => heldBy([event], s.productId ?? null, s.time, ninesOf(s.productId ?? null)));
  const open = inScope.filter(s => s.playersBooked === 0 && s.bookings.length === 0 && s.status !== 'blocked');
  let held = 0;
  if (open.length) {
    // Conditional on still being open, so a booking that lands meanwhile is never blocked over.
    const r = await prisma.teeTime.updateMany({ where: { id: { in: open.map(s => s.id) }, playersBooked: 0, status: { not: 'blocked' } }, data: { status: 'blocked', eventId: event.id } });
    held = r.count;
  }
  const booked = inScope.filter(s => s.playersBooked > 0 || s.bookings.length > 0)
    .map(s => ({ date: s.date, time: s.time, golfers: s.bookings.map(b => b.golferName).join(', ') || 'booked' }));
  return { held, booked };
}

/**
 * Open times inside a planned event's window that it doesn't hold — a group
 * moved or cancelled out of the window leaves its time on sale (and a time
 * staff reopened by hand) until the course holds it again.
 */
export async function unheldTimes(event: HoldEvent & { courseId: string; date: string }): Promise<string[]> {
  if (event.status !== 'planned') return [];
  const slots = await prisma.teeTime.findMany({
    where: { courseId: event.courseId, date: event.date, time: { gte: event.holdFrom, lte: event.holdTo }, status: { not: 'blocked' }, playersBooked: 0 },
    select: { time: true, productId: true, bookings: { where: { status: { not: 'cancelled' } }, select: { id: true } } },
    orderBy: { time: 'asc' },
  });
  const ninesOf = await courseNines(event.courseId);
  return slots.filter(s => s.bookings.length === 0 && heldBy([event], s.productId ?? null, s.time, ninesOf(s.productId ?? null))).map(s => s.time);
}

/** Release every tee time the event holds (never one a person blocked by hand). */
export async function releaseHold(eventId: string, day: { courseId: string; date: string }): Promise<number> {
  // `day` is the event as it was BEFORE a move. A held time on a day the course
  // has since closed stays blocked; it only leaves the event. Event setup, simpler:
  // an event may hold several days (a league's weeks, a rain date), so each held
  // day is checked on its own.
  const heldDays = (await prisma.teeTime.findMany({ where: { eventId }, select: { date: true }, distinct: ['date'] })).map(r => r.date);
  const closedDays = heldDays.length
    ? (await prisma.blackout.findMany({ where: { courseId: day.courseId, date: { in: heldDays } }, select: { date: true } })).map(b => b.date)
    : [];
  const r = await prisma.teeTime.updateMany({ where: { eventId, status: 'blocked', playersBooked: 0, ...(closedDays.length ? { date: { notIn: closedDays } } : {}) }, data: { status: 'available', eventId: null } });
  // A held time that somehow carries players keeps its block but loses the link.
  await prisma.teeTime.updateMany({ where: { eventId }, data: { eventId: null } });
  return r.count;
}

/** Released days go back to what the schedule makes (only days not yet gone). */
async function regenerateDays(courseId: string, e: DaysEvent) {
  const today = todayIn((await prisma.course.findUnique({ where: { id: courseId }, select: { timezone: true } }))?.timezone);
  // Only days whose tee times are already made: a league's weeks beyond the booking horizon are made later, already right.
  const future = eventDays(e).filter(d => d >= today);
  const made = future.length ? new Set((await prisma.teeTime.findMany({ where: { courseId, date: { in: future } }, select: { date: true }, distinct: ['date'] })).map(r => r.date)) : new Set<string>();
  for (const d of future) if (made.has(d)) await generateTeeTimes(courseId, d);
}

export type EventInput = {
  name?: unknown; kind?: unknown; date?: unknown; format?: unknown; startTime?: unknown; holes?: unknown;
  groups?: unknown; players?: unknown; productId?: unknown; holdTo?: unknown;
  shareCourse?: unknown; holdNineIds?: unknown; keepOpen?: unknown;
  organizerName?: unknown; organizerEmail?: unknown; organizerPhone?: unknown;
  pricePerPlayer?: unknown; includes?: unknown; terms?: unknown; notes?: unknown;
  /** Events lists (Cam 2026-11-17): the course's own name for the kind of event (kind 'other'). */
  kindLabel?: unknown;
  /** Cam 2026-10-24: organizer | players. */
  payer?: unknown;
  /** Organizer events: the guaranteed headcount is due this many days before ('' = no deadline). */
  guaranteeDaysBefore?: unknown;
  /** Event setup, simpler (Cam 2026-12-02): payments offered or not; a tournament's format; a league's weekly repeat; the Terms answers. */
  paymentsOn?: unknown; playFormat?: unknown; repeatWeekly?: unknown; repeatUntil?: unknown;
  refunds?: unknown; refundDaysBefore?: unknown; weatherPlan?: unknown; rainDate?: unknown; weatherRefunds?: unknown; termsNote?: unknown;
};

/** The setup fields an older form may leave out: kept from the stored event when it does. */
type SetupStored = { paymentsOn: boolean; playFormat: string; repeatWeekly: boolean; repeatUntil: string | null;
  refunds: boolean | null; refundDaysBefore: number | null; weatherPlan: string; rainDate: string | null; weatherRefunds: boolean | null; termsNote: string; payer: string };

export class EventError extends Error {}

const str = (v: unknown, max: number) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
const int = (v: unknown, lo: number, hi: number) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };

/** Validate and normalise an event's fields, and work out its hold window. Throws EventError. */
export async function eventFields(courseId: string, input: EventInput, opts: { allowPast?: boolean; existing?: SetupStored | null } = {}) {
  const name = str(input.name, 120);
  if (!name) throw new EventError('Give the event a name.');
  const kind = (EVENT_KINDS as readonly string[]).includes(String(input.kind)) ? String(input.kind) as EventKind : 'outing';
  // The course's own kind of event is an 'other' event with the course's name for it.
  const kindLabel = kind === 'other' ? str(input.kindLabel, 60) : '';
  if (!isDate(input.date)) throw new EventError('Pick the date.');
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { timezone: true, holes: true } });
  if (!opts.allowPast && input.date < todayIn(course?.timezone)) throw new EventError('That date has already gone.');
  const format = input.format === 'tee_times' ? 'tee_times' : 'shotgun';
  if (!isTime(input.startTime)) throw new EventError(format === 'shotgun' ? 'Pick the shotgun start time.' : 'Pick the first tee time.');
  const holes = input.holes === 9 || input.holes === '9' ? 9 : 18;
  const groups = int(input.groups ?? 0, 0, 200);
  const players = int(input.players ?? 0, 0, 1000);
  if (groups === null) throw new EventError('Groups has to be a whole number up to 200.');
  if (players === null) throw new EventError('Players has to be a whole number up to 1,000.');
  let productId: string | null = null;
  if (format === 'tee_times' && input.productId) {
    const p = await prisma.courseProduct.findFirst({ where: { id: String(input.productId), courseId }, select: { id: true } });
    if (!p) throw new EventError('That round isn’t on this course.');
    productId = p.id;
  }
  let window: { from: string; to: string };
  let found: number | null = null;
  if (format === 'shotgun') window = shotgunWindow(input.startTime, holes);
  else {
    if (!groups) throw new EventError('How many groups go off? It sets how many tee times are held.');
    const w = await teeTimesWindow(courseId, input.date, input.startTime, groups, productId);
    window = { from: w.from, to: w.to }; found = w.found;
  }
  // The course may end the hold at a time of its own.
  if (input.holdTo != null && input.holdTo !== '') {
    if (!isTime(input.holdTo) || input.holdTo < window.from) throw new EventError('The hold has to end after it starts.');
    window.to = input.holdTo;
  }
  const holdToCustom = input.holdTo != null && input.holdTo !== '';
  const email = str(input.organizerEmail, 200).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new EventError('The organizer’s email doesn’t look right.');
  const price = input.pricePerPlayer == null || input.pricePerPlayer === '' ? 0 : Number(input.pricePerPlayer);
  if (!(price >= 0 && price <= 100000)) throw new EventError('The price per player can’t be negative.');
  // Sharing the course (Cam 2026-10-22): which nines the event uses, and which times stay bookable.
  const shareCourse = input.shareCourse === true;
  let holdNineIds: string[] = [];
  if (shareCourse && format === 'shotgun' && Array.isArray(input.holdNineIds) && input.holdNineIds.length) {
    const ids = [...new Set(input.holdNineIds.map(String))];
    const found = await prisma.nine.findMany({ where: { id: { in: ids }, courseId }, select: { id: true } });
    if (found.length !== ids.length) throw new EventError('One of those nines isn\u2019t on this course.');
    holdNineIds = ids;
  }
  const keepOpen = shareCourse && Array.isArray(input.keepOpen)
    ? [...new Set(input.keepOpen.filter(isTime))].filter(t => t >= window.from && t <= window.to).sort().slice(0, 300) : [];
  const includes = Array.isArray(input.includes) ? input.includes.map(x => str(x, 60)).filter(Boolean).slice(0, 20) : [];
  // Cam 2026-10-24 (after how courses run outings): one organizer paying the course, or each player paying on the sign-up page.
  // Event setup, simpler (Cam 2026-12-02): "Would you like to set up payments for this event?" No = nobody pays through GreenReserve.
  const ex = opts.existing ?? null;
  const paymentsOn = input.paymentsOn === undefined ? (ex?.paymentsOn ?? true) : input.paymentsOn !== false;
  const payer = !paymentsOn
    ? (input.payer === 'organizer' || input.payer === 'players' ? input.payer : (ex?.payer ?? ''))
    : input.payer === 'organizer' || input.payer === 'players' ? input.payer : null;
  if (payer === null) throw new EventError('Say who pays the course: the organizer, or each player.');
  // Only an organizer guarantees a number; players who each pay their own entry don't.
  let guaranteeDaysBefore: number | null = null;
  if (paymentsOn && payer === 'organizer' && input.guaranteeDaysBefore != null && input.guaranteeDaysBefore !== '') {
    guaranteeDaysBefore = int(input.guaranteeDaysBefore, 1, 60);
    if (guaranteeDaysBefore === null) throw new EventError('The headcount deadline has to be 1 to 60 days before the event.');
  }
  // A tournament's "How they play" (optional: the kind sets the starting answer on the form).
  const pf = input.playFormat === undefined ? (ex?.playFormat ?? '') : String(input.playFormat ?? '');
  if (kind === 'tournament' && pf && !(PLAY_FORMATS as readonly string[]).includes(pf)) throw new EventError('Pick how they play.');
  const playFormat = kind === 'tournament' ? pf : '';
  // A league's "Repeats": every week through "Last week it runs".
  const rw = input.repeatWeekly === undefined ? (ex?.repeatWeekly ?? false) : input.repeatWeekly === true;
  const repeatWeekly = kind === 'league' && rw;
  let repeatUntil: string | null = null;
  if (repeatWeekly) {
    const until = input.repeatUntil === undefined ? (ex?.repeatUntil ?? null) : input.repeatUntil;
    if (!until) throw new EventError('Pick the last week it runs.');
    if (!isDate(until)) throw new EventError('Pick a real date for the last week it runs.');
    if (until < addDaysStr(input.date, 7)) throw new EventError('The last week has to be at least a week after the first.');
    if (until > addDaysStr(input.date, 7 * (MAX_LEAGUE_WEEKS - 1))) throw new EventError(`A league can repeat for up to ${MAX_LEAGUE_WEEKS} weeks.`);
    repeatUntil = until;
  }
  const terms = cleanTerms(input as Record<string, unknown>, { paymentsOn, date: input.date, existing: ex });
  if (!terms.ok) throw new EventError(terms.error);
  return {
    data: {
      name, kind, kindLabel, date: input.date, format, startTime: input.startTime, holdFrom: window.from, holdTo: window.to, holdToCustom,
      productId, holes, groups, players, shareCourse, holdNineIds, keepOpen,
      organizerName: str(input.organizerName, 120), organizerEmail: email, organizerPhone: str(input.organizerPhone, 40),
      pricePerPlayerCents: Math.round(price * 100), includes, payer, guaranteeDaysBefore,
      paymentsOn, playFormat, repeatWeekly, repeatUntil, ...terms.value,
      terms: String(input.terms ?? '').trim().slice(0, 4000), notes: String(input.notes ?? '').trim().slice(0, 4000),
    },
    teeTimesFound: found,
  };
}

/**
 * What saving would hold, without saving: the window, how many tee times the
 * schedule makes in it, and the booked ones the course would have to move.
 */
export async function previewEvent(courseId: string, input: EventInput, excludeEventId?: string) {
  const existing = excludeEventId ? await prisma.courseEvent.findFirst({ where: { id: excludeEventId, courseId } }) : null;
  const { data, teeTimesFound } = await eventFields(courseId, input, { allowPast: !!excludeEventId, existing });
  // Event setup, simpler: a weekly league holds the same window every week (and a rain date its day too).
  const days = eventDays(data);
  const [schedules, products, slots] = await Promise.all([
    prisma.teeTimeSchedule.findMany({ where: { courseId, active: true } }),
    prisma.courseProduct.findMany({ where: { courseId }, select: { id: true, holes: true, active: true, nineIds: true } }),
    prisma.teeTime.findMany({
      where: { courseId, date: { in: days }, time: { gte: data.holdFrom, lte: data.holdTo } },
      select: { date: true, time: true, productId: true, playersBooked: true, eventId: true,
        bookings: { where: { status: { not: 'cancelled' } }, select: { golferName: true } } },
    }),
  ]);
  const probe = { id: '', format: data.format, holdFrom: data.holdFrom, holdTo: data.holdTo, productId: data.productId, status: 'planned',
    shareCourse: data.shareCourse, holdNineIds: data.holdNineIds, keepOpen: data.keepOpen };
  const ninesOf = ninesByProduct(products);
  const desired = [...desiredSlots(data.date, schedules, products).values()];
  const planned = desired.filter(s => heldBy([probe], s.productId ?? null, s.time, ninesOf(s.productId ?? null))).length;
  const firstDay = slots.filter(s => s.date === data.date);
  const inScopeAll = slots.filter(s => heldBy([probe], s.productId ?? null, s.time, ninesOf(s.productId ?? null)));
  const inScope = inScopeAll.filter(s => s.date === data.date);
  // Every time the event could take (before any kept open), for the "keep these open" choice.
  const all = { ...probe, keepOpen: [] };
  const windowTimes = [...new Set([...desired.map(s => ({ time: s.time, productId: s.productId ?? null })), ...firstDay.map(s => ({ time: s.time, productId: s.productId ?? null }))]
    .filter(s => heldBy([all], s.productId, s.time, ninesOf(s.productId))).map(s => s.time))].sort();
  const booked = inScopeAll.filter(s => s.playersBooked > 0 || s.bookings.length > 0)
    .map(s => ({ date: s.date, time: s.time, golfers: s.bookings.map(b => b.golferName).join(', ') || 'booked' }));
  const otherEvent = inScopeAll.some(s => s.eventId && s.eventId !== excludeEventId);
  // `days`: every day it holds ("each week for N weeks" = the league's days; the rain date is listed on its own).
  const weeks = data.repeatWeekly ? days.filter(d => d !== data.rainDate).length : 1;
  return { holdFrom: data.holdFrom, holdTo: data.holdTo, teeTimes: Math.max(planned, inScope.length), teeTimesFound, booked, otherEvent, windowTimes, days, weeks, rainDate: data.rainDate };
}

/** Create the event, its default checklist, and hold its tee times. */
export async function createEvent(courseId: string, input: EventInput, actor: string) {
  const { data, teeTimesFound } = await eventFields(courseId, input);
  // An event set up at short notice: an item that would already be past due is due today instead.
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { timezone: true } });
  const today = todayIn(course?.timezone);
  // Events lists (Cam 2026-11-17): the course's own checklist steps follow the built-in ones.
  const own = await prisma.courseEventListItem.findMany({ where: { courseId, list: 'task' }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: { label: true, detail: true, data: true } });
  const ownDays = (d: unknown) => { const n = (d && typeof d === 'object' ? (d as { daysBefore?: unknown }).daysBefore : null); return typeof n === 'number' && Number.isInteger(n) ? n : null; };
  const event = await prisma.courseEvent.create({
    data: {
      ...data, courseId, createdBy: actor,
      tasks: { create: [...DEFAULT_TASKS.map((t, i) => {
        // The headcount item is due when the organizer's guarantee is.
        const days = t.label === HEADCOUNT_TASK && data.guaranteeDaysBefore != null ? data.guaranteeDaysBefore : t.daysBefore;
        const due = dueFor(data.date, days);
        return { label: t.label, dueDate: due < today ? today : due, sortOrder: i };
      }), ...own.map((t, i) => {
        const days = ownDays(t.data);
        const due = days == null ? null : dueFor(data.date, days);
        return { label: t.label, detail: t.detail, dueDate: due == null ? null : due < today ? today : due, sortOrder: DEFAULT_TASKS.length + i };
      })] },
    },
  });
  const hold = await applyHold(event);
  return { event, hold, teeTimesFound };
}

/** Change an event's details; when the date or window moves, its hold moves with it. */
export async function updateEvent(courseId: string, id: string, input: EventInput) {
  const existing = await prisma.courseEvent.findFirst({ where: { id, courseId } });
  if (!existing) return null;
  if (existing.status !== 'planned') throw new EventError('This event was cancelled.');
  const { data, teeTimesFound } = await eventFields(courseId, input, { allowPast: input.date === existing.date, existing });
  // Events lists (Cam 2026-11-17): what's included is edited one line at a time and the
  // own kind name may not be on the form, so a field the save leaves out keeps what is stored.
  if (input.includes === undefined) data.includes = existing.includes;
  if (input.kindLabel === undefined && data.kind === 'other') data.kindLabel = existing.kindLabel;
  if (input.notes === undefined) data.notes = existing.notes;
  if (input.terms === undefined) data.terms = existing.terms;
  const moved = data.date !== existing.date || data.holdFrom !== existing.holdFrom || data.holdTo !== existing.holdTo
    || data.format !== existing.format || data.productId !== existing.productId
    || data.shareCourse !== existing.shareCourse || data.holdNineIds.join() !== existing.holdNineIds.join() || data.keepOpen.join() !== existing.keepOpen.join()
    || eventDays(data).join() !== eventDays(existing).join();
  // The organizer pays the course: nobody pays on the sign-up page.
  // With payments off nobody pays when they sign up either.
  // A new organizer: the old organizer's link stops (it shows their players' details), in the same write; staff send the new one.
  const newOrganizer = !!existing.organizerToken && data.organizerEmail !== existing.organizerEmail;
  const event = await prisma.courseEvent.update({ where: { id }, data: { ...data, ...(data.payer === 'organizer' || !data.paymentsOn ? { signupPay: 'later' } : {}),
    ...(newOrganizer ? { organizerToken: randomBytes(32).toString('base64url') } : {}) } });
  if (data.date !== existing.date) {
    // The checklist moves with the event: every due date shifts by the same number of days.
    const shift = Math.round((Date.parse(data.date + 'T12:00:00Z') - Date.parse(existing.date + 'T12:00:00Z')) / 86_400_000);
    const tasks = await prisma.courseEventTask.findMany({ where: { eventId: id, dueDate: { not: null } }, select: { id: true, dueDate: true } });
    await prisma.$transaction(tasks.map(t => prisma.courseEventTask.update({ where: { id: t.id }, data: { dueDate: addDaysStr(t.dueDate!, shift) } })));
  }
  if (data.guaranteeDaysBefore != null && data.guaranteeDaysBefore !== existing.guaranteeDaysBefore) {
    // A new deadline moves the headcount item with it (unless it's done).
    await prisma.courseEventTask.updateMany({ where: { eventId: id, label: HEADCOUNT_TASK, doneAt: null }, data: { dueDate: dueFor(data.date, data.guaranteeDaysBefore) } });
  }
  // Payments turned off: links already out stop working, as when the event is cancelled (paid money stays; refund it if the course decides to).
  let linksVoided = 0; let linkErrors: string[] = [];
  if (existing.paymentsOn && !data.paymentsOn) { const v = await voidOpenLinks(courseId, id); linksVoided = v.voided; linkErrors = v.failed; }
  if (moved) {
    await releaseHold(id, existing);
    // Released times go back to what the schedule makes (a time it no longer makes is removed), on every day it held.
    await regenerateDays(courseId, existing);
  }
  const hold = await applyHold(event);
  return { event, hold, teeTimesFound, linksVoided, linkErrors };
}

/** Cancel the event and give its tee times back to golfers. */
export async function cancelEvent(courseId: string, id: string) {
  const existing = await prisma.courseEvent.findFirst({ where: { id, courseId } });
  if (!existing) return null;
  await prisma.courseEvent.update({ where: { id }, data: { status: 'cancelled' } });
  const released = await releaseHold(id, existing);
  await regenerateDays(courseId, existing);
  return { released };
}

/**
 * A rain-out, as the event's terms say: 'move' moves the event to its rain date
 * (its hold and checklist move with it, through updateEvent); 'cancel' cancels
 * it (open pay links stop working). A weekly league isn't rained out here: one
 * week moves on its own, which the course does by hand for now.
 */
export async function rainOutEvent(courseId: string, id: string):
  Promise<{ ok: true; value: { moved?: string; cancelled?: boolean; released?: number; linksVoided?: number } } | { ok: false; status: number; error: string }> {
  const event = await prisma.courseEvent.findFirst({ where: { id, courseId } });
  if (!event) return { ok: false, status: 404, error: 'Event not found' };
  if (event.status !== 'planned') return { ok: false, status: 409, error: 'This event was cancelled.' };
  if (!event.weatherPlan) return { ok: false, status: 409, error: 'This event\u2019s terms don\u2019t say what happens in bad weather. Change the date or cancel it instead.' };
  if (event.repeatWeekly) return { ok: false, status: 409, error: 'A league week is moved or cancelled by hand. Change that week on the tee sheet.' };
  if (event.weatherPlan === 'cancel') {
    const r = await cancelEvent(courseId, event.id);
    const links = await voidOpenLinks(courseId, event.id);
    return { ok: true, value: { cancelled: true, released: r?.released ?? 0, linksVoided: links.voided } };
  }
  if (!event.rainDate) return { ok: false, status: 409, error: 'There is no rain date set. Change the date instead.' };
  const rainDate = event.rainDate;
  // The event as it stands, on its rain date. The move uses up the rain date, so the weather answer is cleared (its wording was agreed as it stood).
  const r = await updateEvent(courseId, event.id, {
    name: event.name, kind: event.kind, kindLabel: event.kindLabel, date: rainDate, format: event.format, startTime: event.startTime, holes: event.holes,
    groups: event.groups, players: event.players, productId: event.productId, holdTo: event.holdToCustom ? event.holdTo : '',
    shareCourse: event.shareCourse, holdNineIds: event.holdNineIds, keepOpen: event.keepOpen,
    organizerName: event.organizerName, organizerEmail: event.organizerEmail, organizerPhone: event.organizerPhone,
    pricePerPlayer: event.pricePerPlayerCents / 100, payer: event.payer || (event.paymentsOn ? undefined : ''), guaranteeDaysBefore: event.guaranteeDaysBefore ?? '',
    weatherPlan: '', rainDate: '', weatherRefunds: '',
  });
  if (!r) return { ok: false, status: 404, error: 'Event not found' };
  return { ok: true, value: { moved: rainDate } };
}

/** The distinct times the event holds, in order — group N tees off at the Nth (tee-times events). */
export async function eventHeldTimes(eventId: string, date: string) {
  // Only the event's own day: a league's later weeks and a rain date hold times too, and they must never
  // decide which time a group is emailed (final review 2026-12-11).
  const rows = await prisma.teeTime.findMany({ where: { eventId, date }, select: { time: true }, orderBy: { time: 'asc' } });
  return [...new Set(rows.map(r => r.time))];
}

/** Pure: put players into groups of `size` in list order, numbering groups from 1. Shotgun groups start on holes 1, 2, … (then 1B, 2B, …) */
export function autoPairings<P extends { id: string; groupKey?: string; name?: string; email?: string; playWith?: string; source?: string }>(players: P[], size: number, shotgun: boolean, holes: number): { id: string; groupNo: number; startHole: number | null }[] {
  const n = Math.max(1, Math.min(5, Math.floor(size) || 4));
  // W2-9d: players who signed up together stay together — a sign-up that won't
  // fit in what's left of a group starts the next one (one bigger than a group is split).
  // #751: so do players who named each other in "Plays with" (lib/event-groups requestsOf), placed where the first of them is on the list.
  const requests = requestsOf(players.map(p => ({ ...p, name: p.name ?? '' })));
  const units: P[][] = [];
  const seen = new Set<string>();
  for (const p of players) {
    const req = requests.get(p.id) ?? [p];
    if (seen.has(req[0].id)) continue;
    seen.add(req[0].id);
    const ids = new Set(req.map(m => m.id));
    units.push(players.filter(m => ids.has(m.id)));
  }
  // #751 review: someone who named a player on the public sign-up page (a follow, lib/event-groups followsOf) is laid down
  // with that player's request when the two fit in one group, so they're paired together. Only the follower's own
  // request moves to join them; two people a follower names are never put together through them.
  const mergedAway = new Set<string>();
  for (const [w, targets] of followsOf(players.map(p => ({ ...p, name: p.name ?? '' })))) {
    // Only the follower's own request moves, with any followers it took in: once it has been laid down beside someone,
    // it stays there, so a second follow from inside it can never carry that player off to someone else.
    if (mergedAway.has(w)) continue;
    const from = units.findIndex(u => u.some(m => m.id === w));
    for (const t of targets) {
      const to = units.findIndex(u => u.some(m => m.id === t));
      if (from < 0 || to < 0 || from === to || units[to].length + units[from].length > n) continue;
      for (const m of units[from]) mergedAway.add(m.id);
      units[to] = [...units[to], ...units[from]];
      units.splice(from, 1);
      break;
    }
  }
  const out: { id: string; groupNo: number; startHole: number | null }[] = [];
  let g = 1, used = 0;
  for (const unit of units) {
    if (used > 0 && used + unit.length > n && unit.length <= n) { g++; used = 0; }
    for (const p of unit) {
      if (used === n) { g++; used = 0; }
      out.push({ id: p.id, groupNo: g, startHole: shotgun ? ((g - 1) % holes) + 1 : null });
      used++;
    }
  }
  return out;
}

/** A header cell naming the "Plays with" column (#751). */
const PLAYS_WITH_HEADER = /^(plays?|playing|group(ed)?|paired)\s+with$|^partners?$/i;

/** One line of a list: tabs from a spreadsheet, else commas, keeping commas inside "quotes". */
function splitLine(line: string): string[] {
  if (line.includes('\t')) return line.split('\t').map(c => c.trim());
  const out: string[] = []; let cur = '', q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/**
 * Pure: pasted players — one per line, "Name, email, phone" in any order after the name; tabs from a spreadsheet work too.
 * #751: a header row with a "Plays with" column (Plays with, Playing with, Group with, Partners) gives each player the
 * people they want in their group; that column is read by its place, the rest as before.
 */
export function parsePlayers(text: string): { name: string; email: string; phone: string; playWith: string }[] {
  const out: { name: string; email: string; phone: string; playWith: string }[] = [];
  let playCol = -1, last = false;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    if (!raw.trim()) continue;
    // The first line with a "Plays with" column is the header that says where it is.
    if (!out.length && playCol < 0) {
      const head = splitLine(raw);
      const at = head.findIndex(c => PLAYS_WITH_HEADER.test(c));
      if (at >= 0) { playCol = at; last = at === head.length - 1; continue; }
    }
    let playWith = '';
    let line = raw;
    if (playCol >= 0) {
      const cells = splitLine(raw);
      playWith = (last ? cells.slice(playCol) : [cells[playCol] ?? '']).filter(Boolean).join(', ');
      line = cells.filter((_, i) => last ? i < playCol : i !== playCol).join('\t');
    }
    const cells = line.split(/\t|,|;/).map(c => c.trim()).filter(Boolean);
    if (!cells.length) continue;
    const email = cells.find(c => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) ?? '';
    const phone = cells.find(c => c !== email && /\d{3}.*\d{3}.*\d{4}/.test(c)) ?? '';
    const name = cells.filter(c => c !== email && c !== phone).join(' ').slice(0, 120);
    // A spreadsheet's header row ("Name, Email, Phone"): every cell is a column title.
    if (!email && !phone && cells.every(c => /^((first|last|full|player)\s*)?name$|^e-?mail( address)?$|^(phone|mobile|cell)( number)?$/i.test(c))) continue;
    if (!name) continue;
    out.push({ name, email: email.toLowerCase().slice(0, 200), phone: phone.slice(0, 40), playWith: cleanPlayWith(playWith) });
  }
  return out.slice(0, 500);
}

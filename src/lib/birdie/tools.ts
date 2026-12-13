// BIRDIE_AI_SPEC B4a (Cam 2026-10-05) — live-data READ tools for the operator persona.
//
// Three tools, one rule each:
//   - the course is ALWAYS the session's (`ctx.courseId`); no tool takes a course,
//     and every query filters on it — a prompt naming another course's id gets
//     nothing back, because no input can reach a different courseId;
//   - every tool re-checks the login's own permission here, at run time (the
//     same keys the dashboard routes use). The tool LIST is the same for every
//     session so the cached prompt prefix holds; a login without the permission
//     gets an error result the model turns into words, never the data;
//   - every model-supplied input is validated by hand before it touches a query
//     (no zod in this project), and outputs are compact summaries, not raw rows.
// Nothing here writes. Proposals (B4b) live in their own module.
//
// COURSE-READY (Cam 2026-11-29: "access to cash = READ ONLY"; "who sees money answers: the same people who can see
// money on the dashboard"): the course's money is read through the SAME lib readers the money pages use, each behind
// the SAME permission as its page — get_money (Revenue: money.payments), get_payouts (Payouts: money.payouts),
// get_cancellations (Cancellations: money.cancellations), get_register (Pro shop → Close out: shop.close). A login
// without a tool's permission is never even offered the tool (readToolsFor), and the tool refuses again when it runs.
// get_analytics and get_tee_sheet carry money figures only with money.payments, as the Analytics page and the sheet's
// money line do. No reader here moves money: closing or opening the drawer, charging, refunding and paying out have
// no tool (scripts/assistant-money-test.ts pins it).
// Golfer- and staff-written text (names, notes) is DATA: one line, no angle brackets, capped (courseText).
import type Anthropic from '@anthropic-ai/sdk';
import { prisma } from '../prisma';
import { computeAnalytics, headline, previousRange, type Range } from '../analytics';
import { listSchedules } from '../schedule-service';
import { todayIn, addDaysStr, isValidTimezone, DEFAULT_TZ } from '../course-time';
import { centsToDollarsOr0 } from '../money';
import { allSegments } from '../revenue-extras';
import { declinedCards } from '../operator-home';
import { daySummary, drawerBase, recentCloses, sessionCloses, blindSummary } from '../register-close';
import { groupCloses } from '../register-close-group';
import { registerOpenFor } from '../register-open';
import { counterModeOn } from '../counter-mode';
import { counterDrawersNeedingCloseOut } from '../drawer-state';
import { actorNames } from '../actor';
import { dayStart } from '../ledger-view';
import { coursePayouts } from '../payouts-read';
import { courseText } from '../assistant/brief';
import { isNoShow } from '../no-show-def';
import type { PermissionKey } from '../staff-permissions';

export type ToolContext = {
  courseId: string;
  timezone: string | null;
  can: (key: PermissionKey) => boolean;
};

export type ToolOutcome = { content: string; isError: boolean };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 400;

// Deterministic order and wording: these sit at the front of the cached prefix.
export const READ_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'get_analytics',
    description:
      "The course's own numbers for a date range: money collected vs expected, fill rate (and by day of week), the hours and days that lose the most revenue to empty spots, no-shows, cancellations, customers (new vs returning, top regulars) and booking behaviour. Use it for any question about how the course has been doing. Dates are course-local YYYY-MM-DD, inclusive; leave both out for the last 30 days. Set compare to true to also get the previous period of the same length.",
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Start date, YYYY-MM-DD (course-local).' },
        to: { type: 'string', description: 'End date, YYYY-MM-DD (course-local), inclusive.' },
        compare: { type: 'boolean', description: 'Also return the previous period of the same length.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_schedules',
    description:
      "The course's tee-time schedules (the recipes that generate bookable times: days of the week, first and last tee, interval, rates, running or paused) plus its blocked days from today on. Use it for questions about hours, intervals, prices or closures, and before suggesting any schedule change.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_tee_sheet',
    description:
      "One day of the course's tee sheet: every time with its status, spots booked and open, and each group on it (name, players, booked / checked in / no-show). Use it for questions about a specific day. Date is course-local YYYY-MM-DD; leave it out for today.",
    input_schema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'The day, YYYY-MM-DD (course-local).' } },
      additionalProperties: false,
    },
  },
  {
    name: 'get_money',
    description:
      "The course's money for a date range, as the Revenue page shows it: money in (the course's part), money given back, net, what it was for, how it was paid, money in by day, the same length of time before, who still has not paid (groups and amount), no-show fees still to charge, and cards declined at check-in that nobody has collected. Dates are course-local YYYY-MM-DD, inclusive; leave both out for the last 7 days. Read only.",
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Start date, YYYY-MM-DD (course-local).' },
        to: { type: 'string', description: 'End date, YYYY-MM-DD (course-local), inclusive.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_payouts',
    description:
      "What Stripe has paid out to the course: the latest payouts (amount, status, the day each lands), the next one on its way, and the balance still in Stripe, as Revenue → Payouts shows it. Read only.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_cancellations',
    description:
      "Cancellations for a date range, as Revenue → Cancellations shows them: how many (by golfers and by staff), late-cancellation fees the course kept, rounds called off for weather or a closure, and the latest cancelled groups. Logins that see Analytics also get the cancellation rate, how many spots were filled again and the no-shows; logins that see payments also get no-show fees kept and each booking's value. Dates are course-local YYYY-MM-DD, inclusive; leave both out for the last 30 days. Read only.",
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Start date, YYYY-MM-DD (course-local).' },
        to: { type: 'string', description: 'End date, YYYY-MM-DD (course-local), inclusive.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_register',
    description:
      "The pro-shop cash drawer, as Pro shop → Close out shows it: one day's register (opened or not, the locked starting cash, card for reference at the counter and online, and — once that register session has been counted, or for a login that sees Revenue — cash sales, rounds paid at the counter, other cash, cash refunds, cash taken and what the drawer should hold; before that the count is blind and those are left out on purpose) and the close-outs of the last two weeks by day, each register session (opening or reopen) with its own close-out (expected against counted, over or short, left in the drawer, taken out to deposit, who counted and when), the day's deposit the sum of its sessions. Usually that is the course's one register. Only when counter mode is switched on and the course has counters (Cam 2026-12-08: \"Every counter's drawer\") does each cash counter have its own drawer: then registers lists every counter's drawer for the day by name (opened or not, starting cash, cash taken so far under the same blind rule, closed out or not, over or short once counted), plus the course register while it is still open or not closed out, and each close-out names its register. Date is course-local YYYY-MM-DD within the last 14 days; leave it out for today. Read only: it can't open, close or count the drawer.",
    input_schema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'The day, YYYY-MM-DD (course-local).' } },
      additionalProperties: false,
    },
  },
];

/**
 * The permission each read tool needs — the same key as the dashboard page it reads. A login that lacks it is never
 * offered the tool (readToolsFor) and the tool refuses again at run time.
 */
export const READ_TOOL_NEEDS: Record<string, PermissionKey> = {
  get_analytics: 'analytics.view',
  get_schedules: 'schedule.view',
  get_tee_sheet: 'sheet.view',
  get_money: 'money.payments',
  get_payouts: 'money.payouts',
  get_cancellations: 'money.cancellations',
  get_register: 'shop.close',
};
/** The money tools: absent for a login without their page's permission, so the model can't see a total it may not. */
export const MONEY_TOOLS = ['get_money', 'get_payouts', 'get_cancellations', 'get_register'] as const;

/** The read tools this login may use, in the fixed order (so logins with the same access share a cached prefix). */
export function readToolsFor(can: (key: PermissionKey) => boolean): Anthropic.Beta.BetaTool[] {
  return READ_TOOLS.filter(t => can(READ_TOOL_NEEDS[t.name]));
}

/** Where each money answer came from, for the reply's source line. */
export const MONEY_PAGES = {
  revenue: '/dashboard/money',
  payouts: '/dashboard/money?tab=payouts',
  cancellations: '/dashboard/money?tab=cancellations',
  closeOut: '/dashboard/shop',
  analytics: '/dashboard/analytics',
  teeSheet: '/dashboard',
} as const;

const err = (msg: string): ToolOutcome => ({ content: msg, isError: true });
const ok = (data: unknown): ToolOutcome => ({ content: JSON.stringify(data), isError: false });
const dollars = (cents: number) => Math.round(cents) / 100;
/** A golfer's (or staff member's) name as data: one line, no angle brackets, short. */
const name = (v: unknown) => courseText(v, 80);
const NO_MONEY = "not part of this login's access";
const MONEY_RANGE_DAYS = 92;

/** A course-local date range from model input, or an error. Both left out = the last `days` days to today. */
function rangeOf(input: Record<string, unknown>, today: string, days: number, max: number): Range | ToolOutcome {
  const from = typeof input.from === 'string' ? input.from : '';
  const to = typeof input.to === 'string' ? input.to : '';
  if ((from && !DATE.test(from)) || (to && !DATE.test(to))) return err('Dates must be YYYY-MM-DD.');
  const range: Range = from && to ? { from, to } : from ? { from, to: today } : { from: addDaysStr(today, -(days - 1)), to: today };
  if (range.from > range.to) return err('The start date is after the end date.');
  const span = (Date.parse(range.to) - Date.parse(range.from)) / 86400000 + 1;
  if (!Number.isFinite(span) || span > max) return err(`Pick a range of ${max} days or fewer.`);
  return range;
}
const isOutcome = (v: unknown): v is ToolOutcome => !!v && typeof v === 'object' && 'isError' in v;
const tzOf = (tz: string | null) => (tz && isValidTimezone(tz) ? tz : DEFAULT_TZ);

function asObject(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
}

async function getAnalytics(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.can('analytics.view')) return err("This login can't see Analytics — the course owner decides that on Team.");
  const today = todayIn(ctx.timezone);
  const range = rangeOf(input, today, 30, MAX_DAYS);
  if (isOutcome(range)) return range;
  // COURSE-READY: money only with money.payments — the Revenue page's gate, which the Analytics page's money also
  // sits behind (Cam 2026-11-17). Without it the dollar figures are left out here, not just hidden by the prompt.
  const money = ctx.can('money.payments');

  // Perf: the comparison period is read-only and independent of this one, so both go out together.
  const [a, prevA] = await Promise.all([computeAnalytics(ctx.courseId, range), input.compare === true ? computeAnalytics(ctx.courseId, previousRange(range)) : Promise.resolve(null)]);
  // Dollars only: handing the model both cents and dollars invites it to quote the wrong one.
  const inDollars = (h: ReturnType<typeof headline>) => {
    const { collectedCents, expectedCents, lostCents: _unsold, perRoundCents, ...rest } = h; // AN-3: no unsold-spot dollar figure
    return money
      ? { collected: dollars(collectedCents), expected: dollars(expectedCents), revenuePerRound: perRoundCents == null ? null : dollars(perRoundCents), ...rest }
      : { money: NO_MONEY, ...rest };
  };
  const compare = input.compare === true ? { range: previousRange(range), headline: inDollars(headline(prevA!)) } : null;
  // A compact summary: the same numbers as the Analytics tab, minus the per-row lists.
  return ok({
    range, today, page: MONEY_PAGES.analytics,
    note: money
      ? 'Money is in dollars. Revenue is the course share (green, cart, range).'
      : "Money figures are left out: money isn't part of this login's access.",
    headline: inDollars(headline(a)),
    compare,
    fillByDayOfWeek: a.utilization.byDow,
    blockedTimes: a.utilization.blockedTimes,
    worstHours: a.unfilled.worstHours.map(({ lostCents: _l, ...r }) => r),
    worstDays: a.unfilled.worstDays.map(({ lostCents: _l, ...r }) => r),
    noShows: { count: a.noShows.count, ratePct: a.noShows.ratePct, ...(money ? { impact: dollars(a.noShows.impactCents) } : {}), repeatOffenders: a.noShows.repeat.slice(0, 5).map(r => ({ name: name(r.name), count: r.count })) },
    cancellations: { count: a.cancellations.count, ratePct: a.cancellations.ratePct, ...(money ? { lost: dollars(a.cancellations.lostCents), lateFeesKept: dollars(a.cancellations.lateFeesKeptCents) } : {}), rebookedPct: a.cancellations.rebookedPct },
    customers: {
      identified: a.customers.identified, new: a.customers.newCustomers, returning: a.customers.returning, returningPct: a.customers.returningPct,
      retentionPct: a.customers.retentionPct, avgDaysBetweenVisits: a.customers.avgDaysBetweenVisits,
      topByRounds: a.customers.topByRounds.slice(0, 5).map(r => ({ name: name(r.name), rounds: r.rounds, players: r.players, lastPlayed: r.lastPlayed, membership: r.membership ? name(r.membership) : null, ...(money ? { spend: dollars(r.spendCents) } : {}) })),
    },
    behavior: { bookings: a.behavior.bookings, players: a.behavior.players, avgGroupSize: a.behavior.avgGroupSize, avgLeadDays: a.behavior.avgLeadDays, channel: a.behavior.channel },
  });
}

async function getSchedules(ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.can('schedule.view')) return err("This login can't see the schedule — the course owner decides that on Team.");
  const today = todayIn(ctx.timezone);
  const [schedules, blackouts] = await Promise.all([
    listSchedules(ctx.courseId),
    prisma.blackout.findMany({ where: { courseId: ctx.courseId, date: { gte: today } }, orderBy: { date: 'asc' }, take: 60, select: { id: true, date: true, reason: true } }),
  ]);
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return ok({
    today,
    schedules: schedules.map(s => {
      const w = s as Record<string, unknown>;
      return {
        id: w.id, running: w.active, days: (w.daysOfWeek as number[] | undefined)?.map(d => DOW[d]) ?? [],
        firstTee: w.startTime, lastTee: w.endTime, intervalMinutes: w.intervalMinutes, holes: w.holes, round: w.productLabel ?? null,
        greenFeeWeekday: w.greenFeeWeekday, greenFeeWeekend: w.greenFeeWeekend, cartFee: w.cartFee,
        memberRateWeekday: w.memberRateWeekday ?? null, memberRateWeekend: w.memberRateWeekend ?? null,
      };
    }),
    blockedDays: blackouts,
  });
}

async function getTeeSheet(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.can('sheet.view')) return err("This login can't see the tee sheet.");
  const today = todayIn(ctx.timezone);
  const date = typeof input.date === 'string' && input.date ? input.date : today;
  if (!DATE.test(date)) return err('The date must be YYYY-MM-DD.');
  // Where the money stands on a group, and what it owes, only with money.payments (the sheet's money line and Payments).
  const money = ctx.can('money.payments');
  const times = await prisma.teeTime.findMany({
    where: { courseId: ctx.courseId, date },
    orderBy: { time: 'asc' },
    select: {
      time: true, status: true, holes: true, playersAvailable: true, playersBooked: true, greenFeeCents: true,
      bookings: {
        where: { courseId: ctx.courseId, status: { in: ['confirmed', 'completed'] } },
        select: { golferName: true, players: true, status: true, checkedInAt: true, noShowAt: true, paymentStatus: true, greenFeeTotal: true, cartFeeTotal: true, rangeBallsTotal: true },
      },
    },
  });
  const groups = times.flatMap(t => t.bookings);
  // The dashboard's ONE "Not paid yet" (lib/analytics notPaid, STRESS-1110 #15): paid by card, at the counter or on a
  // member's account is paid; otherwise a group owes its course part only on a day today or earlier, and a marked
  // no-show is never in it (no-shows are their own line). A later day pays at check-in.
  const paid = (b: { paymentStatus: string }) => b.paymentStatus === 'paid' || b.paymentStatus === 'paid_offline' || b.paymentStatus === 'on_account';
  const moneyOf = (b: (typeof groups)[number]) => paid(b) ? { money: 'paid' }
    : b.paymentStatus === 'refunded' ? { money: 'refunded' }
    : isNoShow(b) ? { money: 'no-show' }
    : date > today ? { money: 'pays at check-in' }
    : { money: 'not paid yet', owes: dollars(b.greenFeeTotal + b.cartFeeTotal + b.rangeBallsTotal) };
  return ok({
    date, today, page: MONEY_PAGES.teeSheet,
    ...(money ? {} : { money: NO_MONEY }),
    summary: {
      times: times.length,
      groupsBooked: groups.length,
      playersBooked: groups.reduce((s, b) => s + b.players, 0),
      checkedIn: groups.filter(b => b.checkedInAt || b.status === 'completed').length,
      noShows: groups.filter(isNoShow).length,
      // playersAvailable is the slot's capacity; what is left is capacity − booked.
      openSpots: times.filter(t => t.status !== 'blocked').reduce((s, t) => s + Math.max(0, t.playersAvailable - t.playersBooked), 0),
    },
    times: times.map(t => ({
      time: t.time, status: t.status, holes: t.holes, booked: t.playersBooked, open: t.status === 'blocked' ? 0 : Math.max(0, t.playersAvailable - t.playersBooked), greenFee: centsToDollarsOr0(t.greenFeeCents),
      groups: t.bookings.map(b => ({ name: name(b.golferName), players: b.players, state: isNoShow(b) ? 'no-show' : (b.checkedInAt || b.status === 'completed') ? 'checked in' : 'booked', ...(money ? moneyOf(b) : {}) })),
    })),
  });
}

async function getMoney(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.can('money.payments')) return err("Money isn't part of this login's access.");
  const today = todayIn(ctx.timezone);
  const range = rangeOf(input, today, 7, MONEY_RANGE_DAYS);
  if (isOutcome(range)) return range;
  const tz = tzOf(ctx.timezone);
  // The Revenue page's own readers: allSegments (the ledger, by payment day) and computeAnalytics' one Not paid yet;
  // Money → Needs you's declined cards.
  const [all, a, declined] = await Promise.all([
    allSegments(ctx.courseId, tz, range, previousRange(range)),
    computeAnalytics(ctx.courseId, range),
    declinedCards(ctx.courseId, true, 20),
  ]);
  const seg = all.segments;
  return ok({
    range, today, page: MONEY_PAGES.revenue,
    // "Don't mention it" (Cam 2026-12-08): a money answer never mentions GreenReserve's fee, so the output carries no
    // fee figure and no word about it. HOLDS-NOT-REVENUE (same day, "Not revenue until kept"): moneyIn leaves out
    // cancellation holds until kept; what was held is its own figure, so the answer can say where it went.
    note: "Dollars. Money in is the course's money by the day it was paid, as Revenue shows it. A cancellation hold is not money in until the course keeps it (late cancel or no-show); holds charged in these dates are under held, and one given back at check-in is not in givenBack (a hold kept and refunded later is, on the day it went back).",
    moneyIn: dollars(all.grossCents), givenBack: dollars(all.refundsCents), net: dollars(all.netCents),
    held: { holdsCharged: dollars(all.held.takenCents), stillHeld: dollars(all.held.heldCents), givenBackAtCheckIn: dollars(all.held.givenBackCents), kept: dollars(all.held.keptCents), note: 'stillHeld is given back when the group checks in, and kept on a late cancel or no-show.' },
    beforeMoneyIn: dollars(all.beforeGrossCents), beforeRange: previousRange(range),
    forWhat: { teeTimes: dollars(seg.teeCents), carts: dollars(seg.cartCents), proShop: dollars(seg.shopCents), foodAndDrink: dollars(seg.fnbCents), range: dollars(seg.rangeCents), events: dollars(seg.eventCents), dues: dollars(seg.duesCents), other: dollars(seg.otherCents) },
    howPaid: { online: dollars(all.paid.onlineCents), cardReader: dollars(all.paid.readerCents), cash: dollars(all.paid.cashCents), other: dollars(all.paid.otherCents) },
    byDay: all.bucket === 'day' ? all.series.map(x => ({ day: x.key, moneyIn: dollars(x.cents) })) : [],
    byWeek: all.bucket === 'week' ? all.series.map(x => ({ weekOf: x.key, moneyIn: dollars(x.cents) })) : [],
    notPaidYet: { groups: a.revenue.notPaidBookings, amount: dollars(a.revenue.notPaidCents), note: 'Groups that played or are playing today or earlier in the range and still owe; get_tee_sheet names them.' },
    noShowFeesToCharge: { groups: a.revenue.noShowToChargeBookings, amount: dollars(a.revenue.noShowToChargeCents) },
    declinedCards: { total: declined.total, latest: declined.rows.map(d => ({ name: name(d.name), date: d.date, time: d.time, players: d.players ?? null, owes: d.amountCents == null ? null : dollars(d.amountCents) })) },
  });
}

async function getPayouts(ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.can('money.payouts')) return err("Payouts aren't part of this login's access.");
  let p;
  try { p = await coursePayouts(ctx.courseId); } catch (e) {
    // As the Payouts route does; never the request or the key.
    console.error('[assistant] Stripe payouts read failed:', e instanceof Error ? e.name : 'error');
    return err("Stripe couldn't be read just now — try again in a minute, or open Revenue → Payouts."); }
  if (!p.connected) return ok({ page: MONEY_PAGES.payouts, connected: false, note: 'Stripe is not connected, so there are no payouts yet.' });
  const row = (x: (typeof p.payouts)[number]) => ({ amount: dollars(x.amountCents), status: x.status, lands: x.arrivalDate.slice(0, 10), made: x.createdAt.slice(0, 10) });
  return ok({
    page: MONEY_PAGES.payouts, connected: true, note: 'Dollars, from Stripe.',
    next: p.next ? row(p.next) : null,
    balance: { available: dollars(p.balance.availableCents), pending: dollars(p.balance.pendingCents) },
    latest: p.payouts.slice(0, 10).map(row),
  });
}

async function getCancellations(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.can('money.cancellations')) return err("Cancellations aren't part of this login's access.");
  const today = todayIn(ctx.timezone);
  const range = rangeOf(input, today, 30, MAX_DAYS);
  if (isOutcome(range)) return range;
  const tz = tzOf(ctx.timezone);
  // A cancelled booking's price and the no-show fees are payment amounts: only with money.payments (Revenue →
  // Payments). Rates, refills and no-shows are Analytics' numbers: only with analytics.view. A login with just
  // money.cancellations (Front desk) gets what the Cancellations tab shows: the cancellations and the late fees kept.
  const money = ctx.can('money.payments');
  const stats = ctx.can('analytics.view');
  const [a, fees] = await Promise.all([
    computeAnalytics(ctx.courseId, range),
    // Fees the course kept, from the money ledger (recordMove's rows, the course's own account). Read only.
    prisma.moneyMove.findMany({
      where: { courseId: ctx.courseId, account: 'course', what: { in: ['late_fee', 'no_show_fee'] }, at: { gte: dayStart(tz, range.from), lt: dayStart(tz, addDaysStr(range.to, 1)) } },
      select: { what: true, direction: true, amountCents: true, platformFeeCents: true },
    }),
  ]);
  const kept = (what: string) => dollars(fees.filter(f => f.what === what).reduce((s, f) => s + (f.direction === 'out' ? -1 : 1) * (f.amountCents - f.platformFeeCents), 0));
  const c = a.cancellations;
  return ok({
    range, today, page: MONEY_PAGES.cancellations,
    cancellations: { count: c.count, byGolfer: c.byCustomer, byStaff: c.byStaff, calledOff: c.calledOff, ...(stats ? { ratePct: c.ratePct, rebookedPct: c.rebookedPct } : {}) },
    feesKept: { lateCancellation: kept('late_fee'), ...(money ? { noShow: kept('no_show_fee') } : {}), note: "Dollars the course kept (its part), less any given back, by the day it was taken." },
    ...(stats ? { noShows: { count: a.noShows.count, ratePct: a.noShows.ratePct, markedByStaff: a.noShows.markedByStaff } } : {}),
    latest: [...c.rows].sort((x, y) => (y.cancelledAt ?? '').localeCompare(x.cancelledAt ?? '')).slice(0, 10)
      .map(r => ({ name: name(r.name), date: r.date, time: r.time, players: r.players, cancelledAt: r.cancelledAt, ...(money ? { value: dollars(r.valueCents) } : {}) })),
  });
}

async function getRegister(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  if (!ctx.can('shop.close')) return err("The cash drawer isn't part of this login's access.");
  const day = typeof input.date === 'string' && input.date ? input.date : undefined;
  if (day && !DATE.test(day)) return err('The date must be YYYY-MM-DD.');
  // COUNTER-MODE part 4b (Cam 2026-12-08, "Every counter's drawer"): a course with counters no longer uses the course
  // register for cash, so the reader lists each counter's drawer instead (counterRegisters). Without counters: as before.
  // Final review (2026-12-09): only in counter mode (lib/counter-mode switched on, and the course in it: a live counter
  // or a counter drawer still to close out, as lib/register-drawer courseInCounterMode); off, the course register as before.
  if (counterModeOn()) {
    const counters = await prisma.counter.findMany({ where: { courseId: ctx.courseId }, select: { id: true, name: true, takesCash: true, archivedAt: true }, orderBy: { createdAt: 'asc' } });
    if (counters.some(c => !c.archivedAt) || (await counterDrawersNeedingCloseOut(ctx.courseId)).length) return counterRegisters(day, counters, ctx);
  }
  // Pro shop → Close out's own readers (GET /api/operator/register-close).
  const s = await daySummary(ctx.courseId, day);
  if (!s.ok) return err(s.error);
  const v = s.value;
  const [opened, base, closes] = await Promise.all([registerOpenFor(ctx.courseId, v.day), drawerBase(ctx.courseId, v.day), recentCloses(ctx.courseId, 30)]);
  // close-outs record who counted by their sign-in email; the model gets the display name of THIS course's own staff
  // or owner, or "staff" — never an email.
  // Resolved by the one helper every surface uses (lib/actor): only people with a name on file come back.
  const who = await actorNames(ctx.courseId, closes.map(c => c.closedBy.trim()));
  const countedBy = (by: string) => { const n = who.get(by.trim().toLowerCase()); return n ? name(n) : by.includes('@') || !by.trim() ? 'staff' : name(by); };
  const view = opened.ok ? opened.value : null;
  // REGISTER-FIX (2026-12-01): a blind count, as the close-out route — until THIS register session (each opening or
  // reopen) has a count, nothing that says what the drawer should hold reaches the model. A login that sees Revenue
  // (money.payments) already sees that cash there, so it keeps the figures.
  const revealed = base.sessionCloses > 0 || ctx.can('money.payments');
  // What the drawer should hold now — the close-out's own sum (lib/register-close closeDay): the locked starting cash
  // plus cash taken, less what an earlier close-out of a reopened day already counted. Null when it was never opened,
  // and null once the day is closed out: the deposit has left the drawer (the close-out below says what stayed).
  const closedOut = view?.status === 'closed';
  const shouldHold = base.opened && !closedOut ? dollars(base.floatCents + v.cashTakenCents - base.takenBaseCents) : null;
  const shown = revealed ? v : blindSummary(v);
  // Each day's close-outs by register session; a session's latest count stands (a recount adds a row).
  const days = groupCloses(closes);
  const closeOut = (c: (typeof closes)[number], recounts: number) => ({
    startingCash: dollars(c.openingFloatCents), expected: dollars(c.expectedCashCents), counted: dollars(c.countedCashCents),
    difference: dollars(c.differenceCents), result: c.differenceCents === 0 ? 'balanced' : c.differenceCents > 0 ? 'over' : 'short',
    leftIn: c.leaveInCents == null ? null : dollars(c.leaveInCents), deposit: c.depositCents == null ? null : dollars(c.depositCents),
    countedBy: countedBy(c.closedBy), at: c.createdAt, note: courseText(c.note, 300), recounts,
  });
  return ok({
    day: v.day, today: v.today, page: MONEY_PAGES.closeOut,
    note: 'Dollars. difference = counted − expected: above 0 is over, below 0 is short.',
    register: {
      status: view ? view.status : 'unknown',
      startingCash: view?.current ? dollars(view.current.startingCashCents) : null,
      startingCashChanged: view ? view.history.some(h => h.kind === 'fix') : false,
      leftAtLastClose: view?.handoff ? { day: view.handoff.day, leftIn: dollars(view.handoff.leaveInCents), note: courseText(view.handoff.note, 300) } : null,
      notClosedOutSince: view ? view.notClosed : null,
    },
    cash: revealed && 'cashSales' in shown ? {
      sales: { count: v.cashSales.count, amount: dollars(v.cashSales.cents), items: dollars(v.cashSales.itemsCents), rounds: dollars(v.cashSales.roundsCents) },
      paidAtCounter: { count: v.counterRounds.count, amount: dollars(v.counterRounds.cents) },
      otherCash: { count: v.otherCash.count, amount: dollars(v.otherCash.cents) },
      refunds: { count: v.cashRefunds.count, amount: dollars(v.cashRefunds.cents) },
      taken: dollars(v.cashTakenCents),
      drawerShouldHold: shouldHold,
      ...(closedOut ? { drawerNote: 'This day is closed out: the deposit has left the drawer. The close-out below says what was counted and what stayed in.' } : {}),
    } : {
      blind: true,
      drawerNote: "Blind count: what the drawer should hold isn't shown until this register session has been counted on Pro shop → Close out. Don't estimate it.",
    },
    cardForReference: { atTheCounter: dollars(shown.card.counterCents), online: dollars(shown.card.onlineCents), net: dollars(shown.card.cents) },
    closeOuts: days.slice(0, 14).map(d => ({
      day: d.day,
      difference: dollars(d.differenceCents), result: d.differenceCents === 0 ? 'balanced' : d.differenceCents > 0 ? 'over' : 'short',
      deposit: d.depositCents == null ? null : dollars(d.depositCents),
      sessions: d.sessions.map(x => closeOut(x.close, x.earlier.length)),
    })),
  });
}

/** The course's own register's name in the drawer pick (lib/register-drawer COURSE_REGISTER_NAME; not imported: this file imports readers only). */
const COURSE_REGISTER_NAME = 'Course register';
type CounterLite = { id: string; name: string; takesCash: boolean; archivedAt: Date | null };

/**
 * get_register at a course with counters (Cam 2026-12-08, "Every counter's drawer"): every live counter that takes cash,
 * and any other counter whose drawer was opened or counted that day, each with its own day (lib/register-drawer: a
 * drawer is the Counter id), plus the course register ('') only while it is still offered in the drawer pick (open, or
 * a day not closed out) or was left open that day. The same rules as one drawer: the same permission, the blind count
 * per drawer (until THAT drawer's standing session is counted, or money.payments), names as data, this course only.
 */
async function counterRegisters(day: string | undefined, counters: CounterLite[], ctx: ToolContext): Promise<ToolOutcome> {
  // The course register's day first: it also checks the day (last 14 days, never one to come).
  const own = await daySummary(ctx.courseId, day, '');
  if (!own.ok) return err(own.error);
  const d = own.value.day;
  const [opensThatDay, closesThatDay, courseNow, courseThatDay, closes] = await Promise.all([
    prisma.registerOpen.findMany({ where: { courseId: ctx.courseId, day: d, drawer: { not: '' } }, select: { drawer: true }, distinct: ['drawer'] }),
    prisma.registerClose.findMany({ where: { courseId: ctx.courseId, day: d, drawer: { not: '' } }, select: { drawer: true }, distinct: ['drawer'] }),
    registerOpenFor(ctx.courseId, undefined, ''),
    registerOpenFor(ctx.courseId, d, ''),
    recentCloses(ctx.courseId, 30, null),
  ]);
  const used = new Set([...opensThatDay, ...closesThatDay].map(r => r.drawer));
  const shownCounters = counters.filter(c => (!c.archivedAt && c.takesCash) || used.has(c.id));
  // As the drawer pick offers it (drawerChoice): open now, or a day never closed out; or that day's session still open.
  const courseOffered = (courseNow.ok && (courseNow.value.status === 'open' || !!courseNow.value.notClosed)) || (courseThatDay.ok && courseThatDay.value.status === 'open');
  const nameOf = (drawer: string) => drawer === '' ? COURSE_REGISTER_NAME : courseText(counters.find(c => c.id === drawer)?.name ?? 'A removed counter', 60);
  const who = await actorNames(ctx.courseId, closes.map(c => c.closedBy.trim()));
  const countedBy = (by: string) => { const n = who.get(by.trim().toLowerCase()); return n ? name(n) : by.includes('@') || !by.trim() ? 'staff' : name(by); };
  const result = (diff: number) => diff === 0 ? 'balanced' : diff > 0 ? 'over' : 'short';

  const drawers = [...(courseOffered ? [''] : []), ...shownCounters.map(c => c.id)];
  const registers = await Promise.all(drawers.map(async drawer => {
    const [sum, opened, base] = await Promise.all([drawer === '' ? Promise.resolve(own) : daySummary(ctx.courseId, d, drawer), registerOpenFor(ctx.courseId, d, drawer), drawerBase(ctx.courseId, d, drawer)]);
    if (!sum.ok) return { name: nameOf(drawer), unreadable: true };
    const v = sum.value;
    const view = opened.ok ? opened.value : null;
    // The blind count, per drawer: until THIS drawer's standing session has a count, nothing that says what it should
    // hold reaches the model; a login that sees Revenue (money.payments) keeps the figures, as for one drawer.
    const revealed = base.sessionCloses > 0 || ctx.can('money.payments');
    const closedOut = view?.status === 'closed';
    const shouldHold = base.opened && !closedOut ? dollars(base.floatCents + v.cashTakenCents - base.takenBaseCents) : null;
    const shown = revealed ? v : blindSummary(v);
    // The standing session's latest count (newest first); null until it is counted.
    const count = (await sessionCloses(ctx.courseId, d, base.openSeq, drawer))[0] ?? null;
    return {
      name: nameOf(drawer),
      status: view ? view.status : 'unknown',
      opened: base.opened,
      startingCash: view?.current ? dollars(view.current.startingCashCents) : null,
      startingCashChanged: view ? view.history.some(h => h.kind === 'fix') : false,
      notClosedOutSince: view ? view.notClosed : null,
      closedOut,
      cash: revealed && 'cashSales' in shown ? {
        sales: { count: v.cashSales.count, amount: dollars(v.cashSales.cents) },
        paidAtCounter: { count: v.counterRounds.count, amount: dollars(v.counterRounds.cents) },
        otherCash: { count: v.otherCash.count, amount: dollars(v.otherCash.cents) },
        refunds: { count: v.cashRefunds.count, amount: dollars(v.cashRefunds.cents) },
        taken: dollars(v.cashTakenCents),
        drawerShouldHold: shouldHold,
      } : { blind: true },
      count: count ? { expected: dollars(count.expectedCashCents), counted: dollars(count.countedCashCents), difference: dollars(count.differenceCents), result: result(count.differenceCents), countedBy: countedBy(count.closedBy), at: count.createdAt } : null,
      cardForReference: { atTheCounter: dollars(shown.card.counterCents), online: dollars(shown.card.onlineCents), net: dollars(shown.card.cents) },
    };
  }));
  const days = groupCloses(closes);
  return ok({
    day: d, today: own.value.today, page: MONEY_PAGES.closeOut,
    note: "Dollars. Each counter has its own drawer, opened, counted and closed out on its own. difference = counted − expected: above 0 is over, below 0 is short. A register with cash.blind hasn't been counted yet: what it should hold isn't shown until it is counted on Pro shop → Close out. Don't estimate it.",
    registers,
    closeOuts: days.slice(0, 14).map(x => ({
      day: x.day,
      difference: dollars(x.differenceCents), result: result(x.differenceCents),
      deposit: x.depositCents == null ? null : dollars(x.depositCents),
      sessions: x.sessions.map(({ close: c, earlier }) => ({
        register: nameOf(c.drawer),
        startingCash: dollars(c.openingFloatCents), expected: dollars(c.expectedCashCents), counted: dollars(c.countedCashCents),
        difference: dollars(c.differenceCents), result: result(c.differenceCents),
        leftIn: c.leaveInCents == null ? null : dollars(c.leaveInCents), deposit: c.depositCents == null ? null : dollars(c.depositCents),
        countedBy: countedBy(c.closedBy), at: c.createdAt, note: courseText(c.note, 300), recounts: earlier.length,
      })),
    })),
  });
}

/** Runs one tool call. Unknown names and bad inputs come back as errors, never throws on model input. */
export async function runReadTool(name: string, input: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const args = asObject(input);
  switch (name) {
    case 'get_analytics': return getAnalytics(args, ctx);
    case 'get_schedules': return getSchedules(ctx);
    case 'get_tee_sheet': return getTeeSheet(args, ctx);
    case 'get_money': return getMoney(args, ctx);
    case 'get_payouts': return getPayouts(ctx);
    case 'get_cancellations': return getCancellations(args, ctx);
    case 'get_register': return getRegister(args, ctx);
    default: return err(`There is no tool called ${name}.`);
  }
}

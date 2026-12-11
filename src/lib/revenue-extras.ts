// Revenue page (Cam 2026-11-15, lanes/dashboard.md "Revenue (was Money)"): the three things
// the page needs that Money's routes didn't return. Read-only, one course, no money moves.
//
//  • todayVsAverage — money taken so far today against the average of the last 30 days
//    BY THE SAME TIME OF DAY. From the ledger (MoneyMove), by when it was paid: the course's
//    part (amount less GreenReserve's fee), less what was given back (a hold returned at
//    check-in nets out), membership dues left out (not one of the page's segments).
//    Tee-date "collected" can't say "by 10 AM", so this is its own figure: money taken.
//  • HOLDS-NOT-REVENUE (Cam 2026-12-08, "Not revenue until kept"): a cutoff hold is not revenue until the course
//    keeps it (a late cancel or a no-show); it then counts on the day it was kept, as Tee times. A hold given back
//    at check-in never counted, so it is no refund either; a hold kept and given back later is a refund on the day
//    it went back, like any fee's. One hold is one charge (a late-arrival split's parts are read together). Held money
//    is its own figure (`held`), never silently gone. Every revenue reader here (allSegments, todayVsAverage, howPaid)
//    uses holdsIn; the Ledger ("Money in", holds on their own line), payouts, statements and GreenReserve's fees
//    still count holds as the money that moved.
//  • segments / howPaid — Food & beverage split out of the pro shop by the item's tax
//    category (food, snacks, candy, soft drinks, water) or its shop category's name; and
//    the ledger's money in by how it was paid.
//  • stripeDayDetail — for a day whose card money differs from Stripe, each payment that
//    makes the difference and why (a refund made in Stripe directly, one side missing it,
//    a different amount, or the same payment recorded on the next or previous day).
import { prisma } from './prisma';
import { taxedBucketCents } from './range-buckets';
import { addDaysStr, todayIn } from './course-time';
import { walkUpNet } from './analytics';
import { ON_REAL_COURSE } from './real-courses';
import { holdOfNetNote } from './cancel-policy';
import { dayStart, dayOf, sumDay, describeMoves, withoutVoids, voidedSaleIds, type LedgerRow } from './ledger-view';

// ─── Today against the 30-day average ───────────────────────────────────────

export const AVG_DAYS = 30;
export const LINE_FROM = 360, LINE_TO = 1200, LINE_STEP = 30;

export type LinePoint = { minute: number; todayCents: number | null; avgCents: number };
export type TodayVsAverage = { days: number; nowMinute: number; todayNowCents: number; avgNowCents: number; points: LinePoint[];
  /** HOLDS-NOT-REVENUE: holds charged today, not in todayNowCents until kept (todayVsAverage only; lineOf leaves it out). */
  held?: Held };

// One formatter per time zone (building two per ledger row cost ~1 s per 9,000 rows).
const fmts = new Map<string, Intl.DateTimeFormat>();
/** The course-local day and minute of an instant. */
export function localDayMinute(tz: string, at: Date): { day: string; minute: number } {
  let f = fmts.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); fmts.set(tz, f); }
  const p = Object.fromEntries(f.formatToParts(at).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000);

/**
 * Pure: the line from money already placed on its course-local day and minute.
 * `days` is how many days before today the average covers (0 = nothing to average).
 */
export function lineOf(moves: { day: string; minute: number; cents: number }[], today: string, days: number, nowMinute: number): TodayVsAverage {
  const first = addDaysStr(today, -days);
  const todayBy = new Array<number>(1440).fill(0), pastBy = new Array<number>(1440).fill(0);
  for (const m of moves) {
    const i = Math.max(0, Math.min(1439, m.minute));
    if (m.day === today) todayBy[i] += m.cents;
    else if (days > 0 && m.day >= first && m.day < today) pastBy[i] += m.cents;
  }
  for (let i = 1; i < 1440; i++) { todayBy[i] += todayBy[i - 1]; pastBy[i] += pastBy[i - 1]; }
  const avg = (i: number) => (days > 0 ? Math.round(pastBy[i] / days) : 0);
  const points: LinePoint[] = [];
  for (let t = LINE_FROM; t <= LINE_TO; t += LINE_STEP) points.push({ minute: t, todayCents: t <= nowMinute ? todayBy[t] : null, avgCents: avg(t) });
  return { days, nowMinute, todayNowCents: todayBy[nowMinute], avgNowCents: avg(nowMinute), points };
}

/** The ledger rows the Revenue page counts: the course's own money, dues aside. */
const counted = (courseId: string) => ({ courseId, account: 'course', what: { not: 'dues' } });
/** Pure: a row's signed value, the course's part. */
export const valueOf = (r: { direction: string; amountCents: number; platformFeeCents: number }) => (r.direction === 'out' ? -1 : 1) * (r.amountCents - r.platformFeeCents);

// ─── Holds: not revenue until kept ──────────────────────────────────────────

/** The booking fields that say whether a cutoff hold was kept, and this booking's share of it. */
export const HOLD_BOOKING_SELECT = { id: true, status: true, paymentStatus: true, cancellationFeeChargeId: true, cancellationFeeTotal: true, noShowAt: true, cancelledAt: true } as const;
export type HoldBooking = { id: string; status: string; paymentStatus: string; cancellationFeeChargeId: string; cancellationFeeTotal: number; noShowAt: Date | null; cancelledAt: Date | null };
/**
 * Pure: the course can have kept this booking's hold — it carries the hold's charge and was cancelled or marked a
 * no-show. Whether it kept any of it is the hold rows' to say (holdsOf: what was not given back by then), never the
 * booking's current paymentStatus: a hold kept and refunded later (Refund fee, a Stripe refund) was still kept.
 */
export const holdKept = (b: HoldBooking) => !!b.cancellationFeeChargeId && (b.status === 'cancelled' || !!b.noShowAt);
/**
 * Pure: when it was kept — the cancel on a cancelled booking, else the no-show mark. NS-DEF (Cam 2026-11-30): a marked
 * booking that was then cancelled is a cancellation, not a no-show, so the cancel decides (after its tee time a cancel
 * is only a waived or called-off one, which gives the hold back at the cancel: never kept).
 */
export function keptAt(b: HoldBooking): Date | null {
  return b.status === 'cancelled' ? b.cancelledAt : b.noShowAt;
}

/** A hold row of the ledger. `stripeId` (an in row's PaymentIntent) ties it to the bookings that share the charge. */
export type HoldMove = { at: Date; direction: string; method: string; amountCents: number; platformFeeCents: number; bookingId: string | null; stripeId?: string | null; note?: string | null };
/**
 * A kept hold as a revenue row, what 'hold_kept': in, on the day it was kept, the course's part kept then; out, a
 * kept hold given back later (Refund fee, a refund in Stripe), on the day it went back — a refund, like any fee's.
 */
export type KeptRow = { at: Date; what: 'hold_kept'; direction: 'in' | 'out'; method: string; amountCents: number; platformFeeCents: 0; bookingId: string | null; saleId: null };
/**
 * Hold money charged in these dates (the course's part): takenCents = heldCents + givenBackCents + keptCents.
 * heldCents is still held (given back at check-in, kept on a late cancel or no-show); keptCents counts as revenue
 * on the day it was kept, which may be later.
 */
export type Held = { takenCents: number; heldCents: number; givenBackCents: number; keptCents: number };
export const NO_HOLDS: Held = { takenCents: 0, heldCents: 0, givenBackCents: 0, keptCents: 0 };

/** Pure: a dispute won back — the webhook's mirrorMove in row keyed "<dispute>:reinstated". */
const isReinstated = (m: HoldMove) => m.direction === 'in' && !!m.stripeId && m.stripeId.endsWith(':reinstated');

/**
 * Pure: holds on the Revenue basis. `moves` are every hold row of the bookings concerned (any date), `bookings`
 * those bookings and every booking sharing their charge; `inRange` says whether an instant falls in the dates.
 *
 * One hold is one CHARGE: a late-arrival split (PARTIAL-1, lib/split-booking-db) leaves the charge's in row on the
 * booker's booking while each part carries its own share (cancellationFeeTotal) under the same
 * cancellationFeeChargeId, and gives that share back under its own id when it checks in (a refund in Stripe is mirrored
 * under the booker's). So rows are grouped by the charge and walked at the charge level (below): what was kept is
 * never more than the kept parts' shares nor more than was still on the charge; money out after that is a refund on
 * its own day; what was kept stays on the day it was kept.
 */
export function holdsOf(allMoves: HoldMove[], bookings: Map<string, HoldBooking>, inRange: (at: Date) => boolean): { kept: KeptRow[]; held: Held } {
  // HOLD-AFTER-NOSHOW (Cam 2026-12-08): the part of a hold refunded because a no-show charge already covered it
  // (its ledger note names the hold, holdNetNote) was never the course's to keep. It makes the hold smaller — it comes
  // off the hold's own charge row — and is neither a give-back nor a refund after the hold was kept.
  const netBack = new Map<string, number>();
  for (const m of allMoves) { const h = m.direction !== 'in' ? holdOfNetNote(m.note) : null; if (h) netBack.set(h, (netBack.get(h) ?? 0) + m.amountCents); }
  const moves = !netBack.size ? allMoves : allMoves
    .filter(m => !(m.direction !== 'in' && holdOfNetNote(m.note)))
    .map(m => (m.direction === 'in' && m.stripeId && netBack.has(m.stripeId) ? { ...m, amountCents: Math.max(0, m.amountCents - netBack.get(m.stripeId)!) } : m));
  // Union-find over bookings and charges: a booking joins its charge, a row its booking (or, an in row, its charge).
  const up = new Map<string, string>();
  const find = (x: string): string => { if (!up.has(x)) up.set(x, x); let r = x; while (up.get(r) !== r) r = up.get(r)!; up.set(x, r); return r; };
  const join = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) up.set(ra, rb); };
  for (const b of bookings.values()) { find(`b:${b.id}`); if (b.cancellationFeeChargeId) join(`b:${b.id}`, `c:${b.cancellationFeeChargeId}`); }
  const keyOf = moves.map((m, i) => {
    const k = m.bookingId ? `b:${m.bookingId}` : `#${i}`;
    find(k);
    if (m.direction === 'in' && m.stripeId) join(k, `c:${m.stripeId}`);
    return k;
  });
  const groups = new Map<string, { moves: HoldMove[]; members: HoldBooking[] }>();
  const groupOf = (root: string) => groups.get(root) ?? groups.set(root, { moves: [], members: [] }).get(root)!;
  moves.forEach((m, i) => groupOf(find(keyOf[i])).moves.push(m));
  for (const b of bookings.values()) { const root = find(`b:${b.id}`); if (groups.has(root)) groups.get(root)!.members.push(b); }

  const v = (m: HoldMove) => m.amountCents - m.platformFeeCents;
  const sum = (ms: HoldMove[]) => ms.reduce((s, m) => s + v(m), 0);
  const kept: KeptRow[] = [];
  const held = { ...NO_HOLDS };
  for (const { moves: ms, members } of groups.values()) {
    const ins = ms.filter(m => m.direction === 'in'), outs = ms.filter(m => m.direction !== 'in');
    const method = ins[0]?.method ?? 'card';
    const alone = members.length <= 1;
    let keptAll = 0, refundedAfter = 0;
    // Charge-level walk (third final review 2026-12-08): the charge's rows and its parts' kept moments in time order.
    //   remaining = money in on the charge less money out so far (whoever's booking a row is under);
    //   cap       = the shares of the parts kept so far, less what of it went back after;
    //   keptNow   = what the course holds as kept = min(cap, remaining), recomputed at each kept moment.
    // A kept moment adds the rise in keptNow, on that day. A row out first comes off what was never kept; only once
    // remaining drops below keptNow is it a refund that day (capped by what was kept). A part that kept nothing only
    // lowers remaining. A part's share is its CURRENT cancellationFeeTotal: a later pay-separately split may have
    // shrunk it after a give-back, but the cap on remaining keeps what is counted to money actually still on the
    // charge, so that can only matter when more than the parts' shares is left (then the shares win). A hold one
    // booking had alone is capped only by what is on the charge. Rows at a kept moment count before it. Money in
    // after a kept moment is kept too (capped the same way), and money back after a refund restores what was kept.
    type Ev = { at: Date; order: number; row?: HoldMove; part?: HoldBooking };
    const evs: Ev[] = ms.map(m => ({ at: m.at, order: 0, row: m }));
    for (const b of members) {
      if (!holdKept(b)) continue;
      const when = keptAt(b);
      if (when) evs.push({ at: when, order: 1, part: b });
    }
    // Nothing kept on this charge: every row out was given back, and there is nothing to walk.
    if (evs.some(e => e.part)) {
      evs.sort((x, y) => x.at.getTime() - y.at.getTime() || x.order - y.order || (x.part?.id ?? '').localeCompare(y.part?.id ?? ''));
      let remaining = 0, cap = 0, keptNow = 0, last: HoldBooking | null = null, refundedOut = 0;
      const keptParts = new Set<string>();
      for (const e of evs) {
        if (e.row) {
          if (e.row.direction === 'in') {
            remaining += v(e.row);
            if (!keptParts.size) continue;
            // Money in on a charge that already has a kept part (fourth final review 2026-12-08): the hold charged
            // after the no-show mark (the cutoff crons don't check noShowAt), or a lost dispute won back (Stripe's
            // reinstatement, mirrored as a hold row in). Money that comes back after a refund restores what was
            // kept (and the cap the refund lowered) — it is no new hold taken; any more is kept now, on this row's day.
            const restore = Math.min(Math.max(0, v(e.row)), refundedOut);
            refundedOut -= restore; cap += restore;
            const target = Math.max(0, Math.min(cap, remaining));
            const rise = target - keptNow;
            if (rise <= 0) continue;
            const back = Math.min(rise, restore);
            keptNow = target; keptAll += rise - back; refundedAfter -= back;
            if (inRange(e.at)) kept.push({ at: e.at, what: 'hold_kept', direction: 'in', method: e.row.method, amountCents: rise, platformFeeCents: 0, bookingId: last?.id ?? e.row.bookingId, saleId: null });
            continue;
          }
          remaining -= v(e.row);
          if (remaining < keptNow) {
            const r = keptNow - Math.max(0, remaining);
            keptNow -= r; cap -= r; refundedAfter += r; refundedOut += r;
            const who = keptParts.has(e.row.bookingId ?? '') ? e.row.bookingId : last?.id ?? e.row.bookingId;
            if (inRange(e.at)) kept.push({ at: e.at, what: 'hold_kept', direction: 'out', method: e.row.method, amountCents: r, platformFeeCents: 0, bookingId: who, saleId: null });
          }
          continue;
        }
        const b = e.part!;
        keptParts.add(b.id);
        // Alone: no share to cap by — what is still on the charge is the limit.
        cap += alone ? Number.MAX_SAFE_INTEGER / 4 : Math.max(0, Math.round(b.cancellationFeeTotal));
        const target = Math.max(0, Math.min(cap, remaining));
        const rise = target - keptNow;
        if (rise <= 0) continue;
        keptNow = target; keptAll += rise; last = b;
        if (inRange(e.at)) kept.push({ at: e.at, what: 'hold_kept', direction: 'in', method, amountCents: rise, platformFeeCents: 0, bookingId: b.id, saleId: null });
      }
    }
    // The held line (follow-up to the final review 2026-12-08): a lost dispute won back (Stripe's reinstatement,
    // mirrored as an in row keyed "<dispute>:reinstated") is money returning on the charge, never a new hold taken.
    // The part of it that restored kept money already came off refundedAfter in the walk; the rest undoes money out
    // that was never kept, so it comes off what was given back. Only the key says so: a booking whose whole hold went
    // back on a split can be charged a new hold later (lib/split-booking-db), and that in row is a hold taken.
    const returning = ins.filter(isReinstated);
    const taken = sum(ins.filter(m => !isReinstated(m) && inRange(m.at)));
    if (taken <= 0) continue;
    held.takenCents += taken;
    const keptPart = Math.min(taken, keptAll);
    const back = Math.min(taken - keptPart, Math.max(0, sum(outs) - sum(returning) - refundedAfter));
    held.keptCents += keptPart;
    held.givenBackCents += back;
    held.heldCents += taken - keptPart - back;
  }
  return { kept, held };
}

const ID_PIECE = 10_000;
const idPieces = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / ID_PIECE) }, (_, i) => xs.slice(i * ID_PIECE, i * ID_PIECE + ID_PIECE));

/** Whose holds: one course, or every real course (admin Business; a test course never counts in platform numbers). */
export type HoldScope = string | { realCourses: true };
const scopeWhere = (s: HoldScope) => (typeof s === 'string' ? { courseId: s } : ON_REAL_COURSE);

/**
 * The holds for [from, to): kept ones as revenue rows (by when kept, and a kept hold given back later on that day)
 * and what was held. Reads holds charged in the window, bookings kept in it and kept bookings with a hold given back
 * in it, then every booking sharing those charges and every hold row of them, so a hold charged one day and kept the
 * next counts on the next, and a split hold is read whole. Read-only.
 */
export async function holdsIn(scope: HoldScope, from: Date, to: Date): Promise<{ kept: KeptRow[]; held: Held }> {
  const W = scopeWhere(scope);
  const win = { gte: from, lt: to };
  const moveSelect = { at: true, direction: true, method: true, amountCents: true, platformFeeCents: true, bookingId: true, stripeId: true, note: true } as const;
  const [charged, keptHere, backHere] = await Promise.all([
    prisma.moneyMove.findMany({ where: { ...W, account: 'course', what: 'hold', direction: 'in', at: win }, select: moveSelect }),
    prisma.booking.findMany({
      where: { ...W, cancellationFeeChargeId: { not: '' }, OR: [{ status: 'cancelled', cancelledAt: win }, { status: { not: 'cancelled' }, noShowAt: win }] },
      select: HOLD_BOOKING_SELECT,
    }),
    prisma.moneyMove.findMany({ where: { ...W, account: 'course', what: 'hold', direction: 'out', at: win, bookingId: { not: null } }, select: { bookingId: true } }),
  ]);
  if (!charged.length && !keptHere.length && !backHere.length) return { kept: [], held: { ...NO_HOLDS } };
  const B = new Map<string, HoldBooking>(keptHere.map(b => [b.id, b]));
  const firstIds = [...new Set([...charged.map(m => m.bookingId), ...backHere.map(m => m.bookingId)].filter((x): x is string => !!x && !B.has(x)))];
  // A hold given back in the window matters when its booking, or another part of its charge (a Stripe refund is mirrored
  // under the booker's booking), kept it before: a refund after it was kept. The charge's parts are read below.
  const backIds = new Set(backHere.map(m => m.bookingId));
  const first = (await Promise.all(idPieces(firstIds).map(p => prisma.booking.findMany({ where: { ...W, id: { in: p } }, select: HOLD_BOOKING_SELECT })))).flat();
  const chargedIds = new Set(charged.map(m => m.bookingId));
  for (const b of first) if (chargedIds.has(b.id) || (backIds.has(b.id) && !!b.cancellationFeeChargeId)) B.set(b.id, b);
  // Every part of a split hold: the bookings sharing these charges.
  const charges = [...new Set([...B.values()].map(b => b.cancellationFeeChargeId).concat(charged.map(m => m.stripeId ?? '')).filter(Boolean))];
  const siblings = (await Promise.all(idPieces(charges).map(p => prisma.booking.findMany({ where: { ...W, cancellationFeeChargeId: { in: p } }, select: HOLD_BOOKING_SELECT })))).flat();
  for (const b of siblings) B.set(b.id, b);
  const ids = [...B.keys()];
  const moves = (await Promise.all(idPieces(ids).map(p => prisma.moneyMove.findMany({ where: { ...W, account: 'course', what: 'hold', bookingId: { in: p } }, select: moveSelect })))).flat();
  // A hold row with no booking can only be held: it is read from the charged rows alone.
  const loose = charged.filter(m => !m.bookingId);
  return holdsOf([...moves, ...loose], B, at => at >= from && at < to);
}

export async function todayVsAverage(courseId: string, tz: string, now: Date = new Date()): Promise<TodayVsAverage> {
  const today = todayIn(tz, now);
  const where = counted(courseId);
  const firstMove = await prisma.moneyMove.findFirst({ where: { ...where, direction: 'in', what: { notIn: ['dues', 'hold'] } }, orderBy: { at: 'asc' }, select: { at: true } });
  // A course live for less than 30 days averages only the days it was taking money.
  const days = firstMove ? Math.max(0, Math.min(AVG_DAYS, daysBetween(dayOf(tz, firstMove.at), today))) : 0;
  const from = dayStart(tz, addDaysStr(today, -days)), to = dayStart(tz, addDaysStr(today, 1));
  // HOLDS-NOT-REVENUE: hold rows out; a kept hold in at the time it was kept.
  const [rows, holds, todays] = await Promise.all([
    prisma.moneyMove.findMany({
      where: { ...where, what: { notIn: ['dues', 'hold'] }, at: { gte: from, lt: to } },
      select: { at: true, direction: true, amountCents: true, platformFeeCents: true },
    }),
    holdsIn(courseId, from, to),
    holdsIn(courseId, dayStart(tz, today), to),
  ]);
  const line = lineOf(
    [...rows, ...holds.kept].map(r => ({ ...localDayMinute(tz, r.at), cents: valueOf(r) })),
    today, days, localDayMinute(tz, now).minute,
  );
  return { ...line, held: todays.held };
}

// ─── Food & beverage, and how it was paid ───────────────────────────────────

const FNB_TAX = new Set(['food', 'snack', 'candy', 'soda', 'water']);
const FNB_CATEGORY = /\b(food|foods|drinks?|beverages?|snacks?|grill|bar|beer|wine|kitchen|caf[eé]|concessions?|halfway|f\s*&\s*b|fnb)\b/i;

/** Pure: whether a shop item is food or drink — its tax category, or its shop category's name. */
export function isFnb(taxCategory: string | null | undefined, category: string | null | undefined): boolean {
  return FNB_TAX.has(taxCategory ?? '') || FNB_CATEGORY.test(category ?? '');
}

type Line = { cents: number; fnb: boolean };
/** Pure: the F&B part of an amount, by the gross share of its F&B lines. */
export function fnbPart(netCents: number, lines: Line[]): number {
  const all = lines.reduce((s, l) => s + Math.max(0, l.cents), 0);
  if (all <= 0 || netCents <= 0) return 0;
  const f = lines.reduce((s, l) => s + (l.fnb ? Math.max(0, l.cents) : 0), 0);
  return Math.round(netCents * f / all);
}

/**
 * The F&B part of Money's pro-shop figures for a tee-date range: walk-up sales (by the
 * day paid, as `walkUpCents`) and items on collected rounds (as `shopOnRoundsCents`). Each
 * figure is split by its lines' gross share, so F&B + the rest add up to those figures.
 */
export async function fnbCents(courseId: string, tz: string, range: { from: string; to: string }, totals: { walkUpCents: number; shopOnRoundsCents: number }): Promise<number> {
  const [sales, bookings] = await Promise.all([
    prisma.shopSale.findMany({
      where: { courseId, status: { in: ['paid_cash', 'paid_card', 'paid_account'] }, paidAt: { gte: dayStart(tz, range.from), lt: dayStart(tz, addDaysStr(range.to, 1)) } },
      select: { totalCents: true, taxCents: true, refundedCents: true, roundsCents: true, lines: { select: { unitPriceCents: true, quantity: true, returnedQty: true, bookingId: true, shopItem: { select: { category: true, taxCategory: true } } } } },
    }),
    prisma.booking.findMany({
      where: { courseId, status: { not: 'cancelled' }, paymentStatus: { in: ['paid', 'paid_offline', 'on_account'] }, teeTime: { date: { gte: range.from, lte: range.to } } },
      select: { shopItems: { select: { unitPriceCents: true, quantity: true, taxCategory: true, shopItem: { select: { category: true } } } } },
    }),
  ]);
  let walk = 0;
  for (const s of sales) {
    const net = walkUpNet([s]).cents;
    const lines = s.lines.filter(l => !l.bookingId).map(l => ({ cents: l.unitPriceCents * Math.max(0, l.quantity - l.returnedQty), fnb: isFnb(l.shopItem?.taxCategory, l.shopItem?.category) }));
    walk += fnbPart(net, lines);
  }
  const roundLines = bookings.flatMap(b => b.shopItems.map(l => ({ cents: l.unitPriceCents * l.quantity, fnb: isFnb(l.taxCategory, l.shopItem?.category) })));
  const onRounds = fnbPart(totals.shopOnRoundsCents, roundLines);
  return Math.min(totals.walkUpCents + totals.shopOnRoundsCents, Math.min(walk, totals.walkUpCents) + onRounds);
}

export type Segments = { teeCents: number; cartCents: number; shopCents: number; eventCents: number; fnbCents: number; totalCents: number };
/**
 * Pure: the Revenue page's segments from Money's figures (lib/analytics) and the F&B part.
 * Tee is rounds kept less carts plus late-cancel fees kept; the shop is walk-up and items on
 * rounds less F&B. The total is their sum (collectedCents stays rounds only).
 */
export function segmentsOf(r: { collectedCents: number; cartCents: number; lateFeesKeptCents: number; walkUpCents: number; shopOnRoundsCents: number; eventCents: number }, fnb: number): Segments {
  const seg = {
    teeCents: r.collectedCents - r.cartCents + r.lateFeesKeptCents,
    cartCents: r.cartCents,
    shopCents: r.walkUpCents + r.shopOnRoundsCents - fnb,
    eventCents: r.eventCents,
    fnbCents: fnb,
  };
  return { ...seg, totalCents: seg.teeCents + seg.cartCents + seg.shopCents + seg.eventCents + seg.fnbCents };
}

export type HowPaid = { onlineCents: number; readerCents: number; cashCents: number; otherCents: number; totalCents: number };

/** Pure: money taken by how it was paid (the course's part, less what went back the same way). Card not at a reader counts as online. */
export function howPaidOf(rows: { method: string; direction: string; amountCents: number; platformFeeCents: number; what?: string }[]): HowPaid {
  const h = { onlineCents: 0, readerCents: 0, cashCents: 0, otherCents: 0, totalCents: 0 };
  for (const r of rows) {
    // HOLDS-NOT-REVENUE: a hold is not money taken until kept (then it comes in as 'hold_kept').
    if (r.what === 'hold') continue;
    const c = valueOf(r);
    if (r.method === 'card') h.onlineCents += c;
    else if (r.method === 'card_present') h.readerCents += c;
    else if (r.method === 'cash') h.cashCents += c;
    else h.otherCents += c;
    h.totalCents += c;
  }
  return h;
}

export async function howPaid(courseId: string, tz: string, range: { from: string; to: string }): Promise<HowPaid> {
  const from = dayStart(tz, range.from), to = dayStart(tz, addDaysStr(range.to, 1));
  const [rows, holds] = await Promise.all([
    prisma.moneyMove.findMany({
      where: { ...counted(courseId), at: { gte: from, lt: to } },
      select: { what: true, method: true, direction: true, amountCents: true, platformFeeCents: true, saleId: true },
    }),
    holdsIn(courseId, from, to),
  ]);
  // REGISTER-FIX: a voided cash sale is in no figure (lib/ledger-view voidedSaleIds), as in allSegments.
  return howPaidOf([...withoutVoids(rows, await voidedSaleIds(courseId, rows)), ...holds.kept]);
}

// ─── Every segment, by payment day (the chart, "vs the period before", how it was paid) ───

/** RANGE-1 (Cam 2026-11-17): rangeCents is every bucket sold — on a round (its rangeBallsTotal) or at the register (lines of an item with rangeBalls). */
export type SegmentSplit = { teeCents: number; cartCents: number; shopCents: number; fnbCents: number; rangeCents: number; eventCents: number; duesCents: number; otherCents: number };

export type AllSegments = {
  bucket: 'day' | 'week';
  /** Money in (the course's part: amount less GreenReserve's fee). The page's one Revenue figure for these dates. */
  grossCents: number;
  /** Money given back (the course's part). A hold given back is not here: it never counted (HOLDS-NOT-REVENUE). */
  refundsCents: number;
  /** grossCents − refundsCents. */
  netCents: number;
  /** What the money in was for; sums to grossCents. */
  segments: SegmentSplit;
  /** RANGE-1: the part of segments.rangeCents that rode a round (the rest was rung up at the register). Reports that
   *  counted round buckets with tee times and register buckets with the pro shop keep doing so with it. */
  rangeOnRoundsCents: number;
  /** How the money in was paid; sums to grossCents. */
  paid: { onlineCents: number; readerCents: number; cashCents: number; otherCents: number };
  /** Money in over the same length of time just before. */
  beforeGrossCents: number;
  /** Money in each day (or Monday-start week), oldest first, empty ones included. */
  series: { key: string; cents: number }[];
  /** Money in by weekday (0 = Sunday), with how many of that weekday are over (today and later left out). */
  byDow: { dow: number; cents: number; days: number }[];
  /** Money in by course-local hour of payment. */
  byHour: { hour: number; cents: number }[];
  /** HOLDS-NOT-REVENUE (Cam 2026-12-08): cutoff holds charged in these dates, not in grossCents until kept. */
  held: Held;
};

const dowOf = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay();
const weekOf = (d: string) => addDaysStr(d, -((dowOf(d) + 6) % 7));

/** Pure: split an amount by weights; the remainder (rounding) goes to the largest share. */
export function splitBy<K extends string>(cents: number, weights: Record<K, number>): Record<K, number> {
  const keys = Object.keys(weights) as K[];
  const total = keys.reduce((s, k) => s + Math.max(0, weights[k]), 0);
  const out = Object.fromEntries(keys.map(k => [k, 0])) as Record<K, number>;
  if (total <= 0 || !keys.length) return out;
  let given = 0, big = keys[0];
  for (const k of keys) { out[k] = Math.floor(cents * Math.max(0, weights[k]) / total); given += out[k]; if (weights[k] > weights[big]) big = k; }
  out[big] += cents - given;
  return out;
}

/** One ledger row as allOf reads it: where it falls, how it was paid, and what it was for (already split). */
export type AllRow = { day: string; minute: number; method: string; direction: string; amountCents: number; platformFeeCents: number; split: Partial<SegmentSplit>; what?: string };

/**
 * Pure: every figure on one basis — the ledger by payment day, the course's part (GreenReserve's fee
 * out), sales tax in as the ledger has it, dues in. Money in is the Revenue; money out is Refunds.
 * HOLDS-NOT-REVENUE: a 'hold' row (in or out) is neither; a kept hold comes in as 'hold_kept' (holdsOf).
 */
export function allOf(rows: AllRow[], range: { from: string; to: string }, today: string, beforeGrossCents: number, held: Held = NO_HOLDS): AllSegments {
  const bucket: AllSegments['bucket'] = daysBetween(range.from, range.to) > 45 ? 'week' : 'day';
  const keyOf = (d: string) => (bucket === 'week' ? weekOf(d) : d);
  const series = new Map<string, number>();
  for (let d = range.from; d <= range.to; d = addDaysStr(d, 1)) series.set(keyOf(d), series.get(keyOf(d)) ?? 0);
  const dow = Array.from({ length: 7 }, (_, i) => ({ dow: i, cents: 0, days: 0 }));
  for (let d = range.from; d <= range.to; d = addDaysStr(d, 1)) if (d < today) dow[dowOf(d)].days++;
  const hour = new Map<number, number>();
  const seg: SegmentSplit = { teeCents: 0, cartCents: 0, shopCents: 0, fnbCents: 0, rangeCents: 0, eventCents: 0, duesCents: 0, otherCents: 0 };
  const paid = { onlineCents: 0, readerCents: 0, cashCents: 0, otherCents: 0 };
  let gross = 0, refunds = 0, rangeOnRounds = 0;
  for (const r of rows) {
    if (r.day < range.from || r.day > range.to || r.what === 'hold') continue;
    const v = r.amountCents - r.platformFeeCents;
    if (r.direction === 'out') { refunds += v; continue; }
    gross += v;
    for (const [k, c] of Object.entries(r.split) as [keyof SegmentSplit, number][]) seg[k] += c;
    if (r.what === 'round') rangeOnRounds += r.split.rangeCents ?? 0;
    if (r.method === 'card') paid.onlineCents += v; else if (r.method === 'card_present') paid.readerCents += v; else if (r.method === 'cash') paid.cashCents += v; else paid.otherCents += v;
    series.set(keyOf(r.day), (series.get(keyOf(r.day)) ?? 0) + v);
    if (r.day < today) dow[dowOf(r.day)].cents += v;
    const h = Math.floor(r.minute / 60);
    hour.set(h, (hour.get(h) ?? 0) + v);
  }
  return {
    bucket, grossCents: gross, refundsCents: refunds, netCents: gross - refunds, segments: seg, rangeOnRoundsCents: rangeOnRounds, paid, beforeGrossCents, held: { ...held },
    series: [...series.entries()].map(([key, cents]) => ({ key, cents })),
    byDow: dow,
    byHour: [...hour.entries()].sort((a, b) => a[0] - b[0]).map(([h, cents]) => ({ hour: h, cents })),
  };
}

type Move = { what: string; direction: string; amountCents: number; platformFeeCents: number; bookingId: string | null; saleId: string | null };
type BookingParts = { greenFeeTotal: number; cartFeeTotal: number; rangeBallsTotal: number; rangeBuckets?: unknown; rangeBallsSize?: string | null; shopTaxCents: number | null; shopItems: { unitPriceCents: number; quantity: number; taxCategory: string; shopItem: { category: string; rangeBalls?: number | null } | null }[] };
type SaleParts = { taxCents: number; lines: { unitPriceCents: number; quantity: number; returnedQty: number; bookingId: string | null; shopItem: { category: string; taxCategory: string; rangeBalls?: number | null } | null }[] };

/**
 * Pure: what one ledger row's money in was for. A round is split by its booking's green fee, range balls
 * (RANGE-1), cart and items on it (F&B and buckets apart, tax with the items); a register sale by its lines
 * (buckets are Range, a round paid at the register is tee); late-cancel, no-show and kept-hold money is tee; events
 * and dues their own; else other. A hold not (yet) kept is nothing (HOLDS-NOT-REVENUE).
 */
export function splitOf(m: Move, booking: BookingParts | undefined, sale: SaleParts | undefined): Partial<SegmentSplit> {
  const v = m.amountCents - m.platformFeeCents;
  if (m.direction !== 'in' || m.what === 'hold') return {};
  if (m.what === 'round' && booking) {
    // Three kinds of item: food and drink, range buckets, the rest. Tax goes with each by its share.
    const isRange = (i: { shopItem: { rangeBalls?: number | null } | null }) => i.shopItem?.rangeBalls != null;
    const items = booking.shopItems.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0);
    const fnb = booking.shopItems.filter(i => !isRange(i) && isFnb(i.taxCategory, i.shopItem?.category)).reduce((s, i) => s + i.unitPriceCents * i.quantity, 0);
    const rng = booking.shopItems.filter(isRange).reduce((s, i) => s + i.unitPriceCents * i.quantity, 0);
    const tax = booking.shopTaxCents ?? 0;
    // RANGE-TAX (Cam 2026-12-11): the round's own buckets sold since RANGE-TAX are taxed with its items, so they share
    // it (buckets booked before it carry none, so a past round splits as it always did).
    const bucketsTaxed = taxedBucketCents(booking);
    const taxed = items + bucketsTaxed;
    const taxF = taxed > 0 ? Math.round(tax * fnb / taxed) : 0;
    const taxR = taxed > 0 ? Math.round(tax * (rng + bucketsTaxed) / taxed) : 0;
    const p = splitBy(v, { teeCents: booking.greenFeeTotal, rangeCents: booking.rangeBallsTotal + rng + taxR, cartCents: booking.cartFeeTotal, fnbCents: fnb + taxF, shopCents: items - fnb - rng + (tax - taxF - taxR) });
    return p.teeCents + p.rangeCents + p.cartCents + p.fnbCents + p.shopCents === v ? p : { teeCents: v };
  }
  if (m.what === 'shop' && sale) {
    // The shop row is the items only: a round settled on the same sale is its own 'round' row
    // (shop-sales createSale). The row is the original payment, so weight by what was sold, not
    // what is left after returns (a return is its own row out).
    const w = { fnbCents: 0, rangeCents: 0, shopCents: 0 };
    for (const l of sale.lines) {
      if (l.bookingId) continue;
      const c = l.unitPriceCents * l.quantity;
      if (l.shopItem?.rangeBalls != null) w.rangeCents += c;
      else if (isFnb(l.shopItem?.taxCategory, l.shopItem?.category)) w.fnbCents += c; else w.shopCents += c;
    }
    const items = w.fnbCents + w.rangeCents + w.shopCents;
    if (items > 0 && sale.taxCents) {
      const tf = Math.round(sale.taxCents * w.fnbCents / items), tr = Math.round(sale.taxCents * w.rangeCents / items);
      w.fnbCents += tf; w.rangeCents += tr; w.shopCents += sale.taxCents - tf - tr;
    }
    const p = splitBy(v, w);
    return p.fnbCents + p.rangeCents + p.shopCents === v ? p : { shopCents: v };
  }
  if (m.what === 'round' || m.what === 'late_fee' || m.what === 'no_show_fee' || m.what === 'hold_kept') return { teeCents: v };
  if (m.what === 'shop') return { shopCents: v };
  if (m.what === 'event') return { eventCents: v };
  if (m.what === 'dues') return { duesCents: v };
  return { otherCents: v };
}

export async function allSegments(courseId: string, tz: string, range: { from: string; to: string }, before: { from: string; to: string }, now: Date = new Date()): Promise<AllSegments> {
  // Dues are in here (the Ledger's Revenue has them); only the course's own account.
  const where = (r: { from: string; to: string }) => ({ courseId, account: 'course', at: { gte: dayStart(tz, r.from), lt: dayStart(tz, addDaysStr(r.to, 1)) } });
  // REGISTER-FIX (2026-12-01): a voided cash sale never happened — its money in and the cash handed back are both
  // left out (withoutVoids), so it is in neither What was sold nor How it was paid and every card keeps one total.
  // A void is decided from the sale (status 'void'), never from a row's note.
  // HOLDS-NOT-REVENUE (Cam 2026-12-08): hold rows are left out; a hold the course kept comes in on the day it was kept.
  const win = (r: { from: string; to: string }) => [dayStart(tz, r.from), dayStart(tz, addDaysStr(r.to, 1))] as const;
  const [allRows, prevAll, holds, prevHolds] = await Promise.all([
    prisma.moneyMove.findMany({ where: { ...where(range), what: { not: 'hold' } }, select: { at: true, what: true, method: true, direction: true, amountCents: true, platformFeeCents: true, bookingId: true, saleId: true } }),
    prisma.moneyMove.findMany({ where: { ...where(before), what: { not: 'hold' } }, select: { direction: true, amountCents: true, platformFeeCents: true, saleId: true } }),
    holdsIn(courseId, ...win(range)),
    holdsIn(courseId, ...win(before)),
  ]);
  const voided = await voidedSaleIds(courseId, [...allRows, ...prevAll]);
  const rows = [...withoutVoids(allRows, voided), ...holds.kept];
  const prevIn = [...withoutVoids(prevAll, voided), ...prevHolds.kept].filter(x => x.direction === 'in');
  const bookingIds = [...new Set(rows.filter(r => r.direction === 'in' && r.what === 'round' && r.bookingId).map(r => r.bookingId!))];
  const saleIds = [...new Set(rows.filter(r => r.direction === 'in' && r.what === 'shop' && r.saleId).map(r => r.saleId!))];
  // In chunks: Postgres takes at most 32,767 bound values per statement (a busy course over a long range).
  const pieces = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / 10_000) }, (_, i) => xs.slice(i * 10_000, i * 10_000 + 10_000));
  const [bookings, sales] = await Promise.all([
    Promise.all(pieces(bookingIds).map(ids => prisma.booking.findMany({ where: { courseId, id: { in: ids } }, select: { id: true, greenFeeTotal: true, cartFeeTotal: true, rangeBallsTotal: true, rangeBuckets: true, rangeBallsSize: true, shopTaxCents: true, shopItems: { select: { unitPriceCents: true, quantity: true, taxCategory: true, shopItem: { select: { category: true, rangeBalls: true } } } } } }))).then(x => x.flat()),
    Promise.all(pieces(saleIds).map(ids => prisma.shopSale.findMany({ where: { courseId, id: { in: ids } }, select: { id: true, taxCents: true, lines: { select: { unitPriceCents: true, quantity: true, returnedQty: true, bookingId: true, shopItem: { select: { category: true, taxCategory: true, rangeBalls: true } } } } } }))).then(x => x.flat()),
  ]);
  const B = new Map(bookings.map(b => [b.id, b])), S = new Map(sales.map(x => [x.id, x]));
  return allOf(
    rows.map(r => ({ ...r, ...localDayMinute(tz, r.at), split: splitOf(r, r.bookingId ? B.get(r.bookingId) : undefined, r.saleId ? S.get(r.saleId) : undefined) })),
    range, todayIn(tz, now), prevIn.reduce((s, r) => s + r.amountCents - r.platformFeeCents, 0), holds.held,
  );
}

// ─── Stripe mismatch, per payment ───────────────────────────────────────────

export type DiffKind = 'refund_in_stripe' | 'not_in_stripe' | 'not_here' | 'amount_differs' | 'other_day' | 'stripe_adjustment';
export type DiffItem = { stripeId: string; kind: DiffKind; /** The payment it belongs to (a refund's charge), '' when none. */ paymentStripeId: string; at: string; who: string; href: string | null; ourCents: number | null; stripeCents: number | null; note: string };
export type Mismatch = { ourCents: number; stripeCents: number; diffCents: number; payments: DiffItem[] };

/** One side's record of one Stripe object (a payment, a refund, a dispute movement), signed. */
export type Side = { key: string; day: string; at: string; cents: number; kind: 'charge' | 'refund' | 'dispute' | 'adjustment'; paymentIntent?: string | null };

/**
 * Pure: the payments that make a day differ. `ours` and `theirs` cover the day and the days
 * either side, so a payment recorded just across midnight reads as "other day", not missing.
 * `ourCharges` are the payment intents the ledger has a charge for (to tell a refund made
 * in Stripe on a payment we have from one we've never seen).
 */
export function diffItems(day: string, ours: Side[], theirs: Side[], ourCharges: Set<string>): { key: string; kind: DiffKind; ours: Side | null; theirs: Side | null }[] {
  const sum = (xs: Side[]) => {
    const m = new Map<string, Side>();
    for (const x of xs) { const c = m.get(x.key); m.set(x.key, c ? { ...c, cents: c.cents + x.cents } : { ...x }); }
    return m;
  };
  const a = sum(ours), b = sum(theirs);
  const out: { key: string; kind: DiffKind; ours: Side | null; theirs: Side | null }[] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const o = a.get(key) ?? null, t = b.get(key) ?? null;
    if (o?.day !== day && t?.day !== day) continue;
    if (o && t) {
      if (o.day !== t.day) out.push({ key, kind: 'other_day', ours: o, theirs: t });
      else if (o.cents !== t.cents) out.push({ key, kind: 'amount_differs', ours: o, theirs: t });
      continue;
    }
    if (o) { out.push({ key, kind: 'not_in_stripe', ours: o, theirs: null }); continue; }
    const kind: DiffKind = t!.kind === 'adjustment' ? 'stripe_adjustment'
      : t!.kind === 'refund' && t!.paymentIntent && ourCharges.has(t!.paymentIntent) ? 'refund_in_stripe' : 'not_here';
    out.push({ key, kind, ours: null, theirs: t });
  }
  return out.sort((x, y) => ((x.theirs ?? x.ours)!.at < (y.theirs ?? y.ours)!.at ? -1 : 1));
}

const NOTE: Record<DiffKind, string> = {
  refund_in_stripe: 'Refunded in Stripe directly. GreenReserve still has it as paid.',
  not_in_stripe: 'Recorded here as card money, but Stripe has no matching payment.',
  not_here: 'In Stripe, but not recorded in GreenReserve.',
  amount_differs: 'Stripe has a different amount for this payment.',
  other_day: 'The same payment, recorded on the next or previous day. Not a real difference.',
  stripe_adjustment: 'A Stripe balance adjustment (for example a failed refund returned to the balance). GreenReserve has no record of it.',
};

const CARD_TYPES = ['charge', 'payment', 'refund', 'payment_refund', 'adjustment', 'payment_failure_refund'];
// The same cap as the day list (ledger-view stripeByDay).
const MAX_TXNS = 10_000;
const STRIPE_TIMEOUT_MS = 10_000;
const idOf = (v: unknown): string | null => (typeof v === 'string' ? v : v && typeof v === 'object' && 'id' in v ? String((v as { id: unknown }).id) : null);

/**
 * The per-payment detail for one course-local day. `read` false: no active Stripe account,
 * Stripe couldn't be read, or too many movements to itemise — never a guess. `mismatch` null
 * with `read` true: the day matches Stripe.
 */
export type DayDetail = { read: boolean; mismatch: Mismatch | null };
export async function stripeDayDetail(courseId: string, day: string): Promise<DayDetail> {
  const unread: DayDetail = { read: false, mismatch: null };
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { timezone: true, stripeAccountId: true, stripeAccountActive: true } });
  if (!course?.stripeAccountActive || !course.stripeAccountId) return unread;
  const tz = course.timezone;
  const from = dayStart(tz, addDaysStr(day, -1)), to = dayStart(tz, addDaysStr(day, 2));

  const theirs: Side[] = [];
  try {
    // Perf (cold start): the Stripe SDK loads only when a day is checked against Stripe, not with every route
    // that reads revenue (Analytics, Money, Birdie). Read-only; a failed load is a Stripe that couldn't be read.
    const { stripe } = await import('./stripe');
    let n = 0;
    for await (const t of stripe.balanceTransactions.list(
      { created: { gte: Math.floor(from.getTime() / 1000), lt: Math.floor(to.getTime() / 1000) }, limit: 100, expand: ['data.source'] },
      { stripeAccount: course.stripeAccountId, timeout: STRIPE_TIMEOUT_MS },
    )) {
      if (++n > MAX_TXNS) return unread;
      if (t.currency !== 'usd' || !CARD_TYPES.includes(t.type)) continue;
      const at = new Date(t.created * 1000);
      const src = t.source as unknown as Record<string, unknown> | string | null;
      const srcId = idOf(src) ?? t.id;
      const obj = typeof src === 'object' && src ? src : {};
      let key = srcId, kind: Side['kind'] = 'charge', pi: string | null = null;
      if (t.type === 'charge' || t.type === 'payment') { key = idOf(obj.payment_intent) ?? srcId; pi = key; }
      else if (t.type === 'adjustment') {
        // Dispute money (withdrawn, reinstated): the ledger keys it "<dispute>:withdrawn|reinstated".
        // Any other adjustment still counts (the day list counts it) and is listed on its own.
        if (obj.object === 'dispute') { kind = 'dispute'; key = `${srcId}:${t.amount < 0 ? 'withdrawn' : 'reinstated'}`; pi = idOf(obj.payment_intent); }
        else { kind = 'adjustment'; key = t.id; }
      } else { kind = 'refund'; pi = idOf(obj.payment_intent); }
      theirs.push({ key, day: dayOf(tz, at), at: at.toISOString(), cents: t.amount, kind, paymentIntent: pi });
    }
  } catch (err) {
    console.error(JSON.stringify({ ev: 'revenue.stripe_day_read.fail', error: err instanceof Error ? err.message : String(err) }));
    return unread;
  }

  const rows = await prisma.moneyMove.findMany({
    where: { courseId, account: 'course', method: { in: ['card', 'card_present'] }, at: { gte: from, lt: to } },
    select: { id: true, at: true, what: true, direction: true, method: true, account: true, amountCents: true, platformFeeCents: true, stripeId: true, bookingId: true, saleId: true, membershipId: true, eventPaymentId: true, actor: true, note: true },
  });
  const onDay = rows.filter(r => dayOf(tz, r.at) === day);
  const ourCents = sumDay(day, onDay).courseCardNetCents;
  const stripeCents = theirs.filter(t => t.day === day).reduce((s, t) => s + t.cents, 0);
  if (ourCents === stripeCents) return { read: true, mismatch: null };

  const ours: Side[] = rows.map(r => ({
    // A card row with no Stripe id can only ever be "not in Stripe".
    key: r.stripeId || `ledger:${r.id}`, day: dayOf(tz, r.at), at: r.at.toISOString(),
    cents: (r.direction === 'out' ? -1 : 1) * r.amountCents,
    kind: r.stripeId?.includes(':') ? 'dispute' : r.direction === 'out' ? 'refund' : 'charge',
  }));
  // A refund made in Stripe is usually on a payment from days or weeks before: look its charge up by id.
  const refundPis = [...new Set(theirs.filter(t => t.kind === 'refund' && t.paymentIntent).map(t => t.paymentIntent!))];
  const charged = refundPis.length ? await prisma.moneyMove.findMany({ where: { courseId, direction: 'in', stripeId: { in: refundPis } }, select: { stripeId: true } }) : [];
  const ourCharges = new Set(charged.map(r => r.stripeId!));
  const items = diffItems(day, ours, theirs, ourCharges);

  // Who and where: our own row, or for something only Stripe has, the charge it belongs to.
  const wanted = new Set(items.map(i => (i.ours ? i.key : i.theirs?.paymentIntent ?? '')).filter(Boolean));
  const known = await prisma.moneyMove.findMany({
    where: { courseId, stripeId: { in: [...wanted].filter(k => !k.startsWith('ledger:')) } },
    select: { id: true, at: true, what: true, direction: true, method: true, account: true, amountCents: true, platformFeeCents: true, stripeId: true, bookingId: true, saleId: true, membershipId: true, eventPaymentId: true, actor: true, note: true },
  });
  const plain = [...known, ...rows.filter(r => !r.stripeId && wanted.has(`ledger:${r.id}`))];
  const described = await describeMoves(courseId, plain);
  const byKey = new Map<string, LedgerRow>(described.map(d => [d.stripeId || `ledger:${d.id}`, d]));

  const payments: DiffItem[] = items.map(i => {
    const d = byKey.get(i.ours ? i.key : i.theirs?.paymentIntent ?? '');
    return {
      stripeId: i.key.startsWith('ledger:') ? '' : i.key,
      kind: i.kind,
      paymentStripeId: i.theirs?.kind === 'refund' || i.theirs?.kind === 'dispute' ? i.theirs.paymentIntent ?? '' : (i.theirs?.kind === 'charge' || (!i.theirs && i.ours?.kind === 'charge')) && !i.key.startsWith('ledger:') ? i.key : '',
      at: (i.theirs?.day === day ? i.theirs : i.ours ?? i.theirs)!.at,
      who: d?.who ?? '', href: d?.href ?? null,
      ourCents: i.ours?.cents ?? null, stripeCents: i.theirs?.cents ?? null,
      note: NOTE[i.kind],
    };
  });
  return { read: true, mismatch: { ourCents, stripeCents, diffCents: stripeCents - ourCents, payments } };
}

// POS-3 R4 (Cam 2026-10-24: "end of day close-out", after Square's close
// drawer). At the end of a course day staff count the register: what the day's
// records say should be in the drawer, against what is there.
//
//   expected cash = starting cash
//                 + cash rung up at the register that day (items and green fees: ShopSale paid_cash)
//                 + groups marked paid at the counter on the tee sheet that day (paid_offline — since CASH-1
//                   (2026-10-25) new cash goes through the register, so these are older records;
//                   not settled through the register — those are already in the register's cash)
//                 + other cash taken that day: membership dues and event payments in cash (LEDGER-2, from MoneyMove)
//                 − cash handed back for refunds that day (and for those payments)
//
// "Paid at the counter" on the tee sheet records no tender (cash, a check, another
// terminal), so it is its own line on the close-out, never folded silently into
// "cash sales". Card taken that day is shown for reference and never counted
// against the drawer. Each count is a row (RegisterClose); a recount adds one and
// the latest stands. The day is the course's own (its timezone).
//
// REGISTER-FIX (2026-12-01, audit of the open/close loop):
//  • A close-out belongs to its register SESSION (each opening or reopen that day: RegisterClose.openSeq, -1 for a day
//    nobody opened). Each session's latest count stands; the day is the sum of its sessions (closeDays). Close-outs
//    from before the column fall back to the session open when they were made (sessionOf).
//  • One close per session: closeSeq is unique per session, so two first close-outs sent at once can't both land. A
//    recount (the founder hasn't ruled on recounts yet) still adds the next closeSeq, as it always did.
//  • The count is blind on the server too: until THIS session has a count, the close-out route withholds what the
//    drawer should hold (blindSummary); so does the assistant's get_register. A login with money.payments keeps them
//    (Revenue already shows it that cash).
//  • A day nobody opened can be closed out only by a login that can change the starting cash (shop.open_fix), which
//    the caller checks; close-outs are listed by business day, then time, so a late close of an old day is never "last".
//  • Card for reference is split: card at the counter (the reader) and card online (pay links, online rounds).
//
// COUNTER-MODE part 4b (Cam 2026-12-08: "One drawer per counter"): everything here is per drawer (lib/register-drawer:
// '' = the course's own register, else a counter's). A drawer's day counts only its own cash: sales and settlements
// rung up there (ShopSale.drawer), refunds handed back there (ShopSaleRefund.drawer), dues, event and statement cash
// taken there and older "paid at the counter" rounds (MoneyMove.drawer). Its sessions, close-outs and over/short are
// its own. Revenue's last close-out sums every drawer's. Card for reference: a counter's own sales and refunds; card
// rounds (online, or on the reader) stay on the course's register, as before. "Count by bill and coin": a close-out
// may send its count by bill and coin (lib/cash-count), stored with it; the counted cash is what it adds up to.
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { todayIn, addDaysStr } from './course-time';
import { teeTimeInstant } from './booking-events';
import { counterDueCents } from './counter-pay';
import { roundChargeCents } from './shop';
import { sessionRows, kindOf } from './register-open';
import { actorNames, actorDisplay } from './actor';
import { groupCloses } from './register-close-group';
import { parseCounts, type CashCounts } from './cash-count';
import { cashRefused } from './takes-cash';

type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string };
const fail = (status: number, error: string) => ({ ok: false as const, status, error });
const MAX_CENTS = 10_000_000; // $100,000 — a typo guard
/** How far back a day can still be closed out (the day picker's range). */
export const CLOSE_BACK_DAYS = 14;

export type DaySummary = {
  day: string;
  /** untaxed: cash sales taken with no tax while Stripe Tax was down (ShopSale.taxUnavailable). */
  cashSales: { count: number; cents: number; itemsCents: number; roundsCents: number; untaxed: number };
  counterRounds: { count: number; cents: number };
  cashRefunds: { count: number; cents: number };
  /** Dues and event payments taken in cash, less their cash refunds (net). */
  otherCash: { count: number; cents: number };
  /** Cash taken, before the starting float: sales + counter rounds + other cash − refunds. */
  cashTakenCents: number;
  /** counterCents: by card reader at the counter; onlineCents: pay links and rounds paid online. Both net of card refunds. */
  card: { shopCents: number; roundsCents: number; refundsCents: number; cents: number; counterCents: number; onlineCents: number };
  /** Launch walk (Cam 2026-10-31): every cash movement of the day from the money ledger, so a short drawer can be traced. */
  cashMoves: { at: string; what: string; amountCents: number; note: string }[];
};
export type CloseView = {
  id: string; day: string; openingFloatCents: number; expectedCashCents: number; countedCashCents: number; differenceCents: number;
  cashSalesCents: number; counterRoundsCents: number; cashRefundsCents: number; otherCashCents: number; cardCents: number; note: string; closedBy: string; createdAt: string;
  /** DRAWER-1: left in the drawer for the next opening, and taken out to deposit. Null before DRAWER-1. */
  leaveInCents: number | null; depositCents: number | null;
  /** The register session it counts (RegisterOpen seq of its opening; -1 = a day nobody opened). Worked out by time for
   *  close-outs from before sessions were recorded. */
  session: number;
  /** 0 = the session's close-out; above 0 = a recount. Null before it was recorded. */
  closeSeq: number | null;
  /** Part 4b: the drawer counted ('' = the course's register, else the Counter id), and the count by bill and coin. */
  drawer: string;
  counts: CashCounts | null;
};
type CloseRow = Omit<CloseView, 'createdAt' | 'session' | 'counts'> & { createdAt: Date; courseId: string; openSeq: number | null; counts: Prisma.JsonValue | null };
type OpenLite = { seq: number; kind: string; createdAt: Date };

/** The session a close-out counts: its recorded openSeq, else the last opening (or reopen) made before it that day, else -1. */
export function sessionOf(c: { openSeq: number | null; createdAt: Date }, opens: OpenLite[]): number {
  if (c.openSeq != null) return c.openSeq;
  let s = -1;
  for (const o of opens) if (kindOf(o) !== 'fix' && o.createdAt <= c.createdAt) s = o.seq;
  return s;
}
const closeView = ({ courseId: _c, openSeq: _o, counts, ...c }: CloseRow, session: number): CloseView =>
  ({ ...c, session, createdAt: c.createdAt.toISOString(), counts: counts && typeof counts === 'object' && !Array.isArray(counts) ? counts as CashCounts : null });


async function courseDay(courseId: string, day?: string) {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { timezone: true } });
  if (!course) return fail(404, 'Course not found.');
  const today = todayIn(course.timezone);
  const d = day || today;
  // Revamp 3 dead end 24 (Cam 2026-10-29): any of the last two weeks — Saturday's drawer can be
  // closed on Monday. Never a day still to come.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today || d < addDaysStr(today, -(CLOSE_BACK_DAYS - 1))) return fail(400, `Close out a day from the last ${CLOSE_BACK_DAYS} days.`);
  const start = teeTimeInstant(course.timezone, d, '00:00');
  const end = teeTimeInstant(course.timezone, addDaysStr(d, 1), '00:00');
  if (!start || !end) return fail(400, 'Bad day.');
  return { ok: true as const, value: { day: d, today, start, end } };
}

/** What the day's records say for one drawer: cash in and out, card for reference. */
export async function daySummary(courseId: string, day?: string, drawer = ''): Promise<Result<DaySummary & { today: string }>> {
  const cd = await courseDay(courseId, day);
  if (!cd.ok) return cd;
  const { start, end } = cd.value;
  const inDay = { gte: start, lt: end };
  const [cashSales, cardSales, refunds, counterAll, cardRounds, otherMoves] = await Promise.all([
    prisma.shopSale.findMany({ where: { courseId, drawer, status: 'paid_cash', paidAt: inDay }, select: { totalCents: true, roundsCents: true, taxUnavailable: true } }),
    prisma.shopSale.findMany({ where: { courseId, drawer, status: 'paid_card', paidAt: inDay }, select: { totalCents: true, readerId: true } }),
    prisma.shopSaleRefund.findMany({ where: { courseId, drawer, status: 'done', createdAt: inDay }, select: { amountCents: true, method: true, sale: { select: { readerId: true } } } }),
    // Paid at the counter on the tee sheet — not the rounds the register already rang up in cash.
    prisma.booking.findMany({
      where: { courseId, paymentStatus: 'paid_offline', paidAt: inDay },
      select: { id: true, players: true, checkedInPlayers: true, totalAmount: true, accessFeeTotal: true, shopTotalCents: true, shopTaxCents: true, greenFeeTotal: true, cartFeeTotal: true, rangeBallsTotal: true, residentPlayers: true, residentRateCents: true, memberRateCents: true, memberCartCents: true, cartRiders: true, cartUnitCents: true },
    }),
    // Card rounds (online, or on the reader) are the course's register's reference, as before part 4b.
    drawer ? Promise.resolve([]) : prisma.booking.findMany({
      where: { courseId, paymentStatus: { in: ['paid', 'refunded'] }, roundPaymentIntentId: { not: '' }, paidAt: inDay },
      select: { roundPaymentIntentId: true, roundChargedCents: true, totalAmount: true, accessFeeTotal: true, feePaidCents: true, shopTotalCents: true, shopFeeCents: true, shopTaxCents: true },
    }),
    // Cash that never went through the register: dues and event payments.
    prisma.moneyMove.findMany({ where: { courseId, drawer, method: 'cash', what: { in: ['dues', 'event', 'account'] }, at: inDay }, select: { direction: true, amountCents: true } }),
  ]);
  // Rounds the register rang up are already in its cash sales.
  const viaRegister = counterAll.length
    ? new Set((await prisma.shopSaleLine.findMany({ where: { bookingId: { in: counterAll.map(b => b.id) }, sale: { courseId } }, select: { bookingId: true } })).map(l => l.bookingId))
    : new Set<string | null>();
  // Part 4b: a round paid at the counter with no sale is in the drawer its cash move names (an older record with no
  // move, or one with drawer '', is the course register's).
  const counterOwn = counterAll.filter(b => !viaRegister.has(b.id));
  const movedAt = counterOwn.length
    ? new Map((await prisma.moneyMove.findMany({ where: { courseId, what: 'round', method: 'cash', direction: 'in', saleId: null, bookingId: { in: counterOwn.map(b => b.id) } }, select: { bookingId: true, drawer: true } })).map(m => [m.bookingId, m.drawer]))
    : new Map<string | null, string>();
  const counter = counterOwn.filter(b => (movedAt.get(b.id) ?? '') === drawer);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const cashRefunds = refunds.filter(r => r.method === 'cash');
  const s = {
    cashSales: { count: cashSales.length, cents: sum(cashSales.map(x => x.totalCents)), roundsCents: sum(cashSales.map(x => x.roundsCents)), itemsCents: sum(cashSales.map(x => x.totalCents - x.roundsCents)), untaxed: cashSales.filter(x => x.taxUnavailable).length },
    // A partial party paid for those who showed, as the counter charged it.
    counterRounds: { count: counter.length, cents: sum(counter.map(b => counterDueCents(b, b.checkedInPlayers ?? undefined))) },
    cashRefunds: { count: cashRefunds.length, cents: sum(cashRefunds.map(r => r.amountCents)) },
    otherCash: { count: otherMoves.length, cents: sum(otherMoves.map(m => (m.direction === 'out' ? -1 : 1) * m.amountCents)) },
  };
  const shopCard = sum(cardSales.map(x => x.totalCents));
  const roundCents = (b: (typeof cardRounds)[number]) => b.roundChargedCents ?? roundChargeCents(b);
  const roundsCard = sum(cardRounds.map(roundCents));
  // A round paid on the card reader is the ledger's card_present payment with its PaymentIntent; every other card round was online.
  const readerPis = cardRounds.length
    ? new Set((await prisma.moneyMove.findMany({ where: { courseId, what: 'round', direction: 'in', method: 'card_present', stripeId: { in: cardRounds.map(b => b.roundPaymentIntentId) } }, select: { stripeId: true } })).map(m => m.stripeId))
    : new Set<string | null>();
  const roundsAtCounter = sum(cardRounds.filter(b => readerPis.has(b.roundPaymentIntentId)).map(roundCents));
  const shopAtCounter = sum(cardSales.filter(x => !!x.readerId).map(x => x.totalCents));
  const cashMoves = (await prisma.moneyMove.findMany({ where: { courseId, drawer, method: 'cash', at: inDay }, orderBy: { at: 'asc' }, take: 500, select: { at: true, what: true, direction: true, amountCents: true, note: true } }))
    .map(m => ({ at: m.at.toISOString(), what: m.what, amountCents: (m.direction === 'out' ? -1 : 1) * m.amountCents, note: m.note }));
  const cardRefunds = sum(refunds.filter(r => r.method === 'card').map(r => r.amountCents));
  const counterRefunds = sum(refunds.filter(r => r.method === 'card' && !!r.sale?.readerId).map(r => r.amountCents));
  const counterCard = shopAtCounter + roundsAtCounter - counterRefunds;
  return {
    ok: true,
    value: {
      day: cd.value.day, today: cd.value.today, ...s,
      cashTakenCents: s.cashSales.cents + s.counterRounds.cents + s.otherCash.cents - s.cashRefunds.cents,
      card: { shopCents: shopCard, roundsCents: roundsCard, refundsCents: cardRefunds, cents: shopCard + roundsCard - cardRefunds, counterCents: counterCard, onlineCents: shopCard + roundsCard - cardRefunds - counterCard },
      cashMoves,
    },
  };
}

const cents = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= MAX_CENTS ? n : null;
};


/** The cash a close-out row counted as taken that day (before the float). */
const takenOf = (c: { cashSalesCents: number; counterRoundsCents: number; otherCashCents: number; cashRefundsCents: number }) =>
  c.cashSalesCents + c.counterRoundsCents + c.otherCashCents - c.cashRefundsCents;

export type DrawerBase = {
  floatCents: number; takenBaseCents: number; opened: boolean;
  /** The session that stands on the day: the RegisterOpen seq of its opening or reopen, -1 when nobody opened the register. */
  openSeq: number;
  /** How many counts (close-out and recounts) that session already has. 0 = not counted yet: the count is still blind. */
  sessionCloses: number;
};

/**
 * The drawer a close-out counts against (DRAWER-1). A day the register was opened counts from the LOCKED starting cash
 * of the session that stands (POS-7 — never a number typed here). A session reopened after a close-out the same day
 * counts only the cash taken since that close-out: its float is what the reopen counted.
 */
export async function drawerBase(courseId: string, day: string, drawer = ''): Promise<DrawerBase> {
  const [opens, closes] = await Promise.all([
    prisma.registerOpen.findMany({ where: { courseId, drawer, day }, orderBy: { seq: 'asc' }, select: { seq: true, kind: true, startingCashCents: true, createdAt: true } }),
    prisma.registerClose.findMany({ where: { courseId, drawer, day }, orderBy: { createdAt: 'asc' }, select: { openSeq: true, createdAt: true, cashSalesCents: true, counterRoundsCents: true, otherCashCents: true, cashRefundsCents: true } }),
  ]);
  const countOf = (seq: number) => closes.filter(c => sessionOf(c, opens) === seq).length;
  if (!opens.length) return { floatCents: 0, takenBaseCents: 0, opened: false, openSeq: -1, sessionCloses: countOf(-1) };
  const session = sessionRows(opens);
  const start = session[0];
  const floatCents = session[session.length - 1].startingCashCents;
  const base = { floatCents, opened: true, openSeq: start.seq, sessionCloses: countOf(start.seq) };
  if (kindOf(start) !== 'reopen') return { ...base, takenBaseCents: 0 };
  const before = closes.filter(c => c.createdAt < start.createdAt).at(-1);
  return { ...base, takenBaseCents: before ? takenOf(before) : 0 };
}

/** Blind count: the day's summary with every figure that says what the drawer should hold taken out (card stays). */
export function blindSummary<T extends DaySummary & { today: string }>(s: T): Pick<T, 'day' | 'today' | 'card'> {
  return { day: s.day, today: s.today, card: s.card };
}

/**
 * Count the drawer and close the register (DRAWER-1): snapshot the day's figures with the count, what is left in the
 * drawer for the next opening, what is taken out to deposit (counted − left), and a note for the next person.
 * The close-out belongs to the session that stands; a recount adds the next row of that session and the latest stands.
 * `closes` is how many counts of this session the person saw (not sent = 0, a first close-out): a different number
 * means someone else just counted, and nothing is saved. Two first close-outs sent at once aim at the same closeSeq
 * and only one lands. A recount sends the number it saw (the close-out screen does).
 * `who.mayCloseUnopened` (shop.open_fix, the caller checks it): a day nobody opened can be closed out only by them.
 */
export async function closeDay(
  courseId: string,
  input: { day?: unknown; openingFloatCents?: unknown; countedCashCents?: unknown; leaveInCents?: unknown; note?: unknown; closes?: unknown; counts?: unknown },
  closedBy: string,
  who: { mayCloseUnopened: boolean; drawer?: string },
): Promise<Result<CloseView>> {
  const drawer = who.drawer ?? '';
  // A counter's drawer must be this course's counter, on and taking cash (a card-only counter has nothing to count).
  if (drawer) { const off = await cashRefused(courseId, drawer); if (off) return fail(409, off); }
  // Part 4b: counted by bill and coin, the counted cash is what the count adds up to (a total sent beside it must agree).
  const byPiece = parseCounts(input.counts);
  if (!byPiece.ok) return fail(400, byPiece.error);
  const typedCount = input.countedCashCents === undefined || input.countedCashCents === null || input.countedCashCents === '' ? null : cents(input.countedCashCents);
  if (byPiece.totalCents !== null && typedCount !== null && typedCount !== byPiece.totalCents) return fail(400, `The bills and coins add up to $${(byPiece.totalCents / 100).toFixed(2)} — count again.`);
  const counted = byPiece.totalCents ?? typedCount;
  if (counted === null || counted > MAX_CENTS) return fail(400, 'Enter the cash you counted in the drawer.');
  const leaveGiven = !(input.leaveInCents === undefined || input.leaveInCents === null || input.leaveInCents === '');
  const leaveTyped = leaveGiven ? cents(input.leaveInCents) : null;
  if (leaveGiven && leaveTyped === null) return fail(400, 'Enter what stays in the drawer for the next opening (0 to take it all out).');
  if (leaveTyped !== null && leaveTyped > counted) return fail(400, 'You can’t leave more than you counted.');
  const s = await daySummary(courseId, typeof input.day === 'string' ? input.day : undefined, drawer);
  if (!s.ok) return s;
  const base = await drawerBase(courseId, s.value.day, drawer);
  let float = base.floatCents;
  if (!base.opened) {
    if (!who.mayCloseUnopened) {
      return fail(409, s.value.day === s.value.today
        ? 'The register isn’t open today — open it before closing out.'
        : 'Nobody opened the register that day. Only someone who can change the starting cash can close it out.');
    }
    // A day the register was never opened: the starting cash is typed here, as before POS-7.
    const typed = cents(input.openingFloatCents ?? 0);
    if (typed === null) return fail(400, 'Enter the starting cash as an amount (0 if the drawer started empty).');
    float = typed;
  }
  // Not sent = a first close-out (0 seen): a recount must say how many counts it saw, so a close-out sent a moment
  // after someone else's is refused, never saved as a recount of a count nobody here looked at.
  if ((input.closes == null || input.closes === '' ? 0 : Number(input.closes)) !== base.sessionCloses) {
    return fail(409, 'Someone just closed out this register — refresh to see their count.');
  }
  const expected = float + s.value.cashTakenCents - base.takenBaseCents;
  // Not given: the drawer keeps the float it started with (never more than is there).
  const leave = leaveTyped ?? Math.min(float, counted);
  try {
    const row = await prisma.registerClose.create({
      data: {
        courseId, drawer, day: s.value.day, openingFloatCents: float,
        cashSalesCents: s.value.cashSales.cents, counterRoundsCents: s.value.counterRounds.cents, cashRefundsCents: s.value.cashRefunds.cents, otherCashCents: s.value.otherCash.cents,
        expectedCashCents: expected, countedCashCents: counted, differenceCents: counted - expected,
        leaveInCents: leave, depositCents: counted - leave,
        cardCents: s.value.card.cents, note: String(input.note ?? '').trim().slice(0, 500), closedBy: closedBy.slice(0, 200),
        openSeq: base.openSeq, closeSeq: base.sessionCloses,
        ...(byPiece.counts ? { counts: byPiece.counts } : {}),
      },
    });
    return { ok: true, value: closeView(row, base.openSeq) };
  } catch (e) {
    // Two at once: the unique (course, day, openSeq, closeSeq) lets exactly one through.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return fail(409, 'Someone just closed out this register — refresh to see their count.');
    throw e;
  }
}

type DbClose = Prisma.RegisterCloseGetPayload<object>;
/** Close-out rows as views: each with its session, and the person's name where the course has one for them. */
async function viewsOf(courseId: string, rows: DbClose[]): Promise<CloseView[]> {
  const days = [...new Set(rows.map(r => r.day))];
  const [opens, names] = await Promise.all([
    days.length ? prisma.registerOpen.findMany({ where: { courseId, day: { in: days } }, orderBy: { seq: 'asc' }, select: { day: true, drawer: true, seq: true, kind: true, createdAt: true } }) : Promise.resolve([]),
    actorNames(courseId, rows.map(r => r.closedBy)),
  ]);
  return rows.map(r => ({ ...closeView(r, sessionOf(r, opens.filter(o => o.day === r.day && o.drawer === r.drawer))), closedBy: actorDisplay(names, r.closedBy) }));
}

/**
 * The last two weeks' counts of one drawer, newest business day first, then newest first within the day; each
 * session's latest count stands. `drawer` null = every drawer of the course (part 4b).
 */
export async function recentCloses(courseId: string, limit = 30, drawer: string | null = ''): Promise<CloseView[]> {
  const rows = await prisma.registerClose.findMany({ where: { courseId, ...(drawer === null ? {} : { drawer }) }, orderBy: [{ day: 'desc' }, { createdAt: 'desc' }], take: limit });
  return viewsOf(courseId, rows);
}

/** The counts of one session of a day in one drawer, newest first ([] = not counted yet). */
export async function sessionCloses(courseId: string, day: string, openSeq: number, drawer = ''): Promise<CloseView[]> {
  const rows = await prisma.registerClose.findMany({ where: { courseId, drawer, day }, orderBy: { createdAt: 'desc' } });
  return (await viewsOf(courseId, rows)).filter(c => c.session === openSeq);
}

/** Revenue's "Last close-out": the day as the sum of its sessions' standing counts (over/short and deposit only). */
export type DayCloseView = { day: string; differenceCents: number; depositCents: number | null; sessions: number; closedBy: string; createdAt: string };

/**
 * The latest business day's close-out for Revenue (newest DAY, not the newest row: a late close of an old day isn't
 * the last close-out): the day as the sum of its sessions; who closed and when are its latest session's.
 * Part 4b: every drawer's sessions that day (the course's register and each counter's), summed.
 */
export async function lastDayClose(courseId: string): Promise<DayCloseView | null> {
  const last = await prisma.registerClose.findFirst({ where: { courseId }, orderBy: [{ day: 'desc' }, { createdAt: 'desc' }], select: { day: true } });
  if (!last) return null;
  const rows = await prisma.registerClose.findMany({ where: { courseId, day: last.day }, orderBy: { createdAt: 'desc' } });
  const [d] = groupCloses(await viewsOf(courseId, rows));
  if (!d) return null;
  const latest = d.sessions[d.sessions.length - 1].close;
  return { day: d.day, differenceCents: d.differenceCents, depositCents: d.depositCents, sessions: d.sessions.length, closedBy: latest.closedBy, createdAt: latest.createdAt };
}

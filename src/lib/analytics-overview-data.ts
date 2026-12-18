// ANALYTICS-6 (Cam 2026-12-17; issue #780): the Overview tab's numbers. Read-only, one course, nothing moves.
// No figure is defined here: every row reads a number that already has a definition and already shows on its own tab —
// lib/analytics (computeAnalytics), lib/analytics-page (noShowReport, shopLedgerCents, stockValue, projections) and
// lib/shop-report (shopReport) — and, since #781, the three rows Cam defined on 2026-12-17 (earned per spot offered, rounds
// paid below posted, shop sales per round: lib/analytics and lib/analytics-tabs hold the rules) — run once per period, so the Overview and the tab behind it cannot disagree. Money is
// the ledger's where the page already uses the ledger (shop revenue, fees recovered, the last 30 days' revenue); the
// "value" rows are what unsold or missed spots were priced at, as on the Tee sheet and No-shows tabs. A period with
// no ledger money has no value (null), never $0. What a login may see is decided in lib/analytics-overview
// (shapeOverview): this file only skips reads whose every row would be left out anyway.
import { prisma } from './prisma';
import { computeAnalytics, type Analytics } from './analytics';
import { noShowReport, shopLedgerCents, stockValue, projections, shopBeganDate, type NoShowReport, type Projections } from './analytics-page';
import { shopReport, type ShopReport } from './shop-report';
import { monthLabel, type ReviewBody } from './monthly-review';
import { shopSalesPerRoundCents } from './analytics-tabs';
import { periodsOf, periodCounts, beforeCountsOf, shapeOverview, onlineSharePct, ledgerValue, avgTransactionCents, marginPctOf, type Overview, type OverviewReview, type Range, type RawBlock, type RawRow } from './analytics-overview';

type Period = { a: Analytics; ns: NoShowReport | null; shop: ShopReport | null; shopCents: number | null };
/** The Pro shop's part of a period. `a` is missing for an earlier period that counts for the shop only (before the first tee date). */
type ShopPeriod = { a: Analytics | null; shop: ShopReport | null; shopCents: number | null };
type ShopSpec = Omit<RawRow, 'values'> & { of: (p: ShopPeriod) => number | null };
type Spec = Omit<RawRow, 'values'> & { of: (p: Period) => number | null;
  /** The figure is itself measured against the period before its own, so that one has to count too. */
  needsBefore?: boolean };

/** The ledger's money, or no value when none moved. */
const ledger = ledgerValue;
/** A loss as a negative number (0 stays 0); no value stays none. */
const lossOf = (cents: number | null | undefined): number | null => (cents == null ? null : cents === 0 ? 0 : -cents);

const SHEET: Spec[] = [
  { key: 'fill', label: 'Tee sheet filled', unit: 'pct', good: 'up', of: p => p.a.utilization.fillPct },
  { key: 'unsold', label: 'Unsold player spots', unit: 'count', good: 'down', of: p => p.a.unfilled.openSpots },
  { key: 'unsold_value', label: 'Value of unsold spots', unit: 'cents', good: 'down', money: true, of: p => p.a.unfilled.lostCents },
  // Cam 2026-12-17: lib/analytics' own "earned per spot" (course share collected on past tee times ÷ spots offered in them), for the whole period.
  { key: 'earned', label: 'Earned per spot offered', unit: 'cents2', good: 'up', money: true, of: p => p.a.utilization.earnedPerSpotCents },
  { key: 'sold_out', label: 'Tee times sold out', unit: 'count', good: 'up', of: p => p.a.utilization.soldOutTimes },
];
const BOOK: Spec[] = [
  { key: 'bookings', label: 'Bookings', unit: 'count', good: 'up', of: p => p.a.behavior.bookings },
  // The Bookings tab's own split: online against walked in and by phone.
  { key: 'online', label: 'Booked online', unit: 'pct', good: 'up', of: p => onlineSharePct(p.a.behavior.channel) },
  { key: 'group', label: 'Average group size', unit: 'dec1', good: 'up', of: p => p.a.behavior.avgGroupSize },
  { key: 'lead', label: 'Days booked ahead', unit: 'dec1', good: 'none', of: p => p.a.behavior.avgLeadDays },
  { key: 'twilight', label: 'Twilight spots sold', unit: 'pct', good: 'up', of: p => p.a.behavior.spotsSold.twilightPct },
  // Cam 2026-12-17: players on paid rounds whose green fees came to less than the posted price (lib/analytics, rate vs posted).
  { key: 'below', label: 'Rounds paid below posted', unit: 'pct', good: 'down', money: true, of: p => p.a.revenue.rates.belowPostedPct },
];
const GOLFERS: Spec[] = [
  { key: 'golfers', label: 'Golfers who played', unit: 'count', good: 'up', of: p => p.a.customers.identified },
  { key: 'first', label: 'First-timers', unit: 'count', good: 'up', of: p => p.a.customers.newCustomers },
  { key: 'again', label: 'Played again from the period before', unit: 'pct', good: 'up', needsBefore: true, of: p => p.a.customers.retentionPct },
  { key: 'gap', label: 'Days between rounds', unit: 'count', good: 'down', of: p => p.a.customers.avgDaysBetweenVisits },
];
const NOSHOW: Spec[] = [
  { key: 'rate', label: 'No-show rate', unit: 'pct1', good: 'down', of: p => (p.ns ? p.ns.totals.ratePct : p.a.noShows.ratePct) },
  // Written as the No-shows tab writes them (lib/analytics-tabs "losses and recoveries"): a loss is a negative number
  // with a minus, so a smaller loss is the better one and the same number never reads two ways on two tabs.
  { key: 'lost', label: 'Lost to no-shows', unit: 'cents', good: 'up', money: true, of: p => lossOf(p.ns?.totals.lostValueCents) },
  { key: 'fees', label: 'Fees recovered', unit: 'cents', good: 'up', money: true, plus: true, of: p => ledger(p.ns?.totals.recoveredCents) },
  { key: 'late', label: 'Lost to late cancels', unit: 'cents', good: 'up', money: true, of: p => lossOf(p.ns?.totals.lateCancelLostValueCents) },
  { key: 'short', label: 'Groups arriving short', unit: 'count', good: 'down', of: p => p.a.noShows.shortShows.groups },
  { key: 'refilled', label: 'Spots filled again', unit: 'count', good: 'up', of: p => (p.ns ? p.ns.refill.buckets.reduce((n, b) => n + b.refilledSpots, 0) : null) },
];
const SHOP: ShopSpec[] = [
  { key: 'shop', label: 'Shop revenue', unit: 'cents', good: 'up', money: true, of: p => ledger(p.shopCents) },
  { key: 'transactions', label: 'Transactions', unit: 'count', good: 'up', of: p => p.shop?.totals.transactions ?? null },
  // The Pro shop tab's own sum, rounded the way that tab writes it (dollars to two places), so the two never differ by a cent.
  { key: 'avg', label: 'Average transaction', unit: 'cents2', good: 'up', money: true, of: p => avgTransactionCents(p.shopCents, p.shop?.totals.transactions) },
  { key: 'margin', label: 'Margin', unit: 'pct', good: 'up', money: true, owner: true, of: p => marginPctOf(p.shop?.totals) },
  // Cam 2026-12-17: the ledger's shop revenue ÷ rounds played (lib/analytics-tabs shopSalesPerRoundCents).
  { key: 'per_round', label: 'Shop sales per round', unit: 'cents2', good: 'up', money: true, of: p => shopSalesPerRoundCents(p.shopCents, p.a?.revenue.roundsPlayed) },
];

/**
 * The Overview for these dates, already cut to what this login may see. `who.money` is money.payments; `who.cost` is
 * the owner (cost and margin). Returns null when the course is gone.
 */
const PERIODS_AT_ONCE = 2;

export async function overviewData(courseId: string, range: Range, who: { money: boolean; cost: boolean }, now: Date = new Date()): Promise<Overview | null> {
  const [course, first, latest] = await Promise.all([
    prisma.course.findUnique({ where: { id: courseId }, select: { id: true, timezone: true } }),
    prisma.teeTime.findFirst({ where: { courseId }, orderBy: { date: 'asc' }, select: { date: true } }),
    // The same reviews the Reviews tab lists: written ones, never a failed draft.
    prisma.monthlyReview.findFirst({ where: { courseId, status: { in: ['written', 'thin'] }, body: { not: null } }, orderBy: { month: 'desc' }, select: { month: true, body: true } }),
  ]);
  if (!course) return null;
  const periods = periodsOf(range);
  const firstTee = first?.date ?? null;
  const counts = periodCounts(periods, firstTee);
  const last = periods.length - 1;
  // The Pro shop block's earlier periods count from the day the shop began (its first paid sale or the first tee
  // date, whichever is earlier): the Pro shop tab's own rule (lib/analytics-page shopBeganDate), so the two cannot
  // disagree. The period picked follows the first-tee rule here as every block does.
  const shopCounts = periodCounts(periods, await shopBeganDate(courseId, course.timezone, firstTee)).map((c, i) => (i === last ? counts[last] : c));

  // One run of each report per period that counts; a period that does not count is not read at all. At most two
  // periods at a time, newest first, so one call never holds every database connection.
  const readPeriod = async (p: Range): Promise<Period> => {
    const [a, ns, shop, shopCents] = await Promise.all([
      computeAnalytics(courseId, p, now, { pace: false }), // the Overview never reads the booking pace
      noShowReport(courseId, p, now),
      shopReport(courseId, p, { cost: who.cost }),
      who.money ? shopLedgerCents(courseId, p, now) : Promise.resolve(null),
    ]);
    return { a, ns, shop, shopCents };
  };
  const loaded: (Period | null)[] = periods.map(() => null);
  const readAll = async () => {
    const todo = periods.map((_, i) => i).filter(i => counts[i]).reverse();
    const worker = async () => { for (let i = todo.shift(); i != null; i = todo.shift()) loaded[i] = await readPeriod(periods[i]); };
    await Promise.all(Array.from({ length: PERIODS_AT_ONCE }, worker));
  };
  // An earlier period that counts for the shop only: its shop report and ledger shop money, nothing else.
  const shopOnly: (ShopPeriod | null)[] = periods.map(() => null);
  const readShopOnly = async () => {
    for (const i of periods.map((_, k) => k).filter(k => shopCounts[k] && !counts[k])) {
      const [shop, shopCents] = await Promise.all([shopReport(courseId, periods[i], { cost: who.cost }), who.money ? shopLedgerCents(courseId, periods[i], now) : Promise.resolve(null)]);
      shopOnly[i] = { a: null, shop, shopCents };
    }
  };
  const [, , stock, proj] = await Promise.all([
    readAll(),
    readShopOnly(),
    who.money ? stockValue(courseId, { cost: false }, now) : Promise.resolve(null),
    projections(courseId, now),
  ]);

  // Whether the period before each period counts, by the first-tee rule alone: on long dates the older periods are
  // not read (cost), but the report for a period still measures "played again" against its own earlier period.
  const beforeCounts = beforeCountsOf(periods, firstTee);
  const rows = (specs: Spec[]): RawRow[] => specs.map(({ of, needsBefore, ...r }) => ({ ...r, values: loaded.map((p, i) => (p && (!needsBefore || beforeCounts[i]) ? of(p) : null)) }));
  const only = (v: number | null): (number | null)[] => periods.map((_, i) => (i === last ? v : null));

  const raw: RawBlock[] = [
    { key: 'sheet', title: 'Tee sheet', open: 'sheet', rows: rows(SHEET) },
    { key: 'book', title: 'Bookings', open: 'book', rows: rows(BOOK) },
    { key: 'golfers', title: 'Golfers', open: 'golfers', rows: [
      ...rows(GOLFERS),
      // The Golfers tab's "At risk" group (SEG-1, lib/golfer-segments: the gone-quiet rule), counted as of the period's
      // last day. It leaves out anyone with a round booked after that day — as things stand today. For a past period
      // that is everyone who has since come back, so an earlier figure always reads low and could never be compared
      // fairly: this period's number only, no period before, no change, no trend.
      { key: 'quiet', label: 'At risk, gone quiet', unit: 'count', good: 'down', noTrend: true, values: only(loaded[last]?.a.customers.segments.counts.at_risk ?? null) },
    ] },
    { key: 'noshow', title: 'No-shows', open: 'noshow', rows: rows(NOSHOW) },
  ];
  const shopRaw: RawBlock[] = [
    { key: 'shop', title: 'Pro shop', open: 'shop', rows: [
      ...SHOP.map(({ of, ...r }): RawRow => ({ ...r, values: periods.map((_, i) => { const p = loaded[i] ?? shopOnly[i]; return p ? of(p) : null; }) })),
      // What is on the shelf today and has not sold in 60 days (the Pro shop tab's figure): a snapshot, so there is
      // no period before to set it against and no trend. Nothing counted on the shelf: no row.
      ...(stock && stock.items > 0 ? [{ key: 'stale', label: `Stock not sold in ${stock.staleDays} days`, unit: 'cents' as const, good: 'down' as const, money: true, noTrend: true, values: only(stock.notSellingRetailCents) }] : []),
    ] },
  ];
  const blocks = [...shapeOverview(raw, counts, who), ...shapeOverview(shopRaw, shopCounts, who)];

  // The next 30 days against the last 30 (lib/analytics-page projections): from the course's today, not the dates picked.
  if (proj && nextThirtyShows(proj)) {
    blocks.push(...shapeOverview([{ key: 'next', title: 'Next 30 days', open: 'sheet', rows: nextThirtyRows(proj) }], nextThirtyCounts(proj, firstTee), who));
  }

  return { range, before: periods[last - 1], blocks, review: reviewOf(latest) };
}

/**
 * The next 30 days against the last 30, as rows of two values (the last 30 days, then what is expected). One list for
 * the Overview's block and the Tee sheet tab's "Next 30 days" section (#781), so the two cannot disagree.
 */
export function nextThirtyRows(proj: Projections): RawRow[] {
  // Behind needs a usual pace to be behind: with no history yet there is no number, not 0.
  const behind = proj.week.some(d => d.usualByNow != null) ? proj.week.filter(d => d.status === 'behind').length : null;
  // The revenue estimate is built on the last 30 days' ledger money: with none, there is no estimate either.
  const lastRevenue = ledger(proj.last.revenueCents);
  const pair = (next: number | null, before: number | null): (number | null)[] => [before, next];
  return [
    { key: 'rounds', label: 'Rounds', unit: 'count', good: 'up', noTrend: true, values: pair(proj.next.players, proj.last.players) },
    { key: 'revenue', label: 'Revenue', unit: 'cents', good: 'up', money: true, noTrend: true, values: pair(lastRevenue == null ? null : proj.next.revenueCents, lastRevenue) },
    { key: 'fill', label: 'Tee sheet filled', unit: 'pct', good: 'up', noTrend: true, values: pair(proj.next.fillPct, proj.last.fillPct) },
    { key: 'booked', label: 'Players booked so far', unit: 'count', good: 'up', noTrend: true, values: pair(proj.next.booked, proj.last.bookedByThen) },
    { key: 'behind', label: 'Days behind usual, next 7', unit: 'count', good: 'down', noTrend: true, values: pair(behind, null) },
    { key: 'closed', label: 'Days closed', unit: 'count', good: 'none', noTrend: true, values: pair(proj.next.closedDays, proj.last.closedDays) },
  ];
}
/** Nothing offered and nothing booked on either side: no next 30 days to show. */
export const nextThirtyShows = (proj: Projections) => proj.next.offered > 0 || proj.last.offered > 0 || proj.next.players > 0;
/** The first-tee-time rule holds here too: the last 30 days are a fair "before" only if the course was open for all of them. */
export const nextThirtyCounts = (proj: Projections, firstTee: string | null): [boolean, boolean] => [!!firstTee && proj.last.from >= firstTee, true];

/** The latest stored review's summary (its verdict), as the Reviews tab shows it. A body that can't be read is no review. */
function reviewOf(r: { month: string; body: string | null } | null): OverviewReview | null {
  if (!r?.body) return null;
  try {
    const b = JSON.parse(r.body) as Partial<ReviewBody>;
    const summary = typeof b.verdict === 'string' ? b.verdict.trim() : '';
    return summary ? { month: r.month, label: monthLabel(r.month), summary } : null;
  } catch { return null; }
}

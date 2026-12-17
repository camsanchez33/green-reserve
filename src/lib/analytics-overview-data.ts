// ANALYTICS-6 (Cam 2026-12-17; issue #780): the Overview tab's numbers. Read-only, one course, nothing moves.
// No figure is defined here: every row reads a number that already has a definition and already shows on its own tab —
// lib/analytics (computeAnalytics), lib/analytics-page (noShowReport, shopLedgerCents, stockValue, projections) and
// lib/shop-report (shopReport) — run once per period, so the Overview and the tab behind it cannot disagree. Money is
// the ledger's where the page already uses the ledger (shop revenue, fees recovered, the last 30 days' revenue); the
// "value" rows are what unsold or missed spots were priced at, as on the Tee sheet and No-shows tabs. A period with
// no ledger money has no value (null), never $0. What a login may see is decided in lib/analytics-overview
// (shapeOverview): this file only skips reads whose every row would be left out anyway.
import { prisma } from './prisma';
import { computeAnalytics, type Analytics } from './analytics';
import { noShowReport, shopLedgerCents, stockValue, projections, type NoShowReport } from './analytics-page';
import { shopReport, type ShopReport } from './shop-report';
import { monthLabel, type ReviewBody } from './monthly-review';
import { periodsOf, periodHasData, shapeOverview, type Overview, type OverviewReview, type Range, type RawBlock, type RawRow } from './analytics-overview';

type Period = { a: Analytics; ns: NoShowReport | null; shop: ShopReport | null; shopCents: number | null };
type Spec = Omit<RawRow, 'values'> & { of: (p: Period) => number | null };

const share = (n: number, d: number) => (d > 0 ? (n / d) * 100 : null);
/** The ledger's money, or no value when none moved. */
const ledger = (cents: number | null | undefined) => (cents ? cents : null);

const SHEET: Spec[] = [
  { key: 'fill', label: 'Tee sheet filled', unit: 'pct', good: 'up', of: p => p.a.utilization.fillPct },
  { key: 'unsold', label: 'Unsold player spots', unit: 'count', good: 'down', of: p => p.a.unfilled.openSpots },
  { key: 'unsold_value', label: 'Value of unsold spots', unit: 'cents', good: 'down', money: true, of: p => p.a.unfilled.lostCents },
  { key: 'sold_out', label: 'Tee times sold out', unit: 'count', good: 'up', of: p => p.a.utilization.soldOutTimes },
];
const BOOK: Spec[] = [
  { key: 'bookings', label: 'Bookings', unit: 'count', good: 'up', of: p => p.a.behavior.bookings },
  // The Bookings tab's own split: online against walked in and by phone.
  { key: 'online', label: 'Booked online', unit: 'pct', good: 'up', of: p => { const c = p.a.behavior.channel; return share(c.online ?? 0, (c.online ?? 0) + (c.walk_in ?? 0) + (c.phone ?? 0)); } },
  { key: 'group', label: 'Average group size', unit: 'dec1', good: 'up', of: p => p.a.behavior.avgGroupSize },
  { key: 'lead', label: 'Days booked ahead', unit: 'dec1', good: 'none', of: p => p.a.behavior.avgLeadDays },
  { key: 'twilight', label: 'Twilight spots sold', unit: 'pct', good: 'up', of: p => p.a.behavior.spotsSold.twilightPct },
];
const GOLFERS: Spec[] = [
  { key: 'golfers', label: 'Golfers who played', unit: 'count', good: 'up', of: p => p.a.customers.identified },
  { key: 'first', label: 'First-timers', unit: 'count', good: 'up', of: p => p.a.customers.newCustomers },
  { key: 'again', label: 'Played again from the period before', unit: 'pct', good: 'up', of: p => p.a.customers.retentionPct },
  { key: 'gap', label: 'Days between rounds', unit: 'count', good: 'down', of: p => p.a.customers.avgDaysBetweenVisits },
  { key: 'quiet', label: 'Regulars gone quiet', unit: 'count', good: 'down', of: p => p.a.customers.goneQuietCount },
];
const NOSHOW: Spec[] = [
  { key: 'rate', label: 'No-show rate', unit: 'pct1', good: 'down', of: p => (p.ns ? p.ns.totals.ratePct : p.a.noShows.ratePct) },
  { key: 'lost', label: 'Lost to no-shows', unit: 'cents', good: 'down', money: true, of: p => p.ns?.totals.lostValueCents ?? null },
  { key: 'fees', label: 'Fees recovered', unit: 'cents', good: 'up', money: true, of: p => p.ns?.totals.recoveredCents ?? null },
  { key: 'late', label: 'Lost to late cancels', unit: 'cents', good: 'down', money: true, of: p => p.ns?.totals.lateCancelLostValueCents ?? null },
  { key: 'short', label: 'Groups arriving short', unit: 'count', good: 'down', of: p => p.a.noShows.shortShows.groups },
  { key: 'refilled', label: 'Spots filled again', unit: 'count', good: 'up', of: p => (p.ns ? p.ns.refill.buckets.reduce((n, b) => n + b.refilledSpots, 0) : null) },
];
const SHOP: Spec[] = [
  { key: 'shop', label: 'Shop revenue', unit: 'cents', good: 'up', money: true, of: p => ledger(p.shopCents) },
  { key: 'transactions', label: 'Transactions', unit: 'count', good: 'up', of: p => p.shop?.totals.transactions ?? null },
  // The Pro shop tab's own sum: the ledger's shop revenue over the transactions.
  { key: 'avg', label: 'Average transaction', unit: 'cents2', good: 'up', money: true, of: p => { const c = ledger(p.shopCents), t = p.shop?.totals.transactions; return c != null && t ? c / t : null; } },
  { key: 'margin', label: 'Margin', unit: 'pct', good: 'up', money: true, owner: true, of: p => { const t = p.shop?.totals; return t?.costedSalesCents && t.marginCents != null ? (t.marginCents / t.costedSalesCents) * 100 : null; } },
];

/**
 * The Overview for these dates, already cut to what this login may see. `who.money` is money.payments; `who.cost` is
 * the owner (cost and margin). Returns null when the course is gone.
 */
export async function overviewData(courseId: string, range: Range, who: { money: boolean; cost: boolean }, now: Date = new Date()): Promise<Overview | null> {
  const [course, first, latest] = await Promise.all([
    prisma.course.findUnique({ where: { id: courseId }, select: { id: true } }),
    prisma.teeTime.findFirst({ where: { courseId }, orderBy: { date: 'asc' }, select: { date: true } }),
    // The same reviews the Reviews tab lists: written ones, never a failed draft.
    prisma.monthlyReview.findFirst({ where: { courseId, status: { in: ['written', 'thin'] }, body: { not: null } }, orderBy: { month: 'desc' }, select: { month: true, body: true } }),
  ]);
  if (!course) return null;
  const periods = periodsOf(range);
  const counts = periods.map(p => periodHasData(p, first?.date ?? null));

  // One run of each report per period that counts; a period before the first tee time is not read at all.
  const [loaded, stock, proj] = await Promise.all([
    Promise.all(periods.map(async (p, i): Promise<Period | null> => {
      if (!counts[i]) return null;
      const [a, ns, shop, shopCents] = await Promise.all([
        computeAnalytics(courseId, p, now),
        noShowReport(courseId, p, now),
        shopReport(courseId, p, { cost: who.cost }),
        who.money ? shopLedgerCents(courseId, p, now) : Promise.resolve(null),
      ]);
      return { a, ns, shop, shopCents };
    })),
    who.money ? stockValue(courseId, { cost: false }, now) : Promise.resolve(null),
    projections(courseId, now),
  ]);

  const rows = (specs: Spec[]): RawRow[] => specs.map(({ of, ...r }) => ({ ...r, values: loaded.map(p => (p ? of(p) : null)) }));
  const only = (v: number | null): (number | null)[] => periods.map((_, i) => (i === periods.length - 1 ? v : null));
  const pair = (next: number | null, last: number | null): (number | null)[] => periods.map((_, i) => (i === periods.length - 1 ? next : i === periods.length - 2 ? last : null));

  const raw: RawBlock[] = [
    { key: 'sheet', title: 'Tee sheet', open: 'sheet', rows: rows(SHEET) },
    { key: 'book', title: 'Bookings', open: 'book', rows: rows(BOOK) },
    { key: 'golfers', title: 'Golfers', open: 'golfers', rows: rows(GOLFERS) },
    { key: 'noshow', title: 'No-shows', open: 'noshow', rows: rows(NOSHOW) },
    { key: 'shop', title: 'Pro shop', open: 'shop', rows: [
      ...rows(SHOP),
      // What is on the shelf today and has not sold in 60 days (the Pro shop tab's figure): a snapshot, so there is
      // no period before to set it against and no trend. Nothing counted on the shelf: no row.
      ...(stock && stock.items > 0 ? [{ key: 'stale', label: `Stock not sold in ${stock.staleDays} days`, unit: 'cents' as const, good: 'down' as const, money: true, noTrend: true, values: only(stock.notSellingRetailCents) }] : []),
    ] },
  ];
  const blocks = shapeOverview(raw, counts, who);

  // The next 30 days against the last 30 (lib/analytics-page projections): from the course's today, not the dates picked.
  if (proj) {
    // Behind needs a usual pace to be behind: with no history yet there is no number, not 0.
    const behind = proj.week.some(d => d.usualByNow != null) ? proj.week.filter(d => d.status === 'behind').length : null;
    // The revenue estimate is built on the last 30 days' ledger money: with none, there is no estimate either.
    const lastRevenue = ledger(proj.last.revenueCents);
    const nextRows: RawRow[] = [
      { key: 'rounds', label: 'Rounds', unit: 'count', good: 'up', noTrend: true, values: pair(proj.next.players, proj.last.players) },
      { key: 'revenue', label: 'Revenue', unit: 'cents', good: 'up', money: true, noTrend: true, values: pair(lastRevenue == null ? null : proj.next.revenueCents, lastRevenue) },
      { key: 'fill', label: 'Tee sheet filled', unit: 'pct', good: 'up', noTrend: true, values: pair(proj.next.fillPct, proj.last.fillPct) },
      { key: 'booked', label: 'Players booked so far', unit: 'count', good: 'up', noTrend: true, values: pair(proj.next.booked, proj.last.bookedByThen) },
      { key: 'behind', label: 'Days behind usual, next 7', unit: 'count', good: 'down', noTrend: true, values: only(behind) },
      { key: 'closed', label: 'Days closed', unit: 'count', good: 'none', noTrend: true, values: pair(proj.next.closedDays, proj.last.closedDays) },
    ];
    // Nothing offered and nothing booked on either side: no next 30 days to show.
    if (proj.next.offered > 0 || proj.last.offered > 0 || proj.next.players > 0) {
      blocks.push(...shapeOverview([{ key: 'next', title: 'Next 30 days', open: 'sheet', rows: nextRows.map(r => ({ ...r, values: r.values.slice(-2) })) }], [true, true], who));
    }
  }

  return { range, before: periods[periods.length - 2], blocks, review: reviewOf(latest) };
}

/** The latest stored review's summary (its verdict), as the Reviews tab shows it. A body that can't be read is no review. */
function reviewOf(r: { month: string; body: string | null } | null): OverviewReview | null {
  if (!r?.body) return null;
  try {
    const b = JSON.parse(r.body) as Partial<ReviewBody>;
    const summary = typeof b.verdict === 'string' ? b.verdict.trim() : '';
    return summary ? { month: r.month, label: monthLabel(r.month), summary } : null;
  } catch { return null; }
}

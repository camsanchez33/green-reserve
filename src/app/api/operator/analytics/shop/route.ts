import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, requirePermission, can } from '@/lib/session';
import { todayIn, addDaysStr } from '@/lib/course-time';
import { shopReport } from '@/lib/shop-report';
import { previousRange } from '@/lib/analytics';
import { stockValue, shopLedgerCents, stockWithoutMoney, shopWithoutMoney } from '@/lib/analytics-page';
import { periodHasData } from '@/lib/analytics-overview';
import { shopDetail } from '@/lib/analytics-tabs';
import { rateLimit } from '@/lib/rate-limit';

// SHOP-4 (Cam 2026-10-30): Analytics → Pro shop. What sold, by item and category,
// gated like the rest of Analytics; cost and margin for the owner only. This course only.
// Cam 2026-12-18: dollar sales only with money.payments (this replaces SHOP-4's line sales for every analytics.view login).
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 400;
const ANALYTICS_CALLS_PER_HOUR = 600;

export async function GET(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'analytics.view'); if (denied) return denied; }
  // #781 (security review): the same per-login cap as the Overview route, set where normal use cannot reach it. The
  // page calls this once or twice per load and once per change of dates; 600 an hour is one call every six seconds.
  if (!(await rateLimit(`analytics-shop:${session.courseId}:${session.actorId}`, ANALYTICS_CALLS_PER_HOUR, 3600))) return NextResponse.json({ error: 'Too many refreshes this hour — try again in a few minutes.' }, { status: 429 });
  const course = await prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true } });
  const today = todayIn(course?.timezone);
  const sp = req.nextUrl.searchParams;
  const from = sp.get('from') ?? '', to = sp.get('to') ?? '';
  const range = DATE.test(from) && DATE.test(to) ? { from, to } : { from: addDaysStr(today, -29), to: today };
  if (range.from > range.to) return NextResponse.json({ error: 'The start date is after the end date.' }, { status: 400 });
  const span = (Date.parse(range.to) - Date.parse(range.from)) / 86400000 + 1;
  if (!Number.isFinite(span) || span > MAX_DAYS) return NextResponse.json({ error: `Pick a range of ${MAX_DAYS} days or fewer.` }, { status: 400 });
  // Analytics page (Cam 2026-11-17): what's on the shelf (cost for the owner only, as margin) and the shop's
  // revenue from the ledger — shop and food & beverage, the Revenue page's own split. Categories stay line-based.
  // #781: the period before counts by part 1's first-tee rule; its ledger shop money is read only when it does and
  // only for a login that sees money. The report for the period before was already run here (now with the owner's
  // cost, so margin has a period before): no further report.
  const money = can(session, 'money.payments');
  const [first, firstSale] = await Promise.all([
    prisma.teeTime.findFirst({ where: { courseId: session.courseId }, orderBy: { date: 'asc' }, select: { date: true } }),
    prisma.shopSale.findFirst({ where: { courseId: session.courseId, status: { in: ['paid_cash', 'paid_card', 'paid_account'] }, paidAt: { not: null } }, orderBy: { paidAt: 'asc' }, select: { paidAt: true } }),
  ]);
  // The dates picked always show here: the shop sells with or without a tee sheet, so dates before the first tee
  // time (or a course with none yet) still show what sold, as this tab always has. The period before counts by
  // part 1's rule from the day the shop or the tee sheet began, whichever came first: a shop older than the tee
  // sheet keeps its comparison.
  const firstSaleDate = firstSale?.paidAt ? todayIn(course?.timezone, firstSale.paidAt) : null;
  const prev = previousRange(range), firstTee = first?.date ?? null;
  const began = firstTee && firstSaleDate ? (firstSaleDate < firstTee ? firstSaleDate : firstTee) : firstTee ?? firstSaleDate;
  const counts: [boolean, boolean] = [periodHasData(prev, began, false), true];
  const [r, before, stock, ledgerSalesCents, ledgerBeforeCents] = await Promise.all([
    shopReport(session.courseId, range, { cost: !session.isStaff }),
    shopReport(session.courseId, prev, { cost: !session.isStaff }),
    stockValue(session.courseId, { cost: !session.isStaff }),
    shopLedgerCents(session.courseId, range),
    money && counts[0] ? shopLedgerCents(session.courseId, prev) : Promise.resolve(null),
  ]);
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // "On the month before": each category's sales over the same length of time just before.
  const was = new Map((before?.categories ?? []).map(c => [c.category, c.salesCents]));
  const categories = r.categories.map(c => ({ ...c, beforeSalesCents: was.get(c.category) ?? 0 }));
  // The ledger's shop money and the value of the stock (at shelf price, and at cost) only with money.payments (the
  // Revenue page's gate; the tab hides both too); the line-based report keeps its counts and loses its dollars the same way (below).
  // The key numbers and detail tables (lib/analytics-tabs): money rows only with money.payments, margin the owner's.
  // ledgerBeforeCents (money only) is for "Shop sales per round", which the page sets against its rounds played.
  const detail = shopDetail(r, counts[0] ? before : null, [ledgerBeforeCents, money ? ledgerSalesCents : null], counts, { money, cost: !session.isStaff });
  // Cam 2026-12-18: no dollar sales without money.payments. The report's own lines (items, categories, totals) lose
  // every cents field on the way out, here on the server; what sold and how many stay.
  // Without money.payments nothing leaves in dollar-sales order either: items and categories by how many sold.
  const byQty = <T extends { qty: number }>(xs: T[]) => [...xs].sort((a, b) => b.qty - a.qty);
  const report = money ? { ...r, categories } : { ...r, items: byQty(r.items), categories: byQty(categories) };
  return NextResponse.json({ ...(money ? report : shopWithoutMoney(report)), stock: money ? stock : stockWithoutMoney(stock), ...(money ? { ledgerSalesCents } : {}), ...(money && ledgerBeforeCents != null ? { ledgerBeforeCents } : {}), ...detail }, { headers: { 'Cache-Control': 'no-store' } });
}

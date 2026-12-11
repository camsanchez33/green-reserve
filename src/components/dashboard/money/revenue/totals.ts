// REVENUE-1: the Revenue page's totals as pure functions, so one test can hold the places that show a total for the
// same dates to ONE number (scripts/revenue-page-test.ts). With Build's sales.all — the ledger by payment day, the
// course's part, GreenReserve's fee out, dues in — the chart's headline, What was sold and How it was paid are all
// grossCents. Before it is sent, the older fields stand in.
// HOLDS-NOT-REVENUE (Cam 2026-12-08, "Not revenue until kept"; "Rename to Money in"): the Ledger tab is money that
// actually moved and still matches Stripe, so its first line is "Money in", not "Revenue": Money in = Revenue's
// grossCents + cancellation holds taken in the dates − holds kept that Revenue counts in the dates (kept on a later
// day than taken, or taken before the dates). Holds taken and given back are their own muted line, so the Ledger's
// Refunds never count a hold given back; Card and Cash still add up to Money in. heldLine says where held money went.
import type { Sales, RevenueLedgerDay, Held } from './data';

export type Row = { key: string; label: string; note?: string; cents: number };

const segRows = (g: { teeCents: number; cartCents: number; shopCents: number; eventCents: number; fnbCents?: number; rangeCents?: number; duesCents?: number; passesCents?: number; otherCents?: number }): Row[] => [
  { key: 'tee', label: 'Tee times', note: 'green fees', cents: g.teeCents },
  { key: 'cart', label: 'Carts', cents: g.cartCents },
  { key: 'shop', label: 'Pro shop', cents: g.shopCents },
  { key: 'event', label: 'Events', cents: g.eventCents },
  ...(g.fnbCents !== undefined ? [{ key: 'fnb', label: 'Food & beverage', cents: g.fnbCents }] : []),
  // RANGE-1 (Cam 2026-11-17): every bucket sold, online with a round or at the register — only when there are some.
  ...(g.rangeCents ? [{ key: 'range', label: 'Range', cents: g.rangeCents }] : []),
  // Only when there are some: the mockup draws neither row.
  ...(g.duesCents ? [{ key: 'dues', label: 'Memberships', cents: g.duesCents }] : []),
  ...(g.passesCents ? [{ key: 'passes', label: 'Season passes', cents: g.passesCents }] : []),
  ...(g.otherCents ? [{ key: 'other', label: 'Other', cents: g.otherCents }] : []),
];

/** What was sold: sales.all's segments, else Build's tee-day segments, else Money's summary. */
export function soldRows(s: Sales): Row[] {
  if (s.all) return segRows(s.all.segments);
  if (s.segments) return segRows(s.segments);
  const sm = s.summary;
  return segRows({ teeCents: sm.greenCents + sm.lateFeesKeptCents, cartCents: sm.cartCents, shopCents: sm.rangeCents + sm.shopOnRoundsCents + sm.walkUpCents, eventCents: sm.eventCents ?? 0 });
}
export const soldTotal = (s: Sales) => s.all ? s.all.grossCents : s.segments ? s.segments.totalCents : soldRows(s).reduce((n, r) => n + r.cents, 0);

/** How it was paid, on the same basis as What was sold when sales.all is sent. */
/** CASH-OFF-WORDS (Cam 2026-12-11): `takesCash` false leaves the Cash row out unless real cash moved. */
export function paidRows(s: Sales, takesCash = true): { rows: Row[]; total: number } {
  const q = s.all ? s.all.paid : s.howPaid;
  if (q) {
    const rows: Row[] = [{ key: 'online', label: 'Card online', cents: q.onlineCents }, { key: 'reader', label: 'Card at the counter', note: 'card reader', cents: q.readerCents }, ...(takesCash || q.cashCents ? [{ key: 'cash', label: 'Cash', cents: q.cashCents }] : []),
      ...(q.otherCents ? [{ key: 'other', label: 'Check or other', cents: q.otherCents }] : [])];
    return { rows, total: s.all ? s.all.grossCents : s.howPaid!.totalCents };
  }
  const p = s.paid;
  const rows: Row[] = [{ key: 'card', label: 'Card', cents: p.cardCents }, { key: 'counter', label: 'At the counter', cents: p.counterCents }, ...(p.accountCents ? [{ key: 'account', label: 'On accounts', cents: p.accountCents }] : [])];
  return { rows, total: rows.reduce((n, r) => n + r.cents, 0) };
}

// The Ledger, on the same basis (Build 2026-11-15): Money in takes out GreenReserve's fees on money IN, and a fee given
// back on a refund comes off Refunds. Net is the same either way. Before Build sends the split, platformCents.
// HOLDS-NOT-REVENUE: a hold given back is not a refund — it is its own line (holdsBack), and Net money in is
// Money in − Refunds − holds given back (= the day's net, unchanged).
export const dayCard = (d: RevenueLedgerDay) => d.cardInCents + d.otherInCents - (d.feesInCents ?? d.platformCents);
export const dayHoldsIn = (d: RevenueLedgerDay) => d.holdInCents ?? 0;
export const dayHoldsBack = (d: RevenueLedgerDay) => d.holdOutCents ?? 0;
export const dayRefunds = (d: RevenueLedgerDay) => d.outCents - (d.feesBackCents ?? 0) - dayHoldsBack(d);
export const dayNet = (d: RevenueLedgerDay) => d.netCents - d.platformCents;
export function ledgerTotals(days: RevenueLedgerDay[]) {
  const sum = (f: (d: RevenueLedgerDay) => number) => days.reduce((n, d) => n + f(d), 0);
  const t = { card: sum(dayCard), cash: sum(d => d.cashInCents), refunds: sum(dayRefunds), holdsIn: sum(dayHoldsIn), holdsBack: sum(dayHoldsBack), net: sum(dayNet), gr: sum(d => d.platformCents) };
  return { ...t, moneyIn: t.card + t.cash };
}
/** The Ledger's muted Holds line: definition behind it. */
export const HOLDS_LINE_DEF = 'Cancellation holds are in Money in the day they are taken and come off here the day they are given back. They are not revenue until you keep one on a late cancel or a no-show.';

/**
 * HOLDS-NOT-REVENUE (Cam 2026-12-08, "Not revenue until kept"): the one muted line under a Revenue figure that says
 * what holds were charged in its dates and where they went, so the money left out of Revenue never silently
 * disappears. Null when there were none. `money` formats cents (the page's usd2).
 */
export const HELD_DEF = 'A cancellation hold is not revenue until you keep it on a late cancel or a no-show. It then counts on the day it was kept.';
export function heldLine(h: Held | undefined | null, money: (c: number) => string): string | null {
  if (!h || h.takenCents <= 0) return null;
  const parts: string[] = [];
  if (h.heldCents > 0) parts.push(`${money(h.heldCents)} held, given back at check-in`);
  if (h.givenBackCents > 0) parts.push(`${money(h.givenBackCents)} held and given back`);
  if (h.keptCents > 0) parts.push(`${money(h.keptCents)} in holds kept`);
  return parts.join(' · ') || null;
}

'use client';
// ANALYTICS-5 (Cam 2026-11-17, approved mockup): Analytics → Pro shop. Transactions and items kept apart; shop revenue
// is the ledger's (the report's ledgerSalesCents, Build; money.payments only); what sold by category and item
// comes from the shop report (SHOP-4, lib/shop-report.ts), with cost and margin for the owner only.
// ANALYTICS-6 part 2 (Cam 2026-12-17, issue #781): the key numbers with their change on the period before, then
// Details. The route sends the key numbers and the tables already cut to this login (lib/analytics-tabs: money rows
// only with money.payments, margin the owner's). Stock is what is on the shelf today, so it has no period before.
// Cam 2026-12-18: no dollar sales without money.payments (By category counts items, Best sellers has no Sales column,
// the route sends no cents field), which replaces SHOP-4's rule that line sales went to every login with analytics.view.
import { useCallback, useEffect, useState } from 'react';
import { LoadError } from '@/components/dashboard/LoadError';
import { dfetch } from '@/lib/dashboard-fetch';
import { shopPerRoundRow, type TabDetail, type Two } from '@/lib/analytics-tabs';
import { Block, Figures, Note, Table } from './parts';
import { CompareTable, TabView, type SectionSpec } from './details';
import { TabSummary } from './TabSummary';
import { type Range, type Shop, dayShort, num, usd } from './data';

const section = (T: TabDetail, key: string, title: string): SectionSpec | null => (T.tables[key] ? { key, title, answer: T.tables[key].answer, body: <CompareTable t={T.tables[key]} label={title} /> } : null);

/** `rounds`: the page's rounds played for the period before and these dates, for "Shop sales per round". */
export function ShopTab({ range, money, rounds, onLoad }: { range: Range; money: boolean; rounds: Two; onLoad?: (r: Shop | null) => void }) {
  const [r, setR] = useState<Shop | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const res = await dfetch<Shop>(`/api/operator/analytics/shop?from=${range.from}&to=${range.to}`);
    if (res.ok) { setR(res.data); onLoad?.(res.data); } else { setError(res.error); onLoad?.(null); }
  }, [range.from, range.to, onLoad]);
  useEffect(() => { setR(null); load(); }, [load]);
  if (error) return <LoadError message={`Couldn’t load the pro shop — ${error}`} onRetry={load} />;
  if (!r) return <Note>Loading…</Note>;

  const T: TabDetail = { keys: r.keys ?? [], tables: r.tables ?? {} };
  // Shop sales per round: the ledger's shop revenue, which the route sends only with money.payments (and for the
  // period before only when that period counts), over the page's rounds played. No shop money sent, no row.
  const perRound = money ? shopPerRoundRow([r.ledgerBeforeCents ?? null, r.ledgerSalesCents ?? null], rounds) : null;
  const S = r.stock;
  const nothing = 'Nothing sold in these dates.', none = <Note>{nothing}</Note>;
  return (
    <TabView keys={[...T.keys, perRound]} empty={nothing} changes={Object.keys(T.tables).length > 0} lead={T.tables.category || T.tables.best ? null : none} summary={<TabSummary tab="shop" range={range} />} sections={[
      section(T, 'category', 'By category'),
      section(T, 'rounds', 'Shop sales against rounds'),
      section(T, 'best', 'Best sellers'),
      S && S.units > 0 && { key: 'stock', title: 'Stock on hand', answer: money && S.retailValueCents != null ? `${usd(S.retailValueCents)} in stock. ${usd(S.notSellingRetailCents)} has not sold in ${S.staleDays} days.` : `${num(S.units)} in stock.`, body: <>
        <Figures items={[
          { label: 'Units in stock', value: num(S.units) },
          money && S.retailValueCents != null && { label: 'Stock value, at shelf price', value: usd(S.retailValueCents) },
          money && !!S.costValueCents && { label: 'Stock value, at cost', value: usd(S.costValueCents) },
          money && S.notSellingRetailCents != null && { label: `Not sold in ${S.staleDays} days`, value: usd(S.notSellingRetailCents) },
        ]} />
        <Block title="Not selling">
          <Table label={`Items that haven't sold in over ${S.staleDays} days`} empty={`Everything in stock sold in the last ${S.staleDays} days.`} head={['Item', 'In stock', ...(money ? ['Stock value'] : []), 'Last sold']}
            rows={S.notSelling.map(x => [x.name, num(x.inStock), ...(money ? [usd(x.retailValueCents)] : []), x.lastSoldAt ? dayShort(x.lastSoldAt) : 'Never'])} />
          {money && S.notSellingRetailCents > 0 && <Note>{usd(S.notSellingRetailCents)} of stock, at shelf price, has not sold in over {S.staleDays} days.</Note>}
        </Block>
      </> },
    ]} />
  );
}

/** `money`: the login sees money.payments. Without it the route sends no dollar sales (Cam 2026-12-18), so the download has no Sales, Cost or Margin column. */
export function shopCsv(r: Shop, money: boolean): (string | number | null)[][] {
  const cost = money && r.cost;
  return [['Item', 'Category', 'Sold', ...(money ? ['Sales'] : []), ...(cost ? ['Cost', 'Margin'] : [])],
    ...r.items.map(i => [i.name, i.category, i.qty, ...(money ? [i.salesCents == null ? null : i.salesCents / 100] : []), ...(cost ? [i.costCents == null ? null : i.costCents / 100, i.marginCents == null ? null : i.marginCents / 100] : [])])];
}

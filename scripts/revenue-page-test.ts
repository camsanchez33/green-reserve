// REVENUE-1 (coordinator 2026-11-15, from the approved mockup): ONE total for the same dates everywhere on the Revenue
// page — the chart's headline, What was sold and How it was paid. With Build's sales.all (one basis: the ledger by
// payment day, the course's part) the page must show grossCents in all three. The Ledger tab is money that moved
// (Cam 2026-12-08, "Rename to Money in"): its Money in = grossCents + cancellation holds taken in the dates (- holds
// kept that Revenue counts in the dates), its Refunds = all.refundsCents (a hold given back is its own line), and
// Net money in = Money in - Refunds - holds given back. Pure; run: npx tsx scripts/revenue-page-test.ts
import { readFileSync } from 'fs';
import { soldRows, soldTotal, paidRows, ledgerTotals, heldLine, HELD_DEF, HOLDS_LINE_DEF } from '../src/components/dashboard/money/revenue/totals';
import type { Sales, RevenueLedgerDay } from '../src/components/dashboard/money/revenue/data';

let failed = 0;
const ok = (label: string, cond: boolean, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${cond ? '' : ' — ' + detail}`); if (!cond) failed++; };
const sum = (xs: { cents: number }[]) => xs.reduce((n, x) => n + x.cents, 0);

// One seeded range: two days. Day 1: a $100 round by card (GreenReserve's $3 fee on top: 10,300 in, 300 fee) and $50 cash
// in the shop. Day 2: a $40 card F&B sale, a $20 refund on the round with its $1 fee given back (2,100 out).
const base = { range: { from: '2026-11-01', to: '2026-11-02' }, today: '2026-11-02', lastWeek: '2026-10-26', clock: '12:00', bucket: 'day' as const,
  series: [], byDow: [], byHour: [], collectedCents: 0, beforeCollectedCents: 0,
  summary: { greenCents: 0, cartCents: 0, rangeCents: 0, lateFeesKeptCents: 0, shopOnRoundsCents: 0, walkUpCents: 0, walkUpSales: 0, greenReserveFeesCents: 0 },
  paid: { cardCents: 0, counterCents: 0, outstandingCents: 0, outstandingGroups: 0 },
  todayByHour: [], lastWeekByHour: [], todayCollectedCents: 0, lastWeekCollectedCents: 0, drawer: null };
const gross = 10_000 + 5_000 + 4_000;
const sales: Sales = { ...base,
  all: { bucket: 'day', grossCents: gross, refundsCents: 2_000, netCents: gross - 2_000, beforeGrossCents: 15_000,
    segments: { teeCents: 10_000, cartCents: 0, shopCents: 5_000, fnbCents: 4_000, eventCents: 0, duesCents: 0, otherCents: 0 },
    paid: { onlineCents: 14_000, readerCents: 0, cashCents: 5_000, otherCents: 0 },
    series: [{ key: '2026-11-01', cents: 15_000 }, { key: '2026-11-02', cents: 4_000 }], byDow: [], byHour: [] } };
const day = (d: Partial<RevenueLedgerDay> & { day: string }): RevenueLedgerDay => ({ cardInCents: 0, cashInCents: 0, otherInCents: 0, outCents: 0, netCents: 0, platformCents: 0, courseCardNetCents: 0, stripeNetCents: null, stripeFeeCents: null, match: 'unknown', moves: 0, ...d }) as RevenueLedgerDay; // a day without the fee split (older data) is still tested below
const days = [
  day({ day: '2026-11-02', cardInCents: 4_000, outCents: 2_100, netCents: 1_900, platformCents: -100, feesInCents: 0, feesBackCents: 100 }),
  day({ day: '2026-11-01', cardInCents: 10_300, cashInCents: 5_000, netCents: 15_300, platformCents: 300, feesInCents: 300, feesBackCents: 0 }),
];

const sold = soldRows(sales), paid = paidRows(sales), L = ledgerTotals(days);
ok('What was sold rows add up to its total', sum(sold) === soldTotal(sales), `${sum(sold)} vs ${soldTotal(sales)}`);
ok('How it was paid rows add up to its total', sum(paid.rows) === paid.total, `${sum(paid.rows)} vs ${paid.total}`);
ok('the headline, What was sold and How it was paid are one number (grossCents)', soldTotal(sales) === gross && paid.total === gross);
ok('with no holds, the Ledger\'s Money in is the same number', L.moneyIn === gross && L.holdsIn === 0 && L.holdsBack === 0, `${L.moneyIn} vs ${gross}`);
ok('the Ledger\'s Refunds match all.refundsCents (the fee given back is not a course refund)', L.refunds === sales.all!.refundsCents, `${L.refunds}`);
ok('the Ledger\'s Net money in = Money in − Refunds = all.netCents', L.net === L.moneyIn - L.refunds && L.net === sales.all!.netCents, `${L.net}`);
ok('the chart\'s series is the same money in', sum(sales.all!.series) === gross);
ok('season passes count in the total and show only when there are some', (() => { const s2 = { ...sales, all: { ...sales.all!, grossCents: gross + 700, segments: { ...sales.all!.segments, passesCents: 700 } } }; return soldRows(s2).some(r => r.key === 'passes' && r.label === 'Season passes') && soldRows(s2).reduce((n, r) => n + r.cents, 0) === soldTotal(s2) && !soldRows(sales).some(r => r.key === 'passes'); })());
ok('memberships show as a row only when there are some', !sold.some(r => r.key === 'dues') && soldRows({ ...sales, all: { ...sales.all!, segments: { ...sales.all!.segments, duesCents: 500 } } }).some(r => r.key === 'dues'));
// Before Build's fee split arrives, the Ledger falls back to platformCents (right whenever no fee was given back).
const old = ledgerTotals([day({ day: '2026-11-01', cardInCents: 10_300, cashInCents: 5_000, netCents: 15_300, platformCents: 300 })]);
ok('without the fee split, Money in takes out platformCents', old.moneyIn === 15_000, `${old.moneyIn}`);

// HOLDS-NOT-REVENUE (Cam 2026-12-08, "Not revenue until kept"; "Rename to Money in"): Build's case — a $140 round and a
// $10 hold charged today for tomorrow. Revenue is $140 everywhere on the page; the Ledger's Money in is the $150 that
// moved, and the gap is exactly the holds taken in the dates. Tomorrow the hold is given back at check-in: on the
// Ledger it is its own muted line, never a refund, and Card / Cash still add up to Money in.
{
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  const held = { takenCents: 1000, heldCents: 1000, givenBackCents: 0, keptCents: 0 };
  const h: Sales = { ...base, all: { bucket: 'day', grossCents: 14_000, refundsCents: 0, netCents: 14_000, beforeGrossCents: 0,
    segments: { teeCents: 14_000, cartCents: 0, shopCents: 0, fnbCents: 0, eventCents: 0, duesCents: 0, otherCents: 0 },
    paid: { onlineCents: 14_000, readerCents: 0, cashCents: 0, otherCents: 0 }, series: [{ key: '2026-11-02', cents: 14_000 }], byDow: [], byHour: [], held } };
  const HL = ledgerTotals([day({ day: '2026-11-02', cardInCents: 15_000, netCents: 15_000, platformCents: 0, feesInCents: 0, feesBackCents: 0, holdInCents: 1_000, holdOutCents: 0 })]);
  ok('holds: the headline, What was sold and How it was paid are $140', soldTotal(h) === 14_000 && paidRows(h).total === 14_000);
  ok('…the Ledger\'s Money in = Revenue + holds taken in the dates ($150, what moved)', HL.moneyIn === soldTotal(h) + held.takenCents && HL.moneyIn === 15_000, JSON.stringify(HL));
  ok('…Card and Cash add up to Money in; the Holds line has the $10 taken', HL.card + HL.cash === HL.moneyIn && HL.holdsIn === 1_000 && HL.holdsBack === 0, JSON.stringify(HL));
  ok('…Refunds match all.refundsCents; Net money in = Money in − Refunds − holds given back', HL.refunds === h.all!.refundsCents && HL.net === HL.moneyIn - HL.refunds - HL.holdsBack, JSON.stringify(HL));
  // The next day: a $140 round paid and the $10 hold given back at check-in (1,000 out on the day, no fee on it).
  const held2 = { takenCents: 0, heldCents: 0, givenBackCents: 0, keptCents: 0 };
  const next: Sales = { ...h, all: { ...h.all!, held: held2 } };
  const NL = ledgerTotals([day({ day: '2026-11-03', cardInCents: 14_000, outCents: 1_000, netCents: 13_000, platformCents: 0, feesInCents: 0, feesBackCents: 0, holdInCents: 0, holdOutCents: 1_000 })]);
  ok('…a hold given back is not a Ledger refund: Refunds $0 = all.refundsCents, Holds given back $10', NL.refunds === 0 && NL.refunds === next.all!.refundsCents && NL.holdsBack === 1_000, JSON.stringify(NL));
  ok('…Money in = Revenue (nothing taken that day); Net money in = Money in − holds given back, the day\'s net', NL.moneyIn === soldTotal(next) + held2.takenCents && NL.net === NL.moneyIn - NL.refunds - NL.holdsBack && NL.net === 13_000, JSON.stringify(NL));
  // A refund and a hold given back on one day, with GreenReserve's fee given back on the refund: each on its own line.
  const ML = ledgerTotals([day({ day: '2026-11-04', cardInCents: 10_300, outCents: 3_100, netCents: 7_200, platformCents: 200, feesInCents: 300, feesBackCents: 100, holdInCents: 0, holdOutCents: 1_000 })]);
  ok('…a refund beside a hold given back: Refunds is the refund alone, and the three lines still make the net', ML.refunds === 2_000 && ML.holdsBack === 1_000 && ML.net === ML.moneyIn - ML.refunds - ML.holdsBack, JSON.stringify(ML));
  ok('…the held line', heldLine(held, money) === '$10.00 held, given back at check-in', String(heldLine(held, money)));
  ok('…given back and kept parts, and nothing when there were none', heldLine({ takenCents: 2000, heldCents: 0, givenBackCents: 1000, keptCents: 1000 }, money) === '$10.00 held and given back · $10.00 in holds kept'
    && heldLine(undefined, money) === null && heldLine({ takenCents: 0, heldCents: 0, givenBackCents: 0, keptCents: 0 }, money) === null);
  ok('…its definition says not revenue until kept', /not revenue until you keep it/.test(HELD_DEF) && /not revenue until you keep one/.test(HOLDS_LINE_DEF));
}

// Cam 2026-12-08, "Rename to Money in": the Ledger tab says Money in / Net money in, never Revenue or Net revenue.
{
  const tab = readFileSync('src/components/dashboard/money/revenue/LedgerTab.tsx', 'utf8').split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  ok('Ledger tab: "Money in" and "Net money in", no "Revenue" or "Net revenue" label', tab.includes('label="Money in"') && tab.includes('label="Net money in"') && !/label="(Net )?[Rr]evenue/.test(tab) && !tab.includes("'Net revenue'") && !tab.includes('Net revenue {'));
  ok('…its Holds line is muted and only when there were holds', tab.includes('{holds && <Kv muted '));
}

if (failed) { console.error(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');

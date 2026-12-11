// CASH-OFF-WORDS (Cam 2026-12-11, "if they dont take cash there should be no wording about taking cash").
// 1. Revenue's "How it was paid" leaves Cash out for a course that doesn't take cash unless real cash moved.
// 2. Every dashboard place that offers cash is gated on the course's takesCash (a source check, so a later edit that
//    drops a gate fails here).
// Run: npx tsx scripts/cash-off-words-test.ts
import { readFileSync } from 'fs';
import { paidRows } from '../src/components/dashboard/money/revenue/totals';
import type { Sales } from '../src/components/dashboard/money/revenue/data';
import { greetingFor, chipsFor, readsLine, readsFor, accessFacts } from '../src/lib/birdie/access';

let failed = 0;
const ok = (c: boolean, m: string) => { if (!c) { failed++; console.error('FAIL', m); } else console.log('ok  ', m); };

const sales = (cashCents: number) => ({ howPaid: { onlineCents: 1000, readerCents: 500, cashCents, otherCents: 0, totalCents: 1500 + cashCents } }) as unknown as Sales;
const labels = (s: Sales, on?: boolean) => paidRows(s, on).rows.map(r => r.label);
ok(labels(sales(0)).includes('Cash'), 'cash on: Cash row shown even at $0');
ok(!labels(sales(0), false).includes('Cash'), 'cash off, no cash moved: no Cash row');
ok(labels(sales(700), false).includes('Cash'), 'cash off, past cash moved: Cash row kept (real money)');

const src = (p: string) => readFileSync(p, 'utf8');
const gates: [string, RegExp, string][] = [
  ['src/app/api/operator/my-courses/route.ts', /takesCash: await courseTakesCash\(c\.courseId\)/, 'counter session gets the course takesCash'],
  ['src/app/api/operator/my-courses/route.ts', /takesCash: await courseTakesCash\(staff\.courseId\)/, 'staff login gets the course takesCash'],
  ['src/app/api/operator/my-courses/route.ts', /takesCash: resolved \? await courseTakesCash\(resolved\.courseId\) : false/, 'owner gets the course takesCash'],
  ['src/lib/use-dashboard-access.ts', /takesCash: !!raw && raw\.takesCash/, 'access.takesCash false until loaded'],
  ['src/app/dashboard/page.tsx', /const cashOk = access\.takesCash && /, 'tee sheet: Cash tile'],
  ['src/app/dashboard/page.tsx', /const canCash = access\.takesCash && /, 'add walk-in: "Paying cash now"'],
  ['src/app/dashboard/page.tsx', /takesCash \? 'try another card, or take cash\.'/, 'card decline note'],
  ['src/app/dashboard/shop/page.tsx', /Send it again from Sales\$\{cashOn \?/, 'register: pay link send error'],
  ['src/app/dashboard/shop/page.tsx', /cashOn \? 'cash or on account only'/, 'register: no-tax note'],
  ['src/app/dashboard/shop/page.tsx', /!\(s\.status === 'paid_cash' && takesCash === false\)/, 'sales: no cash refund'],
  ['src/components/dashboard/MemberJoin.tsx', /cashOk\(m\) && takesCash &&/, 'new members: Paid in cash'],
  ['src/components/dashboard/members/MemberCard.tsx', /\{takesCash && <button[^\n]*onClick=\{paidCash\}/, 'member card: Paid in cash'],
  ['src/components/dashboard/members/MemberCard.tsx', /\{takesCash && <option value="cash">/, 'member card: Cash method'],
  ['src/components/dashboard/MemberAccount.tsx', /\{takesCash && <button onClick=\{\(\) => act\(st\.id, 'mark_paid', 'cash'\)\}/, 'statements: Paid cash'],
  ['src/components/dashboard/members/DuesPay.tsx', /takesCash \? ' Take cash for now\.'/, 'dues: no "Take cash for now"'],
  ['src/components/dashboard/events/EventMoney.tsx', /HOW\.filter\(\(\[k\]\) => k !== 'cash'\)/, 'event money: no Cash choice'],
  ['src/components/dashboard/events/EventPlayers.tsx', /\{takesCash && <option value="cash">/, 'event players: no Cash option'],
  ['src/components/dashboard/team/CounterPopups.tsx', /\{!courseCashOff && <label/, 'add counter: no Takes cash box'],
  ['src/components/dashboard/team/CountersCard.tsx', /c\.takesCash && !courseCashOff \? 'Cash and card'/, 'counters list: Card only'],
  ['src/components/dashboard/money/revenue/LedgerTab.tsx', /showCash = takesCash \|\|/, 'ledger: Cash column'],
  ['src/components/dashboard/analytics/Tabs.tsx', /\(takesCash \|\| P\.cashCents !== 0\)/, 'analytics: Card or cash'],
  ['src/components/OperatorSidebar.tsx', /counter\.takesCash && access\.takesCash/, 'rail: Close out'],
  ['src/lib/caddie-tools.ts', /courseTakesCash\(ctx\.courseId\)\) \? '' : `\$\{CASH_OFF_ASSISTANT_NOTE\}/, 'Caddie help: cash-off note'],
  ['src/app/api/birdie/chat/route.ts', /CASH_OFF_ASSISTANT_NOTE/, 'assistant chat: cash-off note'],
];
for (const [f, re, what] of gates) ok(re.test(src(f)), `${what} (${f})`);
for (const f of ['src/components/dashboard/RegisterClose.tsx', 'src/components/dashboard/counter/CounterCloseLock.tsx'])
  ok(!/doesn(’|&apos;)t take cash/.test(src(f)), `no "doesn't take cash" wording (${f})`);

// The assistant widget's greeting, chips, header line and facts: no drawer at a course that doesn't take cash.
const all = () => true;
const offText = [greetingFor(all, false), ...chipsFor(all, false), readsLine(all, 'Pine', false), ...readsFor(all, false).map(r => r.label), accessFacts(all, false, false)].join(' | ');
ok(!/cash|drawer/i.test(offText), 'assistant widget, cash off: no cash or drawer wording');
const onText = [greetingFor(all), ...chipsFor(all), readsLine(all, 'Pine')].join(' | ');
ok(/cash drawer/.test(onText), 'assistant widget, cash on: the drawer is still offered');

// Review BLOCK (2026-12-11): a hook after UnpaidMembers' early return throws when the unpaid list empties.
{ const mj = src('src/components/dashboard/MemberJoin.tsx'); const i = mj.indexOf('export function UnpaidMembers');
  ok(mj.indexOf('useDashboardAccess()', i) < mj.indexOf('if (!rows.length) return null;', i), 'UnpaidMembers: the access hook runs before the early return'); }

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log('cash-off-words: all passed');

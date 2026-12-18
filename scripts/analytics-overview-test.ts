// ANALYTICS-6 (Cam 2026-12-17; issue #780): Analytics → Overview. Pins the pure parts (lib/analytics-overview): the
// periods, the change, the colour rule, when a trend may be drawn, which rows and blocks are left out, what a login
// without money.payments is sent; and source guards on the route, the data layer and the tab.
// Run: npx tsx scripts/analytics-overview-test.ts
import { readFileSync } from 'fs';
import { periodsOf, periodHasData, periodCounts, beforeCountsOf, shown, changeOf, changeText, valueText, toneOf, trendOf, shapeOverview, overviewCsv, avgTransactionCents, ledgerValue, type RawBlock } from '../src/lib/analytics-overview';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');

// ── The periods ──────────────────────────────────────────────────────────────
const ps = periodsOf({ from: '2026-11-17', to: '2026-12-16' });
ok('six equal-length periods, oldest first, ending with the dates picked', ps.length === 6 && JSON.stringify(ps[5]) === '{"from":"2026-11-17","to":"2026-12-16"}' && JSON.stringify(ps[4]) === '{"from":"2026-10-18","to":"2026-11-16"}' && JSON.stringify(ps[0]) === '{"from":"2026-06-20","to":"2026-07-19"}', ps);
ok('…a single day steps back a day at a time', periodsOf({ from: '2026-03-01', to: '2026-03-01' }).map(p => p.from).join() === '2026-02-24,2026-02-25,2026-02-26,2026-02-27,2026-02-28,2026-03-01');
ok('a period before the first tee time never counts', !periodHasData(ps[2], '2026-10-01', false) && !periodHasData(ps[5], null, true));
ok('an earlier period counts only when it lies entirely on or after the first tee date', !periodHasData(ps[3], '2026-10-01', false) && periodHasData(ps[4], '2026-10-18', false) && !periodHasData(ps[4], '2026-10-19', false));
ok('…the period picked still shows when the course opened part-way through it', periodHasData(ps[5], '2026-12-10', true) && !periodHasData(ps[5], '2026-12-17', true));
ok('which periods count: a course open since Oct 1 has this period and the one before', periodCounts(ps, '2026-10-01').join() === 'false,false,false,false,true,true' && periodCounts(ps, '2026-01-01').every(Boolean) && periodCounts(ps, null).every(c => !c));
{ const long = periodsOf({ from: '2026-09-01', to: '2026-12-02' }), edge = periodsOf({ from: '2026-09-01', to: '2026-12-01' });
  ok('dates longer than 92 days: this period and the one before only, so no trend', periodCounts(long, '2020-01-01').join() === 'false,false,false,false,true,true' && periodCounts(edge, '2020-01-01').every(Boolean), [long[5], edge[5]]); }

// "Played again from the period before" is measured against the period before its own: that one is judged by the
// first-tee rule alone, never by the cost rule that skips old periods on long dates.
{ const long = periodsOf({ from: '2026-09-01', to: '2026-12-02' }); // 93 days
  const c = periodCounts(long, '2020-01-01'), b = beforeCountsOf(long, '2020-01-01');
  ok('over 92 days: the period before is not read past two periods, yet "played again" keeps its value for both', c.join() === 'false,false,false,false,true,true' && b.every(Boolean), { c, b });
  ok('…and loses it only where its own earlier period starts before the first tee date', beforeCountsOf(long, long[4].from).join() === 'false,false,false,false,false,true' && beforeCountsOf(long, long[3].from).join() === 'false,false,false,false,true,true' && beforeCountsOf(long, null).every(x => !x));
  ok('…the same on short dates', beforeCountsOf(ps, '2026-10-01').join() === 'false,false,false,false,false,true' && beforeCountsOf(ps, '2026-01-01').every(Boolean)); }

// ── The change: the difference of the two numbers as shown ───────────────────
ok('a count', changeOf('count', 1086, 1006) === 80 && changeText('count', 80) === '+80' && changeText('count', -112) === '−112');
// Cam 2026-12-17: the difference of the two numbers as shown, so every row adds up (it was the rounded difference of the unrounded values).
ok('the change is the difference of the two numbers as shown: 52% against 55% reads −3 pts', changeOf('pct', 52.4, 54.6) === -3 && changeText('pct', changeOf('pct', 52.4, 54.6)) === '−3 pts' && changeOf('pct', 63.6, 60.4) === 4 && changeOf('pct', 63.4, 59.6) === 3
  && changeOf('pct1', 2.84, 2.46) === 0.3 && changeOf('dec1', 2.96, 2.74) === 0.3 && changeOf('cents', 6390049, 6920051) === -530100 && changeOf('cents2', 2561.4, 2429.6) === 131 && changeOf('count', 1086, 1006) === 80
  && toneOf({ unit: 'pct', good: 'up', now: 52.4, before: 54.6 }) === 'little' && toneOf({ unit: 'pct', good: 'up', now: 54.6, before: 55.4 }) === 'plain' && changeText('pct', 4) === '+4 pts' && changeText('pct', 1) === '+1 pt' && changeText('pct', -1) === '−1 pt');
ok('a rate to one decimal', changeOf('pct1', 2.8, 2.5) === 0.3 && changeOf('pct1', 3.3, 3.0) === 0.3 && changeText('pct1', 0.3) === '+0.3 pts' && valueText('pct1', 2.8) === '2.8%');
ok('dollars: whole dollars shown, the change in whole dollars', valueText('cents', 6390049) === '$63,900' && changeOf('cents', 6390049, 6920010) === -530000 && changeText('cents', -530000) === '−$5,300');
ok('dollars and cents', valueText('cents2', 2561) === '$25.61' && changeOf('cents2', 2561, 2430) === 131 && changeText('cents2', 131) === '+$1.31');
ok('one decimal', valueText('dec1', 2.94) === '2.9' && changeOf('dec1', 2.94, 2.71) === 0.2 && changeText('dec1', 0.2) === '+0.2');
ok('unchanged reads a bare 0 in every unit', (['count', 'pct', 'pct1', 'dec1', 'cents', 'cents2'] as const).every(u => changeText(u, 0) === '0'));
ok('nothing to compare with is no change, and a missing value is a dash, never 0', changeOf('count', 5, null) === null && changeOf('count', null, 5) === null && changeText('count', null) === '—' && valueText('cents', null) === '—' && valueText('count', 0) === '0');
ok('never −0', Object.is(shown('pct', -0.2), 0) && Object.is(changeOf('pct', 41.9, 42.1), 0) && Object.is(changeOf('cents', 100, 120), 0));

// ── The colour rule ──────────────────────────────────────────────────────────
const tone = (good: 'up' | 'down' | 'none', now: number | null, before: number | null, unit: 'count' | 'pct' | 'pct1' | 'cents' = 'count') => toneOf({ unit, good, now, before });
ok('better is green: up when up is good, down when down is good', tone('up', 110, 100) === 'better' && tone('down', 90, 100) === 'better');
ok('worse by under 10% of the period before is amber', tone('up', 91, 100) === 'little' && tone('down', 109, 100) === 'little' && tone('up', 38, 42, 'pct') === 'little');
ok('worse by 10% or more is red (10% exactly is red)', tone('up', 90, 100) === 'worse' && tone('down', 110, 100) === 'worse' && tone('down', 2.8, 2.5, 'pct1') === 'worse' && tone('down', 38, 29) === 'worse');
ok('…exactly 10% is red for a one-decimal percent too (3.0% to 3.3%), and just under is amber', tone('down', 3.3, 3.0, 'pct1') === 'worse' && tone('up', 2.7, 3.0, 'pct1') === 'worse' && tone('down', 3.2, 3.0, 'pct1') === 'little' && tone('down', 110000, 100000, 'cents') === 'worse');
ok('a move of under 1% of the period before is no real change, either way', tone('down', 3836, 3832) === 'plain' && tone('up', 3836, 3832) === 'plain' && tone('down', 20825200, 20877400, 'cents') === 'plain' && tone('up', 101, 100) === 'better' && tone('down', 101, 100) === 'little');
ok('worse from nothing is red, not amber', tone('down', 3, 0) === 'worse');
ok('unchanged is plain, and so is a change too small to show', tone('up', 100, 100) === 'plain' && tone('up', 41.9, 42.1, 'pct') === 'plain');
ok('a number with no good direction is plain', tone('none', 3.4, 3.1) === 'plain' && tone('none', 1, 9) === 'plain');
ok('nothing to compare with is plain', tone('up', 5, null) === 'plain' && tone('down', null, 5) === 'plain');

// ── The trend ────────────────────────────────────────────────────────────────
const T = [true, true, true, true, true, true];
ok('a trend needs three periods with data', trendOf([null, null, null, 1, 2, 3], T) !== null && trendOf([null, null, null, null, 2, 3], T) === null);
ok('a period that does not count is blanked and not counted', JSON.stringify(trendOf([0, 0, 0, 1, 2, 3], [false, false, false, true, true, true])) === '[null,null,null,1,2,3]' && trendOf([0, 0, 0, 0, 2, 3], [false, false, false, false, true, true]) === null);

// ── Rows and blocks left out; money and margin ───────────────────────────────
const raw: RawBlock[] = [
  { key: 'sheet', title: 'Tee sheet', open: 'sheet', rows: [
    { key: 'fill', label: 'Tee sheet filled', unit: 'pct', good: 'up', values: [50, 51, 52, 60, 62, 64] },
    { key: 'value', label: 'Value of unsold spots', unit: 'cents', good: 'down', money: true, values: [1, 2, 3, 4, 5, 6] },
    { key: 'twilight', label: 'Twilight spots sold', unit: 'pct', good: 'up', values: [null, null, null, null, null, null] },
  ] },
  { key: 'shop', title: 'Pro shop', open: 'shop', rows: [
    { key: 'shop', label: 'Shop revenue', unit: 'cents', good: 'up', money: true, values: [null, null, null, null, 500, null] },
    { key: 'margin', label: 'Margin', unit: 'pct', good: 'up', money: true, owner: true, values: [40, 40, 40, 40, 41, 42] },
    { key: 'stale', label: 'Stock not sold in 60 days', unit: 'cents', good: 'down', money: true, noTrend: true, values: [null, null, null, null, null, 900] },
  ] },
];
const owner = shapeOverview(raw, T, { money: true, cost: true });
ok('the owner gets every row that has a number', owner.map(b => b.rows.map(r => r.key).join()).join('|') === 'fill,value|shop,margin,stale', owner);
ok('a row with no number for this period or the one before is left out', !owner[0].rows.some(r => r.key === 'twilight'));
ok('a row with a number only for the period before stays, with no value for this period', owner[1].rows[0].now === null && owner[1].rows[0].before === 500 && owner[1].rows[0].trend === null);
ok('a snapshot has no trend and no period before', owner[1].rows[2].now === 900 && owner[1].rows[2].before === null && owner[1].rows[2].trend === null);
ok('the Next 30 days block obeys the first-tee-time rule: a last 30 days that does not count is blank, and so is the change', (() => {
  const next: RawBlock[] = [{ key: 'next', title: 'Next 30 days', open: 'sheet', rows: [{ key: 'rounds', label: 'Rounds', unit: 'count', good: 'up', noTrend: true, values: [2764, 2645] }] }];
  const young = shapeOverview(next, [false, true], { money: true, cost: true })[0].rows[0], old = shapeOverview(next, [true, true], { money: true, cost: true })[0].rows[0];
  return young.now === 2645 && young.before === null && changeOf('count', young.now, young.before) === null && toneOf(young) === 'plain' && old.before === 2764 && toneOf(old) === 'little';
})());
const manager = shapeOverview(raw, T, { money: true, cost: false });
ok('margin is the owner’s only', !JSON.stringify(manager).includes('Margin') && manager[1].rows.map(r => r.key).join() === 'shop,stale');
const staff = shapeOverview(raw, T, { money: false, cost: false });
ok('without money.payments no money row is in the reply, and a block left with no rows is gone', staff.length === 1 && staff[0].rows.map(r => r.key).join() === 'fill' && !/unsold spots|revenue|Margin|Stock/i.test(JSON.stringify(staff)), staff);
ok('…money is never sent blanked or as 0: the rows are absent', !JSON.stringify(shapeOverview(raw, T, { money: false, cost: true })).includes('cents'));
const fresh = shapeOverview(raw, [false, false, false, false, false, true], { money: true, cost: true });
ok('a brand-new course: this period’s numbers, no period before, no trend lines', fresh[0].rows[0].now === 64 && fresh[0].rows.every(r => r.before === null && r.trend === null) && toneOf(fresh[0].rows[0]) === 'plain', fresh);
ok('…and a row that only had a period before is left out with it', !fresh.some(b => b.rows.some(r => r.key === 'shop')));
ok('dates before the course’s first tee time: nothing at all', shapeOverview(raw, [false, false, false, false, false, false], { money: true, cost: true }).length === 0);

// ── The download ─────────────────────────────────────────────────────────────
const csv = overviewCsv(owner);
ok('the CSV is the rows on the tab, money in dollars', csv[0].join() === 'Area,Number,This period,Period before,Change' && csv[1].join() === 'Tee sheet,Tee sheet filled,64,62,2' && csv.length === 6 && csv[3].join() === 'Pro shop,Shop revenue,,5,', csv);
ok('…the Next 30 days rows say what their two columns are', overviewCsv([{ key: 'next', title: 'Next 30 days', open: 'sheet', rows: [{ key: 'rounds', label: 'Rounds', unit: 'count', good: 'up', now: 5, before: 4, trend: null }] }])[1].join() === 'Next 30 days (Expected / Last 30 days),Rounds,5,4,1');
ok('…and never a money row a login was not sent', overviewCsv(staff).length === 2);

// ── Source guards ────────────────────────────────────────────────────────────
const route = read('src/app/api/operator/analytics/overview/route.ts');
const data = read('src/lib/analytics-overview-data.ts');
const tab = read('src/components/dashboard/analytics/OverviewTab.tsx');
const page = read('src/app/dashboard/analytics/page.tsx');
const noComments = (s: string) => s.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l)).join('\n');
ok('the route is capped per login, after the permission check and before the reads', route.indexOf("requirePermission(session, 'analytics.view')") < route.indexOf('rateLimit(`analytics-overview:${session.courseId}:${session.actorId}`') && route.indexOf('rateLimit(`analytics-overview:') < route.indexOf('prisma.course.findUnique') && route.includes("{ status: 429 }"));
ok('periods are read at most two at a time, without the booking pace', data.includes('const PERIODS_AT_ONCE = 2;') && data.includes('Array.from({ length: PERIODS_AT_ONCE }, worker)') && data.includes('computeAnalytics(courseId, p, now, { pace: false })') && read('src/lib/analytics.ts').includes('opts.pace === false ? Promise.resolve([] as PaceDay[]) : bookingPace(courseId, today, nowMs),'));
ok('gone quiet is the Golfers tab’s At risk group, as a snapshot: this period only, never a period before or a trend', data.includes("{ key: 'quiet', label: 'At risk, gone quiet', unit: 'count', good: 'down', noTrend: true, values: only(loaded[last]?.a.customers.segments.counts.at_risk ?? null) }") && !/GOLFERS: Spec\[\] = \[[^\]]*quiet/.test(data) && !/goneQuiet/.test(data + read('src/lib/analytics-overview.ts')) && !read('src/lib/analytics.ts').includes('goneQuietCount'));
ok('"played again from the period before" needs that earlier period to count as well', data.includes("needsBefore: true, of: p => p.a.customers.retentionPct }") && data.includes('const beforeCounts = beforeCountsOf(periods, firstTee);') && data.includes('(p && (!needsBefore || beforeCounts[i]) ? of(p) : null)'));
// #781: the Tee sheet tab's "Next 30 days" section reads the same rows and the same rule (nextThirtyRows, nextThirtyCounts).
ok('the last 30 days count only when the course was open for all of them', data.includes('export const nextThirtyCounts = (proj: Projections, firstTee: string | null): [boolean, boolean] => [!!firstTee && proj.last.from >= firstTee, true];') && data.includes("rows: nextThirtyRows(proj) }], nextThirtyCounts(proj, firstTee), who)"));
ok('fees recovered and average transaction follow the ledger rule and the Pro shop tab’s rounding', data.includes('of: p => ledger(p.ns?.totals.recoveredCents) }') && data.includes('of: p => avgTransactionCents(p.shopCents, p.shop?.totals.transactions) }') && avgTransactionCents(1598000, 624) === 2561 && avgTransactionCents(0, 624) === null && avgTransactionCents(1598000, 0) === null);
ok('the route gates like the rest of Analytics, before anything is read', route.indexOf("requirePermission(session, 'analytics.view')") > 0 && route.indexOf("requirePermission(session, 'analytics.view')") < route.indexOf('prisma.course.findUnique') && route.includes("if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });"));
ok('money by money.payments and margin by the owner, decided on the server, the session’s course only', route.includes("overviewData(session.courseId, range, { money: can(session, 'money.payments'), cost: !session.isStaff })") && !/courseId'\)|sp\.get\('course/.test(route));
ok('what a login is sent goes through shapeOverview', (data.match(/shapeOverview\(/g) || []).length === 3 && data.includes('const blocks = [...shapeOverview(raw, counts, who), ...shapeOverview(shopRaw, shopCounts, who)];'));
ok('every number is read from the reports that define it; nothing is queried and summed here', /computeAnalytics\(courseId, p, now, \{ pace: false \}\)/.test(data) && /noShowReport\(courseId, p, now\)/.test(data) && /shopReport\(courseId, p, \{ cost: who\.cost \}\)/.test(data) && !/aggregate|groupBy|\$queryRaw|booking\.findMany|moneyMove/.test(data));
ok('no golfer name on Overview', !/golferName|\.name\b/.test(noComments(data)) && !/golferName/.test(tab));
// Cam 2026-12-17 (#781): "Earned per spot offered" is lib/analytics' own earned-per-spot figure for the whole period, the one
// computeAnalytics money figure Overview reads; shop sales per round is the ledger's shop money over rounds played.
ok('no computeAnalytics money sum on Overview (the ledger rule), but earned per spot offered as Cam defined it', !/collectedCents|expectedCents|impactCents|spendCents|perRoundCents|shopPerRoundCents|earnedPerSpot(?!Cents)|earnedBy/.test(noComments(data)) && (noComments(data).match(/earnedPerSpotCents/g) || []).length === 1);
ok('the three rows Cam defined on 2026-12-17 are money rows', data.includes("{ key: 'earned', label: 'Earned per spot offered', unit: 'cents2', good: 'up', money: true, of: p => p.a.utilization.earnedPerSpotCents }") && data.includes("{ key: 'below', label: 'Rounds paid below posted', unit: 'pct', good: 'down', money: true, of: p => p.a.revenue.rates.belowPostedPct }") && data.includes("{ key: 'per_round', label: 'Shop sales per round', unit: 'cents2', good: 'up', money: true, of: p => shopSalesPerRoundCents(p.shopCents, p.a?.revenue.roundsPlayed) }"));
ok('ledger money that did not move is no value, never $0', data.includes('const ledger = ledgerValue;') && ledgerValue(0) === null && ledgerValue(null) === null && ledgerValue(1) === 1 && data.includes('of: p => ledger(p.shopCents)'));
ok('the page opens on Overview, the first tab', page.includes("useState<Tab>('overview')") && page.includes("const TABS: [Tab, string][] = [['overview', 'Overview'], ['sheet', 'Tee sheet']"));
ok('Overview loads only while its tab is shown, from its one route', page.includes("{tab === 'overview' && <OverviewTab range={d.range} onOpen={openTab} onLoad={onOverview} />}") && (tab.match(/dfetch</g) || []).length === 1 && tab.includes('`/api/operator/analytics/overview?from=${range.from}&to=${range.to}`') && !page.includes('analytics/overview'));
ok('the download exports the Overview rows', page.includes("tab === 'overview' ? (overview.current ? overviewCsv(overview.current.blocks) : [])"));
ok('a failed load says so with Retry', tab.includes('<LoadError message={`Couldn’t load the overview — ${error}`} onRetry={load} />'));
ok('the number, its change and its trend share one colour, from existing tokens', tab.includes("const TONE: Record<Tone, string> = { better: 'text-ok', little: 'text-warn', worse: 'text-bad', plain: 'text-ink' };") && !/#[0-9a-fA-F]{3,6}\b/.test(noComments(tab)));
ok('the key line is StatusDot words', ['Better than the period before', 'A little worse', 'Worse', 'No real change'].every(l => tab.includes(`label="${l}"`)) && tab.includes("import { StatusDot } from '@/components/ui/StatusDot';"));
ok('the trend column is hidden on a phone', (tab.match(/max-sm:hidden/g) || []).length === 3);
ok('the hidden words are placed inside the table’s own box, so they never stretch the page', tab.includes('<div className="relative overflow-x-auto">'));
ok('a block with no trends hides its empty trend column from readers', tab.includes('<td aria-hidden="true" className="max-sm:hidden min-w-[72px]" />') && tab.includes('<td aria-hidden={trends ? undefined : true}') && !tab.includes('No trend'));
ok('a tab reached by Open is held a screen tall on a phone until a tab is picked on the bar', page.includes("(held ? ' max-md:min-h-[100svh]' : '')") && page.includes('const pickTab = useCallback((t: Tab) => { setHeld(false); setTab(t); }, []);') && page.includes('onChange={pickTab}'));
ok('two columns only from xl; the numbers are a real table whose columns fit what is in them', tab.includes('grid xl:grid-cols-2') && !tab.includes('lg:grid-cols-2') && tab.includes('<table ') && tab.includes('sm:min-w-[120px]') && tab.includes('whitespace-nowrap'));
ok('the verdict is in words too, not by colour alone', tab.includes("{ better: ', better', little: ', a little worse', worse: ', worse', plain: '' }") && tab.includes('<span className="sr-only">{SAID[verdict]}</span>'));
ok('the trend’s right edge is the period picked, and the dot shows only when it has a number', tab.includes('const i0 = pts[0].i, span = Math.max(1, picked - i0);') && tab.includes('const end = pts[pts.length - 1].i === picked ? pts[pts.length - 1] : null;') && tab.includes('{end && <circle'));
ok('the monthly review says which month it is', tab.includes('<span className="text-[13px] text-ink-muted">{r.review.label}</span>'));
ok('a plain trend is muted with its last point in ink; the key line is a group', tab.includes("className={plain ? 'text-ink-muted' : undefined}") && tab.includes('<div role="group"'));
ok('the trend’s words list only the periods that have a number, and say how many', tab.includes('the last ${pts.length} periods with a number, oldest first: ${pts.map(p => valueText(x.unit, p.v)).join'));
ok('Open switches tab, brings the tab bar to the top, the tab into sight and the keyboard to it', page.includes("box.scrollIntoView({ block: 'start' });") && page.includes('strip.scrollLeft = ') && page.includes('btn?.focus({ preventScroll: true });') && page.includes('const openTab = useCallback((t: Tab) => { jump.current = true; setHeld(true); setTab(t); }, []);'));
ok('no "Helping" or "Hurting" anywhere on the page', !/helping|hurting/i.test(tab + data + page + read('src/lib/analytics-overview.ts')));
ok('the monthly review shows only when there is one, with the way to the Reviews tab', tab.includes('{r.review && (') && tab.includes("onClick={() => onOpen('review')}>All monthly reviews</button>") && data.includes("status: { in: ['written', 'thin'] }"));

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);

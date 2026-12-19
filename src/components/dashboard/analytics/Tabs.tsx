'use client';
// ANALYTICS-5 (Cam 2026-11-17, approved mockup): the tabs under the chart — Tee sheet, Bookings, Golfers, No-shows,
// Reviews (Pro shop is ShopTab.tsx). Money lives on Revenue. Worded in the past tense: the page is a snapshot of the
// period beside the title. Every part that needs Build's data checks for the field and stays hidden without it
// (projections, no-shows by how they booked, spots filled again, members by membership, the written reports).
// ANALYTICS-6 part 2 (Cam 2026-12-17, issue #781): each of the four reads top to bottom — the key numbers with their
// change on the period before, then Details: sections that open and close, each a table of this period, the period
// before and the change (details.tsx). The rows are worked out and cut to this login on the server
// (lib/analytics-tabs, sent as `tabs` on the analytics reply and as `keys` / `tables` on the no-shows and projections
// replies); what each tab already showed is kept inside its section. Colour is on the change only.
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { StatusDot } from '@/components/ui/StatusDot';
import { LoadError } from '@/components/dashboard/LoadError';
import { dfetch } from '@/lib/dashboard-fetch';
import { askBirdie, useBirdieReady } from '@/lib/birdie/ask';
import { useDashboardAccess } from '@/lib/use-dashboard-access';
import { SEGMENTS, SEGMENT_LABEL, SEG_UI, type Segment } from '@/lib/golfer-segments';
import { Icon, IconButton } from '@/components/dashboard/money/revenue/ui';
import { valueText } from '@/lib/analytics-overview';
import type { TabDetail } from '@/lib/analytics-tabs';
import { Block, Heatmap, Note, Pair, PaceBar, Split, Table, useOptional } from './parts';
import { CompareTable, TabView, tabHasContent, type SectionSpec } from './details';
import { TabSummary } from './TabSummary';
import { type Data, type Ledger, type NoShowReport, type Projections, type Range, type Review, dayShort, dayWeek, downloadCsv, hourLong, num, pct } from './data';

const MON_FIRST = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const NONE: TabDetail = { keys: [], tables: {} };
const NO_BOOKINGS = 'No bookings in these dates.', NO_GOLFERS = 'No golfers in these dates.';
/** A section that is one table from the server: left out when the table was (no rows, or not for this login). */
const tableSection = (T: TabDetail, key: string, title: string): SectionSpec | null => (T.tables[key] ? { key, title, answer: T.tables[key].answer, body: <CompareTable t={T.tables[key]} label={title} /> } : null);

// ── Tee sheet ───────────────────────────────────────────────────────────────
// The fullest and emptiest hour of the week are worked out on the server (lib/analytics-tabs extremesOf).
export function TeeSheetTab({ d }: { d: Data }) {
  const u = d.utilization, h = u.heatmap, T = d.tabs?.sheet ?? NONE;
  const P = useOptional<Projections>(`/api/operator/analytics/projections?from=${d.range.from}&to=${d.range.to}`);
  const rows = MON_FIRST.map(w => { const r = h.rows.find(y => y.dow === w); return { dow: w, cells: r?.cells ?? h.hours.map(() => null), all: u.byDow.find(y => y.dow === w)?.fillPct ?? null }; });
  const hours = T.tables.hours;
  // The heatmap is there whenever the dates have tee times, at every width, with or without a busiest and a
  // quietest hour to name.
  const nothing = 'No tee times in these dates.', none = <Note>{nothing}</Note>;
  return (
    <TabView keys={T.keys} empty={nothing} lead={h.hours.length ? null : none} changes={Object.keys(T.tables).length > 0 || !!P.data?.table} summary={<TabSummary tab="sheet" range={d.range} />} sections={[
      h.hours.length > 0 && { key: 'hours', title: 'Busiest and quietest hours', answer: hours?.answer, body: <>
        <Heatmap hours={h.hours} rows={rows} label="How full each hour was, Monday to Sunday, in this period" />
        {hours && <CompareTable t={hours} label="Busiest and quietest hours" />}
      </> },
      tableSection(T, 'days', 'By day of the week'),
      tableSection(T, 'times', 'By time of day'),
      tableSection(T, 'placed', 'Golfers you could not place'),
      tableSection(T, 'closed', 'Days the course closed'),
      ahead(P, d),
    ]} />
  );
}

/** Build's projections when the route is there; until then the next 7 days against where they usually stand by now. */
function ahead(P: ReturnType<typeof useOptional<Projections>>, d: Data): SectionSpec | null {
  if (P.loading) return null;
  if (P.error) return { key: 'next', title: 'Next 30 days', body: <LoadError message={`Couldn’t load the projections — ${P.error}`} onRetry={P.reload} /> };
  const p = P.data;
  if (p) {
    // The table is the Overview block's own rows, cut on the server: the revenue estimate only with money.payments,
    // the last 30 days only when the course was open for all of them. A week with nothing booked or expected on any
    // day (a course with no tee times yet) is left out, and with no table either so is the section.
    const week = p.week.slice(0, 7), anyDay = week.some(w => w.booked > 0 || w.expected > 0);
    if (!p.table && !anyDay) return null;
    return { key: 'next', title: 'Next 30 days', answer: p.table?.answer, body: <>
      {p.table && <CompareTable t={p.table} label="The next 30 days against the last 30" />}
      {anyDay && <PaceTable expected days={week.map(w => ({ date: w.date, booked: w.booked, of: w.expected, usual: w.status === 'closed' ? null : w.usualByNow, status: w.status }))} />}
    </> };
  }
  const days = d.utilization.pace.filter(x => x.offered > 0).slice(0, 7);
  if (!days.length) return null;
  return { key: 'next', title: 'Next 7 days', body: <PaceTable days={days.map(x => ({ date: x.date, booked: x.booked, of: x.offered, usual: x.usual, status: x.usual == null || x.usual === 0 ? 'no_history' as const : x.booked >= x.usual * 0.95 ? 'on_pace' as const : 'behind' as const }))} /> };
}

type PaceRow = { date: string; booked: number; of: number; usual: number | null; status: Projections['week'][number]['status'] };
function PaceTable({ days, expected }: { days: PaceRow[]; expected?: boolean }) {
  const status = (r: PaceRow) => r.status === 'on_pace' ? <StatusDot status="ok" label="On pace" /> : r.status === 'behind' ? <StatusDot status="warn" label="Behind" />
    : r.status === 'short_day' ? <StatusDot status="neutral" label="Short day" />
    : r.status === 'closed' ? <StatusDot status="neutral" label="Closed" /> : null; // a blackout day (Build)
  const grid = 'grid grid-cols-[84px_44px_minmax(40px,1fr)_58px] lg:grid-cols-[110px_150px_minmax(80px,1fr)_100px_130px] gap-2 lg:gap-3 items-center';
  return (
    <div className="flex flex-col" role="table" aria-label="The next 7 days">
      <div role="row" className={grid + ' pb-1 text-[12px] text-ink-muted'}>
        <span role="columnheader">{expected ? 'Next 7 days' : 'Day'}</span><span role="columnheader"><span className="lg:hidden">Booked</span><span className="max-lg:hidden">Players booked so far</span></span>
        <span role="columnheader" /><span role="columnheader">{expected ? 'Expected' : <><span className="lg:hidden">Offered</span><span className="max-lg:hidden">Spots offered</span></>}</span><span role="columnheader" className="max-lg:hidden" />
      </div>
      {days.map(r => (
        <div key={r.date} role="row" className={grid + ' py-[9px] border-t border-line text-[13px] tabular-nums text-ink'}>
          <span role="cell" className="flex flex-col gap-0.5">{dayWeek(r.date)}{status(r) && <span className="lg:hidden">{status(r)}</span>}</span><span role="cell">{num(r.booked)}</span>
          <span role="cell"><PaceBar value={r.booked} of={r.of} usual={r.usual} /></span>
          <span role="cell">{num(r.of)}</span><span role="cell" className="max-lg:hidden">{status(r)}</span>
        </div>
      ))}
      <div className="flex gap-4 pt-2 text-[12px] text-ink-muted">
        <span className="inline-flex items-center gap-1.5"><i className="inline-block w-3 h-2 rounded-[2px] bg-ink" />Booked so far</span>
        <span className="inline-flex items-center gap-1.5"><i className="inline-block w-0.5 h-3 bg-warn" />Usually booked by now</span>
      </div>
    </div>
  );
}

export function teeSheetCsv(d: Data): (string | number | null)[][] {
  const h = d.utilization.heatmap;
  return [['Day', ...h.hours.map(hourLong), 'All'], ...MON_FIRST.map(w => { const r = h.rows.find(y => y.dow === w); return [w, ...(r?.cells ?? []).map(c => (c == null ? null : Math.round(c))), d.utilization.byDow.find(y => y.dow === w)?.fillPct ?? null]; })];
}

// ── Bookings ────────────────────────────────────────────────────────────────
export function BookingsTab({ d, ledger }: { d: Data; ledger: Ledger | null }) {
  const takesCash = useDashboardAccess().takesCash; // CASH-OFF-WORDS: no "Card or cash" split unless real cash moved
  const c = d.behavior.channel, T = d.tabs?.book ?? NONE;
  const P = ledger?.paid;
  const cart = d.revenue.beyond;
  const online = T.keys.find(k => k.key === 'online');
  const said = [online?.now != null && `${valueText('pct', online.now)} online`, cart.rounds > 0 && `${pct((cart.cartRounds / cart.rounds) * 100)} with a cart`].filter(Boolean).join(', ');
  return (
    <TabView keys={T.keys} empty={NO_BOOKINGS} lead={d.behavior.bookings > 0 ? null : <Note>{NO_BOOKINGS}</Note>} changes={Object.keys(T.tables).length > 0} summary={<TabSummary tab="book" range={d.range} />} sections={[
      // With no booking in the dates there is nothing to split: the tab says so once instead.
      d.behavior.bookings > 0 && { key: 'how', title: 'How golfers booked and paid', answer: said ? `${said}.` : undefined, body: (
        <Pair>
          <Block title="How golfers booked"><Split label="How golfers booked" parts={[['Online', c.online ?? 0], ['Walked in', c.walk_in ?? 0], ['By phone', c.phone ?? 0]]} /></Block>
          {P && <Block title="Where they paid"><Split label="Where they paid" parts={[['Online', P.onlineCents], ['At the course', P.readerCents + P.cashCents + P.otherCents]]} /></Block>}
          {P && (takesCash || P.cashCents !== 0) && <Block title="Card or cash"><Split label="Card or cash" parts={[['Card', P.onlineCents + P.readerCents], ['Cash', P.cashCents], ...(P.otherCents > 0 ? [['Other', P.otherCents] as [string, number]] : [])]} /></Block>}
          <Block title="Cart or walking"><Split label="Cart or walking" parts={[['Cart', cart.cartRounds], ['Walking', Math.max(0, cart.rounds - cart.cartRounds)]]} /></Block>
          <Block title="How far ahead they booked">
            {T.tables.lead ? <CompareTable t={T.tables.lead} label="How far ahead they booked" /> : <Note>{NO_BOOKINGS}</Note>}
          </Block>
        </Pair>
      ) },
      tableSection(T, 'channel', 'By how they booked'),
      tableSection(T, 'posted', 'Paid against the posted price'),
      tableSection(T, 'beyond', 'Beyond the green fee'),
    ]} />
  );
}

export function bookingsCsv(d: Data): (string | number | null)[][] {
  const b = d.behavior;
  return [['Figure', 'Value'], ['Bookings', b.bookings], ['Players', b.players], ['Avg. days booked ahead', b.avgLeadDays], ['Avg. group size', b.avgGroupSize],
    ['Booked online', b.channel.online ?? 0], ['Walked in', b.channel.walk_in ?? 0], ['By phone', b.channel.phone ?? 0],
    ['Booked same day', b.lead.sameDay], ['Booked 1–2 days ahead', b.lead.d1to2], ['Booked 3–7 days ahead', b.lead.d3to7], ['Booked 8+ days ahead', b.lead.d8to14 + b.lead.d15plus],
    ['Rounds with a cart', d.revenue.beyond.cartRounds], ['Rounds walking', Math.max(0, d.revenue.beyond.rounds - d.revenue.beyond.cartRounds)]];
}

// ── Golfers ─────────────────────────────────────────────────────────────────
export function GolfersTab({ d }: { d: Data }) {
  const g = d.customers, M = g.byMembership, T = d.tabs?.golfers ?? NONE, s = g.segments.counts;
  const top = g.topByRounds.slice(0, 10);
  const hasMember = top.some(r => r.membership), hasLast = top.some(r => r.lastPlayed);
  const memberRounds = M ? M.filter(r => r.kind !== 'public').reduce((n, r) => n + r.rounds, 0) : 0, allRounds = M ? M.reduce((n, r) => n + r.rounds, 0) : 0;
  // Each section only when it has someone in it; with nobody at all the tab says so once.
  const walkIns = g.unidentifiedBookings > 0 && <Note>{num(g.unidentifiedBookings)} walk-in booking{g.unidentifiedBookings === 1 ? '' : 's'} had no email or phone, so {g.unidentifiedBookings === 1 ? 'it isn’t' : 'they aren’t'} counted as a golfer.</Note>;
  const sections: (SectionSpec | null | undefined | false)[] = [
      g.segments.rows.length > 0 && { key: 'groups', title: SEG_UI.title, answer: `${num(s.regular)} regulars, ${num(s.new)} new, ${num(s.at_risk)} at risk, ${num(s.inactive)} inactive.`, body: <Groups d={d} /> },
      g.returning + g.newCustomers > 0 && { key: 'coming', title: 'First-timers and returning', answer: T.tables.coming?.answer, body: <>
        <Split label="First-timers and returning golfers" parts={[['Returning', g.returning], ['First-timers', g.newCustomers]]} />
        {T.tables.coming && <CompareTable t={T.tables.coming} label="First-timers and returning golfers" />}
      </> },
      M && M.length > 0 && { key: 'members', title: 'Members and public', answer: memberRounds > 0 ? `Member rates were ${pct((memberRounds / allRounds) * 100)} of rounds booked.` : undefined, body: <>
        <Split label="Members and public" parts={([['Public', M.filter(r => r.kind === 'public').reduce((n, r) => n + r.rounds, 0)], ['Members', M.filter(r => r.kind === 'membership').reduce((n, r) => n + r.rounds, 0)], ['Season pass', M.filter(r => r.kind === 'pass').reduce((n, r) => n + r.rounds, 0)]] as [string, number][]).filter(x => x[1] > 0)} />
        <Table tight label="Golfers and rounds by membership" head={['Membership', 'Golfers', 'Rounds', 'Share of rounds']} empty="" rows={M.map(r => [r.name, num(r.golfers), num(r.rounds), pct(r.sharePct)])} />
        {T.tables.use && <Block title="Member use"><CompareTable t={T.tables.use} label="Member use: rounds per golfer by membership" /></Block>}
      </> },
      tableSection(T, 'tiers', 'Where the revenue comes from'),
      top.length > 0 && { key: 'most', title: 'Most bookings', answer: top[0] ? `${top[0].name}, ${num(top[0].rounds)} booking${top[0].rounds === 1 ? '' : 's'}.` : undefined, body: <>
        <Table label="Golfers with the most bookings" head={['Golfer', 'Bookings', 'Players', ...(hasMember ? ['Membership'] : []), ...(hasLast ? ['Last played'] : [])]} empty={NO_GOLFERS}
          rows={top.map(r => [r.name, num(r.rounds), num(r.players), ...(hasMember ? [r.membership ?? 'Public'] : []), ...(hasLast ? [r.lastPlayed ? dayShort(r.lastPlayed) : '—'] : [])])} />
        {walkIns}
      </> },
      T.tables.residents && { key: 'residents', title: 'Residents and everyone else', answer: T.tables.residents.answer, body: <Residents d={d} table={<CompareTable t={T.tables.residents} label="Residents and everyone else" />} /> },
  ];
  return (
    <TabView keys={T.keys} empty={NO_GOLFERS} lead={sections.some(Boolean) ? null : <Note>{NO_GOLFERS}</Note>} changes={Object.keys(T.tables).length > 0} sections={sections}
      summary={<TabSummary tab="golfers" range={d.range} />}
      foot={<>
        {/* Every booking an anonymous walk-in: no golfer to list, and the reason still has to be said. */}
        {!top.length && walkIns}
        {/* AN-3 (kept): where these names come from, and what they're for. */}
        {tabHasContent(T.keys, sections) && <Note>From bookings at your course, for looking after your regulars, not for marketing they didn’t ask for (<Link href="/privacy" target="_blank" className="underline underline-offset-[3px]">Privacy Policy</Link>).</Note>}
      </>} />
  );
}

/** SEG-1 (kept, Cam can cut it): every golfer in one group as of the last day picked; pick a group to see who's in it. */
function Groups({ d }: { d: Data }) {
  const s = d.customers.segments;
  const [pick, setPick] = useState<Segment>('regular');
  // Contact only with "See golfer email and phone" (the route blanks it otherwise; this keeps the download's columns honest).
  const contact = useDashboardAccess().can('sheet.golfer_contact');
  const rows = s.rows.filter(r => r.segment === pick);
  const csv = () => downloadCsv(`golfers-${SEGMENT_LABEL[pick].toLowerCase().replace(/\s+/g, '-')}-${s.asOf}`, [contact ? [...SEG_UI.csv] : SEG_UI.csv.filter((_, i) => i !== 1 && i !== 2), ...rows.map(r => contact ? [r.name, r.email, r.phone, r.rounds, r.recentRounds, r.firstPlayed, r.lastPlayed] : [r.name, r.rounds, r.recentRounds, r.firstPlayed, r.lastPlayed])]);
  return (
    <Block bare title={SEG_UI.title}>
      {/* The download sits on the picker's own row. */}
      <div className="flex items-start gap-2">
      <div role="group" aria-label="Golfer group" className="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-5 gap-0.5 p-[3px] rounded-[11px] bg-ink/5 border border-line">
        {SEGMENTS.map(k => (
          <button key={k} type="button" aria-pressed={pick === k} onClick={() => setPick(k)}
            className={'min-h-[44px] px-3 py-1.5 rounded-[8px] text-left ' + (pick === k ? 'bg-white shadow-card' : 'hover:bg-ink/5')}>
            <span className="block text-[12.5px] text-ink-soft">{SEGMENT_LABEL[k]}</span>
            <span className="block text-[18px] font-semibold tabular-nums text-ink">{num(s.counts[k])}</span>
          </button>
        ))}
      </div>
      {rows.length > 0 && <IconButton label={`Download ${SEGMENT_LABEL[pick]} as a CSV`} onClick={csv}>{Icon.download}</IconButton>}
      </div>
      <Table label={`${SEGMENT_LABEL[pick]} golfers`} head={[...SEG_UI.head]} empty={SEG_UI.empty}
        rows={rows.slice(0, 25).map(r => [r.key ? <Link key={r.key} href={`/dashboard/golfers/${encodeURIComponent(r.key)}`} className="text-ink underline underline-offset-[3px] decoration-line hover:decoration-ink">{r.name}</Link> : r.name, num(r.rounds), num(r.recentRounds), dayShort(r.lastPlayed)])} />
      {rows.length > 25 && <Note>{rows.length - 25} {SEG_UI.more}</Note>}
    </Block>
  );
}

/** W2-8 (3) (kept, Cam can cut it): the table a city or county asks for, as a download. Only once residents have played
 *  (the section is there only then; its table of players against the period before is the server's). */
function Residents({ d, table }: { d: Data; table: ReactNode }) {
  const rows = d.customers.residents.rows;
  // Green fees only with money.payments (the route leaves them out otherwise; this keeps the download's columns honest).
  const money = useDashboardAccess().can('money.payments');
  const csv = () => downloadCsv(`residents-${d.range.from}-${d.range.to}`, [['Date', 'Resident players', 'Other players', ...(money ? ['Resident green fees', 'Other green fees'] : [])], ...rows.map(r => [r.date, r.resPlayers, r.otherPlayers, ...(money ? [r.resCents / 100, r.otherCents / 100] : [])])]);
  return (
    <Block bare title="Residents and everyone else">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">{table}</div>
        <IconButton label="Download the residents report as a CSV" onClick={csv}>{Icon.download}</IconButton>
      </div>
    </Block>
  );
}

export function golfersCsv(d: Data): (string | number | null)[][] {
  return [['Golfer', 'Bookings', 'Players'], ...d.customers.topByRounds.map(r => [r.name, r.rounds, r.players])];
}

// ── No-shows ────────────────────────────────────────────────────────────────
// Build's /api/operator/analytics/no-shows, with its key numbers and tables against the period before. Its money is
// value lost at posted prices and money recovered: the route leaves those rows and columns out without money.payments.
// Groups arriving short, repeat no-shows and who cancelled come with the analytics reply (`tabs.noshow`).
const KEY_ORDER = ['rate', 'lost', 'fees', 'late', 'short', 'net'];

export function NoShowsTab({ d, range }: { d: Data; range: Range }) {
  const R = useOptional<NoShowReport>(`/api/operator/analytics/no-shows?from=${range.from}&to=${range.to}`);
  const r = R.data, T = d.tabs?.noshow ?? NONE;
  const N: TabDetail = { keys: r?.keys ?? [], tables: r?.tables ?? {} };
  // The rate is one number in both replies (the same set of bookings); the analytics reply's stands in while the
  // no-shows reply is loading or missing.
  const keys = [...(r?.keys ?? T.keys.filter(k => k.key === 'rate')), ...T.keys.filter(k => k.key !== 'rate')]
    .sort((a, b) => KEY_ORDER.indexOf(a.key) - KEY_ORDER.indexOf(b.key));
  const { refill, late } = N.tables, who = T.tables.who;
  return (<>
    {R.error && <LoadError message={`Couldn’t load the no-shows — ${R.error}`} onRetry={R.reload} />}
    <TabView keys={keys} loading={R.loading} empty={R.error ? '' : NO_BOOKINGS} changes={Object.keys(N.tables).length + Object.keys(T.tables).length > 0}
      // Only once the no-shows report is on the tab: the summary is written from both replies' rows.
      summary={R.error ? null : <TabSummary tab="noshow" range={range} />} sections={[
      tableSection(N, 'how', 'By how they booked'),
      tableSection(N, 'when', 'By day and time'),
      tableSection(T, 'short', 'Groups arriving short'),
      tableSection(T, 'repeat', 'Repeat no-shows'),
      (refill || late || who) && { key: 'cancels', title: 'Cancellations', answer: refill?.answer, body: <>
        {refill && r && (
          <Block title="When they cancelled">
            <CompareTable t={refill} label="Spots filled again by how far ahead they were cancelled" />
            {r.refill.under48hPct != null && <Note>Spots cancelled less than 48 hours out were filled again {pct(r.refill.under48hPct)} of the time. Your late-cancel fee starts at {r.lateCancelHours} hours.</Note>}
          </Block>
        )}
        {late && r && <Block title={`Late cancels, under ${r.lateCancelHours} hours`}><CompareTable t={late} label="Late cancels" /></Block>}
        {who && <Block title="Who cancelled"><CompareTable t={who} label="Who cancelled" /></Block>}
      </> },
    ]} />
  </>);
}

export function noShowsCsv(d: Data): (string | number | null)[][] {
  return [['Date', 'Time', 'Golfer', 'Players'], ...d.noShows.rows.map(r => [r.date, r.time, r.name, r.players])];
}

// ── Reviews ─────────────────────────────────────────────────────────────────
// BI-1's monthly review, its own load (it doesn't follow the dates). Build (2026-11-17): no Forecast (Projections covers
// it), recommendations read "What to try", By area only when the stored review has it, and a PDF per month at
// /api/operator/monthly-reviews/<YYYY-MM>/pdf — its icon shows only once that route answers.
export function ReviewsTab() {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(-1);
  const [pdf, setPdf] = useState(false);
  const [q, setQ] = useState('');
  const birdie = useBirdieReady();
  const load = useCallback(async () => {
    setError('');
    const res = await dfetch<{ reviews: Review[] }>('/api/operator/monthly-reviews');
    if (!res.ok) { setError(res.error); return; }
    setReviews(res.data.reviews);
    const first = res.data.reviews[0];
    if (first) { const h = await fetch(pdfUrl(first.month), { method: 'HEAD' }).catch(() => null); setPdf(!!h && h.status !== 404 && h.status < 500); }
  }, []);
  useEffect(() => { load(); }, [load]);
  return (<>
    {birdie && (
      <Block title="Ask about your numbers">
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (q.trim()) askBirdie(q.trim()); }}>
          <label htmlFor="an-ask" className="sr-only">Ask about your numbers</label>
          <input id="an-ask" value={q} onChange={e => setQ(e.target.value)} className="flex-1 min-h-[44px] px-3.5 text-[14px] text-ink bg-ink/5 border border-line rounded-[10px]" />
          <button type="submit" aria-label="Ask" title="Ask" className="w-11 h-11 grid place-items-center rounded-[10px] text-ink hover:bg-ink/5">{Icon.chevron}</button>
        </form>
      </Block>
    )}
    <Block title="Monthly reports">
      {error && <LoadError message={`Couldn’t load your monthly reports — ${error}`} onRetry={load} />}
      {!reviews && !error && <Note>Loading…</Note>}
      {reviews && reviews.length === 0 && <Note>The first report is written after your first full month.</Note>}
      {reviews && reviews.length > 0 && (
        <div className="flex flex-col">
          {reviews.map((r, i) => (
            <div key={r.month} className="border-t border-line">
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i}
                  className="flex-1 flex items-center justify-between gap-3 min-h-[44px] py-3 text-left text-[14px] text-ink">
                  <b className="font-semibold">{r.label}{r.isBaseline && <span className="ml-2 font-normal text-[12.5px] text-ink-muted">Starting line</span>}</b>
                  <span className="text-[13px] text-ink-soft underline underline-offset-[3px] decoration-line">{open === i ? 'Close' : 'Read'}</span>
                </button>
                {pdf && <a href={pdfUrl(r.month)} aria-label={`Download ${r.label} as a PDF`} title={`Download ${r.label} as a PDF`} className="w-10 h-10 grid place-items-center rounded-[10px] text-ink-soft hover:bg-ink/5 hover:text-ink">{Icon.download}</a>}
              </div>
              {open === i && <Report r={r} />}
            </div>
          ))}
        </div>
      )}
    </Block>
  </>);
}
const pdfUrl = (month: string) => `/api/operator/monthly-reviews/${encodeURIComponent(month)}/pdf`;

function Report({ r }: { r: Review }) {
  const H = ({ children }: { children: string }) => <h4 className="mt-4 mb-1.5 text-[14px] font-semibold text-ink">{children}</h4>;
  const P = ({ children }: { children: ReactNode }) => <p className="m-0 mb-2.5 leading-[1.6] text-ink-soft">{children}</p>;
  const List = ({ title, items }: { title: string; items: string[] }) => items.length ? <><H>{title}</H>{items.map(t => <P key={t}>{t}</P>)}</> : null;
  const A = r.review.byArea;
  return (
    <article className="max-w-[72ch] pb-[18px] text-[14px]">
      <H>Summary</H><P>{r.review.verdict}</P>
      {r.thin && <Note>A quiet month: too few bookings to draw firm conclusions.</Note>}
      <List title="Where it beat expectations" items={r.review.wentWell} />
      <List title="Where it fell short" items={r.review.fellShort} />
      {A && A.length > 0 && (<><H>By area</H><Table tight label="By area" head={['Area', 'This month', 'Month before', 'Change']} empty="" rows={A.map(a => [a.area, a.thisMonth, a.lastMonth, a.change])} /></>)}
      <List title="What to try" items={r.review.recommendations} />
    </article>
  );
}

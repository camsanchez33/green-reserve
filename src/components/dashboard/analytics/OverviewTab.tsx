'use client';
// ANALYTICS-6 (Cam 2026-12-17, approved mockup lanes/dashboard/analytics-mockup.html; issue #780): Analytics → Overview,
// the tab the page opens on. One block per area; each row is a number for this period, the period before, the change
// and a small trend over the last six periods (hidden on a phone). The number, its change and its trend share one
// colour by lib/analytics-overview's rule; the key line under the blocks says what the colours mean. The latest
// monthly review's summary sits at the bottom. Its own load, only while this tab is shown, from
// /api/operator/analytics/overview: the route decides what this login is sent (money, margin), this only draws it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { StatusDot } from '@/components/ui/StatusDot';
import { LoadError } from '@/components/dashboard/LoadError';
import { dfetch } from '@/lib/dashboard-fetch';
import { changeOf, changeText, toneOf, valueText, type BlockKey, type Overview, type OverviewBlock, type OverviewRow, type Tone } from '@/lib/analytics-overview';
import { Note } from './parts';
import { type Range } from './data';

type Open = Exclude<BlockKey, 'next'> | 'review';
export const TONE: Record<Tone, string> = { better: 'text-ok', little: 'text-warn', worse: 'text-bad', plain: 'text-ink' };
/** The verdict in words beside the change, for a reader who can't tell it by colour (never shown). */
export const SAID: Record<Tone, string> = { better: ', better', little: ', a little worse', worse: ', worse', plain: '' };
const LINK = 'min-h-[32px] min-w-[44px] text-right text-[13px] font-semibold text-ink underline underline-offset-[3px] decoration-ink-muted hover:decoration-ink';
// A real table: the number columns size to what is in them (a seven-figure dollar value never runs into its
// neighbour on a phone), the name takes what is left with a floor from sm up, and the strip scrolls if it must.
export const NUM = 'pl-2.5 sm:pl-3 py-[7px] text-left align-middle whitespace-nowrap';
export const HEAD = 'pl-2.5 sm:pl-3 py-2.5 text-left align-bottom font-normal text-[12px] leading-[1.3] text-ink-muted';

export function OverviewTab({ range, onOpen, onLoad }: { range: Range; onOpen: (tab: Open) => void; onLoad?: (r: Overview | null) => void }) {
  const [r, setR] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    setError('');
    const res = await dfetch<Overview>(`/api/operator/analytics/overview?from=${range.from}&to=${range.to}`);
    if (mine !== seq.current) return; // a newer pick superseded this one
    if (res.ok) { setR(res.data); onLoad?.(res.data); } else { setError(res.error); onLoad?.(null); }
  }, [range.from, range.to, onLoad]);
  useEffect(() => { setR(null); onLoad?.(null); load(); }, [load, onLoad]);
  if (error) return <LoadError message={`Couldn’t load the overview — ${error}`} onRetry={load} />;
  if (!r) return <Note>Loading…</Note>;

  return (<>
    {r.blocks.length === 0
      ? <Note>No numbers for these dates.</Note>
      : (
        <div className="grid xl:grid-cols-2 gap-x-10 gap-y-9">
          {r.blocks.map(b => <BlockTable key={b.key} b={b} onOpen={onOpen} />)}
        </div>
      )}
    {r.blocks.length > 0 && <ColourKey />}
    {r.review && (
      <section className="flex flex-col gap-2.5 min-w-0" aria-label="Monthly review">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h3 className="m-0 text-[15px] font-semibold text-ink">Monthly review</h3>
          <span className="text-[13px] text-ink-muted">{r.review.label}</span>
        </div>
        <div className="max-w-[72ch] flex flex-col gap-2.5 text-[14px] leading-[1.6] text-ink-soft">
          {r.review.summary.split(/\n+/).filter(Boolean).map((p, i) => <p key={i} className="m-0">{p}</p>)}
        </div>
        <div><button type="button" className={LINK} onClick={() => onOpen('review')}>All monthly reviews</button></div>
      </section>
    )}
  </>);
}

/** What the colours mean: one line, the same words on Overview and under each tab's Details. */
export function ColourKey() {
  return (
    <div role="group" className="flex flex-wrap items-center gap-x-5 gap-y-1.5" aria-label="What the colours mean">
      <StatusDot status="ok" label="Better than the period before" />
      <StatusDot status="warn" label="A little worse" />
      <StatusDot status="bad" label="Worse" plain />
      <StatusDot status="neutral" label="No real change" />
    </div>
  );
}

function BlockTable({ b, onOpen }: { b: OverviewBlock; onOpen: (tab: Open) => void }) {
  const next = b.key === 'next';
  const head = next ? ['Expected', 'Last 30 days', 'Change'] : ['This period', 'Period before', 'Change'];
  const trends = b.rows.some(x => x.trend);
  return (
    <section className="flex flex-col min-w-0">
      <div className="flex items-baseline justify-between gap-3 pb-2.5 border-b border-line">
        <h3 className="m-0 text-[15px] font-semibold text-ink">{b.title}</h3>
        <button type="button" className={LINK} aria-label={`Open ${next ? 'Tee sheet' : b.title}`} onClick={() => onOpen(b.open)}>Open</button>
      </div>
      {/* `relative`: the visually hidden words inside are absolutely placed; without a placed ancestor in the scrolling
          page they sat against the document and stretched it past the dashboard. */}
      <div className="relative overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px] sm:text-[13px] tabular-nums" aria-label={b.title}>
          <thead>
            <tr>
              <th scope="col" className="w-full sm:min-w-[120px]"><span className="sr-only">Number</span></th>
              {head.map((h, i) => <th key={h} scope="col" className={HEAD + (i === 0 ? ' min-w-[58px] sm:min-w-[84px]' : i === 1 ? ' min-w-[58px] sm:min-w-[76px]' : ' min-w-[58px] sm:min-w-[88px]')}>{h}</th>)}
              {trends ? <th scope="col" className={HEAD + ' max-sm:hidden min-w-[72px]'}>Last 6 periods</th> : <td aria-hidden="true" className="max-sm:hidden min-w-[72px]" />}
            </tr>
          </thead>
          <tbody>{b.rows.map(x => <Row key={x.key} x={x} trends={trends} />)}</tbody>
        </table>
      </div>
    </section>
  );
}

/** `trends`: the block has a trend column to read; without one the empty cell is kept for the layout and hidden from readers. */
function Row({ x, trends }: { x: OverviewRow; trends: boolean }) {
  const verdict = toneOf(x), tone = TONE[verdict];
  const d = changeOf(x.unit, x.now, x.before);
  return (
    <tr className="border-t border-line">
      <th scope="row" className="py-[7px] pr-1 text-left align-middle font-normal leading-[1.3] text-ink sm:min-w-[120px]">{x.label}</th>
      <td className={NUM + ' text-[13.5px] sm:text-[14px] font-semibold ' + tone}>{plusText(x, x.now)}</td>
      <td className={NUM + ' text-ink-muted'}>{plusText(x, x.before)}</td>
      <td className={NUM + ' font-semibold ' + (d == null ? 'text-ink-muted' : tone)}>{changeText(x.unit, d)}{SAID[verdict] && <span className="sr-only">{SAID[verdict]}</span>}</td>
      <td aria-hidden={trends ? undefined : true} className={NUM + ' max-sm:hidden'}>{x.trend && <Trend x={x} plain={verdict === 'plain'} tone={tone} />}</td>
    </tr>
  );
}

/** A recovery above 0 carries its plus, as on the No-shows tab. */
const plusText = (x: Pick<OverviewRow, 'unit' | 'plus'>, v: number | null) => (x.plus && v != null && v > 0 ? '+' : '') + valueText(x.unit, v);

const W = 56, H = 18, PAD = 2.5;
/** The last six periods, oldest first; a period with no number is skipped, never drawn as 0. A plain row's line is muted, its last point in ink. */
function Trend({ x, plain, tone }: { x: OverviewRow; plain: boolean; tone: string }) {
  const t = x.trend!;
  const pts = t.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v != null);
  const lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
  // From the oldest period that has a number to the period picked: a course three periods old gets a full line, not
  // a stub at the right edge; and the right edge is always the period picked, so an older period never sits there.
  const picked = t.length - 1;
  const i0 = pts[0].i, span = Math.max(1, picked - i0);
  const sx = (i: number) => PAD + ((i - i0) / span) * (W - 2 * PAD);
  const sy = (v: number) => (hi === lo ? H / 2 : H - PAD - ((v - lo) / (hi - lo)) * (H - 2 * PAD));
  // The dot marks the period picked; with no number for it there is no dot.
  const end = pts[pts.length - 1].i === picked ? pts[pts.length - 1] : null;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className={'block ' + tone} role="img" aria-label={`${x.label}, the last ${pts.length} periods with a number, oldest first: ${pts.map(p => valueText(x.unit, p.v)).join(', ')}`}>
      <polyline fill="none" className={plain ? 'text-ink-muted' : undefined} stroke="currentColor" strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round" points={pts.map(p => `${sx(p.i)},${sy(p.v)}`).join(' ')} />
      {end && <circle cx={sx(end.i)} cy={sy(end.v)} r={1.8} fill="currentColor" />}
    </svg>
  );
}

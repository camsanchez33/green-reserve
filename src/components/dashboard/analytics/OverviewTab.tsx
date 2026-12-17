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
const TONE: Record<Tone, string> = { better: 'text-ok', little: 'text-warn', worse: 'text-bad', plain: 'text-ink' };
const LINK = 'min-h-[32px] text-[13px] font-semibold text-ink underline underline-offset-[3px] decoration-ink-muted hover:decoration-ink';
// Name, this period, period before, change, and (from sm up) the trend.
const GRID = 'grid grid-cols-[minmax(0,1fr)_68px_62px_70px] sm:grid-cols-[minmax(0,1fr)_84px_76px_88px_60px] gap-x-2 sm:gap-x-3 items-center';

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
        <div className="grid lg:grid-cols-2 gap-x-10 gap-y-9">
          {r.blocks.map(b => <BlockTable key={b.key} b={b} onOpen={onOpen} />)}
        </div>
      )}
    {r.blocks.length > 0 && (
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5" aria-label="What the colours mean">
        <StatusDot status="ok" label="Better than the period before" />
        <StatusDot status="warn" label="A little worse" />
        <StatusDot status="bad" label="Worse" plain />
        <StatusDot status="neutral" label="No real change" />
      </div>
    )}
    {r.review && (
      <section className="flex flex-col gap-2.5 min-w-0" aria-label="Monthly review">
        <h3 className="m-0 text-[15px] font-semibold text-ink">Monthly review</h3>
        <div className="max-w-[72ch] flex flex-col gap-2.5 text-[14px] leading-[1.6] text-ink-soft">
          {r.review.summary.split(/\n+/).filter(Boolean).map((p, i) => <p key={i} className="m-0">{p}</p>)}
        </div>
        <div><button type="button" className={LINK} onClick={() => onOpen('review')}>All monthly reviews</button></div>
      </section>
    )}
  </>);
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
      <div role="table" aria-label={b.title}>
        <div role="row" className={GRID + ' py-2.5 text-[12px] leading-[1.3] text-ink-muted'}>
          <span role="columnheader" />
          {head.map(h => <span key={h} role="columnheader">{h}</span>)}
          <span role="columnheader" className="max-sm:hidden">{trends ? 'Last 6 periods' : ''}</span>
        </div>
        {b.rows.map(x => <Row key={x.key} x={x} />)}
      </div>
    </section>
  );
}

function Row({ x }: { x: OverviewRow }) {
  const tone = TONE[toneOf(x)];
  const d = changeOf(x.unit, x.now, x.before);
  return (
    <div role="row" className={GRID + ' py-[7px] border-t border-line text-[13px] tabular-nums'}>
      <span role="rowheader" className="pr-1 leading-[1.3] text-ink">{x.label}</span>
      <b role="cell" className={'text-[14px] font-semibold whitespace-nowrap ' + tone}>{valueText(x.unit, x.now)}</b>
      <span role="cell" className="whitespace-nowrap text-ink-muted">{valueText(x.unit, x.before)}</span>
      <span role="cell" className={'font-medium whitespace-nowrap ' + (d == null ? 'text-ink-muted' : tone)}>{changeText(x.unit, d)}</span>
      <span role="cell" className={'max-sm:hidden ' + tone}>{x.trend && <Trend x={x} />}</span>
    </div>
  );
}

const W = 56, H = 18, PAD = 2.5;
/** The last six periods, oldest first; a period with no number is skipped, never drawn as 0. */
function Trend({ x }: { x: OverviewRow }) {
  const t = x.trend!;
  const pts = t.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v != null);
  const lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
  // Across the periods that have a number: a course three periods old gets a full line, not a stub at the right edge.
  const i0 = pts[0].i, span = Math.max(1, pts[pts.length - 1].i - i0);
  const sx = (i: number) => PAD + ((i - i0) / span) * (W - 2 * PAD);
  const sy = (v: number) => (hi === lo ? H / 2 : H - PAD - ((v - lo) / (hi - lo)) * (H - 2 * PAD));
  const end = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block" role="img" aria-label={`${x.label}, last ${t.length} periods, oldest first: ${t.map(v => valueText(x.unit, v)).join(', ')}`}>
      <polyline fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round" points={pts.map(p => `${sx(p.i)},${sy(p.v)}`).join(' ')} />
      <circle cx={sx(end.i)} cy={sy(end.v)} r={1.8} fill="currentColor" />
    </svg>
  );
}

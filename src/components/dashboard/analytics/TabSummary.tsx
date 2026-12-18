'use client';
// ANALYTICS-6 part 3 (Cam 2026-12-18; issue #782; approved mockup lanes/dashboard/analytics-mockup.html): the Summary
// at the bottom of the Tee sheet, Bookings, Golfers, No-shows and Pro shop tabs, under Details. Two short paragraphs
// written by the AI from the tab's own numbers for the dates picked (POST /api/operator/analytics/summary: the page
// sends the tab and the dates; the server rebuilds the rows for this login and checks every figure in the text
// against them). It loads on its own after the tab's numbers, and only once it is scrolled near, since a new summary
// is a paid call: each tab and each pick of dates starts again as "not near, nothing asked", so changing the dates
// while reading the top of the page asks for nothing. Whatever goes wrong it is one plain line, never an error box
// and never a gap. Plain text only.
import { useEffect, useRef, useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { NOT_NOW, WRITTEN_BY, type SummaryReply, type SummaryTab } from '@/lib/analytics-summary';
import { Note } from './parts';
import { type Range } from './data';

type Shown = { summary: string[]; line: null } | { summary: null; line: string };
/** How many times the page asks when told another request is writing this summary, and how long it waits between. */
const TRIES = 3, WAIT_MS = 5000;
const WIDE = '(min-width: 768px)';
/** A summary read in this visit is shown again at once, with no new request, for this long (then it is asked for
 *  again, and the server answers from its own stored copy). Only summaries are kept, never a plain line. Switching
 *  course or signing in loads the page afresh, so nothing here outlives a course or a login. */
const KEEP_MS = 10 * 60 * 1000;
const kept = new Map<string, { at: number; reply: Shown }>();
// A tab left and come back to while its summary is still being written asks once, not twice.
const asking = new Map<string, Promise<Shown>>();
// How many Summaries on the page are waiting on each key: when none is (the tab was left), the waiting loop stops.
const waiting = new Map<string, number>();
const keyOf = (tab: SummaryTab, range: Range) => `${tab}:${range.from}:${range.to}`;
const keptFor = (key: string): Shown | null => { const k = kept.get(key); return k && Date.now() - k.at < KEEP_MS ? k.reply : null; };

async function askOnce(tab: SummaryTab, range: Range): Promise<SummaryReply> {
  const res = await dfetch<SummaryReply>('/api/operator/analytics/summary', { method: 'POST', body: JSON.stringify({ tab, from: range.from, to: range.to }) });
  const d = res.ok ? res.data : null;
  return d && (Array.isArray(d.summary) || typeof d.line === 'string' || d.wait === true) ? d : { summary: null, line: NOT_NOW };
}
function ask(tab: SummaryTab, range: Range): Promise<Shown> {
  const key = keyOf(tab, range);
  let p = asking.get(key);
  if (!p) {
    p = (async (): Promise<Shown> => {
      for (let i = 0; i < TRIES; i++) {
        const r = await askOnce(tab, range);
        if (!r.wait) { if (r.summary) kept.set(key, { at: Date.now(), reply: r }); return r; }
        // Another request is writing this same summary: wait, then ask once more (it will have been stored by then).
        if (i < TRIES - 1) await new Promise(done => setTimeout(done, WAIT_MS));
        // Nobody is looking at this Summary any more: no further tries.
        if (!waiting.get(key)) break;
      }
      return { summary: null, line: NOT_NOW };
    })().finally(() => asking.delete(key));
    asking.set(key, p);
  }
  return p;
}

/** One Summary per tab and pick of dates: a new pick is a new one, starting from nothing. */
export function TabSummary({ tab, range }: { tab: SummaryTab; range: Range }) {
  return <Summary key={keyOf(tab, range)} tab={tab} from={range.from} to={range.to} />;
}

function Summary({ tab, from, to }: { tab: SummaryTab; from: string; to: string }) {
  const [reply, setReply] = useState<Shown | null>(() => keptFor(keyOf(tab, { from, to })));
  const [near, setNear] = useState(false);
  // From 768px up the dashboard scrolls inside its <main>, not the window. Held in state so a window resized across
  // that width gets a new observer with the right root.
  const [wide, setWide] = useState<boolean | null>(null);
  const box = useRef<HTMLElement>(null);
  const have = !!reply;
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useEffect(() => {
    const el = box.current;
    if (!el || have || near || wide === null) return;
    if (typeof IntersectionObserver === 'undefined') { const t = setTimeout(() => setNear(true), 300); return () => clearTimeout(t); }
    const main = wide ? el.closest('main') : null;
    // An observer built for the other width says nothing: the page is about to build the right one.
    const io = new IntersectionObserver(es => { if (window.matchMedia(WIDE).matches === wide && es.some(e => e.isIntersecting)) setNear(true); }, { root: main, rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, [have, near, wide]);
  useEffect(() => {
    if (!near || have) return;
    let live = true;
    const key = keyOf(tab, { from, to });
    waiting.set(key, (waiting.get(key) ?? 0) + 1);
    // A moment's pause: a tab that is about to swap this out for its own "Loading…" never gets to ask.
    const t = setTimeout(() => { ask(tab, { from, to }).then(r => { if (live) setReply(r); }); }, 150);
    return () => { live = false; clearTimeout(t); const n = (waiting.get(key) ?? 1) - 1; if (n > 0) waiting.set(key, n); else waiting.delete(key); };
  }, [near, have, tab, from, to]);

  return (
    // `relative`: the visually hidden status inside is absolutely placed and needs a placed ancestor in the scrolling page.
    <section ref={box} className="relative flex flex-col gap-2.5 min-w-0" aria-label="Summary">
      <h3 className="m-0 text-[15px] font-semibold text-ink">Summary</h3>
      <span role="status" aria-live="polite" className="sr-only">{!reply ? 'Writing the summary' : reply.summary ? 'Summary ready' : 'No summary'}</span>
      {!reply && <Note>Writing the summary…</Note>}
      {reply?.summary && (<>
        <div className="max-w-[72ch] min-w-0 flex flex-col gap-2.5 text-[14px] leading-[1.6] text-ink-soft [overflow-wrap:anywhere]">
          {reply.summary.map((p, i) => <p key={i} className="m-0">{p}</p>)}
        </div>
        <Note>{WRITTEN_BY}</Note>
      </>)}
      {reply && !reply.summary && <Note>{reply.line}</Note>}
    </section>
  );
}

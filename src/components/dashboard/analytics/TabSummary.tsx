'use client';
// ANALYTICS-6 part 3 (Cam 2026-12-18; issue #782; approved mockup lanes/dashboard/analytics-mockup.html): the Summary
// at the bottom of the Tee sheet, Bookings, Golfers, No-shows and Pro shop tabs, under Details. Two short paragraphs
// written by the AI from the tab's own numbers for the dates picked (POST /api/operator/analytics/summary: the page
// sends the tab and the dates; the server rebuilds the rows for this login and checks every figure in the text
// against them). It loads on its own after the tab's numbers, and only once it is scrolled near, since a new summary
// is a paid call. Whatever goes wrong it is one plain line, never an error box and never a gap. Plain text only.
import { useEffect, useRef, useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { NOT_NOW, WRITTEN_BY, type SummaryReply, type SummaryTab } from '@/lib/analytics-summary';
import { Note } from './parts';
import { type Range } from './data';

// A tab left and come back to while its summary is still being written asks once, not twice.
const asking = new Map<string, Promise<SummaryReply>>();
function ask(tab: SummaryTab, range: Range): Promise<SummaryReply> {
  const key = `${tab}:${range.from}:${range.to}`;
  let p = asking.get(key);
  if (!p) {
    p = dfetch<SummaryReply>('/api/operator/analytics/summary', { method: 'POST', body: JSON.stringify({ tab, from: range.from, to: range.to }) })
      .then((res): SummaryReply => (res.ok && res.data && (Array.isArray(res.data.summary) || typeof res.data.line === 'string') ? res.data : { summary: null, line: NOT_NOW }))
      .finally(() => asking.delete(key));
    asking.set(key, p);
  }
  return p;
}

export function TabSummary({ tab, range }: { tab: SummaryTab; range: Range }) {
  const [reply, setReply] = useState<SummaryReply | null>(null);
  const [near, setNear] = useState(false);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) setNear(true); }, { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  useEffect(() => {
    setReply(null);
    if (!near) return;
    let live = true;
    ask(tab, { from: range.from, to: range.to }).then(r => { if (live) setReply(r); });
    return () => { live = false; };
  }, [near, tab, range.from, range.to]);

  return (
    // `relative`: anything visually hidden inside is absolutely placed and needs a placed ancestor in the scrolling page.
    <section ref={box} className="relative flex flex-col gap-2.5 min-w-0" aria-label="Summary">
      <h3 className="m-0 text-[15px] font-semibold text-ink">Summary</h3>
      <div aria-live="polite" className="flex flex-col gap-2.5 min-w-0">
        {!reply && <Note>Writing the summary…</Note>}
        {reply?.summary && (<>
          <div className="max-w-[72ch] flex flex-col gap-2.5 text-[14px] leading-[1.6] text-ink-soft">
            {reply.summary.map((p, i) => <p key={i} className="m-0">{p}</p>)}
          </div>
          <Note>{WRITTEN_BY}</Note>
        </>)}
        {reply && !reply.summary && <Note>{reply.line}</Note>}
      </div>
    </section>
  );
}

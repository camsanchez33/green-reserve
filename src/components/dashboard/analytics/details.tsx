'use client';
// ANALYTICS-6 part 2 (Cam 2026-12-17, approved mockup lanes/dashboard/analytics-mockup.html; issue #781): what the Tee
// sheet, Bookings, Golfers, No-shows and Pro shop tabs share. Each tab reads top to bottom: a row of key numbers, each
// with its change on the period before, then "Details" — sections that open and close (name, one-line answer, Open or
// Close, and Open all), all open to begin with, each holding a real table of this period, the period before and the
// change. Colour is on the change only, by part 1's rule (lib/analytics-overview toneOf), with the verdict in words
// for a reader who can't tell it by colour. The rows come from the routes already cut to what this login may see
// (lib/analytics-tabs); this file only draws them.
// Part 3 (Cam 2026-12-18, issue #782): the tab ends with its written Summary (TabSummary.tsx), under Details.
import { useId, useState, type ReactNode } from 'react';
import { changeOf, changeText, toneOf, valueText } from '@/lib/analytics-overview';
import type { DetailRow, DetailTable } from '@/lib/analytics-tabs';
import { TONE, SAID, NUM, HEAD, ColourKey } from './OverviewTab';
import { InSection, Note, ScrollStrip } from './parts';

/** The change's colour: plain is muted here, since the number beside it stays in ink. */
const toneClass = (r: Pick<DetailRow, 'unit' | 'good' | 'now' | 'before'>) => { const v = toneOf(r); return { verdict: v, cls: v === 'plain' ? 'text-ink-muted' : TONE[v] }; };

/** A number as the tab writes it: a recovery above 0 carries its plus ("+$1,120"); a loss is already negative. */
const shownValue = (r: Pick<DetailRow, 'unit' | 'plus'>, v: number | null) => (r.plus && v != null && v > 0 ? '+' : '') + valueText(r.unit, v);
const keysOf = (rows: (DetailRow | null | undefined | false)[]) => rows.filter((r): r is DetailRow => !!r);
const sectionsOf = (sections: (SectionSpec | null | undefined | false)[]) => sections.filter((s): s is SectionSpec => !!s && s.body != null && s.body !== false);

/**
 * A tab, top to bottom: its key numbers, then Details. `lead` is a line that goes above them. With no key number and
 * no section the tab says so in one line (`empty`), never a blank panel; while its own load is still running it says
 * that instead.
 */
export const tabHasContent = (keys: (DetailRow | null | undefined | false)[], sections: (SectionSpec | null | undefined | false)[]) => keysOf(keys).length > 0 || sectionsOf(sections).length > 0;
export function TabView({ keys, sections, empty, lead, loading, changes, foot, summary }: { keys: (DetailRow | null | undefined | false)[]; sections: (SectionSpec | null | undefined | false)[]; empty: string; lead?: ReactNode; loading?: boolean;
  /** A table on the tab has a Change column, so the colours need their key. */ changes: boolean;
  /** Lines that belong under Details. */ foot?: ReactNode;
  /** The tab's written Summary: last, and only once the tab has its key numbers and has not said its one empty line (`lead`): with nothing in the dates there is nothing to write from, and the tab has said so. */ summary?: ReactNode }) {
  const nothing = !keysOf(keys).length && !sectionsOf(sections).length;
  return (<>
    {loading && <Note>Loading…</Note>}
    {nothing ? (!loading && !!empty && <Note>{empty}</Note>) : lead}
    <KeyNumbers rows={keys} />
    <Details sections={sections} colourKey={changes} />
    {foot}
    {!loading && !lead && keysOf(keys).length > 0 && summary}
  </>);
}

/** The tab's main figures, each with its plus or minus on the period before. */
export function KeyNumbers({ rows }: { rows: (DetailRow | null | undefined | false)[] }) {
  const shown = keysOf(rows);
  if (!shown.length) return null;
  return (
    // `relative`: the visually hidden words inside are absolutely placed and need a placed ancestor in the scrolling page.
    <div role="group" aria-label="Key numbers" className="relative grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(150px,1fr))] border-y border-line">
      {shown.map(r => {
        const d = changeOf(r.unit, r.now, r.before), { verdict, cls } = toneClass(r);
        return (
          <div key={r.key} className="grid content-start gap-1 py-3.5 pr-4 min-w-0">
            <span className="text-[13px] leading-[1.3] text-ink-muted min-h-[2.6em] flex items-end">{r.label}</span>
            <b className="text-[22px] leading-[1.2] font-semibold tabular-nums text-ink">{shownValue(r, r.now)}{r.now != null && r.suffix}</b>
            {d != null && <small className={'text-[12px] leading-[1.35] font-medium tabular-nums ' + cls}>{d === 0 ? 'Same as the period before' : `${changeText(r.unit, d)} on the period before`}{SAID[verdict] && <span className="sr-only">{SAID[verdict]}</span>}</small>}
            {r.note && <em className="not-italic text-[12px] leading-[1.35] text-ink-muted">{r.note}</em>}
          </div>
        );
      })}
    </div>
  );
}

/** A table of this period, the period before and the change; then, where the rows have one, the change in dollars and
 *  this period's other columns. The numbers size to what is in them and the strip scrolls if it must, never the page. */
export function CompareTable({ t, label }: { t: DetailTable; label: string }) {
  return (
    <ScrollStrip label={label}>
      <table className="w-full border-collapse text-[12.5px] sm:text-[13px] tabular-nums" aria-label={label}>
        <thead>
          <tr>
            <th scope="col" className="w-full min-w-[84px] sm:min-w-[150px] py-2.5 text-left align-bottom font-normal text-[12px] leading-[1.3] text-ink-muted">{t.first}</th>
            <th scope="col" className={HEAD + ' min-w-[58px] sm:min-w-[84px]'}>{t.measure}</th>
            <th scope="col" className={HEAD + ' min-w-[58px] sm:min-w-[84px]'}>{t.beforeHead}</th>
            <th scope="col" className={HEAD + ' min-w-[58px] sm:min-w-[84px]'}>Change</th>
            {t.dollarsHead && <th scope="col" className={HEAD + ' min-w-[84px]'}>{t.dollarsHead}</th>}
            {t.extras.map(h => <th key={h} scope="col" className={HEAD + ' min-w-[72px]'}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {t.rows.map(r => {
            const d = changeOf(r.unit, r.now, r.before), { verdict, cls } = toneClass(r);
            const $ = r.dollars ? { d: changeOf('cents', r.dollars.now, r.dollars.before), ...toneClass({ unit: 'cents', ...r.dollars }) } : null;
            return (
              <tr key={r.key} className="border-t border-line">
                <th scope="row" className="py-[7px] pr-1 text-left align-middle font-normal leading-[1.3] text-ink">{r.label}</th>
                <td className={NUM + ' font-semibold text-ink'}>{shownValue(r, r.now)}</td>
                <td className={NUM + ' text-ink-muted'}>{shownValue(r, r.before)}</td>
                <td className={NUM + ' font-semibold ' + (d == null ? 'text-ink-muted' : cls)}>{changeText(r.unit, d)}{SAID[verdict] && <span className="sr-only">{SAID[verdict]}</span>}</td>
                {t.dollarsHead && <td className={NUM + ' font-semibold ' + (!$ || $.d == null ? 'text-ink-muted' : $.cls)}>{changeText('cents', $ ? $.d : null)}{$ && SAID[$.verdict] && <span className="sr-only">{SAID[$.verdict]}</span>}</td>}
                {t.extras.map((h, i) => <td key={h} className={NUM + ' text-ink-soft'}>{r.extra?.[i] ?? '—'}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollStrip>
  );
}

export type SectionSpec = { key: string; title: string; answer?: string; body: ReactNode };
const LINK = 'min-h-[44px] min-w-[44px] text-right text-[13px] font-semibold text-ink underline underline-offset-[3px] decoration-ink-muted hover:decoration-ink';

/** "Details": the tab's sections, all open to begin with. A section with nothing to show is left out, never shown empty. */
export function Details({ sections, colourKey }: { sections: (SectionSpec | null | undefined | false)[]; colourKey?: boolean }) {
  const list = sectionsOf(sections);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const id = useId();
  if (!list.length) return null;
  const allOpen = list.every(s => !closed.has(s.key));
  const toggle = (key: string) => setClosed(c => { const next = new Set(c); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  return (
    <section className="flex flex-col min-w-0" aria-label="Details">
      <div className="flex items-center justify-between gap-3">
        <h3 className="m-0 text-[15px] font-semibold text-ink">Details</h3>
        <button type="button" className={LINK} onClick={() => setClosed(allOpen ? new Set(list.map(s => s.key)) : new Set())}>{allOpen ? 'Close all' : 'Open all'}</button>
      </div>
      <div className="border-b border-line">
        {list.map(s => {
          const open = !closed.has(s.key);
          return (
            <div key={s.key} className="border-t border-line min-w-0">
              <h4 className="m-0">
                <button type="button" aria-expanded={open} aria-controls={`${id}-${s.key}`} onClick={() => toggle(s.key)}
                  className="w-full grid grid-cols-[minmax(0,1fr)_46px] lg:grid-cols-[minmax(170px,250px)_minmax(0,1fr)_46px] gap-x-4 gap-y-0.5 items-center min-h-[52px] py-2.5 text-left hover:bg-ink/5">
                  <b className="text-[14.5px] leading-[1.3] font-semibold text-ink">{s.title}</b>
                  <span className="text-[13px] leading-[1.4] font-normal text-ink-muted max-lg:col-start-1 max-lg:row-start-2">{s.answer}</span>
                  <span className="max-lg:col-start-2 max-lg:row-start-1 text-right text-[13px] font-semibold text-ink underline underline-offset-[3px] decoration-ink-muted">{open ? 'Close' : 'Open'}</span>
                </button>
              </h4>
              {/* Kept in the page while closed (hidden), so the button always has its panel and what was picked inside
                  (a golfer group) is still picked when it opens again. */}
              <div id={`${id}-${s.key}`} className={open ? 'flex flex-col gap-5 pt-1.5 pb-6 min-w-0' : 'hidden'}><InSection.Provider value={true}>{s.body}</InSection.Provider></div>
            </div>
          );
        })}
      </div>
      {colourKey && <div className="pt-3"><ColourKey /></div>}
    </section>
  );
}

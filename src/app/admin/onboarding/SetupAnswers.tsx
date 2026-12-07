'use client';

// SETUP-ANSWERS (Cam 2026-12-07: "the admin should be able to see the information put forth by the course if
// something is clicked on"): the Setup steps card. Every step, and every page under Set up your course, opens on a
// click to what the course entered, as plain read-only rows (editing lives on the course page).
// Reads GET /api/admin/setup-answers?courseId= once, on the first row opened (the Courses area, support and up: the
// route's gate; anyone else sees the steps and their states as before, and a line saying who can see more).
// "See their booking page" is the existing GET /api/admin/course-look (a two-hour, view-only link to /preview/<id>,
// which works before the course is live; the public /courses/<slug> is a 404 until then).
import { useCallback, useId, useState } from 'react';
import { StatusDot } from '@/components/ui/StatusDot';
import { useAdminSession } from '@/lib/admin-session-context';
import { SUPPORT_PLUS } from '@/lib/admin-roles';
import type { AnswerKey, AnswerRow, SetupAnswers } from '@/lib/setup-answers';
import type { StepKey } from '@/lib/setup-steps';
import g from '../admin-glass.module.css';
import x from './setup.module.css';
import a from './answers.module.css';
import type { SetupV2Status } from '../setup-v2';
import type { StepLine, SubLine } from './setup-page';
import { T, D } from './setup-terms';
import { A } from './answers-terms';

const CHECK = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const CHEV = <svg className={a.chev} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;

/** Which answers a step with no pages of its own on the card opens to. Set up your course opens its pages instead. */
const STEP_PARTS: Record<StepKey, AnswerKey[]> = { agreements: ['agreements'], course: [], paid: ['paid'], counters: ['counters', 'tabs'], pins: ['pins'], devices: ['devices'], live: ['live'] };
const PAGES: readonly string[] = ['basics', 'rates', 'cancel', 'look', 'extras'];

type Load = { state: 'idle' | 'loading' | 'denied' | 'failed' } | { state: 'in'; data: SetupAnswers };

/** Open the course's booking page as golfers will see it, before it is live (the existing admin look link). */
export function useLook(courseId: string) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const open = useCallback(async () => {
    if (busy) return;
    setBusy(true); setErr(null);
    const tab = window.open('', '_blank'); // opened inside the click, so a pop-up blocker allows it
    try {
      const r = await fetch(`/api/admin/course-look?courseId=${encodeURIComponent(courseId)}`, { cache: 'no-store' });
      const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      if (r.ok && typeof d.url === 'string') { if (tab) tab.location.href = d.url; else window.location.href = d.url; }
      else { tab?.close(); setErr(String(d.error || A.lookFailed(r.status))); }
    } catch { tab?.close(); setErr(D.networkError); }
    setBusy(false);
  }, [busy, courseId]);
  return { open, busy, err };
}

export function AnswerRows({ rows }: { rows: AnswerRow[] }) {
  return (
    <>
      {rows.map((r, i) => (
        <div key={`${r.k}-${i}`} className={a.arow}>
          <span className={a.ak}>{r.k}</span>
          <span className={`${a.av} ${r.pre ? a.pre : ''}`}>
            {r.swatch && <span className={a.sw} style={{ background: r.swatch }} aria-hidden="true" />}
            {r.v}
            {r.href && <> · <a href={r.href} target="_blank" rel="noopener noreferrer">Open</a></>}
          </span>
          <span>{r.word ? <StatusDot plain status={r.tone ?? 'neutral'} label={r.word} /> : null}</span>
        </div>
      ))}
    </>
  );
}

function Panel({ id, parts, load, onRetry }: { id: string; parts: AnswerKey[]; load: Load; onRetry: () => void }) {
  return (
    <div id={id} className={a.panel}>
      {load.state === 'in' ? <AnswerRows rows={parts.flatMap(p => load.data.sections[p] ?? [])} />
        : load.state === 'denied' ? <p className={a.pmsg}>{A.needsRole}</p>
        : load.state === 'failed' ? <p className={a.pmsg} role="alert">{A.failed} <button type="button" className={x.lnk} onClick={onRetry}>Try again</button></p>
        : <p className={a.pmsg} aria-busy="true">Loading…</p>}
    </div>
  );
}

/** The steps, each opening to what the course entered. */
export function StepsCard({ courseId, lines, setup }: { courseId: string; lines: StepLine[]; setup: SetupV2Status }) {
  const session = useAdminSession();
  const may = SUPPORT_PLUS.includes(session.role) && session.areas.includes('courses');
  const uid = useId();
  const live = setup.live;
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [load, setLoad] = useState<Load>({ state: 'idle' });
  const look = useLook(courseId);

  const fetchAnswers = useCallback(async () => {
    if (!may) { setLoad({ state: 'denied' }); return; }
    setLoad({ state: 'loading' });
    try {
      const r = await fetch(`/api/admin/setup-answers?courseId=${encodeURIComponent(courseId)}`, { cache: 'no-store' });
      if (r.status === 403) { setLoad({ state: 'denied' }); return; }
      const d = r.ok ? ((await r.json().catch(() => null)) as SetupAnswers | null) : null;
      setLoad(d?.sections ? { state: 'in', data: d } : { state: 'failed' });
    } catch { setLoad({ state: 'failed' }); }
  }, [courseId, may]);
  const toggle = (key: string, needsAnswers: boolean) => {
    setOpen(o => { const n = new Set(o); if (n.has(key)) n.delete(key); else n.add(key); return n; });
    if (needsAnswers && load.state === 'idle') fetchAnswers();
  };

  const done = lines.filter(l => l.done).length;
  const go = lines.find(l => l.key === 'live');
  return (
    <section className={`${g.glass} ${x.card}`} aria-label="Setup steps">
      <div className={x.chd}>
        <h2>Setup steps</h2>
        <span className={x.sum}>{live ? <StatusDot plain status="ok" label="Live" /> : <><span>{done} of {lines.length} done</span>{go && <StatusDot plain status={go.tone} label={go.tone === 'ok' ? 'Nothing blocking' : go.word} />}</>}</span>
      </div>
      <ol className={x.steps}>
        {lines.map(l => {
          const isCourse = l.key === 'course';
          // Set up your course: its pages are listed while it isn't done (as before), and on a click once it is.
          const pages: SubLine[] = !isCourse ? [] : l.subs.length ? l.subs
            : (setup.progress.steps.find(s => s.key === 'course')?.pages ?? []).map(p => ({ key: p.key, label: p.label, note: '', word: p.done ? 'Done' : 'Can wait', tone: p.done ? 'ok' as const : 'neutral' as const }));
          const stepOpen = isCourse ? (l.subs.length > 0) !== open.has(l.key) : open.has(l.key);
          const pid = `${uid}-${l.key}`;
          return (
            <li key={l.key} className={`${x.step} ${l.current ? x.cur : ''} ${l.done ? x.done : ''}`}>
              <div className={`${x.r} ${x.srow} ${a.tap}`}>
                <span className={x.k}>
                  <span className={`${x.sn} ${l.done ? x.dn : l.later ? x.lt : l.current ? x.cu : ''}`}>{l.done ? <>{CHECK}<span className="sr-only">Done</span></> : l.n}</span>
                  <button type="button" className={`${a.rowbtn} ${x.tt}`} aria-expanded={stepOpen} aria-controls={pid} onClick={() => toggle(l.key, !isCourse)}>{l.label}{CHEV}</button>
                </span>
                <span className={x.v}>{l.note}{l.waitingOn && <> · <span className={x.warnc}>waiting on {l.waitingOn}</span></>}</span>
                <span className={x.e}><StatusDot plain status={l.tone} label={l.word} /></span>
              </div>
              {!isCourse && stepOpen && <Panel id={pid} parts={STEP_PARTS[l.key]} load={load} onRetry={fetchAnswers} />}
              {isCourse && stepOpen && <div id={pid}>
                {pages.map(sb => {
                  const k = `page:${sb.key}`; const sid = `${uid}-${sb.key}`; const isOpen = open.has(k);
                  return (
                    <div key={sb.key}>
                      <div className={`${x.r} ${x.sub} ${a.tap}`}>
                        <span className={x.k}><button type="button" className={a.rowbtn} aria-expanded={isOpen} aria-controls={sid} onClick={() => toggle(k, true)}>{sb.label}{CHEV}</button></span>
                        <span className={x.v}>{sb.note}</span>
                        <span className={x.e}><StatusDot plain status={sb.tone} label={sb.word} /></span>
                      </div>
                      {isOpen && PAGES.includes(sb.key) && <Panel id={sid} parts={[sb.key as AnswerKey]} load={load} onRetry={fetchAnswers} />}
                    </div>
                  );
                })}
              </div>}
              {!isCourse && l.subs.map(sb => (
                <div key={sb.key} className={`${x.r} ${x.sub}`}><span className={x.k}>{sb.label}</span><span className={x.v}>{sb.note}</span><span className={x.e}><StatusDot plain status={sb.tone} label={sb.word} /></span></div>
              ))}
            </li>
          );
        })}
      </ol>
      <div className={x.cfoot}>
        <button type="button" className={x.ghost} onClick={look.open} disabled={look.busy} aria-busy={look.busy}>{look.busy ? 'Opening…' : A.look}</button>
        <p className={x.note}>{look.err ? <span className={x.badc} role="alert">{look.err}</span> : <>{T.stepsFoot(live)} {A.lookNote}</>}</p>
      </div>
    </section>
  );
}

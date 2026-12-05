'use client';

// Onboarding v2 (lanes/build.md "Onboarding v2 — build plan"; Cam 2026-12-03, lanes/admin/onboarding-v2-admin-mockup.html:
// "One course's onboarding lives on its own page under Onboarding"): the Onboarding list. Every course with a v2 setup,
// grouped by what it needs (Ready to go live, In progress, Live), each row opening the course's own page
// (/admin/onboarding/<courseId>), where every action is. One read: GET ?list=1, nothing per course. A live course
// also links to its Setup tab on Golf courses, where it lives from then on.
// Shown only when /api/admin/course-setup is on (page.tsx), above today's onboarding list, so a course still in the
// old flow stays visible during the changeover.
// GAP list (setup-page.ts): ?list=1 has no town, link state, reminder count, launch date or last activity, so the
// mockup's "Stuck or idle" group, those columns and the row buttons (Send new link, Remind now) are not here.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import g from '../admin-glass.module.css';
import x from './setup.module.css';
import { StatusDot } from '@/components/ui/StatusDot';
import { useAdminSession } from '@/lib/admin-session-context';
import { MANAGER_PLUS } from '@/lib/admin-roles';
import { loadSetupList, indexWaiting, indexSetup, daysSince, type SetupListRow } from '../setup-v2';
import { GROUPS, groupOf, sortRows, courseHref, type Group } from './setup-page';
import { CreateCourseDialog } from './SetupDialogs';

type Filter = 'all' | Group;

/** Calls back with the v2 courses' ids once read, so today's list below leaves them out. */
export function SetupIndex({ onIds }: { onIds: (ids: string[]) => void }) {
  const session = useAdminSession();
  // As the inquiry's Create button: manager+ with the Pipeline area (the POST) and the Courses area (Set live).
  const canCreate = MANAGER_PLUS.includes(session.role) && session.areas.includes('pipeline') && session.areas.includes('courses');
  const [rows, setRows] = useState<SetupListRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const r = await loadSetupList();
    if (!r) { setFailed(true); return; }
    setRows(r);
    onIds(r.map(c => c.courseId));
  }, [onIds]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!menuOpen) return;
    const away = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [menuOpen]);

  const count = useMemo(() => {
    const c: Record<Group, number> = { ready: 0, progress: 0, live: 0 };
    for (const r of rows ?? []) c[groupOf(r)]++;
    return c;
  }, [rows]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows ?? []).filter(r => !needle || r.courseName.toLowerCase().includes(needle));
  }, [rows, q]);
  const filters: { v: Filter; label: string; n: number }[] = [{ v: 'all', label: 'Everything', n: rows?.length ?? 0 }, ...GROUPS.map(gr => ({ v: gr.key as Filter, label: gr.title, n: count[gr.key] }))];
  const groups = GROUPS.filter(gr => filter === 'all' || filter === gr.key)
    .map(gr => ({ ...gr, rows: sortRows(shown.filter(r => groupOf(r) === gr.key), gr.key) }))
    .filter(gr => gr.rows.length > 0);

  return (
    <div className={x.col}>
      <header className={x.ph}>
        <div className={x.pht}><h1>Onboarding</h1></div>
        <div className={x.pha}>
          <div className={x.tools}>
            <label className={`${g.glass} ${x.find}`}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
              <span className="sr-only">Find a course</span>
              <input type="search" className="bg-transparent" value={q} onChange={e => setQ(e.target.value)} />
            </label>
            <div className={x.fwrap} ref={menuRef}>
              <button type="button" className={`${g.glass} ${x.fbtn}`} aria-haspopup="true" aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
                {filter === 'all' ? 'Filter' : `Filter: ${filters.find(f => f.v === filter)!.label}`}
              </button>
              {menuOpen && (
                <div className={x.fmenu} role="group" aria-label="Show">
                  {filters.map(f => (
                    <button key={f.v} type="button" aria-pressed={filter === f.v} onClick={() => { setFilter(f.v); setMenuOpen(false); }}>
                      <span>{f.label}</span><b>{rows ? f.n : '·'}</b>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {canCreate && (
              <button type="button" className={x.addb} onClick={() => setAdding(true)} aria-label="Add a course without an inquiry" title="Add a course without an inquiry">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              </button>
            )}
          </div>
        </div>
        {rows && (
          <p className={x.status}>
            <StatusDot status={count.ready ? 'ok' : 'neutral'} />
            <b>{count.ready === 0 ? 'Nothing is ready to go live.' : count.ready === 1 ? '1 course is ready to go live.' : `${count.ready} courses are ready to go live.`}</b>
            <span className={x.facts}>{count.progress} in progress · {count.live} live</span>
          </p>
        )}
      </header>

      {failed && (
        <div className={`${g.glass} ${g.note}`} role="alert">
          <span className={g.down}>The setup list didn’t load.</span>
          <button type="button" onClick={load}>Try again</button>
        </div>
      )}
      {!rows && !failed && <div className={`${g.glass} ${x.skel}`} aria-busy="true" aria-label="Loading setups" />}

      {rows && (
        <div className={x.groups}>
          {groups.length === 0 && <section className={`${g.glass} ${x.card}`}><p className={x.empty}>{rows.length === 0 ? 'No courses in setup.' : 'Nothing matches.'}</p></section>}
          {groups.map(gr => (
            <section key={gr.key} className={`${g.glass} ${x.card}`} aria-label={gr.title}>
              <div className={x.chd}><h2>{gr.title}</h2><span className={x.n}>{gr.rows.length}</span><span className={x.sum}>{gr.hint}</span></div>
              <div className={x.lhd} aria-hidden="true"><span>Course</span><span>Setup</span><span>Next step</span><span>Waiting on</span><span>Days in setup</span><span /></div>
              {gr.rows.map(r => {
                const waiting = indexWaiting(r);
                return (
                  <div key={r.courseId} className={x.lrow}>
                    <div><Link className={x.nm} href={courseHref(r.courseId)}>{r.courseName}</Link></div>
                    <div>
                      <StatusDot plain status={r.live || r.readyAt ? 'ok' : 'neutral'} label={indexSetup(r)} />
                      <div className={x.bar} role="img" aria-label={r.live ? 'Live' : `${r.done} of ${r.total} setup steps done`}><i style={{ width: `${r.live ? 100 : (r.done / r.total) * 100}%` }} /></div>
                    </div>
                    <div><span className={x.lk}>Next step</span>{r.live ? <span className={x.muted}>None</span> : r.nextStep ?? <span className={x.muted}>None</span>}</div>
                    <div><span className={x.lk}>Waiting on</span>{waiting ? (waiting === 'Stripe' ? <StatusDot plain status="warn" label="Stripe" /> : waiting) : <span className={x.muted}>No one</span>}</div>
                    <div className={x.days}><span className={x.lk}>Days in setup</span>{daysSince(r.startedAt)}</div>
                    <div className={x.act}>{r.live && <Link className={x.lnk} href={`/admin/courses/${encodeURIComponent(r.courseId)}?tab=setup`}>Course page</Link>}</div>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      )}

      {adding && <CreateCourseDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

'use client';
// Pipeline (Cam 2026-12-05, "it's confusing that one course's life is split across two pages"): Inquiries and Onboarding
// are one list. On top, the next booked calls (soonest first) as a compact strip, with past calls folded under it. Below,
// every course in the pipeline grouped by stage:
//   Talking          outreach (Target, Contacted, Replied, Call booked) and the courses that came to us (New, Call
//                    booked, Follow-up), not yet said yes;
//   Setting up       said yes: no course yet (Create the course), a v2 setup in progress, or a course still in the old
//                    setup sheet (Onboarding's old list);
//   Ready to go live readyAt set AND nothing blocks AND not live (lib/setup-index, the same rule as course-golive).
// One Filter button narrows by stage (?stage=talking|setup|ready). Every row opens the course's one page
// (/admin/inquiries/<id>; a setup course by its course id, /admin/onboarding/<courseId>, which leads there or shows a
// course added by hand). /admin/onboarding and /admin/inquiries/all keep working, out of the menu.
// Data, all existing routes, none changed: /api/admin/outreach, /api/admin/outreach/calls, /api/admin/course-path?list=open,
// /api/admin/course-setup?list=1 (when setup v2 is on) and /api/admin/onboarding (the old setup's rows). Each route keeps
// its own role and area checks; the page only shows what they return, test courses as the old pages did.
import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import AdminSidebar from '@/components/admin/AdminSidebar';
import { profileStyles as s } from '@/components/admin/ProfileCard';
import { useAdminSession } from '@/lib/admin-session-context';
import { MANAGER_PLUS } from '@/lib/admin-roles';
import { OLD_SHEET_STATUSES } from '@/lib/course-path';
import { Dialog } from '../security/Dialog';
import g from '../admin-glass.module.css';
import iq from './inquiries.module.css';
import { api, useCanWrite, LoadError, useToast, dueLabel, dateLabel, whenLabel, directionLabel, ICON, Chevron, ExtIcon, type Res } from './shared';
import { AddCourse } from './AddCourse';
import { OPEN_GROUPS, openNext, openWho, type OpenRow } from './open-list';
import { setupV2On, loadSetupList, isReadyToGoLive, indexWaiting, type SetupListRow } from '../setup-v2';
import { courseHref } from '../onboarding/setup-page';
import { CreateCourseDialog } from '../onboarding/SetupDialogs';
import { STAGES, EMPTY, NO_CALLS, PARTIAL, NOTHING, type Stage } from './pipeline-terms';

type Next = { key: string; label: string; dueAt: string; due: boolean };
type Row = { id: string; courseName: string; town: string; kind: string; stage: string; last: string; next: Next; snoozedUntil: string | null; source: string | null; booksToday: string };
type Outreach = { stages: { key: string; label: string; hint: string; rows: Row[] }[]; dueToday: number; saidYesThisMonth: number; notNow: { id: string; courseName: string; town: string; recheckAt: string | null }[] };
type Who = { name: string; role: string; email: string; phone: string; decides: boolean };
export type CallRow = {
  id: string; inquiryId: string; courseName: string; town: string; scheduledAt: string; durationMin: number; direction: string;
  who: Who; stage: string; prepReady: boolean; notLogged: boolean; outcome: string; result: string | null; resultLabel: string | null;
  nextStep: string | null; followUpAt: string | null;
};
type Calls = { upcoming: CallRow[]; past: CallRow[]; calcomUrl: string | null };
/** A row of GET /api/admin/onboarding (the old setup's list), only what this page reads. */
type OldRow = { key: string; inquiryId: string | null; courseId: string | null; name: string; town: string; isTest: boolean; status: string | null; stage: string; next: string; overdue: boolean };
type Old = { rows: OldRow[] };
// Until outreach starts, every course on the list is test data: Platform activity's "Clear test inquiries" or the launch
// wipe removes what was added before this. The same moment as OUTREACH_START in lib/data-reset (a server file);
// scripts/admin-inquiries-page-test.ts keeps the two equal. The line goes away by itself after it.
const TEST_UNTIL = '2026-11-23T05:00:00Z';

type Filter = 'all' | Stage;
const FILTERS: [Filter, string][] = [['all', 'Everything'], ...STAGES.map((st): [Filter, string] => [st.key, st.label])];
const asFilter = (v: string | null): Filter => (FILTERS.some(f => f[0] === v) ? v as Filter : 'all');
/** How far along a course in talks is: the furthest first. */
const TALK_RANK: Record<string, number> = { followup: 0, call: 1, replied: 2, contacted: 3, lead: 4, target: 5 };
const CALLS_SHOWN = 3;

/** One line of the list, whichever route it came from. */
type PRow = { key: string; stage: Stage; name: string; town: string; href: string; mid: string; right: string; hot: boolean; test: boolean; rank: number; at: number };

function PipelineInner() {
  const router = useRouter();
  const params = useSearchParams();
  const filter = asFilter(params.get('stage'));
  const callsTab = params.get('tab') === 'calls'; // the old Calls tab's address: open every call
  const canWrite = useCanWrite();
  const session = useAdminSession();
  // As Onboarding's plus: manager+ with the Pipeline area (the POST) and the Courses area (Set live).
  const canCreate = MANAGER_PLUS.includes(session.role) && session.areas.includes('pipeline') && session.areas.includes('courses');
  const [o, setO] = useState<Res<Outreach> | null>(null);
  const [c, setC] = useState<Res<Calls> | null>(null);
  const [open, setOpen] = useState<OpenRow[] | null>(null);
  const [setup, setSetup] = useState<SetupListRow[] | null>(null);
  const [old, setOld] = useState<OldRow[] | null>(null);
  const [v2, setV2] = useState(false);
  const [partial, setPartial] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);
  const [allCalls, setAllCalls] = useState(callsTab);
  const [showPast, setShowPast] = useState(callsTab);
  const [showNotNow, setShowNotNow] = useState(false);
  const [toast, say] = useToast();

  const load = useCallback(async () => {
    setBusy(true);
    const on = await setupV2On();
    const [a, b, op, su, ob] = await Promise.all([
      api<Outreach>('/api/admin/outreach'), api<Calls>('/api/admin/outreach/calls'), api<{ rows: OpenRow[] }>('/api/admin/course-path?list=open'),
      on ? loadSetupList() : Promise.resolve([] as SetupListRow[]), api<Old>('/api/admin/onboarding'),
    ]);
    setV2(on); setO(a); setC(b); setOpen(op.ok ? op.data.rows : []); setSetup(su ?? []);
    // The old setup's rows, as Onboarding shows them below its v2 list: with v2 on, only a course not in a v2 setup, or
    // an inquiry mid-way through the old sheet. If the v2 list didn't load, they would double up, so leave them out.
    const v2Ids = new Set((su ?? []).map(r => r.courseId));
    setOld(!ob.ok || (on && !su) ? [] : on ? ob.data.rows.filter(r => (r.courseId ? !v2Ids.has(r.courseId) : OLD_SHEET_STATUSES.includes(r.status ?? ''))) : ob.data.rows);
    setPartial(!op.ok || (on && !su) || !ob.ok);
    setBusy(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const setFilter = (f: Filter) => router.replace(f === 'all' ? '/admin/inquiries' : `/admin/inquiries?stage=${f}`);
  const outreach = o?.ok ? o.data : null;
  const calls = c?.ok ? c.data : null;
  const loaded = !!o && open !== null && setup !== null && old !== null;

  const rows = useMemo<PRow[]>(() => {
    if (!outreach || !open || !setup || !old) return [];
    const out: PRow[] = [];
    const seen = new Set<string>();
    for (const st of outreach.stages) for (const r of st.rows) {
      seen.add(r.id);
      out.push({
        key: `o:${r.id}`, stage: 'talking', name: r.courseName, town: r.town, href: `/admin/inquiries/${r.id}`,
        mid: [st.label, r.last || 'Not contacted yet'].join(' · '),
        right: r.snoozedUntil ? `Snoozed until ${dateLabel(r.snoozedUntil)}` : `${r.next.label} · ${dueLabel(r.next.dueAt)}`,
        hot: r.next.due && !r.snoozedUntil, test: false, rank: TALK_RANK[st.key] ?? 6, at: Date.parse(r.next.dueAt) || 0,
      });
    }
    const openLabel = (k: OpenRow['stage']) => OPEN_GROUPS.find(gr => gr.key === k)?.label ?? '';
    for (const r of open) {
      seen.add(r.id);
      out.push({
        key: `p:${r.id}`, stage: r.stage === 'yes' ? 'setup' : 'talking', name: r.courseName, town: r.town, href: `/admin/inquiries/${r.id}`,
        mid: [openLabel(r.stage), openWho(r)].join(' · '), right: openNext(r), hot: r.stage === 'yes' || r.callDue, test: false,
        rank: r.stage === 'yes' ? 0 : TALK_RANK[r.stage] ?? 6, at: Date.parse(r.createdAt) || 0,
      });
    }
    for (const r of setup) {
      if (r.live) continue; // live: on Courses
      const ready = isReadyToGoLive(r);
      const waiting = indexWaiting(r);
      out.push({
        key: `s:${r.courseId}`, stage: ready ? 'ready' : 'setup', name: r.courseName, town: '', href: courseHref(r.courseId),
        mid: ready ? `${r.done} of ${r.total} steps · ready since ${dateLabel(r.readyAt!)}` : [`${r.done} of ${r.total} steps`, waiting ? `waiting on ${waiting}` : ''].filter(Boolean).join(' · '),
        right: ready ? 'Set live' : r.nextStep ?? 'None', hot: ready, test: false,
        rank: 1, at: Date.parse(r.startedAt) || 0,
      });
    }
    for (const r of old) {
      if (r.inquiryId && seen.has(r.inquiryId)) continue;
      out.push({
        key: `x:${r.key}`, stage: 'setup', name: r.name, town: r.town,
        // The old record keeps its page; a course built by hand the old way has only Onboarding's old list.
        href: r.inquiryId ? `/admin/inquiries/${r.inquiryId}` : '/admin/onboarding',
        mid: `${r.stage} · old setup`, right: r.next, hot: r.overdue, test: r.isTest, rank: 2, at: 0,
      });
    }
    return out.sort((a, b) => a.rank - b.rank || a.at - b.at);
  }, [outreach, open, setup, old]);

  const counts = useMemo(() => {
    const n: Record<Stage, number> = { talking: 0, setup: 0, ready: 0 };
    for (const r of rows) n[r.stage]++;
    return n;
  }, [rows]);
  const shown = STAGES.filter(st => filter === 'all' || filter === st.key).map(st => ({ ...st, rows: rows.filter(r => r.stage === st.key) }));

  const upcoming = useMemo(() => (calls ? [...calls.upcoming].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)) : []), [calls]);
  const callsShown = allCalls ? upcoming : upcoming.slice(0, CALLS_SHOWN);

  return (
    <>
      <AdminSidebar active="pipeline" />
      <main className={g.main}>
        <div className={iq.col}>
          <div className={`${g.head} ${iq.head}`}>
            <h1>Pipeline</h1>
            <span className={iq.tools}>
              <button type="button" className={`${iq.ibtn} ${filter !== 'all' ? iq.fon : ''}`} onClick={() => setFilterOpen(true)} aria-label={filter === 'all' ? 'Filter' : `Filter: ${FILTERS.find(f => f[0] === filter)?.[1]}`} title="Filter">
                <svg {...ICON}><path d="M4 5h16l-6 7.5V19l-4-2v-4.5z" /></svg>{filter !== 'all' && <i className={iq.fdot} />}
              </button>
              {canWrite && <button type="button" className={iq.ibtn} onClick={() => setAdding(true)} aria-label="Add a course" title="Add a course"><svg {...ICON}><path d="M12 5v14M5 12h14" /></svg></button>}
            </span>
          </div>

          {/* The next calls: a strip, soonest first; every call and past calls one tap away. */}
          {c && !c.ok && <LoadError error={c.error} status={c.status} retry={load} busy={busy} />}
          {calls && (
            <section className={`${g.glass} ${iq.sec}`} aria-label="Next calls">
              <div className={iq.st}><b>Next calls</b><span>{upcoming.length}</span>
                {calls.calcomUrl && <a className={`${s.lnk} ${iq.right}`} href={calls.calcomUrl} target="_blank" rel="noopener noreferrer">Open Cal.com <ExtIcon /></a>}
              </div>
              {upcoming.length === 0 && <p className={iq.empty}>{NO_CALLS}</p>}
              {callsShown.map(k => (
                <Link key={k.id} href={`/admin/inquiries/${k.inquiryId}`} className={`${iq.row} ${iq.calls}`}>
                  <span><b className={iq.b2}>{whenLabel(k.scheduledAt)}</b><small className={iq.s2}>{k.durationMin} min · {directionLabel(k.direction)}</small></span>
                  <span><b className={iq.b2}>{k.courseName}</b><small className={iq.s2}>{[k.who.name, k.who.role].filter(Boolean).join(' · ') || 'No name yet'}</small></span>
                  <span className={iq.soft}>{k.stage}</span>
                  <span className={`${iq.x} ${k.notLogged ? iq.late : ''}`}>
                    {k.notLogged ? 'Not logged' : <><i className={`${iq.dot} ${k.prepReady ? iq.dBrand : iq.dWarn}`} aria-hidden="true" /> {k.prepReady ? 'Prep ready' : 'Not prepared'}</>}
                  </span>
                </Link>
              ))}
              <p className={iq.foot} style={{ padding: '8px 12px 2px' }}>
                {upcoming.length > CALLS_SHOWN && <button type="button" aria-expanded={allCalls} onClick={() => setAllCalls(v => !v)}>{allCalls ? 'Show fewer' : `Show all ${upcoming.length}`}</button>}
                <button type="button" aria-expanded={showPast} onClick={() => setShowPast(v => !v)}>Past calls · {calls.past.length}</button>
              </p>
              {showPast && (
                <>
                  {calls.past.length === 0 && <p className={iq.empty}>No past calls.</p>}
                  {calls.past.map(k => (
                    <Link key={k.id} href={`/admin/inquiries/${k.inquiryId}`} className={`${iq.row} ${iq.calls}`}>
                      <span><b className={iq.b2}>{whenLabel(k.scheduledAt)}</b><small className={iq.s2}>{k.durationMin} min</small></span>
                      <span><b className={iq.b2}>{k.courseName}</b><small className={iq.s2}>{[k.who.name, k.who.role].filter(Boolean).join(' · ')}</small></span>
                      <span className={iq.soft}>{k.resultLabel ?? '—'}</span>
                      <span className={iq.x}>{[k.nextStep, k.followUpAt ? dateLabel(k.followUpAt) : ''].filter(Boolean).join(' · ') || '—'}</span>
                    </Link>
                  ))}
                </>
              )}
            </section>
          )}

          {o && !o.ok && <LoadError error={o.error} status={o.status} retry={load} busy={busy} />}
          {partial && loaded && (
            <div className={`${g.glass} ${g.note}`} role="alert">
              <span className={g.down}>{PARTIAL}</span>
              <button type="button" onClick={load} disabled={busy}>{busy ? 'Trying…' : 'Try again'}</button>
            </div>
          )}
          {!loaded && !(o && !o.ok) && <div className={`${g.glass} ${iq.skel}`} aria-busy="true" aria-label="Loading" />}

          {loaded && outreach && (
            <>
              {Date.now() < Date.parse(TEST_UNTIL) && <p className={iq.foot}>Courses added before Nov 23 are test data and get cleared.</p>}
              {rows.length === 0 && (
                <section className={`${g.glass} ${iq.sec}`}><p className={iq.empty} style={{ borderTop: 0 }}>
                  {NOTHING(canWrite)}
                </p></section>
              )}
              {rows.length > 0 && shown.filter(st => st.rows.length || filter === 'all' || filter === st.key).map(st => (
                <section key={st.key} className={`${g.glass} ${iq.sec}`} aria-label={st.label}>
                  <div className={iq.st}><i className={`${iq.dot} ${st.key === 'ready' ? iq.dOk : ''}`} aria-hidden="true" /><b>{st.label}</b><span>{st.rows.length}</span></div>
                  {st.rows.length === 0 && <p className={iq.empty}>{EMPTY[st.key]}</p>}
                  {st.rows.map(r => (
                    <Link key={r.key} href={r.href} className={iq.row}>
                      <span className={iq.n}><b>{r.name}</b>{r.town && <small>{r.town}</small>}{r.test && <small>Test</small>}</span>
                      <span className={iq.soft}>{r.mid}</span>
                      <span className={`${iq.x} ${r.hot ? iq.due : ''}`}>{r.right}</span>
                    </Link>
                  ))}
                </section>
              ))}
              <p className={iq.foot}>
                <span>{outreach.saidYesThisMonth === 1 ? '1 course' : `${outreach.saidYesThisMonth} courses`} said yes this month.</span>
                {outreach.notNow.length > 0 && <button type="button" aria-expanded={showNotNow} onClick={() => setShowNotNow(v => !v)}>Not now · {outreach.notNow.length}</button>}
                {/* The old board: bulk Send sheet and Archive, closed inquiries, the export. */}
                <Link href="/admin/inquiries/all">All inquiries ›</Link>
                {v2 && canCreate && <button type="button" onClick={() => setCreating(true)}>Add a course by hand</button>}
              </p>
              {showNotNow && outreach.notNow.length > 0 && (
                <section className={`${g.glass} ${iq.sec}`} aria-label="Not now">
                  <div className={iq.st}><b>Not now</b><span>{outreach.notNow.length}</span></div>
                  {outreach.notNow.map(n => (
                    <Link key={n.id} href={`/admin/inquiries/${n.id}`} className={iq.row}>
                      <span className={iq.n}><b>{n.courseName}</b>{n.town && <small>{n.town}</small>}</span>
                      <span />
                      <span className={iq.x}>{n.recheckAt ? `Recheck ${dateLabel(n.recheckAt)}` : 'No recheck date'}</span>
                    </Link>
                  ))}
                </section>
              )}
            </>
          )}
        </div>
      </main>
      {filterOpen && <FilterDialog value={filter} counts={counts} onClose={() => setFilterOpen(false)} onApply={f => { setFilter(f); setFilterOpen(false); }} />}
      {adding && <AddCourse onClose={() => setAdding(false)} onAdded={id => { setAdding(false); load(); say(id ? <>Added to Talking. <Link href={`/admin/inquiries/${id}`}>Open the course page</Link></> : 'Import done.'); }} />}
      {creating && <CreateCourseDialog onClose={() => { setCreating(false); load(); }} />}
      {toast}
    </>
  );
}

function FilterDialog({ value, counts, onClose, onApply }: { value: Filter; counts: Record<Stage, number>; onClose: () => void; onApply: (f: Filter) => void }) {
  const [f, setF] = useState(value);
  return (
    <Dialog labelId="iq-filter-t" onClose={onClose}>
      <h4 id="iq-filter-t">Filter</h4>
      <label className={iq.f}>Show
        <select value={f} onChange={e => setF(e.target.value as Filter)}>
          {FILTERS.map(([v, l]) => <option key={v} value={v}>{v === 'all' ? l : `${l} (${counts[v]})`}</option>)}
        </select>
      </label>
      <div className={s.line}>
        <button type="button" className={s.lnk} onClick={() => onApply('all')}>Clear</button>
        <span style={{ flex: 1 }} />
        <button type="button" className={`${s.btn} ${s.pri}`} onClick={() => onApply(f)}>Show</button>
      </div>
    </Dialog>
  );
}

export default function PipelinePage() {
  return (
    <Suspense fallback={null}>
      <PipelineInner />
    </Suspense>
  );
}

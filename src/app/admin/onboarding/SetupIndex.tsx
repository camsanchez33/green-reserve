'use client';

// Onboarding v2, PR 6 (lanes/build.md "Onboarding v2 — build plan": "/admin/onboarding becomes an index (x of 7,
// waiting on whom, days) that opens the Setup tab"). No actions: every action is on the course's Setup tab.
// Shown only when /api/admin/course-setup is on (page.tsx). The rows are the courses on /api/admin/onboarding that
// have a v2 setup (GET /api/admin/course-setup?courseId= answers 200); the owner's name comes from Golf Courses'
// profile (support+ with the Courses area), else "the owner". Days waiting: whole days since the setup started.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AdminSidebar from '@/components/admin/AdminSidebar';
import g from '../admin-glass.module.css';
import s from '../courses/courses.module.css';
import { loadSetupV2, waitingOn, daysSince } from '../setup-v2';

type ListRow = { key: string; courseId: string | null; name: string; town: string; isTest: boolean };
type Row = { id: string; name: string; town: string; isTest: boolean; done: number; total: number; who: string | null; live: boolean; days: number };

async function json<T>(url: string): Promise<T | null> {
  try { const r = await fetch(url, { cache: 'no-store' }); return r.ok ? ((await r.json()) as T) : null; } catch { return null; }
}

async function loadRows(): Promise<Row[] | null> {
  const list = await json<{ rows: ListRow[] }>('/api/admin/onboarding');
  if (!list) return null;
  const rows = await Promise.all(list.rows.filter(r => r.courseId).map(async (r): Promise<Row | null> => {
    const id = r.courseId!;
    const d = await loadSetupV2(id);
    if (!d) return null;
    const who = d.live || !d.progress.next ? null
      : waitingOn(d.progress, (await json<{ contact: { operatorName: string | null } | null }>(`/api/admin/courses/directory?id=${encodeURIComponent(id)}`))?.contact?.operatorName);
    return { id, name: r.name, town: r.town, isTest: r.isTest, done: d.progress.done, total: d.progress.total, who, live: d.live, days: daysSince(d.setup.startedAt) };
  }));
  return rows.filter((r): r is Row => !!r).sort((a, b) => b.days - a.days);
}

export function SetupIndex() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    const r = await loadRows();
    if (r) setRows(r); else setFailed(true);
  }, []);
  useEffect(() => { load(); }, [load]);
  const open = (id: string) => router.push(`/admin/courses/${encodeURIComponent(id)}?tab=setup`);

  return (
    <>
      <AdminSidebar active="inquiries" />
      <main className={g.main}>
        <div className={g.head}><h1>Onboarding</h1></div>
        {failed && (
          <div className={`${g.glass} ${g.note}`} role="alert">
            <span className={g.down}>The onboarding list didn’t load.</span>
            <button type="button" onClick={load}>Try again</button>
          </div>
        )}
        {!rows && !failed && <div className={`${g.glass} ${s.skel}`} aria-busy="true" aria-label="Loading onboarding" />}
        {rows && (
          <section className={`${g.glass} ${s.dir}`} aria-label="Courses in setup">
            {rows.length === 0 ? <p className={s.empty}>No courses in setup.</p> : (
              <table>
                <thead><tr><th>Course</th><th>Setup</th><th>Waiting on</th><th className={s.n}>Days waiting</th></tr></thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id} className={s.row} tabIndex={0} onClick={() => open(r.id)}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(r.id); } }}>
                      <td><Link className={s.cname} href={`/admin/courses/${encodeURIComponent(r.id)}?tab=setup`} onClick={e => e.stopPropagation()}>{r.name}</Link>{r.isTest && <span className={s.test}>Test</span>}<span className={s.csub}>{r.town || '—'}</span></td>
                      <td>{r.live ? 'Live' : `${r.done} of ${r.total}`}</td>
                      <td className={r.who ? undefined : s.muted}>{r.who ?? '—'}</td>
                      <td className={s.n}>{r.days}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}
      </main>
    </>
  );
}

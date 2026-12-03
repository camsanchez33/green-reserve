'use client';

// Onboarding v2, PR 6 (lanes/build.md "Onboarding v2 — build plan": "/admin/onboarding becomes an index (x of 7,
// waiting on whom, days) that opens the Setup tab"). No actions: every action is on the course's Setup tab.
// Shown only when /api/admin/course-setup is on (page.tsx), above today's onboarding list, so a course still in the
// old flow stays visible during the changeover. One read: GET ?list=1. Days waiting: whole days since setup started.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import g from '../admin-glass.module.css';
import s from '../courses/courses.module.css';
import { loadSetupList, indexWaiting, daysSince, type SetupListRow } from '../setup-v2';

/** Calls back with the v2 courses' ids once read, so today's list below leaves them out. */
export function SetupIndex({ onIds }: { onIds: (ids: string[]) => void }) {
  const router = useRouter();
  const [rows, setRows] = useState<SetupListRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    const r = await loadSetupList();
    if (!r) { setFailed(true); return; }
    setRows([...r].sort((a, b) => daysSince(b.startedAt) - daysSince(a.startedAt)));
    onIds(r.map(x => x.courseId));
  }, [onIds]);
  useEffect(() => { load(); }, [load]);
  const href = (id: string) => `/admin/courses/${encodeURIComponent(id)}?tab=setup`;

  if (failed) return (
    <div className={`${g.glass} ${g.note}`} role="alert">
      <span className={g.down}>The setup list didn’t load.</span>
      <button type="button" onClick={load}>Try again</button>
    </div>
  );
  if (!rows) return <div className={`${g.glass} ${s.skel}`} aria-busy="true" aria-label="Loading setups" />;
  return (
    <section className={`${g.glass} ${s.dir}`} aria-label="Courses in setup">
      {rows.length === 0 ? <p className={s.empty}>No courses in setup.</p> : (
        <table>
          <thead><tr><th>Course</th><th>Setup</th><th>Waiting on</th><th className={s.n}>Days waiting</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.courseId} className={s.row} tabIndex={0} onClick={() => router.push(href(r.courseId))}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); router.push(href(r.courseId)); } }}>
                <td><Link className={s.cname} href={href(r.courseId)} onClick={e => e.stopPropagation()}>{r.courseName}</Link></td>
                <td>{r.live ? 'Live' : `${r.done} of ${r.total}`}</td>
                <td className={indexWaiting(r) ? undefined : s.muted}>{indexWaiting(r) ?? '—'}</td>
                <td className={s.n}>{daysSince(r.startedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

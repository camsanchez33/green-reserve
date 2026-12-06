'use client';

// The interest form filled in again (MP-4e), on the one page per course (RETIRE-OLD-INQUIRY, Cam 2026-12-06): for an
// inquiry that is new or in review, what they sent that differs from what is on file. Nothing was overwritten; tick
// what is worth keeping and Apply, or Keep what we have. Both are the existing PATCH /api/admin/inquiries actions
// apply_resubmit / dismiss_resubmit (manager+, pipeline area). Support and up see it (the route sends it to them only).
import { useState } from 'react';
import { StatusDot } from '@/components/ui/StatusDot';
import type { CoursePath as PathData } from '@/lib/course-path-server';
import x from '../../onboarding/setup.module.css';
import { Card, Row } from '../../onboarding/SetupCourse';
import { api, dayLabel } from '../shared';

type R = NonNullable<PathData['resubmit']>;

export function Resubmit({ inquiryId, r, canWrite, onDone }: { inquiryId: string; r: R; canWrite: boolean; onDone: (m: string) => void }) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(r.diff.map(d => d.field)));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async (action: 'apply_resubmit' | 'dismiss_resubmit') => {
    setBusy(true); setErr('');
    const res = await api<{ applied: string[] }>('/api/admin/inquiries', { method: 'PATCH', body: { id: inquiryId, action, ...(action === 'apply_resubmit' ? { fields: [...picked] } : {}) } });
    setBusy(false);
    if (!res.ok) { setErr(res.error); return; }
    onDone(action === 'apply_resubmit' ? `Applied ${res.data.applied.length} ${res.data.applied.length === 1 ? 'change' : 'changes'}.` : 'Kept what we have.');
  };
  const toggle = (f: string) => setPicked(p => { const n = new Set(p); if (n.has(f)) n.delete(f); else n.add(f); return n; });
  const lead = !r.stored ? 'This one predates storing what was sent, so there is nothing to compare.'
    : r.diff.length === 0 ? 'Nothing they sent differs from what is on file.'
    : 'Nothing was overwritten. Tick what is worth keeping.';
  return (
    <Card title="They sent the form again" sum={<StatusDot plain status="warn" label={dayLabel(r.at)} />}
      foot={canWrite ? <>
        {r.diff.length > 0 && <button type="button" className={x.ghost} disabled={busy || picked.size === 0} onClick={() => run('apply_resubmit')}>{busy ? 'Saving…' : `Apply ${picked.size} ${picked.size === 1 ? 'change' : 'changes'}`}</button>}
        <button type="button" className={x.lnk} disabled={busy} onClick={() => run('dismiss_resubmit')}>{r.diff.length > 0 ? 'Keep what we have' : 'Got it'}</button>
        {err && <span className={x.badc} role="alert">{err}</span>}
      </> : undefined}>
      <p className={`${x.msg} ${x.muted}`} style={{ paddingTop: 10 }}>{lead}{r.stored && !r.verified ? ' Sent under a different email than the one on file, so it may not be the course: treat it as unverified.' : ''}</p>
      {r.diff.map(d => (
        <Row key={d.field} k={canWrite ? <label><input type="checkbox" checked={picked.has(d.field)} onChange={() => toggle(d.field)} /> {d.label}</label> : d.label} className={x.wide}>
          {d.to}<br /><small>Was: {d.from || 'blank'}</small>
        </Row>
      ))}
    </Card>
  );
}

'use client';
// /admin/inquiries/[id] — one course, by its inquiry. One page per course (Cam 2026-12-04): for every course of the new
// setup this is THE page it is worked on, from first contact to live (CoursePath), whether it is still in outreach,
// wrote in, booked a demo or is in setup. The address is the one Onboarding, Golf courses, Messages, the checks and the
// emails already link to, so no link breaks. An inquiry whose course was built the old way (from its setup sheet, no
// CourseSetup) keeps the old record (InquiryRecord), untouched; so does an id this login can't read here, where the
// record shows its own loading and errors.
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import AdminSidebar from '@/components/admin/AdminSidebar';
import type { CoursePath as PathData } from '@/lib/course-path-server';
import g from '../../admin-glass.module.css';
import iq from '../inquiries.module.css';
import InquiryRecord from './InquiryRecord';
import { CoursePath } from './CoursePath';
import { api, LoadError, type Res } from '../shared';

function Pick() {
  const { id } = useParams() as { id: string };
  const [r, setR] = useState<Res<PathData> | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    setR(await api<PathData>(`/api/admin/course-path?inquiryId=${encodeURIComponent(id)}`));
    setBusy(false);
  }, [id]);
  useEffect(() => { setR(null); load(); }, [load]);

  if (r && ((r.ok && r.data.era === 'old') || (!r.ok && r.status === 404))) return <InquiryRecord />;
  if (r && r.ok) return <CoursePath key={id} inquiryId={id} initial={r.data} />;
  return (
    <>
      <AdminSidebar active="pipeline" />
      <main className={g.main}>
        <div className={iq.col}>
          {!r && <div className={`${g.glass} ${iq.skel}`} aria-busy="true" aria-label="Loading the course" />}
          {r && !r.ok && <LoadError error={r.error} status={r.status} retry={load} busy={busy} />}
        </div>
      </main>
    </>
  );
}

export default function InquiryPage() {
  return (
    <Suspense fallback={null}>
      <Pick />
    </Suspense>
  );
}

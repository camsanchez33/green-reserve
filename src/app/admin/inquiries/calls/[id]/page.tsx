'use client';
// /admin/inquiries/calls/[id] — one call. One page per course (Cam 2026-12-04): a call is worked on its course's page
// (the call guide, the notes under each topic, how it went), so this address only finds the call's course and goes
// there. It stays because older links and emails point at it. Data: GET /api/admin/outreach/calls/[id].
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import AdminSidebar from '@/components/admin/AdminSidebar';
import g from '../../../admin-glass.module.css';
import iq from '../../inquiries.module.css';
import { api, LoadError, type Res } from '../../shared';

function CallInner() {
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const [r, setR] = useState<Res<{ inquiryId: string }> | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    const res = await api<{ inquiryId: string }>(`/api/admin/outreach/calls/${encodeURIComponent(id)}`);
    setBusy(false);
    if (res.ok && res.data.inquiryId) { router.replace(`/admin/inquiries/${encodeURIComponent(res.data.inquiryId)}`); return; }
    setR(res);
  }, [id, router]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <AdminSidebar active="pipeline" />
      <main className={g.main} aria-busy={!r}>
        <div className={iq.col}>
          {!r && <div className={`${g.glass} ${iq.skel}`} aria-label="Loading the call" />}
          {r && !r.ok && <LoadError error={r.error} status={r.status} retry={load} busy={busy} />}
        </div>
      </main>
    </>
  );
}

export default function CallPage() {
  return (
    <Suspense fallback={null}>
      <CallInner />
    </Suspense>
  );
}

'use client';

// /admin/onboarding/<courseId> — a course opened from Onboarding. One page per course (Cam 2026-12-04): the course's
// page is /admin/inquiries/<its inquiry>, so a course that came from an inquiry goes there. A course added by hand has
// no inquiry: the same page shows here with its setup only.
// Gated like /admin/onboarding: the admin layout's session, then each route's own role and area checks.
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import AdminSidebar from '@/components/admin/AdminSidebar';
import type { CoursePath as PathData } from '@/lib/course-path-server';
import g from '../../admin-glass.module.css';
import { CoursePath } from '../../inquiries/[id]/CoursePath';
import { api } from '../../inquiries/shared';

export default function OnboardingCoursePage() {
  const { courseId } = useParams() as { courseId: string };
  const router = useRouter();
  const [mode, setMode] = useState<'loading' | 'here'>('loading');
  useEffect(() => {
    let off = false;
    api<PathData>(`/api/admin/course-path?courseId=${encodeURIComponent(courseId)}`).then(r => {
      if (off) return;
      if (r.ok && r.data.id) router.replace(`/admin/inquiries/${encodeURIComponent(r.data.id)}`);
      else setMode('here'); // by hand, not found or not allowed: the page says which
    });
    return () => { off = true; };
  }, [courseId, router]);
  if (mode === 'loading') return <><AdminSidebar active="inquiries" /><main className={g.main} aria-busy="true" /></>;
  return <CoursePath key={courseId} courseId={courseId} />;
}

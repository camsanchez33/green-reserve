'use client';
// Onboarding v2, PRs 4+5: the owner's setup frame (session required: src/middleware.ts guards /dashboard/*). The frame
// is components/dashboard/setup/SetupFrame; it sends the login to /dashboard while the setup API answers 404
// (SETUP_V2_ON off, or a course with no CourseSetup row). Not in shell-paths: the frame draws its own rail.
import { Suspense } from 'react';
import SetupFrame from '@/components/dashboard/setup/SetupFrame';
import { DashboardRouteSkeleton } from '@/components/dashboard/PageSkeletons';

export default function SetupPage() {
  return <Suspense fallback={<DashboardRouteSkeleton />}><SetupFrame /></Suspense>;
}

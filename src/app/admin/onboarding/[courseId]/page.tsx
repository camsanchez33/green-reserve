'use client';

// Onboarding v2 (Cam 2026-12-03: "One course's onboarding lives on its own page under Onboarding"): /admin/onboarding/<courseId>.
// Gated like /admin/onboarding: the admin layout's session, then each route's own role and area checks (the page only hides).
import { useParams } from 'next/navigation';
import { SetupCourse } from '../SetupCourse';

export default function OnboardingCoursePage() {
  const { courseId } = useParams() as { courseId: string };
  return <SetupCourse key={courseId} courseId={courseId} />;
}

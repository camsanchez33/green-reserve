// Onboarding v2, PR 4: the public setup-link landing (/setup?t=…). No session. Not found while SETUP_V2_ON is off.
// It wears the course dashboard's look (Charcoal by default, the look switch in its rail), because the next page is the
// setup frame. The look cookie lives on /dashboard, so this page starts in Charcoal.
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { setupV2Switch } from '@/lib/onboarding-switch';
import { STAFF_LOOK_CLASS } from '@/lib/staff-fonts';
import SetupPassword from '@/components/dashboard/setup/SetupPassword';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Set up your course', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default function SetupLinkPage() {
  if (!setupV2Switch.isOn()) notFound();
  return (
    <div className={STAFF_LOOK_CLASS}>
      <div className="op-look" data-theme="dark">
        <Suspense><SetupPassword /></Suspense>
      </div>
    </div>
  );
}

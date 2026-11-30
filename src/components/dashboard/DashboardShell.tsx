'use client';
// SHELL-SPEED (Cam 2026-11-30, "it feels like you clicked it"): the sidebar used to live inside each of 13 pages, so
// every tap remounted it and it read six things again (assistant, announcements, agreement status, course, my
// courses, unread count). The layout now renders it ONCE, here, around every page that wears it; it stays mounted
// through soft navigations, and the route's loading outline (app/dashboard/loading.tsx) shows beside it.
//
// Pages without the sidebar (sign-in, 2fa, password pages, verify, onboarding, sign, the printable starter sheet) are
// left exactly as they were: shell-paths.ts is an allow list. src/middleware.ts still decides who is signed in.
import { useRef } from 'react';
import { usePathname } from 'next/navigation';
import OperatorSidebar from '@/components/OperatorSidebar';
import { shellPathKey } from '@/components/dashboard/shell-paths';
import { ShellContext, type ShellApi } from '@/components/dashboard/shell-context';

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const key = shellPathKey(usePathname());
  const api = useRef<ShellApi>({ alert: { current: null } }).current;
  if (!key) return <>{children}</>;
  return (
    <ShellContext.Provider value={api}>
      {/* The page wrapper every dashboard page used to draw for itself; each page is now its flex-1 child. */}
      <div className="flex flex-col min-h-screen md:h-screen bg-page md:overflow-hidden print:h-auto print:overflow-visible">
        <OperatorSidebar active={key.nav} />
        {children}
      </div>
    </ShellContext.Provider>
  );
}

'use client';
// SHELL-SPEED (Cam 2026-11-30, "it feels like you clicked it"): the sidebar used to live inside each of 13 pages, so
// every tap remounted it and it read six things again (assistant, announcements, agreement status, course, my
// courses, unread count). The layout now renders it ONCE, here, around every page that wears it; it stays mounted
// through soft navigations, and the route's loading outline (app/dashboard/loading.tsx) shows beside it.
//
// Pages without the sidebar (sign-in, 2fa, password pages, verify, onboarding, sign, the printable starter sheet) are
// left exactly as they were: shell-paths.ts is an allow list. src/middleware.ts still decides who is signed in.
// #794 (review of #798): the counter tablet's idle lock (TabletIdle) is mounted here on EVERY session-gated page,
// sidebar or not (lib/dashboard-public, the middleware's own list), so a tablet login or PIN session on the setup
// frame, sign or the starter sheet is renewed while used and locks at 7 minutes like everywhere else.
import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import OperatorSidebar from '@/components/OperatorSidebar';
import { shellPathKey } from '@/components/dashboard/shell-paths';
import TabletIdle from '@/components/dashboard/TabletIdle';
import { isGatedDashboardPath } from '@/lib/dashboard-public';
import { ShellContext, type ShellApi, type ShellRefresh, SHELL_REFRESH_EVENT, PATH_REFRESH_MS, FOCUS_REFRESH_MS } from '@/components/dashboard/shell-context';

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const key = shellPathKey(pathname);
  const gated = isGatedDashboardPath(pathname);
  const api = useRef<ShellApi>({ alert: { current: null } }).current;

  // The rail's re-reads (shell-context SHELL_REFRESH_EVENT): on a path change (all of it at most once a minute), and
  // whenever the window comes back into focus or the tab is shown again.
  const lastPath = useRef(pathname);
  const lastAll = useRef(Date.now());
  useEffect(() => {
    const send = (detail: ShellRefresh) => window.dispatchEvent(new CustomEvent<ShellRefresh>(SHELL_REFRESH_EVENT, { detail }));
    const was = lastPath.current; lastPath.current = pathname;
    if (was === pathname) return;
    const all = Date.now() - lastAll.current >= PATH_REFRESH_MS;
    if (all) lastAll.current = Date.now();
    send({ all, left: was });
  }, [pathname]);
  useEffect(() => {
    let lastBack = 0;
    const back = () => {
      if (document.visibilityState === 'hidden' || Date.now() - lastBack < FOCUS_REFRESH_MS) return; // focus and "shown" come together
      lastBack = Date.now(); lastAll.current = lastBack;
      window.dispatchEvent(new CustomEvent<ShellRefresh>(SHELL_REFRESH_EVENT, { detail: { all: true, left: null } }));
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => { window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back); };
  }, []);
  if (!key) return <>{gated && <TabletIdle />}{children}</>;
  return (
    <ShellContext.Provider value={api}>
      {/* The page wrapper every dashboard page used to draw for itself; each page is now its flex-1 child. */}
      <div className="flex flex-col min-h-screen md:h-screen bg-page md:overflow-hidden print:h-auto print:overflow-visible">
        {gated && <TabletIdle />}
        <OperatorSidebar active={key.nav} />
        {children}
      </div>
    </ShellContext.Provider>
  );
}

'use client';
// SHELL-SPEED (Cam 2026-11-30): the sidebar is rendered once by the dashboard layout (DashboardShell), so a page can
// no longer hand it props. The one thing a page told it, what "Course alert" does there (the tee sheet opens its alert
// pop-up in place; every other page goes to the tee sheet), is registered here instead.
import { createContext, useContext, useEffect, useRef } from 'react';

export type ShellApi = { alert: { current: (() => void) | null } };
export const ShellContext = createContext<ShellApi | null>(null);

/** While the calling page is mounted, the sidebar's "Course alert" runs `fn` instead of going to the tee sheet. */
export function useCourseAlertClick(fn: (() => void) | undefined) {
  const shell = useContext(ShellContext);
  const latest = useRef(fn);
  latest.current = fn;
  const has = !!fn;
  useEffect(() => {
    if (!shell || !has) return;
    const run = () => latest.current?.();
    shell.alert.current = run;
    // Only clear our own: the next page may already have put its handler in.
    return () => { if (shell.alert.current === run) shell.alert.current = null; };
  }, [shell, has]);
}

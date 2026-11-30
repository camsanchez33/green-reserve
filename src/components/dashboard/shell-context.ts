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

// Review fix (SHELL-SPEED): the rail no longer remounts on every tap, so what it shows would never be read again in a
// long session. DashboardShell sends this signal; the rail, the announcement bar and the agreement notice re-read
// (fresh) on it. `all`: the window came back (focus / tab shown) or the path changed and a minute has passed since the
// last full re-read. `left`: the path just left, for re-reads a page's own work calls for (Support → unread count,
// Settings → the course's name and colour, Sign → the agreement status).
export const SHELL_REFRESH_EVENT = 'gr:shell-refresh';
export type ShellRefresh = { all: boolean; left: string | null };
export const PATH_REFRESH_MS = 60_000;
export const FOCUS_REFRESH_MS = 5_000;

/** Run `fn` on each shell refresh signal. */
export function useShellRefresh(fn: (r: ShellRefresh) => void) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const on = (e: Event) => latest.current((e as CustomEvent<ShellRefresh>).detail);
    window.addEventListener(SHELL_REFRESH_EVENT, on);
    return () => window.removeEventListener(SHELL_REFRESH_EVENT, on);
  }, []);
}

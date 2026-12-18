// The /dashboard paths that need no session (src/middleware.ts lets them through; every other /dashboard path needs a
// live email login or a counter PIN session). Pure and edge-safe: the middleware and the dashboard shell both read
// this one list, so the shell's idle lock (#794, components/dashboard/TabletIdle) runs on exactly the gated pages.
export const DASHBOARD_PUBLIC = [
  '/dashboard/login',
  '/dashboard/2fa',
  '/dashboard/forgot-password',
  '/dashboard/reset-password',
  '/dashboard/verify',
  '/dashboard/onboarding',
  // COUNTER-MODE part 3: the counter tablet's PIN pad (its own route checks the device cookie).
  '/dashboard/counter',
];

export function isDashboardPublic(pathname: string): boolean {
  return DASHBOARD_PUBLIC.some(p => pathname === p || pathname.startsWith(p + '/'));
}

/** A /dashboard page that only a session opens (middleware's gate): where the counter tablet's idle lock runs. */
export function isGatedDashboardPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) && !isDashboardPublic(pathname);
}

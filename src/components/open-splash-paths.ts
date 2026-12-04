// OPEN-SMOOTH (Cam 2026-12-04): which full page loads open on the splash (src/components/OpenSplash.tsx). Pure, so
// scripts/open-splash-test.ts runs exactly this.
import { shellPathKey } from '@/components/dashboard/shell-paths';

export type SplashArea = 'dashboard' | 'admin';

/** The admin's sign-in pages: they render with no session and no rail, so they never open on the splash. */
export const ADMIN_SIGN_IN_PATHS = ['/admin/login', '/admin/cam', '/admin/forgot-password', '/admin/set-password'] as const;

/**
 * Does a full page load of `pathname` open on the splash? Only a page that wears the shell (the sidebar): in the
 * dashboard the pages shell-paths.ts names; in the admin every page under /admin except the sign-in pages.
 */
export function splashFor(area: SplashArea, pathname: string | null): boolean {
  if (!pathname) return false;
  if (area === 'dashboard') return shellPathKey(pathname) !== null;
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p !== '/admin' && !p.startsWith('/admin/')) return false;
  return !ADMIN_SIGN_IN_PATHS.some(a => p === a || p.startsWith(a + '/'));
}

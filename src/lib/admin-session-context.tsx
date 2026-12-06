'use client';
// MP-11a (ADMIN_V4 V4-7, LAW rule 2): the admin session is resolved ONCE, in
// admin/layout.tsx, and read here by every page and the sidebar. Before this,
// thirteen pages each fetched /api/admin/session, awaited it, then fetched
// their data — two round trips and a blank flash per page load — and six of
// them ended the check with .catch(() => router.push('/admin/login')), so a
// transient network failure ejected you mid-task.
//
// The provider is also the guard. The auth pages live under /admin too, so the
// layout cannot redirect blindly; the provider knows the pathname and lets
// those through with no session.

import { createContext, useContext, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LOGIN_SESSION_ENDED } from '@/lib/admin-fetch';
import type { AdminArea } from '@/lib/admin-areas';

export interface AdminSessionView {
  adminId: string;
  email: string;
  name: string;
  role: string;
  /** This session presented a second factor (owner sign-in). */
  mfa: boolean;
  /** AW-11: the areas this person can open (lib/admin-areas.ts). The menu hides the rest; the routes refuse them. */
  areas: AdminArea[];
  /** My profile (Cam 2026-11-15): when this person's password in force was set, ISO 8601; null = unknown
   *  (set before AdminUser.passwordChangedAt existed, or the read failed). The page hides the row then. */
  passwordChangedAt: string | null;
}

// The pages that render with NO session (they are how you get one), /admin/cam the owner's (OWNER-DOOR-IN-APP), live
// in owner-door.ts so the admin layout's server redirect (OWNER-DEVICE-REDIRECT) reads the same list.
import { OWNER_SIGN_IN, isAdminAuthPath } from '@/lib/owner-door';
export { OWNER_SIGN_IN, isAdminAuthPath };

const Ctx = createContext<AdminSessionView | null>(null);

export function AdminSessionProvider({ session, unavailable, signedOutHref, children }: {
  session: AdminSessionView | null;
  /** Where a signed-out visitor goes instead of the employee login (set only for an approved owner device). */
  signedOutHref?: string;
  /** The DB could not be reached while resolving the session — NOT "no session". */
  unavailable: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const authPage = isAdminAuthPath(pathname);
  const mustRedirect = !authPage && !unavailable && !session;
  // OWNER-DOOR-IN-APP (review): the owner never lands on the employee login, which refuses them. A page's own "Sign in"
  // link points there; the owner (a stale owner session still in context after a soft navigation, or an approved owner
  // device on a hard one) is sent on to the owner's sign-in. An employee on any other browser is never moved.
  // OWNER-DEVICE-REDIRECT: a hard load from an approved owner device is already a server redirect (admin layout);
  // this stays for soft navigations, which reuse the layout without re-running it.
  const ownerAtEmployeeDoor = !!pathname && (pathname === '/admin/login' || pathname.startsWith('/admin/login/')) && (session?.role === 'owner' || !!signedOutHref);

  useEffect(() => {
    if (mustRedirect) router.replace(signedOutHref ?? LOGIN_SESSION_ENDED);
    else if (ownerAtEmployeeDoor) router.replace(signedOutHref ?? OWNER_SIGN_IN);
  }, [mustRedirect, ownerAtEmployeeDoor, signedOutHref, router]);

  if (authPage) return <Ctx.Provider value={session}>{children}</Ctx.Provider>;

  // A Postgres blip used to log every admin out (the session check 401'd and
  // the page redirected). It is a visible error with a retry now — the cookie
  // is still perfectly good.
  if (unavailable) {
    return (
      <div className="min-h-screen bg-paper flex items-center justify-center p-6">
        <div className="bg-white border border-bad/20 rounded-lg px-6 py-5 max-w-sm text-center">
          <div className="text-sm font-medium text-bad mb-1">Couldn&apos;t confirm your session</div>
          <p className="text-xs text-ink-muted mb-4">The database didn&apos;t answer. You are still signed in — this is not a sign-out.</p>
          <button onClick={() => window.location.reload()} className="px-4 py-2 bg-pine hover:bg-pine-hover text-white text-sm font-medium rounded-md transition-colors">Retry</button>
        </div>
      </div>
    );
  }

  if (!session) return null; // redirecting

  return <Ctx.Provider value={session}>{children}</Ctx.Provider>;
}

/** The session the layout resolved, or null — for the sign-in pages, which render without the guard. */
export function useOptionalAdminSession(): AdminSessionView | null {
  return useContext(Ctx);
}

/** The signed-in admin. Only call from pages inside the guard — never on an auth page. */
export function useAdminSession(): AdminSessionView {
  const s = useContext(Ctx);
  if (!s) throw new Error('useAdminSession() used outside the admin session guard');
  return s;
}

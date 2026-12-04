// Auth protection for /dashboard/* is handled by src/middleware.ts.
// That middleware excludes public paths like /dashboard/login before checking
// the session — a layout cannot do this because it cannot read the current path.
// SHELL-SPEED (Cam 2026-11-30): the sidebar (and with it AnnouncementBanner, AgreementNotice, the assistant and the
// toasts) is rendered once here, through DashboardShell, and only on the pages it names (components/dashboard/
// shell-paths.ts); login, forgot-password and the other pages without it get no sidebar, but they still render
// inside this layout and under app/dashboard/loading.tsx (whose outline draws nothing on them).
import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { STAFF_LOOK_CLASS } from '@/lib/staff-fonts';
import { OP_THEME_COOKIE, readOpTheme } from '@/lib/op-theme';
import { PWA_APPS, PWA_SCOPES, PWA_THEME_COLOR, pwaKilled } from '@/lib/pwa';
import PwaRegister from '@/components/pwa/PwaRegister';
import DashboardShell from '@/components/dashboard/DashboardShell';
import OpenSplash from '@/components/OpenSplash';
// CHARCOAL-1 (Cam 2026-11-12): the dashboard wears the site's type (EB Garamond + Libre Franklin, from the root layout), as the admin does; Geist is gone.

// PWA install (Cam 2026-11-24): the dashboard is an installable app (scope /dashboard); only this layout and the
// admin's link a manifest (through PwaRegister) and register the service worker, so golfer pages and the homepage are untouched.
export const metadata: Metadata = { robots: { index: false, follow: false } };
// The browser bar follows the look (op-theme cookie); ThemeSwitch updates it live through setOpTheme.
export async function generateViewport(): Promise<Viewport> {
  const theme = readOpTheme((await cookies()).get(OP_THEME_COOKIE)?.value);
  return { themeColor: PWA_THEME_COLOR[theme] };
}
// The staff wrapper (src/lib/staff-fonts.ts) is only a hook. data-theme is the
// look (CHARCOAL-1: charcoal by default, Light the switch), read from this browser's
// cookie so the first paint is already in the right look.
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const theme = readOpTheme((await cookies()).get(OP_THEME_COOKIE)?.value);
  return <div className={STAFF_LOOK_CLASS}><OpenSplash area="dashboard" /><div className="op-look" data-theme={theme}><DashboardShell>{children}</DashboardShell></div><PwaRegister scope={PWA_SCOPES.dashboard} killed={pwaKilled()} manifest={PWA_APPS.dashboard.manifest} appTitle={PWA_APPS.dashboard.title} splash="dashboard" /></div>;
}

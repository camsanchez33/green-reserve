import type { Metadata, Viewport } from 'next';
import { resolveAdminSession, AdminSessionUnavailable } from '@/lib/admin-session';
import { AdminSessionProvider, type AdminSessionView } from '@/lib/admin-session-context';
import { effectiveAreas } from '@/lib/admin-areas';
import { prisma } from '@/lib/prisma';
import { STAFF_LOOK_CLASS } from '@/lib/staff-fonts';
import StepUpDialog from '@/components/admin/StepUpDialog';
import ReasonDialog from '@/components/admin/ReasonDialog';
import { ADMIN_THEME } from '@/components/admin/admin-theme';
import glass from './admin-glass.module.css';
import { PWA_APPS, PWA_SCOPES, PWA_THEME_COLOR, pwaKilled } from '@/lib/pwa';
import PwaRegister from '@/components/pwa/PwaRegister';
import { cookies } from 'next/headers';
import { DEVICE_COOKIE } from '@/lib/owner-session';

// ADMIN-REDO (Cam 2026-11-11): glass, EB Garamond + Libre Franklin (the root layout's fonts — ADMIN-C's Inter and
// its .admin-look mapping are gone). UI-STYLE (Cam 2026-11-26): neutral Apple-style glass on a flat page, no ribbons.

// PWA install (Cam 2026-11-24): the admin is an installable app (scope /admin). OWNER-DOOR-IN-APP (Cam 2026-12-04):
// the owner's sign-in is /admin/cam, inside that scope, so the installed app signs the owner in (an installed app on
// iPhone/iPad keeps its own cookies, so a Safari sign-in at the old /cam never reached it).
export const metadata: Metadata = { robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: PWA_THEME_COLOR.admin };
// Reads the session cookie on every request — never cache this shell.
export const dynamic = 'force-dynamic';
// The owner's own install of the admin app (OWNER-DOOR-IN-APP): linked only from the owner's sign-in page, it opens
// at /admin/cam, so a signed-out launch lands on the owner's door. Same scope, its own id.
const OWNER_MANIFEST = '/admin-owner.webmanifest';

// MP-11a (LAW rule 2): the ONE place the admin session is resolved. Every page
// and the sidebar read it from context; none of them fetches
// /api/admin/session any more. Auth pages under /admin pass through the
// provider ungated (see admin-session-context).
//
// Soft navigations reuse this layout without re-running it, so a sign-in must
// hard-navigate (window.location.assign) for the new cookie to be read — the
// login pages do.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  let session: AdminSessionView | null = null;
  let unavailable = false;
  try {
    const s = await resolveAdminSession();
    if (s) {
      // My profile (Cam 2026-11-15): only this person's own row, only this one field. A display date, so
      // a failed read shows no date (logged) rather than taking down the whole admin shell.
      const row = await prisma.adminUser.findUnique({ where: { id: s.adminId }, select: { passwordChangedAt: true } })
        .catch(err => { console.error(JSON.stringify({ ev: 'admin_layout.password_date_unavailable', error: err instanceof Error ? err.message : String(err) })); return null; });
      session = { adminId: s.adminId, email: s.email, name: s.name, role: s.role, mfa: s.mfa === true, areas: effectiveAreas(s.role, s.areas ?? null), passwordChangedAt: row?.passwordChangedAt?.toISOString() ?? null };
    }
  } catch (err) {
    // A DB blip is not "no session" — the provider shows a retry, not a login.
    if (err instanceof AdminSessionUnavailable) unavailable = true;
    else throw err;
  }
  // OWNER-DOOR-IN-APP (review): a browser holding the owner's approved-device cookie (httpOnly; set only after the
  // owner's password on an approved device) is sent to the owner's sign-in when signed out, not the employee door,
  // so the installed app never strands the owner. Only its presence is read; it is still checked at sign-in.
  const ownerDevice = !session && !!(await cookies()).get(DEVICE_COOKIE)?.value;
  return (
    <AdminSessionProvider session={session} unavailable={unavailable} ownerDevice={ownerDevice}>
      {/* staff-look is display:contents (a hook only), so the glass shell is its own box inside it. */}
      <div className={STAFF_LOOK_CLASS}>
      <div className={glass.shell} data-theme={ADMIN_THEME} data-admin-shell="">
        {children}
        {/* AW-1c: only the owner is ever asked to confirm a risky action. */}
        {session?.role === 'owner' && <StepUpDialog />}
        {/* BRAIN-1a: anyone signed in may be asked why (money, access, deletes). */}
        {session && <ReasonDialog />}
      </div>
      <PwaRegister scope={PWA_SCOPES.admin} killed={pwaKilled()} manifest={PWA_APPS.admin.manifest} appTitle={PWA_APPS.admin.title} splash="admin" ownerManifest={OWNER_MANIFEST} />
      </div>
    </AdminSessionProvider>
  );
}

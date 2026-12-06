// OWNER-DEVICE-REDIRECT (Cam 2026-12-06: the admin app "always locks out my owner account"). Which admin pages
// render with no session, and where a signed-out request goes instead of the employee sign-in. Pure (no server or
// client imports) so the admin layout (server), the session provider (client) and the tests share one copy.

/** The owner's sign-in (AW-1; OWNER-DOOR-IN-APP, Cam 2026-12-04), inside the installable admin app's scope. */
export const OWNER_SIGN_IN = '/admin/cam';

/** Pages that must render with NO session — they are how you get one. */
export const ADMIN_AUTH_PATHS = ['/admin/login', '/admin/forgot-password', '/admin/set-password', OWNER_SIGN_IN];

const under = (pathname: string, p: string) => pathname === p || pathname.startsWith(p + '/');

export function isAdminAuthPath(pathname: string | null): boolean {
  return !!pathname && ADMIN_AUTH_PATHS.some(p => under(pathname, p));
}

/** Request headers middleware sets for every /admin request (any client-sent copy is dropped there). */
export const ADMIN_PATH_HEADER = 'x-gr-admin-path';
export const ADMIN_SOURCE_APP_HEADER = 'x-gr-admin-source-app';

/**
 * Where the admin layout sends a request with a real server redirect, or null to render as usual. Only a signed-out
 * request from an approved owner device (isApprovedOwnerDevice(): looked up server-side, approved, not revoked, owner
 * still active) is moved, and only from a page that would show the employee sign-in: /admin/login itself, or any
 * other non-sign-in admin page (signed out, those go to the employee sign-in). The other sign-in pages (the owner's
 * door, forgot and set password) render as they are. ?source=app (the installed app's launch) is carried over.
 * The caller passes approvedOwnerDevice=false whenever there is a session or the session read failed.
 */
export function ownerDoorRedirect(input: { path: string | null; sourceApp: boolean; approvedOwnerDevice: boolean }): string | null {
  const { path, sourceApp, approvedOwnerDevice } = input;
  if (!approvedOwnerDevice || !path) return null;
  if (!(path === '/admin' || path.startsWith('/admin/'))) return null;
  const employeeDoor = under(path, '/admin/login') || !isAdminAuthPath(path);
  if (!employeeDoor) return null;
  return sourceApp ? `${OWNER_SIGN_IN}?source=app` : OWNER_SIGN_IN;
}

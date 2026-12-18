import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
// OWNER-DEVICE-REDIRECT: the admin layout can't see the URL, so middleware tells it (a pure module, edge-safe).
import { ADMIN_PATH_HEADER, ADMIN_SOURCE_APP_HEADER } from '@/lib/owner-door';

// Fail closed: in production, a missing JWT_SECRET means NO token is valid.
// The dev fallback only applies outside production so local dev still works.
const rawSecret =
  process.env.JWT_SECRET ||
  (process.env.NODE_ENV !== 'production' ? 'dev-secret-change-me' : undefined);
const secret = rawSecret ? new TextEncoder().encode(rawSecret) : null;

async function hasValidToken(
  req: NextRequest,
  cookieName: string,
  allowedTypes: string[],
  needsDevice = false
): Promise<boolean> {
  if (!secret) return false; // fail closed
  const token = req.cookies.get(cookieName)?.value;
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    // All token kinds (operator, staff, golfer, pending_2fa, member_invite)
    // share one signing secret — the type check stops cross-cookie reuse.
    // #794: in a browser holding a counter device cookie, only an email login made on that tablet (lib/paired-login,
    // claim `cd`) counts; it expires 7.5 idle minutes after it was last renewed. The routes check the device itself.
    if (needsDevice && (typeof payload.cd !== 'string' || !payload.cd)) return false;
    return typeof payload.type === 'string' && allowedTypes.includes(payload.type);
  } catch {
    return false;
  }
}

const APP_LAUNCH_HEADER = 'x-gr-app-launch';

// Public paths under /dashboard that do NOT require a session
const DASHBOARD_PUBLIC = [
  '/dashboard/login',
  '/dashboard/2fa',
  '/dashboard/forgot-password',
  '/dashboard/reset-password',
  '/dashboard/verify',
  '/dashboard/onboarding',
  // COUNTER-MODE part 3: the counter tablet's PIN pad (its own route checks the device cookie).
  '/dashboard/counter',
];

function isPublic(pathname: string, publicPaths: string[]): boolean {
  return publicPaths.some(p => pathname === p || pathname.startsWith(p + '/'));
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // OWNER-DOOR-IN-APP + OPEN-SMOOTH (review): mark the owner app's launch (/admin/cam?source=app) for the admin layout,
  // which redirects a live owner session to /admin above loading.tsx's Suspense boundary (a real 307, so no blank page
  // before the splash). No auth decision here; a client-sent copy of the header is always dropped.
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    const headers = new Headers(req.headers);
    headers.delete(APP_LAUNCH_HEADER);
    headers.delete(ADMIN_SOURCE_APP_HEADER);
    const source = req.nextUrl.searchParams.getAll('source');
    const sourceApp = source.length === 1 && source[0] === 'app';
    if (pathname === '/admin/cam' && sourceApp) headers.set(APP_LAUNCH_HEADER, '1');
    // OWNER-DEVICE-REDIRECT: the path and the app's launch flag for the admin layout, which decides (with the device
    // looked up in the database) whether a signed-out request goes to the owner's door. Always overwritten here.
    headers.set(ADMIN_PATH_HEADER, pathname);
    if (sourceApp) headers.set(ADMIN_SOURCE_APP_HEADER, '1');
    return NextResponse.next({ request: { headers } });
  }

  if (pathname.startsWith('/dashboard') && !isPublic(pathname, DASHBOARD_PUBLIC)) {
    // COUNTER-MODE part 3: a counter tablet's PIN session (gr_counter, type 'counter') also opens the dashboard's pages;
    // every route still checks the whole session (lib/session). A paired tablet with no live session goes to its PIN pad.
    // #794: on a paired tablet an email login opens pages only while it is that tablet's and not idle past its limit.
    const paired = req.cookies.has('gr_counter_device');
    const valid = await hasValidToken(req, 'gr_operator', ['operator', 'staff'], paired) || await hasValidToken(req, 'gr_counter', ['counter']);
    if (!valid) {
      return NextResponse.redirect(new URL(paired ? '/dashboard/counter' : '/dashboard/login', req.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard/:path*', '/admin/:path*'],
};

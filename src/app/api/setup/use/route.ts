import { NextRequest, NextResponse } from 'next/server';
import { setupV2Switch } from '@/lib/onboarding-switch';
// Imported under another name: a call to `use…` in a route reads as a React hook to the linter.
import { useSetupLink as spendSetupLink } from '@/lib/setup-link';
import { ACTIVE_COURSE_COOKIE } from '@/lib/session';
import { SETUP_CODE_COOKIE, SETUP_CODE_COOKIE_PATH } from '@/lib/setup-link-code';
import { verifyToken } from '@/lib/auth';
import { noteSignInDevice } from '@/lib/operator-device';
import { setDashboardLogin } from '@/lib/paired-login';

// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"), PR 3: the setup link's second
// door. The /setup page (PR 4) posts the token and the chosen password. No session. 404 while SETUP_V2_ON is off.
//
// lib/setup-link's useSetupLink does everything: reset-password's password rules, the per-address failure limit,
// one answer for every refused link, the security events, spending the link, and — when it signs them in — the
// gr_operator session this route sets. It also sends the "your password was changed" notice itself with after()
// when the link replaced a password they already had, so this route must not send it again.
//
// On success: { ok: true, redirect } — /dashboard/setup when they are signed in, else /dashboard/login (an owner
// whose sign-in codes go by text, or one who has signed in before, signs in normally). An owner is pointed at
// this link's course (the course switcher's cookie, same options) whether signed in here or sent to sign in, so an
// owner of two courses lands on the one being set up. The cookie is only a preference: resolveDashboardSession
// re-checks on every request that the course is theirs (and the link already proved it). The token is never logged.
//
// SETUP-LINK-CODE (Cam 2026-12-07): useSetupLink refuses unless the emailed code was verified for this link, in this
// browser (the proof cookie /api/setup/verify left), in the last 30 minutes. That refusal is 400 with
// `needCode: true`, said only to a working link, so the page can go back to the code step. The proof is cleared
// once the password is set.

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!setupV2Switch.isOn()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { token?: unknown; password?: unknown } | null;
  const r = await spendSetupLink(req, body?.token, body?.password);
  if (!r.ok) return NextResponse.json({ error: r.error, ...(r.needCode ? { needCode: true } : {}) }, { status: r.status });
  const signedIn = r.signedIn && !!r.session;
  const res = NextResponse.json({ ok: true, redirect: signedIn ? '/dashboard/setup' : '/dashboard/login' });
  // #794: on a paired counter tablet this is a counter tablet's login, which ends after 7 idle minutes (lib/paired-login).
  if (signedIn && r.session) await setDashboardLogin(req, res, r.session);
  if (r.role === 'owner') {
    res.cookies.set(ACTIVE_COURSE_COOKIE, r.courseId, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 60 * 60 * 24 * 7, path: '/' });
  }
  res.cookies.set(SETUP_CODE_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', maxAge: 0, path: SETUP_CODE_COOKIE_PATH });
  // DEVICE-NAMES: a link that signed them in starts or keeps this browser's device, under the link's course. The login
  // is read back from the session just minted. Never throws, never blocks.
  if (signedIn && r.session) {
    const p = await verifyToken(r.session);
    if (p?.type === 'staff' && typeof p.staffId === 'string') await noteSignInDevice(req, res, { staffId: p.staffId, courseId: r.courseId });
    else if (p?.type === 'operator' && typeof p.operatorId === 'string') await noteSignInDevice(req, res, { operatorId: p.operatorId, courseId: r.courseId });
  }
  return res;
}

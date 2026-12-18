import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession } from '@/lib/session';
import { COUNTER_SESSION_COOKIE, readCounterSessionToken, signCounterSession, counterSessionCookieOptions } from '@/lib/counter-session';
import { DASHBOARD_LOGIN_COOKIE, renewPairedLogin, pairedLoginCookieOptions } from '@/lib/paired-login';

// COUNTER-MODE part 3: someone is touching the counter tablet's screen. The page sends this at most every 20 seconds
// while it is being used; it is the ONLY thing that moves the 7-minute idle limit (lib/counter-session), so reads the
// page makes on its own never keep a tablet unlocked. The whole session is checked first (resolveDashboardSession: for
// a PIN session the device, its live session, the person, a linked login); a session that no longer stands gets 401
// and the page goes back to the PIN pad. The session itself is all it touches, so it takes no permission key (as
// sign-out takes none).
// #794: the same for an email login on a counter tablet (lib/paired-login): when that login is this browser's session,
// its token is the one renewed. An email login that is not a counter tablet's has nothing to renew here (401).
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const now = new Date();
  const live = await resolveDashboardSession();
  if (live && !live.counter) {
    const token = await renewPairedLogin(now);
    if (!token) return NextResponse.json({ error: 'Locked' }, { status: 401 });
    const res = NextResponse.json({ ok: true });
    res.cookies.set(DASHBOARD_LOGIN_COOKIE, token, pairedLoginCookieOptions());
    return res;
  }
  const claims = live?.counter ? await readCounterSessionToken(req.cookies.get(COUNTER_SESSION_COOKIE)?.value, now) : null;
  if (!live?.counter || !claims || claims.deviceId !== live.counter.deviceId) return NextResponse.json({ error: 'Locked' }, { status: 401 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COUNTER_SESSION_COOKIE, await signCounterSession(claims, now), counterSessionCookieOptions());
  return res;
}

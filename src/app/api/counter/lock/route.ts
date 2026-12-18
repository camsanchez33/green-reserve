import { NextRequest, NextResponse } from 'next/server';
import { securityEvent } from '@/lib/security-events';
import { COUNTER_SESSION_COOKIE, CLEAR_COOKIE, readCounterSessionToken, endCounterSession } from '@/lib/counter-session';
import { endPairedLogin } from '@/lib/paired-login';

// COUNTER-MODE part 3: Lock, from the rail's Lock button (reason 'button') or the page's own 7-minute idle timer
// (reason 'idle'); part 4a: "Lock this counter" after Close for the day (reason 'closed'). Ends the device's session ON THE SERVER (its hash is cleared, so a copy of the cookie is dead too),
// clears the cookie and returns the tablet to the PIN pad. Accepts a session whose idle expiry already passed, so the
// idle lock is still recorded. One counter_locked security event when a live session was ended (none for a repeat).
// The session is all it touches, so it takes no permission key (as sign-out takes none).
// #794: it also ends this browser's email login when that login is a counter tablet's (lib/paired-login endPairedLogin:
// the rail's Lock, the page's own 7-minute idle lock, or arriving at the PIN pad with it still open). Its cookie is
// cleared whenever it is one we signed; a counter_locked event naming the login is written only when that login was
// still live (or within the 30-second grace of its expiry) on this browser's own tablet, so a repeat or a stale cookie
// writes nothing. A normal email login is never touched here.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { reason?: unknown } | null;
  const reason = body?.reason === 'idle' ? 'idle' : body?.reason === 'closed' ? 'closed' : 'button';
  const claims = await readCounterSessionToken(req.cookies.get(COUNTER_SESSION_COOKIE)?.value, new Date(), { expired: true });
  if (claims && await endCounterSession(claims)) {
    await securityEvent(req, { kind: 'counter_locked', surface: 'course', accountId: claims.personId, detail: `counter ${reason === 'idle' ? 'locked after 7 minutes idle' : reason === 'closed' ? 'locked after Close for the day' : 'locked with Lock'}, device ${claims.deviceId}` });
  }
  const res = NextResponse.json({ success: true, redirect: '/dashboard/counter' });
  res.cookies.set(COUNTER_SESSION_COOKIE, '', CLEAR_COOKIE);
  await endPairedLogin(req, res, reason);
  return res;
}

import { NextRequest, NextResponse } from 'next/server';
import { resolveCounterSession } from '@/lib/session';
import { COUNTER_SESSION_COOKIE, readCounterSessionToken, signCounterSession, counterSessionCookieOptions } from '@/lib/counter-session';

// COUNTER-MODE part 3: someone is touching the counter tablet's screen. The page sends this at most every 20 seconds
// while it is being used; it is the ONLY thing that moves the 7-minute idle limit (lib/counter-session), so reads the
// page makes on its own never keep a tablet unlocked. The whole session is checked first (resolveCounterSession: the
// device, its live session, the person, a linked login); a session that no longer stands gets 401 and the page goes
// back to the PIN pad. The session itself is all it touches, so it takes no permission key (as sign-out takes none).
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const now = new Date();
  const live = await resolveCounterSession(now);
  const claims = live ? await readCounterSessionToken(req.cookies.get(COUNTER_SESSION_COOKIE)?.value, now) : null;
  if (!live?.counter || !claims || claims.deviceId !== live.counter.deviceId) return NextResponse.json({ error: 'Locked' }, { status: 401 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COUNTER_SESSION_COOKIE, await signCounterSession(claims, now), counterSessionCookieOptions());
  return res;
}

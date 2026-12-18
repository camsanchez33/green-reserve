import { NextRequest, NextResponse } from 'next/server';
import { readCounterDevice } from '@/lib/counter-device';
import { counterSessionOf } from '@/lib/session';
import { counterMustOpen } from '@/lib/counter-register';
import { enterCounterPin } from '@/lib/counter-pin';
import { rateLimit, clientIp } from '@/lib/rate-limit';
import { securityEvent } from '@/lib/security-events';
import { COUNTER_DEVICE_COOKIE, COUNTER_SESSION_COOKIE, CLEAR_COOKIE, counterLanding, counterSessionCookieOptions, startCounterSession } from '@/lib/counter-session';
import { endPairedLogin, DASHBOARD_LOGIN_COOKIE } from '@/lib/paired-login';

// COUNTER-MODE part 3: one PIN typed on the pad. The course and counter are the DEVICE's (its cookie), never the
// request's; lib/counter-pin counts the try before comparing it, locks the pad, removes a device that is being guessed
// at, and writes the security event for every outcome. A right PIN starts this device's one session (lib/counter-session)
// and sets its cookie. Answers, never saying which PINs exist:
//   200 { ok, landing, openRegister }      opened (openRegister, part 4a: a cash counter whose register nobody has
//                                          opened today, and this PIN may open it: the page asks for the count first)
//   401 { error: "That PIN isn’t right." }  any PIN that doesn't open
//   429 { error, retry }                    locked (retry: true when it was only a moment's clash with another try:
//                                           "Try again."), or too many tries from this address
//   410 { error, gone: true }               this device no longer works (its cookies are cleared)
// #794 (review of #798): a right PIN also ends any email login in this browser (a tablet login through endPairedLogin,
// which writes counter_locked; any other one is cleared too), so the person at the pad is the PIN's, never the email
// login that resolveDashboardSession would otherwise prefer.
export const dynamic = 'force-dynamic';

const TRY_AGAIN = 'Try again.';

export async function POST(req: NextRequest) {
  // Every try is also bounded per address, before any database work for the device (a flood of junk never reaches it).
  if (!(await rateLimit(`counter:pin:${clientIp(req)}`, 30, 60))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'course', detail: 'counter PIN pad: too many tries from this address' });
    return NextResponse.json({ error: 'Too many tries. Wait a minute and try again.' }, { status: 429 });
  }
  const body = (await req.json().catch(() => null)) as { pin?: unknown } | null;
  const token = req.cookies.get(COUNTER_DEVICE_COOKIE)?.value;
  const now = new Date();
  const r = await enterCounterPin(req, token, body?.pin, now);

  if (!r.ok) {
    if (r.reason === 'device') {
      const res = NextResponse.json({ error: r.error, gone: true }, { status: 410 });
      res.cookies.set(COUNTER_DEVICE_COOKIE, '', CLEAR_COOKIE);
      res.cookies.set(COUNTER_SESSION_COOKIE, '', CLEAR_COOKIE);
      return res;
    }
    if (r.reason === 'locked') {
      // A lock that ends within a few seconds is another try being counted at the same moment: just try again.
      const moment = r.until.getTime() - now.getTime() < 5_000;
      return NextResponse.json({ error: moment ? TRY_AGAIN : r.error, retry: moment }, { status: 429 });
    }
    return NextResponse.json({ error: r.error }, { status: 401 });
  }

  const session = await startCounterSession(r.actor.deviceId, r.actor.personId, now);
  if (!session) {
    const res = NextResponse.json({ error: 'This device isn’t set up for a counter any more. Ask the owner to set it up again.', gone: true }, { status: 410 });
    res.cookies.set(COUNTER_DEVICE_COOKIE, '', CLEAR_COOKIE);
    return res;
  }
  const device = await readCounterDevice(token, now);
  const live = device ? await counterSessionOf(device, r.actor.personId, now.getTime(), now) : null;
  const res = NextResponse.json({ ok: true, landing: counterLanding(device?.counter.tabs ?? []), openRegister: live ? await counterMustOpen(live) : false });
  res.cookies.set(COUNTER_SESSION_COOKIE, session, counterSessionCookieOptions());
  await endPairedLogin(req, res, 'pin', now);
  res.cookies.set(DASHBOARD_LOGIN_COOKIE, '', CLEAR_COOKIE);
  return res;
}

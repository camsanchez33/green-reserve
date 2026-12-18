// #794 (Beast 2026-12-18, decision card): an email login (owner or staff) on a paired counter tablet ends after the same
// idle time as a PIN session, and the tablet goes back to its PIN pad. Before this, it was a normal 7-day sliding
// gr_operator session, so whoever picked the tablet up next had that login's whole dashboard.
//
// The rules, in one place:
//   - "A paired browser" = one whose gr_counter_device cookie is a WORKING counter device (lib/counter-device: not
//     removed, inside its 90 days, used in the last 14, counter not archived), checked in the database on every use.
//   - Every route that sets gr_operator goes through setDashboardLogin. In a paired browser it sets a paired login
//     instead of the 7-day one: the same login's claims plus `cd` (the device's id) and `st` (sign-in time), expiring
//     IDLE_MS + IDLE_GRACE_MS later (never past st + MAX_SESSION_MS, as a PIN session), cookie maxAge the same. In a
//     browser whose device cookie no longer works, that dead cookie (and any counter session cookie) is cleared and the
//     login is the normal one: a removed or expired tablet never locks anyone out of a normal sign-in.
//   - Only POST /api/counter/activity renews a paired login (renewPairedLogin), which the page sends while someone
//     touches the screen; background reads never do, and lib/auth's sliding refresh skips it. Past its expiry the
//     token no longer verifies, so every route (lib/session) and middleware treat the email login as gone.
//   - pairedLoginStands (lib/session, every route): a paired login stands only while this browser's device cookie is
//     that same working device; a normal (unpaired) login in a browser whose device cookie works is refused. Either
//     refusal clears gr_operator. A browser with no device cookie and a normal login pays no read: unchanged.
//   - The page locks itself at exactly IDLE_MS (POST /api/counter/lock, reason idle), which clears the login and writes
//     counter_locked, as a PIN session's idle lock does (endPairedLogin). The rail shows Lock, not Sign out.
//   - One session on a tablet at a time (review of #798): an email sign-in there ends the device's PIN session (so
//     signing out never falls back to someone else's PIN), and a right PIN ends the email login (POST /api/counter/pin).
//   - Sign-in itself is unchanged (password, second factor, the same answers for every email): this file runs only
//     after a login has been proven.
import type { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { readDashboardToken, signPairedLoginToken, type DashboardSession } from './auth';
import { readCounterDevice } from './counter-device';
import { COUNTER_DEVICE_COOKIE, COUNTER_SESSION_COOKIE, CLEAR_COOKIE, IDLE_MS, IDLE_GRACE_MS, MAX_SESSION_MS, endDeviceSessions, readCounterSessionToken } from './counter-session';
import { securityEvent } from './security-events';

export const DASHBOARD_LOGIN_COOKIE = 'gr_operator';
/** The normal email login cookie: the options every sign-in route used before #794 (7 days). */
const NORMAL_MAX_AGE = 60 * 60 * 24 * 7;
function normalLoginCookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, maxAge: NORMAL_MAX_AGE, path: '/' };
}
/** A paired login's cookie: gone from the browser when its token expires. */
export function pairedLoginCookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, maxAge: Math.ceil((IDLE_MS + IDLE_GRACE_MS) / 1000), path: '/' };
}

type Paired = DashboardSession & { cd: string; st: number };
const isPaired = (s: DashboardSession | null): s is Paired => !!s && typeof s.cd === 'string' && !!s.cd && typeof s.st === 'number';

/** When a paired login signed in at `st` and renewed at `now` expires: IDLE_MS + IDLE_GRACE_MS on, never past the cap. */
export function pairedExpiry(st: number, now: Date): number {
  return Math.min(now.getTime() + IDLE_MS + IDLE_GRACE_MS, st + MAX_SESSION_MS);
}

/**
 * Set the email login `token` (a 7-day token from signToken / signStaffToken, just earned by a sign-in) on `res`. In a
 * paired browser it becomes a paired login bound to that device, and the device's PIN session (if any) ends; with a
 * dead device cookie, that cookie is cleared and the login is the normal one; with none, exactly as before.
 * `keep`: the tablet login this one replaces (change-password): on the same device its sign-in time is kept, so the
 * 12-hour cap doesn't restart.
 */
export async function setDashboardLogin(req: NextRequest | Request, res: NextResponse, token: string, opts: { now?: Date; keep?: { cd?: string; st?: number } } = {}): Promise<void> {
  const now = opts.now ?? new Date();
  const deviceToken = cookieOf(req, COUNTER_DEVICE_COOKIE);
  if (deviceToken) {
    const device = await readCounterDevice(deviceToken, now);
    if (device) {
      const login = await readDashboardToken(token, now);
      // The token was signed a moment ago by the caller; if it somehow doesn't read, set nothing rather than a 7-day login.
      if (!login) throw new Error('setDashboardLogin: the login token did not verify');
      const k = opts.keep;
      const st = k && k.cd === device.id && typeof k.st === 'number' && k.st <= now.getTime() && now.getTime() - k.st < MAX_SESSION_MS ? k.st : now.getTime();
      const paired = await signPairedLoginToken({ ...login, cd: device.id, st }, now, pairedExpiry(st, now));
      res.cookies.set(DASHBOARD_LOGIN_COOKIE, paired, pairedLoginCookieOptions());
      // One session on the tablet at a time: the PIN session open here ends on the server (a copy of its cookie dies too).
      const pin = await readCounterSessionToken(cookieOf(req, COUNTER_SESSION_COOKIE), now, { expired: true });
      if (await endDeviceSessions(device.id)) {
        await securityEvent(req, { kind: 'counter_locked', surface: 'course', accountId: pin?.deviceId === device.id ? pin.personId : undefined, detail: `counter locked by an email sign-in on this tablet, device ${device.id}` });
      }
      res.cookies.set(COUNTER_SESSION_COOKIE, '', CLEAR_COOKIE);
      return;
    }
    res.cookies.set(COUNTER_DEVICE_COOKIE, '', CLEAR_COOKIE);
    res.cookies.set(COUNTER_SESSION_COOKIE, '', CLEAR_COOKIE);
  }
  res.cookies.set(DASHBOARD_LOGIN_COOKIE, token, normalLoginCookieOptions());
}

function cookieOf(req: NextRequest | Request, name: string): string | undefined {
  const r = req as NextRequest;
  if (r.cookies && typeof r.cookies.get === 'function') return r.cookies.get(name)?.value;
  const m = (req.headers.get('cookie') ?? '').split(/;\s*/).find(c => c.startsWith(`${name}=`));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : undefined;
}

/**
 * lib/session, on every request with an email login whose token verified: does it stand in THIS browser? A paired
 * login only while the device cookie is its own working device (and inside the cap); a normal login only while the
 * browser has no working device cookie. A refused login's cookie is cleared (where the context allows setting cookies),
 * as is a dead device cookie. No device cookie and a normal login: true, with no read.
 */
export async function pairedLoginStands(session: DashboardSession, now = new Date()): Promise<boolean> {
  const jar = await cookies();
  const deviceToken = jar.get(COUNTER_DEVICE_COOKIE)?.value;
  const paired = isPaired(session);
  if (!paired && !deviceToken) return true;
  const device = deviceToken ? await readCounterDevice(deviceToken, now) : null;
  const stands = paired
    ? !!device && device.id === session.cd && now.getTime() - session.st < MAX_SESSION_MS && session.st <= now.getTime() + 60_000
    : !device;
  try {
    if (deviceToken && !device) { jar.set(COUNTER_DEVICE_COOKIE, '', CLEAR_COOKIE); jar.set(COUNTER_SESSION_COOKIE, '', CLEAR_COOKIE); }
    if (!stands) jar.set(DASHBOARD_LOGIN_COOKIE, '', CLEAR_COOKIE);
  } catch { /* a server component can't set cookies; the refusal stands all the same */ }
  return stands;
}

/**
 * POST /api/counter/activity, after lib/session found this browser's email login live: the paired login's token
 * renewed from `now`; null when this browser's email login is not a paired one (nothing to renew).
 */
export async function renewPairedLogin(now = new Date()): Promise<string | null> {
  const jar = await cookies();
  const login = await readDashboardToken(jar.get(DASHBOARD_LOGIN_COOKIE)?.value, now);
  if (!isPaired(login)) return null;
  return signPairedLoginToken(login, now, pairedExpiry(login.st, now));
}

/**
 * End this browser's paired login, if it has one (POST /api/counter/lock: the rail's Lock, the page's idle lock, the
 * PIN pad on arrival; POST /api/counter/pin: a right PIN). Clears the cookie on `res` for any paired login we signed
 * (even one whose idle expiry passed). counter_locked is written only for a login that was still live (or within the
 * idle grace of its expiry) on its own tablet (this browser's device cookie), so a stale cookie or a repeat writes
 * nothing. A normal email login is left alone. True when a paired login's cookie was cleared.
 */
export async function endPairedLogin(req: NextRequest, res: NextResponse, reason: 'idle' | 'button' | 'closed' | 'pin', now = new Date()): Promise<boolean> {
  const token = req.cookies.get(DASHBOARD_LOGIN_COOKIE)?.value;
  const login = await readDashboardToken(token, now, { expiredWithinMs: MAX_SESSION_MS });
  if (!isPaired(login) || now.getTime() - login.st >= MAX_SESSION_MS) return false;
  res.cookies.set(DASHBOARD_LOGIN_COOKIE, '', CLEAR_COOKIE);
  const live = await readDashboardToken(token, now, { expiredWithinMs: IDLE_GRACE_MS });
  const device = live ? await readCounterDevice(req.cookies.get(COUNTER_DEVICE_COOKIE)?.value, now) : null;
  if (!live || !device || device.id !== login.cd) return true;
  const accountId = login.kind === 'operator' ? login.operatorId : login.staffId;
  const how = reason === 'idle' ? 'signed out after 7 minutes idle' : reason === 'closed' ? 'signed out after Close for the day' : reason === 'pin' ? 'signed out by a PIN on the pad' : 'signed out with Lock';
  await securityEvent(req, { kind: 'counter_locked', surface: 'course', email: login.email, accountId, detail: `email sign-in on a counter tablet ${how}, device ${login.cd}` });
  return true;
}

// COUNTER-MODE part 3 (Cam 2026-12-07): the counter session, the thing a right PIN on a paired counter tablet opens.
//
// Two httpOnly cookies on the tablet, both set only by our routes:
//   - COUNTER_DEVICE_COOKIE: the device's random token from pairing (lib/counter-device; only its SHA-256 is stored).
//     It lasts the pairing (90 days at most); it is NOT a session: alone it only shows the PIN pad.
//   - COUNTER_SESSION_COOKIE: a short JWT (type 'counter') naming the device (d), the CounterPerson (p), when the PIN
//     was typed (st, ms) and a random nonce (n). Only SHA-256(n) is kept, on CounterDevice.sessionHash: ONE live session
//     per device. Lock, the idle lock and the next right PIN replace or clear it, so the old cookie dies on the server
//     at once, not only in this browser.
//
// Idle (Cam: the tablet locks after 7 minutes idle): the JWT expires IDLE_MS + IDLE_GRACE_MS after it was last
// renewed, and only POST /api/counter/activity renews it, which the page sends while someone is touching the screen
// (at most every ACTIVITY_EVERY_MS). Background reads (the tee sheet refreshing, the rail's re-reads) never renew it,
// so a tablet nobody touches is locked on the server even if its page stays open. The page also locks itself at
// exactly IDLE_MS and says so (POST /api/counter/lock, reason idle, which writes the security event). A session also
// ends MAX_SESSION_MS after the PIN, whatever happens (a shift; Build's choice).
//
// What a session may do is decided on every request by lib/session (resolveDashboardSession), never from the cookie:
// the device still works (not removed, not expired, not unused 14 days, counter not archived), the session is the
// device's live one, the person is active with the same PIN (a reset or removal ends it), and a linked login is still
// on. This file holds the cookie, the token and the session row; it imports nothing from lib/session (no cycle).
import { randomBytes, timingSafeEqual } from 'crypto';
import { SignJWT, jwtVerify } from 'jose';
import { prisma } from './prisma';
import { hashToken } from './token-hash';
import { DEVICE_TTL_DAYS } from './counter-device';

export const COUNTER_DEVICE_COOKIE = 'gr_counter_device';
export const COUNTER_SESSION_COOKIE = 'gr_counter';
export const IDLE_MS = 7 * 60 * 1000;
/** The page pings at most every ACTIVITY_EVERY_MS, so the server's clock may run that far behind the last touch;
 *  the grace keeps the server from locking before the page does. */
export const IDLE_GRACE_MS = 30 * 1000;
export const ACTIVITY_EVERY_MS = 20 * 1000;
export const MAX_SESSION_MS = 12 * 60 * 60 * 1000;

const rawSecret = process.env.JWT_SECRET || (process.env.NODE_ENV !== 'production' ? 'dev-secret-change-me' : undefined);
if (!rawSecret) throw new Error('JWT_SECRET is not set — refusing to sign counter sessions in production');
const secret = new TextEncoder().encode(rawSecret);

export type CounterClaims = { deviceId: string; personId: string; startedAt: number; nonce: string };

const secure = () => process.env.NODE_ENV === 'production';
export function counterDeviceCookieOptions() {
  return { httpOnly: true, secure: secure(), sameSite: 'lax' as const, maxAge: DEVICE_TTL_DAYS * 24 * 60 * 60, path: '/' };
}
export function counterSessionCookieOptions() {
  return { httpOnly: true, secure: secure(), sameSite: 'lax' as const, maxAge: Math.ceil((IDLE_MS + IDLE_GRACE_MS) / 1000), path: '/' };
}
/** For clearing either cookie (maxAge 0, same path). */
export const CLEAR_COOKIE = { httpOnly: true, sameSite: 'lax' as const, maxAge: 0, path: '/' };

/** A session token for these claims, good for IDLE_MS + IDLE_GRACE_MS from `now` (never past MAX_SESSION_MS). */
export async function signCounterSession(c: CounterClaims, now = new Date()): Promise<string> {
  const exp = Math.min(now.getTime() + IDLE_MS + IDLE_GRACE_MS, c.startedAt + MAX_SESSION_MS);
  return new SignJWT({ type: 'counter', d: c.deviceId, p: c.personId, st: c.startedAt, n: c.nonce })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(Math.floor(now.getTime() / 1000))
    .setExpirationTime(Math.floor(exp / 1000))
    .sign(secret);
}

/**
 * The claims of a counter session token whose signature, type and expiry check out; else null. Nothing else is checked.
 * `expired: true` is for Lock only: it also reads a token whose idle expiry has passed (still signed by us and within
 * MAX_SESSION_MS of its PIN), so the page's own idle lock can end and record that session.
 */
export async function readCounterSessionToken(token: string | null | undefined, now = new Date(), opts: { expired?: boolean } = {}): Promise<CounterClaims | null> {
  if (!token || typeof token !== 'string' || token.length > 2000) return null;
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'], currentDate: now, ...(opts.expired ? { clockTolerance: MAX_SESSION_MS / 1000 } : {}) });
    if (payload.type !== 'counter') return null;
    const { d, p, st, n } = payload as Record<string, unknown>;
    if (typeof d !== 'string' || typeof p !== 'string' || typeof n !== 'string' || typeof st !== 'number' || !d || !p || n.length < 32) return null;
    if (now.getTime() - st >= MAX_SESSION_MS || st > now.getTime() + 60_000) return null;
    return { deviceId: d, personId: p, startedAt: st, nonce: n };
  } catch {
    return null;
  }
}

/** Is `nonce` the device's live session? Constant time. */
export function sessionMatches(nonce: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !nonce) return false;
  const a = Buffer.from(hashToken(nonce), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === 32 && a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Start the device's one session for a person whose PIN was just right (lib/counter-pin enterCounterPin). Any
 * earlier session on this device ends. Returns the cookie value; null if the device was removed meanwhile.
 */
export async function startCounterSession(deviceId: string, personId: string, now = new Date()): Promise<string | null> {
  const nonce = randomBytes(32).toString('base64url');
  const r = await prisma.counterDevice.updateMany({ where: { id: deviceId, revokedAt: null }, data: { sessionHash: hashToken(nonce) } });
  if (r.count !== 1) return null;
  return signCounterSession({ deviceId, personId, startedAt: now.getTime(), nonce }, now);
}

/** End this session on the server (Lock, the idle lock). True when it was still the device's live one. */
export async function endCounterSession(c: CounterClaims): Promise<boolean> {
  const r = await prisma.counterDevice.updateMany({ where: { id: c.deviceId, sessionHash: hashToken(c.nonce) }, data: { sessionHash: null } });
  return r.count === 1;
}

/** #794: end whatever PIN session this device has (an email sign-in on the tablet replaces it). True when one was open. */
export async function endDeviceSessions(deviceId: string): Promise<boolean> {
  const r = await prisma.counterDevice.updateMany({ where: { id: deviceId, sessionHash: { not: null } }, data: { sessionHash: null } });
  return r.count === 1;
}

/** Where a counter session lands: its counter's first tab (tee sheet, register, memberships, events), else the tee sheet. */
export function counterLanding(tabs: readonly string[]): string {
  const first = ['teesheet', 'shop', 'members', 'events'].find(t => tabs.includes(t));
  return first === 'shop' ? '/dashboard/shop' : first === 'members' ? '/dashboard/members' : first === 'events' ? '/dashboard/events' : '/dashboard';
}

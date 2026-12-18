// DEVICE-NAMES (Cam 2026-12-07): "a little name of the device that's being used, e.g. Owner laptop or Snack bar 1" in
// the dashboard's ribbon. Each computer or tablet is named once, the first time it signs in.
//
// The rules, in one place:
//   - A device is a long-lived random httpOnly cookie (DEVICE_COOKIE, 32 random bytes, base64url). Only its SHA-256
//     is stored (OperatorDevice.tokenHash, lib/token-hash), as setup links and owner devices do. The token is never
//     logged, never in a security event, never sent to the page.
//   - It is set by a successful dashboard sign-in (noteSignInDevice), except on a paired counter tablet (#802). A browser whose cookie is missing, unknown,
//     removed, or another course's gets a new unnamed device. A known one is kept. The one other place: a browser
//     already signed in with NO device cookie at all (signed in before this shipped; the session slides, so it may
//     never sign in again) gets its device on the ribbon's read (adoptSignedInBrowser).
//   - A device belongs to ONE course. It is recognised only for that course (an owner of several: any of theirs at
//     sign-in, and for the ribbon only while that course is the active one). Another course's device is never shown,
//     named, renamed or removed: every read and write below is scoped by the session's courseId.
//   - It is a name, nothing more: it never decides who may sign in. noteSignInDevice never throws, and a failed
//     device write leaves the sign-in exactly as it was. The naming step can always be skipped.
//   - The owner sees the course's devices (Team) and may rename or remove any; a staff login may only name or rename
//     the device it is on now. Remove sets revokedAt: the cookie stops being recognised and the next sign-in on that
//     browser asks for a name again. Removing a device does not sign anyone out (who signs in is unchanged).
//   - Events (lib/security-events, no secrets): 'dashboard_device' ("Dashboard device" in Admin → Security) when a
//     device is started and when the owner removes one. Names and renames are not logged (not a security outcome, and
//     they would crowd the log). Never 'new_device': that is the admin owner's approved devices.
//   - Caps (rateLimit 'device:' keys, which fail CLOSED): naming and renaming DEVICE_NAMES_PER_HOUR per person; the
//     ribbon's first-device write once a minute and ADOPT_PER_DAY a day per person, whatever the address.
//
// COUNTER-MODE hook: counter tablets take their counter device's name (CounterDevice.name, counter mode part 2, #675),
// read by counterDeviceName() below from the counter device cookie part 3 sets at pairing.
import { randomBytes } from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { prisma } from './prisma';
import { hashToken } from './token-hash';
import { securityEvent } from './security-events';
import { rateLimit } from './rate-limit';
import { ACTIVE_COURSE_COOKIE, type ResolvedSession } from './session';
import { readCounterDevice } from './counter-device';
import { COUNTER_DEVICE_COOKIE } from './counter-session';

export const DEVICE_COOKIE = 'gr_device';
/** Browsers cap a cookie's life at 400 days; it is set again at every sign-in, so a used device never runs out. */
export const DEVICE_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;
export const DEVICE_NAME_MAX = 40;
/** The name a skipped device gets when its browser can't be told. */
export const DEFAULT_DEVICE_NAME = 'This device';
/** "Last used" moves at most this often (the ribbon reads the device on every page load). */
export const SEEN_EVERY_MS = 15 * 60 * 1000;

type Who = Pick<ResolvedSession, 'courseId' | 'isStaff' | 'operatorId' | 'staffId' | 'actorId' | 'email'>;
export type DeviceResult<T> = ({ ok: true } & T) | { ok: false; status: 400 | 403 | 404 | 429; error: string };

/** First devices the ribbon's read may start for one person in a day (and never more than one a minute). */
export const ADOPT_PER_DAY = 5;
/** Names and renames one person may send an hour (the one-time step, the ribbon's rename, Team's Rename together). */
export const DEVICE_NAMES_PER_HOUR = 10;
const TOO_MANY_NAMES = 'Too many name changes. Try again in an hour.';
/** One shared cap for every naming door, per person. Fails closed ('device:' keys): a broken counter refuses the name. */
function nameCap(session: Pick<Who, 'actorId'>): Promise<boolean> {
  return rateLimit(`device:name:${session.actorId}`, DEVICE_NAMES_PER_HOUR, 3600);
}

export function newDeviceToken(): string {
  return randomBytes(32).toString('base64url');
}

/** A cookie value worth looking up: our own shape only (43 base64url characters). Anything else is no device. */
export function wellFormedToken(t: unknown): t is string {
  return typeof t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(t);
}

export function deviceCookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, maxAge: DEVICE_COOKIE_MAX_AGE, path: '/' };
}

// Control and invisible characters (incl. bidi overrides): a name is plain text a person reads in the ribbon.
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩﻿]/;

/** A typed name, cleaned: spaces collapsed, trimmed, 1–40 plain characters. */
export function cleanDeviceName(raw: unknown): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'Type a name for this device.' };
  if (BAD_CHARS.test(raw.replace(/[\t\n\r]/g, ' '))) return { ok: false, error: 'Use letters, numbers and spaces only.' };
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: 'Type a name for this device.' };
  if ([...name].length > DEVICE_NAME_MAX) return { ok: false, error: `Keep the name to ${DEVICE_NAME_MAX} characters.` };
  return { ok: true, name };
}

/** "Chrome on Mac" from a user-agent header; '' when it can't be told. Never stores the header itself. */
export function browserLabel(ua: string | null | undefined): string {
  const s = String(ua ?? '');
  if (!s) return '';
  const browser = /Edg(e|A|iOS)?\//.test(s) ? 'Edge'
    : /SamsungBrowser\//.test(s) ? 'Samsung Internet'
    : /(Firefox|FxiOS)\//.test(s) ? 'Firefox'
    : /(Chrome|CriOS)\//.test(s) ? 'Chrome'
    : /Safari\//.test(s) && /Version\//.test(s) ? 'Safari'
    : '';
  const os = /iPad/.test(s) ? 'iPad'
    : /iPhone|iPod/.test(s) ? 'iPhone'
    : /Android/.test(s) ? 'Android'
    : /CrOS/.test(s) ? 'Chromebook'
    : /Macintosh|Mac OS X/.test(s) ? 'Mac'
    : /Windows/.test(s) ? 'Windows'
    : /Linux/.test(s) ? 'Linux'
    : '';
  if (browser && os) return `${browser} on ${os}`;
  return browser || os;
}

export type SignInLogin = { operatorId: string; courseId?: string | null } | { staffId: string; courseId: string };

/**
 * After a successful dashboard sign-in, before the response goes back: keep this browser's device if it is one of
 * this login's course(s), else start a new unnamed one and set its cookie on `res`. Never throws and never changes
 * the response otherwise: a device is a name, and naming must never block a sign-in.
 */
export async function noteSignInDevice(req: NextRequest, res: NextResponse, login: SignInLogin, now = new Date()): Promise<void> {
  try {
    let courseIds: string[];
    let courseId: string;
    if ('staffId' in login) {
      courseIds = [login.courseId];
      courseId = login.courseId;
    } else {
      const courses = await prisma.course.findMany({ where: { operatorId: login.operatorId }, orderBy: { createdAt: 'asc' }, select: { id: true } });
      courseIds = courses.map(c => c.id);
      if (!courseIds.length) return; // an owner with no course yet: nothing to name it under
      const wanted = [login.courseId, req.cookies.get(ACTIVE_COURSE_COOKIE)?.value].find(id => id && courseIds.includes(id));
      courseId = wanted ?? courseIds[0];
    }
    // #802: a paired counter tablet is the counter's device, never a dashboard one: an email sign-in on it (#794) starts
    // and keeps no OperatorDevice, so the tablet never comes back as one of the owner's own devices.
    const tablet = await readCounterDevice(req.cookies.get(COUNTER_DEVICE_COOKIE)?.value, now);
    if (tablet && courseIds.includes(tablet.courseId)) return;
    const who = 'staffId' in login ? { staffId: login.staffId, operatorId: null } : { operatorId: login.operatorId, staffId: null };

    const token = req.cookies.get(DEVICE_COOKIE)?.value;
    if (wellFormedToken(token)) {
      const known = await prisma.operatorDevice.findUnique({ where: { tokenHash: hashToken(token) }, select: { id: true, courseId: true, revokedAt: true } });
      if (known && !known.revokedAt && courseIds.includes(known.courseId)) {
        // Conditional: never revives one removed in between.
        await prisma.operatorDevice.updateMany({ where: { id: known.id, revokedAt: null }, data: { lastSeenAt: now, ...who } });
        res.cookies.set(DEVICE_COOKIE, token, deviceCookieOptions());
        return;
      }
    }

    const started = await startDevice(req, courseId, who, 'dashboard sign-in on a new device', now);
    res.cookies.set(DEVICE_COOKIE, started.token, deviceCookieOptions());
  } catch (e) {
    console.error(JSON.stringify({ ev: 'operator_device.signin_fail', error: e instanceof Error ? e.message : String(e) }));
  }
}

/** A new unnamed device for this course: the row (hash only) and a 'dashboard_device' event. The caller sets the cookie. */
async function startDevice(req: Request, courseId: string, who: { operatorId: string | null; staffId: string | null }, why: string, now: Date): Promise<{ device: CurrentDevice; token: string }> {
  const fresh = newDeviceToken();
  const browser = browserLabel(req.headers.get('user-agent')).slice(0, DEVICE_NAME_MAX);
  const d = await prisma.operatorDevice.create({
    data: { courseId, tokenHash: hashToken(fresh), browser, createdAt: now, lastSeenAt: now, ...who },
    select: { id: true },
  });
  await securityEvent(req, { kind: 'dashboard_device', surface: 'course', accountId: who.staffId ?? who.operatorId, detail: `${why}: ${d.id}` });
  return { device: { id: d.id, name: '', browser }, token: fresh };
}

/**
 * A browser that was ALREADY signed in when device names shipped carries no device cookie at all, and the dashboard
 * session slides (7 days, renewed while used), so it might never sign in again to get one. The ribbon's read gives
 * such a browser its device once: only when there is NO device cookie (a removed device still has its dead cookie, so
 * it waits for its next sign-in, as Remove promises), only for a live session (the caller resolved it), only under
 * that session's course. The caller sets the cookie (deviceCookieOptions). Never throws: null on any failure.
 */
export async function adoptSignedInBrowser(req: NextRequest, session: Who, now = new Date()): Promise<{ device: CurrentDevice; token: string } | null> {
  if (req.cookies.has(DEVICE_COOKIE)) return null;
  try {
    // Per PERSON, whatever the address (fails closed): at most one a minute and ADOPT_PER_DAY a day, so a login whose
    // client drops cookies, or that is used from many addresses, can't mint a row per page load.
    if (!(await rateLimit(`device:adopt:${session.actorId}`, 1, 60))) return null;
    if (!(await rateLimit(`device:adopt:day:${session.actorId}`, ADOPT_PER_DAY, 24 * 3600))) return null;
    const who = { operatorId: session.isStaff ? null : session.operatorId, staffId: session.isStaff ? session.staffId : null };
    return await startDevice(req, session.courseId, who, 'dashboard already signed in, first device', now);
  } catch (e) {
    console.error(JSON.stringify({ ev: 'operator_device.adopt_fail', error: e instanceof Error ? e.message : String(e) }));
    return null;
  }
}

export type CurrentDevice = { id: string; name: string; browser: string };

/**
 * The device this browser is, for this session's course, while it has not been removed; else null. Moves "last used"
 * (at most every SEEN_EVERY_MS) and who used it.
 */
export async function currentDevice(session: Who, token: string | null | undefined, now = new Date()): Promise<CurrentDevice | null> {
  if (!wellFormedToken(token)) return null;
  const d = await prisma.operatorDevice.findUnique({ where: { tokenHash: hashToken(token) }, select: { id: true, courseId: true, name: true, browser: true, revokedAt: true, lastSeenAt: true, operatorId: true, staffId: true } });
  if (!d || d.revokedAt || d.courseId !== session.courseId) return null;
  const who = { operatorId: session.isStaff ? null : session.operatorId, staffId: session.isStaff ? session.staffId : null };
  if (now.getTime() - d.lastSeenAt.getTime() >= SEEN_EVERY_MS || d.operatorId !== who.operatorId || d.staffId !== who.staffId) {
    try {
      await prisma.operatorDevice.updateMany({ where: { id: d.id, revokedAt: null }, data: { lastSeenAt: now, ...who } });
    } catch (e) {
      console.error('[operator-device] lastSeenAt write failed', e);
    }
  }
  return { id: d.id, name: d.name, browser: d.browser };
}

/**
 * COUNTER-MODE hook, wired by part 3: a paired counter tablet shows its counter device's name in the ribbon (the name
 * given when it was paired, else its counter's), ahead of any OperatorDevice name. Read from the counter device cookie
 * (lib/counter-session), scoped to this session's course: another course's device, or one removed or expired, is null.
 */
export async function counterDeviceName(req: NextRequest, courseId: string, now = new Date()): Promise<string | null> {
  const d = await readCounterDevice(req.cookies.get(COUNTER_DEVICE_COOKIE)?.value, now, { courseId });
  return d ? d.name || d.counter.name || null : null;
}

/**
 * #802: this browser runs as the installed GreenReserve app (the page saw display-mode standalone, or the browser's
 * own install was accepted here). Stamps installedAt once on the device this browser is, for this session's course
 * only; a device that is unknown, removed or another course's is left alone. Never throws: it is a label.
 */
export async function markDeviceInstalled(session: Who, token: string | null | undefined, now = new Date()): Promise<boolean> {
  try {
    const d = await currentDevice(session, token, now);
    if (!d) return false;
    await prisma.operatorDevice.updateMany({ where: { id: d.id, courseId: session.courseId, revokedAt: null, installedAt: null }, data: { installedAt: now } });
    return true;
  } catch (e) {
    console.error(JSON.stringify({ ev: 'operator_device.installed_fail', error: e instanceof Error ? e.message : String(e) }));
    return false;
  }
}

/**
 * #802: pairing turns this browser into a counter tablet, so it is no longer one of the owner's own devices: its
 * dashboard device (if it is this course's and still on the list) is removed, with the same 'dashboard_device' event
 * the owner's Remove writes. Nobody is signed out by this (the pair route signs the owner out of this browser itself).
 * Never throws: a failed removal leaves the pairing as it is.
 */
export async function releaseDeviceForCounter(req: Request, session: Who & { actorLabel?: string }, token: string | null | undefined, now = new Date()): Promise<void> {
  if (!wellFormedToken(token)) return;
  try {
    const d = await prisma.operatorDevice.findUnique({ where: { tokenHash: hashToken(token) }, select: { id: true, courseId: true, revokedAt: true } });
    if (!d || d.revokedAt || d.courseId !== session.courseId) return;
    const r = await prisma.operatorDevice.updateMany({ where: { id: d.id, courseId: session.courseId, revokedAt: null }, data: { revokedAt: now, revokedBy: session.actorLabel ?? session.email } });
    if (r.count === 1) await securityEvent(req, { kind: 'dashboard_device', surface: 'course', email: session.email, accountId: session.actorId, detail: `dashboard device removed: ${d.id} (paired as a counter tablet)` });
  } catch (e) {
    console.error(JSON.stringify({ ev: 'operator_device.release_fail', error: e instanceof Error ? e.message : String(e) }));
  }
}

/** The one-time step and the "rename this device" field: name the device this browser is. Owner or staff. */
export async function nameCurrentDevice(_req: Request, session: Who, token: string | null | undefined, input: { name?: unknown; skip?: unknown }, now = new Date()): Promise<DeviceResult<{ device: CurrentDevice }>> {
  const d = await currentDevice(session, token, now);
  if (!d) return { ok: false, status: 404, error: 'This device isn’t recognised. Sign in again to name it.' };
  if (!(await nameCap(session))) return { ok: false, status: 429, error: TOO_MANY_NAMES };
  let name: string;
  if (input.skip === true) {
    if (d.name) return { ok: true, device: d }; // already named: skipping changes nothing
    name = d.browser || DEFAULT_DEVICE_NAME;
  } else {
    const c = cleanDeviceName(input.name);
    if (!c.ok) return { ok: false, status: 400, error: c.error };
    name = c.name;
  }
  const r = await prisma.operatorDevice.updateMany({ where: { id: d.id, courseId: session.courseId, revokedAt: null }, data: { name, namedAt: now } });
  if (r.count !== 1) return { ok: false, status: 404, error: 'This device isn’t recognised. Sign in again to name it.' };
  return { ok: true, device: { ...d, name } };
}

/** `name` is '' until it is named; `label` is what the list shows either way. */
export type ListedDevice = { id: string; name: string; label: string; who: string; lastSeenAt: string; current: boolean };

/** The course's devices, most recently used first. Owner only. */
export async function listDevices(session: Who, token: string | null | undefined): Promise<DeviceResult<{ devices: ListedDevice[] }>> {
  if (session.isStaff || !session.operatorId) return { ok: false, status: 403, error: 'Only the course owner sees the course’s devices.' };
  const here = await currentDevice(session, token);
  const rows = await prisma.operatorDevice.findMany({
    where: { courseId: session.courseId, revokedAt: null },
    orderBy: { lastSeenAt: 'desc' }, take: 50,
    select: { id: true, name: true, browser: true, operatorId: true, staffId: true, lastSeenAt: true },
  });
  // Names only from THIS course's owner and staff, so an id from anywhere else shows no one.
  const staffIds = [...new Set(rows.map(r => r.staffId).filter((x): x is string => !!x))];
  const [owner, staff] = await Promise.all([
    prisma.course.findUnique({ where: { id: session.courseId }, select: { operatorId: true, operator: { select: { name: true } } } }),
    staffIds.length ? prisma.courseStaff.findMany({ where: { id: { in: staffIds }, courseId: session.courseId }, select: { id: true, name: true, email: true } }) : Promise.resolve([]),
  ]);
  const staffName = new Map(staff.map(s => [s.id, s.name || s.email]));
  return {
    ok: true,
    devices: rows.map(r => ({
      id: r.id,
      name: r.name,
      label: r.name || (r.browser ? `${r.browser}, not named yet` : 'Not named yet'),
      who: r.operatorId && owner && r.operatorId === owner.operatorId ? (owner.operator?.name || 'Owner') : r.staffId ? (staffName.get(r.staffId) ?? 'Someone no longer here') : '',
      lastSeenAt: r.lastSeenAt.toISOString(),
      current: !!here && here.id === r.id,
    })),
  };
}

/** Rename one of this course's devices: the owner any of them, a staff login only the one it is on now. */
export async function renameDevice(_req: Request, session: Who, token: string | null | undefined, deviceId: unknown, rawName: unknown, now = new Date()): Promise<DeviceResult<{ id: string; name: string }>> {
  const id = typeof deviceId === 'string' ? deviceId : '';
  if (session.isStaff || !session.operatorId) {
    const here = await currentDevice(session, token, now);
    if (!here || here.id !== id) return { ok: false, status: 403, error: 'You can rename only the device you’re using.' };
  }
  if (!(await nameCap(session))) return { ok: false, status: 429, error: TOO_MANY_NAMES };
  const c = cleanDeviceName(rawName);
  if (!c.ok) return { ok: false, status: 400, error: c.error };
  const r = await prisma.operatorDevice.updateMany({ where: { id, courseId: session.courseId, revokedAt: null }, data: { name: c.name, namedAt: now } });
  if (r.count !== 1) return { ok: false, status: 404, error: 'Device not found' };
  return { ok: true, id, name: c.name };
}

/** Remove one of this course's devices. Owner only. Its cookie stops being recognised; nobody is signed out. */
export async function removeDevice(req: Request, session: Who & { actorLabel?: string }, deviceId: unknown, now = new Date()): Promise<DeviceResult<{ id: string }>> {
  if (session.isStaff || !session.operatorId) return { ok: false, status: 403, error: 'Only the course owner can remove a device.' };
  const id = typeof deviceId === 'string' ? deviceId : '';
  const r = await prisma.operatorDevice.updateMany({ where: { id, courseId: session.courseId, revokedAt: null }, data: { revokedAt: now, revokedBy: session.actorLabel ?? session.email } });
  if (r.count !== 1) return { ok: false, status: 404, error: 'Device not found' };
  await securityEvent(req, { kind: 'dashboard_device', surface: 'course', email: session.email, accountId: session.actorId, detail: `dashboard device removed: ${id}` });
  return { ok: true, id };
}

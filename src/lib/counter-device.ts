// COUNTER-MODE part 2 (Cam 2026-12-07): a counter device is a tablet or computer paired to one counter by the signed-in
// course owner; a counter PIN works only on a paired device (lib/counter-pin). Part 3 pairs it from Team → Counters
// (POST /api/counter/pair, which sets the device's cookie, lib/counter-session) and reads it on every counter request.
//
// The rules, in one place:
//   - Pairing and removing take the resolved session and are the OWNER's only (canPairDevices; Cam 2026-12-07,
//     reversing COUNTER-MODE point 5 "managers may register devices": no staff login pairs or removes, whatever its
//     permissions). The counter must be this session's course's and not archived.
//   - The device gets 32 random bytes (base64url) once; only their SHA-256 is stored (lib/token-hash), as setup links
//     and owner devices do. The token is 256 bits, so a plain hash is enough: there is nothing to guess.
//   - A device works until it is removed (revokedAt), until DEVICE_TTL_DAYS after pairing (absolute, Cam: 90 days),
//     and dies once it goes DEVICE_IDLE_DAYS unused (Cam: 14 days). validateCounterDevice checks all three, and that
//     its counter is not archived, on EVERY call: there is no cache, so a removed device stops at once.
//   - Using it moves lastUsedAt (at most every LAST_USED_EVERY_MS, so a busy tablet is not a write per request).
//   - Pairing and removing write securityEvent(); the token never goes in a log or an event.
//   - #802: installedAt says whether the device has the GreenReserve app (its own page reported running as the installed
//     app, or the browser's install accepted just before pairing). Self-reported and only a label on the owner's device
//     list: it never decides who may sign in or what a PIN opens.
import { randomBytes } from 'crypto';
import { prisma } from './prisma';
import { hashToken } from './token-hash';
import { securityEvent } from './security-events';
import { counterModeOn, TABLETS_OFF } from './counter-mode';
import type { ResolvedSession } from './session';

const DAY = 24 * 60 * 60 * 1000;
export const DEVICE_TTL_DAYS = 90;
export const DEVICE_IDLE_DAYS = 14;
export const LAST_USED_EVERY_MS = 10 * 60 * 1000;
export const DEVICE_NAME_MAX = 40;
type Who = Pick<ResolvedSession, 'courseId' | 'isStaff' | 'operatorId' | 'actorId' | 'actorLabel'>;

/** The course owner only (Cam 2026-12-07). A staff login never pairs or removes a device, whatever its permissions. */
export function canPairDevices(s: Pick<ResolvedSession, 'isStaff' | 'operatorId'>): boolean {
  return !s.isStaff && !!s.operatorId;
}

export type DeviceResult<T> = ({ ok: true } & T) | { ok: false; status: 400 | 403 | 404 | 409; error: string };

/** A fresh device token: 32 random bytes, base64url. Returned once; only hashToken(token) is stored. */
export function newDeviceToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Why a device no longer works, or null while it does. Pure, so the rules are tested on their own. */
export function deviceDeadReason(d: { revokedAt: Date | null; expiresAt: Date; lastUsedAt: Date; counterArchivedAt?: Date | null }, now: Date): 'revoked' | 'expired' | 'unused' | 'counter_archived' | null {
  if (d.revokedAt) return 'revoked';
  if (d.expiresAt.getTime() <= now.getTime()) return 'expired';
  if (now.getTime() - d.lastUsedAt.getTime() >= DEVICE_IDLE_DAYS * DAY) return 'unused';
  if (d.counterArchivedAt) return 'counter_archived';
  return null;
}

/** Pair a device to one of this course's counters. Returns the token to hand the device once. */
export async function pairCounterDevice(req: Request | null, session: Who, input: { counterId: string; name?: string; installed?: boolean }, now = new Date()): Promise<DeviceResult<{ deviceId: string; token: string; expiresAt: Date; counterName: string }>> {
  if (!canPairDevices(session)) return { ok: false, status: 403, error: 'Only the course owner can set up a counter device.' };
  // Part 4b final review (2026-12-09): no new counter tablet while counter mode is off (lib/counter-mode), so with it off
  // no new counter session can start and the course's email logins work exactly as before counter mode.
  if (!counterModeOn()) return { ok: false, status: 409, error: TABLETS_OFF };
  const name = String(input.name ?? '').replace(/\s+/g, ' ').trim();
  if (name.length > DEVICE_NAME_MAX) return { ok: false, status: 400, error: `Keep the name to ${DEVICE_NAME_MAX} characters.` };
  const counter = await prisma.counter.findFirst({ where: { id: String(input.counterId ?? ''), courseId: session.courseId, archivedAt: null }, select: { id: true, name: true } });
  if (!counter) return { ok: false, status: 404, error: 'Counter not found' };
  const token = newDeviceToken();
  const expiresAt = new Date(now.getTime() + DEVICE_TTL_DAYS * DAY);
  const d = await prisma.counterDevice.create({ data: {
    courseId: session.courseId, counterId: counter.id, name, tokenHash: hashToken(token),
    registeredById: session.actorId, registeredBy: session.actorLabel, registeredStaff: session.isStaff,
    createdAt: now, lastUsedAt: now, expiresAt, installedAt: input.installed === true ? now : null,
  }, select: { id: true } });
  await securityEvent(req, { kind: 'new_device', surface: 'course', accountId: session.actorId, detail: `counter device paired: ${d.id}, counter ${counter.id}` });
  return { ok: true, deviceId: d.id, token, expiresAt, counterName: counter.name };
}

/** #802: the device's own page says it runs as the installed app. Only a working device, only the first time. */
export async function markCounterDeviceInstalled(deviceId: string, now = new Date()): Promise<void> {
  await prisma.counterDevice.updateMany({ where: { id: deviceId, revokedAt: null, installedAt: null }, data: { installedAt: now } });
}

export type ValidDevice = { id: string; courseId: string; counterId: string };
/** A working device with what the counter session needs (part 3): its name, its counter's name and tabs, and the hash
 *  of its one live session (lib/counter-session). Never the token or its hash. */
export type LiveDevice = ValidDevice & { name: string; sessionHash: string | null; installedAt: Date | null; counter: { name: string; tabs: string[]; takesCash: boolean } };

/**
 * The device this token belongs to, while it still works; else null. With `courseId`, a device of any other course
 * is null too (a route that knows its course passes it; the PIN pad takes the course FROM the device, never from the
 * request). Moves lastUsedAt.
 */
export async function validateCounterDevice(token: string | null | undefined, now = new Date(), opts: { courseId?: string } = {}): Promise<ValidDevice | null> {
  const d = await readCounterDevice(token, now, opts);
  return d ? { id: d.id, courseId: d.courseId, counterId: d.counterId } : null;
}

/** validateCounterDevice's one read, with the counter session's fields (COUNTER-MODE part 3). Same checks, same write. */
export async function readCounterDevice(token: string | null | undefined, now = new Date(), opts: { courseId?: string } = {}): Promise<LiveDevice | null> {
  if (!token || typeof token !== 'string' || token.length > 200) return null;
  const d = await prisma.counterDevice.findUnique({ where: { tokenHash: hashToken(token) }, include: { counter: { select: { archivedAt: true, name: true, tabs: true, takesCash: true } } } });
  if (!d) return null;
  if (opts.courseId !== undefined && d.courseId !== opts.courseId) return null;
  if (deviceDeadReason({ ...d, counterArchivedAt: d.counter.archivedAt }, now)) return null;
  if (now.getTime() - d.lastUsedAt.getTime() >= LAST_USED_EVERY_MS) {
    // Conditional: never revives a device removed in between, never moves lastUsedAt backwards.
    await prisma.counterDevice.updateMany({ where: { id: d.id, revokedAt: null, lastUsedAt: { lt: now } }, data: { lastUsedAt: now } });
  }
  return { id: d.id, courseId: d.courseId, counterId: d.counterId, name: d.name, sessionHash: d.sessionHash, installedAt: d.installedAt, counter: { name: d.counter.name, tabs: d.counter.tabs, takesCash: d.counter.takesCash } };
}

/** Remove one of this course's devices; it stops working on its next request. Owner only. */
export async function revokeCounterDevice(req: Request | null, session: Who, deviceId: string, now = new Date()): Promise<DeviceResult<{ deviceId: string }>> {
  if (!canPairDevices(session)) return { ok: false, status: 403, error: 'Only the course owner can remove a counter device.' };
  const r = await prisma.counterDevice.updateMany({ where: { id: String(deviceId ?? ''), courseId: session.courseId, revokedAt: null }, data: { revokedAt: now, revokedBy: session.actorLabel, revokedReason: 'removed' } });
  if (r.count !== 1) return { ok: false, status: 404, error: 'Device not found' };
  await securityEvent(req, { kind: 'access_changed', surface: 'course', accountId: session.actorId, detail: `counter device removed: ${deviceId}` });
  return { ok: true, deviceId };
}

/** The system removes a device (too many wrong PINs, its counter archived). Event written by the caller. */
export async function systemRevokeDevices(where: { id?: string; counterId?: string; courseId: string }, reason: 'pin_guessing' | 'counter_archived', now = new Date()): Promise<number> {
  const r = await prisma.counterDevice.updateMany({ where: { ...where, revokedAt: null }, data: { revokedAt: now, revokedBy: '', revokedReason: reason } });
  return r.count;
}

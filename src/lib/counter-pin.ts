// COUNTER-MODE part 2 (Cam 2026-12-07): counters, counter PINs and the PIN pad's checks. Part 3 calls them from Team →
// Counters (/api/operator/counters), the PIN pad (/api/counter/pin) and the counter session (lib/session).
//
// Cam's decisions this follows: the course chooses one PIN per person or one shared PIN per counter (both kinds are
// CounterPerson rows; a course may use either or both); a manager's PIN opens what that manager's login can (a person
// linked to a staff login or to the owner carries that login, re-read on every PIN); the owner adds counter staff and
// resets PINs (owner-only here); COUNTER-PINS: 6 digits, assigned (never chosen) and shown once.
//
// PINs, in one place:
//   - newPin(): crypto-random (randomInt), 6 digits, never a weak one (isWeakPin: one digit repeated, a run up or down,
//     a pair or triple repeated). Assigned under a per-course advisory lock and redrawn until no live PIN of the course
//     has it, so it is unique per course among live PINs. Because PINs are assigned, nobody is ever told one is taken.
//   - Stored as HMAC-SHA256(server secret, courseId + PIN), the repo's way for short codes (lib/member-login-code,
//     lib/setup-link-code, lib/inquiry-signin). Why not bcrypt/scrypt: a 6-digit PIN has a million values, so a slow
//     salted hash of a stolen table falls to brute force in hours anyway; the protection is the server secret (the
//     pepper), which is not in the database. Keyed with the course id, the same PIN at two courses is two different
//     hashes, and a deterministic hash lets the unique index (courseId, pinHash) hold uniqueness and lets a PIN be
//     found with one indexed read (no loop that compares against each PIN, so no timing that says how many exist).
//     The final comparison is timingSafeEqual. Rotating JWT_SECRET kills every PIN (owners re-assign), like sessions.
//   - The PIN pad has ONE answer for every PIN that doesn't open (PIN_WRONG): not a live PIN, a deactivated person, a
//     shared PIN of another counter, a disabled manager's PIN. It never says which PINs exist.
//   - Wrong PINs are counted per device over a ROLLING 24 HOURS (CounterPinMiss rows), and a right PIN does not clear
//     them (final review 2026-12-07: a reset on success let anyone who knows one PIN, a staff member, guess the others
//     forever, four at a time). The pad's state is worked out from those rows (padState): every 5th wrong PIN in the
//     window locks the pad, for 15, 30, 60, 120, then 240 minutes (5, 10, 15, 20, 25 wrong); the 30th wrong in 24 hours
//     removes the device, and so does the 150th wrong over the pairing's life (pinWrongTotal), so staying just under
//     the daily cap for weeks can't go on either. The owner pairs a removed device again. Every try is COUNTED
//     BEFORE it is compared (re-review 2026-12-07: writing the miss after the compare let a request that died between
//     the two, e.g. at a transaction timeout, be a guess nobody counted): a short transaction takes the device's lock
//     with pg_try_advisory_xact_lock (busy = another PIN is being counted on this device: answer "locked" at once,
//     never wait), re-reads the state, answers locked or removes the device if due, else writes the miss row and
//     commits. Only then is the PIN compared, outside any transaction; a right PIN deletes its own miss row again.
//     A request that dies after counting stays counted as wrong. Nothing is stored that can stick: a lock is worked
//     out from the rows, and a removal due but not written is written by the next try. While a try is being compared
//     its miss counts for everyone (a pending 5th try makes the pad read locked until it resolves, and a pending 30th
//     lets a try made meanwhile remove the device: only after 29 wrong in a day). Lock lengths are
//     approximate once misses age out of the 24 hours (a lock runs from the last of a multiple of five still in the
//     window). Why these numbers:
//     a counter's staff rarely mistype five times in one day on one tablet, and then wait 15 minutes or ask the owner;
//     a guesser gets at most 29 tries a day and 150 a pairing, which against a course with 20 live PINs is about
//     0.06% a day and 0.3% a pairing, each removal on record for the owner; 5 tries then 15 minutes matches the rest
//     of the app (member codes, setup codes, admin lockouts).
//   - Every PIN entry writes securityEvent(): signin_ok (right), signin_failed (wrong, or a device that no longer
//     works), locked_out (a lock starts, or the device is removed for guessing), rate_limited (tried while locked).
//     Adding, resetting and removing a PIN write access_changed. No PIN, hash or token is ever in an event or a log.
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { securityEvent } from './security-events';
import { COUNTER_LABEL_PREFIX } from './actor';
import { validateCounterDevice, systemRevokeDevices, type ValidDevice } from './counter-device';
import { hasProShop, hasSnackBar, type CountersAnswers } from './setup-counters';
import type { ResolvedSession } from './session';
import { PRESETS, type PermissionKey } from './staff-permissions';
import { drawerNeedsCloseOut, drawerHoldsAnything, drawerLockKey } from './drawer-state';
import { counterModeOn } from './counter-mode';

export const PIN_LENGTH = 6;
export const PIN_TRIES_PER_LOCK = 5;
/** Lock lengths, in minutes, at the 5th, 10th, 15th, 20th and 25th wrong PIN in 24 hours. */
export const LOCK_MINUTES = [15, 30, 60, 120, 240] as const;
/** Wrong PINs in a rolling 24 hours that remove the device. */
export const MAX_WRONG_24H = PIN_TRIES_PER_LOCK * (LOCK_MINUTES.length + 1);
/** Wrong PINs over one pairing's life that remove the device. */
export const MAX_WRONG_LIFE = 150;
export const MISS_WINDOW_MS = 24 * 60 * 60 * 1000;
/** The PIN pad's one answer for a PIN that doesn't open (mockup wording). */
export const PIN_WRONG = 'That PIN isn’t right.';
export const PIN_LOCKED = 'Too many wrong PINs. Try again later.';
export const PERSON_NAME_MAX = 40;
export const COUNTER_NAME_MAX = 40;
/** The rail tabs (OperatorNavKey) a counter can show. Home, Revenue, Schedule, Analytics, Team, Settings and Support
 *  never show at a counter (lanes/build.md "Course onboarding and counter mode", step 4). */
export const COUNTER_TABS = ['teesheet', 'shop', 'members', 'events'] as const;
export type CounterTab = typeof COUNTER_TABS[number];
export const COUNTER_KINDS = ['pro_shop', 'snack_bar', 'other'] as const;
export type CounterKind = typeof COUNTER_KINDS[number];

const rawSecret = process.env.JWT_SECRET || (process.env.NODE_ENV !== 'production' ? 'dev-secret-change-me' : undefined);
if (!rawSecret) throw new Error('JWT_SECRET is not set — refusing to hash counter PINs in production');
const KEY = `counter-pin:${rawSecret}`;

// ── Pure ──────────────────────────────────────────────────────────────────────

/** True for anything that is not 6 digits, and for PINs a person would guess first. */
export function isWeakPin(pin: string): boolean {
  if (!/^\d{6}$/.test(pin)) return true;
  const d = [...pin].map(Number);
  const step = (k: number) => d.every((v, i) => i === 0 || v === (d[i - 1] + k + 10) % 10);
  if (step(0) || step(1) || step(-1)) return true;                 // 111111, 123456, 890123, 654321, 109876
  if (pin === pin.slice(0, 2).repeat(3)) return true;              // 121212
  if (pin === pin.slice(0, 3).repeat(2)) return true;              // 123123
  return false;
}

/** A crypto-random 6-digit PIN that is not weak. */
export function newPin(): string {
  for (;;) {
    const pin = randomInt(0, 1_000_000).toString().padStart(PIN_LENGTH, '0');
    if (!isWeakPin(pin)) return pin;
  }
}

/** What is stored for a PIN: HMAC-SHA256 under the server secret, bound to the course. */
export function hashPin(courseId: string, pin: string): string {
  return createHmac('sha256', KEY).update(`${courseId}\n${pin}`).digest('hex');
}

/** Is `pin` the one stored for this course? Constant time; false for anything malformed. */
export function pinMatches(courseId: string, pin: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !/^\d{6}$/.test(String(pin ?? ''))) return false;
  const want = Buffer.from(storedHash, 'hex');
  const got = Buffer.from(hashPin(courseId, pin), 'hex');
  return want.length === 32 && want.length === got.length && timingSafeEqual(want, got);
}

/** Minutes the pad locks for at the n-th lock of the window (0-based); null = no lock left, remove the device. */
export function lockMinutes(level: number): number | null {
  return level >= 0 && level < LOCK_MINUTES.length ? LOCK_MINUTES[level] : null;
}

/**
 * The pad's state from a device's wrong PINs (their times, any order) and its life total. Pure. Locked while the
 * window holds a whole number of fives and the lock that the last of them started hasn't run out; no wrong PIN is
 * ever written while locked, so a count that is not a multiple of 5 means the last lock has passed.
 */
export function padState(missTimes: readonly Date[], now: Date, lifeTotal = 0): { count: number; lockedUntil: Date | null; lockMinutes: number | null; remove: boolean; triesLeft: number } {
  const inWindow = missTimes.map(t => t.getTime()).filter(t => t > now.getTime() - MISS_WINDOW_MS && t <= now.getTime()).sort((a, b) => a - b);
  const count = inWindow.length;
  const remove = count >= MAX_WRONG_24H || lifeTotal >= MAX_WRONG_LIFE;
  let lockedUntil: Date | null = null;
  let mins: number | null = null;
  if (!remove && count >= PIN_TRIES_PER_LOCK && count % PIN_TRIES_PER_LOCK === 0) {
    mins = lockMinutes(count / PIN_TRIES_PER_LOCK - 1);
    const until = mins == null ? null : new Date(inWindow[count - 1] + mins * 60_000);
    if (until && until > now) lockedUntil = until;
  }
  return { count, lockedUntil, lockMinutes: lockedUntil ? mins : null, remove, triesLeft: PIN_TRIES_PER_LOCK - (count % PIN_TRIES_PER_LOCK) };
}

/** The actor label a counter person's actions carry (lib/actor). */
export const counterLabel = (personId: string) => `${COUNTER_LABEL_PREFIX}${personId}`;

export type CounterDraft = { name: string; kind: CounterKind; takesCash: boolean; overnightCashCents: number; tabs: CounterTab[] };

/**
 * How setup's answers (CourseSetup.countersAnswers, lib/setup-counters) become counters when counter mode turns on:
 * one counter per register ("Pro shop", or "Pro shop 1", "Pro shop 2" …), cash and the overnight amount from the
 * answers, tabs from counterTabs' rule (pro shop: Tee sheet and Register, plus Memberships and Events when the course
 * said yes; snack bar: Register). Part 3 makes the rows from it on the owner's first visit to Team → Counters
 * (lib/counter-admin countersFromSetupOnce), once per course.
 */
export function countersFromSetup(a: CountersAnswers | null, extras: { hasMemberships: boolean | null; runsEvents: boolean | null }): CounterDraft[] {
  if (!a || a.runs === 'neither') return [];
  const takesCash = a.payments === 'cash_card';
  const overnightCashCents = takesCash ? a.floatCents ?? 0 : 0;
  const out: CounterDraft[] = [];
  const add = (label: string, kind: CounterKind, n: number, tabs: CounterTab[]) => {
    for (let i = 1; i <= n; i++) out.push({ name: n === 1 ? label : `${label} ${i}`, kind, takesCash, overnightCashCents, tabs });
  };
  if (hasProShop(a.runs)) add('Pro shop', 'pro_shop', a.proShopRegisters, ['teesheet', 'shop', ...(extras.hasMemberships ? ['members' as const] : []), ...(extras.runsEvents ? ['events' as const] : [])]);
  if (hasSnackBar(a.runs)) add('Snack bar', 'snack_bar', a.snackBarRegisters, ['shop']);
  return out;
}

/**
 * Cam 2026-12-07: a counter-staff PIN (no login) gets Front desk's permissions limited to the counter's tabs, with no
 * refunds, and a return under it needs a manager's PIN. So: the Front desk preset, minus every money power
 * (shop.return included: the return is approved by a manager's PIN, which carries that manager's own login), minus
 * what belongs to a tab a counter never shows (Revenue's money.cancellations, Support's messages.use), and minus a
 * tab's keys when this counter doesn't show that tab (teesheet: sheet.*; shop: shop.*). Members and Events add their
 * own keys (COUNTER_TAB_EXTRA below; Cam 2026-12-08). Part 3's counter session (lib/session resolveCounterSession) uses it.
 */
// Build 2026-12-07 under Cam's "no refunds": no cancelling (cancelling a paid round refunds it) and no no-shows
// (Undo no-show / "still coming" shares sheet.no_show and refunds); both wait for a manager's PIN in part 3.
export const COUNTER_STAFF_NEVER: PermissionKey[] = ['members.edit', 'shop.return', 'money.refund', 'money.refund_rounds', 'sheet.waive_fee', 'sheet.weather_cancel', 'sheet.cancel', 'sheet.no_show', 'shop.discount', 'money.cancellations', 'messages.use'];
// COUNTER-STAFF-PERMS (Cam 2026-12-08): "they should be able to manage and add members and stuff of that nature if
// they have members"; on the risk of a shared PIN he chose "Add + take dues". A counter showing Members gives its
// staff PINs See members plus members.counter (add a member at a tier, take dues at the tier's listed price by card,
// card reader, or cash in the open register — the routes check this, see api/operator/members and members/pay). Never
// members.edit: tier prices, status, "Runs until", a typed amount or a check, editing and removing members, and the
// residents list need a manager's PIN. One showing Events gives Run events. Credits and refunds stay money.refund,
// which a counter never has.
const COUNTER_TAB_EXTRA: Partial<Record<CounterTab, PermissionKey[]>> = { members: ['members.view', 'members.counter'], events: ['events.manage'] };
// COUNTER-MODE part 4b (final review 2026-12-08): at a counter that TAKES CASH, a staff PIN holding any key that takes
// cash there (Mark paid at the counter on the tee sheet, Add members and take dues, Sell on the Register) also opens and
// closes out that counter's drawer (shop.open, shop.close), whatever its tabs: a tee-sheet-only or members-only cash
// counter otherwise had cash it could never put in an open drawer. Never the other way round: the Register tab never
// brings sheet.counter_payment (round payments stay with the tee sheet tab; the shop route lets a Register cash counter
// take cash for its own items, lib/register-drawer mayTakeShopCash).
const CASH_KEYS: PermissionKey[] = ['sheet.counter_payment', 'members.counter', 'shop.sell'];
export function counterStaffPermissions(tabs: readonly string[], takesCash = false): PermissionKey[] {
  const frontDesk = PRESETS.find(p => p.key === 'front_desk')!.keys;
  const base = frontDesk.filter(k => !COUNTER_STAFF_NEVER.includes(k) && (k.startsWith('sheet.') ? tabs.includes('teesheet') : k.startsWith('shop.') ? tabs.includes('shop') : false));
  const extra = COUNTER_TABS.filter(t => tabs.includes(t)).flatMap(t => COUNTER_TAB_EXTRA[t] ?? []);
  const keys = [...new Set([...base, ...extra])].filter(k => !COUNTER_STAFF_NEVER.includes(k));
  const drawer: PermissionKey[] = takesCash && keys.some(k => CASH_KEYS.includes(k)) ? ['shop.open', 'shop.close'] : [];
  return [...new Set([...keys, ...drawer])];
}

// ── Owner actions ─────────────────────────────────────────────────────────────

type Who = Pick<ResolvedSession, 'courseId' | 'isStaff' | 'operatorId' | 'actorId' | 'actorLabel'>;
export type PinResultOf<T> = ({ ok: true } & T) | { ok: false; status: 400 | 403 | 404 | 409; error: string };
const OWNER_ONLY = { ok: false as const, status: 403 as const, error: 'Only the course owner can do that.' };
const isOwner = (s: Who) => !s.isStaff && !!s.operatorId;
const cleanName = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** Add a counter. Owner only. */
export async function createCounter(session: Who, input: Partial<CounterDraft>): Promise<PinResultOf<{ counterId: string }>> {
  if (!isOwner(session)) return OWNER_ONLY;
  const name = cleanName(input.name);
  if (!name || name.length > COUNTER_NAME_MAX) return { ok: false, status: 400, error: `Name the counter (up to ${COUNTER_NAME_MAX} characters).` };
  const kind = (COUNTER_KINDS as readonly string[]).includes(String(input.kind)) ? input.kind as CounterKind : 'other';
  const takesCash = input.takesCash !== false;
  const cents = takesCash ? Number(input.overnightCashCents ?? 0) : 0;
  if (!Number.isInteger(cents) || cents < 0 || cents > 500_000) return { ok: false, status: 400, error: 'Enter the cash left overnight, $0 to $5,000.' };
  const tabs = COUNTER_TABS.filter(t => (input.tabs ?? []).includes(t));
  const c = await prisma.counter.create({ data: { courseId: session.courseId, name, kind, takesCash, overnightCashCents: cents, tabs }, select: { id: true } });
  return { ok: true, counterId: c.id };
}

/**
 * Archive a counter: its devices are removed and its shared PIN stops at once. Owner only. History stays.
 * Part 4b final review (2026-12-09): never while its drawer is open or has a day not closed out (an archived counter's
 * drawer can't be counted or closed out any more, so the cash in it would be stranded): 409 "Close out its register
 * first." The check and the archive hold the drawer's lock, which a counter's drawer opening takes too (lib/register-open).
 */
export const CLOSE_OUT_FIRST = 'Close out its register first.';
export async function archiveCounter(req: Request | null, session: Who, counterId: string, now = new Date()): Promise<PinResultOf<{ counterId: string }>> {
  if (!isOwner(session)) return OWNER_ONLY;
  const id = String(counterId ?? '');
  const r = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${drawerLockKey(session.courseId, id)}))`;
    // Fourth final review (2026-12-09): with counter mode off nobody can reach this drawer to close it out, so an empty
    // one never blocks archiving (one still holding cash does: turn counter mode on to close it out).
    if (id && await drawerNeedsCloseOut(session.courseId, id, tx) && (counterModeOn() || await drawerHoldsAnything(session.courseId, id, tx))) return 'open' as const;
    return (await tx.counter.updateMany({ where: { id, courseId: session.courseId, archivedAt: null }, data: { archivedAt: now } })).count;
  });
  if (r === 'open') return { ok: false, status: 409, error: CLOSE_OUT_FIRST };
  if (r !== 1) return { ok: false, status: 404, error: 'Counter not found' };
  await systemRevokeDevices({ courseId: session.courseId, counterId }, 'counter_archived', now);
  await prisma.counterPerson.updateMany({ where: { courseId: session.courseId, counterId, kind: 'shared', active: true }, data: { active: false, pinHash: null, deactivatedAt: now } });
  await securityEvent(req, { kind: 'access_changed', surface: 'course', accountId: session.actorId, detail: `counter archived: ${counterId}; its devices and shared PIN stopped` });
  return { ok: true, counterId };
}

/** Give a person (or a counter's shared PIN) a PIN no live PIN of the course has, under the course's lock. */
async function assignPin(courseId: string, write: (pinHash: string, tx: Prisma.TransactionClient) => Promise<string>): Promise<{ id: string; pin: string }> {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`counter-pin:${courseId}`}))`;
    for (let i = 0; i < 50; i++) {
      const pin = newPin();
      const pinHash = hashPin(courseId, pin);
      // Under the lock every PIN write of this course waits its turn, so this read can't go stale before the write.
      if (await tx.counterPerson.findUnique({ where: { courseId_pinHash: { courseId, pinHash } }, select: { id: true } })) continue;
      return { id: await write(pinHash, tx), pin };
    }
    throw new Error('counter-pin: no free PIN after 50 draws');
  });
}

class SharedPinExists extends Error {}
class PersonChanged extends Error {}

export type NewPerson =
  | { kind: 'shared'; counterId: string }
  | { kind: 'person'; name?: string; counterId?: string | null; staffId?: string | null; operatorId?: string | null };

/**
 * Add a person with their own PIN, or a counter's shared PIN. Owner only. Returns the PIN to show ONCE; it is never
 * readable again (a lost PIN is reset). A person may stand for a staff login (staffId) or the owner (operatorId):
 * their PIN then opens what that login can.
 */
export async function addCounterPerson(req: Request | null, session: Who, input: NewPerson, now = new Date()): Promise<PinResultOf<{ personId: string; pin: string }>> {
  if (!isOwner(session)) return OWNER_ONLY;
  const courseId = session.courseId;
  const counterId = input.counterId ? String(input.counterId) : null;
  let counterName = '';
  if (counterId) {
    const c = await prisma.counter.findFirst({ where: { id: counterId, courseId, archivedAt: null }, select: { name: true } });
    if (!c) return { ok: false, status: 404, error: 'Counter not found' };
    counterName = c.name;
  }
  let name = '';
  let staffId: string | null = null;
  let operatorId: string | null = null;
  if (input.kind === 'shared') {
    if (!counterId) return { ok: false, status: 400, error: 'Pick the counter.' };
    if (await prisma.counterPerson.findFirst({ where: { courseId, counterId, kind: 'shared', active: true }, select: { id: true } })) return { ok: false, status: 409, error: 'That counter already has a shared PIN. Reset it instead.' };
    name = counterName;
  } else {
    staffId = input.staffId ? String(input.staffId) : null;
    operatorId = input.operatorId ? String(input.operatorId) : null;
    if (staffId && operatorId) return { ok: false, status: 400, error: 'Pick one person.' };
    if (staffId) {
      const st = await prisma.courseStaff.findFirst({ where: { id: staffId, courseId, active: true, disabledAt: null, removedAt: null }, select: { name: true } });
      if (!st) return { ok: false, status: 404, error: 'That person is not on this course’s team.' };
      name = cleanName(input.name) || st.name;
    } else if (operatorId) {
      const c = await prisma.course.findUnique({ where: { id: courseId }, select: { operatorId: true, operator: { select: { name: true } } } });
      if (!c || c.operatorId !== operatorId) return { ok: false, status: 404, error: 'That person is not this course’s owner.' };
      name = cleanName(input.name) || c.operator?.name || 'Owner';
    } else {
      name = cleanName(input.name);
    }
    if (!name || name.length > PERSON_NAME_MAX) return { ok: false, status: 400, error: `Enter their name (up to ${PERSON_NAME_MAX} characters).` };
    if (staffId || operatorId) {
      const has = await prisma.counterPerson.findFirst({ where: { courseId, ...(staffId ? { staffId } : { operatorId }) }, select: { id: true, active: true } });
      if (has?.active) return { ok: false, status: 409, error: 'They already have a PIN. Reset it instead.' };
      // A login whose PIN was removed gets it back on the SAME row (one row per login per course, unique), with a
      // new PIN: their past actions keep the same counter:<id> label.
      if (has) {
        const made = await assignPin(courseId, async (pinHash, tx) => {
          const r = await tx.counterPerson.updateMany({ where: { id: has.id, courseId, active: false }, data: { active: true, deactivatedAt: null, name, counterId, pinHash, pinSetAt: now, pinSetBy: session.actorLabel } });
          if (r.count !== 1) throw new PersonChanged();
          return has.id;
        }).catch(e => { if (e instanceof PersonChanged) return null; throw e; });
        if (!made) return { ok: false, status: 409, error: 'They already have a PIN. Reset it instead.' };
        await securityEvent(req, { kind: 'access_changed', surface: 'course', accountId: session.actorId, detail: `counter PIN given again: person ${made.id}` });
        return { ok: true, personId: made.id, pin: made.pin };
      }
    }
  }
  const kind = input.kind;
  let made: { id: string; pin: string };
  try {
    made = await assignPin(courseId, async (pinHash, tx) => {
      // Again under the course's lock, so two adds at once can't both give one counter a shared PIN.
      if (kind === 'shared' && await tx.counterPerson.findFirst({ where: { courseId, counterId, kind: 'shared', active: true }, select: { id: true } })) throw new SharedPinExists();
      return (await tx.counterPerson.create({ data: {
        courseId, kind, name, counterId, staffId, operatorId, pinHash, pinSetAt: now, pinSetBy: session.actorLabel,
      }, select: { id: true } })).id;
    });
  } catch (e) {
    if (e instanceof SharedPinExists) return { ok: false, status: 409, error: 'That counter already has a shared PIN. Reset it instead.' };
    if ((e as { code?: string })?.code === 'P2002') return { ok: false, status: 409, error: 'They already have a PIN. Reset it instead.' };
    throw e;
  }
  await securityEvent(req, { kind: 'access_changed', surface: 'course', accountId: session.actorId, detail: `counter PIN added: ${kind} ${made.id}` });
  return { ok: true, personId: made.id, pin: made.pin };
}

/** A new PIN for a person or a shared PIN; the old one stops at once. Owner only. Returns the PIN to show once. */
export async function resetCounterPin(req: Request | null, session: Who, personId: string, now = new Date()): Promise<PinResultOf<{ personId: string; pin: string }>> {
  if (!isOwner(session)) return OWNER_ONLY;
  const courseId = session.courseId;
  const p = await prisma.counterPerson.findFirst({ where: { id: String(personId ?? ''), courseId, active: true }, select: { id: true } });
  if (!p) return { ok: false, status: 404, error: 'Person not found' };
  const made = await assignPin(courseId, async (pinHash, tx) => {
    const r = await tx.counterPerson.updateMany({ where: { id: p.id, courseId, active: true }, data: { pinHash, pinSetAt: now, pinSetBy: session.actorLabel } });
    if (r.count !== 1) throw new Error('counter-pin: person changed during reset');
    return p.id;
  });
  await securityEvent(req, { kind: 'access_changed', surface: 'course', accountId: session.actorId, detail: `counter PIN reset: ${p.id}` });
  return { ok: true, personId: made.id, pin: made.pin };
}

/** Take a person's PIN away (they left, or the shared PIN is retired). The row stays for history. Owner only. */
export async function deactivateCounterPerson(req: Request | null, session: Who, personId: string, now = new Date()): Promise<PinResultOf<{ personId: string }>> {
  if (!isOwner(session)) return OWNER_ONLY;
  const r = await prisma.counterPerson.updateMany({ where: { id: String(personId ?? ''), courseId: session.courseId, active: true }, data: { active: false, pinHash: null, deactivatedAt: now } });
  if (r.count !== 1) return { ok: false, status: 404, error: 'Person not found' };
  await securityEvent(req, { kind: 'access_changed', surface: 'course', accountId: session.actorId, detail: `counter PIN removed: ${personId}` });
  return { ok: true, personId };
}

// ── The PIN pad ───────────────────────────────────────────────────────────────

/** Who a right PIN opened the counter for. actor* are lib/actor's fields; `login` is the account whose powers the
 *  PIN carries (a manager's or the owner's), null for counter staff, whose powers part 3 sets from the counter. */
export type CounterActor = {
  personId: string;
  courseId: string;
  counterId: string;
  deviceId: string;
  kind: 'person' | 'shared';
  login: { type: 'staff'; id: string } | { type: 'owner'; id: string } | null;
  actorId: string;
  actorName: string;
  actorLabel: string;
};

export type PinEntry =
  | { ok: true; actor: CounterActor }
  | { ok: false; reason: 'wrong'; error: string; triesLeft: number }
  | { ok: false; reason: 'locked'; error: string; until: Date }
  | { ok: false; reason: 'device'; error: string };

const DEVICE_GONE = 'This device isn’t set up for a counter any more. Ask the owner to set it up again.';

/** The person behind a hash on this device's course, if their PIN may open THIS counter now; else null. */
async function personFor(db: Prisma.TransactionClient | typeof prisma, device: ValidDevice, pin: string): Promise<CounterActor | null> {
  if (!/^\d{6}$/.test(pin)) return null;
  const pinHash = hashPin(device.courseId, pin);
  const p = await db.counterPerson.findUnique({ where: { courseId_pinHash: { courseId: device.courseId, pinHash } } });
  if (!p || !p.active || !pinMatches(device.courseId, pin, p.pinHash)) return null;
  if (p.kind === 'shared' ? p.counterId !== device.counterId : p.counterId != null && p.counterId !== device.counterId) return null;
  let login: CounterActor['login'] = null;
  let actorName = p.name;
  if (p.staffId) {
    const st = await db.courseStaff.findFirst({ where: { id: p.staffId, courseId: device.courseId, active: true, disabledAt: null, removedAt: null }, select: { name: true } });
    if (!st) return null;
    login = { type: 'staff', id: p.staffId };
    actorName = st.name.trim() || p.name;
  } else if (p.operatorId) {
    const c = await db.course.findUnique({ where: { id: device.courseId }, select: { operatorId: true, operator: { select: { name: true } } } });
    if (!c || c.operatorId !== p.operatorId) return null;
    login = { type: 'owner', id: p.operatorId };
    actorName = c.operator?.name?.trim() || p.name;
  }
  return {
    personId: p.id, courseId: device.courseId, counterId: device.counterId, deviceId: device.id,
    kind: p.kind === 'shared' ? 'shared' : 'person', login,
    actorId: p.id, actorName, actorLabel: counterLabel(p.id),
  };
}

/**
 * COUNTER-MODE part 4a: a PIN typed to APPROVE something (lib/counter-approval) instead of to open the pad. Counted and
 * locked exactly like a pad PIN (the same rows, the same lock, the same removal). `accept` decides whether the person
 * behind a right PIN may approve: a PIN it refuses is answered and COUNTED as a wrong PIN (its miss stays), so the
 * approval box says no more than the pad does. A right one writes `counter_approved` (with `detail`), not signin_ok.
 */
export type PinPurpose = { approve: { accept: (actor: CounterActor) => Promise<boolean>; detail: string } };

/**
 * One PIN typed on a counter device. The course is the DEVICE's, never the request's. Returns who it opened for, or
 * the pad's answer: wrong (with tries left before the next lock), locked (until when), or a device that no longer
 * works (removed, expired, or just removed for too many wrong PINs).
 */
export async function enterCounterPin(req: Request | null, deviceToken: string | null | undefined, pinRaw: unknown, now = new Date(), purpose?: PinPurpose): Promise<PinEntry> {
  const device = await validateCounterDevice(deviceToken, now);
  if (!device) {
    await securityEvent(req, { kind: 'signin_failed', surface: 'course', detail: 'counter PIN on a device that is not paired, removed or expired' });
    return { ok: false, reason: 'device', error: DEVICE_GONE };
  }
  const pin = String(pinRaw ?? '');
  const since = new Date(now.getTime() - MISS_WINDOW_MS);
  const removeDevice = async (db: Prisma.TransactionClient | typeof prisma) =>
    (await db.counterDevice.updateMany({ where: { id: device.id, revokedAt: null }, data: { revokedAt: now, revokedBy: '', revokedReason: 'pin_guessing' } })).count === 1;
  const removedAnswer = async (wrote: boolean, count: number, total: number): Promise<PinEntry> => {
    if (wrote) await securityEvent(req, { kind: 'locked_out', surface: 'course', detail: `counter device removed for wrong PINs: ${count} in 24 hours, ${total} since pairing, device ${device.id}` });
    return { ok: false, reason: 'device', error: DEVICE_GONE };
  };
  const lockedAnswer = async (until: Date): Promise<PinEntry> => {
    await securityEvent(req, { kind: 'rate_limited', surface: 'course', detail: `counter PIN while the pad is locked or busy, device ${device.id}` });
    return { ok: false, reason: 'locked', error: PIN_LOCKED, until };
  };

  // 1. Count the try first, in one short transaction that never waits for the device's lock.
  type Claim = { k: 'busy' } | { k: 'device' } | { k: 'locked'; until: Date } | { k: 'removed'; wrote: boolean; count: number; total: number } | { k: 'claimed'; missId: string };
  const claim: Claim = await prisma.$transaction(async tx => {
    const got = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext(${`counter-pad:${device.id}`})) AS ok`;
    if (!got[0]?.ok) return { k: 'busy' as const };
    const d = await tx.counterDevice.findUnique({ where: { id: device.id }, select: { revokedAt: true, pinWrongTotal: true } });
    if (!d || d.revokedAt) return { k: 'device' as const };
    const misses = (await tx.counterPinMiss.findMany({ where: { deviceId: device.id, at: { gt: since, lte: now } }, select: { at: true } })).map(m => m.at);
    const st = padState(misses, now, d.pinWrongTotal);
    // A removal that is due but was never written (whatever stopped it) is written now; nothing is compared.
    if (st.remove) return { k: 'removed' as const, wrote: await removeDevice(tx), count: st.count, total: d.pinWrongTotal };
    if (st.lockedUntil) return { k: 'locked' as const, until: st.lockedUntil };
    const miss = await tx.counterPinMiss.create({ data: { deviceId: device.id, at: now }, select: { id: true } });
    await tx.counterPinMiss.deleteMany({ where: { deviceId: device.id, at: { lte: since } } });
    await tx.counterDevice.update({ where: { id: device.id }, data: { pinWrongTotal: { increment: 1 } } });
    return { k: 'claimed' as const, missId: miss.id };
  });
  if (claim.k === 'busy') return lockedAnswer(now);
  if (claim.k === 'device') return { ok: false, reason: 'device', error: DEVICE_GONE };
  if (claim.k === 'locked') return lockedAnswer(claim.until);
  if (claim.k === 'removed') return removedAnswer(claim.wrote, claim.count, claim.total);

  // 2. Compare, outside any transaction. If this request dies from here on, the try stays counted as wrong.
  const found = await personFor(prisma, device, pin);
  // Part 4a: an approval PIN must also be one that may approve this (else it is a wrong PIN, counted as one).
  const actor = found && (!purpose?.approve || await purpose.approve.accept(found)) ? found : null;
  if (actor) {
    // 3. A right PIN takes its own try back (only that row), and nothing else: earlier wrong PINs still count.
    const gone = await prisma.counterPinMiss.deleteMany({ where: { id: claim.missId } });
    if (gone.count === 1) await prisma.counterDevice.updateMany({ where: { id: device.id, pinWrongTotal: { gt: 0 } }, data: { pinWrongTotal: { decrement: 1 } } });
    await securityEvent(req, purpose?.approve
      ? { kind: 'counter_approved', surface: 'course', accountId: actor.personId, detail: `counter approval: ${purpose.approve.detail}, device ${device.id}` }
      : { kind: 'signin_ok', surface: 'course', accountId: actor.personId, detail: `counter PIN, device ${device.id}` });
    return { ok: true, actor };
  }

  // A wrong PIN: its miss is already written; say what the pad is now.
  const [misses, d] = await Promise.all([
    prisma.counterPinMiss.findMany({ where: { deviceId: device.id, at: { gt: since, lte: now } }, select: { at: true } }),
    prisma.counterDevice.findUnique({ where: { id: device.id }, select: { pinWrongTotal: true } }),
  ]);
  const total = d?.pinWrongTotal ?? 0;
  const after = padState(misses.map(m => m.at), now, total);
  if (after.remove) return removedAnswer(await removeDevice(prisma), after.count, total);
  if (after.lockedUntil) {
    await securityEvent(req, { kind: 'locked_out', surface: 'course', detail: `counter PIN pad locked ${after.lockMinutes} min at ${after.count} wrong PINs in 24 hours, device ${device.id}` });
    return { ok: false, reason: 'locked', error: PIN_LOCKED, until: after.lockedUntil };
  }
  await securityEvent(req, { kind: 'signin_failed', surface: 'course', detail: purpose?.approve ? `counter approval PIN wrong or not allowed to approve, device ${device.id}` : `counter PIN wrong, device ${device.id}` });
  return { ok: false, reason: 'wrong', error: PIN_WRONG, triesLeft: after.triesLeft };
}

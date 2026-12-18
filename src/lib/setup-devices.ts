// #802 (Beast 2026-12-18: "they sign into the site on each device and then say that it is 'snack bar' and it gives
// them that pin and then that is officially signed in on that device and then it should automatically update here as
// a device"): setup's Set up your devices, built from what is real instead of a typed list.
//
//   - setupDevices: the owner's device list. The course's working counter devices (CounterDevice: paired, not removed,
//     within their 90 days and used in the last 14, the PIN pad's own rule) with their counter, whether the app is
//     installed and when each was last used; plus the owner's own dashboard devices (OperatorDevice rows last used by
//     the course owner's login, not removed). Owner only, this session's course only. Never a token or its hash.
//   - pairedCounterPin: the counter's shared PIN, for the pair call's answer only (api/counter/pair). A counter with no
//     shared PIN gets one; `fresh` resets the one it has. Owner only, through lib/counter-pin's own owner-only writers
//     (which write their access_changed events). The PIN goes back to the caller and nowhere else: never logged.
//   - ownerAppInstalled: Go live's "Your own phone has the app", from the owner's own phones that ran as the app.
import { prisma } from './prisma';
import { deviceDeadReason } from './counter-device';
import { addCounterPerson, resetCounterPin } from './counter-pin';
import type { ResolvedSession } from './session';

type Who = Pick<ResolvedSession, 'courseId' | 'isStaff' | 'operatorId' | 'actorId' | 'actorLabel'>;
const isOwner = (s: Who) => !s.isStaff && !!s.operatorId;

/** One counter the device can become, and whether everyone at it already shares a PIN. */
export type SetupCounter = { id: string; name: string; hasPin: boolean };
export type SetupCounterDevice = { id: string; name: string; counterId: string; counter: string; pairedAt: string; lastUsedAt: string; installed: boolean; current: boolean };
export type SetupOwnDevice = { id: string; label: string; installed: boolean; lastSeenAt: string; current: boolean };
export type SetupDevices = { counters: SetupCounter[]; counterDevices: SetupCounterDevice[]; ownDevices: SetupOwnDevice[] };

/** The owner's own devices shown: the most recent this many. */
export const OWN_DEVICES_MAX = 20;

/** Everything setup's Set up your devices shows. `here`: the ids of the counter device and the dashboard device this
 *  browser is (the caller resolved them for this course), so the list can say "this one". */
export async function setupDevices(session: Who, here: { counterDeviceId: string | null; deviceId: string | null }, now = new Date()): Promise<SetupDevices | null> {
  if (!isOwner(session)) return null;
  const courseId = session.courseId;
  const [counters, shared, devices, own] = await Promise.all([
    prisma.counter.findMany({ where: { courseId, archivedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true } }),
    prisma.counterPerson.findMany({ where: { courseId, kind: 'shared', active: true }, select: { counterId: true } }),
    prisma.counterDevice.findMany({
      where: { courseId, revokedAt: null, counter: { archivedAt: null } }, orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, counterId: true, createdAt: true, lastUsedAt: true, expiresAt: true, revokedAt: true, installedAt: true, counter: { select: { name: true } } },
    }),
    prisma.operatorDevice.findMany({
      where: { courseId, revokedAt: null, operatorId: session.operatorId },
      orderBy: { lastSeenAt: 'desc' }, take: OWN_DEVICES_MAX,
      select: { id: true, name: true, browser: true, lastSeenAt: true, installedAt: true },
    }),
  ]);
  const withPin = new Set(shared.map(p => p.counterId));
  return {
    counters: counters.map(c => ({ id: c.id, name: c.name, hasPin: withPin.has(c.id) })),
    counterDevices: devices.filter(d => !deviceDeadReason(d, now)).map(d => ({
      id: d.id, name: d.name || d.counter.name, counterId: d.counterId, counter: d.counter.name,
      pairedAt: d.createdAt.toISOString(), lastUsedAt: d.lastUsedAt.toISOString(), installed: !!d.installedAt, current: d.id === here.counterDeviceId,
    })),
    ownDevices: own.map(d => ({
      id: d.id, label: d.name || d.browser || 'This device', installed: !!d.installedAt, lastSeenAt: d.lastSeenAt.toISOString(), current: d.id === here.deviceId,
    })),
  };
}

export type PairedPin = { pin?: string; pinKept?: boolean; pinError?: string };
export const PIN_NOT_MADE = 'Paired, but the PIN didn’t come through. Give this counter a PIN from Team, Counters on your own device.';

/** The counter's shared PIN for the pair call's answer (see the top of this file). Never throws. */
export async function pairedCounterPin(req: Request | null, session: Who, counterId: string, fresh: boolean): Promise<PairedPin> {
  try {
    const has = await prisma.counterPerson.findFirst({ where: { courseId: session.courseId, counterId, kind: 'shared', active: true }, select: { id: true } });
    if (has && !fresh) return { pinKept: true };
    const r = has ? await resetCounterPin(req, session, has.id) : await addCounterPerson(req, session, { kind: 'shared', counterId });
    if (r.ok) return { pin: r.pin };
    // Two pairings at once on a counter with no PIN: the other one made it, so this counter has one to use.
    if (!has && r.status === 409) return { pinKept: true };
    return { pinError: PIN_NOT_MADE };
  } catch (e) {
    console.error(JSON.stringify({ ev: 'counter.pair_pin_fail', error: e instanceof Error ? e.message : String(e) }));
    return { pinError: PIN_NOT_MADE };
  }
}

/** A phone, told from the browser label OperatorDevice keeps ("Safari on iPhone", "Chrome on Android"; an iPhone's
 *  Home Screen app says just "iPhone"): lib/operator-device browserLabel. An Android tablet says "Android" too, so it
 *  counts; an iPad, a Mac, Windows or a Chromebook never does. */
export const isPhoneLabel = (browser: string) => /(^| on )(iPhone|Android)$/.test(browser.trim());

/** Go live's "Your own phone has the app": one of the owner's own dashboard devices (not removed) that is a phone ran
 *  as the installed app. Pure, over the course's rows (already only those with installedAt). */
export function ownerAppInstalled(c: { operatorId: string | null; operatorDevices: { operatorId: string | null; browser: string }[] }): boolean {
  return !!c.operatorId && c.operatorDevices.some(d => d.operatorId === c.operatorId && isPhoneLabel(d.browser));
}

/** The admin's Setup answers: the course's devices in one line each. Pure. */
export function deviceLines(c: { counterDevices: { name: string; counter: { name: string }; installedAt: Date | null; createdAt: Date; lastUsedAt: Date; expiresAt: Date; revokedAt: Date | null }[]; ownDevices: { name: string; browser: string; installedAt: Date | null }[] }, now = new Date()): string[] {
  const app = (at: Date | null) => (at ? 'app installed' : 'in the browser');
  return [
    ...c.counterDevices.filter(d => !deviceDeadReason(d, now)).map(d => `${d.name || d.counter.name} · ${d.counter.name} counter · ${app(d.installedAt)}`),
    ...c.ownDevices.map(d => `${d.name || d.browser || 'Owner’s device'} · owner’s own · ${app(d.installedAt)}`),
  ];
}

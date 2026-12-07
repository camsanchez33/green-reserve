// COUNTER-MODE part 3 (Cam 2026-12-07): Team → Counters, the course owner's page for counters, counter PINs and
// counter tablets. The writes are lib/counter-pin's and lib/counter-device's owner-only functions; this file adds the
// two things the page needs on top:
//   - countersFromSetupOnce: the first time the owner opens Counters and the course has NO counter rows at all (none
//     archived either), its counters are made from setup's answers (CourseSetup.countersAnswers, SETUP-COUNTERS-FORMS)
//     by countersFromSetup: one per register, cash and overnight amount from the answers, tabs by counterTabs' rule.
//     Under a per-course advisory lock, so two first visits at once make them once. An owner who archives every
//     counter never gets them made again (the archived rows count).
//   - listCounters: what the page shows. Never a PIN (they are shown once, when given), a PIN hash or a device token.
import { prisma } from './prisma';
import { countersFromSetup } from './counter-pin';
import { deviceDeadReason } from './counter-device';
import { readCountersAnswers } from './setup-counters';

/** Make the course's counters from setup's answers when it has none. Returns how many were made (0 when it had some). */
export async function countersFromSetupOnce(courseId: string): Promise<number> {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`counter-setup:${courseId}`}))`;
    if (await tx.counter.count({ where: { courseId } })) return 0;
    const setup = await tx.courseSetup.findUnique({ where: { courseId }, select: { countersAnswers: true, hasMemberships: true, runsEvents: true } });
    const drafts = countersFromSetup(readCountersAnswers(setup?.countersAnswers ?? null), { hasMemberships: setup?.hasMemberships ?? null, runsEvents: setup?.runsEvents ?? null });
    if (!drafts.length) return 0;
    await tx.counter.createMany({ data: drafts.map(d => ({ courseId, ...d })) });
    return drafts.length;
  });
}

export type ListedCounterDevice = { id: string; name: string; pairedAt: string; lastUsedAt: string; expiresAt: string; current: boolean };
export type ListedCounter = {
  id: string; name: string; kind: string; takesCash: boolean; overnightCashCents: number; tabs: string[];
  /** The counter's shared PIN, if it has one (when it was given, never the PIN). */
  shared: { personId: string; pinSetAt: string | null } | null;
  devices: ListedCounterDevice[];
  /** Devices taken off in the last 14 days for too many wrong PINs, so the owner sees why a tablet stopped. */
  removedForGuessing: { id: string; name: string; at: string }[];
};
export type ListedPerson = { id: string; name: string; counterId: string | null; login: 'staff' | 'owner' | null; pinSetAt: string | null };
export type PinCandidate = { kind: 'staff' | 'owner'; id: string; name: string };

const RECENT_MS = 14 * 24 * 60 * 60 * 1000;

/** Everything Team → Counters shows for one course. `thisDeviceId`: the counter device this browser is, if any. */
export async function listCounters(courseId: string, thisDeviceId: string | null, now = new Date()) {
  const [counters, people, staff, course] = await Promise.all([
    prisma.counter.findMany({
      where: { courseId, archivedAt: null }, orderBy: { createdAt: 'asc' },
      include: { devices: { where: { OR: [{ revokedAt: null }, { revokedReason: 'pin_guessing', revokedAt: { gt: new Date(now.getTime() - RECENT_MS) } }] }, orderBy: { createdAt: 'asc' } } },
    }),
    prisma.counterPerson.findMany({ where: { courseId, active: true }, orderBy: { createdAt: 'asc' }, select: { id: true, kind: true, name: true, counterId: true, staffId: true, operatorId: true, pinSetAt: true } }),
    prisma.courseStaff.findMany({ where: { courseId, active: true, removedAt: null, disabledAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true, email: true } }),
    prisma.course.findUnique({ where: { id: courseId }, select: { operatorId: true, operator: { select: { name: true } } } }),
  ]);
  const listed: ListedCounter[] = counters.map(c => {
    const shared = people.find(p => p.kind === 'shared' && p.counterId === c.id);
    return {
      id: c.id, name: c.name, kind: c.kind, takesCash: c.takesCash, overnightCashCents: c.overnightCashCents, tabs: c.tabs,
      shared: shared ? { personId: shared.id, pinSetAt: shared.pinSetAt?.toISOString() ?? null } : null,
      devices: c.devices.filter(d => !deviceDeadReason(d, now)).map(d => ({
        id: d.id, name: d.name, pairedAt: d.createdAt.toISOString(), lastUsedAt: d.lastUsedAt.toISOString(), expiresAt: d.expiresAt.toISOString(), current: d.id === thisDeviceId,
      })),
      removedForGuessing: c.devices.filter(d => d.revokedReason === 'pin_guessing' && d.revokedAt).map(d => ({ id: d.id, name: d.name, at: d.revokedAt!.toISOString() })),
    };
  });
  const own = people.filter(p => p.kind === 'person');
  const linkedStaff = new Set(own.map(p => p.staffId).filter(Boolean));
  const ownerHasPin = own.some(p => p.operatorId);
  const candidates: PinCandidate[] = [
    ...(course?.operatorId && !ownerHasPin ? [{ kind: 'owner' as const, id: course.operatorId, name: course.operator?.name?.trim() || 'Owner' }] : []),
    ...staff.filter(s => !linkedStaff.has(s.id)).map(s => ({ kind: 'staff' as const, id: s.id, name: s.name.trim() || s.email })),
  ];
  const persons: ListedPerson[] = own.map(p => ({
    id: p.id, name: p.name, counterId: p.counterId, login: p.staffId ? 'staff' : p.operatorId ? 'owner' : null, pinSetAt: p.pinSetAt?.toISOString() ?? null,
  }));
  return { counters: listed, people: persons, candidates };
}

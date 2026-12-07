// COUNTER-MODE PR 1 (Cam 2026-12-07): who did it, in one place. Every operator route and lib that records an
// actor reads these three fields off the resolved session instead of `session.email` or
// `session.staffId ?? session.operatorId`, so a person who signs in another way later (a counter PIN: no email)
// is attributed by the same code.
//   actorId    — the login's own row id (CourseStaff.id for staff, CourseOperator.id for the owner).
//   actorName  — that row's name, read with the session ('' when it has none).
//   actorLabel — the string stored in the text columns (soldBy, closedBy, openedBy, createdBy …). For today's
//                owner and staff logins it is the sign-in email, byte for byte what was stored before.
// scripts/actor-attribution-test.ts pins both the stored strings and the ban on `session.email` in operator routes.
import { prisma } from './prisma';

export interface SessionActor {
  isStaff: boolean;
  actorId: string;
  actorName: string;
  actorLabel: string;
}

/** A label a counter person's actions will carry once counter mode ships (`counter:<id>`); nothing writes one yet. */
export const COUNTER_LABEL_PREFIX = 'counter:';

/** The actor fields of an owner or staff email login. */
export function loginActor(id: string, email: string, name: string | null | undefined): Pick<SessionActor, 'actorId' | 'actorName' | 'actorLabel'> {
  return { actorId: id, actorName: name ?? '', actorLabel: email };
}

/** The booking/sale event actor: `{ type: 'staff', id }` for the owner too, as these routes always wrote it. */
export const eventActor = (s: Pick<SessionActor, 'actorId'>) => ({ type: 'staff' as const, id: s.actorId });

/** The CourseSettingChange actor: the login's own row, never the request. */
export const settingActor = (s: Pick<SessionActor, 'isStaff' | 'actorId' | 'actorName'>) =>
  ({ type: s.isStaff ? 'staff' as const : 'operator' as const, id: s.actorId, name: s.actorName });

/** Who is writing a message or a note: the person's name, else their label. */
export const senderOf = (s: Pick<SessionActor, 'actorId' | 'actorName' | 'actorLabel'>) => ({ id: s.actorId, name: s.actorName || s.actorLabel });

/**
 * Display names for stored actor labels on one course. Today a label is a sign-in email, matched case-blind to the
 * course's staff and its owner; a label with no name on file is left out (the caller shows what it has, see
 * actorDisplay). The one place a `counter:<id>` label will be resolved too.
 */
export async function actorNames(courseId: string, labels: string[]): Promise<Map<string, string>> {
  const want = [...new Set(labels.filter(e => e.includes('@')).map(e => e.toLowerCase()))];
  const out = new Map<string, string>();
  if (!want.length) return out;
  const [staff, course] = await Promise.all([
    prisma.courseStaff.findMany({ where: { courseId }, select: { email: true, name: true } }), // a course's staff list is short; matched case-blind below
    prisma.course.findUnique({ where: { id: courseId }, select: { operator: { select: { email: true, name: true } } } }),
  ]);
  for (const p of [...staff, ...(course?.operator ? [course.operator] : [])]) if (p.name.trim() && want.includes(p.email.toLowerCase())) out.set(p.email.toLowerCase(), p.name.trim());
  return out;
}

/** The name for a stored label, else the label itself. */
export const actorDisplay = (names: Map<string, string>, label: string) => names.get(label.toLowerCase()) ?? label;

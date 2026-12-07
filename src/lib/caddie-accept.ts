// CADDIE-ACCEPT (Cam 2026-12-07): before anyone at a course can use Caddie, the course OWNER accepts this notice once.
// Recorded on the Course row (caddieAcceptedAt, caddieAcceptedBy = the owner's CourseOperator id), written once and
// never overwritten. Until then lib/caddie refuses start, turn and poll on the server (CaddieLogin.accepted), and the
// widget shows staff NOT_ACCEPTED_WORDS. The log line carries ids and the outcome, never text.
import { prisma } from './prisma';

/** The notice, word for word (Cam 2026-12-07). */
export const CADDIE_NOTICE = 'Caddie is an AI assistant. Its answers can be wrong, so check anything important. Your questions and the course data it reads are processed by Anthropic to answer them. Caddie only drafts changes; a person confirms every change in the dashboard.';
/** What anyone at a course sees, and what start and turn answer, before the owner has accepted. */
export const NOT_ACCEPTED_WORDS = 'Caddie isn’t turned on yet. Your course owner can turn it on.';

export type AcceptResult = { ok: true; accepted: true; already: boolean } | { ok: false; status: number; error: string };

/**
 * The owner accepts for their course. Only an owner login (not staff); the course and operator come from the session.
 * The write is conditional (only while caddieAcceptedAt is null), so the first acceptance stands and a second one
 * changes nothing.
 */
export async function acceptCaddie(who: { courseId: string; isStaff: boolean; operatorId: string | null }, now = new Date(), log: (e: Record<string, unknown>) => void = e => console.log(JSON.stringify(e))): Promise<AcceptResult> {
  if (who.isStaff || !who.operatorId || !who.courseId) {
    log({ ev: 'caddie.accept', courseId: who.courseId || null, outcome: 'refused_not_owner' });
    return { ok: false, status: 403, error: 'Only the course owner can turn Caddie on.' };
  }
  const r = await prisma.course.updateMany({ where: { id: who.courseId, operatorId: who.operatorId, caddieAcceptedAt: null }, data: { caddieAcceptedAt: now, caddieAcceptedBy: who.operatorId } });
  if (r.count === 1) { log({ ev: 'caddie.accept', courseId: who.courseId, operatorId: who.operatorId, outcome: 'accepted' }); return { ok: true, accepted: true, already: false }; }
  const c = await prisma.course.findUnique({ where: { id: who.courseId }, select: { caddieAcceptedAt: true, operatorId: true } });
  if (c?.caddieAcceptedAt) { log({ ev: 'caddie.accept', courseId: who.courseId, operatorId: who.operatorId, outcome: 'already' }); return { ok: true, accepted: true, already: true }; }
  log({ ev: 'caddie.accept', courseId: who.courseId, outcome: 'refused_not_owner' });
  return { ok: false, status: 403, error: 'Only the course owner can turn Caddie on.' };
}

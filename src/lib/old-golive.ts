// RETIRE-OLD-INQUIRY (Cam 2026-12-06): the go-live gate of a course of the old setup-sheet era (built from its sheet,
// no CourseSetup row), read for display. goLive() (lib/course-golive goLiveGate) refuses such a course on exactly two
// absolutes, Stripe connected and the Operator Agreement accepted, and on nothing else; this reads them with the same
// two calls, so a list or page that says "Ready: Set live" is never more hopeful than Set live itself. goLive() always
// runs the real gate. Server only (the agreement read touches legal/documents on disk).
import { prisma } from './prisma';
import { computeStripeGoLiveCheck } from './go-live-preflight';
import { hasAcceptedAgreement } from './agreement-gate';
import type { OldGate } from './inquiry-status';
import { readerGate } from './reader-orders';

/** One course's gate. goLiveGate refuses on Stripe only when the check exists and is not ok. `live`: the course is
 *  already live (Course.active), whatever its inquiry's status says: never offered Set live again. `reader`
 *  (READER-LEND, only while READER_REQUIRED and not a test course): a card reader has been seen online, read from
 *  Course.readerOnlineAt as last stamped (Set live itself asks Stripe again first). */
export async function oldGate(courseId: string): Promise<OldGate> {
  const [stripeCheck, agreement, c] = await Promise.all([
    computeStripeGoLiveCheck(courseId), hasAcceptedAgreement(courseId),
    prisma.course.findUnique({ where: { id: courseId }, select: { active: true, isTest: true, readerOnlineAt: true, readerOrders: { where: { openKey: { not: null } }, select: { status: true } } } }),
  ]);
  const reader = c ? readerGate(c) : undefined;
  return { stripe: !(stripeCheck && !stripeCheck.ok), agreement, live: !!c?.active, ...(reader ? { reader: reader.ready } : {}) };
}

/** The gate of each course, by id (a handful: courses of the old setup not yet live). */
export async function oldGates(courseIds: string[]): Promise<Map<string, OldGate>> {
  const ids = [...new Set(courseIds)];
  const gates = await Promise.all(ids.map(oldGate));
  return new Map(ids.map((id, i) => [id, gates[i]]));
}

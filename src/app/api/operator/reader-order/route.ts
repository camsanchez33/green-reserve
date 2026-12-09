import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';
import { readerSwitch } from '@/lib/reader-switch';
import { requestReader } from '@/lib/reader-orders';

// READER-1 (Cam 2026-12-07), then READER-LEND (Cam 2026-12-08): the owner asks GreenReserve for the course's card
// reader in setup. GreenReserve lends it free (lib/reader-orders): nothing is charged and Stripe is not called here.
// Answers 404 to everything while READER_LEND_ON is off (lib/reader-switch), checked before the session. The course
// is the session's, never the body's.
//
// POST { action: 'request', model, shipTo }  the OWNER only (a manager gets 403: the reader is lent to the owner's
//        course on the owner's word). Answers { id, status: 'requested', changed }. One open request per course;
//        pressing again while it is still 'requested' changes the reader or the address, after that it is refused.
// The page reads the request itself from GET /api/operator/setup (`reader`).

export const dynamic = 'force-dynamic';

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });

export async function POST(req: NextRequest) {
  if (!readerSwitch.lendOn()) return notFound();
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = requirePermission(session, 'settings.edit');
  if (denied) return denied;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

  if (body.action === 'request') {
    if (session.isStaff || !session.operatorId) return NextResponse.json({ error: 'Only the course owner can ask for the card reader.' }, { status: 403 });
    if (!(await rateLimit(`reader-order:${session.courseId}`, 12, 3600))) return NextResponse.json({ error: 'Too many tries. Wait a few minutes and try again.' }, { status: 429 });
    const r = await requestReader(session.courseId, { kind: 'owner', operatorId: session.operatorId }, { model: body.model, shipTo: body.shipTo });
    if (!r.ok) return r.status === 404 ? notFound() : NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json(r.value);
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}

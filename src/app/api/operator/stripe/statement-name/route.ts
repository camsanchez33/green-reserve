import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, STAFF_FORBIDDEN } from '@/lib/session';
import { prisma } from '@/lib/prisma';
import { syncStatementName, setStatementNameByOwner, statementView } from '@/lib/statement-name-sync';

// STATEMENT-NAME (Cam 2026-12-07): the name golfers see on their card statement for this course's charges, on
// setup's Get paid page. The owner's alone, like the rest of Get paid: a staff login is refused on both verbs, and
// the course is always the session's active course (never a value from the request).
//   GET    what the statement shows now. An account with no name gets one from the course name here (existing
//          accounts are filled in on the owner's next visit; lib/statement-name-sync, which never replaces a name
//          the owner set).
//   PATCH  { name } the owner's own name, checked by Stripe's rules on the server, sent to the course's Stripe
//          account, and kept in the course's settings history (CourseSettingChange).

async function owner(): Promise<{ refused: NextResponse } | { refused: null; courseId: string; operatorId: string }> {
  const session = await resolveDashboardSession();
  if (!session) return { refused: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (session.isStaff || !session.operatorId) return { refused: NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 }) };
  return { refused: null, courseId: session.courseId, operatorId: session.operatorId };
}

export async function GET() {
  const o = await owner();
  if (o.refused) return o.refused;
  const state = await syncStatementName({ id: o.courseId });
  if (state) return NextResponse.json(statementView(state));
  // Stripe didn't answer: show our own record rather than nothing.
  const course = await prisma.course.findUnique({ where: { id: o.courseId }, select: { statementDescriptor: true, statementPrefix: true, statementSetBy: true, statementError: true } });
  if (!course) return NextResponse.json({ error: 'No course' }, { status: 404 });
  return NextResponse.json(statementView(course));
}

export async function PATCH(req: NextRequest) {
  const o = await owner();
  if (o.refused) return o.refused;
  const body = await req.json().catch(() => null) as { name?: unknown } | null;
  const me = await prisma.courseOperator.findUnique({ where: { id: o.operatorId }, select: { name: true } });
  const r = await setStatementNameByOwner(o.courseId, body?.name, { id: o.operatorId, name: me?.name ?? '' });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(statementView(r.state));
}

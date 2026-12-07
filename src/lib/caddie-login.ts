// CADDIE (Cam 2026-12-07): who is asking, for every Caddie route. The same checks the current assistant's route makes
// (src/app/api/birdie/chat): a signed-in course login (resolveDashboardSession), the key and the operator switch
// (birdieEnabled, ASSISTANT_OFF "operator"), and the course's own switch (Settings → Assistant, assistantStaffOn).
// Plus requirePermission(sheet.view), which every staff login holds (it is locked on in staff-permissions), so who may
// use the assistant is unchanged. The course is the session's, always; nothing here reads a request body.
import { NextResponse } from 'next/server';
import { prisma } from './prisma';
import { resolveDashboardSession, requirePermission, can, type ResolvedSession } from './session';
import { birdieEnabled } from './birdie/guardrails';
import { personaOff } from './assistant/switches';
import type { CaddieLogin } from './caddie';

export type CaddieGate = { res: Response } | { session: ResolvedSession; login: CaddieLogin; courseName: string };

/** The login as Caddie's handlers take it. `actor` names the person: o: an owner login, s: a staff login (lib/actor id). */
export function caddieLoginOf(session: ResolvedSession, timezone: string | null): CaddieLogin {
  return { courseId: session.courseId, actor: `${session.isStaff ? 's' : 'o'}:${session.actorId}`, timezone, can: key => can(session, key) };
}

/** `already`: a session the route has just resolved (GET), so it isn't read twice. */
export async function resolveCaddieLogin(already?: ResolvedSession): Promise<CaddieGate> {
  const session = already ?? await resolveDashboardSession();
  if (!session) return { res: NextResponse.json({ error: 'Sign in to use Caddie.' }, { status: 401 }) };
  const denied = requirePermission(session, 'sheet.view');
  if (denied) return { res: denied };
  if (!birdieEnabled() || personaOff('operator')) return { res: NextResponse.json({ error: 'Caddie is switched off right now.' }, { status: 503 }) };
  const course = await prisma.course.findUnique({ where: { id: session.courseId }, select: { name: true, timezone: true, assistantStaffOn: true } });
  if (!course) return { res: NextResponse.json({ error: 'Course not found.' }, { status: 404 }) };
  if (course.assistantStaffOn === false) return { res: NextResponse.json({ error: 'Your course has the assistant switched off (Settings → Assistant).' }, { status: 503 }) };
  return { session, login: caddieLoginOf(session, course.timezone ?? null), courseName: course.name };
}

import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { prisma } from '@/lib/prisma';
import { todayIn } from '@/lib/course-time';
import { DRAWER_COOKIE, drawerChoice, mayPickDrawer } from '@/lib/register-drawer';

// COUNTER-MODE part 4b (Cam 2026-12-08, "Pick a counter's drawer"): at a course with counters, an email login picks
// which counter's register (drawer) it is at before taking cash. The pick is remembered in this browser for the
// course's day (httpOnly cookie) and is checked again on every request (lib/register-drawer registerFor): only a live
// counter of THIS course that takes cash. A counter tablet never picks (its drawer is its own counter's).
//   GET  → { counters: [{ id, name }], current } or { counters: [], current: null, none: true } (no counters here)
//   POST { counterId } → the same, with the pick made; 404 for any id that isn't one of this course's cash counters
//   ('' = the course register, only while it still has a session to count: second review 2026-12-08).
// Any login that takes cash may pick (lib/register-drawer DRAWER_KEYS), not only Sell.
export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!mayPickDrawer(session)) return requirePermission(session, 'sheet.counter_payment') ?? NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const c = await drawerChoice(session);
  return NextResponse.json(c ?? { counters: [], current: null, none: true }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!mayPickDrawer(session)) return requirePermission(session, 'sheet.counter_payment') ?? NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (session.counter) return NextResponse.json({ error: 'A counter tablet uses its own counter’s register.' }, { status: 409 });
  const body = await req.json().catch(() => ({})) as { counterId?: unknown };
  const id = typeof body.counterId === 'string' ? body.counterId : null;
  // Only what drawerChoice offers now: a live cash counter of this course, or the course register while it has a session.
  const choice = await drawerChoice(session);
  const counter = id === null ? null : choice?.counters.find(c => c.id === id) ?? null;
  if (!counter) return NextResponse.json({ error: 'Pick one of this course’s counters that takes cash.' }, { status: 404 });
  const course = await prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true } });
  const res = NextResponse.json({ counters: choice?.counters ?? [], current: { id: counter.id, name: counter.name } }, { headers: { 'Cache-Control': 'no-store' } });
  res.cookies.set(DRAWER_COOKIE, `${todayIn(course?.timezone)}.${counter.id}`, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 36 * 60 * 60, path: '/' });
  return res;
}

import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { prisma } from '@/lib/prisma';
import { todayIn } from '@/lib/course-time';
import { DRAWER_COOKIE, drawerChoice } from '@/lib/register-drawer';

// COUNTER-MODE part 4b (Cam 2026-12-08, "Pick a counter's drawer"): at a course with counters, an email login picks
// which counter's register (drawer) it is at before taking cash. The pick is remembered in this browser for the
// course's day (httpOnly cookie) and is checked again on every request (lib/register-drawer registerFor): only a live
// counter of THIS course that takes cash. A counter tablet never picks (its drawer is its own counter's).
//   GET  → { counters: [{ id, name }], current } or { counters: [], current: null, none: true } (no counters here)
//   POST { counterId } → the same, with the pick made; 404 for any id that isn't one of this course's cash counters
export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'shop.sell'); if (denied) return denied; }
  const c = await drawerChoice(session);
  return NextResponse.json(c ?? { counters: [], current: null, none: true }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'shop.sell'); if (denied) return denied; }
  if (session.counter) return NextResponse.json({ error: 'A counter tablet uses its own counter’s register.' }, { status: 409 });
  const body = await req.json().catch(() => ({})) as { counterId?: unknown };
  const id = typeof body.counterId === 'string' ? body.counterId : '';
  const counter = id ? await prisma.counter.findFirst({ where: { id, courseId: session.courseId, archivedAt: null, takesCash: true }, select: { id: true, name: true } }) : null;
  if (!counter) return NextResponse.json({ error: 'Pick one of this course’s counters that takes cash.' }, { status: 404 });
  const course = await prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true } });
  const choice = await drawerChoice(session);
  const res = NextResponse.json({ counters: choice?.counters ?? [], current: { id: counter.id, name: counter.name } }, { headers: { 'Cache-Control': 'no-store' } });
  res.cookies.set(DRAWER_COOKIE, `${todayIn(course?.timezone)}.${counter.id}`, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 36 * 60 * 60, path: '/' });
  return res;
}

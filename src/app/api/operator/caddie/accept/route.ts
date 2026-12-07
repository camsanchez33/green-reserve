import { NextResponse } from 'next/server';
import { resolveCaddieLogin } from '@/lib/caddie-login';
import { acceptCaddie } from '@/lib/caddie-accept';
import { caddieSwitchedOn } from '@/lib/caddie';

// CADDIE-ACCEPT (Cam 2026-12-07): the course OWNER accepts Caddie's one-time notice (lib/caddie-accept CADDIE_NOTICE).
// POST → { accepted: true, already } for the owner login; 403 for staff. Gated like ../route.ts (lib/caddie-login);
// the course and the owner come from the session, never the request. Recorded once (who and when) on the Course row.

export const dynamic = 'force-dynamic';

export async function POST() {
  const g = await resolveCaddieLogin(); if ('res' in g) return g.res;
  if (!caddieSwitchedOn()) return NextResponse.json({ error: 'Caddie isn’t on for this dashboard.' }, { status: 404 });
  const r = await acceptCaddie({ courseId: g.session.courseId, isStaff: g.session.isStaff, operatorId: g.session.operatorId });
  return r.ok ? NextResponse.json({ accepted: true, already: r.already }) : NextResponse.json({ error: r.error }, { status: r.status });
}

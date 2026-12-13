import { NextRequest, NextResponse } from 'next/server';
import { playersPayView, playerPayLink, playersPayTokenValid } from '@/lib/event-players-pay';
import { rateLimit, clientIp } from '@/lib/rate-limit';

// Event setup, simpler (Cam 2026-12-02): the players' pay link. One token-gated
// link per event, no login; a player finds themselves on the course's list by
// email and is handed their own pay link (lib/event-players-pay.ts).

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await rateLimit(`event-players-pay:${clientIp(req)}`, 120, 300))) {
    return NextResponse.json({ error: 'Too many tries. Wait a few minutes.' }, { status: 429 });
  }
  const view = await playersPayView(id, req.nextUrl.searchParams.get('token') ?? '');
  if (!view) return NextResponse.json({ error: 'This link isn’t valid any more. Ask the course for a new one.' }, { status: 404 });
  return NextResponse.json(view, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Looking up an email is limited per person and per event, so the list can't be guessed through the link.
  if (!(await rateLimit(`event-players-pay:find:${clientIp(req)}`, 10, 600))) {
    return NextResponse.json({ error: 'Too many tries. Wait a few minutes, or call the course.' }, { status: 429 });
  }
  const body = await req.json().catch(() => ({})) as { token?: unknown; email?: unknown };
  // The event's shared limit is spent only with a valid link, so a stranger can't use it up (final review 2026-12-11).
  if (!(await playersPayTokenValid(id, String(body.token ?? '')))) return NextResponse.json({ error: 'This link isn\u2019t valid any more. Ask the course for a new one.' }, { status: 404 });
  if (!(await rateLimit(`event-players-pay:event:${id}`, 600, 3600))) {
    return NextResponse.json({ error: 'Too many tries. Wait a few minutes, or call the course.' }, { status: 429 });
  }
  const r = await playerPayLink(id, String(body.token ?? ''), body.email);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r.value);
}

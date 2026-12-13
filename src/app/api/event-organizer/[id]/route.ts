import { NextRequest, NextResponse } from 'next/server';
import { organizerView, organizerChange, organizerTokenValid } from '@/lib/event-organizer';
import { rateLimit, clientIp } from '@/lib/rate-limit';

// Event setup, simpler (Cam 2026-12-02): the organizer's link. Token-gated like
// an event pay link (/api/event-payment/[id]); no login. The organizer sees the
// event, the course's open pay links for their bill, and the players they
// entered; they add, change or remove their own players (lib/event-organizer.ts).

const INVALID = 'This link isn’t valid any more. Ask the course for a new one.';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await rateLimit(`event-organizer:${clientIp(req)}`, 120, 300))) {
    return NextResponse.json({ error: 'Too many tries. Wait a few minutes.' }, { status: 429 });
  }
  const view = await organizerView(id, req.nextUrl.searchParams.get('token') ?? '');
  if (!view) return NextResponse.json({ error: INVALID }, { status: 404 });
  return NextResponse.json(view, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await rateLimit(`event-organizer:post:${clientIp(req)}`, 60, 300))) {
    return NextResponse.json({ error: 'Too many changes at once. Wait a few minutes and try again.' }, { status: 429 });
  }
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  // The event's shared limit is spent only by a valid link, so a stranger who knows the event id can't use it up (final review 2026-12-11).
  if (!(await organizerTokenValid(id, String(body.token ?? '')))) return NextResponse.json({ error: INVALID }, { status: 404 });
  if (!(await rateLimit(`event-organizer:event:${id}`, 300, 3600))) {
    return NextResponse.json({ error: 'Too many changes at once. Wait a few minutes and try again.' }, { status: 429 });
  }
  const r = await organizerChange(id, String(body.token ?? ''), body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  const view = await organizerView(id, String(body.token ?? ''));
  return NextResponse.json({ ...r.value, view });
}

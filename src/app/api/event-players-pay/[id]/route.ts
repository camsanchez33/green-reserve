import { NextRequest, NextResponse } from 'next/server';
import { playersPayView, payWithCode } from '@/lib/event-players-pay';
import { rateLimit, clientIp } from '@/lib/rate-limit';

// Event setup, simpler (Cam 2026-12-02): the players' pay link. One token-gated
// link per event, no login; a player proves their email with an emailed code
// (#750: POST ./code sends it) and is then handed their own pay link
// (lib/event-players-pay.ts).

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await rateLimit(`event-players-pay:${clientIp(req)}`, 120, 300))) {
    return NextResponse.json({ error: 'Too many tries. Wait a few minutes.' }, { status: 429 });
  }
  const view = await playersPayView(id, req.nextUrl.searchParams.get('token') ?? '');
  if (!view) return NextResponse.json({ error: 'This link isn’t valid any more. Ask the course for a new one.' }, { status: 404 });
  return NextResponse.json(view, { headers: { 'Cache-Control': 'no-store' } });
}

// #750: the email and the emailed code. Every wrong case gets one answer (lib/event-players-pay payWithCode).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({})) as { token?: unknown; email?: unknown; code?: unknown };
  const r = await payWithCode(req, id, body ?? {});
  return NextResponse.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
}

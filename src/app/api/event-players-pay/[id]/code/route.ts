import { NextRequest, NextResponse, after } from 'next/server';
import { askPlayerPayCode } from '@/lib/event-players-pay';

// #750 (Cam 2026-12-13, "Tighten it"): a player on an event's players' pay link asks for a code by email. Every
// address gets the same answer at the same speed: the list lookup and the send run in after(), once the answer has
// gone (lib/event-players-pay askPlayerPayCode). A failed send is logged, not shown; the player can ask again.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({})) as { token?: unknown; email?: unknown };
  const r = await askPlayerPayCode(req, id, body ?? {});
  const deliver = r.deliver;
  if (deliver) after(() => deliver().catch(err => console.error(JSON.stringify({ ev: 'event_pay_code.fail', error: err instanceof Error ? err.message : String(err) }))));
  return NextResponse.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
}

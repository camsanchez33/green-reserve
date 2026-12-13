import { NextRequest, NextResponse } from 'next/server';
import { checkerSession, checkerIncident } from '@/lib/security-checker';

// SECURITY-CHECKER: one incident's timeline, what the checker did, who was affected and the item waiting for an OK.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { deny } = await checkerSession();
  if (deny) return deny;
  const { id } = await params;
  const inc = await checkerIncident(id);
  if (!inc) return NextResponse.json({ error: 'That incident is no longer there.' }, { status: 404 });
  return NextResponse.json(inc, { headers: { 'Cache-Control': 'no-store' } });
}

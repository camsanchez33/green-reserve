import { NextResponse } from 'next/server';
import { checkerSession, checkerIncidents } from '@/lib/security-checker';

// SECURITY-CHECKER: the incident log (the last year, newest first). Owner only.
export async function GET() {
  const { deny } = await checkerSession();
  if (deny) return deny;
  return NextResponse.json(await checkerIncidents(), { headers: { 'Cache-Control': 'no-store' } });
}

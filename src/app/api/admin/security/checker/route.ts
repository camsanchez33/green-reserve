import { NextResponse } from 'next/server';
import { checkerSession, checkerStatus } from '@/lib/security-checker';

// SECURITY-CHECKER (Cam 2026-11-17, lanes/admin.md "Security"): the checker's status box on Settings → Security.
// Owner only (checkerGate). Reads only. The shape is CheckerData in src/app/admin/security/logic.ts.
export async function GET() {
  const { deny } = await checkerSession();
  if (deny) return deny;
  return NextResponse.json(await checkerStatus(), { headers: { 'Cache-Control': 'no-store' } });
}

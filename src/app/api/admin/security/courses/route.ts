import { NextResponse } from 'next/server';
import { checkerSession, checkerCourses } from '@/lib/security-checker';

// SECURITY-CHECKER: "Your courses" — one row per live real course (a test course is never listed). Owner only.
export async function GET() {
  const { deny } = await checkerSession();
  if (deny) return deny;
  return NextResponse.json(await checkerCourses(), { headers: { 'Cache-Control': 'no-store' } });
}

import { NextRequest, NextResponse } from 'next/server';
import { securityEvent } from '@/lib/security-events';
import { rateLimit, clientIp } from '@/lib/rate-limit';

// LEGAL-1211 (Build 2026-12-11): the emailed sign-in link is retired. It logged a golfer in with no first-log-in agree
// box and saved no agreement, while the Terms (v2026-12-12) say a golfer logs in on the course's log-in page with a
// one-time code (POST send-code, then verify-code, which asks for the box and records MemberTermsAgreement). A link
// still sitting in someone's inbox signs no one in: it lands on the course's log-in page ("That emailed log-in link
// didn't work. Ask for a code instead.") and writes a signin_failed security event. The token is not read, so the
// answer is the same for a good, expired or forged link.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ courseSlug: string }> }
) {
  const { courseSlug } = await params;
  const back = `${process.env.NEXT_PUBLIC_URL}/courses/${encodeURIComponent(courseSlug)}/member?error=link`;
  // SEC-3 audit: the per-connection limit stays (the event table itself is bounded by securityEvent's own caps).
  if (!(await rateLimit(`member-verify-ip:${clientIp(req)}`, 30, 600))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'member', detail: 'sign-in link (retired)' });
    return NextResponse.redirect(back);
  }
  await securityEvent(req, { kind: 'signin_failed', surface: 'member', detail: 'sign-in link retired (LEGAL-1211)' });
  return NextResponse.redirect(back);
}

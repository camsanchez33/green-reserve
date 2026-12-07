import { NextRequest, NextResponse } from 'next/server';
import { setupV2Switch } from '@/lib/onboarding-switch';
import { verifySetupLinkCode } from '@/lib/setup-link';
import { SETUP_CODE_COOKIE, SETUP_CODE_COOKIE_PATH, SETUP_CODE_VERIFIED_MS } from '@/lib/setup-link-code';

// SETUP-LINK-CODE (Cam 2026-12-07): the code typed back on the setup page. No session. 404 while SETUP_V2_ON is off.
//
// lib/setup-link's verifySetupLinkCode does the work: the open door's link check and its one answer for a refused
// link; a cap on tries per address that fails closed; five wrong tries end the code; a right code is used up at
// once; the security events. Every code that isn't right (wrong, expired, used, replaced, out of tries, none sent)
// gets one answer, 400 with `wrongCode: true`, said only to a working link.
//
// A right code leaves a proof in an httpOnly cookie that goes only to /api/setup, for as long as the verification
// counts. /api/setup/use needs it, so the password can be set only from the browser that typed the code. Only the
// proof's SHA-256 is stored. Neither the token, the code nor the proof is logged or put in the answer's body.

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!setupV2Switch.isOn()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { token?: unknown; code?: unknown } | null;
  const r = await verifySetupLinkCode(req, body?.token, body?.code);
  if (!r.ok) return NextResponse.json({ error: r.error, ...(r.wrongCode ? { wrongCode: true } : {}) }, { status: r.status });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SETUP_CODE_COOKIE, r.proof, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict',
    maxAge: Math.floor(SETUP_CODE_VERIFIED_MS / 1000), path: SETUP_CODE_COOKIE_PATH,
  });
  return res;
}

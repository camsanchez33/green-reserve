import { NextRequest, NextResponse } from 'next/server';
import { setupV2Switch } from '@/lib/onboarding-switch';
import { sendSetupLinkCode } from '@/lib/setup-link';

// SETUP-LINK-CODE (Cam 2026-12-07: "we sent a verification code to the email you requested, and then they enter
// that and then can set their password"): the setup page's "Send me a code" button. No session. 404 while
// SETUP_V2_ON is off.
//
// The body carries the link's token and nothing else: the code goes to the link's own address (SetupLink.email),
// never to one from the request. lib/setup-link does the work: the same link check and one answer
// (SETUP_LINK_FAILED, 400) as the open door for every refused link; caps per link and per address that fail
// closed (429); the code stored only as an HMAC, good for 10 minutes, replacing any earlier one; the security
// event. A send that fails answers 502 and leaves no live code. POST only, and only from a pressed button: the
// page never calls this on load, so a link scanner opening the URL sends nothing. Neither the token nor the code
// is logged or returned.

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!setupV2Switch.isOn()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  const r = await sendSetupLinkCode(req, body?.token);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}

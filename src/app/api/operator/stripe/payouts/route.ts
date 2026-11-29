import { NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { coursePayouts } from '@/lib/payouts-read';

// Money rework (Cam 2026-10-19: "a little table … that shows the payouts they
// have taken so we don't need to send them to Stripe for everything"). Read-only:
// the course's own connected account, its balance and its latest payouts.
// Amounts are Stripe's, in cents. Gated by the Payouts permission. The read is
// lib/payouts-read, shared with the dashboard assistant's get_payouts.
export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'money.payouts'); if (denied) return denied; }

  try {
    const out = await coursePayouts(session.courseId);
    if (!out.connected) return NextResponse.json(out);
    return NextResponse.json(out, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('Stripe payouts list failed:', err);
    return NextResponse.json({ error: 'Could not load your payouts from Stripe. Try again in a minute.' }, { status: 502 });
  }
}

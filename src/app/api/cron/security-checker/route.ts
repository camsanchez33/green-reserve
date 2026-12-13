import { NextRequest, NextResponse } from 'next/server';
import { cronAuthFailure } from '@/lib/cron-auth';
import { cronRoute } from '@/lib/cron-log';
import { runSecurityChecker, slotOf } from '@/lib/security-checker';

// SECURITY-CHECKER (Cam 2026-11-17, lanes/admin.md "Security"): vercel.json runs this every hour at 2 past
// ("2 * * * *"; never on the hour, where the hourly job runs). At 7 AM and 7 PM Eastern (America/New_York, the
// company's home; DST is handled by the clock, not the schedule) it is the scheduled run, once per slot; every
// other hour it watches for spikes (site errors in Sentry, and any sign-in spike the instant probe missed) and
// records a run only when it finds something new. On its own it takes only the allowlisted, reversible steps in
// lib/security-checker. It moves no money. 60 s covers the rules, one Sentry read (6 s) and one model call (20 s).
export const maxDuration = 60;

export const GET = cronRoute('security-checker', async (req: NextRequest) => {
  // cronRoute authorises before logging; the check stays here too so every cron route is visibly guarded on its own.
  const denied = cronAuthFailure(req);
  if (denied) return denied;
  const now = new Date();
  const r = await runSecurityChecker({ now, mode: 'scheduled' });
  return NextResponse.json({ ok: true, scheduled: !!slotOf(now), ran: r.ran, trigger: r.trigger, seen: r.plans, newIncidents: r.newIncidents, ai: r.aiAvailable });
});

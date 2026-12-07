import { NextRequest, NextResponse } from 'next/server';
import { cronAuthFailure } from '@/lib/cron-auth';
import { cronRoute } from '@/lib/cron-log';
import { runDailyDigest } from '@/lib/admin-digest';

// ADMIN-DAILY-DIGEST (Cam 2026-12-07): the daily admin digest, to the admin inbox. vercel.json runs it at 10:30 UTC,
// which is 5:30 AM Eastern in winter and 6:30 AM in summer: always before 7 AM Eastern (the morning digest's hour)
// and never on the hour, where the hourly job runs. lib/admin-digest sends at most one per Eastern day, so a second
// call the same day answers "already". Reads only; it moves no money.
export const maxDuration = 60;

export const GET = cronRoute('admin-digest', async (req: NextRequest) => {
  // cronRoute authorises before logging; the check stays here too so every cron route is visibly guarded on its own.
  const denied = cronAuthFailure(req);
  if (denied) return denied;

  const r = await runDailyDigest(new Date());
  if (r.outcome === 'failed') return NextResponse.json({ ok: false, error: r.error || 'The digest was not sent.' });
  const d = r.digest;
  return NextResponse.json({
    ok: true, outcome: r.outcome,
    ...(d ? { calls: d.calls.length, replies: d.replies.length, stuck: d.stuck.length, ready: d.ready.length, feesMissed: d.fees.rounds } : {}),
  });
});

import { NextRequest, NextResponse } from 'next/server';
import { cronAuthFailure } from '@/lib/cron-auth';
import { cronRoute } from '@/lib/cron-log';
import { runDailyDigest } from '@/lib/admin-digest';

// ADMIN-DAILY-DIGEST (Cam 2026-12-07): the daily admin digest, to the admin inbox. vercel.json runs it four times each
// morning, at 10:05, 10:35, 11:05 and 11:35 UTC ("5,35 10-11 * * *"). The first is 5:05 AM Eastern in winter and
// 6:05 AM in summer: always before 7 AM Eastern, and never on the hour, where the hourly job runs. The other three
// are the retry: lib/admin-digest sends at most one per Eastern day, so once it has gone they answer "already", and
// when a send failed (or a run died) the next one sends it. Reads only; it moves no money.
// 120 s: the summary is one model call with a 60 s limit (lib/admin-checks), and the month's net asks Stripe.
export const maxDuration = 120;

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

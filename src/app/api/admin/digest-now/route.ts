// ADMIN-DAILY-DIGEST (Cam 2026-12-07): "Email me today's digest" on Overview, for checking the daily admin digest
// without waiting for the morning. Owner only (requireOwner: the owner, signed in with the second factor), at most
// 3 an hour, audited. It builds today's digest and emails it to the admin inbox, the only place it ever goes. It does
// not touch the once-a-day record (lib/admin-digest runDailyDigest) and is recorded under its own kind, so the
// scheduled one still goes as usual.
import { NextResponse } from 'next/server';
import { resolveAdminSession, requireOwner, ownerGateError } from '@/lib/admin-session';
import { auditAdmin } from '@/lib/admin-audit';
import { rateLimit } from '@/lib/rate-limit';
import { buildDailyDigest } from '@/lib/admin-digest';
import { sendAdminDailyDigest } from '@/lib/email';

export const dynamic = 'force-dynamic';
// The same limit as the scheduled run (api/cron/admin-digest): it builds the same digest, summary included.
export const maxDuration = 120;
const PER_HOUR = 3;

export async function POST() {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ ok: false, error: 'Your session ended. Sign in again.' }, { status: 401 });
  if (!requireOwner(session)) return NextResponse.json({ ok: false, error: ownerGateError(session) }, { status: 403 });
  // The 'send:' prefix makes the limiter fail closed.
  if (!(await rateLimit(`send:admin-digest-now:${session.adminId}`, PER_HOUR, 3600))) {
    return NextResponse.json({ ok: false, error: 'That’s 3 this hour. Try again later.' }, { status: 429 });
  }
  try {
    const digest = await buildDailyDigest(new Date());
    await sendAdminDailyDigest(digest, true); // true: recorded as the owner's send-now, not the day's scheduled one
    await auditAdmin(session, { action: 'digest_send_now', targetType: 'system', targetId: digest.date, detail: 'Emailed the daily admin digest to the admin inbox' });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(JSON.stringify({ ev: 'admin.digest_now.fail', error: err instanceof Error ? err.message : String(err) }));
    return NextResponse.json({ ok: false, error: 'The digest didn’t send. Try again.' }, { status: 502 });
  }
}

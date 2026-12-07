// HOLD-RETRY-CUTOFF (Cam 2026-12-07, "New holds only + list old"): the hourly cron gives back only holds
// whose round was paid at or after HOLD_RETRY_FROM. Before that every hold give-back failed and staff and
// golfers were told GreenReserve would follow up, so a course may already have settled some by hand. This
// lists the holds whose round was FIRST paid before the cutoff (paidAt before it, no paid date, or a round
// payment on the ledger before it) and that LOOK owed (the cron's own test otherwise, without the 60-day
// window) for Cam to decide. Exactly the holds the cron leaves alone.
//
// READ ONLY: database reads only — no writes, no Stripe call. Real courses only (TEST-2).
// It cannot see a hold a course settled by hand (cash off, a refund made outside Stripe's webhook), and a
// refund made in the Stripe dashboard shows here only if the webhook recorded it. Check each with the course.
//
// Prints CSV to stdout: booking_id,course,golfer,amount,charged_at (golfer = first name + last initial).
// Run against the database in DATABASE_URL: npx tsx scripts/owed-holds-report.ts
// Do not point it at production without Cam.
import { prisma } from '../src/lib/prisma';
import { HOLD_RETRY_FROM, owedHoldWhere, notYetBack, firstPaidBeforeCutoff } from '../src/lib/hold-back';
import { REAL_COURSE } from '../src/lib/real-courses';

const csv = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** "Holly Anne Smith" → "Holly S."; one word → that word. */
export function firstAndInitial(name: string): string {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

export async function owedHoldsBeforeCutoff(now: Date = new Date()) {
  const where = owedHoldWhere(now, 'any');
  const rows = await prisma.booking.findMany({
    // TEST-2: real courses only, merged into the base course filter (a course with Stripe), not replacing it.
    where: { ...where, course: { ...where.course, ...REAL_COURSE } },
    select: { id: true, golferName: true, paidAt: true, cancellationFeeTotal: true, cancellationFeeChargedAt: true, course: { select: { name: true } } },
    orderBy: [{ cancellationFeeChargedAt: 'asc' }, { id: 'asc' }],
  });
  const firstBefore = await firstPaidBeforeCutoff(rows.map(r => r.id));
  const old = rows.filter(r => !r.paidAt || r.paidAt < HOLD_RETRY_FROM || firstBefore.has(r.id));
  const owed = new Set(await notYetBack(old.map(r => r.id)));
  return old.filter(r => owed.has(r.id)).map(r => ({
    bookingId: r.id, course: r.course.name, golfer: firstAndInitial(r.golferName),
    amount: (r.cancellationFeeTotal / 100).toFixed(2), chargedAt: r.cancellationFeeChargedAt!.toISOString(),
  }));
}

if (require.main === module) {
  (async () => {
    const rows = await owedHoldsBeforeCutoff();
    console.log('booking_id,course,golfer,amount,charged_at');
    for (const r of rows) console.log([r.bookingId, r.course, r.golfer, r.amount, r.chargedAt].map(csv).join(','));
    console.error(`${rows.length} hold(s) on rounds paid before ${HOLD_RETRY_FROM.toISOString()} look owed`);
    await prisma.$disconnect();
  })().catch(async e => { console.error(e); await prisma.$disconnect().catch(() => {}); process.exit(1); });
}

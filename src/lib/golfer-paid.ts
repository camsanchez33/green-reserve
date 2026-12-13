// GOLFER-PAID (lanes/build.md "Golfers": "Paid in total" left out cash rounds): what a golfer has paid, counted the
// way each course's Revenue counts it — from the ledger (MoneyMove), never from booking columns. Server-only.
//
// The same money as Revenue (lib/revenue-extras allSegments), for this golfer's bookings, all dates:
//   • the course's own account, the course's part of each row (valueOf: amount less GreenReserve's fee, out rows
//     negative), so a cash round, a card round, a shop line on the round and a refund all count once;
//   • holds are not money paid until kept (HOLDS-NOT-REVENUE): a kept hold counts through holdsOf, the Revenue rule;
//   • a voided register sale never happened (REGISTER-FIX), so its money in and out are both left out;
//   • a test course never counts (TEST-2).
// The golfer's bookings are the record's: their account's bookings, plus guest bookings under the same email
// (exactly, ignoring case: no LIKE). The non-hold money is one grouped SQL query, whatever the number of bookings.
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { HARDWARE } from './money-ledger';
import { HOLD_BOOKING_SELECT, holdsOf, valueOf, type HoldBooking } from './revenue-extras';

export type GolferWho = { accountId: string | null; email: string };

/** The golfer's bookings on real courses, as a SQL fragment selecting "id" (and the hold charge). */
function golferBookings(w: GolferWho): Prisma.Sql {
  return Prisma.sql`
    SELECT b."id", b."cancellationFeeChargeId" FROM "Booking" b
    JOIN "Course" c ON c."id" = b."courseId"
    WHERE c."isTest" = false
      AND (${w.accountId ? Prisma.sql`b."golferAccountId" = ${w.accountId} OR ` : Prisma.empty}(b."golferAccountId" IS NULL AND LOWER(b."golferEmail") = LOWER(${w.email})))`;
}

/** Revenue's money for the golfer's bookings, holds aside: one row per direction (valueOf adds them up). */
async function ledgerCents(w: GolferWho): Promise<number> {
  const rows = await prisma.$queryRaw<{ direction: string; amount: bigint | null; fee: bigint | null }[]>`
    WITH gb AS (${golferBookings(w)})
    SELECT m."direction", SUM(m."amountCents")::bigint AS amount, SUM(m."platformFeeCents")::bigint AS fee
    FROM "MoneyMove" m
    JOIN gb ON gb."id" = m."bookingId"
    WHERE m."account" = 'course' AND m."what" NOT IN ('hold', ${HARDWARE})
      AND NOT EXISTS (SELECT 1 FROM "ShopSale" s WHERE s."id" = m."saleId" AND s."status" = 'void')
    GROUP BY m."direction"`;
  return rows.reduce((t, r) => t + valueOf({ direction: r.direction, amountCents: Number(r.amount ?? 0), platformFeeCents: Number(r.fee ?? 0) }), 0);
}

/** Holds the course kept on the golfer's bookings (holdsOf, the Revenue rule), less any given back after. */
async function keptHoldCents(w: GolferWho): Promise<number> {
  const mine = await prisma.$queryRaw<{ id: string; cancellationFeeChargeId: string }[]>`
    WITH gb AS (${golferBookings(w)}) SELECT "id", "cancellationFeeChargeId" FROM gb WHERE "cancellationFeeChargeId" <> ''`;
  if (!mine.length) return 0;
  const ids = new Set(mine.map(b => b.id));
  const charges = [...new Set(mine.map(b => b.cancellationFeeChargeId))];
  // Every part of a split hold shares the charge: holdsOf walks the charge as a whole.
  const parts = await prisma.booking.findMany({ where: { OR: [{ id: { in: [...ids] } }, { cancellationFeeChargeId: { in: charges } }] }, select: HOLD_BOOKING_SELECT });
  const B = new Map<string, HoldBooking>(parts.map(b => [b.id, b]));
  const moves = await prisma.moneyMove.findMany({
    where: { account: 'course', what: 'hold', OR: [{ bookingId: { in: [...B.keys()] } }, { stripeId: { in: charges } }] },
    select: { at: true, direction: true, method: true, amountCents: true, platformFeeCents: true, bookingId: true, stripeId: true, note: true },
  });
  const { kept } = holdsOf(moves, B, () => true);
  return kept.filter(k => k.bookingId && ids.has(k.bookingId)).reduce((t, k) => t + valueOf(k), 0);
}

/** What the golfer has paid, in cents: the course's part, as Revenue counts it, real courses only. */
export async function golferPaidCents(w: GolferWho): Promise<number> {
  const [ledger, holds] = await Promise.all([ledgerCents(w), keptHoldCents(w)]);
  return ledger + holds;
}

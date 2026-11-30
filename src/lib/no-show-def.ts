// NS-DEF (Cam 2026-11-30): what a no-show is, ONE definition for every surface — the tee sheet, the course's
// Analytics and No-shows report, its golfer record, admin Bookings, admin Revenue and the admin golfer strip.
//
//  • A NO-SHOW is a booking with noShowAt set: marked by staff after its tee time, or by the automatic rule.
//    Nothing else — and a booking that was then cancelled (a waived or called-off cancel of a marked group) is a
//    cancellation, not a no-show, as Analytics has always read it (its no-shows come from non-cancelled bookings). A round on a member's account, an event entry, a group paid ahead — none is a no-show unless
//    marked.
//  • A tee time that has gone off with no check-in and no noShowAt is NOT a no-show anywhere: it is "not checked
//    in" (a problem list shows it that way), never "upcoming".
//  • "Not paid yet" stays the dashboard's own rule (lib/analytics notPaid) — not defined here.
//
// Marking and charging (lib/no-show-fee) are not changed by this file.

/** A no-show: marked (staff or the automatic rule). */
export const isNoShow = (b: { noShowAt: Date | string | null; status: string }): boolean => !!b.noShowAt && b.status !== 'cancelled';

/** Prisma: bookings that are no-shows (isNoShow's rule). */
export const NO_SHOW_WHERE = { noShowAt: { not: null }, status: { not: 'cancelled' } } as const;

/** Prisma: bookings that are not marked no-shows (spread into "not checked in" / "missed check-in" lists). */
export const NOT_MARKED_NO_SHOW = { noShowAt: null } as const;

/**
 * Not checked in: still confirmed, its tee time has gone off (`teePassed`), nobody checked it in and nobody
 * marked it a no-show.
 */
export const isNotCheckedIn = (b: { status: string; checkedInAt: Date | string | null; noShowAt: Date | string | null }, teePassed: boolean): boolean =>
  b.status === 'confirmed' && !b.checkedInAt && !b.noShowAt && teePassed;

/** Upcoming: still confirmed, not marked, and its tee time is still ahead — a past tee time is never upcoming. */
export const isUpcoming = (b: { status: string; noShowAt: Date | string | null }, teePassed: boolean): boolean =>
  b.status === 'confirmed' && !b.noShowAt && !teePassed;

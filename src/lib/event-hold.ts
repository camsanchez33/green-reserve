// W2-9: which event holds a tee time. Pure — read by lib/course-events (when an
// event is saved) and lib/tee-sheet-engine (when a day's tee times are made, so
// a time generated after the event was set up is created already held).
//
// Cam 2026-10-22: an event either closes the whole course in its window, or
// shares it — then only the nines it uses are held (holdNineIds; empty = every
// nine) and the times the course chose to keep open (keepOpen) stay bookable.

export type HoldEvent = {
  id: string; format: string; holdFrom: string; holdTo: string; productId: string | null; status: string;
  shareCourse?: boolean; holdNineIds?: string[]; keepOpen?: string[];
};

/**
 * The planned event (if any) holding a tee time at `time` for round `productId`.
 * `slotNines` = the nines that round is played on; null when unknown (a simple
 * course, or a round with no nines) — it then counts as using every nine.
 */
export function heldBy<E extends HoldEvent>(events: E[], productId: string | null, time: string, slotNines: string[] | null = null): E | null {
  return events.find(e => {
    if (e.status !== 'planned' || time < e.holdFrom || time > e.holdTo) return false;
    if (e.format !== 'shotgun' && e.productId && e.productId !== productId) return false;
    if (!e.shareCourse) return true;
    if ((e.keepOpen ?? []).includes(time)) return false;
    const nines = e.holdNineIds ?? [];
    if (nines.length && slotNines && slotNines.length && !slotNines.some(n => nines.includes(n))) return false;
    return true;
  }) ?? null;
}

/** productId → the nines that round is played on (null-safe lookup for heldBy). */
export function ninesByProduct(products: { id: string; nineIds: string[] }[]): (productId: string | null) => string[] | null {
  const m = new Map(products.map(p => [p.id, p.nineIds]));
  return id => (id ? m.get(id) ?? null : null);
}

/** Event setup, simpler (Cam 2026-12-02): a weekly league runs at most a year. */
export const MAX_LEAGUE_WEEKS = 52;

export type DaysEvent = { date: string; repeatWeekly?: boolean; repeatUntil?: string | null; weatherPlan?: string; rainDate?: string | null };

const plusDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/**
 * Every day an event holds its window, in order: its date; for a weekly league
 * the same weekday each week through `repeatUntil` (at most MAX_LEAGUE_WEEKS);
 * and the rain date when bad weather moves it (its tee times are held too).
 */
export function eventDays(e: DaysEvent): string[] {
  const out = [e.date];
  if (e.repeatWeekly && e.repeatUntil && e.repeatUntil > e.date) {
    for (let w = 1; w < MAX_LEAGUE_WEEKS; w++) {
      const d = plusDays(e.date, 7 * w);
      if (d > e.repeatUntil) break;
      out.push(d);
    }
  }
  if (e.weatherPlan === 'move' && e.rainDate && !out.includes(e.rainDate)) out.push(e.rainDate);
  return out.sort();
}

/** The Prisma filter for planned events that may hold a time on `date` (narrowed by eventDays after the read). */
export function eventsOnDayWhere(courseId: string, date: string) {
  return {
    courseId, status: 'planned',
    OR: [{ date }, { rainDate: date }, { repeatWeekly: true, date: { lte: date }, repeatUntil: { gte: date } }],
  };
}

// PERF-1: the public tee-time list, in one place — the tee-times API and the
// server render of /book both use it, so /book can ship its tee time in the
// first HTML instead of fetching it after hydration (its whole LCP).
import { todayIn, clockIn } from '@/lib/course-time';
import { prisma } from '@/lib/prisma';
import { centsToDollarsOr0 } from '@/lib/money';
import { windowFor, withinWindow, outsideWindowBody, residentWindowDays } from '@/lib/booking-window';
import { loggedInAt, liveMembershipFor, residentOn } from '@/lib/member-session';
import { residentPricingOn } from '@/lib/pricing-switch';
import { rulesFor, walkingAllowedAt, type RuleCourse } from '@/lib/booking-rules';
import { dealPct, type DealCourse } from '@/lib/last-minute';
import { demandPctAt, onlinePublicSeat, dealWins, loadDemand, type DemandCourse, type DemandMap } from '@/lib/demand-pricing';
import { isPubliclyBookable } from './booking-open';

/**
 * Maps a Prisma TeeTime row (camelCase, real availability counts) onto the
 * snake_case shape the golfer-facing UI was built against (courses/[slug]/page.tsx
 * reads green_fee, cart_fee, players_available, walking_allowed, status).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizeDbTeeTime(t: any, course?: RuleCourse & Partial<DealCourse> & Partial<DemandCourse>, demand: DemandMap = null) {
  // W2-6 slice 3: the time's booking rules (the course's, or its round's own).
  // Spots are what ONE booking may take — capped at the group-size maximum — so
  // every players picker on the golfer pages respects it without knowing why.
  const rules = rulesFor(course ?? {}, t.product);
  const spotsLeft = Math.min(t.playersAvailable - t.playersBooked, rules.maxPlayers);
  const open = t.playersAvailable - t.playersBooked; // how full it really is
  const status = open <= 1 ? 'almost_full' : open <= 2 ? 'limited' : 'available';
  return {
    id: t.id,
    course_id: t.courseId,
    date: t.date,
    time: t.time,
    holes: t.holes,
    // L2: which bookable product this slot sells (null on a simple course).
    product_id: t.productId ?? null,
    product_label: t.product?.label ?? null,
    // the round's rating/slope on the course's first tee set, when it was set
    ...(() => {
      const r = (t.product?.teeSetRatings ?? []).slice().sort((a: { teeSet: { sortOrder: number } }, b: { teeSet: { sortOrder: number } }) => a.teeSet.sortOrder - b.teeSet.sortOrder)[0];
      return r && r.rating > 0 ? { product_rating: r.rating, product_slope: r.slope } : {};
    })(),
    players_available: spotsLeft,
    // MP-3 B2c — THE `any` HOLE AGAIN. This mapper takes `t: any` (with an
    // explicit eslint-disable), so the renamed columns produced NO compile
    // error: t.greenFee simply read undefined and every tee time on the
    // public course page would have rendered with no price. Found by grepping the old
    // names after tsc went green — the same way B2b's normalize-course was.
    // Cents at rest, dollars on the wire (the UI formats dollars).
    // PRICE-2: inside the course's last-minute window the price shown is the deal price,
    // with what it was (list_green_fee) for the struck-through old price. PRICE-5: the demand
    // price when it is lower (or there is no deal) — shown as the plain price, never as a deal.
    ...(() => {
      const pct = dealPct(course, t, 'online');
      const dem = course?.demandMode ? demandPctAt(course as DemandCourse, demand, t) : 0;
      const price = onlinePublicSeat(t.greenFeeCents, pct, dem);
      return dealWins(t.greenFeeCents, pct, dem)
        ? { green_fee: centsToDollarsOr0(price), list_green_fee: centsToDollarsOr0(t.greenFeeCents), deal_pct: pct, deal_stack: !!course?.lastMinuteStack }
        : { green_fee: centsToDollarsOr0(price), list_green_fee: null as number | null, deal_pct: 0, deal_stack: false };
    })(),
    cart_fee: centsToDollarsOr0(t.cartFeeCents),
    walking_allowed: walkingAllowedAt(t),
    cart_required: !walkingAllowedAt(t),
    min_players: rules.minPlayers,
    max_players: rules.maxPlayers,
    status,
  };
}

export type PublicTeeTimes =
  | { ok: true; teeTimes: ReturnType<typeof normalizeDbTeeTime>[] }
  | { ok: false; status: number; body: Record<string, unknown> };

/**
 * The window of whoever is logged in to this course (gr_member): their live membership here and a resident card good on
 * `date` — exactly what POST /api/bookings enforces. No log-in here (or another course's) = the public window.
 */
async function viewerWindow(course: Parameters<typeof windowFor>[0] & Parameters<typeof liveMembershipFor>[0], date: string) {
  const session = await loggedInAt(course.id);
  if (!session) return windowFor(course, null);
  // A lapsed membership (past its end date + grace days) is the public window, as booking charges.
  const membership = await liveMembershipFor(course, session.email);
  const resident = residentPricingOn(course) && residentWindowDays(course) != null
    ? !!(await residentOn(course.id, session.email, date)) : false;
  return windowFor(course, membership ? { tier: membership.tier } : null, { resident });
}

/**
 * Bookable public tee times for a course on a date — the API's exact rules.
 * `opts.viewer` (the Book page): the logged-in golfer's own window at this course instead of the public one, so a
 * member or resident can open a time past the public window that booking would allow. The rows stay public-shaped
 * (public prices); the member and resident prices come from their own routes.
 */
export async function loadPublicTeeTimes(slug: string, date: string, opts: { viewer?: boolean } = {}): Promise<PublicTeeTimes> {
  const dbCourse = await prisma.course.findUnique({ where: { slug } });
  if (!dbCourse || !isPubliclyBookable(dbCourse) || dbCourse.liveStatus !== 'live') {
    return { ok: false, status: 404, body: { error: 'Course not found' } };
  }

  // BOOKING WINDOWS: the public sees the sheet only as far ahead as the course
  // allows. Enforced here, not just in the picker — the picker reads this.
  const win = opts.viewer ? await viewerWindow(dbCourse, date) : windowFor(dbCourse, null);
  // As /api/bookings: a viewer with a window of their own never gets less than the public window (a membership's
  // window shorter than the public one still books what the public books). Without `viewer`, ownWindow is false.
  const gateDays = win.ownWindow ? Math.max(win.days, windowFor(dbCourse, null).days) : win.days;
  if (!withinWindow(date, gateDays, new Date(), dbCourse.timezone)) {
    return { ok: false, status: 403, body: outsideWindowBody(gateDays, win.scope, dbCourse) as Record<string, unknown> };
  }

  const teeTimes = await prisma.teeTime.findMany({
    where: { courseId: dbCourse.id, date, status: { not: 'blocked' }, staffOnly: false },
    orderBy: { time: 'asc' },
    include: { product: { select: { label: true, walkingPolicy: true, minPlayers: true, maxPlayers: true, publicAdvanceDays: true, teeSetRatings: { select: { rating: true, slope: true, teeSet: { select: { sortOrder: true } } } } } } },
  });

  // SD-3: strip slots that have passed on the COURSE's clock. TeeTime.time is
  // course-local, so comparing it against a UTC clock hid or showed the
  // wrong hours for any course outside UTC.
  const todayLocal = todayIn(dbCourse.timezone);
  const nowLocal = clockIn(dbCourse.timezone);
  const visible = (date === todayLocal
    ? teeTimes.filter(t => t.time > nowLocal)
    : teeTimes)
    // A round with a shorter window of its own isn't shown past it — except as far as a viewer's own window reaches
    // (a member not on the public window, or a resident window past the public): Memberships item 3, the per-round
    // window /api/bookings enforces (the longer of the viewer's window and the round's).
    .filter(t => {
      const round = rulesFor(dbCourse, t.product).publicAdvanceDays;
      return withinWindow(date, win.ownWindow ? Math.max(win.days, round) : round, new Date(), dbCourse.timezone);
    });

  const demand = await loadDemand(dbCourse);
  return { ok: true, teeTimes: visible.map(t => normalizeDbTeeTime(t, dbCourse, demand)) };
}

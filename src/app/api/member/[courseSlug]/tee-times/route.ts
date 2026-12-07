import { NextRequest, NextResponse } from 'next/server';
import { memberPricingOn, residentPricingOn } from '@/lib/pricing-switch';
import { dealPct } from '@/lib/last-minute';
import { pickOwnSeat, memberGivesMore } from '@/lib/two-groups';
import { cartRuleOf } from '@/lib/cart-pricing';
import { demandPctAt, onlinePublicSeat, dealWins, loadDemand } from '@/lib/demand-pricing';
import { todayIn, clockIn } from '@/lib/course-time';
import { prisma } from '@/lib/prisma';
import { centsToDollarsOr0 } from '@/lib/money';
import { loggedInAt, liveMembershipFor, residentOn } from '@/lib/member-session';
import { windowFor, withinWindow, outsideWindowBody } from '@/lib/booking-window';
import { rulesFor, walkingAllowedAt } from '@/lib/booking-rules';
import { applyTierRates, readLineRates, lineKey, isWeekend } from '@/lib/tier-rates';
import { isPubliclyBookable } from '@/lib/booking-open';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ courseSlug: string }> }
) {
  const { courseSlug } = await params;

  const date = req.nextUrl.searchParams.get('date');
  if (!date) return NextResponse.json({ error: 'date param required' }, { status: 400 });

  const course = await prisma.course.findUnique({ where: { slug: courseSlug } });
  if (!course) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // OPENS-LATER: a course whose booking page has not opened shows members nothing either.
  if (!isPubliclyBookable(course)) return NextResponse.json({ error: 'Course not found' }, { status: 404 });

  // Cam 2026-11-18: only this course's log-in (gr_member); there are no golfer accounts. Residents log in: the
  // session is a proven email; its live membership here is read now (lib/member-session).
  const session = await loggedInAt(course.id);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Booking applies member rates and the member window only to a live
  // membership (api/bookings), so this list does too — otherwise a lapsed
  // member sees a member rate and is charged the public one.
  const membership = await liveMembershipFor(course, session.email);
  // Lapsed (past its end date + the course's grace days, lib/member-rates): public rates and window, as booking charges.
  const tier = membership ? membership.tier : null;
  const live = !!membership;
  // Members switched off in Settings (lib/pricing-switch): the window stays, the rate doesn't.
  const pricingTier = live && memberPricingOn(course) ? tier : null;

  // RES-1: a resident card good on the date (Resident pricing on). It gives the resident window (GOLFER-LOGIN-1 2b),
  // and the resident rate below — for a member too where it is the lower own seat (TWO-GROUPS-PRICE).
  const residentCard = residentPricingOn(course) ? await residentOn(course.id, session.email, date) : null;

  // BOOKING WINDOWS: a member sees as far ahead as their tier allows (the
  // course's member default when the tier does not say); a resident, the longer of that and the resident window.
  const win = windowFor(course, live ? { tier } : null, { resident: !!residentCard });
  if (!withinWindow(date, win.days, new Date(), course.timezone)) {
    return NextResponse.json(outsideWindowBody(win.days, win.scope, course), { status: 403 });
  }

  const teeTimes = await prisma.teeTime.findMany({
    where: { courseId: course.id, date, status: { not: 'blocked' }, staffOnly: false },
    orderBy: { time: 'asc' },
    include: { product: { select: { label: true, walkingPolicy: true, minPlayers: true, maxPlayers: true, publicAdvanceDays: true } } },
  });

  // Strip past slots on today — on the course's clock (SD-3).
  const todayLocal = todayIn(course.timezone);
  const nowLocal = clockIn(course.timezone);
  const visible = (date === todayLocal
    ? teeTimes.filter(t => t.time > nowLocal)
    : teeTimes)
    // W2-6 slice 3: a round's shorter public window holds for a non-member here too.
    // Memberships item 3: a member on "the public window" sees what the public sees, each round's shorter window too.
    // A resident window past the public one counts the same way (ownWindow, lib/booking-window).
    .filter(t => win.ownWindow || withinWindow(date, rulesFor(course, t.product).publicAdvanceDays, new Date(), course.timezone));

  // A member pays exactly what applyTierRates says — the one function booking
  // (api/bookings), moves and check-in pricing use. This list used to carry its
  // own copy with a different order (member rate before a % off), a different
  // weekend fallback and no % off the cart, so it could show one price and
  // charge another.
  // RES-1: booking charges ONE player — the signed-in golfer — the tee time's
  // resident rate when no membership price applied and their resident card is
  // good on the date (api/bookings: loggedInResident, groupGreenFee). Same lookup
  // here, so the list can show it; the page adds it up the same way.
  // TWO-GROUPS-PRICE (Cam 2026-11-24, lib/two-groups): a member who is also a resident gets, time by time, the lower
  // own seat after deals (the member rate on a tie), as booking charges it; never both.

  // Memberships item 3: a membership priced by the price list has a member price wherever one of its green lines is set.
  const lines = pricingTier ? readLineRates(pricingTier.lineRates) : null;
  const hasTierPrice = !!pricingTier && (lines ? false : (pricingTier.greenFeeWeekdayCents != null || pricingTier.greenFeeWeekendCents != null || pricingTier.discountPct != null));

  const demand = await loadDemand(course);
  return NextResponse.json(
    visible.map(t => {
      // W2-6 slice 3: the time's booking rules; spots are what one booking may take.
      const rules = rulesFor(course, t.product);
      const spotsLeft = Math.min(t.playersAvailable - t.playersBooked, rules.maxPlayers);
      const open = t.playersAvailable - t.playersBooked; // how full it really is
      const slotStatus =
        open <= 1 ? 'almost_full' : open <= 2 ? 'limited' : 'available';
      const tierRates = pricingTier ? applyTierRates(t, pricingTier) : null;
      // On line rates: a member price exactly where this time's green line is set (blank = public, as booking charges).
      const hasMemberRate = !!pricingTier && (lines ? !!lines[lineKey('green', t.productId ?? '', isWeekend(t.date) ? 'we' : 'wd')] : (hasTierPrice || t.memberRateCents != null));
      // PRICE-2: inside a last-minute window, priced as POST /api/bookings prices it (lib/last-minute).
      // PRICE-5: the public seat is the lower of the deal and the demand price; a member never pays above it.
      const pct = dealPct(course, t, 'online');
      const dem = demandPctAt(course, demand, t);
      const pub = onlinePublicSeat(t.greenFeeCents, pct, dem);
      const dealShown = dealWins(t.greenFeeCents, pct, dem);
      const pick = pickOwnSeat(tierRates ? tierRates.greenFeeCents : null, residentCard && t.residentRateCents != null ? t.residentRateCents : null,
        { pubSeat: pub, dealPct: pct, publicCents: t.greenFeeCents, stack: course.lastMinuteStack },
        !!pricingTier && !!tierRates && memberGivesMore(pricingTier, tierRates.cartFeeCents, t.cartFeeCents, cartRuleOf(course.cartPricing) === 'per_cart'));
      // The member's prices hold at this time only when the member seat won; a resident seat leaves the rest public.
      const rates = pick.group === 'member' ? tierRates : null;

      return {
        id: t.id,
        date: t.date,
        time: t.time,
        holes: t.holes,
        product_id: t.productId ?? null,
        product_label: t.product?.label ?? null,
        players_available: spotsLeft,
        // cents at rest, dollars on the wire — the course page renders these.
        green_fee: centsToDollarsOr0(pub),
        list_green_fee: dealShown ? centsToDollarsOr0(t.greenFeeCents) : null,
        deal_pct: dealShown ? pct : 0,
        member_green_fee: centsToDollarsOr0(rates && pick.memberSeat != null ? pick.memberSeat : pub),
        cart_fee: centsToDollarsOr0(rates?.cartFeeCents ?? t.cartFeeCents),
        walking_allowed: walkingAllowedAt(t),
        cart_required: !walkingAllowedAt(t),
        min_players: rules.minPlayers,
        max_players: rules.maxPlayers,
        status: slotStatus,
        has_member_rate: !!rates && hasMemberRate,
        // Cam 2026-10-29: whether the rest of the group pays the member rate too (else the public green_fee).
        guests_member_rate: !!rates && !!pricingTier?.guestsPayMemberRate,
        // What the signed-in golfer pays for their own spot as a resident (one
        // player); null when the resident rate doesn't apply to this time.
        resident_green_fee: pick.group === 'resident' && pick.residentSeat != null ? centsToDollarsOr0(pick.residentSeat) : null,
        // TWO-GROUPS-PRICE: which group prices the golfer's own seat here ('member', 'resident' or null = public), and that seat.
        own_rate: pick.group,
        own_green_fee: centsToDollarsOr0(pick.seat ?? pub),
      };
    })
  );
}

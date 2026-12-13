import { optInAndConfirm } from '@/lib/sms-consent';
import { NextRequest, NextResponse, after } from 'next/server';
import { memberPricingOn, residentPricingOn } from '@/lib/pricing-switch';
import { onlineBookingBlock } from '@/lib/golfer-record';
import { applyTierRates } from '@/lib/tier-rates';
import { memberPlayers, splitTotal, memberSpot } from '@/lib/member-rates';
import { cartCharge, cartRuleOf } from '@/lib/cart-pricing';
import { groupGreenFee } from '@/lib/residents';
import { applyPromo, reserveUse, releaseUse, seatAfter, NOTHING_OFF, PROMO_USED, type PromoRow } from '@/lib/promo-codes';
import { dealPct } from '@/lib/last-minute';
import { pickOwnSeat, ratedSeat, memberGivesMore } from '@/lib/two-groups';
import { demandPctFor, onlinePublicSeat, dealWins } from '@/lib/demand-pricing';
import { holdingById, packSeats, packPrice, takeRounds, giveBack, PackError, PACK_NO_CODE, ROUND_PACKS_ON, PACKS_OFF } from '@/lib/round-packs';
import { isPastIn, payLinkOpensOn } from '@/lib/course-time';
import Stripe from 'stripe';
import { describePolicy, policyFrom, cardAtBooking, lateFeeTotalCents, noShowTotalCents as noShowFeeCents } from '@/lib/cancel-policy';
import { FEE_AT_BOOKING_ON } from '@/lib/booking-fees';
import { chargeBookingFee, releaseUnpaidBooking } from '@/lib/booking-fee';
import { randomUUID } from 'crypto';
import { prisma } from '@/lib/prisma';
import { centsToDollars } from '@/lib/money';
import { loggedInAt, loggedInResident, liveMembershipFor, residentOn } from '@/lib/member-session';
import { stripe, ACCESS_FEE_CENTS } from '@/lib/stripe';
import { sendBookingConfirmation, sendOperatorBookingNotification, sendCancellationWarningEmail, sendCheckInAvailableEmail } from '@/lib/email';
import { teeToUtcMs } from '@/lib/tee-time-utils';
import { claimTeeTime, TeeTimeClaimError, findDoubleTap, type ClaimResult } from '@/lib/claim-tee-time';
import { windowFor, withinWindow, residentWindowDays } from '@/lib/booking-window';
import { rulesFor, groupSizeError, walkingAllowedAt } from '@/lib/booking-rules';
import { DEMO_COURSE_SLUGS } from '@/lib/demo-courses';
import { termsVersionNow } from '@/lib/terms';
import { rateLimit, clientIp } from '@/lib/rate-limit';
import { asksForBuckets, courseBuckets, feeLinesCents, onlineBuckets, shownFeeError, snapshotOf } from '@/lib/range-buckets';
import { shopFeeOn } from '@/lib/shop-fee';
import { roundShopFeeCents } from '@/lib/shop';
import { ensureShopTax } from '@/lib/round-shop-tax';
import { confirmationPartsOf } from '@/lib/confirmation-parts';
import { LIKE_UNSAFE_EMAIL } from '@/lib/like-exact';
import { isPubliclyBookable } from '@/lib/booking-open';

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { teeTimeId, players: playersRaw, golferName, golferEmail, golferPhone, setupIntentId, cartSelected, rangeBallsSize, rangeBuckets: rangeBucketsRaw, rangeFeeCents: rangeFeeShown, termsAccepted, promoCode, packLineId, smsConsent } = body;

  if (!teeTimeId || !playersRaw || !golferName || !golferEmail)
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
  // % and \ are refused (lib/like-exact): this unverified address is matched to memberships and promo uses.
  if (typeof golferEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(golferEmail.trim()) || LIKE_UNSAFE_EMAIL.test(golferEmail))
    return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
  // Security review: `players` was only truthiness-checked, so a negative
  // count passed the capacity test and REWOUND playersBooked (a full slot
  // resold), and wrote negative totals. An integer between 1 and 8, or nothing.
  const players = Number(playersRaw);
  if (!Number.isInteger(players) || players < 1 || players > 8)
    return NextResponse.json({ error: 'Invalid player count.' }, { status: 400 });

  if (termsAccepted !== true) {
    return NextResponse.json({ error: 'You must agree to the Terms of Service to book.' }, { status: 400 });
  }

  // Launch security review 2026-10-18: no limit let one script book a course's
  // whole sheet (no card is needed at a no-fee course) and send a confirmation
  // email to any address. Per IP and per email, like setup-intent.
  if (!(await rateLimit(`booking:${clientIp(req)}`, 30, 3600))
    || !(await rateLimit(`booking-email:${String(golferEmail).trim().toLowerCase()}`, 10, 3600))) {
    return NextResponse.json({ error: 'Too many bookings in a short time. Wait a while and try again, or call the course.' }, { status: 429 });
  }

  let appliedRate = 'standard';
  let appliedTierName = 'standard';
  let appliedTier: { guestsPayMemberRate: boolean } | null = null;

  // Prefetch the tee time + course data (outside the claim transaction — rates
  // are stable; the claim transaction re-reads capacity under serializable isolation)
  const teeTimeFull = await prisma.teeTime.findUnique({
    where: { id: teeTimeId },
    include: {
      course: { include: { operator: { select: { email: true } } } },
      product: { select: { label: true, walkingPolicy: true, minPlayers: true, maxPlayers: true, publicAdvanceDays: true } },
    },
  });
  // ADDTIME-1: a time kept for staff isn't online — refused before any card or code is touched (claimTeeTime refuses it too).
  if (!teeTimeFull || teeTimeFull.staffOnly) return NextResponse.json({ error: 'Tee time not found.' }, { status: 404 });
  // Same visibility as the public course page (loadPublicCourse): a course being
  // built, paused or archived takes no online bookings.
  const c0 = teeTimeFull.course;
  if (!isPubliclyBookable(c0) || c0.liveStatus !== 'live' || c0.archivedAt) return NextResponse.json({ error: 'Tee time not found.' }, { status: 404 });

  // A double-tapped Book (findDoubleTap): the same golfer, name and party size booked this exact time
  // in the last two minutes. Answer with that booking, before any code, pack or card is touched; the
  // claim checks again inside its transaction for two taps at the same instant. Charges nothing,
  // sends nothing, and gives back only figures the golfer was just shown.
  const doubleTapResponse = async (bookingId: string) => {
    const b = await prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { appliedRate: true, residentPlayers: true, greenFeeTotal: true, promoDiscountCents: true, cartFeeTotal: true, rangeBallsTotal: true, shopFeeCents: true, shopTaxCents: true, shopTaxCalculationId: true, accessFeeTotal: true, totalAmount: true, cancellationFeeTotal: true, cancellationHoursAtBooking: true, lateFeeTimingAtBooking: true, players: true, packLineId: true },
    });
    const hours = b.cancellationHoursAtBooking ?? teeTimeFull.course.cancellationHours;
    console.log(JSON.stringify({ ev: 'booking.double_tap', bookingId, teeTimeId }));
    return NextResponse.json({
      bookingId, duplicate: true,
      appliedRate: b.appliedRate, memberRate: !b.packLineId && b.appliedRate !== 'standard' && b.appliedRate !== 'resident', residentPlayers: b.residentPlayers,
      greenFeeTotal: b.greenFeeTotal / 100, promoDiscount: (b.promoDiscountCents ?? 0) / 100,
      cartFeeTotal: b.cartFeeTotal / 100, rangeBallsTotal: b.rangeBallsTotal / 100, accessFeeTotal: b.accessFeeTotal / 100,
      // RANGE-TAX: as the first answer — the fee and tax on the buckets, inside what check-in takes.
      rangeFeeTotal: b.shopFeeCents / 100, rangeTaxTotal: (b.shopTaxCents ?? 0) / 100,
      rangeTaxLater: b.rangeBallsTotal > 0 && teeTimeFull.course.shopTaxOn && !b.shopTaxCalculationId,
      totalAmount: (b.totalAmount + b.shopFeeCents + (b.shopTaxCents ?? 0)) / 100, cancellationFeeTotal: b.cancellationFeeTotal / 100,
      cancellationHours: hours,
      lateFeeTiming: b.lateFeeTimingAtBooking ?? policyFrom(teeTimeFull.course).lateFeeTiming,
      cutoffPassed: teeToUtcMs(teeTimeFull.date, teeTimeFull.time, teeTimeFull.course.timezone || 'America/New_York') - hours * 3600 * 1000 <= Date.now(),
      courseName: teeTimeFull.course.name, date: teeTimeFull.date, time: teeTimeFull.time, players: b.players,
    });
  };
  const tapped = await findDoubleTap(prisma, { teeTimeId, golferEmail, golferName, players });
  if (tapped) return doubleTapResponse(tapped.id);

  // Private clubs: public online booking is blocked server-side
  if (teeTimeFull.course.type === 'private') {
    return NextResponse.json({ error: 'Online booking is not available for this private club.' }, { status: 403 });
  }

  // Demo courses: bookings are disabled
  if (DEMO_COURSE_SLUGS.includes(teeTimeFull.course.slug)) {
    return NextResponse.json({ error: 'Bookings are disabled on demo courses.' }, { status: 403 });
  }

  // Reject bookings for tee times that have already started — on the course's clock (SD-3).
  if (isPastIn(teeTimeFull.course.timezone, teeTimeFull.date, teeTimeFull.time)) {
    return NextResponse.json({ error: 'This tee time has already passed.' }, { status: 409 });
  }

  // W2-6 slice 3: the course's booking rules, or the round's own (lib/booking-rules).
  const rules = rulesFor(teeTimeFull.course, teeTimeFull.product);
  const sizeError = groupSizeError(rules, players);
  if (sizeError) return NextResponse.json({ error: sizeError, code: 'group_size', minPlayers: rules.minPlayers, maxPlayers: rules.maxPlayers }, { status: 400 });

  // Residents log in: the email proven by this course's log-in (gr_member), or null — another course's session, or
  // this course turned Log in off (lib/member-session loggedInAt).
  const loggedIn = await loggedInAt(teeTimeFull.courseId);
  const memberSession = loggedIn ? { ...loggedIn, courseId: teeTimeFull.courseId } : null;

  // Membership tier lookup — this course's member sign-in
  let resolvedGreenFeeOverride: number | null = null;
  let resolvedCartFeeOverride: number | null = null;
  // BOOKING WINDOWS: the recognized membership (tier or tierless) decides how
  // far ahead this booking may reach; null = the public window.
  let viewerMembership: { tier: { advanceBookingDays: number; windowPublic: boolean } | null } | null = null;
  // Cam 2026-11-18: the member is whoever is signed in to THIS course (gr_member); there are no golfer accounts.
  {
    if (memberSession && memberSession.courseId === teeTimeFull.courseId) {
      // Residents log in: the session is a proven email; its live membership here is read now (lib/member-session).
      // A lapsed membership (past its end date + the course's grace days) gets public rates and the public window.
      const membership = await liveMembershipFor(teeTimeFull.course, memberSession.email);
      const live = !!membership;
      if (live && !viewerMembership) viewerMembership = { tier: membership!.tier };
      if (live && membership!.tier && memberPricingOn(teeTimeFull.course)) {
        const rates = applyTierRates(teeTimeFull, membership!.tier);
        resolvedGreenFeeOverride = rates.greenFeeCents;
        resolvedCartFeeOverride  = rates.cartFeeCents;
        appliedTierName = membership!.tier.name;
        appliedRate     = membership!.tier.name;
        appliedTier     = membership!.tier;
      }
    }
  }

  // BOOKING WINDOWS: enforced at creation, not only in the picker — a crafted
  // request for a date past the viewer's window is refused like a past one.
  // A round may set its own public window; a member never sees less than the public.
  // A logged-in resident whose card is good on the date gets the longer of that and the resident window (GOLFER-LOGIN-1
  // 2b; Resident pricing on, lib/booking-window), whatever rate applies.
  const residentForWindow = memberSession && residentPricingOn(teeTimeFull.course) && residentWindowDays(teeTimeFull.course) != null
    ? !!(await residentOn(teeTimeFull.courseId, memberSession.email, teeTimeFull.date)) : false;
  // The viewer's own window is judged against the COURSE's public window (as the list, the session and the benefits line
  // do); a round's own public window then holds for anyone without one, and a member never gets less than it.
  const baseWindow = windowFor(teeTimeFull.course, viewerMembership, { resident: residentForWindow });
  const bookingWindow = baseWindow.ownWindow
    ? { ...baseWindow, days: Math.max(baseWindow.days, rules.publicAdvanceDays) }
    : { ...baseWindow, days: rules.publicAdvanceDays };
  if (!withinWindow(teeTimeFull.date, bookingWindow.days, new Date(), teeTimeFull.course.timezone)) {
    return NextResponse.json({
      error: bookingWindow.scope === 'member'
        ? `That date isn’t open yet. Logged in, you can book up to ${bookingWindow.days} days ahead.`
        : `That date isn’t open for booking yet — golfers can book up to ${bookingWindow.days} days ahead${teeTimeFull.course.hasMemberPricing ? '; members can book earlier' : ''}.`,
      code: 'outside_window', windowDays: bookingWindow.days,
    }, { status: 403 });
  }

  // Compute fees
  // MP-3 B2c: cents in, cents out. The x100 that used to live here is gone —
  // per-player rates are already cents, so the total is a plain multiply and
  // there is no float in the money path at all.
  // PRICE-2 + PRICE-5: the online public seat — the lower of a last-minute deal and the demand
  // price (lib/demand-pricing); a member, resident or pack seat is never above it.
  const lastMinutePct = dealPct(teeTimeFull.course, teeTimeFull, 'online');
  const demandPct = await demandPctFor(teeTimeFull.course, teeTimeFull);
  const pubSeat = onlinePublicSeat(teeTimeFull.greenFeeCents, lastMinutePct, demandPct);
  const seatDeals = { pubSeat, dealPct: lastMinutePct, publicCents: teeTimeFull.greenFeeCents, stack: teeTimeFull.course.lastMinuteStack };

  // RES-1: a golfer logged in to this course (gr_member, a member or a resident) whose email is on the resident list pays the
  // resident rate for one player — themselves. TWO-GROUPS-PRICE (Cam 2026-11-24, lib/two-groups): a golfer who is also a
  // member with a member price here gets the LOWER own seat after deals, the member rate on a tie; never both.
  const residentCard = teeTimeFull.residentRateCents != null && residentPricingOn(teeTimeFull.course)
    ? await loggedInResident(teeTimeFull.courseId, teeTimeFull.date) : null;
  const pick = pickOwnSeat(appliedTier ? resolvedGreenFeeOverride : null, residentCard ? teeTimeFull.residentRateCents : null, seatDeals,
    !!appliedTier && memberGivesMore(appliedTier, resolvedCartFeeOverride ?? teeTimeFull.cartFeeCents, teeTimeFull.cartFeeCents, cartRuleOf(teeTimeFull.course.cartPricing) === 'per_cart'));
  if (pick.group === 'resident' && appliedTier) {
    // The resident rate is lower: this is a resident booking, and the member's prices (cart too) don't apply.
    appliedTier = null; appliedTierName = 'standard'; appliedRate = 'standard';
    resolvedGreenFeeOverride = null; resolvedCartFeeOverride = null;
  }
  const resident = pick.group === 'resident' ? residentCard : null;

  const greenFeePerPlayerCents = resolvedGreenFeeOverride ?? teeTimeFull.greenFeeCents;
  const cartFeePerPlayerCents  = resolvedCartFeeOverride  ?? teeTimeFull.cartFeeCents;
  // Cam 2026-10-29: the member pays the member rate; guests pay the public rate unless the tier says otherwise.
  const memberN = memberPlayers(players, appliedTier);
  // A cart is required when this tee time can't be walked (its price-table cell, CART-1).
  const wantsCart = walkingAllowedAt(teeTimeFull) ? !!cartSelected : true;

  // PRICE-1 (Cam 2026-10-30): a promo code comes off the green fee, SEAT BY SEAT — the member's
  // spot, the resident and each other player each pay their own rate less the code — so the
  // per-seat rates kept on the booking add up to its total and keep the discount through a
  // partial check-in or a party change. Checked here, before any card is saved; its use is
  // reserved just before the tee time is claimed.
  let promoRow: PromoRow | null = null;
  // PRICE-3: rounds from the signed-in golfer's own round pack — they replace the rate, and no code goes with them.
  const usePack = typeof packLineId === 'string' && packLineId !== '';
  if (usePack && promoCode !== undefined && promoCode !== null && String(promoCode).trim() !== '') return NextResponse.json({ error: PACK_NO_CODE, code: 'promo' }, { status: 400 });
  // What the booking keeps: whichever of the two set the public price.
  const dealSet = dealWins(teeTimeFull.greenFeeCents, lastMinutePct, demandPct);
  const kept = { lastMinutePct: dealSet ? lastMinutePct : 0, demandPct: dealSet ? 0 : demandPct };
  let holderEmail = '';
  let pack: { lineId: string; seats: number; coversCart: boolean; greenFeeTotal: number; cartFeeTotal: number; memberRateCents: number | null; memberCartCents: number | null } | null = null;
  if (usePack && !ROUND_PACKS_ON) return NextResponse.json({ error: PACKS_OFF, code: 'pack' }, { status: 410 });
  if (usePack) {
    // The holder is proven by this course's member sign-in (Cam 2026-11-18: no golfer accounts).
    const holder = memberSession && memberSession.courseId === teeTimeFull.courseId ? memberSession.email : '';
    if (!holder) return NextResponse.json({ error: 'Log in to use your round pack.', code: 'pack' }, { status: 401 });
    const h = await holdingById(teeTimeFull.courseId, packLineId);
    if (!h || h.holderEmail.toLowerCase() !== holder.trim().toLowerCase()) return NextResponse.json({ error: 'That round pack isn’t yours on this course.', code: 'pack' }, { status: 403 });
    const s = packSeats(h, players);
    if (!s.ok) return NextResponse.json({ error: s.error, code: 'pack' }, { status: 400 });
    const wants = walkingAllowedAt(teeTimeFull) ? !!cartSelected : true;
    const p = packPrice({ players, seats: s.seats, guests: h.guests, coversCart: h.coversCart, publicGreen: pubSeat, cartFee: teeTimeFull.cartFeeCents, cart: wants });
    pack = { lineId: h.lineId, seats: s.seats, coversCart: h.coversCart, ...p };
    holderEmail = holder;
  }
  if (promoCode !== undefined && promoCode !== null && String(promoCode).trim() !== '') {
    const p = await applyPromo(teeTimeFull.courseId, promoCode, { date: teeTimeFull.date, time: teeTimeFull.time, rateApplied: !!appliedTier || !!resident, golferEmail: String(golferEmail), golferAccountId: null });
    if (!p.ok) return NextResponse.json({ error: p.error, code: 'promo' }, { status: 400 });
    promoRow = p.code;
  }
  // PRICE-2: a last-minute deal comes first (lib/last-minute) — each seat at its deal price —
  // then any promo code off that.
  // The own seats priced by lib/two-groups (ratedSeat), the one rule the list, the preview and the swap use.
  const ownSeat = appliedTier && pick.memberSeat != null ? pick.memberSeat : pubSeat;
  const resSeat = teeTimeFull.residentRateCents == null ? null : ratedSeat(teeTimeFull.residentRateCents, seatDeals);
  const seat = (c: number) => (promoRow ? seatAfter(promoRow, c) : c);
  const ratedGreenFeeTotal = appliedTier ? splitTotal(players, memberN, ownSeat, pubSeat)
    : groupGreenFee(players, ownSeat, resident ? 1 : 0, resSeat).greenFeeTotal;
  const priced = groupGreenFee(players, seat(ownSeat), resident ? 1 : 0, resSeat == null ? null : seat(resSeat));
  const greenFeeTotal = pack ? pack.greenFeeTotal : appliedTier ? splitTotal(players, memberN, seat(ownSeat), seat(pubSeat)) : priced.greenFeeTotal;
  if (pack) appliedRate = 'pack';
  else if (priced.residentPlayers > 0) appliedRate = 'resident';
  const promo = promoRow ? { id: promoRow.id, discountCents: ratedGreenFeeTotal - greenFeeTotal } : null;
  if (promo && promo.discountCents <= 0) return NextResponse.json({ error: NOTHING_OFF, code: 'promo' }, { status: 400 });
  const perPlayerCart  = pack ? pack.cartFeeTotal : wantsCart ? (appliedTier ? splitTotal(players, memberN, cartFeePerPlayerCents, teeTimeFull.cartFeeCents) : cartFeePerPlayerCents * players) : 0;
  // CART-2: a per-cart course charges the time's cart price per cart of two (members too); pack seats that include the cart leave the count.
  const cartRule = cartRuleOf(teeTimeFull.course.cartPricing);
  const cart = cartCharge({ rule: cartRule, cart: wantsCart, players, coveredSeats: pack?.coversCart ? pack.seats : 0, unitCents: teeTimeFull.cartFeeCents, perPlayerTotal: perPlayerCart });
  const cartFeeTotal   = cart.cartFeeTotal;

  // RANGE-1 (Cam 2026-11-17/18): range buckets from the course's ONE list (lib/range-buckets onlineBuckets), at the
  // list price now, inside the round's own price as before — only when the course sells them with tee times.
  // RANGE-FEE-ON (#749 security review): each line is stamped with whether the 1% fee is on at this course now; only a
  // stamped line ever carries it (lib/range-buckets feeBucketCents), so a later switch-on never reaches this booking.
  // shopFeeOn is read ONCE: the same flag stamps the lines and decides the fee compared with the page and stored below.
  const asksBuckets = asksForBuckets(rangeBucketsRaw);
  const feeOn = asksBuckets && await shopFeeOn(teeTimeFull.courseId);
  const buckets = onlineBuckets(teeTimeFull.course, { rangeBallsSize, rangeBuckets: rangeBucketsRaw },
    asksBuckets ? await courseBuckets(prisma, teeTimeFull.courseId) : [], feeOn);
  if (!buckets.ok) return NextResponse.json({ error: buckets.error, code: buckets.code }, { status: buckets.status });
  const rangeBallsTotal = buckets.total;
  // RANGE-TAX (Cam 2026-12-11, "Tax and fee at both"; supersedes RANGE-1's ride-the-round rule): the buckets (every
  // line here is `taxed`, lib/range-buckets) carry sales tax (lib/round-shop-tax, quoted below once the booking exists)
  // and GreenReserve's 1% fee on a card payment (lib/shop roundShopFeeCents, the one rule for a round's fee; 0 until
  // the course accepts the published agreement version naming it, #749), exactly like the same bucket at the register. Both are taken with the round at check-in or
  // on the pay link; paid at the counter, the fee is 0 (settleAtCounter).
  const rangeFeeCents = rangeBallsTotal > 0 ? await roundShopFeeCents(teeTimeFull.courseId, { shopTotalCents: 0, feeBucketCents: feeLinesCents(buckets.lines), feeOn }) : 0;
  // The fee the page showed (rangeFeeCents in the body; none sent = none shown) must be the fee charged, as priceOnline
  // checks each bucket's shown price: a fee that turned on while the page was open is refused, never added silently.
  const feeShownWrong = shownFeeError(rangeFeeShown, rangeFeeCents);
  if (feeShownWrong) return NextResponse.json({ error: feeShownWrong.error, code: feeShownWrong.code }, { status: feeShownWrong.status });

  const accessFeeTotal = ACCESS_FEE_CENTS * players;
  const totalCents     = greenFeeTotal + cartFeeTotal + rangeBallsTotal + accessFeeTotal;
  // MP-3 B2b: also cents now. Booking.cancellationFeeTotal and
  // Course.lateCancellationFeeCents finally hold the same fee in the same unit.
  // SP-B: the course's policy decides the fee (per booking or per player), the
  // timing, the no-show fee — and whether a card is asked for at all. All of it
  // is copied onto the booking so a later policy change never reaches it.
  // Golfer record (Cam 2026-10-29): the owner's block, or the course's no-show / late-cancel rule,
  // stops booking online — before a card is saved or a seat taken. The counter still books them.
  const onlineBlock = await onlineBookingBlock(teeTimeFull.courseId, { golferEmail: String(golferEmail ?? ''), golferPhone: String(golferPhone ?? ''), golferAccountId: null });
  if (onlineBlock) return NextResponse.json({ error: onlineBlock }, { status: 403 });
  const policy = policyFrom(teeTimeFull.course);
  // FEE-AT-BOOKING: with GreenReserve's fee charged at booking, every online booking takes a card.
  const needsCard = cardAtBooking(policy);
  const cancellationFeeTotal = lateFeeTotalCents(policy, players);
  const noShowFeeTotal = noShowFeeCents(policy, players);

  // Stripe card attachment — happens BEFORE the claim transaction so the DB
  // transaction stays pure (no network I/O). If the claim subsequently fails,
  // the card is attached to the customer but no booking exists — harmless.
  let savedCustomerId = '';
  let savedPaymentMethodId = '';
  // SP-B (Cam 2026-10-05, reverses FB-3's "every booking saves a card"): a
  // card is required only when the course's policy can charge it — a late or a
  // no-show fee. Otherwise the golfer books with no card and pays at check-in
  // (the pay-link email at checkInWindowHours), and GreenReserve's fee is
  // collected then. Enforced here, not only on the page.
  // SEC-1: the card and customer are read from STRIPE, never from the request.
  // The page posts only the SetupIntent it just confirmed; the SetupIntent
  // (created server-side in ./setup-intent) names its own customer and card.
  if (needsCard && (typeof setupIntentId !== 'string' || !/^seti_[A-Za-z0-9]+$/.test(setupIntentId))) {
    return NextResponse.json({ error: FEE_AT_BOOKING_ON ? 'Please add a card to book this tee time — only the booking fee is charged today. If this page looks out of date, refresh it.' : 'Please add a card to hold your tee time — you won’t be charged today. If this page looks out of date, refresh it.' }, { status: 400 });
  }
  if (needsCard) try {
    const si = await stripe.setupIntents.retrieve(setupIntentId as string, { expand: ['payment_method'] });
    const siCustomer = typeof si.customer === 'string' ? si.customer : si.customer?.id;
    const pm = si.payment_method && typeof si.payment_method !== 'string' ? si.payment_method : null;
    if (si.status !== 'succeeded' || !siCustomer || !pm) {
      return NextResponse.json({ error: 'Your card was not saved. Please enter it again.' }, { status: 402 });
    }
    // One saved card holds one booking: the page makes a new SetupIntent for
    // every booking, so a second use is a script reusing one (empty) card.
    if (!(await rateLimit(`booking-seti:${si.id}`, 1, 30 * 86400))) {
      return NextResponse.json({ error: 'Please enter your card again to hold this tee time.' }, { status: 402 });
    }
    // A confirmed SetupIntent with a customer attaches the card itself; attach
    // only if Stripe has not (never onto a different customer).
    const pmCustomer = typeof pm.customer === 'string' ? pm.customer : pm.customer?.id;
    if (pmCustomer && pmCustomer !== siCustomer) {
      return NextResponse.json({ error: 'Your card could not be saved. Please enter it again.' }, { status: 402 });
    }
    if (!pmCustomer) await stripe.paymentMethods.attach(pm.id, { customer: siCustomer });
    await stripe.customers.update(siCustomer, { invoice_settings: { default_payment_method: pm.id } });
    savedCustomerId = siCustomer;
    savedPaymentMethodId = pm.id;
  } catch (attachErr) {
    if (attachErr instanceof Stripe.errors.StripeError) {
      return NextResponse.json({ error: attachErr.message || 'Your card could not be saved.' }, { status: 402 });
    }
    return NextResponse.json({ error: 'Your card could not be saved. Please check your details and try again.' }, { status: 402 });
  }

  // PRICE-1: take one of the code's uses now; given back if the booking isn't made.
  if (promo && !(await reserveUse(promo.id))) return NextResponse.json({ error: 'That code has just been used up.', code: 'promo' }, { status: 409 });
  // PRICE-3: take the pack's rounds now, as the holder; given back if the booking isn't made.
  if (pack) {
    const use = pack;
    try { await prisma.$transaction(tx => takeRounds(tx, teeTimeFull.courseId, use.lineId, use.seats, { email: holderEmail })); }
    catch (err) {
      if (err instanceof PackError) return NextResponse.json({ error: err.message, code: 'pack' }, { status: 409 });
      throw err;
    }
  }
  // Atomically claim the tee time (Serializable isolation prevents double-booking)
  let claimed: ClaimResult;
  try {
    claimed = await claimTeeTime({
      teeTimeId,
      courseId:         teeTimeFull.courseId,
      golferAccountId:  null,
      golferName,
      golferEmail,
      golferPhone:      golferPhone || '',
      players,
      appliedRate,
      greenFeeTotal,
      ...(promo ? { promoCodeId: promo.id, promoDiscountCents: promo.discountCents } : {}),
      residentPlayers:  pack ? 0 : priced.residentPlayers,
      residentRateCents: pack ? null : priced.residentRateCents,
      // The member's own spot when guests pay the public rate (lib/member-rates partyFees); a pack holder's seat the same way.
      ...(pack ? { memberRateCents: pack.memberRateCents, memberCartCents: pack.memberCartCents, packLineId: pack.lineId, packRounds: pack.seats } : memberSpot(appliedTier, { greenFeeCents: seat(ownSeat), cartFeeCents: cartFeePerPlayerCents })),
      // CART-2: a per-cart booking's cart money is shared evenly, so no member cart spot.
      ...(cart.cartUnitCents != null ? { memberCartCents: null } : {}),
      ...kept,
      cartFeeTotal, cartUnitCents: cart.cartUnitCents, cartRiders: cart.cartRiders,
      cartSelected:     wantsCart,
      rangeBallsSize:   '',
      rangeBallsTotal,
      ...(buckets.lines.length ? { rangeBuckets: snapshotOf(buckets.lines)! } : {}),
      ...(rangeFeeCents > 0 ? { shopFeeCents: rangeFeeCents } : {}),
      accessFeeTotal,
      totalAmount:      totalCents,
      stripeCustomerId:      savedCustomerId,
      stripePaymentMethodId: savedPaymentMethodId,
      cancellationFeeTotal,
      checkInToken:     randomUUID(),
      paymentStatus:    savedPaymentMethodId ? 'card_on_file' : 'no_payment_method',
      status:           'confirmed',
      // SD-5: the window this golfer agreed to, whatever the course changes later.
      source:           'online',
      cancellationHoursAtBooking: teeTimeFull.course.cancellationHours,
      lateFeeTimingAtBooking: policy.lateFeeTiming,
      noShowFeeTotal,
      autoNoShowMinutesAtBooking: policy.autoNoShowMinutes,
      termsAcceptedAt:  new Date(),
      termsVersion:     await termsVersionNow(),
    }, { type: 'golfer', id: null }, { online: true }); // ADDTIME-1: never a time kept for staff
  } catch (err) {
    if (promo) await releaseUse(promo.id);
    if (pack) await giveBack(prisma, pack.lineId, pack.seats);
    if (err instanceof TeeTimeClaimError) {
      if (err.code === 'NOT_FOUND') return NextResponse.json({ error: 'Tee time not found.' }, { status: 404 });
      if (err.code === 'BLOCKED')   return NextResponse.json({ error: 'This tee time is no longer available.' }, { status: 409 });
      if (err.code === 'PAST')      return NextResponse.json({ error: 'This tee time has already gone off.' }, { status: 409 });
      if (err.code === 'PROMO_USED') return NextResponse.json({ error: PROMO_USED, code: 'promo' }, { status: 409 });
      if (err.code === 'FULL' || err.code === 'CONFLICT') {
        return NextResponse.json({ error: 'That time just filled up. Please refresh and try again.' }, { status: 409 });
      }
      if (err.code === 'SPOTS') {
        const left = err.spotsLeft ?? 0;
        return NextResponse.json({ error: `Only ${left} spot${left === 1 ? '' : 's'} left for this tee time.` }, { status: 409 });
      }
    }
    console.error(JSON.stringify({ ev: 'booking.claim.fail', teeTimeId, players, error: err instanceof Error ? err.message : String(err) }));
    return NextResponse.json({ error: 'Something went wrong processing your booking. Please try again.' }, { status: 500 });
  }

  // Two taps at the same instant: the other one won the claim (findDoubleTap inside the transaction).
  // Give back what this request took and answer with that booking — charge nothing, send nothing.
  if (claimed.duplicate) {
    if (promo) await releaseUse(promo.id);
    if (pack) await giveBack(prisma, pack.lineId, pack.seats);
    return doubleTapResponse(claimed.id);
  }

  // FEE-AT-BOOKING (Cam 2026-10-24): GreenReserve's fee is charged now, to the card just saved.
  // Declined → the tee time goes back and nothing was charged; the golfer tries another card.
  if (FEE_AT_BOOKING_ON && accessFeeTotal > 0) {
    const fee = await chargeBookingFee(claimed.id);
    if (!fee.ok) {
      await releaseUnpaidBooking(claimed.id);
      if (promo) await releaseUse(promo.id);
      if (pack) await giveBack(prisma, pack.lineId, pack.seats);
      return NextResponse.json({ error: `The booking fee couldn’t be charged: ${fee.error} Your tee time wasn’t booked — try another card.` }, { status: 402 });
    }
  }

  console.log(JSON.stringify({ ev: 'booking.created', bookingId: claimed.id, teeTimeId, players, totalCents, hasCard: !!savedPaymentMethodId }));

  // RANGE-TAX: the buckets' sales tax, quoted now so the confirmation shows it. Stripe not answering never undoes the
  // booking: the tax is then quoted again before any charge (every charge path calls ensureShopTax first), and the
  // golfer reads "plus sales tax" instead of a figure.
  let rangeTaxCents = 0;
  let rangeTaxLater = false;
  if (rangeBallsTotal > 0 && teeTimeFull.course.shopTaxOn) {
    const taxed = await ensureShopTax(claimed.id);
    if (taxed.ok) rangeTaxCents = taxed.shopTaxCents; else rangeTaxLater = true;
  }
  const dueAtCheckInCents = totalCents + rangeFeeCents + rangeTaxCents;

  // SMS-1 (Twilio A2P 10DLC): texts only when the golfer ticked the (unticked) box by their number.
  // Recorded and confirmed after the response is sent (after(): Vercel keeps it running) — never slows the booking.
  if (smsConsent === true && golferPhone) {
    const consentPhoneRaw = String(golferPhone), consentCourse = teeTimeFull.courseId, consentBooking = claimed.id;
    after(() => optInAndConfirm(consentPhoneRaw, { method: 'web_booking', courseId: consentCourse, bookingId: consentBooking }));
  }

  // Send confirmation emails (fire-and-forget)
  try {
    const emailData = {
      golferName,
      golferEmail,
      courseName:    teeTimeFull.course.name,
      courseSlug:    teeTimeFull.course.slug,
      courseAddress: `${teeTimeFull.course.address || ''}, ${teeTimeFull.course.city}, ${teeTimeFull.course.state}`,
      date:          teeTimeFull.date,
      time:          teeTimeFull.time,
      holes:         teeTimeFull.holes,
      productLabel:  teeTimeFull.product?.label ?? null,
      players,
      appliedRate,
      greenFeeTotal,
      cartFeeTotal,
      rangeBallsTotal,
      rangeFeeCents, rangeTaxCents, rangeTaxLater,
      accessFeeTotal,
      totalAmount:    dueAtCheckInCents,
      cancellationFeeTotal,
      cancellationHours: teeTimeFull.course.cancellationHours,
      bookingId: claimed.id,
      checkInToken: claimed.checkInToken || undefined,
      noCard: !savedPaymentMethodId,
      feePaidAtBooking: FEE_AT_BOOKING_ON && accessFeeTotal > 0,
      policyLines: describePolicy(policy).lines,
      confirmationNote: teeTimeFull.course.confirmationNote,
      parts: confirmationPartsOf(teeTimeFull.course),
    };
    await sendBookingConfirmation(emailData);
    if (teeTimeFull.course.operator?.email) {
      await sendOperatorBookingNotification({ ...emailData, operatorEmail: teeTimeFull.course.operator.email });
    }

    const tz = teeTimeFull.course.timezone || 'America/New_York';
    const teeUtcMs = teeToUtcMs(teeTimeFull.date, teeTimeFull.time, tz);
    const cutoffMs = teeUtcMs - teeTimeFull.course.cancellationHours * 3600 * 1000;
    const minsUntilCutoff = (cutoffMs - Date.now()) / 60000;

    if (cancellationFeeTotal > 0 && savedPaymentMethodId) {
      // R-GOLF-009: only while the window is still open — booked inside it, there
      // is no "closes within the next hour" to warn about.
      if (minsUntilCutoff > 0 && minsUntilCutoff < 75) {
        await sendCancellationWarningEmail({
          golferName,
          golferEmail,
          courseName: teeTimeFull.course.name,
          courseSlug: teeTimeFull.course.slug,
          date: teeTimeFull.date,
          time: teeTimeFull.time,
          feeAmount: cancellationFeeTotal,
          bookingId: claimed.id,
          cancellationHours: teeTimeFull.course.cancellationHours,
          checkInToken: claimed.checkInToken,
          lateFeeTiming: policy.lateFeeTiming,
        }).catch(console.error);
      }
    // Launch walk (Cam 2026-10-31): the check-in link opens on the round's day — before then the hourly run sends it that day.
    } else if (cancellationFeeTotal <= 0 && minsUntilCutoff < 165 && !payLinkOpensOn(teeTimeFull.course.timezone, teeTimeFull.date)) {
      // FB-3: keyed on the course having no hold fee, not on a missing card —
      // every booking saves a card now.
      await sendCheckInAvailableEmail({
        golferName,
        golferEmail,
        courseName: teeTimeFull.course.name,
        date: teeTimeFull.date,
        time: teeTimeFull.time,
        bookingId: claimed.id,
        checkInToken: claimed.checkInToken || undefined,
      }).catch(console.error);
    }
  } catch (err) {
    console.error('Email error:', err);
  }

  // R-GOLF-009: the confirmation must not say "free to cancel until" a past time.
  const cutoffPassed = teeToUtcMs(teeTimeFull.date, teeTimeFull.time, teeTimeFull.course.timezone || 'America/New_York')
    - teeTimeFull.course.cancellationHours * 3600 * 1000 <= Date.now();

  return NextResponse.json({
    bookingId:      claimed.id,
    appliedRate,
    memberRate:     appliedTierName !== 'standard',
    residentPlayers: priced.residentPlayers,
    greenFeeTotal:  greenFeeTotal  / 100,
    promoDiscount:  (promo?.discountCents ?? 0) / 100,
    ...kept,
    cartFeeTotal:   cartFeeTotal   / 100,
    rangeBallsTotal: rangeBallsTotal / 100,
    rangeBuckets:   buckets.lines.map(l => ({ name: l.name, balls: l.balls, qty: l.qty, unitCents: l.unitCents })),
    // RANGE-TAX: the fee and tax on the buckets (dollars); totalAmount is what check-in takes, them included.
    rangeFeeTotal:  rangeFeeCents / 100,
    rangeTaxTotal:  rangeTaxCents / 100,
    rangeTaxLater,
    accessFeeTotal: accessFeeTotal / 100,
    totalAmount:    dueAtCheckInCents / 100,
    cancellationFeeTotal: cancellationFeeTotal / 100,
    cancellationHours: teeTimeFull.course.cancellationHours,
    lateFeeTiming:  policy.lateFeeTiming,
    cutoffPassed,
    courseName:     teeTimeFull.course.name,
    date:           teeTimeFull.date,
    time:           teeTimeFull.time,
    players,
  });
}

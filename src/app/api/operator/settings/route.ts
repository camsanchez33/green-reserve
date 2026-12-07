import { NextRequest, NextResponse, after } from 'next/server';
import { requireAgreementCurrent } from '@/lib/agreement-required';
import { prisma } from '@/lib/prisma';
import { courseToWire, courseMoneyFromWire } from '@/lib/course-wire';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { validateSettingsPatch } from '@/lib/settings-validation';
import { windowHorizonDays, generateForLongerWindow, OPERATOR_WINDOW_FIELDS, touchesWindow } from '@/lib/window-generation';
import { gettingAround } from '@/lib/facilities';
import { checkNameAddress, checkAddressChange, identityChanges, NAME_ADDRESS_FIELDS } from '@/lib/course-identity';
import { renamedSlug } from '@/lib/course-identity-db';
import { syncStatementName } from '@/lib/statement-name-sync';

// Never cache — the dashboard's live/draft status must reflect the DB the
// moment admin flips it, not a stale response served to an already-open tab.
export const dynamic = 'force-dynamic';
// A longer booking window generates its new days after the response (lib/window-generation: a 120 s budget).
export const maxDuration = 150;

export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const course = await prisma.course.findUnique({ where: { id: session.courseId } });
  if (!course) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // 2FA settings live on CourseOperator, not Course — staff have no such setting.
  // Exposed as twoFactorPhone (not phone) to avoid clobbering the course's business phone number.
  let twoFactorMethod = 'email';
  let twoFactorPhone = '';
  if (session.operatorId) {
    const operator = await prisma.courseOperator.findUnique({ where: { id: session.operatorId }, select: { twoFactorMethod: true, phone: true } });
    twoFactorMethod = operator?.twoFactorMethod ?? 'email';
    twoFactorPhone = operator?.phone ?? '';
  }

  // MP-3 B2b: cents at rest, dollars on the wire — the settings form was not
  // changed and still sends/receives dollar field names.
  // AMENITIES-2: walking and riding carts, as the course's prices on Schedule say (shown, not edited, in Amenities).
  const rows = await prisma.teeTimeSchedule.findMany({ where: { courseId: session.courseId, active: true }, select: { walkingAllowed: true, walkingWeekend: true, cartFeeCents: true, cartFeeWeekendCents: true } });
  return NextResponse.json({ ...operatorSafe(courseToWire(course)), twoFactorMethod, twoFactorPhone, gettingAround: gettingAround(rows) });
}

export async function PATCH(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'settings.edit'); if (denied) return denied; } // SP-A
  const agreementBlock = await requireAgreementCurrent(session.courseId); if (agreementBlock) return agreementBlock; // AG-3 §3
  const body = await req.json();
  // SP-A: the cancellation & card policy is the owner's alone (STAFF_POLICY_SPEC
  // A2) — a staff login with "Edit course settings" can change everything else.
  const OWNER_ONLY_FIELDS = ['cancellationHours', 'checkInWindowHours', 'rainCheckPolicy', 'lateCancellationFee', 'lateFeeBasis', 'lateFeeTiming', 'noShowFee', 'noShowFeeBasis', 'autoNoShowMinutes', 'onlineBlockNoShows', 'onlineBlockLateCancels', 'onlineBlockMonths', 'twoFactorMethod', 'twoFactorPhone'];
  // Who gets a member rate at the counter is the owner's call, like the policy.
  if (session.isStaff && 'counterMemberRate' in body) return NextResponse.json({ error: 'Only the course owner can change who gets a member rate at the counter.' }, { status: 403 });
  // Takes cash (Cam 2026-11-17): off means no cash anywhere (lib/takes-cash) — a money switch, the owner's call.
  if (session.isStaff && 'takesCash' in body) return NextResponse.json({ error: 'Only the course owner can change whether the course takes cash.' }, { status: 403 });
  // RANGE-1: whether golfers can buy buckets with an online booking — what they pay, the owner's call (like cash).
  if (session.isStaff && 'sellRangeOnline' in body) return NextResponse.json({ error: 'Only the course owner can change whether range balls are sold with tee times.' }, { status: 403 });
  // CART-2: how carts are charged changes every price with a cart — the owner's call.
  if (session.isStaff && 'cartPricing' in body) return NextResponse.json({ error: 'Only the course owner can change how carts are charged.' }, { status: 403 });
  if (session.isStaff && OWNER_ONLY_FIELDS.some(k => k in body)) {
    return NextResponse.json({ error: 'The cancellation policy can only be changed from the course owner’s login.' }, { status: 403 });
  }
  // Cam 2026-10-26: the time zone moves every clock on the sheet and in the crons;
  // the course type can switch online booking off (private). The owner's alone.
  if (session.isStaff && ('timezone' in body || 'type' in body)) {
    return NextResponse.json({ error: 'The time zone and the course type can only be changed from the course owner’s login.' }, { status: 403 });
  }
  const identityNow = NAME_ADDRESS_FIELDS.some(k => k in body) ? await prisma.course.findUnique({ where: { id: session.courseId }, select: { name: true, address: true, city: true, state: true, zipCode: true, active: true, firstWentLiveAt: true, shopTaxOn: true } }) : null;
  const identity = checkNameAddress(body, identityNow);
  // COURSE-IDENTITY (Cam 2026-12-07): the owner changes the name and address directly; a staff login can't (a value
  // sent back unchanged is not a change).
  if (session.isStaff && (!identity.ok || Object.keys(identity.data).length)) {
    return NextResponse.json({ error: 'The course’s name and address can only be changed from the course owner’s login.' }, { status: 403 });
  }
  if (!identity.ok) return NextResponse.json({ error: identity.error }, { status: 400 });
  // COURSE-IDENTITY, sales tax: the address is the place of sale for register tax (lib/sales-tax), read at each sale.
  // A live or taxed course keeps a full address, and a new state or ZIP with tax on needs the owner's confirm (409).
  if (identityNow) {
    const addr = checkAddressChange(identityNow, identity.data, body.confirmTaxAddress);
    if (!addr.ok) return NextResponse.json({ error: addr.error, ...(addr.confirm ? { confirm: addr.confirm } : {}) }, { status: addr.status });
  }
  // Whitelist what can be updated
  const allowed = [
    // COURSE-IDENTITY (Cam 2026-12-07, replacing SD-8's ask-GreenReserve rule): name/address/city/state/zipCode
    // are the owner's to edit (staff refused above), checked by checkNameAddress, and every change is recorded with
    // its old and new value (below) and shows in the admin course feed.
    'name','address','city','state','zipCode',
    'phone','website','description',
    'holes','par','yardage','slope','courseRating','type',
    'hasMemberPricing','memberAdvanceDays','memberGraceDays','counterMemberRate',
    'hasResidentPricing','residentCounty','residentState','residentProofRequired',
    // GOLFER-LOGIN-1 2b (Build 2026-11-19): the resident booking window (lib/booking-window); logged below.
    'residentAdvanceDays',
    'walkingAllowed','walkingNote','cartRequired','cartPricing',
    // CART-4: how the course runs carts at the starter (not prices — anyone with settings.edit).
    'cartNumbers','cartTicket','starterColumns',
    'cancellationHours','checkInWindowHours','rainCheckPolicy','publicAdvanceDays','timezone',
    // SP-B: the cancellation & card policy (money: noShowFee goes through courseMoneyFromWire below).
    'lateFeeBasis','lateFeeTiming','noShowFeeBasis','autoNoShowMinutes','onlineBlockNoShows','onlineBlockLateCancels','onlineBlockMonths',
    'dresscode','minPlayers','maxPlayers',
    // rangeBallsFree is not here: it only follows the bucket list (lib/range-buckets withRangeFlag), never a client.
    'hasDrivingRange','drivingRangeType','hasPuttingGreen','hasShortGameArea',
    // RANGE-1 (Cam 2026-11-18): "Sell range balls with tee times" — golfers pay for them, so the owner's call (below).
    'sellRangeOnline',
    'hasProShop','proShopPhone',
    // HOME-3 (Cam 2026-11-12) / Takes cash (Cam 2026-11-17): off refuses every cash path (lib/takes-cash). Owner only (above).
    // ALERTS-2 (Cam 2026-11-18): "Let golfers set tee time alerts". Off: no new alerts, none sent.
    'teeTimeAlertsOn',
    'takesCash','restaurantType','hasCartGirl','hasLessons','hasClubRental',
    'hasPushCartRental','hasBagStorage','hasLockerRoom','hasGpsCarts',
    'hasRestaurant','hasBar','hasSnackBar',
    'hasTournaments','tournamentFrequency','hasCaddies','caddieType','caddieNote',
    'amenities',
    'brandColor','establishedYear','giftCardUrl',
    // PERS-1: the golfer-facing note on the confirmation page and email.
    'confirmationNote',
    // Settings data (Cam 2026-11-17): the course's own parts of the confirmation email
    // (dress code is 'dresscode' above). The policy wording is never editable here.
    'confirmationArrival','confirmationParking','confirmationContact',
  ];
  // SD-1: this used to copy every allow-listed key straight into the row —
  // negative hole counts, a 40KB description, a javascript: gift-card URL that
  // the golfer page renders as a raw href. The API is the boundary.
  const checked = validateSettingsPatch(body, allowed);
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
  const data: Record<string, unknown> = checked.data;
  // Money arrives in dollars under its old field names; courseMoneyFromWire
  // maps each to its *Cents column. They are deliberately OUT of the allowlist
  // above so a raw dollar value can never be written into a cents column.
  // SD review: the dollar→cents conversion accepts any magnitude and sign.
  // Bound the one that becomes a card charge without a person in the loop.
  const money = courseMoneyFromWire(body);
  // SD-8 review (LOW): only the fee that becomes a card charge was bounded.
  // The other seven accepted negatives and any magnitude — they are only shown
  // to golfers, never charged, but a -$5,000 club rental is still nonsense on
  // a public page. dollarsToCentsOr0 coerces anything finite, sign included.
  for (const [k, c] of Object.entries(money)) {
    // The cancellation fee becomes an automatic card charge, so it keeps the
    // tight ceiling. The rest are ancillary rates shown to golfers and never
    // charged here — a caddie at a top club can legitimately exceed $500, so
    // they get a loose ceiling that still rules out nonsense.
    const isCharge = k === 'lateCancellationFeeCents' || k === 'noShowFeeCents';
    const max = isCharge ? 50000 : 500000;
    if (!Number.isFinite(c) || c < 0 || c > max) {
      const label = k === 'noShowFeeCents' ? 'No-show fee' : isCharge ? 'Late-cancellation fee' : 'That rate';
      return NextResponse.json({ error: `${label} must be between $0 and $${(max / 100).toLocaleString()}.` }, { status: 400 });
    }
  }
  Object.assign(data, money);
  Object.assign(data, identity.data);
  // The resident booking window is logged when it changes (CourseSettingChange); a save that sends the same value
  // writes no row. The actor is the signed-in login's own row, never the request.
  const logged = 'residentAdvanceDays' in data || NAME_ADDRESS_FIELDS.some(k => k in data) || 'timezone' in data || 'phone' in data;
  const actor = logged
    ? session.isStaff
      ? { type: 'staff' as const, id: session.staffId ?? '', name: (await prisma.courseStaff.findUnique({ where: { id: session.staffId ?? '' }, select: { name: true } }))?.name ?? '' }
      : { type: 'operator' as const, id: session.operatorId ?? '', name: (await prisma.courseOperator.findUnique({ where: { id: session.operatorId ?? '' }, select: { name: true } }))?.name ?? '' }
    : null;
  const horizonBefore = touchesWindow(OPERATOR_WINDOW_FIELDS, data) ? await windowHorizonDays(session.courseId) : null;
  let renamed = false;
  const updated = await prisma.$transaction(async tx => {
    const before = actor ? await tx.course.findUnique({ where: { id: session.courseId }, select: { residentAdvanceDays: true, name: true, address: true, city: true, state: true, zipCode: true, timezone: true, phone: true, slug: true } }) : null;
    // The booking link follows a new name only while the course has never gone live (lib/course-identity).
    if (typeof data.name === 'string' && before && data.name !== before.name) {
      const slug = await renamedSlug(tx, session.courseId, data.name);
      if (slug) data.slug = slug;
    }
    const row = await tx.course.update({ where: { id: session.courseId }, data });
    if (actor && before && before.residentAdvanceDays !== row.residentAdvanceDays) {
      await tx.courseSettingChange.create({ data: { courseId: session.courseId, actorType: actor.type, actorId: actor.id, actorName: actor.name.slice(0, 120), field: 'residentAdvanceDays', before: before.residentAdvanceDays == null ? '' : String(before.residentAdvanceDays), after: row.residentAdvanceDays == null ? '' : String(row.residentAdvanceDays) } });
    }
    // COURSE-IDENTITY: every name, address, time zone, phone (and so slug) change keeps its old and new value.
    const changes = actor && before ? identityChanges(before, row, ['name', 'address', 'city', 'state', 'zipCode', 'timezone', 'phone', 'slug']) : [];
    if (actor && changes.length) {
      await tx.courseSettingChange.createMany({ data: changes.map(c => ({ courseId: session.courseId, actorType: actor.type, actorId: actor.id, actorName: actor.name.slice(0, 120), ...c })) });
    }
    if (before && before.name !== row.name) renamed = true;
    return row;
  });
  // STATEMENT-NAME: a new course name carries to golfers' card statements when GreenReserve set that name (the
  // owner's own is never replaced). After the save, never part of it: Stripe refusing a name never blocks a rename.
  if (renamed) await syncStatementName({ id: session.courseId }, { renamed: true });
  // A window made longer gets its new days now, not at 03:00 UTC (only if it grew; only this course).
  if (horizonBefore != null) { const courseId = session.courseId; after(() => generateForLongerWindow(courseId, horizonBefore)); }

  // 2FA settings live on CourseOperator, not Course — can't go in the whitelist above.
  if (session.operatorId && ('twoFactorMethod' in body || 'twoFactorPhone' in body)) {
    const operatorData: Record<string, unknown> = {};
    if ('twoFactorMethod' in body) operatorData.twoFactorMethod = body.twoFactorMethod === 'sms' ? 'sms' : 'email';
    if ('twoFactorPhone' in body) operatorData.phone = String(body.twoFactorPhone || '');
    await prisma.courseOperator.update({ where: { id: session.operatorId }, data: operatorData });
  }

  // R-AUTH-010 / R-OPS-010: the same stripped shape as GET — never the raw row
  // (adminNotes, stripeAccountId).
  return NextResponse.json(operatorSafe(courseToWire(updated)));
}

// SD-8 review (MEDIUM): courseToWire spreads the whole Course row. Two columns
// on it are internal: `adminNotes` is GreenReserve's own build commentary (the
// admin console renders it as [BUILD NOTES]) and `stripeAccountId` is the
// connected account id. The admin API already strips both for lower-role
// admins; the operator API was shipping them to every dashboard session,
// staff included. Stripped here rather than in courseToWire, because the admin
// routes that share that helper legitimately render them.
function operatorSafe(wire: Record<string, unknown>) {
  const { adminNotes: _adminNotes, stripeAccountId: _stripeAccountId, ...rest } = wire;
  return rest;
}

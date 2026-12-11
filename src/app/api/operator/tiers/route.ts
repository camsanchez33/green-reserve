import { NextRequest, NextResponse, after } from 'next/server';
import { withPriceSwitch } from '@/lib/pricing-switch';
import { requireAgreementCurrent } from '@/lib/agreement-required';
import { prisma } from '@/lib/prisma';
import { dollarsToCents, dollarsToCentsOr0 } from '@/lib/money';
import { tierToWire } from '@/lib/tier-wire';
import { Prisma } from '@prisma/client';
import { parseLineRates, type LineRates } from '@/lib/tier-rates';
import { tierPriceList } from '@/lib/tier-price-list';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { readAccountSettings } from '@/lib/member-account';
import { PASS_KIND, MEMBERSHIP_KIND, isPass, validatePassDates } from '@/lib/season-pass';
import { todayIn } from '@/lib/course-time';
import { windowHorizonDays, generateForLongerWindow, tierWindowChange } from '@/lib/window-generation';

// A membership with a longer window generates its new days after the response (lib/window-generation: a 120 s budget).
export const maxDuration = 150;

/** MEM-ACCT: the account limit from the form (dollars): blank = no limit; anything unreadable is refused (NaN), never "no limit". */
const limitCents = (v: unknown) => v === undefined ? undefined : v === '' || v === null ? null : (dollarsToCents(v as string) ?? Number.NaN);
import { memberContact, STOP_DATA } from '@/lib/membership-autorenew';
import { sendAutoRenewOffEmail } from '@/lib/email';

/** Audit 2026-10-31: a term is a whole number of months, 1 to 36 — it sets when every renewal is charged. */
const termOk = (v: unknown) => v == null || (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 36);
const TERM_BAD = 'The term is a whole number of months, from 1 to 36.';

export async function GET(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'members.view'); if (denied) return denied; } // SP-A
  // Memberships item 3: the price-list lines the setup's "Booking and rates" step sets member rates against.
  if (req.nextUrl.searchParams.get('priceList')) return NextResponse.json({ lines: (await tierPriceList(session.courseId)).lines });

  const tiers = await prisma.membershipTier.findMany({
    // Memberships item 2: a deleted tier that gave numbers is kept inactive (DELETE below) — it is gone from the list.
    where: { courseId: session.courseId, active: true },
    include: { _count: { select: { memberships: { where: { status: 'active' } } } } },
    orderBy: { createdAt: 'asc' },
  });
  return NextResponse.json(tiers.map(tierToWire));
}

export async function POST(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'members.edit'); if (denied) return denied; } // SP-A
  const agreementBlock = await requireAgreementCurrent(session.courseId); if (agreementBlock) return agreementBlock; // AG-3 §3

  const body = await req.json();
  const { name, color, greenFeeWeekday, greenFeeWeekend, cartFeeWeekday, cartFeeWeekend,
          discountPct, advanceBookingDays, annualFee, initiationFee, termMonths, notes, guestsPayMemberRate, autoRenew, autoRenewRetry, accountOn, accountLimit, accountSettle } = body;
  if (!termOk(termMonths)) return NextResponse.json({ error: TERM_BAD }, { status: 400 });

  if (!name?.trim()) return NextResponse.json({ error: 'Tier name is required' }, { status: 400 });
  // ACT-1 review: a booking records its tier by NAME, so two live tiers with one
  // name would make repricing a moved member ambiguous.
  if (await prisma.membershipTier.findFirst({ where: { courseId: session.courseId, name: name.trim(), active: true }, select: { id: true } })) {
    return NextResponse.json({ error: `You already have a tier called “${name.trim()}”. Pick a different name.` }, { status: 409 });
  }

  // Validate: must have either flat rates OR a discount %, not both
  const hasFlat = greenFeeWeekday != null || greenFeeWeekend != null;
  const hasPct  = discountPct != null;
  if (hasFlat && hasPct) {
    return NextResponse.json({ error: 'Use either flat rates or a discount %, not both' }, { status: 400 });
  }

  // Join online is gone for good (GOLFER-SIGNIN-RETIRED, Cam 2026-11-18): golfers buy memberships from the course.
  // A membership is stored as staff-added only, whatever is sent.
  const join = 'off';

  // MEM-ACCT: members on this tier can charge to an account, up to its limit (dollars on the wire; blank = none).
  const acct = readAccountSettings({ accountOn, accountLimitCents: limitCents(accountLimit), accountSettle });
  if (!acct.ok) return NextResponse.json({ error: acct.error }, { status: 400 });

  // A newly set member price switches member prices on (lib/pricing-switch).
  // Memberships item 3: rates against the price list (cents per line: { cents } | { pct } | null = public) and the window.
  let lineRates: LineRates | undefined;
  if (body.lineRates !== undefined && body.lineRates !== null) {
    const pl = await tierPriceList(session.courseId);
    const r = parseLineRates(body.lineRates, pl.roundIds, { perCart: pl.perCart });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    lineRates = r.value;
  }
  // Memberships item 4: a season pass — fixed dates, a price, paid once (no initiation, no renewal, no auto-renew).
  const isPassTier = body.kind === PASS_KIND;
  if (body.kind !== undefined && body.kind !== PASS_KIND && body.kind !== MEMBERSHIP_KIND) return NextResponse.json({ error: 'Pick a membership or a season pass.' }, { status: 400 });
  let passDates: { passStartsOn: string; passEndsOn: string } | null = null;
  if (isPassTier) {
    const tz = (await prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true } }))?.timezone;
    const d = validatePassDates(body.passStartsOn, body.passEndsOn, todayIn(tz));
    if ('error' in d) return NextResponse.json({ error: d.error }, { status: 400 });
    if (dollarsToCentsOr0(annualFee) <= 0) return NextResponse.json({ error: 'A season pass needs its price.' }, { status: 400 });
    passDates = { passStartsOn: d.startsOn, passEndsOn: d.endsOn };
  }
  const horizonBefore = await windowHorizonDays(session.courseId);
  const tier = await withPriceSwitch(session.courseId, () => prisma.membershipTier.create({
    data: {
      ...acct.data,
      joinOnline: join,
      kind: isPassTier ? PASS_KIND : MEMBERSHIP_KIND,
      ...(passDates ?? {}),
      // MEM-RENEW: golfers on this tier agree to automatic renewal when they pay (lib/membership-autorenew). Never a pass.
      autoRenew: !isPassTier && autoRenew === true && dollarsToCentsOr0(annualFee) > 0,
      autoRenewRetry: autoRenewRetry !== false,
      courseId: session.courseId,
      name: name.trim(),
      color: color || '#1b4332',
      // MP-3 B2a: the wire stays dollars (that is what the form collects); the
      // column is integer cents. This route is the only place the unit changes.
      greenFeeWeekdayCents: dollarsToCents(greenFeeWeekday),
      greenFeeWeekendCents: dollarsToCents(greenFeeWeekend),
      cartFeeWeekdayCents:  dollarsToCents(cartFeeWeekday),
      cartFeeWeekendCents:  dollarsToCents(cartFeeWeekend),
      discountPct:        discountPct        != null ? Number(discountPct)        : null,
      // Security review: this now sizes the tee-time generation loop — bounded like the course windows.
      advanceBookingDays: advanceBookingDays != null ? Math.min(365, Math.max(1, Number(advanceBookingDays) || 14)) : 14,
      // GUEST-PASS-OFF (Cam 2026-11-24): guest passes are gone; guestPassesPerYear stays in the schema, never written.
      // Cam 2026-10-29: off = only the member gets the member rate (lib/member-rates).
      guestsPayMemberRate: guestsPayMemberRate === true,
      annualFeeCents:     dollarsToCentsOr0(annualFee),
      initiationFeeCents: isPassTier ? 0 : dollarsToCentsOr0(initiationFee),
      termMonths:         termMonths         != null ? Number(termMonths)         : 12,
      notes: notes || '',
      ...(lineRates ? { lineRates } : {}),
      windowPublic: body.windowPublic === true,
    },
  }));
  // A new membership's window can reach past the tee sheet made so far (only if it grew; only this course).
  { const courseId = session.courseId; after(() => generateForLongerWindow(courseId, horizonBefore)); }
  return NextResponse.json(tierToWire(tier), { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'members.edit'); if (denied) return denied; } // SP-A
  const agreementBlock = await requireAgreementCurrent(session.courseId); if (agreementBlock) return agreementBlock; // AG-3 §3

  const body = await req.json();
  const { id, ...updates } = body;
  if (!id) return NextResponse.json({ error: 'Missing tier id' }, { status: 400 });
  if (!termOk(updates.termMonths)) return NextResponse.json({ error: TERM_BAD }, { status: 400 });

  const tier = await prisma.membershipTier.findUnique({ where: { id } });
  if (!tier || tier.courseId !== session.courseId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (typeof updates.name === 'string' && updates.name.trim() && updates.name.trim() !== tier.name &&
      await prisma.membershipTier.findFirst({ where: { courseId: session.courseId, name: updates.name.trim(), active: true, id: { not: id } }, select: { id: true } })) {
    return NextResponse.json({ error: `You already have a tier called “${updates.name.trim()}”. Pick a different name.` }, { status: 409 });
  }

  // Join online is gone for good (GOLFER-SIGNIN-RETIRED): an edit stores 'off' too, whatever is sent.
  const join = 'off';
  const duesAfter = updates.annualFee != null ? dollarsToCentsOr0(updates.annualFee) : tier.annualFeeCents;

  // Memberships item 4: a tier stays what it was made as. A pass keeps a price, and its dates move only while nobody
  // has paid for it (a paid pass already carries its dates on the member).
  if (updates.kind !== undefined && updates.kind !== tier.kind) return NextResponse.json({ error: 'A membership can’t become a season pass, or the other way. Make a new one instead.' }, { status: 400 });
  const tierIsPass = isPass(tier);
  let passDates: { passStartsOn: string; passEndsOn: string } | null = null;
  if (tierIsPass) {
    if (duesAfter <= 0) return NextResponse.json({ error: 'A season pass needs its price.' }, { status: 400 });
    const start = updates.passStartsOn !== undefined ? updates.passStartsOn : tier.passStartsOn;
    const end = updates.passEndsOn !== undefined ? updates.passEndsOn : tier.passEndsOn;
    if (start !== tier.passStartsOn || end !== tier.passEndsOn) {
      if (await prisma.courseMembership.count({ where: { tierId: tier.id, lastPaidAt: { not: null } } })) {
        return NextResponse.json({ error: 'Someone has already paid for this pass, so its dates stay. Make a new pass for other dates.' }, { status: 409 });
      }
      const tz = (await prisma.course.findUnique({ where: { id: session.courseId }, select: { timezone: true } }))?.timezone;
      const d = validatePassDates(start, end, todayIn(tz));
      if ('error' in d) return NextResponse.json({ error: d.error }, { status: 400 });
      passDates = { passStartsOn: d.startsOn, passEndsOn: d.endsOn };
    }
  } else if (updates.passStartsOn !== undefined || updates.passEndsOn !== undefined) {
    return NextResponse.json({ error: 'Only a season pass has dates.' }, { status: 400 });
  }

  const acct = readAccountSettings({ accountOn: updates.accountOn, accountLimitCents: limitCents(updates.accountLimit), accountSettle: updates.accountSettle });
  if (!acct.ok) return NextResponse.json({ error: acct.error }, { status: 400 });

    // Memberships item 3: null clears the line rates (back to the flat rates); an object replaces them.
  let lineRatesData: { lineRates?: LineRates | typeof Prisma.DbNull } = {};
  if (updates.lineRates === null) lineRatesData = { lineRates: Prisma.DbNull };
  else if (updates.lineRates !== undefined) {
    const pl = await tierPriceList(session.courseId);
    const r = parseLineRates(updates.lineRates, pl.roundIds, { perCart: pl.perCart });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    lineRatesData = { lineRates: r.value };
  }
  if (updates.windowPublic !== undefined && typeof updates.windowPublic !== 'boolean') return NextResponse.json({ error: 'Pick the public window or a number of days.' }, { status: 400 });

  const horizonBefore = tierWindowChange(updates) ? await windowHorizonDays(session.courseId) : null;
  const updated = await withPriceSwitch(session.courseId, () => prisma.membershipTier.update({
    where: { id },
    data: {
      ...acct.data,
      joinOnline: join,
      // MEM-RENEW: turning it on changes what the next payer agrees to; turning it off stops it for everyone on it (below).
      autoRenew: !tierIsPass && (typeof updates.autoRenew === 'boolean' ? updates.autoRenew : tier.autoRenew) && duesAfter > 0,
      ...(passDates ?? {}),
      autoRenewRetry: typeof updates.autoRenewRetry === 'boolean' ? updates.autoRenewRetry : tier.autoRenewRetry,
      name:               updates.name               ?? tier.name,
      color:              updates.color              ?? tier.color,
      greenFeeWeekdayCents: updates.greenFeeWeekday !== undefined ? dollarsToCents(updates.greenFeeWeekday) : tier.greenFeeWeekdayCents,
      greenFeeWeekendCents: updates.greenFeeWeekend !== undefined ? dollarsToCents(updates.greenFeeWeekend) : tier.greenFeeWeekendCents,
      cartFeeWeekdayCents:  updates.cartFeeWeekday  !== undefined ? dollarsToCents(updates.cartFeeWeekday)  : tier.cartFeeWeekdayCents,
      cartFeeWeekendCents:  updates.cartFeeWeekend  !== undefined ? dollarsToCents(updates.cartFeeWeekend)  : tier.cartFeeWeekendCents,
      discountPct:        updates.discountPct        !== undefined ? (updates.discountPct     != null ? Number(updates.discountPct)     : null) : tier.discountPct,
      advanceBookingDays: updates.advanceBookingDays != null ? Math.min(365, Math.max(1, Number(updates.advanceBookingDays) || tier.advanceBookingDays)) : tier.advanceBookingDays,
      guestsPayMemberRate: typeof updates.guestsPayMemberRate === 'boolean' ? updates.guestsPayMemberRate : tier.guestsPayMemberRate,
      annualFeeCents:     updates.annualFee     != null ? dollarsToCentsOr0(updates.annualFee)     : tier.annualFeeCents,
      initiationFeeCents: tierIsPass ? 0 : updates.initiationFee != null ? dollarsToCentsOr0(updates.initiationFee) : tier.initiationFeeCents,
      termMonths:         updates.termMonths         != null ? Number(updates.termMonths)         : tier.termMonths,
      notes:              updates.notes              ?? tier.notes,
      active:             updates.active             !== undefined ? updates.active : tier.active,
      ...lineRatesData,
      windowPublic:       typeof updates.windowPublic === 'boolean' ? updates.windowPublic : tier.windowPublic,
    },
  }));
  // A longer window on this membership gets its new days now, not at 03:00 UTC (only if it grew; only this course).
  if (horizonBefore != null) { const courseId = session.courseId; after(() => generateForLongerWindow(courseId, horizonBefore)); }
  // MEM-RENEW: the course stopped automatic renewal on this tier — its members go back to pay-link renewals, and are told.
  // Audit 2026-10-31: a new term length is a schedule nobody agreed to (yearly → monthly would charge the yearly
  // amount every month), so it stops automatic renewal the same way; members agree again when they next pay.
  if (tier.autoRenew && (!updated.autoRenew || updated.termMonths !== tier.termMonths)) {
    const on = await prisma.courseMembership.findMany({ where: { tierId: tier.id, autoRenew: true }, select: { id: true, inviteName: true, inviteEmail: true, expiresAt: true, golfer: { select: { email: true, firstName: true, lastName: true } } } });
    await prisma.courseMembership.updateMany({ where: { tierId: tier.id, autoRenew: true }, data: STOP_DATA() });
    const course = await prisma.course.findUnique({ where: { id: session.courseId }, select: { name: true } });
    for (const m of on) {
      const to = memberContact(m);
      if (!to.email) continue;
      try { await sendAutoRenewOffEmail({ name: to.name, email: to.email, courseName: course?.name ?? '', courseId: session.courseId, tierName: updated.name, endsOn: m.expiresAt }); }
      catch (err) { console.error(JSON.stringify({ ev: 'membership.autorenew.tier_off_email_fail', membershipId: m.id, error: err instanceof Error ? err.message : String(err) })); }
    }
  }
  return NextResponse.json(tierToWire(updated));
}

export async function DELETE(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  { const denied = requirePermission(session, 'members.edit'); if (denied) return denied; } // SP-A
  const agreementBlock = await requireAgreementCurrent(session.courseId); if (agreementBlock) return agreementBlock; // AG-3 §3

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

  const tier = await prisma.membershipTier.findUnique({ where: { id } });
  if (!tier || tier.courseId !== session.courseId) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Check if tier has active members
  const count = await prisma.courseMembership.count({ where: { tierId: id, status: 'active' } });
  if (count > 0) {
    return NextResponse.json({ error: `This tier has ${count} active member${count === 1 ? '' : 's'}. Reassign or remove them first.` }, { status: 409 });
  }

  // Memberships item 2: a tier that has given member numbers is kept (inactive), so its prefix and count are never
  // given again by a new tier — numbers are never reused.
  if (tier.numberLast > 0) {
    // …and its memberships come off it exactly as a delete took them off (the foreign key's ON DELETE SET NULL), so
    // nothing is due on it, no member rate applies and no pay link can charge for a membership the course deleted.
    await prisma.$transaction([
      prisma.courseMembership.updateMany({ where: { tierId: id, courseId: session.courseId }, data: { tierId: null } }),
      prisma.membershipTier.update({ where: { id }, data: { active: false } }),
    ]);
    return NextResponse.json({ success: true, archived: true });
  }
  await prisma.membershipTier.delete({ where: { id } });
  return NextResponse.json({ success: true });
}

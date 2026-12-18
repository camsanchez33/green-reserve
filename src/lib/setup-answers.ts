// SETUP-ANSWERS (Cam 2026-12-07: "the admin should be able to see the information put forth by the course if
// something is clicked on and also should be able to see what the course is going to see when they set them live
// before it sends — it shouldn't just be set live and they're off").
//
// Two reads for the admin Setup steps card, both read-only:
//   setupAnswers(courseId)    what the course entered, as plain rows per setup step or page (the card's rows expand
//                             to them). Never a Stripe id, a bank detail, a signer's IP or a password.
//   goLivePreview(courseId)   what Set live will do before it does it: the go-live email (built by goLiveEmailPlan and
//                             goLiveEmail, the same two the send uses) and what goes live for golfers.
//
// goLiveEmailPlan is THE rule for the go-live email: whether one is due (once per course, to its owner) and which
// version (the short one when the owner already had dashboard access, the tour otherwise). PATCH
// /api/admin/course-detail active:true sends with it and the preview shows it, so they can't differ.
// And the send is bound to the review: the review returns `reviewed` (version, recipient and a sha256 of the built
// subject and text); the PATCH requires it, builds the email again from the course as it is then, refuses with 409
// on any difference, and sends from that same plan.
//
// Who may read: the route's gate (api/admin/setup-answers: the Courses area, support and up — the gate of
// course-detail, course-settings and course-documents, which already return all of this and more).
import { createHash } from 'crypto';
import { prisma } from './prisma';
import { describePolicy, policyFrom, LATE_FEE_TIMINGS } from './cancel-policy';
import { facilityLines } from './facilities';
import { agreementStatus } from './agreement-gate';
import { isBookableSchedule, counterSetupPages, SETUP_FACTS_SELECT } from './course-golive';
import { counterModeOn } from './counter-mode';
import { todayIn, US_TIMEZONES } from './course-time';
import { defaultBookingOpensAt, formatOpensAt } from './booking-open';
import { bookingLookOf, BOOKING_ACCENT_LABELS } from './booking-look';
import { goLiveEmail, FEE_SENTENCES } from './email-staff';
import { emailSite } from './email-layout';
import { ADMIN_EMAIL } from './contact';
import { isStripeFullyActive } from './stripe-return';
import { readCountersAnswers, runsLine, floatLine, closeOutLine, counterTabs, PAYMENTS_LABEL } from './setup-counters';
import { deviceLines } from './setup-devices';

export type AnswerTone = 'ok' | 'warn' | 'bad' | 'neutral';
/** One plain row. `word`: a status word at the row's end, in `tone`. `pre`: keep the line breaks. `href`: a file of
 *  ours (an upload) to open. `swatch`: a colour to show beside the value. */
export type AnswerRow = { k: string; v: string; tone?: AnswerTone; word?: string; pre?: boolean; href?: string; swatch?: string };
/** The card's keys: a step with no pages (agreements, paid, live) or a page (lib/setup-steps PageKey). */
export type AnswerKey = 'agreements' | 'basics' | 'rates' | 'cancel' | 'look' | 'extras' | 'paid' | 'counters' | 'tabs' | 'pins' | 'devices' | 'live';
export type SetupAnswers = { courseId: string; sections: Record<AnswerKey, AnswerRow[]> };

const TZ = 'America/New_York';
const day = (d: Date | null | undefined) => (d ? d.toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' }) : '');
const usd = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const yesNo = (v: boolean | null | undefined) => (v === true ? 'Yes' : v === false ? 'No' : 'Not answered');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const NONE = 'Not provided';

/** "Every day", "Mon to Fri", "Sat, Sun". */
export function daysWord(daysOfWeek: number[]): string {
  const d = [...new Set(daysOfWeek.filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b);
  if (d.length === 0) return 'No days';
  if (d.length === 7) return 'Every day';
  const run = d.every((n, i) => i === 0 || n === d[i - 1] + 1);
  return run && d.length > 2 ? `${DAYS[d[0]]} to ${DAYS[d[d.length - 1]]}` : d.map(n => DAYS[n]).join(', ');
}
/** "07:30" → "7:30 AM". Anything else is returned as it is. */
export function clock12(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return hhmm;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}
/** Only a file our own upload route made (https, Vercel Blob): the one kind of address an admin page links. */
export function ourUpload(u: string | null | undefined): string | undefined {
  if (!u) return undefined;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && url.hostname.endsWith('.public.blob.vercel-storage.com') ? u : undefined;
  } catch { return undefined; }
}
const HEX = /^#[0-9a-fA-F]{6}$/;

/** What Stripe says about the course's account (the route reads it; never the id). null: couldn't be read. */
export type StripeFacts = { details_submitted?: boolean | null; charges_enabled?: boolean | null; payouts_enabled?: boolean | null; capabilities?: { card_payments?: string | null } | null } | null;

/** The Get paid rows: status only. Pure. */
export function stripeRows(c: { hasAccount: boolean; active: boolean }, acct: StripeFacts | undefined): AnswerRow[] {
  const rows: AnswerRow[] = [{ k: 'Stripe account', v: c.hasAccount ? 'Connected' : 'Not connected', word: c.hasAccount ? 'Connected' : 'Not connected', tone: c.hasAccount ? 'ok' : 'bad' }];
  if (c.hasAccount) {
    const flag = (k: string, v: boolean | null | undefined): AnswerRow => (acct ? { k, v: v ? 'Yes' : 'No', tone: v ? 'ok' : 'warn', word: v ? 'Yes' : 'Not yet' } : { k, v: 'Couldn’t be read from Stripe just now', tone: 'neutral' });
    rows.push(flag('Details submitted', acct?.details_submitted), flag('Charges enabled', acct?.charges_enabled), flag('Payouts enabled', acct?.payouts_enabled));
    if (acct && c.active !== isStripeFullyActive(acct)) rows.push({ k: 'Note', v: 'Stripe and our record disagree. Stripe’s next update will settle it.', tone: 'warn' });
  }
  rows.push({ k: 'Can take payments', v: c.active ? 'Yes. This is what Set live checks.' : 'No. Set live is refused until it can.', tone: c.active ? 'ok' : 'bad', word: c.active ? 'Ready' : 'Blocking' });
  return rows;
}

type PolicyCols = Parameters<typeof policyFrom>[0];
/** The Cancellations and no-shows rows: the policy the course saved, then the words golfers read. Pure. */
export function policyRows(c: PolicyCols): AnswerRow[] {
  const p = policyFrom(c);
  const per = (b: string) => (b === 'player' ? 'per player' : 'per booking');
  const said = describePolicy(p);
  const rows: AnswerRow[] = [
    { k: 'Free cancellation', v: p.lateCancellationFeeCents > 0 ? `Until ${p.cancellationHours} ${p.cancellationHours === 1 ? 'hour' : 'hours'} before the tee time` : 'Any time before the tee time' },
    { k: 'Late cancellation fee', v: p.lateCancellationFeeCents > 0 ? `${usd(p.lateCancellationFeeCents)} ${per(p.lateFeeBasis)}` : 'None' },
  ];
  if (p.lateCancellationFeeCents > 0) rows.push({ k: 'When it is charged', v: LATE_FEE_TIMINGS.find(t => t.key === p.lateFeeTiming)?.label ?? p.lateFeeTiming });
  rows.push(
    // The separate no-show fee setting only. What a no-show is actually charged (a kept hold too) is in the lines below.
    { k: 'Separate no-show fee', v: p.noShowFeeCents > 0 ? `${usd(p.noShowFeeCents)} ${per(p.noShowFeeBasis)}` : 'Not set' },
    { k: 'Automatic no-show', v: p.autoNoShowMinutes ? `${p.autoNoShowMinutes} minutes after the tee time` : 'Off' },
    { k: 'Check-in email', v: `${p.checkInWindowHours} ${p.checkInWindowHours === 1 ? 'hour' : 'hours'} before the round` },
    { k: 'Card at booking', v: said.cardAtBooking ? 'Yes' : 'No' },
    { k: 'What golfers read', v: said.lines.join('\n'), pre: true },
  );
  return rows;
}

const ANSWER_SELECT = {
  id: true, name: true, slug: true, type: true, address: true, city: true, state: true, zipCode: true, timezone: true, phone: true, proShopPhone: true,
  holes: true, par: true, yardage: true, amenities: true,
  hasDrivingRange: true, drivingRangeType: true, rangeBallsFree: true, hasPuttingGreen: true, hasShortGameArea: true, hasProShop: true, hasLessons: true,
  hasClubRental: true, clubRentalRateCents: true, hasPushCartRental: true, pushCartRateCents: true, hasCaddies: true, caddieType: true,
  caddieLooperRateCents: true, caddieForeRateCents: true, caddieNote: true, hasBagStorage: true, hasLockerRoom: true, hasGpsCarts: true,
  restaurantType: true, hasCartGirl: true, hasTournaments: true, tournamentFrequency: true, sellRangeOnline: true,
  walkingAllowed: true, cartRequired: true, minPlayers: true, maxPlayers: true, publicAdvanceDays: true, memberAdvanceDays: true,
  cancellationHours: true, lateCancellationFeeCents: true, lateFeeBasis: true, lateFeeTiming: true, noShowFeeCents: true, noShowFeeBasis: true,
  autoNoShowMinutes: true, checkInWindowHours: true,
  logoUrl: true, heroPhotoUrl: true, heroImageUrl: true, brandColor: true, bookingLook: true, bookingAccent: true, description: true, website: true, dresscode: true,
  hasMemberPricing: true, hasResidentPricing: true, residentCounty: true, residentState: true,
  stripeAccountId: true, stripeAccountActive: true, active: true, firstWentLiveAt: true, bookingOpensAt: true,
  setup: true,
  schedules: { orderBy: { startTime: 'asc' as const }, select: { tierName: true, daysOfWeek: true, startTime: true, endTime: true, intervalMinutes: true, holes: true, greenFeeWeekdayCents: true, greenFeeWeekendCents: true, memberRateWeekdayCents: true, memberRateWeekendCents: true, residentRateWeekdayCents: true, residentRateWeekendCents: true, cartFeeCents: true, cartFeeWeekendCents: true, active: true, productId: true, product: { select: { label: true, active: true } } } },
  teeSets: { orderBy: { sortOrder: 'asc' as const }, select: { name: true, yardage: true, rating: true, slope: true } },
  courseProducts: { orderBy: { sortOrder: 'asc' as const }, select: { label: true, holes: true, active: true } },
  membershipTiers: { where: { active: true }, orderBy: { createdAt: 'asc' as const }, select: { name: true, annualFeeCents: true, initiationFeeCents: true, joinOnline: true } },
  _count: { select: { photos: true } },
  // #802: the course's real devices (counter tablets, and the owner's own dashboard devices), never a typed list.
  operatorId: true,
  counterDevices: { where: { revokedAt: null, counter: { archivedAt: null } }, orderBy: { createdAt: 'asc' as const }, select: { name: true, installedAt: true, createdAt: true, lastUsedAt: true, expiresAt: true, revokedAt: true, counter: { select: { name: true } } } },
} as const;

const JOIN: Record<string, string> = { off: 'not sold online', instant: 'joins online', request: 'asks to join online' };
const WALK: Record<string, string> = { always: 'Walking allowed', weekdays: 'Walking on weekdays', never: 'Carts only' };

/** What the course entered, per step or page. null when the course doesn't exist. `stripeAccount`: how the route
 *  reads the account from Stripe (left out, the Get paid rows say only what our own record knows). */
export async function setupAnswers(courseId: string, opts: { stripeAccount?: (accountId: string) => Promise<StripeFacts> } = {}): Promise<SetupAnswers | null> {
  const c = await prisma.course.findUnique({ where: { id: courseId }, select: ANSWER_SELECT });
  if (!c) return null;
  const today = todayIn(c.timezone);
  const [agreements, signed, staff, events] = await Promise.all([
    agreementStatus(courseId),
    prisma.agreementAcceptance.findMany({ where: { courseId }, orderBy: { acceptedAt: 'desc' }, select: { document: true, version: true, signerName: true, signerTitle: true, acceptedAt: true, legacy: true } }),
    prisma.courseStaff.findMany({ where: { courseId, removedAt: null }, orderBy: { name: 'asc' }, select: { name: true, role: true, active: true } }),
    prisma.courseEvent.count({ where: { courseId, date: { gte: today } } }),
  ]);
  // COUNTER-ON (Cam 2026-12-11): with counter mode on, steps 4-6 are Done only when the real counters, PINs and
  // tablets are (lib/course-golive counterSetupPages, the rule Go live reads); the answer stamps meant "answered".
  const realCounters = counterModeOn()
    ? await prisma.course.findUnique({ where: { id: courseId }, select: { operatorId: true, counters: SETUP_FACTS_SELECT.counters, counterPeople: SETUP_FACTS_SELECT.counterPeople, staff: SETUP_FACTS_SELECT.staff } })
    : null;
  const pages = realCounters ? counterSetupPages(realCounters) : {
    countersDoneAt: c.setup?.countersDoneAt ?? null, tabsDoneAt: c.setup?.tabsDoneAt ?? null,
    pinsDoneAt: c.setup?.pinsDoneAt ?? null, devicesDoneAt: c.setup?.devicesDoneAt ?? null,
  };
  let acct: StripeFacts | undefined;
  if (c.stripeAccountId && opts.stripeAccount) { try { acct = await opts.stripeAccount(c.stripeAccountId); } catch { acct = null; } }

  const row = (k: string, v: string | null | undefined, extra: Partial<AnswerRow> = {}): AnswerRow => (v && v.trim() ? { k, v: v.trim(), ...extra } : { k, v: NONE, tone: 'warn', word: NONE });

  // ── Agreements: which version, when, by whom ──
  const agreementRows: AnswerRow[] = agreements.documents.map(d => {
    const a = signed.find(s => s.document === d.document && s.version === d.acceptedVersion);
    if (!d.signed) return { k: d.title, v: `Version ${d.version} is not signed`, tone: 'bad', word: 'Not signed' };
    const by = a && !a.legacy && a.signerName ? ` by ${a.signerName}${a.signerTitle ? `, ${a.signerTitle}` : ''}` : '';
    return { k: d.title, v: `Version ${d.acceptedVersion ?? d.version} · signed ${day(d.acceptedAt)}${by}${d.needsSigning ? ` · version ${d.version} still to sign` : ''}`, tone: d.needsSigning ? 'warn' : 'ok', word: d.needsSigning ? 'New version due' : 'Signed' };
  });
  if (agreementRows.length === 0) agreementRows.push({ k: 'Agreements', v: 'There is nothing to sign right now.' });

  // ── Course basics ──
  const place = [c.address.trim(), [c.city.trim(), [c.state.trim(), c.zipCode.trim()].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  const facilities = facilityLines(c);
  const basics: AnswerRow[] = [
    row('Name', c.name),
    c.address.trim() ? row('Address', place) : { k: 'Address', v: place ? `${place} (no street address)` : NONE, tone: 'warn', word: 'Incomplete' },
    row('Time zone', US_TIMEZONES.find(z => z.id === c.timezone)?.label ?? c.timezone),
    row('Phone', c.phone),
    ...(c.proShopPhone.trim() && c.proShopPhone.trim() !== c.phone.trim() ? [row('Pro shop phone', c.proShopPhone)] : []),
    { k: 'Holes', v: `${c.holes} holes · par ${c.par}${c.yardage > 0 ? ` · ${c.yardage.toLocaleString('en-US')} yards` : ''}` },
    { k: 'Tees', v: c.teeSets.length ? c.teeSets.map(t => `${t.name}${t.yardage > 0 ? ` ${t.yardage.toLocaleString('en-US')} yd` : ''}${t.rating > 0 && t.slope > 0 ? ` (${t.rating} / ${t.slope})` : ''}`).join('\n') : 'None added', pre: true },
    { k: 'Amenities', v: facilities.length ? facilities.join('\n') : 'None listed', pre: true },
    ...(c.hasDrivingRange ? [{ k: 'Range balls', v: c.rangeBallsFree ? 'Included' : c.sellRangeOnline ? 'Sold, and offered with online bookings' : 'Sold at the course' }] : []),
  ];

  // ── Rates and tee times ──
  const pair = (wd: number | null, we: number | null) => (wd === null && we === null ? '' : wd !== null && we !== null && wd !== we ? `${usd(wd)} weekdays, ${usd(we)} weekends` : usd((wd ?? we)!));
  const rates: AnswerRow[] = [];
  for (const s of c.schedules) {
    const name = s.product?.label ?? (s.tierName && s.tierName !== 'standard' ? s.tierName : 'Tee times');
    const bookable = isBookableSchedule(s);
    const prices = [
      `Green fee ${pair(s.greenFeeWeekdayCents, s.greenFeeWeekendCents)}`,
      s.cartFeeCents > 0 || (s.cartFeeWeekendCents ?? 0) > 0 ? `Cart ${pair(s.cartFeeCents, s.cartFeeWeekendCents ?? s.cartFeeCents)}` : '',
      pair(s.memberRateWeekdayCents, s.memberRateWeekendCents) && `Members ${pair(s.memberRateWeekdayCents, s.memberRateWeekendCents)}`,
      pair(s.residentRateWeekdayCents, s.residentRateWeekendCents) && `Residents ${pair(s.residentRateWeekdayCents, s.residentRateWeekendCents)}`,
    ].filter(Boolean);
    rates.push({
      k: name, pre: true,
      v: `${daysWord(s.daysOfWeek)} · ${clock12(s.startTime)} to ${clock12(s.endTime)} · every ${s.intervalMinutes} minutes · ${s.holes} holes\n${prices.join(' · ')}`,
      tone: bookable ? 'ok' : 'neutral', word: bookable ? 'Bookable' : s.active ? 'Not bookable' : 'Off',
    });
  }
  if (c.schedules.length === 0) rates.push({ k: 'Tee times', v: 'No schedule saved', tone: 'bad', word: 'Missing' });
  if (c.courseProducts.length) rates.push({ k: 'Rounds sold', v: c.courseProducts.map(p => `${p.label} (${p.holes} holes${p.active ? '' : ', off'})`).join('\n'), pre: true });
  rates.push(
    { k: 'Booking window', v: `${c.publicAdvanceDays} days ahead${c.hasMemberPricing ? ` · members ${c.memberAdvanceDays}` : ''}` },
    { k: 'Group size', v: c.minPlayers === c.maxPlayers ? `${c.maxPlayers} players` : `${c.minPlayers} to ${c.maxPlayers} players` },
    { k: 'Walking', v: c.cartRequired ? 'Carts only' : WALK[c.walkingAllowed] ?? c.walkingAllowed },
  );

  // ── Logo and photos ──
  const { look: pageLook, accent } = bookingLookOf(c);
  const banner = c.heroPhotoUrl || c.heroImageUrl;
  const file = (k: string, u: string): AnswerRow => (u.trim() ? { k, v: 'Added', href: ourUpload(u) } : { k, v: 'Not added', tone: 'neutral' });
  const look: AnswerRow[] = [
    file('Logo', c.logoUrl),
    { k: 'Booking page look', v: pageLook === 'dark' ? 'Dark' : 'Light' },
    accent ? { k: 'Colour', v: BOOKING_ACCENT_LABELS[accent] } : { k: 'Colour', v: `Their own colour ${c.brandColor}`, ...(HEX.test(c.brandColor) ? { swatch: c.brandColor } : {}) },
    file('Banner photo', banner),
    { k: 'Photos', v: c._count.photos === 0 ? 'None' : `${c._count.photos}` },
    c.description.trim() ? { k: 'Description', v: c.description.trim(), pre: true } : { k: 'Description', v: 'Not written', tone: 'neutral' },
    c.website.trim() ? { k: 'Website', v: c.website.trim() } : { k: 'Website', v: 'None', tone: 'neutral' },
    { k: 'Dress code', v: c.dresscode.filter(d => d.trim()).length ? c.dresscode.filter(d => d.trim()).join('\n') : 'None listed', pre: true },
  ];

  // ── Memberships and events ──
  const extras: AnswerRow[] = [
    { k: 'Sells memberships', v: yesNo(c.setup?.hasMemberships) },
    ...(c.membershipTiers.length ? [{ k: 'Memberships', pre: true, v: c.membershipTiers.map(t => `${t.name}${t.annualFeeCents > 0 ? ` · ${usd(t.annualFeeCents)} a year` : ''}${t.initiationFeeCents > 0 ? ` · ${usd(t.initiationFeeCents)} to join` : ''} · ${JOIN[t.joinOnline] ?? t.joinOnline}`).join('\n') }] : []),
    { k: 'Member prices', v: c.hasMemberPricing ? 'Yes' : 'No' },
    { k: 'Resident prices', v: c.hasResidentPricing ? `Yes${[c.residentCounty, c.residentState].filter(x => x.trim()).length ? ` · ${[c.residentCounty, c.residentState].filter(x => x.trim()).join(', ')}` : ''}` : 'No' },
    { k: 'Runs events', v: yesNo(c.setup?.runsEvents) },
    ...(events > 0 ? [{ k: 'Events ahead', v: `${events} on the calendar` }] : []),
  ];

  // ── Counters, managers, devices: what the setup keeps for them today is whether each page was finished ──
  const stamp = (k: string, at: Date | null | undefined): AnswerRow => (at ? { k, v: `Finished ${day(at)}`, tone: 'ok', word: 'Done' } : { k, v: 'Not finished', tone: 'neutral' });
  const people = staff.filter(s => s.active);
  const counters = readCountersAnswers(c.setup?.countersAnswers);
  // The owner's own devices only, filtered before the 20 are taken (a staff device never crowds one out).
  const ownDevices = c.operatorId ? await prisma.operatorDevice.findMany({ where: { courseId, revokedAt: null, operatorId: c.operatorId }, orderBy: { lastSeenAt: 'desc' }, take: 20, select: { name: true, browser: true, installedAt: true } }) : [];
  const devices = deviceLines({ counterDevices: c.counterDevices, ownDevices });

  return {
    courseId,
    sections: {
      agreements: agreementRows,
      basics,
      rates,
      cancel: policyRows(c),
      look,
      extras,
      paid: stripeRows({ hasAccount: !!c.stripeAccountId, active: c.stripeAccountActive }, acct),
      // Steps 4 to 6 (SETUP-COUNTERS-FORMS): what they answered, read and worded by lib/setup-counters alone.
      counters: [
        stamp('Your counters', pages.countersDoneAt),
        ...(counters ? [
          { k: 'What they run', v: runsLine(counters) },
          ...(counters.payments ? [{ k: 'Takes', v: PAYMENTS_LABEL[counters.payments] }] : []),
          ...(floatLine(counters) ? [{ k: 'Left overnight', v: floatLine(counters) }] : []),
          ...(closeOutLine(counters) ? [{ k: 'At close', v: closeOutLine(counters) }] : []),
        ] : [{ k: 'Their answers', v: 'Not answered yet' }]),
      ],
      tabs: [
        stamp('What each counter shows', pages.tabsDoneAt),
        ...(counters ? counterTabs(counters, { hasMemberships: c.setup?.hasMemberships ?? null, runsEvents: c.setup?.runsEvents ?? null }).map(t => ({ k: t.counter, v: t.tabs.join(' · ') })) : []),
      ],
      pins: [
        stamp('Managers and counter PINs', pages.pinsDoneAt),
        ...(c.setup?.pinsJustMe ? [{ k: 'Their answer', v: 'Just the owner for now' }] : []),
        { k: 'Team logins', pre: true, v: people.length ? people.map(s => `${s.name} · ${s.role}`).join('\n') : 'None added' },
      ],
      devices: [
        stamp('Set up your devices', pages.devicesDoneAt),
        { k: 'Devices', pre: true, v: devices.length ? devices.join('\n') : 'None set up yet' },
      ],
      live: [
        { k: 'Asked to go live', v: c.setup?.readyAt ? day(c.setup.readyAt) : c.active ? 'Answered' : 'Not yet' },
        { k: 'First went live', v: c.firstWentLiveAt ? day(c.firstWentLiveAt) : 'Never' },
        ...(c.active && c.bookingOpensAt ? [{ k: 'Booking page opens', v: formatOpensAt(c.bookingOpensAt, c.timezone) }] : []),
        { k: 'Booking page', v: `${emailSite().replace(/^https?:\/\//, '')}/courses/${c.slug}` },
      ],
    },
  };
}

// ── The go-live email: one rule, used by the send and by the preview ──

export type GoLiveEmailArgs = { operatorName: string; operatorEmail: string; courseName: string; courseSlug: string; tour: boolean; opensAt: Date | null; timezone: string };
export type GoLiveEmailPlan = {
  /** One goes only the first time (welcomeEmailSentAt unset) and only to a course with an owner login. */
  due: boolean;
  whyNot: 'welcomed' | 'no_owner' | null;
  /** What sendCourseLiveOrientationEmail is called with; null when none is due. */
  send: GoLiveEmailArgs | null;
  /** OPENS-LATER: when the booking page opens to golfers, as chosen in the review (what the email says and Set live writes). */
  opensAt: Date | null;
};

/** Which go-live email Set live sends for this course, if any. Emails redo (kept from the retired mark_live): an
 *  owner who already had dashboard access gets the short go-live email, without the dashboard map. */
export async function goLiveEmailPlan(courseId: string, course: { name: string; slug: string; timezone: string; welcomeEmailSentAt: Date | null; operator: { name: string; email: string } | null }, opensAt: Date | null): Promise<GoLiveEmailPlan> {
  if (course.welcomeEmailSentAt) return { due: false, whyNot: 'welcomed', send: null, opensAt };
  if (!course.operator) return { due: false, whyNot: 'no_owner', send: null, opensAt };
  const hasDashboardAccess = (await prisma.inquiryStatusEvent.count({ where: { inquiry: { builtCourseId: courseId }, actorName: { startsWith: 'Dashboard access sent' } } })) > 0;
  return {
    due: true, whyNot: null,
    send: { operatorName: course.operator.name, operatorEmail: course.operator.email, courseName: course.name, courseSlug: course.slug, tour: !hasDashboardAccess, opensAt, timezone: course.timezone },
    opensAt,
  };
}

/** What the admin reviewed: when the booking page opens (OPENS-LATER, an ISO instant), and of the email which version
 *  (null: none is due), to whom, and a hash of the exact subject and text the builder made (which say the open date). The Set live request must carry it back; the route builds the email again and refuses
 *  on any difference (a renamed course, a changed address or slug, dashboard access sent meanwhile, already live). */
/** How far behind the clock a chosen opening time may be: the review stays open a while. */
export const OPENS_GRACE_MS = 10 * 60_000;
export type GoLiveReviewed = { version: 'tour' | 'short' | null; to: string | null; hash: string | null; opensAt: string | null };
/** The email a plan sends, from the one builder, with what a review of it carries. */
export function goLiveBuilt(plan: GoLiveEmailPlan): { email: ReturnType<typeof goLiveEmail> | null; reviewed: GoLiveReviewed } {
  const opensAt = plan.opensAt ? plan.opensAt.toISOString() : null;
  if (!plan.send) return { email: null, reviewed: { version: null, to: null, hash: null, opensAt } };
  const email = goLiveEmail(plan.send);
  const hash = createHash('sha256').update(`${email.subject}\n${email.text}`, 'utf8').digest('hex');
  return { email, reviewed: { version: plan.send.tour ? 'tour' : 'short', to: plan.send.operatorEmail, hash, opensAt } };
}
/** Read `reviewed` off a request body; null when it is missing or not in the shape above. */
export function readReviewed(v: unknown): GoLiveReviewed | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const none = r.version === null && r.to === null && r.hash === null;
  const some = (r.version === 'tour' || r.version === 'short') && typeof r.to === 'string' && typeof r.hash === 'string' && /^[0-9a-f]{64}$/.test(r.hash);
  const opens = r.opensAt === null || (typeof r.opensAt === 'string' && parseOpensAt(r.opensAt) !== null);
  return (none || some) && opens ? { version: r.version as GoLiveReviewed['version'], to: r.to as string | null, hash: r.hash as string | null, opensAt: r.opensAt as string | null } : null;
}
export const sameReviewed = (a: GoLiveReviewed, b: GoLiveReviewed) => a.version === b.version && a.to === b.to && a.hash === b.hash && a.opensAt === b.opensAt;
/** An ISO instant (what the picker sends) as a Date; null when it is not one. */
export function parseOpensAt(v: unknown): Date | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/.test(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
const PLAN_SELECT = { name: true, slug: true, timezone: true, welcomeEmailSentAt: true, operator: { select: { name: true, email: true } } } as const;
/** The plan for the course as it is now (null: no such course). */
export async function goLivePlanNow(courseId: string, opensAt: Date | null): Promise<GoLiveEmailPlan | null> {
  const c = await prisma.course.findUnique({ where: { id: courseId }, select: PLAN_SELECT });
  return c ? goLiveEmailPlan(courseId, c, opensAt) : null;
}
export const OPENS_REQUIRED_ERROR = 'Choose when the booking page opens. Nothing was set live.';
export const OPENS_PAST_ERROR = 'The booking page can’t open in the past. Choose a later time. Nothing was set live.';
export const REVIEW_REQUIRED_ERROR = 'Review the go-live email first. Nothing was set live.';
export const REVIEW_CHANGED_ERROR = 'The go-live email changed since you reviewed it. Nothing was set live. Review it again.';

export type GoLivePreview = {
  courseId: string;
  /** OPENS-LATER: the time the booking page opens in this review (the picker's value, or the default), the default,
   *  the earliest the picker allows (now), the course's zone, and the words the email and the review use for it. */
  opens: { at: string; default: string; earliest: string; timezone: string; text: string };
  email: {
    due: boolean; whyNot: 'welcomed' | 'no_owner' | null;
    /** 'tour': with the map of the dashboard; 'short': they already had dashboard access. */
    version: 'tour' | 'short' | null;
    from: string; to: string | null; toName: string | null;
    subject: string | null; text: string | null; html: string | null;
    /** Sent back with Set live, so the email that goes is the one shown here. */
    reviewed: GoLiveReviewed;
  };
  live: {
    /** Where golfers book once it is live. */
    bookingUrl: string;
    /** When golfers can: "Thursday, Dec 10 at 9:00 AM" in the course's zone. */
    opensText: string;
    /** The first day with a tee time golfers can book, "Tue, Dec 8, 2026"; null when there is none yet. */
    firstBookable: string | null;
    firstBookableNote: string;
    /** describePolicy(): the words golfers read. */
    policy: { headline: string; lines: string[] };
    fees: AnswerRow[];
  };
};

/** What Set live will do, read before it is pressed. null when the course doesn't exist. Reads only. */
export async function goLivePreview(courseId: string, now: Date = new Date(), chosen: Date | null = null): Promise<GoLivePreview | null> {
  const c = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      name: true, slug: true, timezone: true, welcomeEmailSentAt: true, publicAdvanceDays: true,
      cancellationHours: true, lateCancellationFeeCents: true, lateFeeBasis: true, lateFeeTiming: true, noShowFeeCents: true, noShowFeeBasis: true,
      autoNoShowMinutes: true, checkInWindowHours: true,
      operator: { select: { name: true, email: true } },
      schedules: { select: { active: true, daysOfWeek: true, startTime: true, endTime: true, intervalMinutes: true, greenFeeWeekdayCents: true, greenFeeWeekendCents: true, cartFeeCents: true, cartFeeWeekendCents: true, productId: true, product: { select: { active: true } } } },
    },
  });
  if (!c) return null;
  const dflt = defaultBookingOpensAt(now, c.timezone);
  // The picker's choice, when it is a real time not behind the clock; else the default.
  const at = chosen && chosen.getTime() >= now.getTime() - OPENS_GRACE_MS ? chosen : dflt;
  const plan = await goLiveEmailPlan(courseId, c, at);
  const { email: built, reviewed } = goLiveBuilt(plan);

  const today = todayIn(c.timezone, now);
  const first = await prisma.teeTime.findFirst({
    where: { courseId, date: { gte: today }, status: 'available', staffOnly: false, playersAvailable: { gt: 0 } },
    orderBy: [{ date: 'asc' }, { time: 'asc' }], select: { date: true },
  });
  const firstBookable = first ? new Date(`${first.date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : null;

  const p = policyFrom(c);
  const said = describePolicy(p);
  const bookable = c.schedules.filter(isBookableSchedule);
  const green = bookable.flatMap(s => [s.greenFeeWeekdayCents, s.greenFeeWeekendCents]).filter(n => n > 0);
  const carts = bookable.flatMap(s => [s.cartFeeCents, s.cartFeeWeekendCents ?? 0]).filter(n => n > 0);
  const range = (ns: number[]) => (Math.min(...ns) === Math.max(...ns) ? usd(ns[0]) : `${usd(Math.min(...ns))} to ${usd(Math.max(...ns))}`);
  // Late-cancellation and no-show charges are NOT restated here: describePolicy()'s lines above are the one wording
  // of them (a hand-written "No-show: no fee" was wrong for a hold kept on a no-show; final review 2026-12-07).
  const fees: AnswerRow[] = [
    green.length ? { k: 'Green fees', v: `${range(green)}, kept in full by the course` } : { k: 'Green fees', v: 'No price golfers can book at yet', tone: 'bad' },
    ...(carts.length ? [{ k: 'Cart', v: range(carts) }] : []),
    { k: 'GreenReserve', v: FEE_SENTENCES },
  ];

  return {
    courseId,
    opens: { at: at.toISOString(), default: dflt.toISOString(), earliest: now.toISOString(), timezone: c.timezone, text: formatOpensAt(at, c.timezone) },
    email: {
      due: plan.due, whyNot: plan.whyNot, version: plan.send ? (plan.send.tour ? 'tour' : 'short') : null,
      from: ADMIN_EMAIL, to: c.operator?.email ?? null, toName: c.operator?.name ?? null,
      subject: built?.subject ?? null, text: built?.text ?? null, html: built?.html ?? null,
      reviewed,
    },
    live: {
      bookingUrl: `${emailSite()}/courses/${c.slug}`,
      opensText: formatOpensAt(at, c.timezone),
      firstBookable,
      firstBookableNote: firstBookable ? `Golfers can book ${c.publicAdvanceDays} days ahead.` : 'No open tee time is on the sheet from today on. Check Rates and tee times before setting it live.',
      policy: { headline: said.headline, lines: said.lines },
      fees,
    },
  };
}

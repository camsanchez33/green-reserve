// Retire the old inquiry layout (RETIRE-OLD-INQUIRY, Cam 2026-12-06: "Retire it"). A course from the old setup-sheet
// era opens the same one page as every other course (admin/inquiries/[id]/CoursePath); what its owner wrote on the old
// setup sheet (CourseInquiry.detailsJson) and on the interest form's needs (needsJson) is shown there read-only, as
// plain rows. This is the one place that turns those blobs into rows. Pure: no database, safe on server and client.
//
// The rows are the old record's Sheet tab and "What they told us", field for field, with the same words and the same
// rules: a field marked "amber" there shows "Not provided" when empty, any other empty field is left out. Photos and
// scorecards are shown only when our own upload route made them (FB-1 review: the sheet's PATCH stores whatever it is
// sent, so an outside URL must never be loaded or linked from an admin page). `full` (support and up, the one page's
// contact rule): without it, the sheet's contact details (the lesson pro's name and phone, the club-rental and event
// contacts) and its free-text Additional notes are left out.

export type SheetRow = { k: string; v: string; missing?: boolean };
export type SheetSection = { title: string; rows: SheetRow[] };
export type SheetCheck = { label: string; state: 'present' | 'thin' | 'missing' };
export type SheetAnswers = {
  /** none: no sheet came back; empty: it came back with nothing in it; in: answers below. */
  state: 'none' | 'empty' | 'in';
  sections: SheetSection[];
  photos: string[];
  scorecards: string[];
  /** The old "Ready to build" checklist: what a course needs from the sheet. */
  checks: SheetCheck[];
};

const WALKING: Record<string, string> = { yes: 'Always allowed', weekdays: 'Weekdays only', no: 'Cart required' };
const NINE_WHICH: Record<string, string> = { front: 'Front nine only', back: 'Back nine only', both: 'Either nine' };
const LAYOUT27: Record<string, string> = { three_9s: 'Three separate 9s', '18_plus_9': 'One 18 + one separate 9' };
const LAYOUT36: Record<string, string> = { two_18s: 'Two 18-hole courses', other: 'Other / non-standard' };
const PASS_TYPE: Record<string, string> = {
  membership: 'Membership', season_pass: 'Season pass', resident_card: 'Resident card',
  resident_rate: 'Resident rate (no card)', punch_card: 'Punch card',
};
const YES_NO: Record<string, string> = { yes: 'Yes', no: 'No', true: 'Yes', false: 'No' };
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Must match the <option value=...> set in for-courses/details exactly (the old record's own note).
const RESTAURANT: Record<string, string> = { full: 'Full restaurant', bar: 'Bar only', snack_bar: 'Snack bar', beverage_cart: 'Beverage cart only' };

/** "$45", "$12.50", or '' for nothing or zero (the old record's fmtMoney). */
export function sheetMoney(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  const s = String(v).trim();
  if (s.startsWith('$')) return s;
  const n = parseFloat(s);
  if (isNaN(n) || n === 0) return '';
  return '$' + (n % 1 === 0 ? n.toFixed(0) : n.toFixed(2));
}

/** Only images our own upload route produced (https, Vercel Blob, under /inquiries/). */
export function fromOurUploads(u: unknown): u is string {
  if (typeof u !== 'string') return false;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && url.hostname.endsWith('.public.blob.vercel-storage.com') && url.pathname.startsWith('/inquiries/');
  } catch { return false; }
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

function parse(json: string | null | undefined): Record<string, unknown> | null {
  if (!json) return null;
  try { const o = JSON.parse(json); return o && typeof o === 'object' && !Array.isArray(o) ? o as Record<string, unknown> : null; } catch { return null; }
}

function facilities(f: Record<string, unknown>, full: boolean): string[] {
  const out: string[] = [];
  const with_ = (label: string, detail: string) => out.push(detail ? `${label} (${detail})` : label);
  if (f.range) {
    let detail = f.rangeTeeType === 'grass' ? 'Grass tees' : 'Mats';
    if (Array.isArray(f.rangeBuckets)) {
      const buckets = (f.rangeBuckets as { label?: string; price?: string; balls?: string }[])
        .filter(b => b && (b.price || b.balls))
        .map(b => `${b.label || '?'}: $${b.price}/${b.balls} balls`).join(', ');
      if (buckets) detail += ` · ${buckets}`;
    }
    with_('Driving range', detail);
  }
  if (f.puttingGreen) out.push('Putting green');
  if (f.chippingArea) out.push('Chipping / short-game area');
  if (f.proShop) out.push('Pro shop');
  if (f.lessons) with_('Lessons', full ? [str(f.lessonsProName), str(f.lessonsProPhone)].filter(Boolean).join(' · ') : '');
  if (f.clubRental) with_('Club rental', full ? str(f.clubRentalContact) : '');
  if (f.cartRental) with_('Cart rental', f.cartRentalCost ? `$${str(f.cartRentalCost)}` : '');
  if (f.bagStorage) out.push('Bag storage');
  if (f.gpsCarts) out.push('GPS carts');
  if (f.eventSpace) with_('Event / banquet space', full ? str(f.eventSpaceContact) : '');
  if (f.lockerRooms) out.push('Locker rooms');
  if (f.tournaments) with_('Hosts tournaments & outings', str(f.tournamentsFrequency));
  const rt = str(f.restaurantType);
  if (rt && rt !== 'none') out.push(RESTAURANT[rt] || rt);
  return out;
}

/** The setup sheet as read-only rows, section by section, in the old record's order. */
export function sheetAnswers(detailsJson: string | null | undefined, o: { courseType: string; full: boolean }): SheetAnswers {
  const none: SheetAnswers = { state: 'none', sections: [], photos: [], scorecards: [], checks: [] };
  if (!detailsJson) return none;
  const sd = parse(detailsJson);
  if (!sd || Object.keys(sd).length === 0) return { ...none, state: 'empty' };

  const sections: SheetSection[] = [];
  let rows: SheetRow[] = [];
  const open = (title: string) => { rows = []; sections.push({ title, rows }); };
  /** `amber`: shown as "Not provided" when empty (the old record's amber fields); otherwise left out when empty. */
  const f = (k: string, v: string | null | undefined, amber = false) => {
    const val = (v ?? '').trim();
    if (val) rows.push({ k, v: val });
    else if (amber) rows.push({ k, v: 'Not provided', missing: true });
  };
  const yn = (v: unknown) => YES_NO[str(v)] || '';
  const holes = parseInt(str(sd.holes) || '18', 10);
  const layout27 = str(sd.layout27);
  const layout36 = str(sd.layout36);

  open('Course basics');
  f('Holes', sd.holes ? `${str(sd.holes)}-hole course` : '', true);
  f('Par', sd.par ? `Par ${str(sd.par)}` : '');
  f('Season opens', str(sd.seasonOpen));
  f('Season closes', str(sd.seasonClose));

  if (holes === 9) {
    open('Playability');
    f('Replay for 18?', yn(sd.nineReplay), true);
    f('18-hole replay rate', sheetMoney(sd.nineReplayFee));
  } else if (holes === 18) {
    open('Playability');
    f('Can golfers book 9 holes?', yn(sd.nineHoleSupport), true);
    if (str(sd.nineHoleSupport) === 'yes') {
      f('Which nines can be booked', NINE_WHICH[str(sd.nineHoleWhich)] || '', true);
      f('9-hole green fee', sheetMoney(sd.nineHoleFee));
      f('9-hole par', str(sd.nineHolePar));
    }
  } else if (holes === 27) {
    open('Playability');
    f('27-hole layout', LAYOUT27[layout27] || '', true);
    if (layout27 === 'three_9s') {
      const names = Array.isArray(sd.nine27Names) ? (sd.nine27Names as unknown[]).map(str) : [];
      f('Nine names', names.every(n => !n) ? '' : names.map((n, i) => n || `Nine ${i + 1}`).join(', '), true);
      const combos = Array.isArray(sd.nine27CombosEnabled) ? (sd.nine27CombosEnabled as unknown[]).map(str).filter(Boolean) : [];
      const notes = (sd.nine27ComboNotes && typeof sd.nine27ComboNotes === 'object' ? sd.nine27ComboNotes : {}) as Record<string, unknown>;
      if (combos.length) f('18-hole combos offered', combos.map(k => k.replace('+', ' + ') + (str(notes[k]) ? ` (${str(notes[k])})` : '')).join(', '));
      else f('18-hole combos', str(sd.nine27Combos));
      const pars = sd.nine27ParsPerNine && typeof sd.nine27ParsPerNine === 'object' ? Object.entries(sd.nine27ParsPerNine as Record<string, unknown>) : [];
      if (pars.length) f('Par per nine', pars.map(([n, p]) => `${n}: ${str(p)}`).join(', '));
      f('Each nine bookable alone?', yn(sd.nine27BookableAlone));
    }
    if (layout27 === '18_plus_9') {
      f('Can golfers book 9 on the 18?', yn(sd.nineHoleSupport));
      if (str(sd.nineHoleSupport) === 'yes') f('Which nines', NINE_WHICH[str(sd.nineHoleWhich)] || '');
      f('Separate 9 — name', str(sd.separate9Name), true);
      f('Separate 9 — par', str(sd.separate9Par));
      f('Separate 9 bookable alone?', yn(sd.separate9Bookable));
      f('Separate 9 green fee', sheetMoney(sd.separate9Fee));
    }
  } else if (holes === 36) {
    open('Playability');
    f('36-hole layout', LAYOUT36[layout36] || '', true);
    const names = Array.isArray(sd.course36Names) ? (sd.course36Names as unknown[]).map(str) : [];
    if (names.length) f('Course names', names.every(n => !n) ? '' : names.map((n, i) => n || `Course ${i + 1}`).join(', '), true);
    f('Layout notes', str(sd.course36LayoutDesc));
  }

  const tees = Array.isArray(sd.teeSets) ? (sd.teeSets as Record<string, unknown>[]).filter(t => t && t.name) : [];
  if (tees.length) {
    open('Tee sets');
    for (const t of tees) {
      const rating = t.rating && t.slope ? `${str(t.rating)} / ${str(t.slope)}` : str(t.rating) || str(t.slope);
      f(str(t.name), [str(t.color), str(t.designation), t.yardage ? `${str(t.yardage)} yards` : '', t.par ? `par ${str(t.par)}` : '', rating ? `rating / slope ${rating}` : ''].filter(Boolean).join(' · ') || '—');
    }
  }

  open('Tee sheet schedule');
  f('First tee time', str(sd.firstTeeTime), true);
  f('Last tee time', str(sd.lastTeeTime), true);
  f('Interval', sd.intervalMinutes ? `${str(sd.intervalMinutes)} min` : '');
  const days = Array.isArray(sd.daysOpen) ? (sd.daysOpen as unknown[]).filter((n): n is number => typeof n === 'number' && n >= 0 && n <= 6) : [];
  f('Days open', days.length ? days.map(n => DAYS[n]).join(', ') : 'Every day');
  f('Walking policy', WALKING[str(sd.walkingAllowed)] || '', true);

  open('Green fees');
  f('Weekday green fee', sheetMoney(sd.greenFeeWeekday), true);
  f('Weekend green fee', sheetMoney(sd.greenFeeWeekend), true);
  f('Twilight rate', sheetMoney(sd.twilightFee));
  f('Cart fee', sheetMoney(sd.cartFee));
  if (holes === 9 && str(sd.nineReplay) === 'yes') f('18-hole replay rate', sheetMoney(sd.nineReplayFee));
  if (holes === 18 && str(sd.nineHoleSupport) === 'yes') f('9-hole green fee', sheetMoney(sd.nineHoleFee));

  if (o.courseType === 'private' && (sd.memberAdvanceDays || sd.publicGreenFee || sd.memberRate || sd.outingsVolume)) {
    open('Member and public access');
    f('Member advance booking', sd.memberAdvanceDays ? `${str(sd.memberAdvanceDays)} days` : '');
    f('Protected tee times', str(sd.protectedTimes));
    f('Non-member green fee', sheetMoney(sd.publicGreenFee));
    f('Public booking window', str(sd.publicWindow));
    f('Member rate', sheetMoney(sd.memberRate));
    f('Outings frequency', str(sd.outingsVolume));
  }

  const passes = Array.isArray(sd.passes) ? (sd.passes as Record<string, unknown>[]).filter(p => p && (p.name || p.type)) : [];
  if (passes.length) {
    open('Memberships and passes');
    for (const p of passes) {
      const resident = p.type === 'resident_card' || p.type === 'resident_rate';
      const bits = [
        p.fee ? `Fee ${sheetMoney(p.fee)}${p.feePeriod ? ` / ${str(p.feePeriod)}` : ''}` : '',
        p.includes ? `Includes ${str(p.includes)}` : '',
        p.perRound === 'yes' && p.perRoundFee ? `Per round ${sheetMoney(p.perRoundFee)}` : '',
        resident && p.residentWho ? `Who qualifies: ${str(p.residentWho)}` : '',
        resident && p.residentVerifType ? `Verification: ${str(p.residentVerifType)}` : '',
        resident && p.residentCardCost ? `Card cost ${sheetMoney(p.residentCardCost)}` : '',
        p.type === 'resident_rate' && p.residentWeekday ? `Weekday ${sheetMoney(p.residentWeekday)}` : '',
        p.type === 'resident_rate' && p.residentWeekend ? `Weekend ${sheetMoney(p.residentWeekend)}` : '',
        p.type === 'resident_rate' && p.residentTwilight ? `Twilight ${sheetMoney(p.residentTwilight)}` : '',
      ].filter(Boolean);
      f(`${PASS_TYPE[str(p.type)] || str(p.type) || 'Pass'}: ${str(p.name) || 'Unnamed'}`, bits.join(' · ') || '—');
    }
  }

  open('Cancellation policy');
  f('Charges for late cancel / no-show?', yn(sd.cancellationPolicy), true);
  if (str(sd.cancellationPolicy) === 'yes') {
    f('Cancellation window', sd.cancellationHours ? `${str(sd.cancellationHours)} hours` : '', true);
    f('Late cancel fee', sheetMoney(sd.lateFee), true);
  }
  if (str(sd.cancellationPolicy) === 'no') f('Note', 'No cancellation policy: golfers pay at the course (no card required at booking).');

  const fv2 = sd.facilitiesV2 && typeof sd.facilitiesV2 === 'object' ? sd.facilitiesV2 as Record<string, unknown> : null;
  if (fv2 && Object.keys(fv2).length) {
    open('Facilities');
    const items = facilities(fv2, o.full);
    f('Has', items.length ? items.join(', ') : 'None selected.');
  }

  open('About');
  f('Course description', str(sd.description), true);
  f('Website', str(sd.website));
  // Their own free text: support and up.
  if (o.full) f('Additional notes', str(sd.additionalNotes));

  const photos = Array.isArray(sd.photos) ? (sd.photos as unknown[]).filter(fromOurUploads) : [];
  const scorecards = Array.isArray(sd.scorecardPhotos) ? (sd.scorecardPhotos as unknown[]).filter(fromOurUploads) : [];
  const descLen = str(sd.description).length;
  const checks: SheetCheck[] = [
    { label: 'Weekday green fee', state: sheetMoney(sd.greenFeeWeekday) ? 'present' : 'missing' },
    { label: 'Weekend green fee', state: sheetMoney(sd.greenFeeWeekend) ? 'present' : 'missing' },
    { label: 'First tee time', state: sd.firstTeeTime ? 'present' : 'missing' },
    { label: 'Last tee time', state: sd.lastTeeTime ? 'present' : 'missing' },
    { label: 'Cancellation policy', state: sd.cancellationPolicy ? 'present' : 'missing' },
    { label: 'Course description', state: descLen === 0 ? 'missing' : descLen < 20 ? 'thin' : 'present' },
  ];
  return { state: 'in', sections: sections.filter(s => s.rows.length), photos, scorecards, checks };
}

// ── The interest form's answers that the one page's brief has no row for (the old record's "What they told us") ──

const NEEDS_LABEL: Record<string, string> = {
  residentRates: 'Resident rates', hasMemberships: 'Memberships / season passes',
  roundsPerMonth: 'Rounds per month', publicTeeTimes: 'Non-member tee times',
  memberCount: 'Member count', outsideOutings: 'Outside outings',
  memberBookingToday: 'Current booking method', chargesMembersPerRound: 'Charges per round',
  callPreference: 'Good times for the call',
};
const NEEDS_VALUE: Record<string, string> = {
  yes: 'Yes', no: 'No', yes_regularly: 'Yes, regularly', limited: 'Limited windows',
  no_members_only: 'No, members only', under_100: 'Under 100', '100_300': '100–300',
  '300_plus': '300+', under_500: 'Under 500', '500_1500': '500–1,500',
  '1500_3000': '1,500–3,000', '3000_plus': '3,000+',
  pro_shop_phone: 'Pro shop / phone', signup_sheet: 'Sign-up sheet',
  booking_software: 'Booking software', other: 'Other',
};

/** needsJson as rows. callPreference is an object ({ times, days }); everything older is a string. */
export function needsRows(needsJson: string | null | undefined): SheetRow[] {
  const o = parse(needsJson);
  if (!o) return [];
  return Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => {
    let val: string;
    if (v && typeof v === 'object') {
      const w = v as { times?: unknown; days?: unknown };
      const parts = [...(Array.isArray(w.times) ? w.times : []), ...(Array.isArray(w.days) ? w.days : [])].map(String);
      val = parts.length ? parts.join(', ') : '—';
    } else val = NEEDS_VALUE[String(v)] || String(v);
    return { k: NEEDS_LABEL[k] || k, v: val };
  });
}

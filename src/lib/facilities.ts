// Settings rework (Cam 2026-10-19: Facilities was "the worst thing I have ever seen"), then AMENITIES-2 (Cam
// 2026-12-07: "the amenities tab just needs to look better and be more structured"): what the course has, as a short
// structured form of what a golfer deciding where to play needs, grouped, each a yes/no or a short pick. One source
// for the owner's form (setup's Course basics and Settings → Your course, the same component), the booking page and
// the assistant. Reads the Course row's own columns; nothing here is charged. Client-safe.
//
// Storage: the existing columns (hasDrivingRange + drivingRangeType, hasPuttingGreen, hasShortGameArea,
// hasPushCartRental, hasProShop, hasClubRental, hasLessons, hasCaddies, hasLockerRoom, hasCartGirl) plus three
// nullable columns for food (hasRestaurant, hasBar, hasSnackBar; null = read from the older single restaurantType).
// The old free-form list (Course.amenities) is mapped on read ONLY for a course whose form was never saved
// (hasRestaurant null): a line that is the bare name of something in the form ("Driving range (grass tees)" → range:
// grass) counts as that answer, and what's left is the "Anything else" line. Nothing is rewritten until the owner
// saves the form (no backfill); after that the list is the owner's own line, word for word, never read as answers.
// Walking and riding carts are not asked here: they come from the course's prices on Schedule (CART-1), and the
// form and booking page show what Schedule says.

export type FacilityFields = {
  hasDrivingRange?: boolean; drivingRangeType?: string; rangeBallsFree?: boolean;
  hasPuttingGreen?: boolean; hasShortGameArea?: boolean;
  hasProShop?: boolean; proShopPhone?: string; hasLessons?: boolean;
  hasClubRental?: boolean; clubRentalRateCents?: number;
  hasPushCartRental?: boolean; pushCartRateCents?: number;
  hasCaddies?: boolean; caddieType?: string; caddieLooperRateCents?: number; caddieForeRateCents?: number; caddieNote?: string;
  hasBagStorage?: boolean; hasLockerRoom?: boolean; hasGpsCarts?: boolean;
  restaurantType?: string; hasCartGirl?: boolean;
  hasRestaurant?: boolean | null; hasBar?: boolean | null; hasSnackBar?: boolean | null;
  hasTournaments?: boolean; tournamentFrequency?: string;
  amenities?: string[];
};

/** The driving range: none, or what golfers hit from. 'yes' is a range whose surface was never said (older data);
 *  'toptracer' is an older choice. Both are offered in the form only to a course that has them. */
export type RangeKind = 'none' | 'grass' | 'mat' | 'both' | 'toptracer' | 'yes';
export const RANGE_CHOICES: { key: RangeKind; label: string }[] = [
  { key: 'none', label: 'None' }, { key: 'grass', label: 'Grass tees' }, { key: 'mat', label: 'Mats' }, { key: 'both', label: 'Grass and mats' },
];
export const RANGE_TYPES: Record<string, string> = { grass: 'grass tees', mat: 'mats', both: 'grass tees and mats', toptracer: 'Toptracer bays' };

/** The structured amenities. Every key but range and other is a plain yes/no. */
export type Amenities = {
  range: RangeKind; puttingGreen: boolean; chipping: boolean;
  pushCarts: boolean;
  restaurant: boolean; bar: boolean; snackBar: boolean; beverageCart: boolean;
  proShop: boolean; clubRental: boolean; lessons: boolean; caddies: boolean;
  lockerRoom: boolean;
  /** The one optional "Anything else" line. */
  other: string;
};
export type YesNoKey = Exclude<keyof Amenities, 'range' | 'other'>;

/** The form's groups, in order, with each yes/no's label. Range sits first under Practice; walking and riding carts
 *  (from Schedule) sit under Getting around. */
export const AMENITY_GROUPS: { title: string; items: { key: YesNoKey | 'range'; label: string }[] }[] = [
  { title: 'Practice', items: [{ key: 'range', label: 'Driving range' }, { key: 'puttingGreen', label: 'Putting green' }, { key: 'chipping', label: 'Chipping area' }] },
  { title: 'Getting around', items: [{ key: 'pushCarts', label: 'Push carts' }] },
  { title: 'Food and drink', items: [{ key: 'restaurant', label: 'Restaurant' }, { key: 'bar', label: 'Bar' }, { key: 'snackBar', label: 'Snack bar or halfway house' }, { key: 'beverageCart', label: 'Beverage cart' }] },
  { title: 'Shop and services', items: [{ key: 'proShop', label: 'Pro shop' }, { key: 'clubRental', label: 'Club rentals' }, { key: 'lessons', label: 'Lessons' }, { key: 'caddies', label: 'Caddies' }] },
  { title: 'Clubhouse', items: [{ key: 'lockerRoom', label: 'Locker rooms' }] },
];

const RANGE_KINDS: RangeKind[] = ['none', 'grass', 'mat', 'both', 'toptracer', 'yes'];
export const isRangeKind = (v: unknown): v is RangeKind => typeof v === 'string' && (RANGE_KINDS as string[]).includes(v);

/** The longest "Anything else" line the form takes, and the longest one stored line (the settings route's own cap). */
export const OTHER_MAX = 120;

// What an old free-form line may say and still count as an answer: the thing itself, in the words courses used.
// Order matters ("snack bar" before "bar", "practice green" before "range").
const LINE_WORDS: [RegExp, (o: Partial<Amenities>) => void][] = [
  [/\b(putting|practice) greens?\b|\bputting\b/g, o => { o.puttingGreen = true; }],
  [/\b(driving |practice )?range\b/g, o => { o.range = 'yes'; }],
  [/\bchipping( greens?| areas?)?\b|\bshort[- ]game( areas?)?\b/g, o => { o.chipping = true; }],
  [/\b(push|pull) ?carts?\b|\btrolleys?\b/g, o => { o.pushCarts = true; }],
  [/\b(beverage|drink) carts?\b|\bcart girl\b/g, o => { o.beverageCart = true; }],
  [/\bsnack bar\b|\bhalfway house\b|\bturn house\b|\bsnacks\b/g, o => { o.snackBar = true; }],
  [/\brestaurant\b|\bgrill\b|\bdining( room)?\b/g, o => { o.restaurant = true; }],
  [/\bbar\b|\bpub\b|\btavern\b|\blounge\b/g, o => { o.bar = true; }],
  [/\bpro ?shop\b|\bgolf shop\b/g, o => { o.proShop = true; }],
  [/\bclub rentals?\b|\brental clubs\b/g, o => { o.clubRental = true; }],
  [/\b(golf )?lessons?\b|\b(golf )?instruction\b|\bteaching pro\b|\bgolf school\b/g, o => { o.lessons = true; }],
  [/\bcadd(ies|ie|y)\b/g, o => { o.caddies = true; }],
  [/\blocker ?rooms?\b|\blockers\b/g, o => { o.lockerRoom = true; }],
];
/** Words that add nothing to a bare line ("Caddy service", "Full restaurant", "Push cart rentals"). */
const LINE_FILLER = /\b(and|with|the|a|an|on[- ]?site|available|services?|full|rentals?)\b/g;
const RANGE_SURFACE = /\b(grass|mats?|tees?|toptracer|bays?)\b/g;

/**
 * What one old free-form line says, or null. Only a line that is the bare phrase counts ("Driving range (grass
 * tees)", "Bar & Grill", "Caddy service"): a line that starts with "no", or says anything more than the thing itself
 * ("Range closed for the season", "Caddies by request on weekends"), is the course's own sentence and is left as
 * written. Used only for a course whose Amenities form has never been saved (amenitiesFrom).
 */
export function mapAmenityLine(line: string): Partial<Amenities> | null {
  const l = line.toLowerCase().trim();
  if (/^(no|not|none|without)\b/.test(l)) return null;
  const out: Partial<Amenities> = {};
  let rest = l;
  for (const [re, set] of LINE_WORDS) {
    const cut = rest.replace(re, ' ');
    if (cut !== rest) { set(out); rest = cut; }
  }
  if (out.range) {
    const grass = /\bgrass\b/.test(rest), mat = /\bmats?\b/.test(rest);
    out.range = grass && mat ? 'both' : grass ? 'grass' : mat ? 'mat' : /\btoptracer\b/.test(rest) ? 'toptracer' : 'yes';
    rest = rest.replace(RANGE_SURFACE, ' ');
  }
  if (rest.replace(LINE_FILLER, ' ').replace(/[^a-z0-9]+/g, '')) return null;
  return Object.keys(out).length ? out : null;
}

/**
 * The structured answers a course has. Once the form has been saved (hasRestaurant is no longer null; every save
 * writes it), the columns are the answers and the amenities list is the owner's own "Anything else" text, word for
 * word: "No caddies, range closed for the season" never switches anything on. Only a course whose form was never
 * saved has its old free-form lines read as answers (mapAmenityLine), the rest left as the line. Never cut on read.
 */
export function amenitiesFrom(f: FacilityFields): Amenities {
  const food = f.restaurantType ?? 'none';
  const range: RangeKind = !f.hasDrivingRange ? 'none' : isRangeKind(f.drivingRangeType) && f.drivingRangeType !== 'none' ? f.drivingRangeType : 'yes';
  const a: Amenities = {
    range,
    puttingGreen: !!f.hasPuttingGreen, chipping: !!f.hasShortGameArea, pushCarts: !!f.hasPushCartRental,
    restaurant: f.hasRestaurant ?? food === 'full', bar: f.hasBar ?? food === 'bar', snackBar: f.hasSnackBar ?? food === 'snack_bar',
    beverageCart: !!f.hasCartGirl || food === 'beverage_cart',
    proShop: !!f.hasProShop, clubRental: !!f.hasClubRental, lessons: !!f.hasLessons, caddies: !!f.hasCaddies,
    lockerRoom: !!f.hasLockerRoom,
    other: '',
  };
  const lines = (f.amenities ?? []).map(raw => String(raw).trim()).filter(Boolean);
  const neverSaved = f.hasRestaurant == null;
  const rest: string[] = [];
  for (const line of lines) {
    const m = neverSaved ? mapAmenityLine(line) : null;
    if (!m) { rest.push(line); continue; }
    for (const [k, v] of Object.entries(m) as [keyof Amenities, unknown][]) {
      if (k === 'range') { if (a.range === 'none' || (a.range === 'yes' && v !== 'yes')) a.range = v as RangeKind; }
      else if (v === true) (a as Record<string, unknown>)[k] = true;
    }
  }
  a.other = rest.join(', ');
  return a;
}

/** The "Anything else" text as stored lines. Up to OTHER_MAX it is one line; an older course's longer text (several
 *  old lines read together) is split back at its commas so no stored line passes the cap and nothing is lost: the
 *  lines joined with ", " are the text again. */
export function otherLines(other: string): string[] {
  const text = other.trim();
  if (!text) return [];
  if (text.length <= OTHER_MAX) return [text];
  const out: string[] = [];
  for (const piece of text.split(', ')) {
    const last = out[out.length - 1];
    if (last !== undefined && `${last}, ${piece}`.length <= OTHER_MAX) out[out.length - 1] = `${last}, ${piece}`;
    else out.push(piece);
  }
  return out;
}

/** The columns one saved form writes (the settings route's own fields). restaurantType is kept in step for older
 *  readers (the admin course page): the fullest food the course has. The free-form list becomes the "Anything else"
 *  text (otherLines). */
export function amenityPatch(a: Amenities): Record<string, unknown> {
  return {
    hasDrivingRange: a.range !== 'none', drivingRangeType: a.range === 'none' || a.range === 'yes' ? '' : a.range,
    hasPuttingGreen: a.puttingGreen, hasShortGameArea: a.chipping, hasPushCartRental: a.pushCarts,
    hasRestaurant: a.restaurant, hasBar: a.bar, hasSnackBar: a.snackBar, hasCartGirl: a.beverageCart,
    restaurantType: a.restaurant ? 'full' : a.bar ? 'bar' : a.snackBar ? 'snack_bar' : a.beverageCart ? 'beverage_cart' : 'none',
    hasProShop: a.proShop, hasClubRental: a.clubRental, hasLessons: a.lessons, hasCaddies: a.caddies,
    hasLockerRoom: a.lockerRoom,
    amenities: otherLines(a.other),
  };
}

/** How the course gets around, from its prices on Schedule (lib/walking walkingSummary; carts when a price has a cart
 *  fee or a time can't be walked). null = no prices yet. */
export type GettingAround = { walking: 'always' | 'some' | 'never'; carts: boolean } | null;
/** Getting around from the course's running price rows (null when it has none). */
export function gettingAround(rows: { walkingAllowed: boolean; walkingWeekend?: boolean | null; cartFeeCents?: number | null; cartFeeWeekendCents?: number | null }[]): GettingAround {
  if (!rows.length) return null;
  const flags = rows.flatMap(r => [r.walkingAllowed !== false, (r.walkingWeekend ?? r.walkingAllowed) !== false]);
  const walking = flags.every(Boolean) ? 'always' : flags.some(Boolean) ? 'some' : 'never';
  const carts = walking !== 'always' || rows.some(r => (r.cartFeeCents ?? 0) > 0 || (r.cartFeeWeekendCents ?? 0) > 0);
  return { walking, carts };
}
export const WALKING_WORDS: Record<'always' | 'some' | 'never', string> = { always: 'Anytime', some: 'At certain times', never: 'No, carts only' };

/** The booking page's groups: each group's lines in golfer words, empty groups left out. */
export function amenityGroups(f: FacilityFields, around: GettingAround = null): { title: string; items: string[] }[] {
  const a = amenitiesFrom(f);
  const label = (k: YesNoKey) => AMENITY_GROUPS.flatMap(g => g.items).find(i => i.key === k)!.label;
  const groups = AMENITY_GROUPS.map(g => {
    const items: string[] = [];
    for (const it of g.items) {
      if (it.key === 'range') {
        // Never "balls included": rangeBallsFree only follows the bucket list (true by default), so it is not the
        // owner saying balls are free.
        if (a.range !== 'none') { const d = RANGE_TYPES[a.range]; items.push(d ? `Driving range (${d})` : 'Driving range'); }
        continue;
      }
      if (g.title === 'Getting around' && it.key === 'pushCarts' && around) {
        items.push(around.walking === 'never' ? 'No walking, carts only' : around.walking === 'some' ? 'Walking at certain times' : 'Walking anytime');
        if (around.carts) items.push('Riding carts');
      }
      if (a[it.key as YesNoKey]) items.push(label(it.key as YesNoKey));
    }
    return { title: g.title, items };
  });
  if (a.other) groups.push({ title: 'Also', items: [a.other] });
  return groups.filter(g => g.items.length);
}

/** One plain line per thing the course has, in the form's order (the assistant, the page review and the booking
 *  page's short "More" line). */
export function facilityLines(f: FacilityFields): string[] {
  return amenityGroups(f).flatMap(g => g.items);
}

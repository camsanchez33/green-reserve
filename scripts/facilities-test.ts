// Settings rework part 5 (Cam 2026-10-19), then AMENITIES-2 (Cam 2026-12-07: "the amenities tab just needs to look
// better and be more structured"): the structured amenities, how old free-form lines map into them, what a save
// writes, and what golfers see, grouped.
// Run: npx tsx scripts/facilities-test.ts
import { readFileSync } from 'fs';
import { amenitiesFrom, amenityPatch, amenityGroups, facilityLines, gettingAround, mapAmenityLine, otherLines, AMENITY_GROUPS, OTHER_MAX, type Amenities } from '../src/lib/facilities';
import { normalizeDbCourse } from '../src/lib/normalize-course';

let failed = 0;
const check = (name: string, ok: boolean, d?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!ok) failed++; };

check('nothing ticked → no lines', facilityLines({}).length === 0);
check('the groups, in order', AMENITY_GROUPS.map(g => g.title).join('|') === 'Practice|Getting around|Food and drink|Shop and services|Clubhouse');

// ── old free-form lines map where they clearly say something ──
check('"Driving range (grass tees)" → range: grass', mapAmenityLine('Driving range (grass tees)')?.range === 'grass');
check('"Range with grass and mats" → both', mapAmenityLine('Range with grass and mats')?.range === 'both');
check('"Driving Range" with no surface → a range, surface not said', mapAmenityLine('Driving Range')?.range === 'yes');
check('"Bar & Grill" → bar and restaurant', mapAmenityLine('Bar & Grill')?.bar === true && mapAmenityLine('Bar & Grill')?.restaurant === true);
check('"Snack Bar" → snack bar, not a bar', mapAmenityLine('Snack Bar')?.snackBar === true && !mapAmenityLine('Snack Bar')?.bar);
check('"Halfway house" → snack bar', mapAmenityLine('Halfway house')?.snackBar === true);
check('"Caddy Service", "Locker rooms", "Club rental", "Lessons", "Pro Shop" map', ['Caddy Service', 'Locker rooms', 'Club rental', 'Lessons', 'Pro Shop'].every(l => !!mapAmenityLine(l)));
check('"Dog-friendly" says nothing the form asks', mapAmenityLine('Dog-friendly') === null);

const legacy = amenitiesFrom({ amenities: ['Driving range (grass tees)', 'Putting green', 'Snack bar', 'Dog-friendly', 'Simulator bay'] });
check('a course with only free-form lines reads as the structure', legacy.range === 'grass' && legacy.puttingGreen && legacy.snackBar && !legacy.restaurant, legacy);
check('…and what is left is the one "Anything else" line', legacy.other === 'Dog-friendly, Simulator bay', legacy.other);
check('columns win over a vaguer line: a grass range stays grass with a bare "Driving Range" line', amenitiesFrom({ hasDrivingRange: true, drivingRangeType: 'grass', amenities: ['Driving Range'] }).range === 'grass');
check('a range column with no surface reads "yes", and a line with one fills it in', amenitiesFrom({ hasDrivingRange: true }).range === 'yes' && amenitiesFrom({ hasDrivingRange: true, amenities: ['Range (mats)'] }).range === 'mat');
check('food reads the older restaurantType until answered', amenitiesFrom({ restaurantType: 'full' }).restaurant && !amenitiesFrom({ restaurantType: 'full', hasRestaurant: false }).restaurant);
check('the beverage cart reads the old switch or food type', amenitiesFrom({ hasCartGirl: true }).beverageCart && amenitiesFrom({ restaurantType: 'beverage_cart' }).beverageCart);

// ── a save ──
const p = amenityPatch({ ...legacy, bar: true, other: '  Dog-friendly ' });
check('a save writes the columns', p.hasDrivingRange === true && p.drivingRangeType === 'grass' && p.hasPuttingGreen === true && p.hasSnackBar === true && p.hasBar === true && p.hasRestaurant === false, p);
check('…keeps restaurantType in step for older readers (the fullest food)', p.restaurantType === 'bar');
check('…and the free-form list becomes the one line', JSON.stringify(p.amenities) === '["Dog-friendly"]');
check('no range: no range columns', amenityPatch({ ...legacy, range: 'none' }).hasDrivingRange === false && amenityPatch({ ...legacy, range: 'none' }).drivingRangeType === '');
check('a range whose surface was never said saves as a range with no surface', amenityPatch({ ...legacy, range: 'yes' }).drivingRangeType === '' && amenityPatch({ ...legacy, range: 'yes' }).hasDrivingRange === true);
check('a saved form reads back the same', JSON.stringify(amenitiesFrom(amenityPatch(legacy) as never)) === JSON.stringify(legacy));

// ── once saved, "Anything else" is the owner's own words: never read as answers ──
const none: Amenities = amenitiesFrom({});
const said = 'No caddies, range closed for the season';
const savedRow = amenityPatch({ ...none, other: said });
const back = amenitiesFrom(savedRow as never);
check('"No caddies, range closed for the season" in Anything else: caddies and range stay off', back.caddies === false && back.range === 'none', back);
check('…and the line comes back word for word', back.other === said && JSON.stringify(savedRow.amenities) === JSON.stringify([said]), back.other);
check('…and again after a second save (stable round trip)', JSON.stringify(amenitiesFrom(amenityPatch(back) as never)) === JSON.stringify(back));
check('…golfers see the line, and no Caddies or Driving range line', (() => { const l = facilityLines(savedRow as never); return l.includes(said) && !l.includes('Caddies') && !l.some(x => x.startsWith('Driving range')); })(), facilityLines(savedRow as never));
for (const words of ['Putting green', 'Bar & Grill', 'Driving range (grass tees), lessons, pro shop, locker rooms', 'Snack bar by the 10th tee']) {
  const r = amenitiesFrom(amenityPatch({ ...none, other: words }) as never);
  check(`saved "${words}" in Anything else switches nothing on and stays put`, JSON.stringify(r) === JSON.stringify({ ...none, other: words }), r);
}
check('a saved row with every food answer No still counts as saved (false is not null)', amenitiesFrom({ hasRestaurant: false, hasBar: false, hasSnackBar: false, amenities: ['Restaurant'] }).restaurant === false);
check('the owner\'s answers stay as saved next to the line', (() => { const r = amenitiesFrom(amenityPatch({ ...none, caddies: true, range: 'mat', other: 'No caddies on Mondays' }) as never); return r.caddies && r.range === 'mat' && r.other === 'No caddies on Mondays'; })());

// ── a course whose form was never saved: only a bare line counts ──
check('legacy "No caddies" → not mapped (starts with no)', mapAmenityLine('No caddies') === null && mapAmenityLine('no driving range') === null && mapAmenityLine('Not a full restaurant') === null && mapAmenityLine('Without lockers') === null);
check('legacy "Range closed for the season" → not mapped (says more than the thing)', mapAmenityLine('Range closed for the season') === null);
check('legacy "Caddies by request on weekends", "Bar opens at noon", "Restaurant (members only)" → not mapped', ['Caddies by request on weekends', 'Bar opens at noon', 'Restaurant (members only)', 'Pro shop closed Mondays', 'Lessons from $80', 'Cart rentals', 'Rentals'].every(l => mapAmenityLine(l) === null));
check('legacy bare lines still map: "Full restaurant", "Push cart rentals", "Practice green", "Beverage cart", "Short-game area", "Toptracer range"', mapAmenityLine('Full restaurant')?.restaurant === true && mapAmenityLine('Push cart rentals')?.pushCarts === true && mapAmenityLine('Practice green')?.puttingGreen === true && !mapAmenityLine('Practice green')?.range && mapAmenityLine('Beverage cart')?.beverageCart === true && mapAmenityLine('Short-game area')?.chipping === true && mapAmenityLine('Toptracer range')?.range === 'toptracer');
const old1 = amenitiesFrom({ amenities: ['No caddies', 'Range closed for the season', 'Putting green', 'Locker rooms'] });
check('a never-saved course: the sentences stay as written, the bare lines are answers', old1.caddies === false && old1.range === 'none' && old1.puttingGreen && old1.lockerRoom && old1.other === 'No caddies, Range closed for the season', old1);
const long = ['Award-winning Donald Ross layout restored in 2019 with original green complexes', 'Dog-friendly patio overlooking the 18th green with fire pits in the fall', 'Simulator bays open all winter, book by phone'];
const old2 = amenitiesFrom({ amenities: long });
check('never cut on read: three long old lines come back whole (was cut at 120)', old2.other === long.join(', ') && old2.other.length > OTHER_MAX, old2.other.length);
const longSaved = amenityPatch(old2);
check('…a save keeps every word: stored in lines of at most 120, the same text when read back', (longSaved.amenities as string[]).every(l => l.length <= OTHER_MAX) && amenitiesFrom(longSaved as never).other === old2.other, longSaved.amenities);
check('otherLines: empty → none; short → one line; long → split at commas only', otherLines('  ').length === 0 && JSON.stringify(otherLines(' Dog-friendly ')) === '["Dog-friendly"]' && otherLines(long.join(', ')).join(', ') === long.join(', '));
check('a never-saved course with columns and no lines reads its columns', amenitiesFrom({ hasCaddies: true, hasDrivingRange: true, drivingRangeType: 'both' }).caddies && amenitiesFrom({ hasDrivingRange: true, drivingRangeType: 'both' }).range === 'both');

// ── getting around, from Schedule ──
check('no prices yet → nothing to say', gettingAround([]) === null);
check('every price walkable, no cart fee → walking anytime, no carts', JSON.stringify(gettingAround([{ walkingAllowed: true, cartFeeCents: 0 }])) === '{"walking":"always","carts":false}');
check('a cart fee → riding carts', gettingAround([{ walkingAllowed: true, cartFeeCents: 2000 }])?.carts === true);
check('weekends carts only → walking at certain times, carts', JSON.stringify(gettingAround([{ walkingAllowed: true, walkingWeekend: false }])) === '{"walking":"some","carts":true}');

// ── what golfers see ──
const groups = amenityGroups({ hasDrivingRange: true, drivingRangeType: 'mat', rangeBallsFree: false, hasPushCartRental: true, hasRestaurant: true, hasLockerRoom: true }, { walking: 'never', carts: true });
check('grouped, empty groups left out', groups.map(g => g.title).join('|') === 'Practice|Getting around|Food and drink|Clubhouse', groups);
check('range with its surface (balls sold: no "balls included")', groups[0].items[0] === 'Driving range (mats)');
check('getting around: walking and carts from Schedule, then push carts', groups[1].items.join('|') === 'No walking, carts only|Riding carts|Push carts', groups[1].items);
check('never "balls included": not by default, and not from rangeBallsFree (it only follows the bucket list)', facilityLines({ hasDrivingRange: true, drivingRangeType: 'grass' })[0] === 'Driving range (grass tees)' && facilityLines({ hasDrivingRange: true, drivingRangeType: 'grass', rangeBallsFree: true })[0] === 'Driving range (grass tees)' && facilityLines({ hasDrivingRange: true })[0] === 'Driving range');
check('"Anything else" shows last', amenityGroups({ amenities: ['Dog-friendly'] }).slice(-1)[0].items[0] === 'Dog-friendly');

const n = normalizeDbCourse({ amenities: ['Simulator bay'], hasPuttingGreen: true, schedules: [{ walkingAllowed: true, cartFeeCents: 1800 }] }) as Record<string, unknown>;
check('amenities stay a list (a joined string crashed the booking page)', Array.isArray(n.amenities));
check('golfer data carries the groups and the flat lines', JSON.stringify(n.facilities) === '["Putting green","Walking anytime","Riding carts","Simulator bay"]' && Array.isArray(n.facility_groups), n.facilities);

const area = readFileSync('src/components/dashboard/settings/CourseArea.tsx', 'utf8');
const info = readFileSync('src/app/courses/[slug]/info/page.tsx', 'utf8');
const booking = readFileSync('src/app/courses/[slug]/CourseBookingClient.tsx', 'utf8');
check('one form for setup and Settings: CourseArea\'s AmenitiesPopup, built from lib/facilities', area.includes('function AmenitiesPopup(') && area.includes('amenitiesFrom(ctx.form') && area.includes('amenityPatch(a)'));
check('no free-text list left in the form, one optional line', !area.includes('One per line, e.g.') && area.includes('Anything else (optional)'));
check('the range buckets sit under Driving range in the form', area.includes("{a.range !== 'none' && <div className=\"pb-2\"><RangeBuckets /></div>}"));
check('the form never sends rangeBallsFree (the server sets it from the bucket list)', !/rangeBallsFree\s*:/.test(area) && !('rangeBallsFree' in amenityPatch(amenitiesFrom({}))));
check('booking page lists facilities in groups, no tinted pills', info.includes('>Facilities</h2>') && info.includes('facilityGroups.map(g =>') && !booking.includes('backgroundColor: `${accent}10`, color: accent'));

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');

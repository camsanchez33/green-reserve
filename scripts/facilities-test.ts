// Settings rework part 5 (Cam 2026-10-19), then AMENITIES-2 (Cam 2026-12-07: "the amenities tab just needs to look
// better and be more structured"): the structured amenities, how old free-form lines map into them, what a save
// writes, and what golfers see, grouped.
// Run: npx tsx scripts/facilities-test.ts
import { readFileSync } from 'fs';
import { amenitiesFrom, amenityPatch, amenityGroups, facilityLines, gettingAround, mapAmenityLine, AMENITY_GROUPS } from '../src/lib/facilities';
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
check('balls included when the course has no bucket on sale', facilityLines({ hasDrivingRange: true, drivingRangeType: 'grass' })[0] === 'Driving range (grass tees, balls included)');
check('"Anything else" shows last', amenityGroups({ amenities: ['Dog-friendly'] }).slice(-1)[0].items[0] === 'Dog-friendly');

const n = normalizeDbCourse({ amenities: ['Simulator bay'], hasPuttingGreen: true, schedules: [{ walkingAllowed: true, cartFeeCents: 1800 }] }) as Record<string, unknown>;
check('amenities stay a list (a joined string crashed the booking page)', Array.isArray(n.amenities));
check('golfer data carries the groups and the flat lines', JSON.stringify(n.facilities) === '["Putting green","Walking anytime","Riding carts","Simulator bay"]' && Array.isArray(n.facility_groups), n.facilities);

const area = readFileSync('src/components/dashboard/settings/CourseArea.tsx', 'utf8');
const info = readFileSync('src/app/courses/[slug]/info/page.tsx', 'utf8');
const booking = readFileSync('src/app/courses/[slug]/CourseBookingClient.tsx', 'utf8');
check('one form for setup and Settings: CourseArea\'s AmenitiesPopup, built from lib/facilities', area.includes('function AmenitiesPopup(') && area.includes('amenitiesFrom(ctx.form') && area.includes('amenityPatch(a)'));
check('no free-text list left in the form, one optional line', !area.includes('One per line, e.g.') && area.includes('Anything else (optional)'));
check('the range buckets sit under Driving range in the form', area.includes("{a.range !== 'none' && <div className=\"pb-2\"><RangeBuckets onChange={onBuckets} /></div>}"));
check('booking page lists facilities in groups, no tinted pills', info.includes('>Facilities</h2>') && info.includes('facilityGroups.map(g =>') && !booking.includes('backgroundColor: `${accent}10`, color: accent'));

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');

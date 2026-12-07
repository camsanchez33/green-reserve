// ONE-COLOUR (Cam 2026-12-07, "lets make these the same colors"): the booking look's preset accent is the course's ONE colour.
// Pure mapping + contrast, no free colour picker, no client-writable brandColor.   npx tsx scripts/one-colour-test.ts
import { readFileSync } from 'fs';
import { BOOKING_ACCENTS, BOOKING_ACCENT_COLOURS, accentHex, courseColour } from '../src/lib/booking-look';

let failed = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) { failed++; if (extra !== undefined) console.log('   ', extra); } };
const read = (p: string) => readFileSync(p, 'utf8');

const lum = (hex: string) => {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

for (const a of BOOKING_ACCENTS) {
  const hex = accentHex(a);
  ok(`${a}: one hex, the preset's Light accent`, hex === BOOKING_ACCENT_COLOURS[a].light.acc && /^#[0-9A-F]{6}$/.test(hex), hex);
  ok(`${a}: readable as a button or link colour on a white email (AA, 4.5:1)`, contrast(hex, '#FFFFFF') >= 4.5, contrast(hex, '#FFFFFF').toFixed(2));
  ok(`${a}: white text on it passes too (the email's text-on-colour)`, BOOKING_ACCENT_COLOURS[a].light.onAcc === '#FFFFFF');
}
ok('yellow is the deep gold, not the bright dark-page yellow', accentHex('yellow') === '#8A6200');
ok('courseColour: a chosen accent wins over a stored hex', courseColour({ bookingAccent: 'blue', brandColor: '#123456' }) === '#1D4ED8');
ok('courseColour: no accent keeps the stored brandColor (no backfill)', courseColour({ bookingAccent: null, brandColor: '#123456' }) === '#123456');
ok('courseColour: junk accent is no accent', courseColour({ bookingAccent: 'red', brandColor: '#123456' }) === '#123456');

// No client can set a free colour.
const settings = read('src/app/api/operator/settings/route.ts');
const courses = read('src/app/api/operator/courses/route.ts');
const admin = read('src/app/api/admin/course-settings/route.ts');
const allowed = (src: string) => src.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
ok('operator settings route does not accept brandColor', !/'brandColor'/.test(allowed(settings)));
ok('operator courses route does not accept brandColor (reads it, never writes a client value)', !/body\.brandColor|'brandColor'/.test(allowed(courses)));
ok('admin course-settings route does not accept brandColor', !/brandColor/.test(allowed(admin)));
ok('the booking-look save is the one writer of brandColor', read('src/lib/booking-look-save.ts').includes('brandColor') && read('src/lib/booking-look-save.ts').includes('accentHex(input.accent)'));

// No Colour row or picker on the dashboard.
const area = read('src/components/dashboard/settings/CourseArea.tsx');
const setup = read('src/components/dashboard/settings/BookingPageSetup.tsx');
ok('Settings has no colour picker or Colour row', !/type="color"/.test(area) && !area.includes('Your colour') && !/label="Colour"/.test(area + setup));
ok('setup has no Colour row', !setup.includes("open('colour')"));
ok('the look row says the colour is also on receipts, emails and the details page', read('src/components/dashboard/settings/BookingLookSetting.tsx').includes('also used on receipts, emails and your course details page'));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);

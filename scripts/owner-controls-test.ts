// Cam 2026-10-26 decisions from REVIEW_LEDGER "Needs Cam":
//   R-AUTH-005  the course alert is its own staff permission, capped at 280 characters
//   (settings)  the time zone and the course type are the owner's alone
//   R-AUTH-009  the member session lasts 7 days, token and cookie alike
//   R-GOLF-014  the perf check audits the PR's own build
// Run: npx tsx scripts/owner-controls-test.ts
import { readFileSync } from 'fs';
import { PRESETS, LEGACY_KEYS, PERMISSIONS } from '../src/lib/staff-permissions';

let failed = 0;
const ok = (l: string, c: boolean) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');
const preset = (k: string) => PRESETS.find(p => p.key === k)!.keys as string[];

// Course alert
ok('the course alert has its own permission in the catalog', PERMISSIONS.some(p => p.key === 'sheet.course_alert' && p.group === 'Tee sheet'));
ok('Front desk and Manager get it; Starter does not', preset('front_desk').includes('sheet.course_alert') && preset('manager').includes('sheet.course_alert') && !preset('starter').includes('sheet.course_alert'));
ok('staff from before permissions keep it (they could always post it)', (LEGACY_KEYS as string[]).includes('sheet.course_alert'));
const cond = read('src/app/api/operator/conditions/route.ts');
ok('the route checks the permission before writing', cond.indexOf("requirePermission(session, 'sheet.course_alert')") > 0 && cond.indexOf("requirePermission(session, 'sheet.course_alert')") < cond.indexOf('prisma.course.update'));
ok('…refuses anything but text, and more than 280 characters', cond.includes('COURSE_ALERT_MAX = 280') && cond.includes("typeof raw !== 'string'") && cond.includes('conditions.length > COURSE_ALERT_MAX'));
const sheet = read('src/app/dashboard/page.tsx');
const rail = read('src/components/OperatorSidebar.tsx');
ok('the sheet and the rail only offer it to logins that have it', sheet.includes('maxLength={280}') && /access\.can\('sheet\.course_alert'\) && <button/.test(sheet) && /access\.can\('sheet\.course_alert'\) && <button/.test(rail));

// #791 (Cam 2026-12-18): approving the page and the setup checklist are the owner's; never a counter tablet or staff
ok('the not-live approve bar shows only to the owner, once access loaded', sheet.includes('{courseDraft && !courseArchived && access.loaded && !access.isStaff && ('));
ok('the Getting started checklist shows only to the owner, once access loaded', sheet.includes("tab === 'teesheet' && !courseArchived && access.loaded && !access.isStaff && (!emailVerified"));

// #793 (Beast 2026-12-18): a paired tablet's PIN pad leads back to email sign-in; pairing says which device it is
const pad = read('src/app/dashboard/counter/page.tsx');
const padMain = pad.slice(pad.indexOf("pad.state === 'unpaired'"));
const padAfterUnpaired = padMain.slice(padMain.indexOf('const keys'));
ok('the PIN pad itself (not only the unpaired screen) links to email sign-in', padAfterUnpaired.includes('href="/dashboard/login"') && padAfterUnpaired.includes('Owner or manager? Sign in with email'));
// #802: pairing is the on-device flow now (DeviceSetupFlow, its words in lib/device-setup); the #793 warning stays.
ok('the pair screen says the device in use becomes the counter', read('src/lib/device-setup.ts').includes('`The device you are using right now becomes ${c}.') && read('src/components/dashboard/setup/DeviceSetupFlow.tsx').includes('{W.pairNote(counter.name)}'));
const counterNotes = read('src/lib/setup-counters.ts');
ok('setup tablets step says to pair on the device itself and warns about your own computer', counterNotes.includes('on that device itself') && counterNotes.includes('signs you out of it'));

// Time zone and course type
const settings = read('src/app/api/operator/settings/route.ts');
ok('staff are refused the time zone and the course type', /session\.isStaff && \('timezone' in body \|\| 'type' in body\)\)/.test(settings) && settings.indexOf("'timezone' in body") < settings.indexOf('validateSettingsPatch(body'));
const page = [
  'src/app/dashboard/settings/page.tsx',
  ...['ui', 'CourseArea', 'BookingArea', 'PaymentsArea', 'AccountArea'].map(f => `src/components/dashboard/settings/${f}.tsx`),
  'src/components/dashboard/members/PricingCard.tsx',
].map(f => read(f)).join('\n'); // SETTINGS-6: the page and its areas
ok('the Settings screen never sends them for a staff login, and shows them read-only', page.includes('const owner = access.loaded && !access.isStaff;') && ["ownerEdit('tz')", "ownerEdit('type')", "ownerEdit('card')", "ownerEdit('late')", "ownerEdit('noshow')", "ownerEdit('cartcharge')", "ownerEdit('mcounter')"].every(k => page.includes(k)));

// Member session
const member = read('src/lib/member-session.ts');
// LEGAL-1211 (2026-12-11): the emailed link (verify) is retired and sets no cookie; verify-code is the one route that sets gr_member.
const verify = read('src/app/api/member/[courseSlug]/verify-code/route.ts');
ok('the member token lasts 7 days, like its cookie', member.includes(".setExpirationTime('7d')") && !member.includes("'90d'") && verify.includes('maxAge: 60 * 60 * 24 * 7'));
ok('CLAUDE.md says 7 days', read('CLAUDE.md').includes('| Member (per-course) | `gr_member` | 7 days absolute'));

// Perf check
const perf = read('.github/workflows/perf-audit.yml');
ok('the perf check builds and starts THIS PR and audits localhost', perf.includes('npx next build') && perf.includes('next start -p 3000') && perf.includes('AUDIT_BASE_URL: http://localhost:3000') && !/AUDIT_BASE_URL:.*greenreserve/.test(perf));
ok('…against the seeded live course', perf.includes('npx tsx scripts/perf-seed.ts') && perf.includes('AUDIT_COURSE_SLUG: perf-audit') && read('scripts/perf-seed.ts').includes("liveStatus: 'live'"));

const audit = read('scripts/perf-audit.ts');
ok('…where LCP is reported, not enforced, on a local build (production still enforces it)', audit.includes('const ENFORCE_LCP') && audit.includes('lcp <= BUDGETS.lcp || !ENFORCE_LCP') && /ENFORCE_LCP = [^;]*!LOCAL/.test(audit));

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log('owner-controls: all passed');

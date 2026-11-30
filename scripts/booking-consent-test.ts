// Cam 2026-10-19: golfers agree by ticking a box (clickwrap), never by pressing
// Confirm. Nothing books until it is ticked — card form, Apple/Google Pay, or a
// no-card course. Source guards. Run: npx tsx scripts/booking-consent-test.ts
import { readFileSync } from 'fs';
import { CURRENT_TERMS_VERSION, SHOP_FEE_TERMS_VERSION, termsVersionLabel } from '../src/lib/terms';
import { shopFeeVersionLive, resetShopFeeLiveCache } from '../src/lib/shop-fee';
let failed = 0;
const check = (label: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failed++; };
const c = readFileSync('src/app/book/BookClient.tsx', 'utf8');
const r = readFileSync('src/app/api/bookings/route.ts', 'utf8');
check('an unticked checkbox, starting false', c.includes('const [agreed, setAgreed] = useState(false);') && c.includes('type="checkbox" checked={agreed}'));
check('it names the Terms, the Privacy Policy, the course’s policy and that booking history is kept', c.includes('Terms of Service</a> and <a href="/privacy"') && c.includes('keep my booking history'));
check('Confirm is disabled until ticked', c.includes('disabled={loading || !agreed ||'));
check('handleSubmit refuses without it', c.includes("if (!agreed) { setError('Tick the box to agree"));
check('Apple Pay / Google Pay only appear once ticked, and refuse without it', c.includes('{walletRequest && agreed && (') && c.includes("if (!f.agreed) { ev.complete('fail');"));
check('the request carries the real answer, not a hard-coded true', c.includes('termsAccepted: latest.current.agreed === true') && !c.includes('termsAccepted: true'));
check('the old "By confirming, you agree" line is gone', !c.includes('By confirming, you agree'));
check('the server still refuses a booking without it and records the version', r.includes('if (termsAccepted !== true)') && r.includes('termsVersion:     await termsVersionNow(),')); // SHOP-FEE-1: the version /terms shows right now
const m = readFileSync('src/app/manage/[bookingId]/page.tsx', 'utf8');
check('changing a booking also needs the tick (it re-stamps consent)', !m.includes('By confirming, you agree') && !m.includes('termsAccepted: true') && (m.match(/termsAccepted: agreed/g) || []).length === 2 && m.includes('disabled={swapping || !agreed}') && m.includes('|| !agreed}'));
// Cam 2026-11-29: the recorded version is the published /terms; NS-MIDNIGHT (Cam 2026-11-30) bumped it to v2026-11-30 (the end-of-day no-show rule).
// The shop-fee version extends it, so it comes after.
const t = readFileSync('src/app/terms/page.tsx', 'utf8');
check('golfers agree to v2026-11-30 now, and the shop-fee version sorts after it', CURRENT_TERMS_VERSION === '2026-11-30' && SHOP_FEE_TERMS_VERSION === '2026-12-01' && SHOP_FEE_TERMS_VERSION > CURRENT_TERMS_VERSION);
check('/terms shows the version bookings record (termsNow), never a typed one, on every request', t.includes('const { version, updated } = await termsNow();') && t.includes('version={termsVersionLabel(version, updated)}') && !/Version v\d{4}-/.test(t) && t.includes("export const dynamic = 'force-dynamic';") && !t.includes('revalidate') && termsVersionLabel('2026-11-29', new Date('2026-11-29T12:00:00Z')) === 'Version v2026-11-29 — last updated November 29, 2026');
check('its changelog labels each entry from the same constants', t.includes('v{SHOP_FEE_TERMS_VERSION} (current):') && t.includes("v{CURRENT_TERMS_VERSION}{shopFee ? '' : ' (current)'}:") && !t.includes('v2026-11-16'));
// The shop fee's switch caches the instant it takes effect, not a yes/no: it flips on the clock, with no refetch.
(async () => {
  const at = new Date('2026-12-31T05:00:00Z');
  let loads = 0;
  const load = async () => { loads++; return [{ version: '2026-11', effectiveAt: new Date('2026-11-01T00:00:00Z') }, { version: '2027-01', effectiveAt: new Date('2027-01-31T05:00:00Z') }, { version: '2026-12', effectiveAt: at }]; };
  resetShopFeeLiveCache();
  const before = await shopFeeVersionLive(new Date(at.getTime() - 1), load);
  const after = await shopFeeVersionLive(at, load);
  check('shop fee live: off a millisecond before the earliest version naming it, on at its effectiveAt, from one load', !before && after && loads === 1);
  resetShopFeeLiveCache();
  const none = await shopFeeVersionLive(new Date('2030-01-01'), async () => { loads++; return [{ version: '2026-11', effectiveAt: new Date('2026-11-01') }]; });
  resetShopFeeLiveCache();
  const down = await shopFeeVersionLive(new Date('2030-01-01'), async () => { throw new Error('db down'); });
  check('…never on with no version naming it, and off (not thrown) when the database fails', !none && !down);
  resetShopFeeLiveCache();
  let tries = 0;
  await shopFeeVersionLive(at, async () => { tries++; throw new Error('db down'); });
  await shopFeeVersionLive(at, async () => { tries++; return []; });
  check('…a failed load is not cached', tries === 2);
  resetShopFeeLiveCache();
  console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
})();

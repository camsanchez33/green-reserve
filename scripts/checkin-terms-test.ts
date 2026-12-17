// PHONE-TERMS (Cam 2026-12-17, #760): a phone or counter round's golfer ticks the terms box on the check-in
// pay link before paying; recorded only once the pay goes through. Pure + source guards.
// Run: npx tsx scripts/checkin-terms-test.ts
import { readFileSync } from 'fs';
import { checkInTermsNeeded } from '../src/lib/checkin-terms';
let failed = 0;
const check = (label: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failed++; };

check('a confirmed round with no agreement needs the tick', checkInTermsNeeded({ status: 'confirmed', termsAcceptedAt: null }));
check('an online booking (already agreed) does not', !checkInTermsNeeded({ status: 'confirmed', termsAcceptedAt: new Date() }));
check('a completed or cancelled round does not', !checkInTermsNeeded({ status: 'completed', termsAcceptedAt: null }) && !checkInTermsNeeded({ status: 'cancelled', termsAcceptedAt: null }));

const lib = readFileSync('src/lib/checkin-terms.ts', 'utf8');
check('the record never overwrites an earlier agreement and stamps the version /terms shows now', lib.includes('where: { id: bookingId, termsAcceptedAt: null }') && lib.includes('termsVersion: await termsVersionNow()'));

const r = readFileSync('src/app/api/checkin/[bookingId]/route.ts', 'utf8');
check('GET tells the page when the tick is needed', r.includes('termsNeeded: checkInTermsNeeded(booking),'));
const refuse = r.indexOf("if (termsNeeded && termsAccepted !== true)");
const pay = r.indexOf('await performCheckIn(');
const rec = r.indexOf('await recordCheckInTerms(bookingId)');
check('POST refuses without the tick, before any charge', refuse > 0 && refuse < pay);
check('the agreement is recorded only after a successful pay', rec > pay && r.slice(pay, rec).includes("if ('error' in result) return"));

const p = readFileSync('src/app/checkin/[bookingId]/page.tsx', 'utf8');
check('one unticked line naming the Terms and the Privacy Policy', p.includes('const [agreed, setAgreed] = useState(false);') && p.includes('I agree to the <a href="/terms"') && p.includes('Privacy Policy</a>.'));
check('shown only when needed', p.includes('{info.termsNeeded && <TermsLine'));
check('Apple Pay / Google Pay appear only once ticked, and refuse without it', p.includes('{walletRequest && ready && (') && p.includes("if (!readyRef.current) { ev.complete('fail');"));
check('the card and saved-card buttons are disabled until ticked', p.includes('disabled={loading || !stripe || !ready}') && p.includes("disabled={checkingIn || (!!info.termsNeeded && !agreed)}"));
check('every pay request carries the real answer, never a hard-coded true', p.includes('termsAccepted: readyRef.current') && p.includes('termsAccepted: !info?.termsNeeded || agreed') && !p.includes('termsAccepted: true'));

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');

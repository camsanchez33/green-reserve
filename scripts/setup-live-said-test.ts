// LAUNCH-BONUS (Cam 2026-12-18): what Set live says on the Setup and old-setup pages about the launch bonus and
// term step (liveSaid in setup-terms). No database. Run: npx tsx scripts/setup-live-said-test.ts
import { liveSaid } from '../src/app/admin/onboarding/setup-terms';

let failed = 0;
const check = (label: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failed++; };
const base = { emailSent: true };

const none = liveSaid('Oak Hills', 'Pat', base);
check('no launchBonus field: no bonus note', !/bonus/i.test(none.text) && none.failed === false);
const err = liveSaid('Oak Hills', 'Pat', { ...base, launchBonus: null });
check('a failed step is said and kept on screen', /launch bonus and term step failed/.test(err.text) && err.failed === true);
const waits = liveSaid('Oak Hills', 'Pat', { ...base, launchBonus: { bonus: { why: 'needs_owner' } } });
check('a waiting place points to Claim bonus place', waits.text.startsWith(none.text + ' ') && /waits for the owner: Claim bonus place/.test(waits.text) && waits.failed === false);
const gone = liveSaid('Oak Hills', 'Pat', { ...base, launchBonus: { bonus: { why: 'none_left' } } });
check('none left: no claim note', !/Claim bonus place|failed/.test(gone.text) && gone.failed === false);
const other = liveSaid('Oak Hills', 'Pat', { ...base, launchBonus: { bonus: null } });
check('not one year: no bonus note', !/bonus/i.test(other.text) && other.failed === false);
const mailFail = liveSaid('Oak Hills', 'Pat', { emailSent: false, emailError: 'x', emailTo: 'a@b.c', launchBonus: { bonus: { why: 'needs_owner' } } });
check('a failed email stays failed with the waiting note added', mailFail.failed === true && /Claim bonus place/.test(mailFail.text));

console.log(failed ? `\n${failed} FAILED` : '\nsetup-live-said: all passed');
process.exitCode = failed ? 1 : 0;

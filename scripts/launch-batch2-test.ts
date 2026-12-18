// Launch walk batch 2 (Cam 2026-10-31): sheet prices that aren't built are listed, the cash
// drawer adds up, and emails to courses in the pipeline never fail out of sight.
// No database needed. Run: npx tsx scripts/launch-batch2-test.ts
import { readFileSync } from 'fs';
import { sheetPricesNotBuilt } from '../src/lib/setup-sheet-recap';
import { emailFailedNotice } from '../src/lib/email-failed-notice';

let failed = 0;
const check = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

// 1. Setup sheet prices the build doesn't make a schedule for.
const sheet = { holes: '18', twilightFee: '30', nineHoleSupport: 'yes', nineHoleWhich: 'both', nineHoleFee: '25' };
const rows = sheetPricesNotBuilt(sheet, [{ holes: 18 }]);
check('twilight and 9 holes from the sheet are listed when no schedule covers them', rows.length === 2 && rows[0].label === 'Twilight' && rows[0].value.startsWith('$30') && rows[1].label === '9 holes' && rows[1].value.includes('$25') && rows[1].value.includes('either nine'), rows);
check('…a 9-hole schedule covers 9 holes, not twilight (review)', JSON.stringify(sheetPricesNotBuilt(sheet, [{ holes: 18 }, { holes: 9 }]).map(r => r.label)) === '["Twilight"]');
check('…and nothing once a second 18-hole window and a 9-hole schedule exist, or the sheet didn\'t give them', sheetPricesNotBuilt(sheet, [{ holes: 18 }, { holes: 18 }, { holes: 9 }]).length === 0 && sheetPricesNotBuilt({ holes: '18' }, [{ holes: 18 }]).length === 0 && sheetPricesNotBuilt({ holes: '9', nineHoleSupport: 'yes', nineHoleFee: '20' }, [{ holes: 9 }]).length === 0);
check('…on the onboarding price review (the build from the sheet is retired: RETIRE-OLD-INQUIRY)', read('src/lib/page-review.ts').includes('(on your setup sheet, not on your page yet)'));

// 2. The cash drawer adds up, and a short can be traced.
const sales = read('src/components/dashboard/money/SalesPanel.tsx');
// MONEY-1 (Cam 2026-11-09: "rethink what is really needed"): the drawer lives on Pro shop → Close out; Money shows one line.
check('Money points at the last close-out, the drawer itself lives on the Pro shop', sales.includes('Last close-out {fmtDay(d.day)}') && sales.includes('href="/dashboard/shop"'));
const close = read('src/lib/register-close.ts');
check('the close-out lists each cash movement from the money ledger', close.includes("prisma.moneyMove.findMany({ where: { courseId, drawer, method: 'cash', at: inDay }") && read('src/components/dashboard/RegisterClose.tsx').includes('summary.cashMoves!.map('));

// 3. Emails to courses in the pipeline never fail out of sight.
// RETIRE-OLD-INQUIRY: the inquiry's mark_live and the setup sheet sends are retired; Set live (course-detail) is the one
// go-live path, and its email's outcome is returned and shown, never hidden.
const cd = read('src/app/api/admin/course-detail/route.ts');
check('the go-live email is awaited and its outcome returned (sent, failed with the error, or none due and why)', cd.includes('await sendCourseLiveOrientationEmail({') && cd.includes('golive.emailSent = false;') && cd.includes('golive.emailError =') && cd.includes("emailWhyNot: due ? null : updated.welcomeEmailSentAt ? 'welcomed' : 'no_owner'") && cd.includes('...(golive ?? {}),'));
const terms = read('src/app/admin/onboarding/setup-terms.ts');
check('the page says so, with the address to email by hand', emailFailedNotice({ emailError: 'Resend down' }, 'a@b.c').includes('Email a@b.c yourself') && terms.includes('emailFailedNotice({ emailError: b.emailError }') && terms.includes("if (b.emailSent === false) return {"));
check('…and keeps it on screen: the one page (old setup and v2 setup) and the course page', ['src/app/admin/inquiries/[id]/OldSetup.tsx', 'src/app/admin/onboarding/SetupCourse.tsx'].every(f => /if \(o\.failed\) \{? ?setLiveNote\(o\.text\)/.test(read(f)) && read(f).includes('{liveNote && <p')) && read('src/app/admin/courses/[id]/_parts/useCourseDetail.tsx').includes("d.emailSent === false ? emailFailedNotice(d,") && read('src/app/admin/courses/[id]/_parts/useCourseDetail.tsx').includes('if (emailNote || bonusNote) setLiveBlockReason('));
check('bulk "send sheet" is gone from All inquiries (the old sheet is retired)', !read('src/app/admin/inquiries/all/page.tsx').includes('request_details') && !read('src/app/admin/inquiries/all/page.tsx').includes('Send Sheet') && !read('src/app/api/admin/inquiries/route.ts').includes("action === 'request_details'"));
check('the inquiry confirmation and the sheet copy log a failure on the inquiry\'s timeline', read('src/app/api/inquiries/route.ts').includes("noteEmailFailed(inquiry.id, 'inquiry confirmation and call invite', err)") && read('src/app/api/inquiries/details/route.ts').includes("noteEmailFailed(inquiry.id, 'copy of their setup sheet', err)"));

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');

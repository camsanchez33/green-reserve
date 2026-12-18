// CONTRACT-PLANS / LAUNCH-BONUS gates (review of #786), read from the route source: every branch is behind the Courses
// area and a role; putting a course on or off one year is the owner's alone with step-up; only the owner's claim takes a place; freeing a slot is the
// owner's alone with step-up and a reason; start dates must be real days in range; a course holding a slot can't be
// marked a test course; a course is never told the platform's slot count before the plans are live; the release box
// is the standard reason dialog. No database. Run: npx tsx scripts/contract-plans-gates-test.ts
import { readFileSync } from 'fs';
import { bonusPlacesLine } from '../src/lib/contract-plan-terms';

let failed = 0;
const check = (label: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

const route = read('src/app/api/admin/contract-plans/route.ts');
const setBranch = route.slice(route.indexOf("body.action === 'set'"), route.indexOf("body.action === 'release'"));
const releaseBranch = route.slice(route.indexOf("body.action === 'release'"));
check('GET and set go through gate(): session, Courses area, then role', /async function gate[\s\S]*resolveAdminSession\(\)[\s\S]*areaGate\(session, 'courses'\)[\s\S]*requireRole\(session, roles\)/.test(route) && route.includes('gate(VIEWER_PLUS)') && setBranch.includes('gate(MANAGER_PLUS)'));
check('one-year is owner-only with step-up, before anything is written', /plan === 'one_year' \|\| current === 'one_year'\) \{\s*if \(!requireOwner\(g\.session\)\)[\s\S]*?stepUpRequired\(g\.session\)/.test(setBranch) && setBranch.indexOf('stepUpRequired') < setBranch.indexOf('setContractPlan('));
check('start dates: a real calendar day (round-trips), from 2026, at most a year ahead', setBranch.includes("d.toISOString().slice(0, 10) !== raw") && setBranch.includes("raw < '2026-01-01'") && setBranch.includes('d > latest'));
check('a course holding a slot moving off one-year is a 409', setBranch.includes('e instanceof HoldsBonusError') && setBranch.includes('status: 409'));
check('release: session, Courses area, owner, step-up, then a reason, in that order', (() => {
  const i = ['resolveAdminSession()', "areaGate(session, 'courses')", 'requireOwner(session)', 'stepUpRequired(session)', "needReason('launch_bonus_release'"].map(k => releaseBranch.indexOf(k));
  return i.every(x => x >= 0) && i.every((x, n) => n === 0 || x > i[n - 1]);
})());
check('both writes are audited', setBranch.includes("action: 'contract_plan_set'") && releaseBranch.includes("action: 'launch_bonus_release'"));
const audit = read('src/lib/admin-audit.ts');
check('freeing a slot is a reason action with a label', /REASON_ACTIONS = new Set\(\[[\s\S]*'launch_bonus_release'/.test(audit) && audit.includes("launch_bonus_release: 'Free a launch bonus slot'"));

const lib = read('src/lib/contract-plans.ts');
check('claims queue on one advisory lock inside the claim transaction', lib.includes("pg_advisory_xact_lock(hashtext('launch_bonus_claim'))"));
check('leaving one-year with a live slot throws HoldsBonusError inside the plan transaction', /plan !== 'one_year' && await tx\.launchBonusClaim\.findFirst\(\{ where: \{ courseId, releasedAt: null \}/.test(lib));

const testCourse = read('src/app/api/admin/test-course/route.ts');
check('marking a slot-holding course as a test course is a 409, checked and marked under the claim lock', /pg_advisory_xact_lock\(hashtext\('launch_bonus_claim'\)\)`;\s*if \(body\.isTest && await tx\.launchBonusClaim\.findFirst\(\{ where: \{ courseId, releasedAt: null \}[\s\S]{0,200}await tx\.course\.update\(\{ where: \{ id: courseId \}, data: \{ isTest: body\.isTest \} \}\)[\s\S]{0,200}status: 409/.test(testCourse));

const op = read('src/app/api/operator/contract-plan/route.ts');
check('the owner route: session-scoped, staff refused on read and write, slot count only once live, writes only while live, past signing, by ownerMayChoose', op.includes('where: { id: session.courseId }') && (op.match(/if \(session\.isStaff\) return/g) ?? []).length === 2 && op.includes('slotsLeft: live ?') && op.includes('if (!contractPlansLive()) return') && op.includes('if (!ownerMayChoose(course.contractPlan, plan)) return') && op.includes('if (!(await signedPlansAgreement(session.courseId))) return') && op.includes('oa.acceptedVersion < PLANS_AGREEMENT_VERSION) return false') && op.includes("signerName: { not: '' }") && op.includes('if (course.archivedAt) return'));
const notice = read('src/components/dashboard/ContractPlanNotice.tsx');
check('the setup notice shows nothing for a course with no plan unless it signed and may choose', notice.includes('if (!chosen && d.canChoose.length === 0) return null;'));
const sign = read('src/app/api/operator/sign/route.ts');
check('signing asks a plan only while live and only of a course with none, and records it only after the agreement is signed', sign.includes('if (contractPlansLive() && pick(body.accept).operator_agreement)') && sign.indexOf('const result = await recordSigning(') < sign.indexOf('await setContractPlan(session.courseId'));
const offers = read('src/components/admin/LaunchOffers.tsx');
check('freeing a slot uses stepUpFetch and its reason dialog, never window.prompt', offers.includes("stepUpFetch('/api/admin/contract-plans'") && !offers.includes('window.prompt'));
const card = read('src/components/admin/ContractPlanCard.tsx');
check('the admin card offers one-year to the owner only and posts through stepUpFetch', card.includes("CONTRACT_PLANS.filter(p => p !== 'one_year' || role === 'owner')") && card.includes("stepUpFetch('/api/admin/contract-plans'"));

// Cam 2026-12-18 ("Only you", "Yes, every place waits"): only the owner takes a bonus place.
const claimBranch = route.slice(route.indexOf("body.action === 'claim'"), route.indexOf("body.action === 'release'"));
check('claim: session, Courses area, owner (second factor), step-up, all before the claim; then audited', /resolveAdminSession\(\)[\s\S]*areaGate\(session, 'courses'\)[\s\S]*requireOwner\(session\)[\s\S]*stepUpRequired\(session\)[\s\S]*claimLaunchBonus\(/.test(claimBranch) && /claimLaunchBonus\([\s\S]*auditAdmin\(session, \{ action: 'launch_bonus_claim'/.test(claimBranch));
check('a plan change, Set live and the go-live step never claim; only claimLaunchBonus passes true', (lib.match(/claimIn\(tx, courseId, by, true\)/g) ?? []).length === 1 && /export function claimLaunchBonus[\s\S]{0,200}claimIn\(tx, courseId, by, true\)/.test(lib) && (lib.match(/claimIn\(tx, courseId, by, false\)/g) ?? []).length === 2 && (lib.match(/claimIn\(/g) ?? []).length === 4);
check('claimIn has no default: every caller says whether it may claim', /async function claimIn\(tx: Db, courseId: string, by: string, mayClaim: boolean\)/.test(lib));
const golive = read('src/lib/course-golive.ts');
check('the term moves only on a first launch', /const firstLaunch = first\.count === 1 && !was\?\.active && !was\?\.welcomeEmailSentAt;/.test(golive));
check('the course owner’s routes carry no bonus figure', !op.includes('quotedCents') && !sign.includes('quotedCents'));
{
  const { readdirSync, statSync } = require('fs') as typeof import('fs');
  const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = `${d}/${f}`; return statSync(p).isDirectory() ? walk(p) : [p]; });
  const users = walk('src').filter(f => /\.(ts|tsx)$/.test(f) && f !== 'src/lib/contract-plans.ts' && read(f).includes('claimLaunchBonus'));
  check('only the admin plans route uses claimLaunchBonus', JSON.stringify(users) === JSON.stringify(['src/app/api/admin/contract-plans/route.ts']));
}
check('claims lock the course row as well as the claim lock', (lib.match(/FOR NO KEY UPDATE`/g) ?? []).length === 2);

check('the admin set re-checks the plan its owner gate read', /setContractPlan\(courseId, \{ plan: body\.plan, startedAt, from: current \?\? '' \}/.test(setBranch) && /instanceof PlanChangedError\) return NextResponse\.json\([^)]*409/.test(setBranch));

{
  const terms = read('src/lib/contract-plan-terms.ts');
  const sign = read('src/components/dashboard/SignAgreements.tsx');
  const notice = read('src/components/dashboard/ContractPlanNotice.tsx');
  check('one bonus-places sentence, from the shared helper', /bonusPlacesLine = \(nextCents: number\) =>\s*`GreenReserve confirms launch bonus places once courses are live, in the order it confirms them/.test(terms)
    && /bonusPlacesLine\(/.test(sign) && (notice.match(/bonusPlacesLine\(/g) ?? []).length >= 2
    && ![sign, notice].some(f => /places (go|are given) in order|order once live/i.test(f)));
  check('the bonus sentence prints the next place in dollars', bonusPlacesLine(600000).endsWith('(next open: $6,000).') && bonusPlacesLine(1000000).endsWith('(next open: $10,000).'));
  const offers = read('src/components/admin/LaunchOffers.tsx');
  check('the overview tells only the owner to claim', offers.includes("const owner = useAdminSession().role === 'owner'") && /placesLeft > 0 && owner \? ' Claim each on its plan card\.'/.test(offers));
  const card = read('src/components/admin/ContractPlanCard.tsx');
  check('a manager gets no plan form on a one-year course', /canEdit && \(role === 'owner' \|\| c\.plan !== 'one_year'\)/.test(card));
}

console.log(failed ? `\n${failed} FAILED` : '\ncontract-plans-gates: all passed');
process.exitCode = failed ? 1 : 0;

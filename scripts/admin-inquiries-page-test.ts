// Inquiries (Cam approved the mockup 2026-11-17): the page's promises that a refactor could quietly undo.
// Source checks; no database. Run: npx tsx scripts/admin-inquiries-page-test.ts
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

let failed = 0;
const check = (l: string, c: boolean, d = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + d}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');
const walk = (d: string): string[] => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : []; });

// Admin never refunds a golfer (CLAUDE.md): nothing on an admin page opens the refund dialog.
const opens = walk('src/app/admin').filter(f => /setRefundTarget\(\s*(?!null)[a-zA-Z]/.test(read(f)));
check('no admin page opens the refund dialog', opens.length === 0, opens.join(', '));

// One address, one page per course (Cam 2026-12-04), for every course (RETIRE-OLD-INQUIRY, Cam 2026-12-06): an inquiry
// of the old setup-sheet era opens the same page; the old record and its parts are gone and nothing renders them.
const pick = read('src/app/admin/inquiries/[id]/page.tsx');
const gone = ['src/app/admin/inquiries/[id]/InquiryRecord.tsx', 'src/app/admin/inquiries/[id]/CreateCourseButton.tsx', 'src/components/admin/InquiryCallCards.tsx'];
check('the old record and its parts are deleted', gone.every(f => { try { statSync(f); return false; } catch { return true; } }));
const renders = [...walk('src/app'), ...walk('src/components')].filter(f => /InquiryRecord|CreateCourseButton|InquiryCallCards|era === 'old'\) \|\|/.test(read(f)));
check('no code path renders the removed layout', renders.length === 0, renders.join(', '));
check('/admin/inquiries/[id] has one branch: the one page', !/\.era\b/.test(pick) && (pick.match(/<CoursePath /g) ?? []).length === 1);
check('…and the one page otherwise', /<CoursePath key=\{id\} inquiryId=\{id\}/.test(pick));
const path = read('src/app/admin/inquiries/[id]/CoursePath.tsx');
check('the one page: stages, brief, the stage’s work, notes, timeline; the outreach panel embedded for a course in outreach', path.includes('stageStates(path.stage)') && path.includes('<Brief path={path}') && path.includes('<CallForm key={nextCall.id}') && path.includes('<EmailComposer key={path.followUp.callId}') && path.includes('<SetupSection courseId={path.course.id}') && path.includes('<Notes path={path}') && path.includes('<Timeline items={timeline}') && path.includes('<OutreachCourse course={oc} reload={load} embedded'));
check('the call page and the onboarding course page only lead to it', read('src/app/admin/inquiries/calls/[id]/page.tsx').includes('router.replace(`/admin/inquiries/${encodeURIComponent(res.data.inquiryId)}`)') && read('src/app/admin/onboarding/[courseId]/page.tsx').includes('router.replace(`/admin/inquiries/${encodeURIComponent(r.data.id)}`)'));
check('what to do now comes first: the guide while a call is on, else Create, then the follow-up', /\{callOn && guide\}\s*\{create\}\s*\{email\}\s*\{!callOn && guide\}/.test(path) && path.includes('P.say.followUpThenCall(') && path.includes('setupLoaded?.setup.setup.readyAt ? P.say.ready : P.say.setup'));
check('a course in outreach keeps its outreach actions and They said yes at every stage before yes', path.includes('{open && path.inOutreach && oc && <OutreachCourse course={oc} reload={load} embedded onSaidYes={load} onOpenCall={toGuide} />}') && path.includes('{open && preYes && <YesAndCreate path={path} saidYes={false} onDone={done} />}'));
check('the brief draws no empty footer for a login that cannot edit and has nothing missing', path.includes('foot={missing.length > 0 || (canWrite && onEdit) ? <>'));
const list = read('src/app/admin/inquiries/page.tsx');
check('Inquiries lists the courses that came to us too, and a call row opens its course', list.includes("api<{ rows: OpenRow[] }>('/api/admin/course-path?list=open')") && !list.includes('/admin/inquiries/calls/') && (list.match(/href=\{`\/admin\/inquiries\/\$\{k\.inquiryId\}`\}/g) ?? []).length === 2);

// The old board keeps its own address, and the record's Back returns to it.
check('the old board writes /admin/inquiries/all into the address bar', read('src/app/admin/inquiries/all/page.tsx').includes("replaceState(null, '', '/admin/inquiries/all'"));
check('every Back on the course page reads ‹ Pipeline, none Back to inquiries', path.includes("label: 'Pipeline'") && walk('src/app/admin').every(f => !read(f).includes('Back to inquiries')));
check('Overview "Waiting to onboard" opens Pipeline (it counts setting up and ready)', /<Link href="\/admin\/inquiries" className=\{`\$\{g\.glass\} \$\{g\.kpi\}`\}>\s*<span className=\{g\.kpiL\}>Waiting to onboard/.test(read('src/app/admin/page.tsx')));

// Call notes are never dropped: leaving the page sends what's waiting, one save runs at a time.
const call = read('src/app/admin/inquiries/[id]/CallForm.tsx'); // the call guide (the structured call form), on the course's page
check('call notes are sent on leaving the page (pagehide, keepalive)', call.includes("addEventListener('pagehide', leave)") && call.includes('keepalive: true'));
check('…and when the page unmounts', /return \(\) => \{ window\.removeEventListener\('pagehide', leave\); leave\(\); \}/.test(call));
check('…one save at a time, "Saved" only when nothing is waiting', call.includes('if (running.current || !pending()) return;') && call.includes("if (pending()) { flush(); return; }"));

// A logged email with a note, or a fourth email, still shows on the course page.
check('emails beyond the first three, or with a note, stay in the history', read('src/app/admin/inquiries/[id]/OutreachCourse.tsx').includes("t.direction === 'in' || t.note || !firstThree.has(t.id)"));

// The "test data until outreach starts" line uses the same moment as the clear and the wipe.
{
  const page = read('src/app/admin/inquiries/page.tsx');
  const reset = read('src/lib/data-reset.ts');
  const pageAt = page.match(/const TEST_UNTIL = '([^']+)'/)?.[1];
  const resetAt = reset.match(/export const OUTREACH_START = new Date\('([^']+)'\)/)?.[1];
  check('the Outreach test-data line ends when the clear and the wipe stop taking inquiries', !!pageAt && pageAt === resetAt, `${pageAt} vs ${resetAt}`);
  check('…and only shows before then', /Date\.now\(\) < Date\.parse\(TEST_UNTIL\)/.test(page));
}

// Cam 2026-12-06 moved the test-data cut-off (now 8 AM Dec 8, Cam 2026-12-07); no wipe or clear text may still promise Nov 23.
for (const f of ['src/app/admin/inquiries/page.tsx', 'src/app/admin/system/InquiryClear.tsx', 'src/app/admin/system/page.tsx', 'src/components/admin/TestDataTools.tsx', 'src/lib/data-reset.ts']) {
  check(`${f} says nothing about Nov 23`, !read(f).includes('Nov 23'));
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');

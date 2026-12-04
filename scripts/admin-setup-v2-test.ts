// Onboarding v2, PR 6 (admin UI): pins that the new admin pieces stay invisible while /api/admin/course-setup 404s
// (SETUP_V2_ON off), that the Setup tab shows the tracker only on a 200 and today's sections otherwise, that the
// inquiry button posts create_and_send, and the tracker's wording (the approved mockup's admin tracker).
//   npx tsx scripts/admin-setup-v2-test.ts
import { readFileSync } from 'fs';
import { setupV2Progress, type SetupFields } from '../src/lib/setup-steps';
import {
  loadSetupV2, setupV2On, canCreateFrom, createBody, createOutcome, setupSummary, stepRows, waitingOn, reminderBlocked,
  linkRows, daysSince, loadSetupList, indexWaiting, indexSetup, isReadyToGoLive, SETUP_FROM_STATUSES, INBOUND_SOURCES, SETUP_API, COUNTER_MODE, type SetupV2Status, type SetupLinkRow,
} from '../src/app/admin/setup-v2';

let failed = 0;
const check = (name: string, ok: boolean, info?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || info === undefined ? '' : `  ${JSON.stringify(info)}`}`); if (!ok) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

const now = new Date('2026-12-03T17:00:00Z');
const noPages: SetupFields = { basicsDoneAt: null, ratesDoneAt: null, cancelDoneAt: null, lookDoneAt: null, extrasDoneAt: null, countersDoneAt: null, tabsDoneAt: null, pinsDoneAt: null, devicesDoneAt: null };
const allCourse: SetupFields = { ...noPages, basicsDoneAt: now, ratesDoneAt: now, cancelDoneAt: now, lookDoneAt: now, extrasDoneAt: now };
const status = (over: Partial<Parameters<typeof setupV2Progress>[0]> = {}, live = false): SetupV2Status => ({
  courseId: 'c1', live,
  progress: setupV2Progress({ setup: noPages, agreementsSigned: false, stripeActive: false, live, countersBuilt: false, ...over }),
  checks: { ratesReal: false, cancelReal: false },
  setup: { startedAt: '2026-11-30T15:00:00Z', reminderCount: 0, lastReminderAt: null, hasMemberships: null, runsEvents: null },
  links: [],
});
const fake = (code: number, body: unknown = {}) => async () => ({ status: code, json: async () => body });

(async () => {
  // ON/OFF: the tracker only on a 200
  const s0 = status();
  check('GET 200 → the course\'s setup', (await loadSetupV2('c1', fake(200, s0)))?.courseId === 'c1');
  check('GET 404 (switch off, or no v2 setup) → null: the old tab', (await loadSetupV2('c1', fake(404, { error: 'Not found' }))) === null);
  check('GET 403 / 401 / 500 → null', (await loadSetupV2('c1', fake(403))) === null && (await loadSetupV2('c1', fake(401))) === null && (await loadSetupV2('c1', fake(500))) === null);
  check('network error → null', (await loadSetupV2('c1', async () => { throw new Error('x'); })) === null);
  let asked = '';
  await loadSetupV2('a b', async (u: string) => { asked = u; return { status: 404, json: async () => ({}) }; });
  check('GET asks the course-setup route by courseId', asked === `${SETUP_API}?courseId=a%20b`, asked);
  let probed = ''; let probes = 0;
  const on = await setupV2On(async (u: string) => { probed = u; probes++; return { status: 200, json: async () => ({ on: true }) }; });
  check('on/off is GET ?probe=1, asked once', on && probed === `${SETUP_API}?probe=1` && probes === 1, probed);
  check('probe: 200 {on:true} only; 404 / 401 / 403 / 200 without on / 400 / network → off',
    !(await setupV2On(fake(404))) && !(await setupV2On(fake(401))) && !(await setupV2On(fake(403))) && !(await setupV2On(fake(200, { on: false }))) && !(await setupV2On(fake(200, {}))) && !(await setupV2On(fake(400))) && !(await setupV2On(async () => { throw new Error('x'); })));
  const lib = read('src/app/admin/setup-v2.ts');
  check('the old status===400 trick is gone', !/status === 400/.test(lib));

  const hook = read('src/app/admin/courses/[id]/_parts/useSetupV2.ts');
  check('the hook is on only with data from loadSetupV2', /const d = await loadSetupV2\(courseId\);[\s\S]*setMode\(d \? 'on' : 'off'\)/.test(hook));
  const tab = read('src/app/admin/courses/[id]/_parts/SetupTab.tsx');
  check('Setup tab: the tracker only when mode is on', tab.includes("{setupV2.mode === 'on' && <SetupV2Tracker v2={setupV2} />}"));
  check('Setup tab: today\'s checks, Going live and findings, unchanged, when off', /\{setupV2\.mode === 'off' && <>\s*<SetupChecks \/>\s*<GoingLive \/>\s*<BuildFindings \/>\s*<\/>\}/.test(tab));
  check('Setup tab: the rest of the tab (reminder pause, settings, documents) is not behind the switch', tab.includes('toggleRemindersPaused(!detail.remindersPaused)') && tab.includes('<Documents />') && tab.includes('<TeeSheetAndSchedule />'));
  const page = read('src/app/admin/courses/[id]/page.tsx');
  check('course page: the preview-review buttons hide only when v2 is on', (page.match(/\{!v2On && !c\.active && c\.operator && detail\?\.approval\.status/g) ?? []).length === 2);
  check('course page: test switch and Take offline stay', page.includes('<TestCourseCard courseId={c.id} />') && page.includes("'Take offline'"));

  // The inquiry button
  const body = createBody('inq1', { courseName: 'Wrenfield', city: 'Wren', state: 'NC', ownerName: 'Dale Whitfield', ownerEmail: 'd@x.example' });
  check('the button posts create_and_send with the inquiry', body.action === 'create_and_send' && body.inquiryId === 'inq1' && body.ownerEmail === 'd@x.example');
  const btn = read('src/app/admin/inquiries/[id]/CreateCourseButton.tsx');
  check('the button POSTs that body to the course-setup route', /fetch\(SETUP_API, \{ method: 'POST',[^\n]*body: JSON\.stringify\(createBody\(inq\.id, form\)\)/.test(btn));
  check('the button renders nothing until the route is on, below manager, or for an inquiry that can\'t be set up', btn.includes('if (!eligible || !on) return null;') && btn.includes('const eligible = manager && canCreateFrom(inq);') && btn.includes('setupV2On().then(setOn)'));
  check('the button needs manager+ with BOTH the Pipeline area (create_and_send) and the Courses area (the Setup tab it lands on)', btn.includes("MANAGER_PLUS.includes(session.role) && session.areas.includes('pipeline') && session.areas.includes('courses')"));
  check('the probe is asked once per mount, never in a loop', /useEffect\(\(\) => \{ if \(eligible\) setupV2On\(\)\.then\(setOn\); \}, \[eligible\]\);/.test(btn) && /useEffect\(\(\) => \{ setupV2On\(\)\.then\(setV2\); \}, \[\]\);/.test(read('src/app/admin/onboarding/page.tsx')) && !/setInterval|setTimeout/.test(btn + read('src/app/admin/onboarding/page.tsx') + read('src/app/admin/onboarding/SetupIndex.tsx')));
  check('every field is labelled, none has placeholder words', (btn.match(/<label /g) ?? []).length === 1 && btn.includes('{label}</span>') && !/placeholder=/.test(btn));
  check('InquiryRecord keeps its old actions and adds the button', read('src/app/admin/inquiries/[id]/InquiryRecord.tsx').includes('<CreateCourseButton inq={inq}') && read('src/app/admin/inquiries/[id]/InquiryRecord.tsx').includes("setPendingAction('send_sheet')"));
  const route = read('src/app/api/admin/course-setup/route.ts');
  check('the button\'s statuses are the route\'s', route.includes(`const SETUP_FROM_STATUSES = ${JSON.stringify(SETUP_FROM_STATUSES).replace(/"/g, "'").replace(/,/g, ', ')};`));
  check('the button\'s inbound sources are the route\'s', route.includes(`const INBOUND_SOURCES = ${JSON.stringify(INBOUND_SOURCES).replace(/"/g, "'").replace(/,/g, ', ')};`));
  check('said yes / in review / inbound lead: shown', canCreateFrom({ status: 'in_review', builtCourseId: null }) && canCreateFrom({ status: 'pending', builtCourseId: null }) && canCreateFrom({ status: 'lead', source: 'Inbound form', builtCourseId: null }));
  check('cold lead, building, live, closed, or already built: not shown', !canCreateFrom({ status: 'lead', source: 'Cold outreach', builtCourseId: null }) && !['building', 'live', 'rejected', 'archived'].some(st => canCreateFrom({ status: st, builtCourseId: null })) && !canCreateFrom({ status: 'in_review', builtCourseId: 'c' }));
  check('200 → the Setup tab', JSON.stringify(createOutcome(200, { href: '/admin/courses/c1?tab=setup', emailSent: true })) === JSON.stringify({ go: '/admin/courses/c1?tab=setup' }));
  const o409 = createOutcome(409, { error: 'This inquiry already has a course.', courseId: 'c9' });
  check('409 → the API\'s words, with the course it has', 'error' in o409 && o409.error === 'This inquiry already has a course.' && o409.href === '/admin/courses/c9?tab=setup');
  const oRefused = createOutcome(409, { error: 'This course is still in outreach. Mark it Said yes first.' });
  check('a refused status → the API\'s words, no link', 'error' in oRefused && oRefused.error.startsWith('This course is still in outreach') && oRefused.href === null);
  const oMail = createOutcome(200, { href: '/admin/courses/c1?tab=setup', emailSent: false, emailError: 'Resend down' });
  check('made but the email failed → say so, with its Setup tab', 'error' in oMail && oMail.error.includes('Resend down') && oMail.href === '/admin/courses/c1?tab=setup');

  // The tracker's wording (mockup: Done / Waiting on <owner> / To do; "x of 7 · next: …")
  const fresh = status();
  check('nothing done → "0 of 7 · next: Agreements"', setupSummary(fresh) === '0 of 7 · next: Agreements', setupSummary(fresh));
  const r0 = stepRows(fresh, 'Dale Whitfield');
  check('the current step is Waiting, on the owner\'s first name', r0[0].word === 'Waiting' && r0[0].note === 'Waiting on Dale' && r0[0].current);
  check('later steps are To do (not mapped from internal states)', r0[1].word === 'To do' && r0[2].word === 'To do' && r0[6].word === 'To do' && r0.filter(x => x.current).length === 1);
  check('steps 4–6 (later, before counter mode) read Can wait, with "Comes with counter mode"', [3, 4, 5].every(i => r0[i].word === 'Can wait' && r0[i].note === COUNTER_MODE && r0[i].tone === 'neutral'));
  check('no other step reads Can wait', [0, 1, 2, 6].every(i => r0[i].word !== 'Can wait'));
  const mid = status({ setup: allCourse, agreementsSigned: true });
  check('two done → "2 of 7 · next: Get paid", both Done', setupSummary(mid) === '2 of 7 · next: Get paid' && stepRows(mid, 'Dale')[0].word === 'Done' && stepRows(mid, 'Dale')[1].word === 'Done');
  const stripe = status({ setup: allCourse, agreementsSigned: true, stripeStarted: true });
  check('Stripe reviewing → Waiting on Stripe', stepRows(stripe, 'Dale')[2].note === 'Waiting on Stripe' && waitingOn(stripe.progress, 'Dale') === 'Stripe');
  check('no owner name → "the owner"', stepRows(fresh, null)[0].note === 'Waiting on the owner');
  const live = status({ setup: allCourse, agreementsSigned: true, stripeActive: true }, true);
  check('live → "Live", Go live Done, nothing waiting', setupSummary(live) === 'Live' && stepRows(live, 'Dale')[6].word === 'Done' && !stepRows(live, 'Dale').some(x => x.current));

  // Email them a reminder: once per 24 hours (the route's rule), with the reason
  check('never reminded → can send', reminderBlocked(null, now) === null);
  const b = reminderBlocked('2026-12-03T10:00:00Z', now);
  check('reminded 7 hours ago → disabled, with when it went and when the next can', !!b && b.startsWith('Reminder sent Dec 3') && b.includes('another after Dec 4'), b);
  check('reminded 25 hours ago → can send', reminderBlocked('2026-12-02T16:00:00Z', now) === null);

  // Setup link rows: one per person, their newest link
  const L = (o: Partial<SetupLinkRow>): SetupLinkRow => ({ id: 'l', role: 'owner', email: 'd@x.example', staffId: null, sentAt: '2026-11-30T15:00:00Z', sentBy: null, openedAt: null, usedAt: null, expiresAt: '2026-12-07T15:00:00Z', revokedAt: null, state: 'sent', ...o });
  const rows = linkRows([
    L({ id: 'new', state: 'opened', sentAt: '2026-12-01T15:00:00Z', openedAt: '2026-12-02T15:00:00Z' }),
    L({ id: 'old', state: 'revoked', revokedAt: '2026-12-01T15:00:00Z' }),
    L({ id: 'm', role: 'manager', staffId: 's1', email: 'm@x.example' }),
  ], { name: 'Dale Whitfield', email: 'd@x.example' }, [{ id: 's1', name: 'Pat Moore' }]);
  check('owner first, newest link: "Sent Dec 1 · opened Dec 2"', rows[0].name === 'Dale Whitfield' && rows[0].role === 'Owner' && rows[0].text === 'Sent Dec 1 · opened Dec 2' && rows[0].tone === 'ok', rows[0]);
  check('a manager\'s unopened link: "Sent Nov 30 · not opened", amber', rows[1].name === 'Pat Moore' && rows[1].role === 'Manager' && rows[1].text === 'Sent Nov 30 · not opened' && rows[1].tone === 'warn' && rows.length === 2);
  check('used and expired links say so', linkRows([L({ state: 'used', usedAt: '2026-12-01T15:00:00Z' })], null, [])[0].text === 'Sent Nov 30 · used Dec 1' && linkRows([L({ state: 'expired' })], null, [])[0].tone === 'bad');
  check('an owner with no link: "Not sent"', linkRows([], { name: 'Dale', email: 'd@x.example' }, [])[0].text === 'Not sent');
  check('days waiting counts whole days since the setup started', daysSince('2026-11-30T15:00:00Z', now) === 3);

  // /admin/onboarding: the index only when the route is on
  const ob = read('src/app/admin/onboarding/page.tsx');
  check('/admin/onboarding: today\'s page always, with the index first only when on', ob.includes('<OnboardingContent v2={v2} />') && ob.includes('{v2 && <SetupIndex onIds={setV2Ids} />}') && ob.includes('setupV2On().then(setV2)'));
  check('one Filter button on Onboarding: with v2 on the old list\'s own Filter is not drawn', ob.includes('{!v2 && <div className={s.fwrap} ref={menuRef}>') && !ob.includes('{oldShown && <div className={s.fwrap}'));
  check('with v2 on, today\'s list keeps only the old setup: courses built the old way and inquiries mid-way through the old sheet', ob.includes("raw.rows.filter(r => (r.courseId ? !v2Ids.includes(r.courseId) : OLD_SHEET_STATUSES.includes(r.status ?? '')))"));
  const idx = read('src/app/admin/onboarding/SetupIndex.tsx');
  check('the index reads GET ?list=1 only: no per-course GETs, no directory lookups, no actions', idx.includes('loadSetupList()') && !idx.includes('loadSetupV2') && !idx.includes('directory') && !/method:\s*'(POST|PATCH|DELETE)'/.test(idx) && idx.includes('?tab=setup'));
  let listed = '';
  const lr = { courseId: 'c1', courseName: 'Wrenfield', done: 2, total: 7, nextStep: 'Get paid', waitingOn: 'Dale', startedAt: '2026-11-30T15:00:00Z', live: false };
  const got = await loadSetupList(async (u: string) => { listed = u; return { status: 200, json: async () => ({ courses: [lr] }) }; });
  check('list: GET ?list=1, { courses } (lib/setup-index rows)', listed === `${SETUP_API}?list=1` && got?.length === 1 && got[0].courseId === 'c1', listed);
  check('list: no courses key → null; 404 / error → null', (await loadSetupList(fake(200, [lr]))) === null && (await loadSetupList(fake(404))) === null && (await loadSetupList(async () => { throw new Error('x'); })) === null);
  check('index "Waiting on" is the API\'s (first name or Stripe), nothing when live', indexWaiting(lr) === 'Dale' && indexWaiting({ ...lr, waitingOn: 'Stripe' }) === 'Stripe' && indexWaiting({ ...lr, waitingOn: 'Owner' }) === 'Owner' && indexWaiting({ ...lr, live: true }) === null && indexWaiting({ ...lr, waitingOn: null }) === null);

  // Go live needs admin approval (Cam 2026-12-03): the owner's We're ready to go live shows as Ready to go live
  const rs = status({ setup: allCourse, agreementsSigned: true, stripeActive: true });
  const readyS = { ...rs, setup: { ...rs.setup, readyAt: '2026-12-03T15:00:00Z' } };
  const liveRow = stepRows(readyS, 'Dale Ruiz').find(r => r.key === 'live')!;
  check('ready: the Go live row waits on GreenReserve with the day, amber, no reminder', liveRow.word === 'Waiting' && liveRow.tone === 'warn' && liveRow.note === 'Ready to go live since Dec 3' && liveRow.current === false, liveRow);
  check('ready: the summary says Ready to go live; live wins', setupSummary(readyS) === 'Ready to go live' && setupSummary({ ...readyS, live: true }) === 'Live');
  check('not ready: the Go live row is as before', stepRows(rs, 'Dale').find(r => r.key === 'live')!.note !== 'Ready to go live since Dec 3');
  check('index: Ready to go live, Live, else x of 7', indexSetup({ ...lr, readyAt: '2026-12-03T15:00:00Z' }) === 'Ready to go live' && indexSetup({ ...lr, readyAt: '2026-12-03T15:00:00Z', live: true }) === 'Live' && indexSetup(lr) === '2 of 7' && !isReadyToGoLive(lr));
  check('index page uses indexSetup', idx.includes('label={indexSetup(r)}'));
  const tr = read('src/app/admin/courses/[id]/_parts/SetupV2Tracker.tsx');
  check('tracker: Set live only when ready, not live, Courses area + manager, through the course page\'s toggleActive(true)', tr.includes("st.key === 'live' && !d.live && d.setup.readyAt && canSetLive") && tr.includes("const canSetLive = canAct && admin.areas.includes('courses');") && tr.includes('await toggleActive(true);') && tr.includes('await v2.reload();') && !/fetch\(/.test(tr));

  // Design bans in the new files
  const files = ['src/app/admin/courses/[id]/_parts/SetupV2Tracker.tsx', 'src/app/admin/inquiries/[id]/CreateCourseButton.tsx', 'src/app/admin/onboarding/SetupIndex.tsx'];
  check('no rounded-xl/2xl/3xl, font-black, tracking-widest, gradients, emojis or placeholders', files.every(f => !/rounded-(xl|2xl|3xl)|font-black|tracking-widest|gradient|placeholder=|[\u{1F300}-\u{1FAFF}]/u.test(read(f))));

  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();

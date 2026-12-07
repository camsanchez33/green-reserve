// RETIRE-OLD-INQUIRY (Cam 2026-12-06: "Retire it"): every inquiry opens the one page per course; a course of the old
// setup-sheet era shows its sheet answers read-only and goes live through the same Set live approval as every course.
// Pure and source checks; the database side is scripts/course-path-db-test.ts.
//   npx tsx scripts/retire-old-inquiry-test.ts
import { readFileSync, existsSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { sheetAnswers, needsRows, sheetMoney, fromOurUploads } from '../src/lib/old-sheet';
import { pageFocus, hasOldParams, FOCUS_SECTIONS } from '../src/app/admin/inquiries/[id]/focus';
import { eventLine } from '../src/lib/course-path-server';
import { encodeResubmit } from '../src/lib/inquiry-status';

let failed = 0;
const check = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');
const walk = (d: string): string[] => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : []; });
const q = (s: string) => new URLSearchParams(s);

// ── The old layout is gone, and nothing renders it ──
check('the old record, its Create button and its call cards are deleted', !existsSync('src/app/admin/inquiries/[id]/InquiryRecord.tsx') && !existsSync('src/app/admin/inquiries/[id]/CreateCourseButton.tsx') && !existsSync('src/components/admin/InquiryCallCards.tsx'));
const users = [...walk('src/app'), ...walk('src/components'), ...walk('src/lib')].filter(f => /\bInquiryRecord\b|\bCreateCourseButton\b|\bInquiryCallCards\b/.test(read(f)));
check('no file imports or renders them', users.length === 0, users);
const page = read('src/app/admin/inquiries/[id]/page.tsx');
check('/admin/inquiries/[id] renders the one page for every inquiry, with no era branch', (page.match(/<CoursePath /g) ?? []).length === 1 && !/\.era\b/.test(page) && !/status === 404/.test(page));
const path = read('src/app/admin/inquiries/[id]/CoursePath.tsx');
check('the one page draws the old setup and the sheet answers for an old-era course, in place of the Setup stage', path.includes('{path.old && <OldSetup path={path} onDone={done} />}') && path.includes('{path.old && <SheetAnswers path={path} />}') && path.includes('{path.course && path.course.hasSetup && ('));
check('Back reads ‹ Pipeline; no admin page says Back to inquiries', path.includes("label: 'Pipeline'") && walk('src/app/admin').every(f => !read(f).includes('Back to inquiries')));
check('the course name shows as entered (no capitals forced on the one page’s title)', !/uppercase/.test(read('src/app/admin/onboarding/setup.module.css')) && path.includes('<h1>{path.name}</h1>'));

// ── Old addresses still work ──
check('?reply=1 → Write to them', pageFocus(q('reply=1')) === 'reply' && FOCUS_SECTIONS.reply[0] === 'Write to them');
check('?call=1 → the call guide (or Book a call)', pageFocus(q('call=1')) === 'call' && FOCUS_SECTIONS.call.includes('Call guide') && FOCUS_SECTIONS.call.includes('Book a call'));
check('?tab=sheet|notes|activity → that part of the page; the old board’s own tab and search go nowhere', pageFocus(q('tab=sheet')) === 'sheet' && pageFocus(q('tab=notes')) === 'notes' && pageFocus(q('tab=activity')) === 'activity' && pageFocus(q('tab=talking&q=pines')) === null && pageFocus(q('tab=lead')) === null);
check('every old parameter is taken off the address; a plain one is left alone', ['tab=lead', 'q=x', 'reply=1', 'call=1'].every(s => hasOldParams(q(s))) && !hasOldParams(q('')) && page.includes('router.replace(`/admin/inquiries/${encodeURIComponent(id)}`)'));

// ── Sheet answers: plain rows, the old record's words and rules ──
const sd = { holes: '27', layout27: 'three_9s', nine27Names: ['Red', '', 'Blue'], nine27CombosEnabled: ['Red+Blue'], nine27ComboNotes: { 'Red+Blue': 'weekends' }, greenFeeWeekday: '40', greenFeeWeekend: 0, twilightFee: '22.5', cancellationPolicy: 'no', description: 'Short', daysOpen: [], facilitiesV2: { lessons: true, lessonsProName: 'Pat', lessonsProPhone: '555', clubRental: true, clubRentalContact: 'Sam', eventSpace: true, eventSpaceContact: 'Lee', restaurantType: 'beverage_cart' }, teeSets: [{ name: 'Blue', color: 'blue', yardage: '6400', par: '72', rating: '71.2', slope: '128' }], passes: [{ type: 'resident_rate', name: 'Town', residentWeekday: '25' }], photos: ['https://x.public.blob.vercel-storage.com/inquiries/a.jpg', 'http://x.public.blob.vercel-storage.com/inquiries/b.jpg', 'https://evil.example/inquiries/c.jpg'], scorecardPhotos: ['https://x.public.blob.vercel-storage.com/other/c.jpg'] };
const a = sheetAnswers(JSON.stringify(sd), { courseType: 'public', full: true });
const row = (t: string, k: string) => a.sections.find(s => s.title === t)?.rows.find(r => r.k === k);
check('no sheet / an empty sheet / answers', sheetAnswers('', { courseType: '', full: true }).state === 'none' && sheetAnswers('{}', { courseType: '', full: true }).state === 'empty' && sheetAnswers('not json', { courseType: '', full: true }).state === 'empty' && a.state === 'in');
check('27 holes: nine names (a blank one named), combos with their note', row('Playability', 'Nine names')?.v === 'Red, Nine 2, Blue' && row('Playability', '18-hole combos offered')?.v === 'Red + Blue (weekends)');
check('money reads as the old record did ($40, $22.50, zero is nothing)', row('Green fees', 'Weekday green fee')?.v === '$40' && row('Green fees', 'Twilight rate')?.v === '$22.50' && sheetMoney(0) === '' && sheetMoney('$5') === '$5');
check('a must-have left empty shows Not provided; anything else empty is left out', row('Green fees', 'Weekend green fee')?.missing === true && !row('Green fees', 'Cart fee') && row('Tee sheet schedule', 'First tee time')?.missing === true);
check('no days ticked reads Every day; no cancellation policy says so', row('Tee sheet schedule', 'Days open')?.v === 'Every day' && !!row('Cancellation policy', 'Note')?.v.startsWith('No cancellation policy'));
check('tee sets and passes are one plain row each', row('Tee sets', 'Blue')?.v === 'blue · 6400 yards · par 72 · rating / slope 71.2 / 128' && row('Memberships and passes', 'Resident rate (no card): Town')?.v === 'Weekday $25');
check('facilities in plain words, the restaurant type named, not its code', !!row('Facilities', 'Has')?.v.includes('Beverage cart only') && !row('Facilities', 'Has')!.v.includes('beverage_cart'));
check('only our own uploads are linked (https, Vercel Blob, /inquiries/)', a.photos.length === 1 && a.scorecards.length === 0 && fromOurUploads(sd.photos[0]) && !fromOurUploads(sd.photos[1]) && !fromOurUploads(sd.photos[2]));
check('the build checklist: missing and too short', a.checks.find(c => c.label === 'Weekend green fee')?.state === 'missing' && a.checks.find(c => c.label === 'Course description')?.state === 'thin' && a.checks.find(c => c.label === 'Weekday green fee')?.state === 'present');
const v = sheetAnswers(JSON.stringify(sd), { courseType: 'public', full: false });
check('support and up see the sheet’s contacts; a viewer gets the rest without them', JSON.stringify(a).includes('Pat · 555') && JSON.stringify(a).includes('Sam') && !/Pat|555|Sam|Lee/.test(JSON.stringify(v.sections)) && v.sections.length === a.sections.length);
check('private-course member access only for a private course that answered it', !sheetAnswers(JSON.stringify({ memberRate: '20' }), { courseType: 'public', full: true }).sections.some(s => s.title === 'Member and public access') && sheetAnswers(JSON.stringify({ memberRate: '20' }), { courseType: 'private', full: true }).sections.some(s => s.title === 'Member and public access'));
check('needs: a call preference object, an old string answer, never [object Object]', JSON.stringify(needsRows(JSON.stringify({ callPreference: { times: ['Mornings'], days: ['Tue'] }, roundsPerMonth: '500_1500', blank: '' }))) === JSON.stringify([{ k: 'Good times for the call', v: 'Mornings, Tue' }, { k: 'Rounds per month', v: '500–1,500' }]) && needsRows('nope').length === 0);

// ── The interest form filled in again: never raw JSON on the timeline ──
const re = eventLine({ fromStatus: 'pending', toStatus: 'pending', actorName: encodeResubmit({ verified: true, phone: '+1555', greenFeeRange: '$40' }) }, true);
const reV = eventLine({ fromStatus: 'pending', toStatus: 'pending', actorName: encodeResubmit({ verified: true, phone: '+1555' }) }, false);
check('a re-submission reads in words, with which fields they sent (support+), never the payload', re?.text === 'They filled in the interest form again' && re.detail === 'Sent: Phone, Green fees' && !JSON.stringify(re).includes('+1555') && reV === null);

// ── Going live: the same approval as every course ──
const old = read('src/app/admin/inquiries/[id]/OldSetup.tsx');
const dialogs = read('src/app/admin/onboarding/SetupDialogs.tsx');
check('Set live sends what the Setup stage sends: PATCH course-detail active:true through step-up (the shared goLive())', old.includes("send('/api/admin/course-detail', 'PATCH', { courseId: path.course!.id, active: true, reviewed, bookingOpensAt }, true)") && dialogs.includes("send('/api/admin/course-detail', 'PATCH', { courseId: status.courseId, active: true, reviewed, bookingOpensAt }, true)"));
const review = read('src/app/admin/onboarding/GoLiveReview.tsx');
check('the same button and the same review box as v2 (Set live opens GoLiveReview: the checks Ready / Blocking, liveBlocked, then the email and what goes live)', (old.match(/>Set live</g) ?? []).length === 1 && old.includes('<GoLiveReview courseId={path.course!.id} name={path.name}') && dialogs.includes('<GoLiveReview courseId={status.courseId} name={name}') && ['D.liveBlocked', "label={c.ready ? 'Ready' : 'Blocking'}", 'A.title(name)'].every(w => review.includes(w)));
check('Set live shows only for a manager with the Courses area (course-detail PATCH’s gate), on a built course not live and not closed, once nothing blocks (as the Setup stage)', old.includes("const canSetLive = manager && courses; // PATCH course-detail's gate") && old.includes('{course && !live && open && gate && (') && old.includes('{canSetLive && gate.canGoLive && <div'));
check('the confirm is disabled until both real checks are ready; the rest is Can wait', review.includes("disabled={!ready || state !== 'in' || pageState !== 'in' || !inSync || behind}") && old.includes("{ key: 'agreement', label: 'Agreements signed', ready: gate.agreement }") && old.includes("{ key: 'stripe', label: 'Stripe connected', ready: gate.stripe }") && old.includes("'Page approved by the course'"));
const server = read('src/lib/course-path-server.ts');
const gateLib = read('src/lib/old-golive.ts');
check('readiness is the real gate: the same two calls goLiveGate makes, nothing else, read in one place', gateLib.includes('computeStripeGoLiveCheck(courseId), hasAcceptedAgreement(courseId)') && gateLib.includes('stripe: !(stripeCheck && !stripeCheck.ok)') && server.includes('oldGate(course.id)') && server.includes('canGoLive: g.stripe && g.agreement') && read('src/lib/course-golive.ts').includes('if (stripeCheck && !stripeCheck.ok) return') && read('src/lib/course-golive.ts').includes('if (!agreementOk) return'));
check('every list reads the same gate (Pipeline’s old rows, All inquiries, Overview’s queue, Today)', read('src/lib/new-setup.ts').includes('await oldGates(') && read('src/app/api/admin/inquiries/route.ts').includes('await oldGates(') && read('src/app/api/admin/onboarding/route.ts').includes('await oldGates('));
check('the old "approved their page — ready to go live" line is gone; the page’s line follows canGoLive', !walk('src/app/admin').some(f => read(f).includes('approved their page — ready to go live')) && path.includes('path.old.gate?.canGoLive ? P.say.oldReady : P.say.oldSetup'));
check('nothing on the page changes money, charging or Stripe: the only writes are the existing routes', (old.match(/send\('([^']+)'/g) ?? []).every(m => ["send('/api/admin/course-detail'", "send('/api/admin/inquiries'", "send('/api/admin/send-golive-reminder'"].includes(m)));

// ── Final review (Build 2026-12-06) ──
const route = read('src/app/api/admin/inquiries/route.ts');
const gone = ['mark_live', 'build_course', 'create_draft_course', 'resend_details', 'request_details', 'set_status', 'address_change', 'reply', 'mark_in_review', 'set_source', 'unsnooze', 'update_contact', 'resend_welcome', 'schedule_call', 'reschedule_call', 'save_call_draft', 'log_call', 'send_call_followup', 'send_call_invite', 'skip_call'];
check('the old-sheet actions with no caller are gone from /api/admin/inquiries', gone.every(a => !route.includes(`action === '${a}'`)), gone.filter(a => route.includes(`action === '${a}'`)));
const kept = ['start_talking', 'calcom_link', 'reject', 'apply_resubmit', 'dismiss_resubmit', 'set_expected_launch', 'add_touch', 'snooze', 'add_note', 'send_dashboard_access', 'restore'];
check('…the ones still called are kept', kept.every(a => route.includes(`action === '${a}'`)));
const callers = [...walk('src/app'), ...walk('src/components'), ...walk('src/lib')].filter(f => !f.endsWith('inquiries/route.ts'));
check('…and nothing in src sends a removed action to it', callers.every(f => read(f).split('\n').every(l => !l.includes('/api/admin/inquiries') || !gone.some(a => l.includes(`action: '${a}'`)))));
const rs = read('src/app/admin/inquiries/[id]/Resubmit.tsx');
check('a resent form is handled on the one page (Apply / Keep what we have, the existing actions)', rs.includes("run('apply_resubmit')") && rs.includes("run('dismiss_resubmit')") && path.includes('{open && path.resubmit && <Resubmit'));
check('the stage strip never says Seven steps for an old-era course', path.includes("s.key === 'setup' && path.old ? P.oldSetupHint : P.stageHint[s.key]"));
const chase = read('src/app/api/cron/chase-onboarding/route.ts');
check('the old chase asks only for what blocks (Stripe, the agreements), never a preview, and goes quiet when nothing is left for the owner', !/preview|Approve your page/i.test(chase) && chase.includes("'Connect payments with Stripe'") && chase.includes("reason: 'nothing for the owner: ours to set live'"));
check('Set live moves the linked inquiry from any open stage, not only building', read('src/app/api/admin/course-detail/route.ts').includes("status: { notIn: ['live', 'rejected', 'archived'] }"));
check('the list gate knows a live course', read('src/lib/old-golive.ts').includes('live: !!c?.active'));

// ── Look: plain rows, no pills or boxes ──
const newFiles = ['src/app/admin/inquiries/[id]/OldSetup.tsx', 'src/app/admin/inquiries/[id]/old-terms.ts', 'src/app/admin/inquiries/[id]/focus.ts'];
check('no pills, boxes, rounded-xl/2xl/3xl, font-black, tracking-widest, gradients, emojis or placeholders', newFiles.every(f => !/rounded-(xl|2xl|3xl)|font-black|tracking-widest|gradient|placeholder=|[\u{1F300}-\u{1FAFF}]|shadow-card|bg-white/u.test(read(f))));
check('every status word is a plain StatusDot (no filled pill)', (old.match(/<StatusDot /g) ?? []).every((_, i, all) => all.length > 0) && (old.match(/<StatusDot plain/g) ?? []).length === (old.match(/<StatusDot /g) ?? []).length - 1 && old.includes('<StatusDot status={gate.canGoLive ?'));

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);

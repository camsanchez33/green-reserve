// Onboarding v2, PRs 4+5: pins the owner's setup frame (/dashboard/setup) and the setup-link landing (/setup).
//   - the frame's seven step labels and its pages come from the one step list (SETUP_V2_STEPS), in order;
//   - each step-2 page renders the REAL component in a setup mode (imports and props), never a copy;
//   - page_done is sent only after the page's own save succeeded (continuePage, and the schedule's onSaved);
//   - Go live is the owner's alone in the UI;
//   - the pages are unreachable while the API 404s (the switch is off) and the switch is still off.
// Pure. Run: npx tsx scripts/setup-frame-test.ts
import { readFileSync, existsSync } from 'fs';
import { SETUP_V2_STEPS } from '../src/lib/setup-steps';
import { SETUP_V2_ON } from '../src/lib/onboarding-switch';
import { FRAME_PAGES, framePages, STEP_LABELS, COURSE_PAGES, continuePage, continueAction, showGoLiveButton, startPage, firstOpenPage, pageOpen, pagePassed, lockReason, READY_LABEL, type FrameView, type FramePageId } from '../src/components/dashboard/setup/setup-pages';
import type { PageKey, StepKey } from '../src/lib/setup-steps';

/** A frame view with the given step states and done pages (the rest 'todo', not done). */
const ALL5: PageKey[] = ['basics', 'rates', 'cancel', 'look', 'extras'];
function view(states: Partial<Record<StepKey, 'done' | 'waiting' | 'todo' | 'later'>>, done: PageKey[] = []): FrameView {
  const keys: StepKey[] = ['agreements', 'course', 'paid', 'counters', 'pins', 'devices', 'live'];
  const st = { counters: 'later', pins: 'later', devices: 'later', ...states } as Record<StepKey, 'done' | 'waiting' | 'todo' | 'later'>;
  return { live: false, progress: { steps: keys.map(k => ({ key: k, state: st[k] ?? 'todo', pages: [] })), done: 0, total: 7, next: null, goLive: [], canGoLive: false },
    pages: Object.fromEntries(done.map(p => [p, true])), hasMemberships: null, runsEvents: null, counters: null, pinsJustMe: false, devices: [], fix: {}, canPressGoLive: false, waitingForApproval: false };
}
import { FIX_PAGE } from '../src/lib/setup-owner';
import { shellPathKey } from '../src/components/dashboard/shell-paths';

let failed = 0;
const check = (name: string, ok: boolean, info?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || info === undefined ? '' : `  ${JSON.stringify(info)}`}`); if (!ok) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');

const frame = read('src/components/dashboard/setup/SetupFrame.tsx');
const rail = read('src/components/dashboard/setup/SetupRail.tsx');
const course = read('src/components/dashboard/setup/CoursePages.tsx');
const other = read('src/components/dashboard/setup/OtherPages.tsx');
const pw = read('src/components/dashboard/setup/SetupPassword.tsx');
const setupPage = read('src/app/setup/page.tsx');
const courseArea = read('src/components/dashboard/settings/CourseArea.tsx');
const payments = read('src/components/dashboard/settings/PaymentsArea.tsx');
const buckets = read('src/components/dashboard/settings/RangeBuckets.tsx');
const editor = read('src/components/dashboard/schedule/ScheduleEditor.tsx');

// ── The seven steps, from the one list ──
check('the rail\'s seven labels are SETUP_V2_STEPS\'s, in order', STEP_LABELS.join('|') === SETUP_V2_STEPS.map(s => s.label).join('|') && STEP_LABELS.length === 7);
check('the rail draws its steps from SETUP_V2_STEPS (no list of its own)', rail.includes('SETUP_V2_STEPS.map((s, i)') && !/'Managers and counter PINs'/.test(rail) && !/'Get paid'/.test(frame + rail));
check('the frame\'s pages, in order', FRAME_PAGES.map(p => p.id).join() === 'agreements,basics,rates,cancel,look,extras,paid,counters,tabs,pins,devices,live', FRAME_PAGES.map(p => p.id));
check('every page is labelled from the step list', FRAME_PAGES.every(p => { const s = SETUP_V2_STEPS[p.stepIndex]; return s.pages.length ? s.pages.some(x => x.key === p.id && x.label === p.label) : s.label === p.label; }));
// READER-1: the reader row's Fix is "Your card reader", a page only while the setup API returns one (framePages(true)).
check('every Go live Fix lands on a page of the frame', Object.values(FIX_PAGE).every(t => framePages(true).some(p => p.id === t)) && Object.entries(FIX_PAGE).every(([k, t]) => k === 'reader' || FRAME_PAGES.some(p => p.id === t)), FIX_PAGE);
// SETUP-ORDER with SETUP-COUNTERS-FORMS: before counter mode steps 4–6 are 'later' until every page of the step is
// answered, then 'done' (lib/setup-steps). Either way they never hold the order up.
{
  const base = { agreements: 'done', course: 'done', paid: 'done' } as const;
  const unanswered = view(base, ALL5);
  const half = view(base, [...ALL5, 'counters']); // Your counters answered, Tabs not: the step is still 'later'
  const answered = view({ ...base, counters: 'done', pins: 'done', devices: 'done' }, [...ALL5, 'counters', 'tabs', 'pins', 'devices']);
  const mixed = view({ ...base, counters: 'done' }, [...ALL5, 'counters', 'tabs']); // step 4 answered, 5 and 6 not
  const c456: FramePageId[] = ['counters', 'tabs', 'pins', 'devices'];
  check('steps 4–6 unanswered (later): every page passed, Go live open', c456.every(p => pagePassed(unanswered, p)) && firstOpenPage(unanswered) === 'live');
  check('…half answered (still later): passed, Go live open', c456.every(p => pagePassed(half, p)) && firstOpenPage(half) === 'live');
  check('…answered (done): passed, open to go back and edit, Go live open', c456.every(p => pagePassed(answered, p) && pageOpen(answered, p)) && firstOpenPage(answered) === 'live' && lockReason(answered, 'counters') === null);
  check('…step 4 answered, 5 and 6 not: still nothing held up', c456.every(p => pagePassed(mixed, p)) && firstOpenPage(mixed) === 'live' && pageOpen(mixed, 'devices'));
  check('…and they still wait their turn behind step 2 and Get paid', !pageOpen(view({ agreements: 'done', counters: 'done' }, ['counters', 'tabs']), 'counters') && firstOpenPage(view({ agreements: 'done', course: 'done', counters: 'done' }, [...ALL5, 'counters', 'tabs'])) === 'paid');
  check('once counter mode is built (todo, not later) an unanswered page of steps 4–6 does hold Continue', lockReason(view({ ...base, counters: 'todo', pins: 'todo', devices: 'todo' }, ALL5), 'counters') === 'Finish this page first.');
  // #778: with counter mode on, Continue names what is missing on Team → Counters.
  const on = (g: FrameView['counterGaps']): FrameView => { const v = view({ ...base, counters: 'done', pins: 'todo', devices: 'todo' }, [...ALL5, 'counters', 'tabs']); return { ...v, progress: { ...v.progress, countersBuilt: true }, counterGaps: g }; };
  check('#778 counter mode on: Continue on PINs says how many counters have no PIN', lockReason(on({ counters: 3, noTabs: 0, noPin: 2, noTablet: 3 }), 'pins') === '2 of your 3 counters have no PIN yet. Give each one a PIN on Team → Counters.');
  check('#778 …no counters at all: Continue sends them to make them', lockReason({ ...on({ counters: 0, noTabs: 0, noPin: 0, noTablet: 0 }), pages: Object.fromEntries(ALL5.map(p => [p, true])) }, 'counters') === 'Make your counters first, on Team → Counters.');
}
check('a steps 4–6 answer updates the frame\'s ref with its state (the order rule reads the ref)', /setView\(r\.data\); viewRef\.current = r\.data;\s*return null;/.test(frame));
check('Stripe\'s return (?step=paid) opens Get paid once step 2 is done', startPage(view({ agreements: 'done', course: 'done' }, ALL5), 'paid') === 'paid');
check('the rail says Optional (never a bare Can wait, Cam 2026-12-07) for an unanswered step counter mode will bring', rail.includes("st?.state === 'later'") && rail.includes('>Optional<') && !rail.includes('Can wait'));
check('the rail shows "x of 7 done" from the API\'s progress', rail.includes('{done} of {total} done') && frame.includes('done={view.progress.done} total={view.progress.total}'));
check('Back is an arrow with a label, not a word', frame.includes('aria-label="Back"') && frame.includes('<ArrowLeft />'));

// ── Step 2 renders the real components in their setup mode ──
check('Course basics = the setup-only BasicsPage rows (SETUP-LAYOUT)', course.includes("from './BasicsPage'") && course.includes("if (page === 'basics') return <BasicsPage ctx={ctx} />;"));
check('Logo and photos = the setup rows (LookPage)', course.includes('<LookPage ctx={ctx} />'));
check('Cancellations and no-shows = the setup-only CancelPage rows (SETUP-LAYOUT)', course.includes("from './CancelPage'") && course.includes("if (page === 'cancel') return <CancelPage ctx={ctx} />;"));
check('Rates and tee times = the Schedule editor in setup mode, and nothing else (AMENITIES-2: range balls live under Amenities)', course.includes("from '@/components/dashboard/schedule/ScheduleEditor'") && course.includes("if (page === 'rates') return <ScheduleEditor setup={{ onSaved, onDirty: onScheduleDirty }} />;") && !course.includes('RangeBallsSetup'));
check('AMENITIES-2: one place for range balls — the RangeBallsSetup card is gone, the buckets sit under Amenities → Driving range', !existsSync('src/components/dashboard/setup/RangeBallsSetup.tsx') && courseArea.includes('<RangeBuckets />'));
check('AMENITIES-2: no "Sell range balls with tee times" / "Offer them on your booking page" option left for owners', !/Sell range balls with tee times|Offer them on your booking page|sellRangeOnline/.test([buckets, courseArea, course, frame].join('\n').split('\n').filter(l => !/^\s*(\/\/|\*)/.test(l)).join('\n')));
check('the Schedule page renders the same editor (no fork)', read('src/app/dashboard/schedules/page.tsx').includes('<ScheduleEditor />') && existsSync('src/components/dashboard/schedule/ScheduleEditor.tsx'));
check('no forked copies: the setup files define none of the real components', !/function (CourseArea|PaymentsArea|RangeBuckets|ScheduleEditor|SignAgreements)\b/.test(course + other + frame));
check('setup mode, CourseArea: basics shows Name and location + Facilities; look shows Booking Page; no Status, type, year or gift rows', courseArea.includes("setup === 'look' ? g === 'page' : g !== 'page'") && courseArea.includes('{!setup && <Row id="identity-status"') && courseArea.includes('{!setup && <Row id="page-type"') && courseArea.includes('{!setup && <Row id="page-gift"'));
check('setup mode, PaymentsArea: only Cancellations (no tax, register, links)', payments.includes('{ctx.owner && !setup && (') && payments.includes('{!setup && <Group id="register"') && payments.includes('{!setup && <p className="text-[13px] text-ink-soft">Prices are on'));
check('setup mode, Cancellations keeps describePolicy()\'s lines live', payments.includes('t.lines.map((l, i) => <li key={i}>{l}</li>)'));
check('RangeBuckets: the same list in setup and Settings, under "Range buckets you sell", with no switch', buckets.includes('Range buckets you sell') && !buckets.includes('type="checkbox"'));
// SETUP-RATES (Cam 2026-12-12): setup renders setupBody (the cards), never the tabbed body; scripts/setup-rates-test.ts pins it.
const setupBody = editor.slice(editor.indexOf('const setupBody = ('), editor.indexOf('const body = ('));
check('setup mode, ScheduleEditor: no Promotions or Demand pricing, no member or resident rows', setupBody.length > 0 && !/Promotions|DemandLocked|LastMinuteDeals|SlidingTabs/.test(setupBody) && setupBody.includes('showMember={false} showResident={false}') && editor.includes('{setupBody}</> : (') && editor.includes('const showMember = !setup &&') && editor.includes('const showResident = !setup &&'));
check('Agreements renders SignAgreements', frame.includes("import SignAgreements from '@/components/dashboard/SignAgreements'") && frame.includes('<SignAgreements onSigned='));
check('Get paid uses the Stripe connect route with from=setup', other.includes("'/api/operator/stripe/connect?from=setup'"));
check('the extras page posts its two switches', frame.includes("action: 'extras', hasMemberships: answers.mem, runsEvents: answers.ev"));

// ── page_done comes after the save ──
(async () => {
  const calls: string[] = [];
  await continuePage('rates', { save: async () => { calls.push('save'); return null; }, markDone: async id => { calls.push(`done:${id}`); return null; } });
  check('continuePage: the page\'s save first, then page_done', calls.join() === 'save,done:rates', calls);
  const c2: string[] = [];
  const e = await continuePage('cancel', { save: async () => { c2.push('save'); return 'Refused'; }, markDone: async id => { c2.push(`done:${id}`); return null; } });
  check('continuePage: a failed save never sends page_done, and its words come back', e === 'Refused' && c2.join() === 'save', c2);
  const e3 = await continuePage('basics', { markDone: async () => 'Add the course’s name and full address first.' });
  check('continuePage: the server\'s 409 comes back to show at the button', e3 === 'Add the course’s name and full address first.');
  const c4: string[] = [];
  await continuePage('paid', { markDone: async id => { c4.push(id); return null; } });
  check('continuePage: a one-fact page sends nothing', c4.length === 0);
  check('page_done for the four pages, extras for the switches', COURSE_PAGES.map(continueAction).join() === 'page_done,page_done,page_done,page_done,extras');
  check('the schedule calls onSaved only after its own PUT came back with the rows', /setRows\(r\.data\);\n\s*setup\?\.onSaved\?\.\(\);/.test(editor));
  check('the frame stamps page_done from the schedule\'s onSaved and from a settings save that succeeded', frame.includes('onSaved={savedOn}') && /if \(!e\) \{.*savedOn\(\);/.test(frame) && frame.includes("{ action: 'page_done', page: id }"));
  check('the 409 shows inline at the button', frame.includes('<p role="alert" className="flex-1 text-[13px] text-bad">{err}</p>'));

  // ── We're ready to go live is the owner's; GreenReserve sets the course live (Cam 2026-12-03) ──
  check('ready button: owner only, never once live, never once pressed', showGoLiveButton(true, false) && !showGoLiveButton(false, false) && !showGoLiveButton(true, true) && !showGoLiveButton(true, false, true));
  check('the frame decides the button from the login (owner = not staff) and posts ready, never go_live', frame.includes('showGoLiveButton(owner, view.live, view.waitingForApproval)') && frame.includes('const owner = access.loaded && !access.isStaff;') && frame.includes("action: 'ready'") && !frame.includes("'go_live'"));
  check('the button reads We’re ready to go live, never Go live', READY_LABEL === 'We’re ready to go live' && frame.includes("{isLive ? READY_LABEL : 'Continue'}") && !frame.includes("'Go live' : 'Continue'"));
  check('ready\'s refusal shows inline', /action: 'ready'[\s\S]{0,200}if \(!r\.ok\) \{ setErr\(r\.error\)/.test(frame));
  check('once pressed, the page says it went to GreenReserve, with a StatusDot word and no button', other.includes('if (view.waitingForApproval) return (') && other.includes('<StateWord tone="neutral">Waiting for GreenReserve</StateWord>') && other.includes('Sent to GreenReserve. We’ll check everything and set you live.') && !other.includes('within a day'));
  check('the checklist reads Ready / Blocking / Can wait from the API with a Fix link', other.includes('view.progress.goLive.map') && other.includes('<StateWord tone={lineTone(r.line)}>{r.line}</StateWord>') && other.includes('>Fix</button>'));
  check('states are <StatusDot> plus plain text, never a pill: Ready green, Blocking red, Can wait neutral (amber is soon/close)', other.includes("(line === 'Ready' ? 'ok' : line === 'Blocking' ? 'bad' : 'neutral')") && other.includes("neutral: 'text-ink-muted'") && other.includes('<StatusDot status={tone} />') && !/<StatusDot[^>]*label=/.test(other + rail + frame) && !/status="warn"|text-warn/.test(other + rail));
  check('the rail\'s Optional is the same neutral', rail.includes('text-ink-muted whitespace-nowrap">Optional</span>'));
  check('the ready button is pressable only when the server says so (canPressGoLive: first go-live, nothing Blocking, not pressed)', frame.includes('const disabled = isLive && !view.canPressGoLive;'));
  check('Logo and photos\' Continue stamps its page (no override)', !frame.includes("id === 'look' ? null"));

  // ── Reachable only when the API says so ──
  check('the frame goes to /dashboard when the setup API answers 404', frame.includes("if (r.status === 404) { router.replace('/dashboard'); return null; }"));
  check('/setup is not found while the switch is off, and on an API 404', setupPage.includes('if (!setupV2Switch.isOn()) notFound();') && pw.includes("if (status === 404) setSt({ k: 'gone' })") && pw.includes("if (st.k === 'gone') return <NotFound />;"));
  check('/setup: reset-password\'s rules and hint, a way to ask for a new link from lib/contact', pw.includes('validatePasswordStrength(pw)') && pw.includes('{PASSWORD_REQUIREMENTS_HINT}') && pw.includes('mailto:${ADMIN_EMAIL}') && !/@greenreserve\.app/.test(pw));
  check('/setup goes only where the server says, inside the dashboard', pw.includes("data.redirect.startsWith('/dashboard/')"));
  check('the frame draws its own rail: /dashboard/setup is not a shell page', shellPathKey('/dashboard/setup') === null);
  check('the login redirect into the frame is not wired here (PR 7)', !read('src/middleware.ts').includes('/dashboard/setup'));
  check('SETUP_V2_ON is on (Cam 2026-12-03, Turn it on now)', SETUP_V2_ON === true);
  check('no "drawer" on the new pages', !/drawer/i.test(frame + rail + course + other + pw));

  // ── Review of e0be0b964 ──
  check('every page change reloads the course, so no page opens on a stale copy', /const go = useCallback\(\(want: FramePageId\) => \{[\s\S]*?loadForm\(\);\n  \}, \[router, fb, loadForm, passFor\]\);/.test(frame));
  check('/setup: no serif course line above the title; the course is in the h1', !pw.includes('font-serif text-[15px]') && pw.includes('`Choose a password for ${name}`'));
  // ── SETUP-LINK-CODE (Cam 2026-12-07: "set your password and start your setup … we sent a verification code") ──
  check('/setup opens on "Set your password and start your setup" with Send me a code, not the password form', pw.includes("useState<Step>('start')") && pw.includes("'Set your password and start your setup'") && pw.includes("'Send me a code'") && pw.includes("{st.k === 'ready' && step === 'password' && ("));
  check('/setup never sends a code on load: only the form\'s submit and Send a new code call it', (pw.match(/sendCode\(/g) || []).length === 3 && pw.includes("step === 'start' ? sendCode()") && pw.includes('onClick={() => sendCode(true)}') && !/useEffect\([^]*?\/api\/setup\/code[^]*?\}, \[token\]\);/.test(pw));
  check('/setup posts only the token (and the code): no address leaves the page', pw.includes("post('/api/setup/code', { token })") && pw.includes("post('/api/setup/verify', { token, code })") && !/post\('\/api\/setup\/[a-z]+', \{[^}]*email/.test(pw));
  check('/setup shows the masked address the server gave, in the shared code box', pw.includes('<CodeInput id="setup-code"') && pw.includes('{to}</span>'));
  check('/setup: a wrong code stays on the code step; a refused link shows the link answer', pw.includes("if (status === 400 && data.wrongCode !== true) { setSt({ k: 'bad'") && pw.includes("if (status === 400 && data.needCode === true) { setStep('start');"));
  check('Cancellations is stamped only by Continue (not by a save)', frame.includes("id !== 'extras' && id !== 'cancel' && stampsPage(id)"));
  check('a manager moves past Cancellations, and past Rates without schedule.edit, without page_done', frame.includes("!(id === 'cancel' && !owner) && !(id === 'rates' && !access.can('schedule.edit'))") && frame.includes('markDone: id => (stampsPage(id) ? markDone(id) : Promise.resolve(null))'));
  check('the two switches send one answer at a time (busy guard, switches disabled meanwhile, rolled back on failure)', frame.includes('if (extrasBusy) return;') && frame.includes('if (e) { setErr(e); setExtras(was); }') && course.includes('disabled={!canEdit || busy}'));
  check('a failed settings load shows the error with Try again, not a skeleton forever', frame.includes('formErr ? <FormError message={formErr} onRetry={loadForm} />') && frame.includes('>Try again</button>'));

  // ── Re-review of 80378e46b ──
  check('Rates asks for Review and save only of a login that can edit the schedule', frame.includes("if (page === 'rates' && schedDirty && access.can('schedule.edit'))"));
  check('a failed access load shows an error with Try again', frame.includes('{access.failed && <FormError message='));
  check('loadForm keeps only the newest read; a merged save outdates reads in flight', frame.includes('const seq = ++formSeq.current;') && frame.includes('if (seq !== formSeq.current) return;') && frame.includes("setForm(f => ({ ...f, ...p })); loadForm();"));

  // ── SETUP-ORDER (Cam 2026-12-07: "if someone didnt fill something out they shouldnt be able to move forward") ──
  const none = view({});
  check('order: nothing signed → only Agreements is open; Course basics and on are not', firstOpenPage(none) === 'agreements' && pageOpen(none, 'agreements') && !pageOpen(none, 'basics') && !pageOpen(none, 'live'));
  check('order: Agreements is mandatory, Continue says so', lockReason(none, 'agreements') === 'Sign the agreements first.');
  const signed = view({ agreements: 'done' });
  check('order: signed → Course basics opens, Rates waits for it', firstOpenPage(signed) === 'basics' && !pageOpen(signed, 'rates') && lockReason(signed, 'basics') === 'Finish this page first.');
  const two = view({ agreements: 'done' }, ['basics', 'rates']);
  check('order: done pages stay open to go back; the first page not done is open; later pages are not', pageOpen(two, 'basics') && pageOpen(two, 'rates') && pageOpen(two, 'cancel') && !pageOpen(two, 'look'));
  check('order: a link to a page further on lands on the first page not done', startPage(two, 'extras') === 'cancel' && startPage(two, 'basics') === 'basics' && startPage(two, null) === 'cancel');
  const atPaid = view({ agreements: 'done', course: 'done' }, ALL5);
  check('order: Get paid is mandatory — not connected, nothing after it opens', firstOpenPage(atPaid) === 'paid' && !pageOpen(atPaid, 'live') && lockReason(atPaid, 'paid') === 'Connect with Stripe and send your details first.');
  const reviewing = view({ agreements: 'done', course: 'done', paid: 'waiting' }, ALL5);
  check('order: details sent and Stripe reviewing → Get paid is passed (activation is a Go live check only)', pagePassed(reviewing, 'paid') && pageOpen(reviewing, 'live') && lockReason(reviewing, 'paid') === null);
  check('order: steps that come with counter mode never hold anything up', firstOpenPage(reviewing) === 'live' && pagePassed(reviewing, 'counters' as FramePageId));
  const pass = (id: FramePageId) => id === 'cancel' || id === 'paid';
  check('order: a login that can\'t finish a page (a manager on Cancellations or Get paid) moves past it', pageOpen(two, 'look', pass) && !pageOpen(two, 'look'));
  check('order: the frame opens on startPage with who this login is, refuses a locked page in go(), and Continue checks the lock', frame.includes("startPage(view, params.get('step'), passFor)") && frame.includes('!pageOpen(v, want, passFor) ? firstOpenPage(v, passFor) : want') && frame.includes('const locked = viewRef.current ? lockReason(viewRef.current, page, passFor) : null;'));
  check('order: a link to a locked page shows the page the owner is really on', frame.includes("router.replace(`/dashboard/setup?step=${first}`"));
  check('order: the rail lists locked steps and pages muted, not as buttons', rail.includes("const locked = !!st && st.open === false;") && rail.includes("st?.pagesOpen?.[p.id] === false") && rail.includes('aria-disabled'));
  check('Get paid says Stripe is reviewing and lets them carry on', other.includes('Stripe is reviewing your details. You can carry on'));
  check('a save that went through clears Continue\'s last refusal (the address gate clears at once)', frame.includes("loadForm(); setErr(''); savedOn();"));

  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})();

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
import { FRAME_PAGES, STEP_LABELS, COURSE_PAGES, continuePage, continueAction, showGoLiveButton, startPage, READY_LABEL, type FrameView } from '../src/components/dashboard/setup/setup-pages';
import { FIX_PAGE } from '../src/lib/setup-owner';
import { shellPathKey } from '../src/components/dashboard/shell-paths';

let failed = 0;
const check = (name: string, ok: boolean, info?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || info === undefined ? '' : `  ${JSON.stringify(info)}`}`); if (!ok) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');

const frame = read('src/components/dashboard/setup/SetupFrame.tsx');
const rail = read('src/components/dashboard/setup/SetupRail.tsx');
const course = read('src/components/dashboard/setup/CoursePages.tsx');
const other = read('src/components/dashboard/setup/OtherPages.tsx');
const range = read('src/components/dashboard/setup/RangeBallsSetup.tsx');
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
check('every Go live Fix lands on a page of the frame', Object.values(FIX_PAGE).every(t => FRAME_PAGES.some(p => p.id === t)), FIX_PAGE);
check('Stripe\'s return (?step=paid) opens Get paid', startPage({ progress: { next: { key: 'course' } }, pages: {} } as unknown as FrameView, 'paid') === 'paid');
check('the rail says Optional (never a bare Can wait, Cam 2026-12-07) for an unanswered step counter mode will bring', rail.includes("st?.state === 'later'") && rail.includes('>Optional<') && !rail.includes('Can wait'));
check('the rail shows "x of 7 done" from the API\'s progress', rail.includes('{done} of {total} done') && frame.includes('done={view.progress.done} total={view.progress.total}'));
check('Back is an arrow with a label, not a word', frame.includes('aria-label="Back"') && frame.includes('<ArrowLeft />'));

// ── Step 2 renders the real components in their setup mode ──
check('Course basics = CourseArea setup="basics"', course.includes("from '@/components/dashboard/settings/CourseArea'") && course.includes('<CourseArea ctx={ctx} setup="basics" />'));
check('Logo and photos = CourseArea setup="look"', course.includes('<CourseArea ctx={ctx} setup="look" />'));
check('Cancellations and no-shows = PaymentsArea setup', course.includes("from '@/components/dashboard/settings/PaymentsArea'") && course.includes('<PaymentsArea ctx={ctx} setup />'));
check('Rates and tee times = the Schedule editor in setup mode, with Range balls under it', course.includes("from '@/components/dashboard/schedule/ScheduleEditor'") && course.includes('<ScheduleEditor setup={{ onSaved, onDirty: onScheduleDirty }} />') && course.includes('<RangeBallsSetup onSaved={onSettingsSaved} />'));
check('Range balls = the real RangeBuckets in setup mode, plus the sellRangeOnline switch', range.includes("from '@/components/dashboard/settings/RangeBuckets'") && range.includes('<RangeBuckets setup />') && range.includes('Offer them on your booking page with tee times') && range.includes('sellRangeOnline: true'));
check('the Schedule page renders the same editor (no fork)', read('src/app/dashboard/schedules/page.tsx').includes('<ScheduleEditor />') && existsSync('src/components/dashboard/schedule/ScheduleEditor.tsx'));
check('no forked copies: the setup files define none of the real components', !/function (CourseArea|PaymentsArea|RangeBuckets|ScheduleEditor|SignAgreements)\b/.test(course + other + range + frame));
check('setup mode, CourseArea: basics shows Name and location + Facilities; look shows Booking Page; no Status, type, year or gift rows', courseArea.includes("setup === 'look' ? g === 'page' : g !== 'page'") && courseArea.includes('{!setup && <Row id="identity-status"') && courseArea.includes('{!setup && <Row id="page-type"') && courseArea.includes('{!setup && <Row id="page-gift"'));
check('setup mode, PaymentsArea: only Cancellations (no tax, register, links)', payments.includes('{ctx.owner && !setup && (') && payments.includes('{!setup && <Group id="register"') && payments.includes('{!setup && <p className="text-[13px] text-ink-soft">Prices are on'));
check('setup mode, Cancellations keeps describePolicy()\'s lines live', payments.includes('t.lines.map((l, i) => <li key={i}>{l}</li>)'));
check('setup mode, RangeBuckets: no heading line or own checkbox', buckets.includes('{!setup && <h4') && buckets.includes('{!setup && <label'));
check('setup mode, ScheduleEditor: no Promotions or Demand pricing, no member or resident rows', editor.includes("const SETUP_TABS: Tab[] = ['rounds', 'hours', 'closed'];") && editor.includes("{tab === 'promos' && !setup && <>") && editor.includes("{tab === 'demand' && !setup && <DemandLocked") && editor.includes('const showMember = !setup &&') && editor.includes('const showResident = !setup &&'));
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
  check('no "drawer" on the new pages', !/drawer/i.test(frame + rail + course + other + range + pw));

  // ── Review of e0be0b964 ──
  check('Range balls saves reach the frame\'s copy of the course (CoursePage passes the frame\'s callback through)', frame.includes('onSettingsSaved={mergeSaved}') && frame.includes('const mergeSaved = useCallback((p: Course) => { formSeq.current++; setForm(f => ({ ...f, ...p })); }, []);') && course.includes('<RangeBallsSetup onSaved={onSettingsSaved} />') && range.includes('onSaved?.(body);'));
  check('every page change reloads the course, so no page opens on a stale copy', /const go = useCallback\(\(id: FramePageId\) => \{[\s\S]*?loadForm\(\);\n  \}, \[router, fb, loadForm\]\);/.test(frame));
  const { sellsRangeBalls, answerBody } = await import('../src/components/dashboard/setup/RangeBallsSetup');
  check('Range balls shows Yes only for a range whose balls are sold, not because a bucket exists', sellsRangeBalls({ hasDrivingRange: true, rangeBallsFree: false }) && !sellsRangeBalls({ hasDrivingRange: true, rangeBallsFree: true }) && !sellsRangeBalls({ hasDrivingRange: false, rangeBallsFree: false }) && !range.includes('buckets.some(b => b.active) ? true'));
  const fl = (o: Partial<{ hasDrivingRange: boolean; rangeBallsFree: boolean; sellRangeOnline: boolean; ownerLogin: boolean; active: boolean }>) => ({ hasDrivingRange: false, rangeBallsFree: true, sellRangeOnline: false, ownerLogin: true, buckets: o.active ? [{ active: true }] : [], ...o });
  check('Yes saves a selling range, online for the owner', JSON.stringify(answerBody(true, fl({}))) === JSON.stringify({ hasDrivingRange: true, rangeBallsFree: false, sellRangeOnline: true }) && !('sellRangeOnline' in answerBody(true, fl({ ownerLogin: false }))));
  check('No: off online, and no range only when no bucket is on sale (buckets on sale are never hidden)', JSON.stringify(answerBody(false, fl({ hasDrivingRange: true, rangeBallsFree: false, sellRangeOnline: true }))) === JSON.stringify({ sellRangeOnline: false, hasDrivingRange: false }) && JSON.stringify(answerBody(false, fl({ hasDrivingRange: true, rangeBallsFree: false, sellRangeOnline: true, active: true }))) === JSON.stringify({ sellRangeOnline: false }));
  check('an answer shows only after its save went through; the chosen answer again does nothing', range.includes('if (!f || busy || sells === yes) return;') && range.includes('if (Object.keys(body).length && !(await save(body))) return;') && /return;[^\n]*\n\s*setF\(\{ \.\.\.cur, \.\.\.body \}\);\n\s*setSells\(yes\);/.test(range));
  check('/setup: no serif course line above the title; the course is in the h1', !pw.includes('font-serif text-[15px]') && pw.includes('`Choose a password for ${name}`'));
  check('Cancellations is stamped only by Continue (not by a save)', frame.includes("id !== 'extras' && id !== 'cancel' && stampsPage(id)"));
  check('a manager moves past Cancellations, and past Rates without schedule.edit, without page_done', frame.includes("!(id === 'cancel' && !owner) && !(id === 'rates' && !access.can('schedule.edit'))") && frame.includes('markDone: id => (stampsPage(id) ? markDone(id) : Promise.resolve(null))'));
  check('the two switches send one answer at a time (busy guard, switches disabled meanwhile, rolled back on failure)', frame.includes('if (extrasBusy) return;') && frame.includes('if (e) { setErr(e); setExtras(was); }') && course.includes('disabled={!canEdit || busy}'));
  check('a failed settings load shows the error with Try again, not a skeleton forever', frame.includes('formErr ? <FormError message={formErr} onRetry={loadForm} />') && frame.includes('>Try again</button>'));

  // ── Re-review of 80378e46b ──
  const R = await import('../src/components/dashboard/setup/RangeBallsSetup');
  const flags = (o: Partial<import('../src/components/dashboard/setup/RangeBallsSetup').Flags> = {}) => ({ hasDrivingRange: true, rangeBallsFree: false, sellRangeOnline: true, ownerLogin: true, buckets: [] as { active: boolean }[], ...o });
  check('a manager\'s No while buckets are online: nothing saved, Yes stays, the owner line shows', R.planNo(flags({ ownerLogin: false, buckets: [{ active: true }] })).blocked === true && R.OWNER_ONLY_OFFLINE === 'Only the owner can take them off your booking page.' && range.includes('if (r.plan.blocked) { setNote(OWNER_ONLY_OFFLINE); return; }') && range.includes('{note && <p'));
  check('a manager\'s No with nothing online is allowed', R.planNo(flags({ ownerLogin: false, sellRangeOnline: false })).blocked === false);
  const added = await R.answerNo(async () => flags({ buckets: [{ active: true }] }));
  check('No reads the list again: a bucket added after the page loaded keeps hasDrivingRange', !('error' in added) && !added.plan.blocked && !('hasDrivingRange' in added.plan.body) && added.plan.body.sellRangeOnline === false);
  check('No uses that fresh read in the component (not the list from mount)', range.includes("const r = await answerNo(async () => { const x = await dfetch<Flags>('/api/operator/range-buckets');"));
  const failedRead = await R.answerNo(async () => 'Network error');
  check('a failed re-read saves nothing and says why', 'error' in failedRead && failedRead.error === 'Network error');
  check('a course that hasn\'t answered shows neither Yes nor No', R.initialAnswer({ hasDrivingRange: false, rangeBallsFree: true }) === null && R.initialAnswer({ hasDrivingRange: false, rangeBallsFree: false }) === null && R.initialAnswer({ hasDrivingRange: true, rangeBallsFree: true }) === false && R.initialAnswer({ hasDrivingRange: true, rangeBallsFree: false }) === true && range.includes('setSells(initialAnswer(r.data));'));
  check('Rates asks for Review and save only of a login that can edit the schedule', frame.includes("if (page === 'rates' && schedDirty && access.can('schedule.edit'))"));
  check('a failed access load shows an error with Try again', frame.includes('{access.failed && <FormError message='));
  check('loadForm keeps only the newest read; a merged save outdates reads in flight', frame.includes('const seq = ++formSeq.current;') && frame.includes('if (seq !== formSeq.current) return;') && frame.includes('formSeq.current++; setForm(f => ({ ...f, ...p }));'));

  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})();

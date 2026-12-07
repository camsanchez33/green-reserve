// Onboarding v2: pins the one setup step list (src/lib/setup-steps.ts) — the seven steps and their pages as the
// approved mockup names them, every step's state (done / waiting / todo / later), "x of 7", the next step, and the
// Go live gate (the mockup's checks(): every row's label and line, with counter mode built and not). Also: both new
// tables are in the launch wipe, the switch is off, SetupLink keeps no raw token, and the list stays pure.
// Pure. Run: npx tsx scripts/setup-steps-test.ts
import { readFileSync } from 'fs';
import { SETUP_V2_STEPS, SETUP_V2_TOTAL, setupV2Progress, setupV2PageDone, type SetupFields, type SetupSnapshot, type StepKey } from '../src/lib/setup-steps';
import { WIPED_TABLES, KEPT_TABLES } from '../src/lib/data-reset';
import { SETUP_V2_ON } from '../src/lib/onboarding-switch';

let failed = 0;
const check = (name: string, ok: boolean, info?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || info === undefined ? '' : `  ${JSON.stringify(info)}`}`); if (!ok) failed++; };

const T = new Date('2026-12-03T15:00:00Z');
const blank: SetupFields = { basicsDoneAt: null, ratesDoneAt: null, cancelDoneAt: null, lookDoneAt: null, extrasDoneAt: null, countersDoneAt: null, tabsDoneAt: null, pinsDoneAt: null, devicesDoneAt: null, hasMemberships: null, runsEvents: null };
const allPages: SetupFields = { ...blank, basicsDoneAt: T, ratesDoneAt: T, cancelDoneAt: T, lookDoneAt: T, extrasDoneAt: T, countersDoneAt: T, tabsDoneAt: T, pinsDoneAt: T, devicesDoneAt: T };
const coursePages: SetupFields = { ...blank, basicsDoneAt: T, ratesDoneAt: T, cancelDoneAt: T, lookDoneAt: T, extrasDoneAt: T };
const gate: SetupFields = { ...blank, basicsDoneAt: T, ratesDoneAt: T, cancelDoneAt: T };
const snap = (o: Partial<SetupSnapshot> = {}): SetupSnapshot => ({ setup: { ...blank }, agreementsSigned: false, stripeActive: false, live: false, countersBuilt: false, ...o });
const P = setupV2Progress;
const state = (s: SetupSnapshot, k: StepKey) => P(s).steps.find(x => x.key === k)!.state;
const line = (s: SetupSnapshot, label: string) => P(s).goLive.find(x => x.label === label)?.line;
const lines = (s: SetupSnapshot) => P(s).goLive.map(r => `${r.label}=${r.line}`);

// ── The list, as the mockup names it ──
check('seven steps, numbered 1–7 in order', SETUP_V2_TOTAL === 7 && SETUP_V2_STEPS.map(s => s.n).join() === '1,2,3,4,5,6,7');
check('step names are the mockup\'s', SETUP_V2_STEPS.map(s => s.label).join('|') === 'Agreements|Set up your course|Get paid|Your counters|Managers and counter PINs|Set up your devices|Go live', SETUP_V2_STEPS.map(s => s.label));
check('Set up your course walks the five pages, in order', SETUP_V2_STEPS[1].pages.map(p => p.label).join('|') === 'Course basics|Rates and tee times|Cancellations and no-shows|Logo and photos|Memberships and events');
check('Your counters walks its two pages', SETUP_V2_STEPS[3].pages.map(p => `${p.key}:${p.label}`).join('|') === 'counters:Your counters|tabs:What each counter shows');
check('every page maps to a CourseSetup doneAt column in the schema', (() => {
  const model = readFileSync('prisma/schema.prisma', 'utf8').match(/model CourseSetup \{([\s\S]*?)\n\}/)?.[1] ?? '';
  return SETUP_V2_STEPS.flatMap(s => s.pages).every(p => new RegExp(`\\b${p.key}DoneAt\\s+DateTime\\?`).test(model));
})());

// ── The Go live checklist, every row, both counter-mode states ──
const LABELS = ['Agreements signed', 'Stripe connected', 'Name and full address set', 'Rates and tee times set', 'Cancellation policy set', 'Counters and PINs set', 'Every counter’s device is ready', 'Logo added', 'Your own phone has the app'];
check('the checklist rows are the mockup\'s, in its order', P(snap()).goLive.map(r => r.label).join('|') === LABELS.join('|'), P(snap()).goLive.map(r => r.label));
const want = (lns: string[]) => LABELS.map((l, i) => `${l}=${lns[i]}`);
check('nothing done, counter mode not built: six Blocking/Can wait as decided', lines(snap()).join('|') === want(['Blocking', 'Blocking', 'Blocking', 'Blocking', 'Blocking', 'Can wait', 'Can wait', 'Can wait', 'Can wait']).join('|'), lines(snap()));
check('nothing done, counter mode built: counters and devices block too', lines(snap({ countersBuilt: true })).join('|') === want(['Blocking', 'Blocking', 'Blocking', 'Blocking', 'Blocking', 'Blocking', 'Blocking', 'Can wait', 'Can wait']).join('|'), lines(snap({ countersBuilt: true })));
const full = (countersBuilt: boolean) => snap({ agreementsSigned: true, stripeActive: true, setup: allPages, countersBuilt, ownerAppInstalled: true });
check('everything answered, not built: every row Ready but the two counter rows, which read Answered (no PIN or pairing exists yet)', lines(full(false)).join('|') === want(['Ready', 'Ready', 'Ready', 'Ready', 'Ready', 'Answered', 'Answered', 'Ready', 'Ready']).join('|') && P(full(false)).canGoLive, lines(full(false)));
check('everything ready, built: every row Ready', lines(full(true)).every(l => l.endsWith('=Ready')));
check('each row points its Fix at the right step', P(snap()).goLive.map(r => r.step).join() === 'agreements,paid,course,course,course,counters,devices,course,devices');

// Row by row
check('Agreements signed: Ready when signed', line(snap({ agreementsSigned: true }), 'Agreements signed') === 'Ready');
check('Stripe connected: Ready when active, Blocking when only started', line(snap({ stripeActive: true }), 'Stripe connected') === 'Ready' && line(snap({ stripeStarted: true }), 'Stripe connected') === 'Blocking');
check('Name and full address set (GO-LIVE-ADDRESS, Cam 2026-12-07): from the course itself; omitted, the Course basics page', line(snap({ nameAddressSet: true }), 'Name and full address set') === 'Ready' && line(snap({ nameAddressSet: false, setup: { ...blank, basicsDoneAt: T } }), 'Name and full address set') === 'Blocking' && line(snap({ setup: { ...blank, basicsDoneAt: T } }), 'Name and full address set') === 'Ready');
check('no name and full address → cannot go live, everything else done', !P(snap({ agreementsSigned: true, stripeActive: true, setup: gate, nameAddressSet: false })).canGoLive);
check('Rates and tee times set: from ratesDoneAt', line(snap({ setup: { ...blank, ratesDoneAt: T } }), 'Rates and tee times set') === 'Ready');
check('Cancellation policy set: from cancelDoneAt', line(snap({ setup: { ...blank, cancelDoneAt: T } }), 'Cancellation policy set') === 'Ready');
check('Counters and PINs set needs both the counters and PINs pages', line(snap({ countersBuilt: true, setup: { ...blank, countersDoneAt: T } }), 'Counters and PINs set') === 'Blocking' && line(snap({ countersBuilt: true, setup: { ...blank, countersDoneAt: T, pinsDoneAt: T } }), 'Counters and PINs set') === 'Ready');
check('Every counter’s device is ready: from devicesDoneAt', line(snap({ countersBuilt: true, setup: { ...blank, devicesDoneAt: T } }), 'Every counter’s device is ready') === 'Ready');
check('Logo added: logoAdded wins; omitted, the Logo and photos page', line(snap({ logoAdded: true }), 'Logo added') === 'Ready' && line(snap({ logoAdded: false, setup: { ...blank, lookDoneAt: T } }), 'Logo added') === 'Can wait' && line(snap({ setup: { ...blank, lookDoneAt: T } }), 'Logo added') === 'Ready');
check('Your own phone has the app: Can wait until installed', line(snap(), 'Your own phone has the app') === 'Can wait' && line(snap({ ownerAppInstalled: true }), 'Your own phone has the app') === 'Ready');

// ── The gate ──
check('agreements + Stripe + name and address + rates + cancellation, counter mode not built → can go live', P(snap({ agreementsSigned: true, stripeActive: true, setup: gate })).canGoLive);
check('agreements + Stripe but no rates → cannot go live', !P(snap({ agreementsSigned: true, stripeActive: true, setup: { ...blank, cancelDoneAt: T } })).canGoLive);
check('agreements + Stripe but no cancellation policy → cannot go live', !P(snap({ agreementsSigned: true, stripeActive: true, setup: { ...blank, ratesDoneAt: T } })).canGoLive);
check('agreements + Stripe with no CourseSetup row → cannot go live', !P(snap({ agreementsSigned: true, stripeActive: true, setup: null })).canGoLive);
check('no agreements → cannot go live', !P(snap({ stripeActive: true, setup: gate })).canGoLive);
check('no Stripe → cannot go live', !P(snap({ agreementsSigned: true, setup: gate })).canGoLive);
check('counter mode built, counters/PINs/devices not done → cannot go live', !P(snap({ agreementsSigned: true, stripeActive: true, setup: gate, countersBuilt: true })).canGoLive);
check('counter mode built and all done → can go live', P(snap({ agreementsSigned: true, stripeActive: true, countersBuilt: true, setup: { ...gate, countersDoneAt: T, pinsDoneAt: T, devicesDoneAt: T } })).canGoLive);
check('logo and the owner\'s app never block', P(snap({ agreementsSigned: true, stripeActive: true, setup: gate, logoAdded: false, ownerAppInstalled: false })).canGoLive);
check('a page doneAt of an empty string is not done (and does not open the gate)', !setupV2PageDone({ ...blank, ratesDoneAt: '' }, 'rates') && !P(snap({ agreementsSigned: true, stripeActive: true, setup: { ...gate, ratesDoneAt: '' } })).canGoLive);
check('a doneAt as an ISO string (JSON) counts as done', setupV2PageDone({ ...blank, ratesDoneAt: T.toISOString() }, 'rates'));
check('a live course cannot press Go live again', !P({ ...full(true), live: true }).canGoLive);

// ── A brand-new course ──
const fresh = P(snap());
check('new course: 0 of 7', fresh.done === 0 && fresh.total === 7);
check('new course: agreements, course, Get paid are to do', ['agreements', 'course', 'paid'].every(k => fresh.steps.find(x => x.key === k)!.state === 'todo'));
check('new course: counters, PINs and devices are later while counter mode is not built', ['counters', 'pins', 'devices'].every(k => fresh.steps.find(x => x.key === k)!.state === 'later'));
check('new course: Go live is waiting on what blocks it', fresh.steps[6].state === 'waiting');
check('new course: next is Agreements', fresh.next?.key === 'agreements' && fresh.next.n === 1);
check('a course with no CourseSetup row reads every page as not done', state(snap({ setup: null }), 'course') === 'todo' && !setupV2PageDone(null, 'basics'));

// ── Steps ──
check('agreements signed → step 1 done; next moves to Set up your course', state(snap({ agreementsSigned: true }), 'agreements') === 'done' && P(snap({ agreementsSigned: true })).next?.key === 'course');
check('four of five course pages → still to do', state(snap({ setup: { ...coursePages, extrasDoneAt: null } }), 'course') === 'todo');
check('pages report each done flag', P(snap({ setup: { ...coursePages, extrasDoneAt: null } })).steps[1].pages.map(p => p.done).join() === 'true,true,true,true,false');
check('all five course pages → done', state(snap({ setup: coursePages }), 'course') === 'done');
check('the memberships and events answers alone do not finish the page', !setupV2PageDone({ ...blank, hasMemberships: false, runsEvents: true }, 'extras'));
check('Stripe not started → to do', state(snap(), 'paid') === 'todo');
check('Stripe details under review → waiting', state(snap({ stripeStarted: true }), 'paid') === 'waiting');
check('Stripe active → done (stripeStarted ignored)', state(snap({ stripeActive: true, stripeStarted: true }), 'paid') === 'done');
check('Stripe waiting is not next while something is to do', P(snap({ setup: coursePages, stripeStarted: true })).next?.key === 'agreements');
check('Stripe waiting is next when nothing is to do', P(snap({ agreementsSigned: true, setup: coursePages, stripeStarted: true })).next?.key === 'paid');
const notBuilt = snap({ agreementsSigned: true, stripeActive: true, setup: coursePages });
check('not built: a later step is never the next step', !['counters', 'pins', 'devices'].includes(P(notBuilt).next?.key ?? ''));
check('not built: a page already done still shows done', state(snap({ setup: { ...blank, pinsDoneAt: T } }), 'pins') === 'done');
const built = snap({ agreementsSigned: true, stripeActive: true, setup: coursePages, countersBuilt: true });
check('built: counters, PINs, devices are to do; next is Your counters', ['counters', 'pins', 'devices'].every(k => state(built, k as StepKey) === 'todo') && P(built).next?.key === 'counters');
check('built: Your counters needs both its pages', state(snap({ countersBuilt: true, setup: { ...blank, countersDoneAt: T } }), 'counters') === 'todo' && state(snap({ countersBuilt: true, setup: { ...blank, countersDoneAt: T, tabsDoneAt: T } }), 'counters') === 'done');
check('built: Go live waits while counters block', state(built, 'live') === 'waiting');
check('Go live waits when rates or cancellation are missing', state(snap({ agreementsSigned: true, stripeActive: true }), 'live') === 'waiting');
check('gate open → Go live to do', state(snap({ agreementsSigned: true, stripeActive: true, setup: gate }), 'live') === 'todo');
check('only Go live left → next is Go live', P(notBuilt).next?.key === 'live');
const live = snap({ agreementsSigned: true, stripeActive: true, setup: coursePages, live: true });
check('live → Go live done', state(live, 'live') === 'done');
check('live, counter mode not built → 4 of 7, nothing next', P(live).done === 4 && P(live).next === null);
check('everything done and live → 7 of 7, nothing next', (() => { const p = P({ ...full(true), live: true }); return p.done === 7 && p.next === null; })());
check('a live course whose Stripe later lapsed shows Blocking, Go live stays done', (() => { const p = P(snap({ live: true, agreementsSigned: true, setup: gate })); return p.steps[6].state === 'done' && line(snap({ live: true, agreementsSigned: true, setup: gate }), 'Stripe connected') === 'Blocking' && !p.canGoLive; })());

// ── Data, switch and purity ──
check('CourseSetup and SetupLink are in the launch wipe', (WIPED_TABLES as readonly string[]).includes('CourseSetup') && (WIPED_TABLES as readonly string[]).includes('SetupLink'));
check('…and not in the kept list', !(KEPT_TABLES as readonly string[]).includes('CourseSetup') && !(KEPT_TABLES as readonly string[]).includes('SetupLink'));
check('the switch is a boolean (on since Cam 2026-12-03)', typeof SETUP_V2_ON === 'boolean');
const src = readFileSync('src/lib/setup-steps.ts', 'utf8');
check('the step list is pure (no imports, no prisma)', !/^import\b/m.test(src) && !/prisma/.test(src.replace(/^\/\/.*$/gm, '')));
check('no export clashes with lib/course-setup (SETUP_STEPS / setupProgress)', !/export (const|function) (SETUP_STEPS|setupProgress)\b/.test(src));
const schema = readFileSync('prisma/schema.prisma', 'utf8');
const linkModel = schema.match(/model SetupLink \{([\s\S]*?)\n\}/)?.[1] ?? '';
const linkCols = [...linkModel.matchAll(/^\s+(\w+)\s+\S/gm)].map(m => m[1]);
check('SetupLink stores only a token hash, unique: no other column named like "token"', /\btokenHash\s+String\s+@unique/.test(linkModel) && linkCols.filter(c => /token/i.test(c)).join() === 'tokenHash', linkCols);
check('the migration is additive (no DROP, no ALTER COLUMN, no UPDATE/DELETE statement)', (() => {
  const sql = readFileSync('prisma/migrations/20261203120000_onboarding_v2_setup/migration.sql', 'utf8').replace(/^--.*$/gm, '');
  return /CREATE TABLE "CourseSetup"/.test(sql) && /CREATE TABLE "SetupLink"/.test(sql) && !/\bDROP\b|ALTER COLUMN|^\s*(UPDATE|DELETE|TRUNCATE)\b/im.test(sql);
})());

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');

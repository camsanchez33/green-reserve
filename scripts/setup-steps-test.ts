// Onboarding v2: pins the one setup step list (src/lib/setup-steps.ts) — the seven steps and their pages as the
// approved spec names them, every step's state (done / waiting / todo / later), "x of 7", the next step, and the
// Go live gate (the agreements and Stripe block, nothing else does). Also: both new tables are in the launch wipe,
// the switch is off, and the step list stays pure. Pure. Run: npx tsx scripts/setup-steps-test.ts
import { readFileSync } from 'fs';
import { SETUP_STEPS, SETUP_TOTAL, setupProgress, pageDone, type SetupFields, type SetupSnapshot, type StepKey } from '../src/lib/setup-steps';
import { WIPED_TABLES, KEPT_TABLES } from '../src/lib/data-reset';
import { SETUP_V2_ON } from '../src/lib/onboarding-switch';

let failed = 0;
const check = (name: string, ok: boolean, info?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || info === undefined ? '' : `  ${JSON.stringify(info)}`}`); if (!ok) failed++; };

const T = new Date('2026-12-03T15:00:00Z');
const blank: SetupFields = { basicsDoneAt: null, ratesDoneAt: null, cancelDoneAt: null, lookDoneAt: null, extrasDoneAt: null, countersDoneAt: null, tabsDoneAt: null, pinsDoneAt: null, devicesDoneAt: null, hasMemberships: null, runsEvents: null };
const allPages: SetupFields = { ...blank, basicsDoneAt: T, ratesDoneAt: T, cancelDoneAt: T, lookDoneAt: T, extrasDoneAt: T, countersDoneAt: T, tabsDoneAt: T, pinsDoneAt: T, devicesDoneAt: T };
const snap = (o: Partial<SetupSnapshot> = {}): SetupSnapshot => ({ setup: { ...blank }, agreementsSigned: false, stripeActive: false, live: false, countersBuilt: false, ...o });
const state = (s: SetupSnapshot, k: StepKey) => setupProgress(s).steps.find(x => x.key === k)!.state;
const line = (s: SetupSnapshot, k: StepKey) => setupProgress(s).goLive.find(x => x.key === k)?.line;

// ── The list, as the spec names it ──
check('seven steps, numbered 1–7 in order', SETUP_TOTAL === 7 && SETUP_STEPS.map(s => s.n).join() === '1,2,3,4,5,6,7');
check('step names are the spec\'s', SETUP_STEPS.map(s => s.label).join('|') === 'Agreements|Set up your course|Get paid|Your counters|Managers and counter PINs|Set up your devices|Go live', SETUP_STEPS.map(s => s.label));
check('Set up your course walks the five pages, in order', SETUP_STEPS[1].pages.map(p => p.label).join('|') === 'Course basics|Rates and tee times|Cancellations and no-shows|Logo and photos|Memberships and events');
check('only the agreements and Get paid block going live', SETUP_STEPS.filter(s => s.blocksGoLive).map(s => s.key).join() === 'agreements,paid');
check('every page maps to a CourseSetup doneAt column in the schema', (() => {
  const model = readFileSync('prisma/schema.prisma', 'utf8').match(/model CourseSetup \{([\s\S]*?)\n\}/)?.[1] ?? '';
  return SETUP_STEPS.flatMap(s => s.pages).every(p => new RegExp(`\\b${p.key}DoneAt\\s+DateTime\\?`).test(model));
})());

// ── A brand-new course ──
const fresh = setupProgress(snap());
check('new course: 0 of 7', fresh.done === 0 && fresh.total === 7);
check('new course: agreements, course, Get paid are to do', ['agreements', 'course', 'paid'].every(k => fresh.steps.find(x => x.key === k)!.state === 'todo'));
check('new course: counters, PINs and devices are later while counter mode is not built', ['counters', 'pins', 'devices'].every(k => fresh.steps.find(x => x.key === k)!.state === 'later'));
check('new course: Go live is waiting on what blocks it', fresh.steps[6].state === 'waiting');
check('new course: next is Agreements', fresh.next?.key === 'agreements' && fresh.next.n === 1);
check('new course: cannot go live', !fresh.canGoLive);
check('a course with no CourseSetup row reads every page as not done', setupProgress(snap({ setup: null })).steps[1].state === 'todo' && !pageDone(null, 'basics'));

// ── Step 1: Agreements ──
check('agreements signed → done, and Ready on Go live', state(snap({ agreementsSigned: true }), 'agreements') === 'done' && line(snap({ agreementsSigned: true }), 'agreements') === 'Ready');
check('agreements not signed → Blocking', line(snap(), 'agreements') === 'Blocking');
check('agreements signed → next moves to Set up your course', setupProgress(snap({ agreementsSigned: true })).next?.key === 'course');

// ── Step 2: Set up your course (its pages) ──
const four = snap({ setup: { ...blank, basicsDoneAt: T, ratesDoneAt: T, cancelDoneAt: T, lookDoneAt: T } });
check('four of five pages → still to do', state(four, 'course') === 'todo');
check('pages report each done flag', setupProgress(four).steps[1].pages.map(p => p.done).join() === 'true,true,true,true,false');
const five = snap({ setup: { ...blank, basicsDoneAt: T, ratesDoneAt: T, cancelDoneAt: T, lookDoneAt: T, extrasDoneAt: T } });
check('all five pages → done', state(five, 'course') === 'done');
check('a doneAt as an ISO string (JSON) counts as done', state(snap({ setup: { ...blank, basicsDoneAt: T.toISOString(), ratesDoneAt: '2026-12-01T00:00:00Z', cancelDoneAt: T, lookDoneAt: T, extrasDoneAt: T } }), 'course') === 'done');
check('the memberships and events answers alone do not finish the page', state(snap({ setup: { ...blank, basicsDoneAt: T, ratesDoneAt: T, cancelDoneAt: T, lookDoneAt: T, hasMemberships: false, runsEvents: true } }), 'course') === 'todo');
check('course setup not done never blocks: Can wait', line(snap({ agreementsSigned: true, stripeActive: true }), 'course') === 'Can wait');
check('course setup done → Ready', line(five, 'course') === 'Ready');

// ── Step 3: Get paid ──
check('Stripe not started → to do, Blocking', state(snap(), 'paid') === 'todo' && line(snap(), 'paid') === 'Blocking');
check('Stripe started, not active → waiting, still Blocking', state(snap({ stripeStarted: true }), 'paid') === 'waiting' && line(snap({ stripeStarted: true }), 'paid') === 'Blocking');
check('Stripe active → done, Ready (stripeStarted ignored)', state(snap({ stripeActive: true, stripeStarted: true }), 'paid') === 'done' && line(snap({ stripeActive: true }), 'paid') === 'Ready');
check('Stripe waiting is not the next step while something is to do', setupProgress(snap({ setup: five.setup, stripeStarted: true })).next?.key === 'agreements');

// ── Steps 4–6 before counter mode is built ──
const notBuilt = snap({ agreementsSigned: true, stripeActive: true, setup: five.setup });
check('not built: counters, PINs, devices are later', ['counters', 'pins', 'devices'].every(k => state(notBuilt, k as StepKey) === 'later'));
check('not built: they are Can wait on Go live', ['counters', 'pins', 'devices'].every(k => line(notBuilt, k as StepKey) === 'Can wait'));
check('not built: a later step is never the next step', !['counters', 'pins', 'devices'].includes(setupProgress(notBuilt).next?.key ?? ''));
check('not built: a page already done still shows done', state(snap({ setup: { ...blank, pinsDoneAt: T } }), 'pins') === 'done');

// ── Steps 4–6 once counter mode is built ──
const built = snap({ agreementsSigned: true, stripeActive: true, setup: five.setup, countersBuilt: true });
check('built: counters, PINs, devices are to do', ['counters', 'pins', 'devices'].every(k => state(built, k as StepKey) === 'todo'));
check('built: next is Your counters', setupProgress(built).next?.key === 'counters');
check('built: Your counters needs both its pages', state(snap({ countersBuilt: true, setup: { ...blank, countersDoneAt: T } }), 'counters') === 'todo' && state(snap({ countersBuilt: true, setup: { ...blank, countersDoneAt: T, tabsDoneAt: T } }), 'counters') === 'done');
check('built: PINs and devices done from their pages', state(snap({ countersBuilt: true, setup: { ...blank, pinsDoneAt: T } }), 'pins') === 'done' && state(snap({ countersBuilt: true, setup: { ...blank, devicesDoneAt: T } }), 'devices') === 'done');
check('built: counters, PINs and devices still never block (the gate is today\'s)', ['counters', 'pins', 'devices'].every(k => line(built, k as StepKey) === 'Can wait') && setupProgress(built).canGoLive);

// ── Step 7: Go live and the gate ──
check('agreements only → Go live waiting, cannot go live', state(snap({ agreementsSigned: true }), 'live') === 'waiting' && !setupProgress(snap({ agreementsSigned: true })).canGoLive);
check('Stripe only → Go live waiting, cannot go live', state(snap({ stripeActive: true }), 'live') === 'waiting' && !setupProgress(snap({ stripeActive: true })).canGoLive);
const ready = snap({ agreementsSigned: true, stripeActive: true });
check('agreements + Stripe → Go live to do and can go live, even with course pages not done', state(ready, 'live') === 'todo' && setupProgress(ready).canGoLive);
check('agreements + Stripe with nothing else → next is Set up your course (earlier steps first)', setupProgress(ready).next?.key === 'course');
check('only Go live left → next is Go live', setupProgress(notBuilt).next?.key === 'live');
check('Go live checklist is steps 1–6, Go live itself not listed', setupProgress(ready).goLive.map(l => l.key).join() === 'agreements,course,paid,counters,pins,devices');
const live = snap({ agreementsSigned: true, stripeActive: true, setup: five.setup, live: true });
check('live → Go live done, cannot press again', state(live, 'live') === 'done' && !setupProgress(live).canGoLive);
check('live, counters not built → 4 of 7, nothing next', setupProgress(live).done === 4 && setupProgress(live).next === null);
check('everything done → 7 of 7, nothing next', (() => { const p = setupProgress(snap({ agreementsSigned: true, stripeActive: true, live: true, countersBuilt: true, setup: allPages })); return p.done === 7 && p.next === null && p.goLive.every(l => l.line === 'Ready'); })());
check('a live course whose agreement or Stripe later lapsed shows Blocking but Go live stays done', (() => { const p = setupProgress(snap({ live: true, stripeActive: false, agreementsSigned: true })); return p.steps[6].state === 'done' && p.goLive.find(l => l.key === 'paid')!.line === 'Blocking' && !p.canGoLive; })());
check('Stripe waiting is next only when nothing is to do', setupProgress(snap({ agreementsSigned: true, setup: five.setup, stripeStarted: true })).next?.key === 'paid');

// ── Data, switch and purity ──
check('CourseSetup and SetupLink are in the launch wipe', (WIPED_TABLES as readonly string[]).includes('CourseSetup') && (WIPED_TABLES as readonly string[]).includes('SetupLink'));
check('…and not in the kept list', !(KEPT_TABLES as readonly string[]).includes('CourseSetup') && !(KEPT_TABLES as readonly string[]).includes('SetupLink'));
check('the switch is off until Cam flips it', SETUP_V2_ON === false);
const src = readFileSync('src/lib/setup-steps.ts', 'utf8');
check('the step list is pure (no prisma or server imports)', !/^import(?!\s+type)/m.test(src) && !/prisma/.test(src.replace(/^\/\/.*$/gm, '')));
const schema = readFileSync('prisma/schema.prisma', 'utf8');
const linkModel = schema.match(/model SetupLink \{([\s\S]*?)\n\}/)?.[1] ?? '';
check('SetupLink stores only a token hash, unique', /\btokenHash\s+String\s+@unique/.test(linkModel) && !/^\s+token\s/m.test(linkModel));
check('the migration is additive (no DROP, no ALTER COLUMN, no UPDATE)', (() => {
  const sql = readFileSync('prisma/migrations/20261203120000_onboarding_v2_setup/migration.sql', 'utf8').replace(/^--.*$/gm, '');
  return /CREATE TABLE "CourseSetup"/.test(sql) && /CREATE TABLE "SetupLink"/.test(sql) && !/\bDROP\b|ALTER COLUMN|^\s*(UPDATE|DELETE|TRUNCATE)\b/im.test(sql);
})());

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');

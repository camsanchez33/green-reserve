// SETUP-COUNTERS-FORMS (Cam 2026-12-07: "why does it just say can wait what if they want to fill it out"): setup steps
// 4-6 are real forms before counter mode is built. Pure: lib/setup-counters (what counts as answered, what is stored,
// the words), how the answers feed the one step list, the admin's step lines, and that the owner's pages never show a
// bare "Can wait". The route's behaviour is in scripts/setup-owner-db-test.ts.
// Run: npx tsx scripts/setup-counters-test.ts
import { readFileSync } from 'fs';
import {
  parseCountersAnswers, readCountersAnswers, countersLine, runsLine, floatLine, closeOutLine, counterTabs, dollarsToCents, centsToDollars,
  parseNewDevice, readDevices, anyInstalled, ownerPhoneInstalled, devicesLine, INSTALL_STEPS, SAVED_FOR_COUNTER_MODE, PINS_COME_LATER,
  PAIRING_COMES_LATER, MAX_FLOAT_CENTS, SAY, type SetupDevice,
} from '../src/lib/setup-counters';
import { counterSetupGaps, counterSetupPages } from '../src/lib/course-golive';
import { COUNTERS_ON, COUNTER_STEP_NOTE, COUNTER_STEP_NOTE_FIRST, COUNTER_STEP_NOTE_STAFF, counterGapRows, counterStepDone } from '../src/lib/setup-counters';
import { setupV2Progress, COUNTER_ROW_ANSWERED, COUNTER_ROW_OPTIONAL, type SetupFields, type SetupSnapshot } from '../src/lib/setup-steps';
import { stepLines, COUNTER_ANSWERED, COUNTER_NOT_ANSWERED } from '../src/app/admin/onboarding/setup-page';
import { stepRows } from '../src/app/admin/setup-v2';
import type { SetupV2Status } from '../src/app/admin/setup-v2';

let failed = 0;
const check = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');
const val = (raw: unknown) => { const p = parseCountersAnswers(raw); return p.ok ? p.value : null; };
const errOf = (raw: unknown) => { const p = parseCountersAnswers(raw); return p.ok ? '' : p.error; };

// ── Your counters ──
const full = { runs: 'both', proShopRegisters: 2, snackBarRegisters: 1, payments: 'cash_card', floatCents: 15000, closeOut: 'bank', closeOutOther: '' };
check('a whole answer is kept as given', JSON.stringify(val(full)) === JSON.stringify(full), val(full));
check('nothing, or no "what do you run": not answered', !val(null) && !val({}) && !val([]) && !val({ runs: 'kiosk' }) && errOf({}) === 'Tell us what you run first.');
check('neither: every other question is dropped, never guessed', JSON.stringify(val({ runs: 'neither', payments: 'cash_card', floatCents: 5, proShopRegisters: 3 })) === JSON.stringify({ runs: 'neither', proShopRegisters: 0, snackBarRegisters: 0, payments: null, floatCents: null, closeOut: null, closeOutOther: '' }));
check('pro shop only: the snack bar has no registers', val({ ...full, runs: 'pro_shop', snackBarRegisters: 7 })?.snackBarRegisters === 0);
check('registers are whole numbers 1 to 9 where they run one', !val({ ...full, proShopRegisters: 0 }) && !val({ ...full, snackBarRegisters: 10 }) && !val({ ...full, proShopRegisters: 1.5 }) && !val({ ...full, proShopRegisters: '2' }));
check('payments must be picked', errOf({ ...full, payments: null }) === 'Pick cash and card, or card only.');
check('card only: no overnight cash and no close-out are kept', (() => { const v = val({ ...full, payments: 'card_only' }); return !!v && v.floatCents === null && v.closeOut === null; })());
check('cash: the overnight amount is needed, in whole cents, 0 allowed, never negative', !val({ ...full, floatCents: null }) && !val({ ...full, floatCents: 10.5 }) && !val({ ...full, floatCents: -1 }) && val({ ...full, floatCents: 0 })?.floatCents === 0);
check('…and capped at $5,000 a register', !val({ ...full, floatCents: MAX_FLOAT_CENTS + 1 }) && !!val({ ...full, floatCents: MAX_FLOAT_CENTS }));
check('cash: how the rest leaves must be picked', errOf({ ...full, closeOut: 'pocket' }) === 'Pick how you take the rest out at close.');
check('other: their own words are needed, trimmed, at most 80 characters', !val({ ...full, closeOut: 'other', closeOutOther: '  ' }) && val({ ...full, closeOut: 'other', closeOutOther: '  Night   drop box ' })?.closeOutOther === 'Night drop box' && !val({ ...full, closeOut: 'other', closeOutOther: 'x'.repeat(81) }));
check('a picked option keeps no stray text', val({ ...full, closeOutOther: 'left over' })?.closeOutOther === '');
check('the stored column reads back, and junk reads as not answered', readCountersAnswers(full)?.runs === 'both' && readCountersAnswers('x') === null && readCountersAnswers({ runs: 'both' }) === null);
const a = val(full)!;
check('the lines the owner and the change log read', runsLine(a) === 'Pro shop, 2 registers · Snack bar, 1 register' && floatLine(a) === '$150 in each register' && closeOutLine(a) === 'Bank deposit'
  && countersLine(a) === 'Pro shop, 2 registers · Snack bar, 1 register · Cash and card · $150 in each register · Bank deposit' && countersLine(null) === '' && countersLine(val({ runs: 'neither' })) === 'No pro shop or snack bar', countersLine(a));
check('dollars typed to cents and back', dollarsToCents('150') === 15000 && dollarsToCents('$1,250.50') === 125050 && dollarsToCents('0') === 0 && dollarsToCents('') === null && dollarsToCents('abc') === null && dollarsToCents('1.234') === null && dollarsToCents('-5') === null
  && centsToDollars(15000) === '150' && centsToDollars(125050) === '1250.50');
check('what each counter shows follows the approved plan', JSON.stringify(counterTabs(a, { hasMemberships: true, runsEvents: false })) === JSON.stringify([{ counter: 'Pro shop', tabs: ['Tee sheet', 'Register', 'Memberships'] }, { counter: 'Snack bar', tabs: ['Register'] }])
  && counterTabs(val({ runs: 'neither' })!, { hasMemberships: true, runsEvents: true }).length === 0 && counterTabs(val({ ...full, runs: 'pro_shop' })!, { hasMemberships: null, runsEvents: true })[0].tabs.join() === 'Tee sheet,Register,Events');

// ── Devices ──
const nd = (raw: unknown) => { const p = parseNewDevice(raw); return p.ok ? p.value : null; };
check('a device needs a name and a kind', JSON.stringify(nd({ name: '  Front   desk ', type: 'computer' })) === JSON.stringify({ name: 'Front desk', type: 'computer' }) && !nd({ name: '', type: 'phone' }) && !nd({ name: 'x', type: 'watch' }) && !nd({ name: 'x'.repeat(41), type: 'phone' }) && !nd(null));
const dev = (o: Partial<SetupDevice>): SetupDevice => ({ id: 'd1', name: 'Front desk', type: 'computer', installedAt: null, installedByOwner: false, ...o });
const list = [dev({}), dev({ id: 'd2', name: 'Cart barn', type: 'tablet', installedAt: '2026-12-07T15:00:00.000Z' })];
check('the stored list reads back; anything that is not a whole device is dropped', JSON.stringify(readDevices(list)) === JSON.stringify(list) && readDevices(null).length === 0 && readDevices([{ id: '', name: 'x', type: 'phone' }, { id: 'a', name: 'x', type: 'fridge' }, 'x', null]).length === 0);
check('a bad date reads as not installed, and "by the owner" needs an install', (() => { const r = readDevices([{ id: 'a', name: 'x', type: 'phone', installedAt: 'soon', installedByOwner: true }]); return r[0].installedAt === null && r[0].installedByOwner === false; })());
check('done needs at least one installed device', !anyInstalled([dev({})]) && anyInstalled(list) && !anyInstalled([]));
check('"Your own phone has the app" is a phone the owner marked installed, nothing else', !ownerPhoneInstalled(list)
  && !ownerPhoneInstalled([dev({ type: 'phone', installedAt: '2026-12-07T15:00:00.000Z', installedByOwner: false })])
  && !ownerPhoneInstalled([dev({ type: 'tablet', installedAt: '2026-12-07T15:00:00.000Z', installedByOwner: true })])
  && ownerPhoneInstalled([dev({ type: 'phone', installedAt: '2026-12-07T15:00:00.000Z', installedByOwner: true })]));
check('the change log line', devicesLine(list) === 'Front desk (computer) · Cart barn (tablet, installed)');
const steps = JSON.stringify(INSTALL_STEPS);
check('install steps are today\'s browser install for each kind, with no installer link', ['computer', 'tablet', 'phone'].every(k => INSTALL_STEPS[k as 'phone'].steps.length >= 2) && steps.includes('greenreserve.app/dashboard') && steps.includes('Add to Home Screen') && steps.includes('Add to Dock') && steps.includes('Install app')
  && !/\.exe|\.dmg|download|github/i.test(steps));

// ── The one step list: answered steps are Done; unanswered ones still never block or become the next step ──
const blank: SetupFields = { basicsDoneAt: null, ratesDoneAt: null, cancelDoneAt: null, lookDoneAt: null, extrasDoneAt: null, countersDoneAt: null, tabsDoneAt: null, pinsDoneAt: null, devicesDoneAt: null };
const T = '2026-12-07T12:00:00.000Z';
const snap = (setup: Partial<SetupFields>, o: Partial<SetupSnapshot> = {}): SetupSnapshot => ({ setup: { ...blank, ...setup }, agreementsSigned: true, stripeActive: true, live: false, countersBuilt: false, ...o });
const st = (s: SetupSnapshot, k: string) => setupV2Progress(s).steps.find(x => x.key === k)!.state;
const row = (s: SetupSnapshot, k: string) => setupV2Progress(s).goLive.find(x => x.key === k)!;
check('Your counters answered (both its pages stamped): the step is done', st(snap({ countersDoneAt: T, tabsDoneAt: T }), 'counters') === 'done' && st(snap({}), 'counters') === 'later');
check('Managers and PINs, and Devices, each done by their own stamp', st(snap({ pinsDoneAt: T }), 'pins') === 'done' && st(snap({ devicesDoneAt: T }), 'devices') === 'done' && st(snap({ pinsDoneAt: T }), 'devices') === 'later');
check('answered steps count in "x of 7"', setupV2Progress(snap({})).done === 2 && setupV2Progress(snap({ countersDoneAt: T, tabsDoneAt: T, pinsDoneAt: T, devicesDoneAt: T })).done === 5);
check('unanswered, they are never the next step and never block going live', (() => { const p = setupV2Progress(snap({ basicsDoneAt: T, ratesDoneAt: T, cancelDoneAt: T, lookDoneAt: T, extrasDoneAt: T })); return p.canGoLive && p.next?.key === 'live' && p.goLive.every(r => r.line !== 'Blocking'); })());
const answeredAll = snap({ countersDoneAt: T, tabsDoneAt: T, pinsDoneAt: T, devicesDoneAt: T });
check('Go live\'s counter rows read Answered once answered, with what that means', ['counters', 'devices'].every(k => row(answeredAll, k).line === 'Answered' && row(answeredAll, k).note === COUNTER_ROW_ANSWERED) && COUNTER_ROW_ANSWERED === 'Used when counter mode arrives');
check('…never Ready while counter mode is not built: no PIN exists and nothing is paired', ['counters', 'devices'].every(k => row(answeredAll, k).ready === false && row(answeredAll, k).line !== 'Ready'));
check('…half answered or unanswered they are optional, and none of it blocks going live', row(snap({ countersDoneAt: T, tabsDoneAt: T }), 'counters').line === 'Can wait' && row(snap({}), 'devices').note === COUNTER_ROW_OPTIONAL && ['counters', 'devices'].every(k => row(answeredAll, k).line !== 'Blocking') && setupV2Progress(snap({ basicsDoneAt: T, ratesDoneAt: T, cancelDoneAt: T, countersDoneAt: T, tabsDoneAt: T, pinsDoneAt: T, devicesDoneAt: T })).canGoLive);
check('…the other rows carry no note and still read Ready', row(snap({}, { ownerAppInstalled: true }), 'ownerApp').line === 'Ready' && row(snap({}), 'logo').note === undefined && row(snap({}), 'rates').note === undefined);
check('once counter mode is built the same rows are Ready or Blocking again (the stamps must be re-derived first: DECISIONS)', row({ ...answeredAll, countersBuilt: true }, 'counters').line === 'Ready' && row(snap({}, { countersBuilt: true }), 'devices').line === 'Blocking' && row({ ...answeredAll, countersBuilt: true }, 'devices').note === undefined);

// ── Admin's step lines ──
const status = (setup: Partial<SetupFields>): SetupV2Status => ({ courseId: 'c', live: false, progress: setupV2Progress(snap(setup)), checks: { ratesReal: false, cancelReal: false }, setup: { startedAt: T, reminderCount: 0, lastReminderAt: null, hasMemberships: null, runsEvents: null }, links: [] });
const lines0 = stepLines(status({}), { owner: 'Pat Owner', waiting: 'Pat' });
const lines1 = stepLines(status({ countersDoneAt: T, tabsDoneAt: T, pinsDoneAt: T }), { owner: 'Pat Owner', waiting: 'Pat' });
check('admin: unanswered steps 4-6 say they are not answered and optional, never Blocking', [3, 4, 5].every(i => lines0[i].word === 'Can wait' && lines0[i].note === COUNTER_NOT_ANSWERED && lines0[i].tone === 'neutral'));
check('admin: answered steps read Done, with what happens next', [3, 4].every(i => lines1[i].done && lines1[i].word === 'Done' && lines1[i].note === COUNTER_ANSWERED) && !lines1[5].done && lines1[5].note === COUNTER_NOT_ANSWERED);
const tracker0 = stepRows(status({}), 'Pat Owner');
const tracker1 = stepRows(status({ countersDoneAt: T, tabsDoneAt: T, pinsDoneAt: T }), 'Pat Owner');
check('admin: the course page tracker says the same words as the Onboarding page, never a bare Can wait', [3, 4, 5].every(i => tracker0[i].word === lines0[i].word && tracker0[i].note === lines0[i].note && tracker0[i].note === COUNTER_NOT_ANSWERED) && [3, 4].every(i => tracker1[i].word === 'Done' && tracker1[i].note === lines1[i].note) && !read('src/app/admin/setup-v2.ts').includes('note: COUNTER_MODE'));
check('admin: Go live\'s rows under step 7 carry Answered and its meaning', lines1[6].subs.find(x => x.key === 'counters')?.word === 'Answered' && lines1[6].subs.find(x => x.key === 'counters')?.note === COUNTER_ROW_ANSWERED && lines1[6].subs.find(x => x.key === 'devices')?.word === 'Can wait');
check('admin: the foot no longer says they only "can wait"', read('src/app/admin/onboarding/setup-terms.ts').includes('The owner can answer Counters, PINs and devices now'));

// ── The owner's pages ──
const pages = ['CounterPages', 'CounterParts', 'CountersPage', 'PinsPage', 'DevicesPage'].map(f => read(`src/components/dashboard/setup/${f}.tsx`)).join('\n');
const other = read('src/components/dashboard/setup/OtherPages.tsx');
const frame = read('src/components/dashboard/setup/SetupFrame.tsx');
const route = read('src/app/api/operator/setup/route.ts');
check('no page of steps 4-6 shows a bare "Can wait"', !pages.includes('Can wait') && !other.includes('LaterPage') && !frame.includes('LaterPage'));
check('rows say Answered or Not answered, or give their reason', pages.includes('>Answered</StateWord>') && pages.includes('>Not answered</StateWord>') && pages.includes('Doesn’t apply') && pages.includes('Nothing to do yet'));
check('the saved line is Cam\'s (counter mode off)', SAVED_FOR_COUNTER_MODE === 'Saved. We’ll set these up for you when counter mode turns on.' && pages.includes('!on ? SAVED_FOR_COUNTER_MODE') && pages.includes('{savedLine}'));
check('a saved answer can be changed', pages.includes('>Change</button>') && pages.includes('setEditing(true)'));
check('PINs: GreenReserve assigns 6 digits with counter mode (COUNTER-PINS); nothing asks for a PIN now', PINS_COME_LATER.includes('6-digit PIN') && PINS_COME_LATER.includes('when counter mode turns on') && !/type="password"|inputMode="numeric"/.test(pages));
check('pairing is one line, with counter mode', PAIRING_COMES_LATER.includes('comes with counter mode') && pages.includes('{PAIRING_COMES_LATER}'));
check('people are added with Team\'s own role and invite popups, never a copy', pages.includes("from '@/components/dashboard/team/InvitePopup'") && pages.includes("from '@/components/dashboard/team/RolePopup'") && !pages.includes('/api/operator/staff'));
check('…the owner only; a manager is told who adds people', pages.includes('if (owner) load()') && pages.includes('{SAY.ownerAdds}') && SAY.ownerAdds === 'The course owner adds people from their own login.');
check('"Just me for now" and "Done on this device" are there', pages.includes('>Just me for now</button>') && pages.includes('>Done on this device</button>'));
check('this device offers the real install (PWA-INSTALL), from the shared store', pages.includes('useInstallApp()') && pages.includes('SAFARI_INSTALL_TEXT[install]'));
check('look: Garamond headings, no placeholder words, no large radii, state as StatusDot words', pages.includes('font-serif') && !/placeholder=/.test(pages) && !/rounded-(xl|2xl|3xl)|font-black|tracking-widest/.test(pages) && pages.includes("import { StateWord } from './OtherPages'"));
check('Continue saves a started form first (and shows what is missing), so nothing typed is dropped', frame.includes('continuePage(page, { save: pageSave.current ?? undefined,') && pages.includes('saveRef.current = dirty ? submit : null;') && pages.includes('saveRef.current = name.trim() ? addTyped : null;'));
check('Add device then Continue before the answer never adds it twice: one request at a time, Continue waits for it', pages.includes('while (flight.current) { const e = await flight.current; if (e) return e; }') && pages.includes("if (!e && body.action === 'device_add') typeName('')") && pages.includes('if (flight.current) return false;') && !pages.includes("() => act({ action: 'device_add'"));
check('Your counters: Save then Continue shares one request too', pages.includes('if (flight.current) return flight.current;'));
check('a never-saved form can be cancelled back to empty once something is picked (an optional page never traps the owner)', pages.includes('{(saved || changed) && <button') && pages.includes('onClick={cancel}>Cancel</button>') && pages.includes('setD(draftOf(saved)); setErr(\'\');') && pages.includes('if (saved) setEditing(false);'));
check('the owner\'s Go live checklist shows the row\'s note and no Fix on an answered row', other.includes('{r.note && <small') && other.includes("!r.ready && r.line !== 'Answered' && view.fix[r.key]"));
check('the frame draws steps 4-6 from CounterPages and sends their answers to the setup API', frame.includes('<CounterPage page={page} view={view} act={act}') && frame.includes("dfetch<FrameView>('/api/operator/setup', { method: 'POST', body: JSON.stringify(body) })"));
check('the route validates with the same lib and logs each change', route.includes('parseCountersAnswers(body.answers)') && route.includes("'setup.counters'") && route.includes("'setup.pinsJustMe'") && route.includes("'setup.devices'"));
check('answers never touch cash, PINs or sessions', !/takesCash|recordMove|bcrypt|pinHash|securityEvent/.test((route + read('src/lib/setup-counters.ts')).replace(/\/\/.*$/gm, '')));

// ── #778: with counter mode on, the pages say what is left on Team → Counters, and Continue says it too ──
{
  const now = new Date('2026-12-17T12:00:00Z');
  const dev = { revokedAt: null, expiresAt: new Date('2027-03-01T00:00:00Z'), lastUsedAt: new Date('2026-12-16T00:00:00Z'), createdAt: new Date('2026-12-10T00:00:00Z') };
  const k = (id: string, tabs: string[], devices: typeof dev[] = []) => ({ id, tabs, createdAt: new Date('2026-12-10T00:00:00Z'), devices });
  const rows = { operatorId: 'op1', staff: [], counterPeople: [{ kind: 'shared', counterId: 'a', staffId: null, operatorId: null, pinSetAt: null }], counters: [k('a', ['sheet'], [dev]), k('b', ['sheet']), k('c', [])] };
  const g = counterSetupGaps(rows as never, now);
  check('#778 gaps: counted by the same rules as the pass check', g.counters === 3 && g.noTabs === 1 && g.noPin === 2 && g.noTablet === 2, g);
  const pass = counterSetupPages(rows as never, now);
  check('#778 gaps agree with counterSetupPages', !pass.tabsDoneAt && !pass.pinsDoneAt && !pass.devicesDoneAt && !!pass.countersDoneAt);
  check('#778 no counters: every row waits on making them', counterGapRows({ counters: 0, noTabs: 0, noPin: 0, noTablet: 0 }).every(r => !r.done) && counterGapRows({ counters: 0, noTabs: 0, noPin: 0, noTablet: 0 })[0].line === 'None yet');
  check('#778 rows name how many are missing', counterGapRows(g)[2].line === '2 of your 3 counters have no PIN yet.' && counterGapRows({ counters: 1, noTabs: 0, noPin: 0, noTablet: 1 })[3].line === 'Your counter has no tablet yet.' && counterGapRows({ counters: 2, noTabs: 0, noPin: 0, noTablet: 2 })[3].line === 'None of your 2 counters has a tablet yet.');
  const tabsNoPins = { counters: 2, noTabs: 0, noPin: 2, noTablet: 2 };
  check('#778 each page\'s status is its own step: step 4 done without PINs, step 5 and 6 not', counterStepDone(tabsNoPins, 'counters') && counterStepDone(tabsNoPins, 'tabs') && !counterStepDone(tabsNoPins, 'pins') && !counterStepDone(tabsNoPins, 'devices') && counterStepDone({ counters: 2, noTabs: 0, noPin: 0, noTablet: 2 }, 'pins'));
  check('#778 once counters exist the answers no longer promise to make them', pages.includes('made ? COUNTERS_ON.savedMade') && pages.includes('!owner ? (made ? COUNTERS_ON.savedStaffMade : COUNTERS_ON.savedStaff)') && pages.includes('<CountersCard onChange={onChanged} />') && !COUNTERS_ON.savedMade.includes('makes'));
  check('#778 a manager is never pointed at the owner-only counters card', !/card/.test(COUNTERS_ON.savedStaff + COUNTERS_ON.savedStaffMade + COUNTERS_ON.setUpStaff + COUNTERS_ON.setUpStaffMade + COUNTERS_ON.tabsStart + COUNTER_STEP_NOTE_STAFF + COUNTER_STEP_NOTE_FIRST) && pages.includes('note={!owner ? COUNTER_STEP_NOTE_STAFF') && pages.includes('<TabsPage view={view} onGo={onGo} owner={owner} />'));
  check('#778 all done reads done', counterGapRows({ counters: 2, noTabs: 0, noPin: 0, noTablet: 0 }).every(r => r.done));
  check('#778 saving the answers makes the counters at once, owner only, with counter mode on', route.includes('if (counterModeOn() && !session.isStaff && session.operatorId) await countersFromSetupOnce(courseId);'));
  check('#778 the counter pages show what is left, link nowhere outside setup, and drop "when counter mode turns on" while it is on',
    pages.includes('<CounterStatus') && !pages.includes('href="/dashboard/team') && !/Team → Counters/.test(Object.values(COUNTERS_ON).join(' ') + Object.values(COUNTER_STEP_NOTE).join(' ')) && pages.includes('!on ? SAY.setUpLater : !owner ? (made ? COUNTERS_ON.setUpStaffMade : COUNTERS_ON.setUpStaff)') && pages.includes('!view.progress.countersBuilt && (')
    && !Object.values(COUNTERS_ON).some(w => w.includes('when counter mode turns on')));
}

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);

// Pipeline (Cam 2026-12-05): Inquiries and Onboarding are one list. Pins the pure row building (src/app/admin/inquiries/
// pipeline.ts), the three-state setup probe (setup-v2 setupV2Probe) and the old addresses. Run: npx tsx scripts/admin-pipeline-test.ts
import { readFileSync, existsSync } from 'fs';
import { pipelineRows, oldRowsShown, missingParts, setupsShown, pipelineHref, type PipelineInput, type Outreach, type OldRow } from '../src/app/admin/inquiries/pipeline';
import { setupV2Probe, type SetupListRow } from '../src/app/admin/setup-v2';
import type { OpenRow } from '../src/app/admin/inquiries/open-list';

let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) { failed++; if (detail !== undefined) console.log('      ', JSON.stringify(detail)); } };

const now = new Date('2026-12-05T15:00:00Z');
const next = (due: boolean) => ({ key: 'email1', label: 'Email 1', dueAt: '2026-12-05T15:00:00Z', due });
const outreach: Outreach = {
  stages: [
    { key: 'target', label: 'Targets', hint: '', rows: [{ id: 'i-target', courseName: 'Maple Ridge', town: 'Lancaster, PA', kind: '', stage: 'target', last: '', next: next(true), snoozedUntil: null, source: null, booksToday: '' }] },
    { key: 'replied', label: 'Replied', hint: '', rows: [{ id: 'i-replied', courseName: 'Cedar Hollow', town: 'York, PA', kind: '', stage: 'replied', last: 'Replied Dec 3', next: next(false), snoozedUntil: '2026-12-20T12:00:00Z', source: null, booksToday: '' }] },
  ],
  dueToday: 1, saidYesThisMonth: 1, notNow: [],
};
const openRow = (id: string, stage: OpenRow['stage']): OpenRow => ({ id, courseName: id, town: '', source: 'Inbound form', stage, contact: 'Dana', createdAt: '2026-12-01T12:00:00Z', nextCallAt: null, callDue: false, followUpAt: null });
const open: OpenRow[] = [openRow('i-lead', 'lead'), openRow('i-yes', 'yes')];
const setupRow = (courseId: string, o: Partial<SetupListRow> = {}): SetupListRow => ({ courseId, courseName: courseId, done: 2, total: 7, nextStep: 'Agreements', waitingOn: 'Pat', startedAt: '2026-12-01T12:00:00Z', live: false, readyAt: null, ...o });
const setup: SetupListRow[] = [setupRow('c-progress'), setupRow('c-ready', { readyAt: '2026-12-04T12:00:00Z', waitingOn: 'GreenReserve' }), setupRow('c-live', { live: true })];
const oldRow = (key: string, o: Partial<OldRow>): OldRow => ({ key, inquiryId: null, courseId: null, name: key, town: '', isTest: false, status: null, stage: 'Building', next: 'Build the course', overdue: false, ...o });
const old: OldRow[] = [
  oldRow('x-v2', { courseId: 'c-progress' }),                                   // a v2 course: listed by its setup, not here
  oldRow('x-oldcourse', { courseId: 'c-old', overdue: true, isTest: true }),     // an old-flow course
  oldRow('x-sheet', { inquiryId: 'i-sheet', status: 'details_requested' }),     // mid-way through the old sheet
  oldRow('x-pending', { inquiryId: 'i-pending2', status: 'pending' }),          // not the old sheet: Onboarding hides it with v2 on
  oldRow('x-dup', { inquiryId: 'i-lead', status: 'details_submitted' }),        // already listed (open list): not twice
];
const input = (o: Partial<PipelineInput> = {}): PipelineInput => ({ outreach, open, probe: 'on', setup, old, ...o });
const byKey = (rows: ReturnType<typeof pipelineRows>) => new Map(rows.map(r => [r.key, r]));

// Stages
{
  const rows = byKey(pipelineRows(input(), now));
  check('outreach rows are Talking, and open them by inquiry', rows.get('o:i-target')?.stage === 'talking' && rows.get('o:i-target')?.href === '/admin/inquiries/i-target' && rows.get('o:i-replied')?.stage === 'talking');
  check('…a course that came to us and has not said yes is Talking', rows.get('p:i-lead')?.stage === 'talking');
  check('…one that said yes with no course yet is Setting up, with Create the course', rows.get('p:i-yes')?.stage === 'setup' && rows.get('p:i-yes')?.right === 'Create the course' && rows.get('p:i-yes')?.hot === true);
  check('a v2 setup in progress is Setting up and opens the course by its id', rows.get('s:c-progress')?.stage === 'setup' && rows.get('s:c-progress')?.href === '/admin/onboarding/c-progress' && rows.get('s:c-progress')?.mid === '2 of 7 steps · waiting on Pat');
  check('a v2 setup with readyAt is Ready to go live, with Set live', rows.get('s:c-ready')?.stage === 'ready' && rows.get('s:c-ready')?.right === 'Set live' && rows.get('s:c-ready')?.hot === true);
  check('a live setup is not in the pipeline (it is on Golf courses)', !rows.has('s:c-live'));
  check('a snoozed course says until when and is not due', /^Snoozed until /.test(rows.get('o:i-replied')?.right ?? '') && rows.get('o:i-replied')?.hot === false);
  check('a due outreach step is due now', rows.get('o:i-target')?.hot === true && rows.get('o:i-target')?.right === 'Email 1 · Today');
  check('an overdue old-setup row is red (late), a test course marked', rows.get('x:x-oldcourse')?.late === true && rows.get('x:x-oldcourse')?.hot === false && rows.get('x:x-oldcourse')?.test === true);
  const order = pipelineRows(input(), now).filter(r => r.stage === 'talking').map(r => r.key);
  check('Talking lists the furthest along first (replied before a new lead before a target)', order.indexOf('o:i-replied') < order.indexOf('p:i-lead') && order.indexOf('p:i-lead') < order.indexOf('o:i-target'), order);
}

// The old setup's rows follow Onboarding's rule
{
  const on = oldRowsShown(input()).map(r => r.key);
  check('v2 on: an old row whose course has a v2 setup is left out', !on.includes('x-v2'));
  check('…an old-flow course and an inquiry mid-way through the old sheet stay', on.includes('x-oldcourse') && on.includes('x-sheet'));
  check('…an inquiry not on the old sheet is left out (the open list has it)', !on.includes('x-pending'));
  const rows = byKey(pipelineRows(input(), now));
  check('…an old row already listed by its inquiry is not listed twice', !rows.has('x:x-dup') && rows.has('p:i-lead'));
  check('…the old record opens by inquiry, a course built by hand on the old list', rows.get('x:x-sheet')?.href === '/admin/inquiries/i-sheet' && rows.get('x:x-oldcourse')?.href === '/admin/onboarding');
  const off = oldRowsShown(input({ probe: 'off', setup: null })).map(r => r.key);
  check('v2 off: every old row, and no v2 setup', off.length === old.length && setupsShown(input({ probe: 'off' })).length === 0);
  check('v2 on but its list failed: no old rows (they would double up)', oldRowsShown(input({ setup: null })).length === 0);
  check('probe unknown: no old rows and no v2 setups (stages would be wrong)', oldRowsShown(input({ probe: 'unknown' })).length === 0 && setupsShown(input({ probe: 'unknown' })).length === 0);
  const unknown = pipelineRows(input({ probe: 'unknown' }), now);
  check('…so nothing lands in Ready or as an old setup by mistake', !unknown.some(r => r.stage === 'ready' || r.key.startsWith('x:') || r.key.startsWith('s:')));
}

// When the list may be short
{
  const m = (o: Partial<PipelineInput>) => missingParts(input(o));
  check('everything read: nothing missing', JSON.stringify(m({})) === '{"talking":false,"setup":false}');
  check('the open list failed: Talking and setup (its said-yes rows) are short', JSON.stringify(m({ open: null })) === '{"talking":true,"setup":true}');
  check('the probe could not be read: setup is short', JSON.stringify(m({ probe: 'unknown' })) === '{"talking":false,"setup":true}');
  check('v2 on and its list failed: setup is short', m({ setup: null }).setup === true);
  check('v2 off (no list to read): not short', m({ probe: 'off', setup: null }).setup === false);
  check('the old list failed: setup is short', m({ old: null }).setup === true);
}

// The probe in three states, and the page uses it
(async () => {
  const fake = (status: number, body: unknown = { on: true }) => async () => ({ status, json: async () => body });
  const thrower = async () => { throw new Error('offline'); };
  check('probe: 200 {on:true} is on', await setupV2Probe(fake(200)) === 'on');
  check('probe: 404, 401, 403 are off', await setupV2Probe(fake(404)) === 'off' && await setupV2Probe(fake(401)) === 'off' && await setupV2Probe(fake(403)) === 'off');
  check('probe: 200 without on:true is off', await setupV2Probe(fake(200, { on: false })) === 'off');
  check('probe: a 5xx or no answer is unknown, never off', await setupV2Probe(fake(500)) === 'unknown' && await setupV2Probe(fake(502)) === 'unknown' && await setupV2Probe(thrower) === 'unknown');
  check('probe: a 200 with an unreadable body is unknown', await setupV2Probe(async () => ({ status: 200, json: async () => { throw new Error('bad json'); } })) === 'unknown');

  const page = readFileSync('src/app/admin/inquiries/page.tsx', 'utf8');
  check('the page builds its rows with pipelineRows and says when the list may be short (role=alert, Try again)', page.includes('pipelineRows(input)') && page.includes('missingParts(input)') && /\(missing\.talking \|\| missing\.setup\) && \(\s*<div className=\{`\$\{g\.glass\} \$\{g\.note\}`\} role="alert">/.test(page) && page.includes('{PARTIAL(missing)}'));
  check('…asks the probe alongside the other reads, not before them', /Promise\.all\(\[\s*setupV2Probe\(\),/.test(page) && !page.includes('await setupV2Probe()'));
  check('…an old row overdue is red', page.includes('r.late ? iq.late'));
  check('…?tab=calls (the old Calls tab) opens every call and the past calls', page.includes("const callsTab = params.get('tab') === 'calls';") && page.includes('useState(callsTab)') && (page.match(/useState\(callsTab\)/g) ?? []).length === 2);
  check('…?stage= is the filter', page.includes("asFilter(params.get('stage'))"));
  const calls = 'src/app/admin/inquiries/calls/page.tsx';
  check('/admin/inquiries/calls redirects to Pipeline with every call open', existsSync(calls) && readFileSync(calls, 'utf8').includes("redirect('/admin/inquiries?tab=calls')"));
  check('the course page and Overview link to Pipeline (by stage from the course page)', readFileSync('src/app/admin/inquiries/[id]/CoursePath.tsx', 'utf8').includes("label: 'Pipeline'") && pipelineHref('ready') === '/admin/inquiries?stage=ready' && pipelineHref(null) === '/admin/inquiries');

  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})();

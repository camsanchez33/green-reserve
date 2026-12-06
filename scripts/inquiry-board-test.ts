// AW-6a: the Inquiries board — which column an inquiry sits in, and its one
// next step. Pure. Run: npx tsx scripts/inquiry-board-test.ts
import { boardColumn, nextStep, BOARD_COLUMNS, type BoardInquiry } from '../src/lib/inquiry-board';
import { queueSignal, KNOWN_STATUSES, ALIVE_STATUSES, ACTIVE_STATUSES } from '../src/lib/inquiry-status';

let failed = 0;
const check = (label: string, ok: boolean, detail?: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail && !ok ? ' — ' + detail : ''}`); if (!ok) failed++; };
const now = new Date('2030-06-12T16:00:00Z'); // noon Eastern, Wednesday
const days = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
const inq = (status: string, o: Partial<BoardInquiry> = {}): BoardInquiry => ({
  id: 'i1', status, createdAt: days(10),
  events: [{ fromStatus: 'pending', toStatus: status, actorName: 'Cam', createdAt: days(5) }],
  calls: [], ...o,
});
const step = (i: BoardInquiry) => nextStep(i, undefined, now);

// AW-6c: leads.
check('the board is Leads → Talking → Setting up → Live', BOARD_COLUMNS.map(c => c.key).join(',') === 'leads,talking,setup,live');
check('a lead is in Leads', boardColumn('lead') === 'leads');
const lead = inq('lead', { events: [{ fromStatus: 'lead', toStatus: 'lead', actorName: 'Lead added by Cam', createdAt: days(10) }] });
check('a lead → Move to Talking, in place', step(lead)?.label === 'Move to Talking' && step(lead)?.action === 'start_talking');
check('a lead never nags (not your move, so not on Today)', queueSignal(lead, now).yourMove === false);
check('a lead is a known status', (KNOWN_STATUSES as readonly string[]).includes('lead'));
check('…but outside the alive/active lists the public form, Cal.com and Today read', !(ALIVE_STATUSES as readonly string[]).includes('lead') && !(ACTIVE_STATUSES as readonly string[]).includes('lead'));
check('a snoozed lead says snoozed', step(inq('lead', { snoozeUntil: new Date(now.getTime() + 5 * 86_400_000).toISOString() }))?.key === 'snoozed');

check('pending and in review are Talking', boardColumn('pending') === 'talking' && boardColumn('in_review') === 'talking');
check('sheet out, sheet in and building are Setting up', ['details_requested', 'details_submitted', 'building'].every(s => boardColumn(s) === 'setup'));
check('live is Live', boardColumn('live') === 'live');
check('rejected and archived are off the board', boardColumn('rejected') === null && boardColumn('archived') === null);

check('no call yet → Book a call', step(inq('in_review'))?.label === 'Book a call');
check('a call booked later → Get ready for the call', step(inq('in_review', { calls: [{ scheduledAt: new Date(now.getTime() + 2 * 86_400_000).toISOString(), outcome: 'scheduled' }] }))?.label === 'Get ready for the call');
check('a call today → Call at <time>', /^Call at 2:00/.test(step(inq('pending', { calls: [{ scheduledAt: '2030-06-12T18:00:00Z', outcome: 'scheduled' }] }))?.label ?? ''), step(inq('pending', { calls: [{ scheduledAt: '2030-06-12T18:00:00Z', outcome: 'scheduled' }] }))?.label);
check('a call that passed unlogged → Log the call', step(inq('in_review', { calls: [{ scheduledAt: days(2), outcome: 'scheduled' }] }))?.label === 'Log the call');
check('call done → Send the setup sheet', step(inq('in_review', { calls: [{ scheduledAt: days(1), outcome: 'talked' }] }))?.label === 'Send the setup sheet');
check('call skipped with a reason → Send the setup sheet', step(inq('in_review', { callSkippedReason: 'Knows us already' }))?.label === 'Send the setup sheet');
// RETIRE-OLD-INQUIRY (Cam 2026-12-06): the old sheet is retired; its page offers Create course and send setup link.
check('sheet out → Create course and send setup link (opens the page; no resend in place)', step(inq('details_requested'))?.key === 'create_course' && step(inq('details_requested'))?.label === 'Create course and send setup link' && step(inq('details_requested'))?.action === 'open');
check('sheet in → the same', step(inq('details_submitted'))?.key === 'create_course');
check('live → no button', step(inq('live')) === null);

// Building from the old sheet — the go-live gate its page shows (Set live needs Stripe and the agreement, nothing else).
const ev = (actorName: string, d: number) => ({ fromStatus: 'building', toStatus: 'building', actorName, createdAt: days(d) });
const built = (o: Partial<BoardInquiry> = {}) => inq('building', { events: [{ fromStatus: 'details_submitted', toStatus: 'building', actorName: 'Cam', createdAt: days(6) }, ev('Preview sent by Cam', 4), ev('Course approved their page', 2)], ...o });
check('gate not read → See what blocks going live (never "ready")', step(built())?.key === 'check_golive' && step(built())?.label === 'See what blocks going live');
check('approved page but no Stripe or agreement → Waiting on Stripe and the agreement (the approval never counted)', step(built({ oldGate: { stripe: false, agreement: false } }))?.label === 'Waiting on Stripe and the agreement');
check('…Stripe only', step(built({ oldGate: { stripe: false, agreement: true } }))?.label === 'Waiting on Stripe');
check('…the agreement only', step(built({ oldGate: { stripe: true, agreement: false } }))?.label === 'Waiting on the agreement');
check('both in → Ready: Set live', step(built({ oldGate: { stripe: true, agreement: true } }))?.key === 'set_live' && step(built({ oldGate: { stripe: true, agreement: true } }))?.label === 'Ready: Set live');
check('its course already live (the inquiry lags): never Ready: Set live, and not our move', step(built({ oldGate: { stripe: true, agreement: true, live: true } }))?.label === 'Live — open' && !queueSignal(built({ oldGate: { stripe: true, agreement: true, live: true } }), now).yourMove && queueSignal(built({ oldGate: { stripe: true, agreement: true, live: true } }), now).reason === 'Live');
check('every old-era step opens the page (nothing fires in place)', [built(), built({ oldGate: { stripe: true, agreement: true } }), inq('details_requested')].every(i => step(i)?.action === 'open'));
const qReady = queueSignal(built({ oldGate: { stripe: true, agreement: true } }), now), qWait = queueSignal(built({ oldGate: { stripe: false, agreement: true } }), now);
check('queue: ready is your move; waiting on Stripe is theirs (until it stalls)', qReady.yourMove && qReady.waitingOn === 'us' && /set it live/.test(qReady.reason) && qWait.waitingOn === 'them' && /Stripe/.test(qWait.reason));
check('queue: a sheet out or back is your move now (Create)', queueSignal(inq('details_requested'), now).yourMove && /create the course/.test(queueSignal(inq('details_requested'), now).reason));
check('no old-era step or reason mentions the preview or the sheet actions', [built(), built({ oldGate: { stripe: true, agreement: false } }), inq('details_requested'), inq('details_submitted')].every(i => !/preview|resend|build the course/i.test(`${step(i)?.label} ${queueSignal(i, now).reason}`)));


console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);

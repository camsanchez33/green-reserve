// EVENTS-2 (Cam 2026-11-09, his Events notes): the setup fits each kind, required fields go red where they are,
// Review has a purpose, and the event's page guides the course from saved to played.
// Run: npx tsx scripts/events-2-test.ts
import { readFileSync } from 'fs';
import { parsePasted } from '../src/app/events/[id]/organizer/OrganizerPanel';
import { eventNextSteps, type StepsInput } from '../src/lib/event-command';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

const base: StepsInput = { payer: 'organizer', priceCents: 8500, heldCount: 18, toMove: 0, unheld: 0, onList: 0, ungrouped: 0, unpaid: 0, signupOpen: false, keptCents: 0, guaranteeDue: 'Nov 20', guaranteedAt: null, tasksOpen: 5, tasksOverdue: 0 };
const keys = (i: StepsInput) => eventNextSteps(i).map(s => s.key).join(',');
const next = (i: StepsInput) => eventNextSteps(i).find(s => !s.done)?.key;

// 1. Which steps apply follows who pays.
ok('organizer: hold, price, deposit, headcount, their list, pairings, checklist', keys(base) === 'hold,price,deposit,headcount,list,pairings,checklist', keys(base));
ok('…no headcount step when the course doesn\'t ask for one', !keys({ ...base, guaranteeDue: null }).includes('headcount'));
ok('players pay: hold, price, sign-up open, everyone paid, pairings, checklist', keys({ ...base, payer: 'players' }) === 'hold,price,signup,paid,pairings,checklist');
ok('an event made before the question (payer \'\'): the sign-up step, no "everyone paid"', keys({ ...base, payer: '' }) === 'hold,price,signup,pairings,checklist');

// 2. Done or not from the event's own state; the first not done is next.
ok('a fresh organizer event: the deposit is next', next(base) === 'deposit');
ok('no tee times made yet (weeks out): the hold is done — they are made held', eventNextSteps({ ...base, heldCount: 0 })[0].done);
ok('booked groups in the way: the hold is not done, and says so', (() => { const h = eventNextSteps({ ...base, toMove: 2 })[0]; return !h.done && h.detail === '2 booked groups in the way'; })());
ok('no price: price is next and opens Change details', (() => { const p = eventNextSteps({ ...base, priceCents: 0 })[1]; return !p.done && p.tab === 'edit' && next({ ...base, priceCents: 0 }) === 'price'; })());
ok('players pay: "Everyone paid" needs a list and nobody unpaid', (() => {
  const p = (i: Partial<StepsInput>) => eventNextSteps({ ...base, payer: 'players', ...i }).find(s => s.key === 'paid')!;
  return !p({ onList: 0 }).done && !p({ onList: 8, unpaid: 3 }).done && p({ onList: 8, unpaid: 0 }).done && p({ onList: 8, unpaid: 3 }).detail === '3 not paid';
})());
ok('pairings: done only when everyone on the list is in a group', !eventNextSteps({ ...base, onList: 8, ungrouped: 2 }).find(s => s.key === 'pairings')!.done && eventNextSteps({ ...base, onList: 8, ungrouped: 0 }).find(s => s.key === 'pairings')!.done);
ok('everything done: nothing next', next({ ...base, keptCents: 100, guaranteedAt: '2026-11-19', onList: 8, tasksOpen: 0 }) === undefined);

// 3. The page wiring.
const detail = read('src/components/dashboard/events/EventDetail.tsx');
// EVENTS-3 (Cam 2026-11-17, the approved mockup): the steps are the Checklist beside the tabs, each opening to say
// what it is and how, then the course's own steps (its tasks).
ok('the Checklist shows the steps from eventNextSteps, then the course\'s own steps', detail.includes('const steps = eventNextSteps({') && detail.includes('Checklist · {stepsDone} of {stepsAll}') && detail.includes('{e.tasks.map(t => {'));
ok('the event is in tabs: Overview · Players · Sign-up · Payments', detail.includes("tabs={[['overview', 'Overview'], ['players', 'Players'], ['signup', 'Sign-up'], ['money', 'Payments']]}"));
ok('parts stay mounted (hidden), and the Players part still prints from any tab', detail.includes("(tab === 'overview' ? '' : 'hidden')") && detail.includes("(tab === 'money' ? '' : 'hidden')") && detail.includes("<div className={tab === 'players' ? '' : 'hidden print:block'}>"));
ok('"Everyone paid" counts a player with a link out as not paid (only paid is paid)', detail.includes("unpaid: onList.filter(p => stateOf(p) !== 'paid').length,"));
ok('"Take payment" on the day view opens the Players tab first', detail.includes("setTab('players'); setOpenPlayer(p.id); setPayFor(p.id);"));

const setup = read('src/components/dashboard/events/EventSetup.tsx');
// Event setup, simpler (Cam 2026-12-02; mockup lanes/dashboard/events-setup-mockup.html) replaced the four-step setup and its Review.
ok('five steps for every kind; Change details runs them without Players', setup.includes("['What it is', 'Tee sheet', 'Payments', 'Players', 'Terms']") && setup.includes("eventId ? ['What it is', 'Tee sheet', 'Payments', 'Terms']"));
ok('each kind carries its own starting answers; a new event takes them', setup.includes("outing: { format: 'shotgun', payer: 'organizer', get: 'organizer' }") && setup.includes("league: { format: 'tee_times', payer: 'players', get: 'signup', repeatWeekly: true }") && setup.includes('if (!eventId) {'));
ok('required fields go red under themselves and clear when fixed (no line at the bottom for them)', setup.includes("const err = tried ? errs : {};") && setup.includes('<Msg k="name" />') && setup.includes('<Msg k="players" />') && setup.includes('<Msg k="rainDate" />'));
ok('an organizer needs a name and an email, so the link can be sent', setup.includes("e.org = 'Their name and an email, so we can send the pay link.'") && setup.includes("e.org = 'Their name and an email, so we can send them the link.'"));
ok('Back is an arrow; no explainer line under the step bar', setup.includes('aria-label="Back"') && !setup.includes('const WHY'));
ok('the terms wording comes only from describeEventTerms()', setup.includes('describeEventTerms({') && !setup.includes('Full refund if you cancel'));
ok('pay at sign-up only for sign-ups with payments on and players paying; otherwise later', setup.includes("const pay = get === 'signup' && payOn && f.payer === 'players' ? 'now' : 'later';") && (setup.match(/signupPay: /g) ?? []).length === 1);
ok('the players\' pay link only for a list with payments on and players paying, and only once its page is live', setup.includes("if (payOn && f.payer === 'players' && LINK_PAGES_LIVE) {") && setup.includes("act<{ playersPayUrl: string }>(id, 'players_pay_link')"));
ok('the organizer and players\' pay links are made now their golfer pages are built', setup.includes('export const LINK_PAGES_LIVE = true;') && setup.includes("if (get === 'organizer' && LINK_PAGES_LIVE) {"));
{
  const org = readFileSync('src/app/events/[id]/organizer/page.tsx', 'utf8'), orgPanel = readFileSync('src/app/events/[id]/organizer/OrganizerPanel.tsx', 'utf8');
  const pay = readFileSync('src/app/events/[id]/pay/page.tsx', 'utf8'), findMe = readFileSync('src/app/events/[id]/pay/FindMe.tsx', 'utf8');
  ok('the organizer page reads the event only through its token (organizerView) and never leaks the token as a referrer', org.includes('await organizerView(id, token)') && org.includes("referrer: 'no-referrer'") && !org.includes('prisma'));
  ok('the organizer page changes players only through the token-gated route, sending the token', orgPanel.includes('`/api/event-organizer/${eventId}`') && orgPanel.includes('...body, token'));
  ok('the organizer page charges nothing itself: the bill is paid on the existing pay page', !/stripe|paymentMethod/i.test(orgPanel) && orgPanel.includes('l.payUrl'));
  ok('the players\' pay page reads the event only through its token (playersPayView) and never leaks the token as a referrer', pay.includes('await playersPayView(id, token)') && pay.includes("referrer: 'no-referrer'") && !pay.includes('prisma'));
  {
    const qs = [{ id: 'handicap', label: 'Handicap', required: false }];
    const p = parsePasted('Name, Email, Phone, Handicap\n"Smith, John",j@x.com,,12\n\nAl Green\tal@x.com\t5551234567\t9', qs);
    ok('a pasted list skips the header and blank lines, keeps commas inside quotes, and reads tabs', p.length === 2 && p[0].name === 'Smith, John' && p[0].email === 'j@x.com' && p[0].answers.handicap === '12' && p[1].phone === '5551234567' && p[1].answers.handicap === '9');
  }
  ok('the players\' pay page charges nothing itself and only follows a link to the event pay page', !/stripe|paymentMethod/i.test(findMe) && findMe.includes("from '@/lib/event-pay-path'")
    && readFileSync('src/lib/event-pay-path.ts', 'utf8').includes("u.pathname.startsWith('/pay/event/')"));
}
// "Bill at Save" (Cam 2026-12-13, #751): the organizer's bill is made by the server's setup_bill (lib/event-payments
// organizerBillAtSave, through createPayLink), after the list goes on; never by the client's own pay-link call.
ok('the organizer\'s bill is made at Save only through the payments route\'s setup_bill, never a pay-link of its own', setup.includes("JSON.stringify({ action: 'setup_bill', ...plan })") && !setup.includes("action: 'link'") && setup.includes('if (orgPays) { const b = await billFor(id, planBody(f));'));
ok('…after the list is added, so a list longer than expected is counted', setup.indexOf("act<{ event: { entrants: unknown[] } }>(id, 'players_add'") < setup.indexOf('if (orgPays) { const b = await billFor(id, planBody(f));'));
ok('…Change details brings it up to date, and stays open saying why if it couldn\'t', setup.includes("JSON.stringify({ ...body(), ...planBody(f), action: 'update' })") && setup.includes('if (r.data.billError)') && setup.includes('the organizer’s bill wasn’t updated'));
ok('…on the server: the event route\'s update calls organizerBillAtSave itself', read('src/app/api/operator/events/[id]/route.ts').includes('const b = await organizerBillAtSave(courseId, id, g.session.actorLabel, { plan: plan.value, noNewBill: plan.value == null });'));
ok('…the course chooses one payment or a deposit now (an amount or a percent of the bill) (Cam 2026-12-13)', setup.includes("{ key: 'one', title: 'One payment'") && setup.includes("{ key: 'deposit', title: 'A deposit now'") && setup.includes('<option value="pct">Percent of the bill</option>'));
ok('…a bill that wasn\'t made says why in the done view (no silent failure)', setup.includes('error: `The organizer’s bill wasn’t made: ${billError}`'));
ok('…the organizer\'s link is emailed ("Pay and enter players") only once there is a bill to pay', setup.includes("(!orgPays || done.billMade)"));
ok('turning payments off reports pay links cancelled, and keeps the pop-up open on any that could not be', setup.includes('r.data.linkErrors ?? []') && setup.includes('if (failed.length) {') && setup.includes('unpaid pay link'));
// #751 (Cam 2026-12-13): groups come from who players name, placed as they come in; setup asks nothing about them.
ok('setup asks no groups question (players are placed as they come in, #751)', !setup.includes('How the groups are made') && setup.includes('They’re in groups now.'));
ok('an event hold that could not be worked out says why', setup.includes('setPreviewError(r.error)') && setup.includes('{previewError ? <p role="alert"'));
const list = read('src/components/dashboard/events/EventsList.tsx');
ok('the list reads Coming up (This week, then Later), then Past events folded', list.includes('>Coming up</h2>') && list.includes('>This week</div>') && list.includes('>Later</div>') && list.includes('Past events · {past.length}'));

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log('events-2: all passed');

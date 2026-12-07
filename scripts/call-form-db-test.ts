// The structured call form (Cam 2026-12-07) against a real database, through the page's own route
// (POST /api/admin/course-path save_call and log_call) and Create course (POST /api/admin/course-setup):
//   gates (signed out, a viewer, a support login, a manager without the Pipeline area), the autosave's merge, what a
//   viewer may read, each result with its required next step and what it does (Follow-up call books the next call,
//   Thinking it over sets the day, Not a fit closes with its reason, Said yes stamps the yes), the readable summary
//   on the timeline, the summary emailed to the admin inbox (content, recipient, a failed send), and the setup pre-fill: plain course facts written once, on the new course, and nothing else.
// Resend is stubbed: every email is captured, none leaves.
//   npx tsx scripts/call-form-db-test.ts
import { NextRequest } from 'next/server';

let jar: Record<string, string> = {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextHeaders = require('next/headers');
nextHeaders.headers = async () => new Headers({ 'user-agent': 'test-browser' });
nextHeaders.cookies = async () => ({ get: (n: string) => (jar[n] ? { name: n, value: jar[n] } : undefined), getAll: () => Object.entries(jar).map(([name, value]) => ({ name, value })), has: (n: string) => n in jar, set: () => {} });
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextServer = require('next/server');
nextServer.after = (task: unknown) => { void Promise.resolve(typeof task === 'function' ? (task as () => unknown)() : task).catch(() => {}); };
type Sent = { to: string; subject: string; html: string; text: string };
const sent: Sent[] = [];
let sendFails = false;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('resend').Resend = class { emails = { send: async (o: Sent) => { if (sendFails) return { data: null, error: { message: 'Resend down' } }; sent.push(o); return { data: { id: 'stub' }, error: null }; } }; };
process.env.RESEND_API_KEY ||= 're_test';

import { prisma } from '../src/lib/prisma';
import { signAdminToken } from '../src/lib/admin-session';
import { setupV2Switch } from '../src/lib/onboarding-switch';
import { coursePath } from '../src/lib/course-path-server';
import { saveCallNotes, logOutreachCall } from '../src/lib/outreach-server';
import { callPrefill } from '../src/lib/call-form-server';
import { ADMIN_EMAIL } from '../src/lib/contact';
import { POST as pathPOST } from '../src/app/api/admin/course-path/route';
import { POST as setupPOST } from '../src/app/api/admin/course-setup/route';
import { GET as inquiriesGET } from '../src/app/api/admin/inquiries/route';

const TAG = 'callformdbtest';
const MAIL = (n: string) => `${TAG}+${n}@t.local`;
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); if (!ok) failed++; };
const full = { canSeeContactDetails: true }, viewerOnly = { canSeeContactDetails: false };
const INQ = { contactTitle: 'General manager', phone: '+19195550153', address: '', zipCode: '', courseType: '', lookingFor: [] as string[] };
const send = (handler: (r: NextRequest, c: never) => Promise<Response>, url: string) => async (body: unknown) => {
  const r = await handler(new NextRequest(`http://localhost${url}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'user-agent': 'test-browser' } }), undefined as never);
  return { status: r.status, j: await r.json().catch(() => ({})) as Record<string, unknown> };
};
const path = send(pathPOST, '/api/admin/course-path');
const setup = send(setupPOST, '/api/admin/course-setup');
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

async function cleanup() {
  const ids = (await prisma.course.findMany({ where: { name: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.sentMessage.deleteMany({ where: { inquiryId: { in: (await prisma.courseInquiry.findMany({ where: { courseName: { startsWith: TAG } }, select: { id: true } })).map(i => i.id) } } });
  await prisma.courseInquiry.deleteMany({ where: { courseName: { startsWith: TAG } } });
  await prisma.sentMessage.deleteMany({ where: { OR: [{ courseId: { in: ids } }, { to: { startsWith: TAG } }] } }).catch(() => {});
  await prisma.adminAuditLog.deleteMany({ where: { actorName: { startsWith: TAG } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
  await prisma.adminUser.deleteMany({ where: { email: { startsWith: TAG } } });
}
const mkInquiry = (n: string, extra: Record<string, unknown> = {}) => prisma.courseInquiry.create({ data: { ...INQ, firstName: 'Glenn', lastName: 'Mabry', contactName: 'Glenn Mabry', email: MAIL(n.toLowerCase().replace(/\s+/g, '-')), courseName: `${TAG} ${n}`, city: 'Wilson', state: 'NC', source: 'Demo booking', additionalNotes: 'We lose a lot of tee times to no-shows.', status: 'pending', ...extra } });
const mkCall = (inquiryId: string, minsAgo = 5) => prisma.call.create({ data: { kind: 'discovery', inquiryId, scheduledAt: new Date(Date.now() - minsAgo * 60_000), bookedByCourse: true, createdBy: 'calcom:abc' } });

async function main() {
  await cleanup();
  setupV2Switch.isOn = () => true;
  const mk = (role: string, areas: string[]) => prisma.adminUser.create({ data: { name: `${TAG} ${role}${areas.length}`, email: MAIL(`admin-${role}-${areas.length}`), passwordHash: 'x', role, active: true, areas, areasSetAt: new Date() } });
  const [manager, support, viewer, noArea] = [await mk('manager', ['pipeline', 'courses']), await mk('support', ['pipeline']), await mk('viewer', ['pipeline']), await mk('manager', [])];
  const as = async (a: { id: string; email: string; name: string; role: string }) => { jar = { admin_session: await signAdminToken({ adminId: a.id, email: a.email, name: a.name, role: a.role as 'manager', mfa: true, sv: 0 }) }; };

  const inq = await mkInquiry('Tall Pines');
  const call = await mkCall(inq.id);
  const base = { inquiryId: inq.id, callId: call.id };

  // ── Gates ──
  jar = {};
  check('signed out: 401 on the autosave and the log', (await path({ action: 'save_call', ...base })).status === 401 && (await path({ action: 'log_call', ...base, result: 'said_yes' })).status === 401);
  await as(viewer);
  check('a viewer is refused both writes', (await path({ action: 'save_call', ...base, patch: { topics: { green_fees: { covered: true } } } })).status === 403 && (await path({ action: 'log_call', ...base, result: 'said_yes' })).status === 403);
  await as(support);
  check('a support login is refused both writes (manager and up)', (await path({ action: 'save_call', ...base })).status === 403 && (await path({ action: 'log_call', ...base, result: 'said_yes' })).status === 403);
  await as(noArea);
  check('a manager without the Pipeline area is refused', (await path({ action: 'save_call', ...base })).status === 403);
  check('…and nothing was written by any of them', (await prisma.call.findUniqueOrThrow({ where: { id: call.id } })).formJson === null);

  // ── The autosave ──
  await as(manager);
  const s1 = await path({ action: 'save_call', ...base, patch: { topics: { green_fees: { covered: true, fields: { weekday: 3800, weekend: 4600 } }, tee_times: { covered: true, fields: { holes: '18', par: 72, interval: '10', first: '07:00', last: '17:30' } } } }, agendaNotes: { green_fees: 'Seniors $30 on Tuesdays' } });
  const s2 = await path({ action: 'save_call', ...base, patch: { topics: { green_fees: { fields: { weekend: null, twilight: 3000 } }, people: { fields: { decider: 'Carol Hill', deciderRole: 'gm' } }, booking_today: { covered: true, fields: { how: ['phone', 'software'], software: 'ForeUp', pains: ['no_shows', 'phone_tied_up'] } }, assets: { fields: { website: 'tallpines.example.com', address: '12 Fairway Rd' } }, carts_caddies: { fields: { range: true, cartFee: 1800 } }, resident_member: { fields: { memberships: true } } } }, notes: 'Friendly. Wants a demo for the board.' });
  check('autosave: two saves merge, a cleared field goes, the rest stays', s1.status === 200 && s2.status === 200, [s1, s2]);
  let row = await prisma.call.findUniqueOrThrow({ where: { id: call.id } });
  const stored = row.formJson as { v: number; topics: Record<string, { covered: boolean; fields: Record<string, unknown> }> };
  check('stored on the call as structured answers (Call.formJson)', stored.v === 1 && stored.topics.green_fees.fields.weekday === 3800 && stored.topics.green_fees.fields.twilight === 3000 && !('weekend' in stored.topics.green_fees.fields) && stored.topics.tee_times.fields.par === 72 && stored.topics.people.fields.decider === 'Carol Hill', stored);
  check('…the topic note stays where every older reader finds it, and the call is still a draft', JSON.parse(row.answersJson).items.green_fees.note === 'Seniors $30 on Tuesdays' && row.notes === 'Friendly. Wants a demo for the board.' && row.outcome === 'scheduled');
  check('autosave: a bad value, an unknown topic and another course’s call are refused, nothing changed', (await path({ action: 'save_call', ...base, patch: { topics: { tee_times: { fields: { par: 9000 } } } } })).status === 400 && (await path({ action: 'save_call', ...base, patch: { topics: { nope: { covered: true } } } })).status === 400
    && (await path({ action: 'save_call', inquiryId: (await mkInquiry('Other')).id, callId: call.id, patch: { topics: { green_fees: { covered: false } } } })).status === 404
    && JSON.stringify((await prisma.call.findUniqueOrThrow({ where: { id: call.id } })).formJson) === JSON.stringify(row.formJson));
  // The older notes autosave and this one take the same row lock: neither drops the other's.
  await Promise.all([saveCallNotes(call.id, { agendaNotes: { cancellation: 'None today' } }), path({ action: 'save_call', ...base, patch: { topics: { cancellation: { covered: true, fields: { hasPolicy: false } } } } })]);
  row = await prisma.call.findUniqueOrThrow({ where: { id: call.id } });
  check('two saves at once keep each other’s work', JSON.parse(row.answersJson).items.cancellation.note === 'None today' && (row.formJson as typeof stored).topics.cancellation.fields.hasPolicy === false && JSON.parse(row.answersJson).items.green_fees.note === 'Seniors $30 on Tuesdays');

  // ── Reading it: support and up, and a viewer ──
  let p = (await coursePath({ inquiryId: inq.id }, full))!;
  const mine = p.calls.find(k => k.id === call.id)!;
  check('read: the form comes back whole, 4 of 11 covered', mine.form.topics.people.fields.decider === 'Carol Hill' && mine.covered === 4 && mine.lines.some(l => l.key === 'green_fees' && l.text === 'Weekday $38 · Twilight $30' && l.note === 'Seniors $30 on Tuesdays'), mine.lines);
  const seen = (await coursePath({ inquiryId: inq.id }, viewerOnly))!.calls.find(k => k.id === call.id)!;
  check('a viewer reads the picks and numbers, never a name, typed text or a note', !JSON.stringify(seen).includes('Carol') && !JSON.stringify(seen).includes('ForeUp') && !JSON.stringify(seen).includes('Seniors') && !JSON.stringify(seen).includes('Fairway') && !JSON.stringify(seen).includes('Friendly') && seen.lines.some(l => l.text.includes('Pain points: No-shows, Phone tied up')) && seen.form.topics.tee_times.fields.par === 72, seen.lines);

  // The older read of one inquiry (GET /api/admin/inquiries?id=) answers viewers and sends each call's columns: never the form.
  const oldRead = async () => { const r = await (inquiriesGET as (r: NextRequest, c: never) => Promise<Response>)(new NextRequest(`http://localhost/api/admin/inquiries?id=${inq.id}`), undefined as never); return { status: r.status, text: await r.text() }; };
  await as(viewer);
  const vr = await oldRead();
  check('a viewer’s GET /api/admin/inquiries?id= carries no formJson and none of the form’s typed words', vr.status === 200 && vr.text.includes(call.id) && !vr.text.includes('formJson') && !vr.text.includes('Carol Hill') && !vr.text.includes('ForeUp') && !vr.text.includes('12 Fairway Rd'), vr.text.slice(0, 300));
  await as(manager);
  const mr = await oldRead();
  check('…nor does a manager’s: the form is read from the one page’s route only', mr.status === 200 && !mr.text.includes('formJson') && mr.text.includes('"answersJson"'));

  // ── Outcome: each result needs its next step; nothing is logged until it has it ──
  const noTime = await path({ action: 'log_call', ...base, result: 'follow_up_call' });
  const noDay = await path({ action: 'log_call', ...base, result: 'thinking' });
  const noWhy = await path({ action: 'log_call', ...base, result: 'not_a_fit' });
  const noHow = await path({ action: 'log_call', ...base });
  check('a follow-up call without its time, thinking it over without a day, not a fit without a reason, no result: each 400 in plain words', noTime.j.error === 'Pick the date and time of the follow-up call.' && noDay.j.error === 'Pick the day to check back with them.' && noWhy.j.error === 'Pick why it isn’t a fit.' && noHow.j.error === 'Pick how the call went.', [noTime, noDay, noWhy, noHow]);
  check('…and the call is still not logged', (await prisma.call.findUniqueOrThrow({ where: { id: call.id } })).outcome === 'scheduled');
  // A log that is refused leaves no outcome on the draft, and a call cancelled afterwards never reads as that outcome.
  const inqR = await mkInquiry('Refused'); const callR = await prisma.call.create({ data: { kind: 'discovery', inquiryId: inqR.id, scheduledAt: new Date(Date.now() + 3 * 3600_000), createdBy: 'Test Admin' } });
  const early = await path({ action: 'log_call', inquiryId: inqR.id, callId: callR.id, result: 'said_yes', patch: { topics: { green_fees: { covered: true, fields: { weekday: 4000 } } } } });
  let rowR = await prisma.call.findUniqueOrThrow({ where: { id: callR.id } });
  check('a refused log keeps the answers as a draft and stores no outcome', early.status === 400 && rowR.outcome === 'scheduled' && (rowR.formJson as { topics: Record<string, unknown>; outcome: Record<string, unknown> }).topics.green_fees !== undefined && JSON.stringify((rowR.formJson as { outcome: unknown }).outcome) === '{}' && !sent.some(m => m.subject.includes('Refused')), [early, rowR.formJson]);
  await prisma.call.update({ where: { id: callR.id }, data: { outcome: 'talked', result: 'follow_up' } });
  check('a second log answered 409 stores no outcome either', (await path({ action: 'log_call', inquiryId: inqR.id, callId: callR.id, result: 'not_a_fit', reason: 'Price' })).status === 409 && JSON.stringify(((await prisma.call.findUniqueOrThrow({ where: { id: callR.id } })).formJson as { outcome: unknown }).outcome) === '{}');
  // Even with an outcome left on the row (a draft from before this rule), a cancelled call reads as cancelled.
  await prisma.call.update({ where: { id: callR.id }, data: { outcome: 'cancelled', result: null, formJson: { v: 1, topics: {}, outcome: { result: 'said_yes' } } } });
  let pR = (await coursePath({ inquiryId: inqR.id }, full))!;
  check('the 409-then-cancel case: the call and the timeline say Cancelled, never Said yes', pR.calls[0].resultLabel === 'Cancelled' && pR.calls[0].form.outcome.result === undefined && pR.timeline.find(t => t.kind === 'call')!.text.startsWith('Call · Cancelled') && pR.stage !== 'yes' && !pR.saidYesAt, [pR.calls[0].resultLabel, pR.stage]);
  await prisma.call.update({ where: { id: callR.id }, data: { outcome: 'talked', result: 'follow_up', formJson: { v: 1, topics: {}, outcome: { result: 'not_a_fit', reason: 'Price', reasonNote: 'Too dear' } } } });
  pR = (await coursePath({ inquiryId: inqR.id }, full))!;
  check('…and a form outcome that disagrees with the call log is not read: the log’s own word, no reason', pR.calls[0].resultLabel === 'Follow up' && pR.calls[0].reason === null && pR.calls[0].reasonNote === null && !pR.timeline.find(t => t.kind === 'call')!.lines!.some(l => l.startsWith('Not a fit')));

  // Follow-up call: logged, and the next call is on the calendar.
  const nextAt = inDays(3);
  const fu = await path({ action: 'log_call', ...base, result: 'follow_up_call', nextCallAt: nextAt, nextCallMin: 45, nextCallDirection: 'they_call', nextStep: 'Send the board one-pager', patch: { topics: { fee_model: { covered: true, fields: { showed: ['fee_model', 'tee_sheet'], timing: 'season', objections: ['sign_off'] } } } }, agendaNotes: { fee_model: 'Board meets in January' } });
  check('Follow-up call: logged in one go', fu.status === 200 && fu.j.result === 'follow_up_call' && (fu.j.next as { ok: boolean }).ok, fu);
  row = await prisma.call.findUniqueOrThrow({ where: { id: call.id } });
  const nextCall = await prisma.call.findFirst({ where: { inquiryId: inq.id, outcome: 'scheduled' } });
  check('…the call is talked, with the next step and the outcome on its form', row.outcome === 'talked' && row.result === 'follow_up' && row.nextStep === 'Send the board one-pager' && (row.formJson as { outcome: { result: string } }).outcome.result === 'follow_up_call' && (row.formJson as typeof stored).topics.fee_model.fields.timing === 'season');
  check('…and the next call is booked for that time, 45 minutes, they call', !!nextCall && nextCall.scheduledAt.toISOString() === nextAt && nextCall.durationMin === 45 && nextCall.direction === 'they_call');
  // The summary to the admin inbox, for the follow-up to be drafted from.
  const mail = sent.find(m => m.subject === `Call logged: ${TAG} Tall Pines`);
  check('the summary is emailed once, to the admin inbox only, after the log', sent.filter(m => m.subject.startsWith('Call logged')).length === 1 && !!mail && mail.to === ADMIN_EMAIL && (fu.j.summary as { sent: boolean }).sent === true, sent.map(m => [m.to, m.subject]));
  const t = mail?.text ?? '';
  check('…who, when, the result, the next step and the date', t.includes('Glenn Mabry, General manager') && t.includes(MAIL('tall-pines')) && t.includes('+19195550153') && t.includes('Follow-up call') && t.includes('Send the board one-pager') && /Next call \w{3}, \w{3} \d+ at /.test(t), t);
  check('…the structured answers per agenda topic, in plain text, with the notes', t.includes('Weekday $38 · Twilight $30') && t.includes('Seniors $30 on Tuesdays') && t.includes('Holes: 18 · Par: 72 · Interval: 10 min') && t.includes('Who decides: Carol Hill') && t.includes('Objections: Needs sign-off') && t.includes('Board meets in January') && t.includes('Friendly. Wants a demo for the board.'));
  check('…and a link to the course’s admin page', t.includes(`/admin/inquiries/${inq.id}`) && (mail?.html ?? '').includes(`/admin/inquiries/${inq.id}`));
  const logRow = await prisma.sentMessage.findFirst({ where: { inquiryId: inq.id, kind: 'call_logged_summary' } });
  check('…recorded as sent, and the page shows it', logRow?.status === 'sent' && logRow.to === ADMIN_EMAIL && (await coursePath({ inquiryId: inq.id }, full))!.summaryEmail?.sent === true && (await coursePath({ inquiryId: inq.id }, full))!.timeline.some(x => x.text === 'Call summary emailed to admin'));
  check('a refused log emails nothing', (await path({ action: 'log_call', ...base, result: 'said_yes' })).status === 409 && sent.filter(m => m.subject.startsWith('Call logged')).length === 1);
  check('a second log of the same call is refused', (await path({ action: 'log_call', ...base, result: 'said_yes' })).status === 409);
  await path({ action: 'save_call', ...base, patch: { topics: { season_hours: { covered: true, fields: { yearRound: true } } }, outcome: { result: 'said_yes' } } });
  row = await prisma.call.findUniqueOrThrow({ where: { id: call.id } });
  check('after the log an answer can still be added, but how it went cannot be changed by a late save', (row.formJson as typeof stored).topics.season_hours.fields.yearRound === true && (row.formJson as { outcome: { result: string } }).outcome.result === 'follow_up_call');

  p = (await coursePath({ inquiryId: inq.id }, full))!;
  const done = p.calls.find(k => k.id === call.id)!;
  const item = p.timeline.find(t => t.kind === 'call')!;
  check('the page: back at Call for the next one, the logged call reads "Follow-up call"', p.stage === 'call' && p.nextCallId === nextCall!.id && done.resultLabel === 'Follow-up call' && done.covered === 6);
  check('the timeline: one readable line per topic, in agenda order', item.text.startsWith('Call · Follow-up call') && item.lines![0] === 'Green fees: Weekday $38 · Twilight $30 — Seniors $30 on Tuesdays' && item.lines!.includes('Tee times / day: Holes: 18 · Par: 72 · Interval: 10 min · First tee time 7:00 AM · Last tee time 5:30 PM') && item.lines!.some(l => l.startsWith('Decision maker: Who decides: Carol Hill')) && item.lines!.some(l => l === 'Fee model: What we showed: Fee model, Tee sheet · Wants to start: Before next season · Objections: Needs sign-off — Board meets in January'), item.lines);
  const vItem = (await coursePath({ inquiryId: inq.id }, viewerOnly))!.timeline.find(t => t.kind === 'call')!;
  check('…a viewer’s timeline has the summary without names, typed text or notes', vItem.lines!.includes('Green fees: Weekday $38 · Twilight $30') && !vItem.lines!.join('|').includes('Carol') && !vItem.lines!.join('|').includes('Board meets') && vItem.detail == null, vItem);
  check('the follow-up is drafted as before: topics covered with their notes, the next call’s time, the next step; no rate from the form', !!p.followUp && p.followUp.callId === call.id && p.followUp.body.includes('- Green fees: Seniors $30 on Tuesdays') && p.followUp.body.includes('\n- Tee times / day\n') && p.followUp.body.includes('Our next call is') && p.followUp.body.includes('Before then: Send the board one-pager.') && !p.followUp.body.includes('$38') && !p.followUp.body.includes('ForeUp'), p.followUp?.body);

  // Thinking it over: the day to check back.
  const inq2 = await mkInquiry('Cedar Run'); const call2 = await mkCall(inq2.id);
  const day = inDays(10);
  sendFails = true;
  const th = await path({ action: 'log_call', inquiryId: inq2.id, callId: call2.id, result: 'thinking', checkBackAt: day, patch: { topics: { fee_model: { fields: { objections: ['golfer_fee'] } } } } });
  sendFails = false;
  const failedRow = await prisma.sentMessage.findFirst({ where: { inquiryId: inq2.id, kind: 'call_logged_summary' } });
  const sf = (await coursePath({ inquiryId: inq2.id }, full))!.summaryEmail, sv = (await coursePath({ inquiryId: inq2.id }, viewerOnly))!.summaryEmail;
  check('the summary email failing never blocks or undoes the log: the call is logged, the failure is recorded and shown', th.status === 200 && (th.j.summary as { sent: boolean; error: string }).sent === false && /Resend down/.test((th.j.summary as { error: string }).error) && (await prisma.call.findUniqueOrThrow({ where: { id: call2.id } })).outcome === 'talked'
    && failedRow?.status === 'failed' && failedRow.to === ADMIN_EMAIL && sf?.sent === false && /Resend down/.test(sf.error ?? '') && sv?.sent === false && sv.error === null, [th, failedRow, sf]);
  const after2 = await prisma.courseInquiry.findUniqueOrThrow({ where: { id: inq2.id } });
  p = (await coursePath({ inquiryId: inq2.id }, full))!;
  check('Thinking it over: logged, the day set, no call booked, stage Follow-up', th.status === 200 && after2.nextFollowUpAt?.toISOString() === day && !(await prisma.call.count({ where: { inquiryId: inq2.id, outcome: 'scheduled' } })) && p.stage === 'followup' && p.calls[0].resultLabel === 'Thinking it over' && after2.status === 'pending', th);

  // Not a fit: closes with the reason picked.
  const inq3 = await mkInquiry('Stone Bridge'); const call3 = await mkCall(inq3.id);
  const nf = await path({ action: 'log_call', inquiryId: inq3.id, callId: call3.id, result: 'not_a_fit', reason: 'Uses another platform', reasonNote: 'Three more years on their contract', recheckAt: inDays(30) });
  const after3 = await prisma.courseInquiry.findUniqueOrThrow({ where: { id: inq3.id } });
  p = (await coursePath({ inquiryId: inq3.id }, full))!;
  const nfMail = sent.find(m => m.subject === `Call logged: ${TAG} Stone Bridge`);
  check('the summary of a Not a fit names the reason and goes only to the admin inbox', !!nfMail && nfMail.to === ADMIN_EMAIL && nfMail.text.includes('Not a fit: Staying with what they use — Three more years on their contract') && sent.every(m => !m.subject.startsWith('Call logged') || m.to === ADMIN_EMAIL));
  const ledger = (await prisma.inquiryStatusEvent.findMany({ where: { inquiryId: inq3.id } })).map(e => e.actorName ?? '');
  check('the ledger line uses the form’s word: "Call logged — Not a fit", never "Not now" beside it', ledger.some(a => a.startsWith('Call logged — Not a fit — by')) && !ledger.some(a => a.includes('Not now')), ledger);
  check('Not a fit: the course is closed with that reason, and no recheck date', nf.status === 200 && after3.status === 'rejected' && after3.closedReason === 'Uses another platform' && after3.nextFollowUpAt === null && !!p.closed, [nf, after3.status, after3.closedReason]);
  check('…the call says so, with the reason; the words typed with it are support and up', p.calls[0].resultLabel === 'Not a fit' && p.calls[0].reason === 'Uses another platform' && p.calls[0].reasonNote === 'Three more years on their contract' && p.timeline.find(t => t.kind === 'call')!.lines!.includes('Not a fit: Uses another platform — Three more years on their contract')
    && (await coursePath({ inquiryId: inq3.id }, viewerOnly))!.calls[0].reasonNote === null);
  const inq4 = await mkInquiry('Quail Hollow'); const call4 = await mkCall(inq4.id);
  const recheck = inDays(90);
  await path({ action: 'log_call', inquiryId: inq4.id, callId: call4.id, result: 'not_a_fit', reason: 'Not now', recheckAt: recheck });
  const after4 = await prisma.courseInquiry.findUniqueOrThrow({ where: { id: inq4.id } });
  check('Not a fit, "Timing: not now": closed as Not now with its recheck date (the Outreach list’s Not now)', after4.status === 'rejected' && after4.closedReason === 'Not now' && after4.nextFollowUpAt?.toISOString() === recheck);
  check('a closed course’s call cannot be logged from the form', (await path({ action: 'log_call', inquiryId: inq4.id, callId: (await mkCall(inq4.id)).id, result: 'said_yes' })).status === 409);

  // The ledger word is the form's only when it is a label for the result being logged.
  const inqL = await mkInquiry('Label'); const callL = await mkCall(inqL.id);
  await logOutreachCall(callL.id, { result: 'not_now', resultLabel: 'Said yes' }, 'Test Admin');
  const inqM = await mkInquiry('Label Two'); const callM = await mkCall(inqM.id);
  await logOutreachCall(callM.id, { result: 'follow_up', followUpAt: inDays(3), resultLabel: 'Thinking it over' }, 'Test Admin');
  const inqN = await mkInquiry('Label Three'); const callN = await mkCall(inqN.id);
  await logOutreachCall(callN.id, { result: 'follow_up', followUpAt: inDays(3), resultLabel: '<b>anything</b>' }, 'Test Admin');
  const wordOf = async (id: string) => (await prisma.inquiryStatusEvent.findMany({ where: { inquiryId: id } })).map(e => e.actorName ?? '').find(a => a.startsWith('Call logged')) ?? '';
  check('a result label for a different result is ignored: the default word is written', (await wordOf(inqL.id)) === 'Call logged — Not now — by Test Admin' && !(await wordOf(inqL.id)).includes('Said yes'), await wordOf(inqL.id));
  check('…a label that belongs to the result is used, and free text never is', (await wordOf(inqM.id)) === 'Call logged — Thinking it over — by Test Admin' && (await wordOf(inqN.id)) === 'Call logged — Follow up — by Test Admin', [await wordOf(inqM.id), await wordOf(inqN.id)]);

  // The outcome write after the log fails (the database refuses it): the call stays logged, the route answers
  // success, the summary is emailed and the audit row is written; the page falls back to the call log's own word.
  const inqF = await mkInquiry('Outcome Fails'); const callF = await mkCall(inqF.id);
  await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ${TAG}_refuse() RETURNS trigger AS $$ BEGIN IF NEW.id = '${callF.id}' AND NEW."formJson"->'outcome'->>'result' IS NOT NULL THEN RAISE EXCEPTION 'outcome write refused (test)'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe(`CREATE TRIGGER ${TAG}_refuse_t BEFORE UPDATE ON "Call" FOR EACH ROW EXECUTE FUNCTION ${TAG}_refuse()`);
  const auditsBefore = await prisma.adminAuditLog.count({ where: { actorName: { startsWith: TAG }, action: 'outreach_call_log' } });
  let ff: Awaited<ReturnType<typeof path>>;
  try {
    ff = await path({ action: 'log_call', inquiryId: inqF.id, callId: callF.id, result: 'thinking', checkBackAt: inDays(6), patch: { topics: { green_fees: { covered: true, fields: { weekday: 4200 } } } } });
  } finally {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${TAG}_refuse_t ON "Call"`);
    await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${TAG}_refuse()`);
  }
  const rowF = await prisma.call.findUniqueOrThrow({ where: { id: callF.id } });
  const pF = (await coursePath({ inquiryId: inqF.id }, full))!;
  check('the outcome write failing after the log: still success, the call is logged with its answers', ff.status === 200 && ff.j.success === true && rowF.outcome === 'talked' && rowF.result === 'follow_up' && (rowF.formJson as { topics: Record<string, { fields: Record<string, unknown> }>; outcome: Record<string, unknown> }).topics.green_fees.fields.weekday === 4200 && JSON.stringify((rowF.formJson as { outcome: unknown }).outcome) === '{}', [ff, rowF.formJson]);
  check('…the summary email still goes and the audit row is still written', sent.some(m => m.subject === `Call logged: ${TAG} Outcome Fails` && m.to === ADMIN_EMAIL && m.text.includes('Thinking it over')) && (ff.j.summary as { sent: boolean }).sent === true && (await prisma.adminAuditLog.count({ where: { actorName: { startsWith: TAG }, action: 'outreach_call_log' } })) === auditsBefore + 1);
  check('…and the page degrades to the call log’s own label', pF.calls[0].resultLabel === 'Follow up' && pF.stage === 'followup', pF.calls[0].resultLabel);

  // No answer: only logs.
  const inq5 = await mkInquiry('Fox Den'); const call5 = await mkCall(inq5.id);
  const na = await path({ action: 'log_call', inquiryId: inq5.id, callId: call5.id, result: 'no_answer' });
  check('No answer: logged as no answer, nothing else moved', na.status === 200 && (await prisma.call.findUniqueOrThrow({ where: { id: call5.id } })).outcome === 'no_answer' && (await prisma.courseInquiry.findUniqueOrThrow({ where: { id: inq5.id } })).status === 'pending');

  // A call logged the old way (no form) reads as it always did.
  const inq6 = await mkInquiry('Old Way'); const call6 = await mkCall(inq6.id);
  await logOutreachCall(call6.id, { result: 'follow_up', followUpAt: inDays(4), agendaNotes: { booking_today: 'Phone only' } }, 'Test Admin');
  p = (await coursePath({ inquiryId: inq6.id }, full))!;
  check('a call from before the form: no form, its notes still on the timeline and in the follow-up', (await prisma.call.findUniqueOrThrow({ where: { id: call6.id } })).formJson === null && p.calls[0].covered === 0 && p.timeline.find(t => t.kind === 'call')!.lines!.join('|') === 'Booking method today: Phone only' && p.followUp!.body.includes('- Booking method today: Phone only') && p.calls[0].resultLabel === 'Follow up');

  // ── Said yes on the next call, then Create course: the pre-fill ──
  const yes = await path({ action: 'log_call', inquiryId: inq.id, callId: nextCall!.id, result: 'said_yes', patch: { topics: { tee_times: { fields: { par: 71 } } } } });
  check('the next call cannot be logged before it happens', yes.status === 400 && yes.j.error === 'This call has not happened yet.', yes);
  await prisma.call.update({ where: { id: nextCall!.id }, data: { scheduledAt: new Date(Date.now() - 60_000) } });
  const yes2 = await path({ action: 'log_call', inquiryId: inq.id, callId: nextCall!.id, result: 'said_yes', patch: { topics: { tee_times: { fields: { par: 71 } } } } });
  p = (await coursePath({ inquiryId: inq.id }, full))!;
  check('Said yes: logged, the yes stamped, stage Said yes', yes2.status === 200 && p.stage === 'yes' && !!p.saidYesAt && p.calls.find(k => k.id === nextCall!.id)!.resultLabel === 'Said yes', yes2);
  const pre = await callPrefill(inq.id);
  check('pre-fill read: the newest call’s par, the first call’s holes, website and address', pre.course.par === 71 && pre.course.holes === 18 && pre.course.website === 'https://tallpines.example.com/' && pre.course.address === '12 Fairway Rd', pre);
  sent.length = 0;
  const made = await setup({ action: 'create_and_send', inquiryId: inq.id });
  const course = await prisma.course.findUniqueOrThrow({ where: { id: String(made.j.courseId) }, include: { setup: true, schedules: true } });
  check('Create course: made, the setup link emailed', made.status === 200 && sent.filter(m => m.to === MAIL('tall-pines')).length === 1 && sent.filter(m => !m.subject.startsWith('Call logged')).length === 1, made);
  check('…the new course opens with holes, par, website and address from the call', course.holes === 18 && course.par === 71 && course.website === 'https://tallpines.example.com/' && course.address === '12 Fairway Rd' && course.city === 'Wilson');
  check('…nothing of the owner’s is set for them: no schedule or price, no range, the cart fee and policy at their defaults, no setup page done', course.schedules.length === 0 && course.hasDrivingRange === false && course.cartRequired === false && course.lateCancellationFeeCents === 1000 && !!course.setup && course.setup.basicsDoneAt === null && course.setup.ratesDoneAt === null && course.setup.extrasDoneAt === null && course.setup.hasMemberships === null && course.active === false);
  p = (await coursePath({ inquiryId: inq.id }, full))!;
  check('…and the timeline says what was filled in from the call', p.timeline.some(t => t.text === 'Setup filled in from the call: Holes, Par, Website, Address'), p.timeline.filter(t => t.kind === 'status').map(t => t.text));
  // The owner changes one; a second press of Create does not write over it.
  await prisma.course.update({ where: { id: course.id }, data: { par: 70, website: 'https://ownersite.example.com/' } });
  const again = await setup({ action: 'create_and_send', inquiryId: inq.id });
  const kept = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
  check('pre-fill never overwrites: a second Create finds the course and changes nothing', again.j.alreadyCreated === true && kept.par === 70 && kept.website === 'https://ownersite.example.com/' && sent.filter(m => !m.subject.startsWith('Call logged')).length === 1, again);
  // A course created with no call answers gets the plain defaults.
  const bare = await setup({ action: 'create_and_send', inquiryId: inq2.id, ownerEmail: MAIL('cedar-owner') });
  const bareCourse = bare.j.courseId ? await prisma.course.findUnique({ where: { id: String(bare.j.courseId) } }) : null;
  check('a course whose call captured none of these keeps the defaults, and no "filled in" line', !!bareCourse && bareCourse.holes === 18 && bareCourse.par === 72 && bareCourse.website === '' && bareCourse.address === '' && !(await coursePath({ inquiryId: inq2.id }, full))!.timeline.some(t => t.text.startsWith('Setup filled in')), bare);

  // 27 holes: the call said so, but the new course is left for the owner's Holes and nines step.
  const inq27 = await mkInquiry('Three Nines'); const call27 = await mkCall(inq27.id);
  await path({ action: 'log_call', inquiryId: inq27.id, callId: call27.id, result: 'said_yes', patch: { topics: { tee_times: { fields: { holes: '27', par: 108 } }, assets: { fields: { address: '9 Links Ln' } } } } });
  const made27 = await setup({ action: 'create_and_send', inquiryId: inq27.id });
  const c27 = made27.j.courseId ? await prisma.course.findUnique({ where: { id: String(made27.j.courseId) }, include: { courseProducts: true } }) : null;
  const nines27 = c27 ? await prisma.nine.count({ where: { courseId: c27.id } }) : -1;
  check('a 27-hole course: holes and par are not written (defaults stay, no nines or rounds made); the address still is', !!c27 && c27.holes === 18 && c27.par === 72 && nines27 === 0 && c27.courseProducts.length === 0 && c27.address === '9 Links Ln' && (await coursePath({ inquiryId: inq27.id }, full))!.timeline.some(t => t.text === 'Setup filled in from the call: Address'), made27);
  check('the log is audited as the call log always was', (await prisma.adminAuditLog.count({ where: { actorName: { startsWith: TAG }, action: 'outreach_call_log' } })) === 8);
  await cleanup();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
}
main().catch(e => { console.error(e); failed++; }).finally(async () => { await prisma.$disconnect(); process.exit(failed ? 1 : 0); });

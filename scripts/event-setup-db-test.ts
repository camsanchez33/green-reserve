// Event setup, simpler (Cam 2026-12-02, lanes/build.md) — Build's data half,
// part 1, against a real database: a weekly league holds its window every week
// (times made later too, and a shorter run gives weeks back), a rain date's tee
// times are held, a rain-out does what the terms say (moves to the rain date or
// cancels), a tournament keeps how they play, payments can be off (no pay
// links), an older form that leaves the new answers out can't wipe them, and
// the terms' wording comes from describeEventTerms() alone.
// Needs a database. Run: npx tsx scripts/event-setup-db-test.ts
import { PrismaClient } from '@prisma/client';
import { createEvent, updateEvent, cancelEvent, previewEvent, rainOutEvent, eventHeldTimes, EventError } from '../src/lib/course-events';
import { createPayLink, chargeEventPayment } from '../src/lib/event-payments';
import { generateTeeTimes } from '../src/lib/tee-sheet-engine';
import { eventDays, MAX_LEAGUE_WEEKS } from '../src/lib/event-hold';
import { cleanTerms, describeEventTerms, fullRefundUntil, fullRefundDue, hasTerms, type EventTerms } from '../src/lib/event-terms';

const prisma = new PrismaClient();
const TAG = 'evsetuptest';
let failed = 0;
const check = (label: string, ok: boolean, detail?: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail && !ok ? ' — ' + detail : ''}`); if (!ok) failed++; };
const throws = async (f: () => Promise<unknown>, re: RegExp) => { try { await f(); return false; } catch (e) { return e instanceof EventError && re.test(e.message); } };

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } });
  const courseId = { in: courses.map(c => c.id) };
  await prisma.booking.deleteMany({ where: { courseId } });
  await prisma.teeTime.deleteMany({ where: { courseId } });
  await prisma.courseEvent.deleteMany({ where: { courseId } });
  await prisma.teeTimeSchedule.deleteMany({ where: { courseId } });
  await prisma.blackout.deleteMany({ where: { courseId } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: TAG } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

const T = (o: Partial<EventTerms> = {}): EventTerms & { date: string } => ({ paymentsOn: true, refunds: null, refundDaysBefore: null, weatherPlan: '', rainDate: null, weatherRefunds: null, termsNote: '', date: '2031-06-20', ...o });

function pure() {
  // eventDays
  check('a one-day event holds one day', eventDays({ date: '2031-06-04' }).join() === '2031-06-04');
  const weeks = eventDays({ date: '2031-06-04', repeatWeekly: true, repeatUntil: '2031-06-25' });
  check('a weekly league holds the same weekday each week through the last week', weeks.join() === '2031-06-04,2031-06-11,2031-06-18,2031-06-25', weeks.join());
  check('a last week that is not on the weekday stops before it', eventDays({ date: '2031-06-04', repeatWeekly: true, repeatUntil: '2031-06-24' }).length === 3);
  check(`a league is capped at ${MAX_LEAGUE_WEEKS} weeks`, eventDays({ date: '2031-01-01', repeatWeekly: true, repeatUntil: '2035-01-01' }).length === MAX_LEAGUE_WEEKS);
  check('a rain date is a held day when bad weather moves the event', eventDays({ date: '2031-06-04', weatherPlan: 'move', rainDate: '2031-06-06' }).join() === '2031-06-04,2031-06-06');
  check('…but not when bad weather cancels it', eventDays({ date: '2031-06-04', weatherPlan: 'cancel', rainDate: '2031-06-06' }).length === 1);

  // cleanTerms
  const ctx = { paymentsOn: true, date: '2031-06-20' };
  check('refunds Yes needs the number of days', !cleanTerms({ refunds: 'yes' }, ctx).ok);
  const r1 = cleanTerms({ refunds: 'yes', refundDaysBefore: '7', weatherPlan: 'move', rainDate: '2031-06-21', weatherRefunds: 'no', termsNote: ' Bring your own balls. ' }, ctx);
  check('a full set of answers is kept', r1.ok && r1.value.refunds === true && r1.value.refundDaysBefore === 7 && r1.value.rainDate === '2031-06-21' && r1.value.weatherRefunds === false && r1.value.termsNote === 'Bring your own balls.', JSON.stringify(r1));
  check('moves to another day needs a rain date', !cleanTerms({ weatherPlan: 'move' }, ctx).ok);
  check('the rain date can’t be the event’s day', !cleanTerms({ weatherPlan: 'move', rainDate: '2031-06-20' }, ctx).ok);
  check('the rain date can’t be before the event', !cleanTerms({ weatherPlan: 'move', rainDate: '2031-06-19' }, ctx).ok);
  check('there is no rain-or-shine choice', !cleanTerms({ weatherPlan: 'rain_or_shine' }, ctx).ok);
  const r2 = cleanTerms({ weatherPlan: 'cancel', rainDate: '2031-06-21' }, ctx);
  check('a cancelled-for-weather event keeps no rain date', r2.ok && r2.value.rainDate === null);
  const r3 = cleanTerms({ refunds: 'yes', refundDaysBefore: 3, weatherRefunds: 'yes' }, { paymentsOn: false, date: '2031-06-20' });
  check('with payments off the refund questions are cleared', r3.ok && r3.value.refunds === null && r3.value.refundDaysBefore === null && r3.value.weatherRefunds === null, JSON.stringify(r3));
  const r4 = cleanTerms({}, { ...ctx, existing: { refunds: false, weatherPlan: 'cancel', termsNote: 'kept' } });
  check('answers left out keep what is stored', r4.ok && r4.value.refunds === false && r4.value.weatherPlan === 'cancel' && r4.value.termsNote === 'kept', JSON.stringify(r4));
  check('days before has to be a whole number', !cleanTerms({ refunds: 'yes', refundDaysBefore: '2.5' }, ctx).ok && !cleanTerms({ refunds: 'yes', refundDaysBefore: '-1' }, ctx).ok);

  // The wording comes from the answers.
  check('no answers, no terms', describeEventTerms(T()).length === 0 && !hasTerms(T()));
  check('No refunds reads plainly', describeEventTerms(T({ refunds: false })).join() === 'No refunds.');
  const full = describeEventTerms(T({ refunds: true, refundDaysBefore: 7 }));
  check('a full refund names the days and the last day', full[0] === 'Full refund until 7 days before the event (Fri, Jun 13). No refunds after that.', full[0]);
  check('one day reads "1 day"', describeEventTerms(T({ refunds: true, refundDaysBefore: 1 }))[0].startsWith('Full refund until 1 day before'));
  const wx = describeEventTerms(T({ weatherPlan: 'move', rainDate: '2031-06-21', weatherRefunds: false, termsNote: 'Collared shirts.' }));
  check('weather, weather refunds and the course’s own note follow in order', wx.join('|') === 'If there is bad weather, the event moves to Sat, Jun 21.|No refunds for bad weather.|Collared shirts.', wx.join('|'));
  check('with payments off no refund line shows', describeEventTerms(T({ paymentsOn: false, refunds: true, refundDaysBefore: 3, weatherRefunds: true, weatherPlan: 'cancel' })).join() === 'If there is bad weather, the event is cancelled.');
  check('there is no "if the course cancels" line', !describeEventTerms(T({ refunds: true, refundDaysBefore: 7, weatherPlan: 'cancel', weatherRefunds: true })).some(l => /course cancels/i.test(l)));
  // What refunds DO: the last day a full refund is due.
  check('the full refund runs to N days before', fullRefundUntil(T({ refunds: true, refundDaysBefore: 7 })) === '2031-06-13');
  check('…is due on that day and not the day after', fullRefundDue(T({ refunds: true, refundDaysBefore: 7 }), '2031-06-13') && !fullRefundDue(T({ refunds: true, refundDaysBefore: 7 }), '2031-06-14'));
  check('No refunds is never due', !fullRefundDue(T({ refunds: false }), '2030-01-01'));
}

async function main() {
  pure();
  await cleanup();
  const op = await prisma.courseOperator.create({ data: { name: 'A', email: `${TAG}@test.local`, password: 'x' } });
  const course = await prisma.course.create({ data: { name: 'Setup', slug: `${TAG}-1`, operatorId: op.id, address: '1', city: 'T', state: 'NJ', zipCode: '07000', holes: 18, liveStatus: 'live', active: true, timezone: 'UTC' } });
  const courseId = course.id;
  await prisma.teeTimeSchedule.create({ data: { courseId, daysOfWeek: [], startTime: '06:00', endTime: '19:00', intervalMinutes: 10, holes: 18, greenFeeWeekdayCents: 5000, greenFeeWeekendCents: 6000 } });

  // A weekly league, Wednesdays 4:00 PM, tee times, 6 groups, four weeks.
  const w1 = '2031-06-04', w2 = '2031-06-11', w3 = '2031-06-18', w4 = '2031-06-25';
  for (const d of [w1, w2, w3]) await generateTeeTimes(courseId, d); // week 4's times aren't made yet
  const league = { name: 'Wednesday League', kind: 'league', date: w1, format: 'tee_times', startTime: '16:00', groups: 6, payer: 'players', repeatWeekly: true, repeatUntil: w4 };
  check('a weekly league needs its last week', await throws(() => createEvent(courseId, { ...league, repeatUntil: '' }, 'o'), /last week/));
  check('the last week has to be a week or more after the first', await throws(() => createEvent(courseId, { ...league, repeatUntil: '2031-06-08' }, 'o'), /at least a week/));
  const pv = await previewEvent(courseId, league);
  check('the preview says how many weeks', pv.weeks === 4 && pv.days.length === 4, JSON.stringify({ weeks: pv.weeks, days: pv.days }));
  const { event: lg, hold } = await createEvent(courseId, league, 'o');
  check('saving holds the window in every week whose times exist', hold.held === 18, String(hold.held));
  for (const d of [w1, w2, w3]) check(`week ${d} holds 16:00 to 16:50`, (await prisma.teeTime.count({ where: { eventId: lg.id, date: d } })) === 6);
  await generateTeeTimes(courseId, w4);
  check('a later week’s times are made already held', (await prisma.teeTime.count({ where: { eventId: lg.id, date: w4, status: 'blocked' } })) === 6);
  check('…and the week after the league isn’t', (await generateTeeTimes(courseId, '2031-07-02'), await prisma.teeTime.count({ where: { courseId, date: '2031-07-02', eventId: { not: null } } })) === 0);
  check('the league is saved as weekly', (await prisma.courseEvent.findUniqueOrThrow({ where: { id: lg.id } })).repeatWeekly === true);
  // Ending two weeks sooner gives weeks 3 and 4 back.
  await updateEvent(courseId, lg.id, { ...league, repeatUntil: w2 });
  check('a shorter run gives the dropped weeks back', (await prisma.teeTime.count({ where: { eventId: lg.id, date: { in: [w3, w4] } } })) === 0
    && (await prisma.teeTime.count({ where: { courseId, date: w3, time: '16:00', status: 'available' } })) === 1);
  check('…and keeps the weeks still in it', (await prisma.teeTime.count({ where: { eventId: lg.id, date: { in: [w1, w2] } } })) === 12);
  // An older form that sends none of the new answers keeps them.
  const { repeatWeekly: _rw, repeatUntil: _ru, ...older } = league;
  await updateEvent(courseId, lg.id, older);
  const kept = await prisma.courseEvent.findUniqueOrThrow({ where: { id: lg.id } });
  check('a save that leaves the repeat out keeps it', kept.repeatWeekly && kept.repeatUntil === w2, JSON.stringify({ rw: kept.repeatWeekly, ru: kept.repeatUntil }));
  check('a rain-out isn’t done for a league week', !(await rainOutEvent(courseId, lg.id)).ok);
  await cancelEvent(courseId, lg.id);
  check('cancelling gives every week back', (await prisma.teeTime.count({ where: { eventId: lg.id } })) === 0
    && (await prisma.teeTime.count({ where: { courseId, date: { in: [w1, w2] }, time: { gte: '16:00', lte: '16:50' }, status: 'blocked' } })) === 0);

  // An outing set as a league stays one day: the repeat is only a league's.
  const { event: one } = await createEvent(courseId, { ...league, name: 'Not a league', kind: 'outing', startTime: '06:00' }, 'o');
  check('only a league repeats', !one.repeatWeekly && one.repeatUntil === null && (await prisma.teeTime.count({ where: { eventId: one.id, date: { not: w1 } } })) === 0);

  // A tournament keeps how they play; another kind doesn't.
  const tourn = { name: 'Club Championship', kind: 'tournament', date: '2031-06-20', format: 'shotgun', startTime: '08:00', players: 72, payer: 'players', playFormat: 'stableford' };
  check('an unknown format is refused', await throws(() => createEvent(courseId, { ...tourn, playFormat: 'bingo' }, 'o'), /how they play/));
  const { event: tn } = await createEvent(courseId, { ...tourn, refunds: 'yes', refundDaysBefore: 7, weatherPlan: 'move', rainDate: '2031-06-21', weatherRefunds: 'yes', termsNote: 'Collared shirts.' }, 'o');
  check('a tournament keeps how they play', tn.playFormat === 'stableford');
  check('an outing has no format', (await createEvent(courseId, { ...tourn, name: 'Outing', kind: 'outing', date: '2031-06-27' }, 'o')).event.playFormat === '');
  check('the terms answers are stored', tn.refunds === true && tn.refundDaysBefore === 7 && tn.weatherPlan === 'move' && tn.rainDate === '2031-06-21' && tn.weatherRefunds === true && tn.termsNote === 'Collared shirts.');
  // The rain date's tee times are held too (made now, and when made later).
  await generateTeeTimes(courseId, '2031-06-21');
  check('the rain date’s window is held', (await prisma.teeTime.count({ where: { eventId: tn.id, date: '2031-06-21', status: 'blocked' } })) === 34);
  // An older form keeps the terms and the format.
  const { playFormat: _pf, ...olderT } = tourn;
  await updateEvent(courseId, tn.id, olderT);
  const tn2 = await prisma.courseEvent.findUniqueOrThrow({ where: { id: tn.id } });
  check('a save without the new answers keeps the format and the terms', tn2.playFormat === 'stableford' && tn2.rainDate === '2031-06-21' && tn2.refundDaysBefore === 7);
  // Rain-out: the event moves to its rain date.
  await generateTeeTimes(courseId, '2031-06-20');
  const ro = await rainOutEvent(courseId, tn.id);
  const tn3 = await prisma.courseEvent.findUniqueOrThrow({ where: { id: tn.id } });
  check('a rain-out moves the event to its rain date', ro.ok && tn3.date === '2031-06-21' && tn3.rainDate === null && tn3.weatherPlan === '', JSON.stringify(ro));
  check('…its first day’s times go back on sale', (await prisma.teeTime.count({ where: { courseId, date: '2031-06-20', eventId: tn.id } })) === 0
    && (await prisma.teeTime.count({ where: { courseId, date: '2031-06-20', time: '08:00', status: 'available' } })) === 1);
  check('…and the rain date stays held', (await prisma.teeTime.count({ where: { eventId: tn.id, date: '2031-06-21' } })) === 34);
  check('…keeping who pays, the price and the format', tn3.payer === 'players' && tn3.playFormat === 'stableford' && tn3.refundDaysBefore === 7);
  check('a second rain-out has nothing to move to', !(await rainOutEvent(courseId, tn.id)).ok);

  // Cancelled for weather: a rain-out cancels it.
  const { event: wc } = await createEvent(courseId, { ...tourn, name: 'Weather cancels', date: '2031-06-28', weatherPlan: 'cancel' }, 'o');
  const ro2 = await rainOutEvent(courseId, wc.id);
  check('a rain-out cancels an event whose terms say so', ro2.ok && (await prisma.courseEvent.findUniqueOrThrow({ where: { id: wc.id } })).status === 'cancelled');
  const { event: nw } = await createEvent(courseId, { ...tourn, name: 'No weather answer', date: '2031-06-29' }, 'o');
  check('without a weather answer there is no rain-out', !(await rainOutEvent(courseId, nw.id)).ok);

  // Payments off: no payer needed, no pay links, no refund questions kept.
  const { event: free } = await createEvent(courseId, { name: 'Members scramble', kind: 'outing', date: '2031-07-05', format: 'shotgun', startTime: '08:00', paymentsOn: false, refunds: 'yes', refundDaysBefore: 3 }, 'o');
  check('payments off needs no payer', !free.paymentsOn && free.payer === '' && free.refunds === null);
  const link = await createPayLink(courseId, free.id, { kind: 'other', amount: '50' }, 'o');
  check('with payments off no pay link is made', !link.ok && link.status === 409);
  check('payments on still needs who pays', await throws(() => createEvent(courseId, { name: 'X', kind: 'outing', date: '2031-07-06', format: 'shotgun', startTime: '08:00' }, 'o'), /who pays/));
  // Payments turned off after a link went out: the link stops working (final review 2026-12-11).
  const { event: pv2 } = await createEvent(courseId, { name: 'Paid then free', kind: 'outing', date: '2031-07-12', format: 'shotgun', startTime: '08:00', payer: 'organizer' }, 'o');
  const out = await createPayLink(courseId, pv2.id, { kind: 'deposit', amount: '50' }, 'o');
  if (!out.ok) throw new Error('link');
  // An open link on an event whose payments are switched off directly (as a stale page would find it) can't be charged.
  await prisma.courseEvent.update({ where: { id: pv2.id }, data: { paymentsOn: false } });
  const ch = await chargeEventPayment(out.value.id, out.value.payToken, 'pm_card_visa', out.value.amountCents + out.value.feeCents);
  check('a link on an event with payments off can\u2019t be paid', !ch.ok && ch.status === 409 && /isn\u2019t taking payments/.test(ch.error), JSON.stringify(ch));
  await prisma.courseEvent.update({ where: { id: pv2.id }, data: { paymentsOn: true } });
  const off = await updateEvent(courseId, pv2.id, { name: 'Paid then free', kind: 'outing', date: '2031-07-12', format: 'shotgun', startTime: '08:00', paymentsOn: false });
  check('turning payments off cancels the links already out', off?.linksVoided === 1 && (await prisma.courseEventPayment.findUniqueOrThrow({ where: { id: out.value.id } })).status === 'void', JSON.stringify(off?.linksVoided));

  // Group N's tee time comes only from the event's own day, never a rain date's (final review 2026-12-11).
  const rd = '2031-07-19', rr = '2031-07-20';
  await generateTeeTimes(courseId, rd); await generateTeeTimes(courseId, rr);
  const first = await prisma.teeTime.findFirstOrThrow({ where: { courseId, date: rd, time: '08:00' } });
  await prisma.teeTime.update({ where: { id: first.id }, data: { playersBooked: 2 } });
  const { event: tt } = await createEvent(courseId, { name: 'Tee times with rain date', kind: 'tournament', date: rd, format: 'tee_times', startTime: '08:00', groups: 3, payer: 'players', weatherPlan: 'move', rainDate: rr }, 'o');
  const times = await eventHeldTimes(tt.id, rd);
  check('the event\u2019s day lists only its own held times (the rain date\u2019s 08:00 isn\u2019t one)', times.join() === '08:10,08:20', times.join());

  // A league week the course closed stays closed when the league is cancelled; the other weeks go back on sale.
  const lw = ['2031-08-06', '2031-08-13'];
  for (const d of lw) await generateTeeTimes(courseId, d);
  const { event: lg2 } = await createEvent(courseId, { name: 'Closed week league', kind: 'league', date: lw[0], format: 'tee_times', startTime: '17:00', groups: 2, payer: 'players', repeatWeekly: true, repeatUntil: lw[1] }, 'o');
  await prisma.blackout.create({ data: { courseId, date: lw[0], reason: 'test' } });
  await cancelEvent(courseId, lg2.id);
  check('a closed week\u2019s held times stay blocked when the league is cancelled', (await prisma.teeTime.count({ where: { courseId, date: lw[0], time: { in: ['17:00', '17:10'] }, status: 'blocked' } })) === 2);
  check('…and the open week\u2019s go back on sale', (await prisma.teeTime.count({ where: { courseId, date: lw[1], time: { in: ['17:00', '17:10'] }, status: 'available', eventId: null } })) === 2);

  // Another course can't rain out this one.
  const op2 = await prisma.courseOperator.create({ data: { name: 'B', email: `${TAG}2@test.local`, password: 'x' } });
  const other = await prisma.course.create({ data: { name: 'Other', slug: `${TAG}-2`, operatorId: op2.id, address: '1', city: 'T', state: 'NJ', zipCode: '07000', holes: 18, liveStatus: 'live', active: true, timezone: 'UTC' } });
  const cross = await rainOutEvent(other.id, nw.id);
  check('another course can’t rain out the event', !cross.ok && cross.status === 404);

  await cleanup();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
}

main().catch(async e => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });

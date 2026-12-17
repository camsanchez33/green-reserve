import { NextRequest, NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';

// Emailing the pairings sends one email per player (up to 1,000).
export const maxDuration = 300;
/** Stop sending with time to spare and report who wasn't emailed (as lib/golfer-messages does). */
const SEND_BUDGET_MS = 240_000;
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { requireAgreementCurrent } from '@/lib/agreement-required';
import {
  updateEvent, cancelEvent, rainOutEvent, eventHeldTimes, setGuarantee, guaranteeDue, applyHold, unheldTimes, previewEvent, autoPairings, parsePlayers, isDate, EventError, shotgunLabels, groupStartTime, type EventInput,
} from '@/lib/course-events';
import { sendEventPairingsEmail, sendEventOrganizerLinkEmail, isPlaceholderEmail } from '@/lib/email';
import { organizerLinkFor, organizerUrl } from '@/lib/event-organizer';
import { playersPayLinkFor, playersPayUrl } from '@/lib/event-players-pay';
import { formatTeeDay, formatTeeTime } from '@/lib/format';
import { todayIn } from '@/lib/course-time';
import { heldBy, ninesByProduct, eventDays } from '@/lib/event-hold';
import { describeEventTerms, fullRefundUntil, fullRefundDue, hasTerms, EVENT_TERMS_LIVE } from '@/lib/event-terms';
import { eventMoney, reconcileStuckPayments, voidOpenLinks, settleOpenPayment, METHOD_LABEL, STALE_CHARGE_MS, organizerBillAtSave, setupBillNote, parseBillPlan } from '@/lib/event-payments';
import { EVENT_FEE_ON } from '@/lib/booking-fees';
import { lapseHolds, signupSettings, moveOntoList, questionsOf } from '@/lib/event-signup';
import { staffNotesOf, changeEventLines } from '@/lib/event-lists';
import { placeNewPlayersSafe, moveInGroups, groupSizeOf, GROUP_SIZES } from '@/lib/event-groups';

// W2-9 Events: one event — its details, the tee times it holds, its checklist
// and its players. Needs "Run events"; every write also needs the current
// agreement (AG-3 §3). Tasks and players are always looked up through the
// event, which is looked up through the session's course.

async function gate() {
  const session = await resolveDashboardSession();
  if (!session) return { res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const denied = requirePermission(session, 'events.manage');
  if (denied) return { res: denied };
  return { session };
}

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });


/** Every day the event holds (a league's weeks, a rain date) with how many tee times it holds that day. */
async function heldDaysOf(id: string, event: Parameters<typeof eventDays>[0]) {
  const counts = await prisma.teeTime.groupBy({ by: ['date'], where: { eventId: id }, _count: { _all: true } });
  const by = new Map(counts.map(c => [c.date, c._count._all]));
  return eventDays(event).map(date => ({ date, held: by.get(date) ?? 0, rainDate: date === event.rainDate }));
}

async function load(courseId: string, id: string) {
  // The event must be this course's before anything below touches it.
  if (!(await prisma.courseEvent.count({ where: { id, courseId } }))) return null;
  // W2-9b: a card payment left half-done by a request that never finished is settled from Stripe first.
  await reconcileStuckPayments(courseId, id).catch(err => console.error(JSON.stringify({ ev: 'event_payment.reconcile.fail', eventId: id, error: err instanceof Error ? err.message : String(err) })));
  // W2-9d: sign-ups whose 30-minute hold ran out unpaid give their spots back.
  await lapseHolds(courseId, id).catch(err => console.error(JSON.stringify({ ev: 'event_signup.lapse.fail', eventId: id, error: err instanceof Error ? err.message : String(err) })));
  // #751: players a placement missed (it timed out behind a payment, say) go into their groups now. One try; never throws.
  await placeNewPlayersSafe(id, [], { attempts: 1 });
  const event = await prisma.courseEvent.findFirst({
    where: { id, courseId },
    include: {
      tasks: { orderBy: [{ sortOrder: 'asc' }, { dueDate: 'asc' }] },
      entrants: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
      payments: {
        orderBy: { createdAt: 'asc' },
        // The pay token stays on the server; staff get the link only when they ask for it.
        select: { id: true, kind: true, label: true, amountCents: true, feeCents: true, method: true, status: true, paidAt: true, voidedAt: true, createdAt: true, chargeStartedAt: true,
          payerName: true, payerEmail: true, payerPhone: true, headcount: true, note: true, refundedCents: true, createdBy: true, payToken: true, playerId: true, groupKey: true,
          refunds: { orderBy: { createdAt: 'asc' }, select: { id: true, amountCents: true, status: true, reason: true, error: true, createdBy: true, createdAt: true } } },
      },
    },
  });
  if (!event) return null;
  const [held, inWindow, course] = await Promise.all([
    // `held` stays the event's own day (group N tees off at the Nth); a league's other weeks and a rain date are in heldDays.
    prisma.teeTime.findMany({ where: { eventId: id, date: event.date }, select: { id: true, time: true, product: { select: { label: true } } }, orderBy: { time: 'asc' } }),
    // Booked times inside the window that the event could not hold (groups to move), on every day it holds.
    prisma.teeTime.findMany({
      where: { courseId, date: { in: eventDays(event) }, time: { gte: event.holdFrom, lte: event.holdTo }, OR: [{ eventId: null }, { eventId: { not: id } }] },
      select: { date: true, time: true, productId: true, playersBooked: true, eventId: true, bookings: { where: { status: { not: 'cancelled' } }, select: { golferName: true } } },
      orderBy: { time: 'asc' },
    }),
    prisma.course.findUnique({ where: { id: courseId }, select: { timezone: true, holes: true } }),
  ]);
  // The same rule as the hold itself: a kept-open time, or one on a nine the event doesn't use, is not in its way.
  const ninesOf = ninesByProduct(await prisma.courseProduct.findMany({ where: { courseId }, select: { id: true, nineIds: true } }));
  const asPlanned = { ...event, status: 'planned' };
  const inScope = inWindow.filter(s => heldBy([asPlanned], s.productId ?? null, s.time, ninesOf(s.productId ?? null)));
  return {
    // The organizer's token goes out only inside its link.
    event: { ...event, organizerToken: undefined, organizerUrl: event.organizerToken ? organizerUrl(id, event.organizerToken) : null,
      playersPayToken: undefined, playersPayUrl: event.playersPayToken ? playersPayUrl(id, event.playersPayToken) : null, staffNotes: staffNotesOf(event.staffNotes), payments: event.payments.map(({ payToken, chargeStartedAt, ...p }) => ({ ...p, methodLabel: METHOD_LABEL[p.method] ?? p.method,
      stuck: p.status === 'paying' && !!chargeStartedAt && Date.now() - chargeStartedAt.getTime() > STALE_CHARGE_MS,
      payUrl: p.status === 'open' && payToken ? `${process.env.NEXT_PUBLIC_URL}/pay/event/${p.id}?token=${payToken}` : null })) },
    // Only players on the list count toward the money (not the waiting list, or a sign-up still paying).
    money: eventMoney({ ...event, entrants: event.entrants.filter(p => p.status === 'in').length }, event.payments),
    signup: { url: `${process.env.NEXT_PUBLIC_URL}/events/${id}`, questions: questionsOf(event.signupQuestions) },
    guaranteeDue: guaranteeDue(event),
    feeOn: EVENT_FEE_ON,
    today: todayIn(course?.timezone),
    courseHoles: course?.holes ?? 18,
    held: held.map(h => ({ id: h.id, time: h.time, round: h.product?.label ?? null })),
    toMove: event.status === 'planned'
      ? inScope.filter(s => s.playersBooked > 0 || s.bookings.length > 0).map(s => ({ date: s.date, time: s.time, golfers: s.bookings.map(b => b.golferName).join(', ') || 'booked' }))
      : [],
    blockedOther: inScope.filter(s => s.eventId && s.eventId !== id).length,
    unheld: await unheldTimes({ ...event, courseId }),
    // Event setup, simpler: every day it holds, and how many times it holds on each.
    heldDays: await heldDaysOf(id, event),
    // Terms (Cam 2026-12-02): the wording players read (lib/event-terms, the one place it is built) and what it means today.
    termsInfo: {
      lines: describeEventTerms(event), answered: hasTerms(event), live: EVENT_TERMS_LIVE,
      fullRefundUntil: fullRefundUntil(event), fullRefundToday: fullRefundDue(event, todayIn(course?.timezone)),
    },
  };
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await gate();
  if ('res' in g) return g.res;
  const { id } = await params;
  const data = await load(g.session.courseId, id);
  if (!data) return bad('Event not found', 404);
  return NextResponse.json(data);
}

type Body = EventInput & {
  guaranteedPlayers?: unknown;
  groupKey?: string;
  action?: string; preview?: boolean;
  taskId?: string; label?: string; dueDate?: string | null; done?: boolean;
  playerId?: string; playerIds?: unknown; on?: boolean; text?: string; groupNo?: number | null; startHole?: number | null; size?: number;
  /** group_moves (#751): the Players tab's moves, all at once. */
  moves?: unknown;
  email?: unknown; phone?: unknown;
  /** rainout: the course confirmed it. */
  confirm?: unknown;
  /** organizer_link: make a new link (the old one stops); email it to the organizer. */
  rotate?: unknown;
  /** Events lists: a checklist step's how-to; a staff note; an included item by its place in the list. */
  detail?: unknown; noteId?: unknown; topic?: unknown; note?: unknown; index?: unknown; was?: unknown; includes?: unknown;
};

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await gate();
  if ('res' in g) return g.res;
  const { id } = await params;
  const courseId = g.session.courseId;
  const body = await req.json().catch(() => ({})) as Body;
  const event = await prisma.courseEvent.findFirst({ where: { id, courseId } });
  if (!event) return bad('Event not found', 404);

  // A preview changes nothing, so it doesn't need the agreement.
  if (body.action === 'update' && body.preview) {
    try { return NextResponse.json({ preview: await previewEvent(courseId, body, id) }); }
    catch (err) { if (err instanceof EventError) return bad(err.message); throw err; }
  }
  const agreementBlock = await requireAgreementCurrent(courseId); if (agreementBlock) return agreementBlock;
  if (event.status !== 'planned') return bad('This event was cancelled. Set up a new one to run it again.');

  try {
    switch (body.action) {
      case 'update': {
        // The organizer's bill is checked before the event changes, so a plan that can't be read refuses the save.
        const plan = parseBillPlan(body as Record<string, unknown>);
        if (!plan.ok) return bad(plan.error, plan.status);
        const r = await updateEvent(courseId, id, body);
        if (!r) return bad('Event not found', 404);
        // "Bill at Save" (#751): Change details brings the organizer's bill up to date here, on the server, whatever the
        // browser does next: it follows the new price, headcount or organizer, or is cancelled when it no longer applies.
        // A paid bill is kept. The save stands either way; a bill that couldn't be brought up to date is said.
        let billNote = '', billError = false;
        const after = await prisma.courseEvent.findFirst({ where: { id, courseId }, select: { paymentsOn: true, payer: true } });
        if ((after?.paymentsOn && after.payer === 'organizer') || (event.paymentsOn && event.payer === 'organizer')) {
          // A save that says nothing about how the organizer pays (an edit in place: notes, terms, what's included) only
          // keeps a bill that's waiting up to date; it never makes one, nor brings back one staff cancelled.
          const b = await organizerBillAtSave(courseId, id, g.session.actorLabel, { plan: plan.value, noNewBill: plan.value == null });
          billNote = b.ok ? setupBillNote(b.value) : b.error;
          billError = !b.ok;
        }
        return NextResponse.json({ ...(await load(courseId, id)), hold: r.hold, linksVoided: r.linksVoided, linkErrors: r.linkErrors, billNote, billError });
      }
      case 'guarantee': {
        const r = await setGuarantee(courseId, id, body.guaranteedPlayers, g.session.actorLabel);
        if (!r) return bad('Event not found', 404);
        // #751: setup's bill still waiting follows the guarantee (Cam 2026-12-13: the bill changes when the guarantee
        // does). One that couldn't be changed is said; the guarantee stands either way.
        const b = await organizerBillAtSave(courseId, id, g.session.actorLabel, { onlyIfOpen: true });
        const billNote = b.ok ? setupBillNote(b.value) : `The organizer’s bill wasn’t changed to match: ${b.error}`;
        return NextResponse.json({ ...(await load(courseId, id)), billNote, billError: !b.ok });
      }
      case 'cancel': {
        const r = await cancelEvent(courseId, id);
        // Open pay links stop working with the event; money already paid stays (refund it on the event if the course decides to).
        const links = await voidOpenLinks(courseId, id);
        return NextResponse.json({ ...(await load(courseId, id)), released: r?.released ?? 0, linksVoided: links.voided, linkErrors: links.failed });
      }
      case 'rainout': {
        // Terms (Cam 2026-12-02): what the course chose for bad weather is what a rain-out DOES —
        // the event moves to its rain date, or it is cancelled. Money is never refunded here:
        // when the terms promise a weather refund, the payments due one are listed for the course to refund.
        if (body.confirm !== true) return bad('Confirm the rain-out first.');
        const r = await rainOutEvent(courseId, id);
        if (!r.ok) return bad(r.error, r.status);
        const refundsDue = event.paymentsOn && event.weatherRefunds === true
          ? (await prisma.courseEventPayment.findMany({ where: { eventId: id, courseId, status: 'paid' }, select: { id: true, label: true, payerName: true, amountCents: true, refundedCents: true }, orderBy: { createdAt: 'asc' } }))
              .filter(p => p.amountCents > p.refundedCents).map(p => ({ id: p.id, label: p.label, payerName: p.payerName, dueCents: p.amountCents - p.refundedCents }))
          : [];
        return NextResponse.json({ ...(await load(courseId, id)), rainout: r.value, refundsDue });
      }
      case 'organizer_link': {
        // Event setup, simpler: the organizer's link (made the first time; `rotate` makes a new one and stops the old).
        // `email` sends it to the organizer's email on the event — never to an address typed here.
        // Checked before a new link is made, so a refused email never leaves staff without the new link.
        if (body.email === true && (!event.organizerEmail || isPlaceholderEmail(event.organizerEmail))) return bad('Add the organizer\u2019s email to the event first.');
        // Capped like the event pay links (payments route): a staff login can't turn this into a mail cannon.
        if (body.email === true && !(await rateLimit(`event-organizer-email:course:${courseId}`, 60, 3600))) return bad('Too many emails this hour \u2014 copy the link and send it yourself.', 429);
        if (body.email === true && !(await rateLimit(`event-organizer-email:event:${id}`, 5, 3600))) return bad('This link has been emailed 5 times this hour \u2014 copy it and send it yourself.', 429);
        const r = await organizerLinkFor(courseId, id, { rotate: body.rotate === true });
        if (!r.ok) return bad(r.error, r.status);
        let emailed: string | null = null;
        if (body.email === true) {
          const course = await prisma.course.findUnique({ where: { id: courseId }, select: { name: true } });
          try {
            await sendEventOrganizerLinkEmail({ courseId, email: event.organizerEmail, name: event.organizerName, courseName: course?.name ?? '', replyTo: g.session.email,
              eventName: event.name, dateLabel: formatTeeDay(event.date), url: r.value.url, pays: event.paymentsOn && event.payer === 'organizer' });
            emailed = event.organizerEmail;
          } catch (err) {
            console.error(JSON.stringify({ ev: 'event_organizer.email.fail', eventId: id, error: err instanceof Error ? err.message : String(err) }));
            return NextResponse.json({ ...(await load(courseId, id)), organizerUrl: r.value.url, emailError: 'The email didn\u2019t send. Copy the link and send it yourself.' });
          }
        }
        return NextResponse.json({ ...(await load(courseId, id)), organizerUrl: r.value.url, emailed });
      }
      case 'players_pay_link': {
        // Event setup, simpler: one link the course sends its own list; each player pays their own entry.
        // Made the first time; `rotate` makes a new one and stops the old. The course sends it itself.
        const r = await playersPayLinkFor(courseId, id, { rotate: body.rotate === true });
        if (!r.ok) return bad(r.error, r.status);
        return NextResponse.json({ ...(await load(courseId, id)), playersPayUrl: r.value.url });
      }
      case 'rehold': {
        // After the course moves a group out, hold the times that are now free.
        const hold = await applyHold(event);
        return NextResponse.json({ ...(await load(courseId, id)), hold });
      }

      case 'task_add': {
        const label = String(body.label ?? '').trim().slice(0, 200);
        if (!label) return bad('Say what needs doing.');
        if (body.dueDate && !isDate(body.dueDate)) return bad('Pick a real due date.');
        const last = await prisma.courseEventTask.findFirst({ where: { eventId: id }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
        await prisma.courseEventTask.create({ data: { eventId: id, label, detail: String(body.detail ?? '').trim().slice(0, 1000), dueDate: body.dueDate || null, sortOrder: (last?.sortOrder ?? -1) + 1 } });
        break;
      }
      case 'task_edit': case 'task_toggle': case 'task_remove': {
        const task = await prisma.courseEventTask.findFirst({ where: { id: String(body.taskId ?? ''), eventId: id } });
        if (!task) return bad('That checklist item is gone — refresh the page.', 404);
        if (body.action === 'task_remove') await prisma.courseEventTask.delete({ where: { id: task.id } });
        else if (body.action === 'task_toggle') {
          await prisma.courseEventTask.update({ where: { id: task.id }, data: body.done ? { doneAt: new Date(), doneBy: g.session.actorLabel } : { doneAt: null, doneBy: '' } });
        } else {
          const label = String(body.label ?? '').trim().slice(0, 200);
          if (!label) return bad('Say what needs doing.');
          if (body.dueDate && !isDate(body.dueDate)) return bad('Pick a real due date.');
          await prisma.courseEventTask.update({ where: { id: task.id }, data: { label, dueDate: body.dueDate || null, ...(body.detail !== undefined ? { detail: String(body.detail ?? '').trim().slice(0, 1000) } : {}) } });
        }
        break;
      }

      // Events lists (Cam 2026-11-17): the event's notes for staff and what's included, a line at a time
      // (or the whole included list), under a lock on the event (lib/event-lists.ts changeEventLines).
      case 'note_add': case 'note_edit': case 'note_remove':
      case 'include_add': case 'include_edit': case 'include_remove': case 'includes_set': {
        const r = await changeEventLines(courseId, id, body.action, body as Record<string, unknown>);
        if (!r.ok) return bad(r.error, r.status);
        break;
      }

      case 'signup_settings': {
        // W2-9d: the public sign-up page — open or closed, pay now or later, group size, the course's questions.
        const r = signupSettings(body as Record<string, unknown>);
        if (!r.ok) return bad(r.error, r.status);
        if (r.value.signupPay === 'now' && !event.paymentsOn) return bad('Payments are off for this event, so players don\u2019t pay when they sign up. Turn payments on under Change details.', 409);
        if (r.value.signupPay === 'now' && event.payer === 'organizer') return bad('The organizer pays the course for this event, so players don’t pay when they sign up. Change who pays under Change details.', 409);
        if (r.value.signupOpen && r.value.signupPay === 'now') {
          const course = await prisma.course.findUnique({ where: { id: courseId }, select: { stripeAccountId: true, stripeAccountActive: true } });
          if (!course?.stripeAccountId || !course.stripeAccountActive) return bad('Connect Stripe in Settings before asking players to pay when they sign up — or let them pay later.', 409);
          if (event.pricePerPlayerCents <= 0) return bad('Set the price per player (Edit the event) before asking players to pay when they sign up.', 409);
        }
        await prisma.courseEvent.update({ where: { id }, data: r.value });
        break;
      }
      case 'signup_move': {
        // W2-9d: off the waiting list (or after a hold ran out) and onto the list. The course decides, even over the expected number.
        const r = await moveOntoList(courseId, id, String(body.groupKey ?? ''), g.session.email);
        if (!r.ok) return bad(r.error, r.status);
        // #751: on the list now, so into a group (with whoever they asked for).
        const moved = await prisma.courseEventPlayer.findMany({ where: { eventId: id, groupKey: String(body.groupKey ?? ''), status: 'in' }, select: { id: true } });
        await placeNewPlayersSafe(id, moved.map(p => p.id));
        return NextResponse.json({ ...(await load(courseId, id)), moved: r.value.moved, emailed: r.value.emailed });
      }

      case 'signup_remove': {
        // W2-9d: a sign-up on the waiting list, or whose hold ran out, taken off. An unpaid link of theirs is cancelled first.
        const groupKey = String(body.groupKey ?? '');
        const gone = groupKey ? await prisma.courseEventPlayer.findMany({ where: { eventId: id, groupKey, status: { in: ['waitlist', 'lapsed'] } }, select: { id: true } }) : [];
        if (!gone.length) return bad('That sign-up is gone or already on the list — refresh the page.', 404);
        const open = await prisma.courseEventPayment.findMany({ where: { eventId: id, courseId, groupKey, status: { in: ['open', 'paying'] } }, select: { id: true } });
        for (const o of open) {
          const v = await settleOpenPayment(courseId, o.id, 'void');
          if (!v.ok) return bad(`Their pay link couldn\u2019t be cancelled, so they weren\u2019t removed: ${v.error}`, v.status);
        }
        await prisma.courseEventPlayer.deleteMany({ where: { eventId: id, groupKey, status: { in: ['waitlist', 'lapsed'] } } });
        break;
      }

      case 'players_add': {
        const rows = parsePlayers(String(body.text ?? ''));
        if (!rows.length) return bad('Add at least one name — one player per line.');
        const count = await prisma.courseEventPlayer.count({ where: { eventId: id } });
        if (count + rows.length > 1000) return bad('An event can have up to 1,000 players.');
        // After the last one on the list (a removed player can leave a gap in the count).
        const last = await prisma.courseEventPlayer.findFirst({ where: { eventId: id }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
        const from = Math.max(count, (last?.sortOrder ?? -1) + 1);
        await prisma.courseEventPlayer.createMany({ data: rows.map((r, i) => ({ ...r, eventId: id, sortOrder: from + i })) });
        // #751: the list's players go into groups, with whoever each one named under "Plays with".
        const added = await prisma.courseEventPlayer.findMany({ where: { eventId: id, sortOrder: { gte: from } }, select: { id: true } });
        await placeNewPlayersSafe(id, added.map(p => p.id));
        break;
      }
      case 'player_remove': {
        // W2-9c: an unpaid link of theirs is cancelled first, so it can't be paid after they're gone.
        // Money they already paid stays on the event (refund it there if the course decides to).
        const open = await prisma.courseEventPayment.findMany({ where: { eventId: id, courseId, playerId: String(body.playerId ?? ''), status: { in: ['open', 'paying'] } }, select: { id: true } });
        for (const o of open) {
          const v = await settleOpenPayment(courseId, o.id, 'void');
          if (!v.ok) return bad(`Their pay link couldn\u2019t be cancelled, so they weren\u2019t removed: ${v.error}`, v.status);
        }
        const r = await prisma.courseEventPlayer.deleteMany({ where: { id: String(body.playerId ?? ''), eventId: id } });
        if (!r.count) return bad('That player is gone — refresh the page.', 404);
        break;
      }
      // Events audit 10 (2026-11-01): a substitute takes the player's place — name and contact change
      // in place, so what was paid (and their group and hole) stays with the spot. Removing and
      // re-adding cut the payment off from the player.
      case 'player_edit': {
        const name = String(body.name ?? '').trim().slice(0, 120);
        if (!name) return bad('Add their name.');
        const email = String(body.email ?? '').trim().toLowerCase().slice(0, 200);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad('That email doesn\u2019t look right.');
        const phone = String(body.phone ?? '').trim().slice(0, 40);
        const r = await prisma.courseEventPlayer.updateMany({ where: { id: String(body.playerId ?? ''), eventId: id }, data: { name, email, phone } });
        if (!r.count) return bad('That player is gone — refresh the page.', 404);
        break;
      }
      // Event day (Cam 2026-10-31): check players in as they arrive — one, or a whole group — or undo it.
      case 'checkin': {
        const ids = Array.isArray(body.playerIds) ? (body.playerIds as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 250) : [];
        if (!ids.length) return bad('Pick who to check in.');
        const r = await prisma.courseEventPlayer.updateMany({ where: { id: { in: ids }, eventId: id, status: 'in' }, data: { checkedInAt: body.on === false ? null : new Date() } });
        if (!r.count) return bad('Those players are gone — refresh the page.', 404);
        break;
      }
      // #751 (Cam 2026-12-13: "they can also manually adjust"): staff move players by hand, one or several at once.
      // The moves are kept (placement never undoes them) and no group goes over the event's group size.
      case 'player_set': case 'group_moves': {
        const moves = body.action === 'player_set' ? [{ playerId: body.playerId, groupNo: body.groupNo, startHole: body.startHole }] : body.moves;
        const r = await moveInGroups(courseId, id, moves);
        if (!r.ok) return bad(r.error, r.status);
        break;
      }
      case 'pairings_auto': {
        // Only players on the list are paired; people who signed up together, or named each other, stay together.
        // Every group is made again (moves by hand included), and the size chosen is the event's group size from now on.
        const size = Number(body.size ?? event.groupSize);
        if (!(GROUP_SIZES as readonly number[]).includes(size)) return bad('A group can be 2 to 5 players.');
        const course = await prisma.course.findUnique({ where: { id: courseId }, select: { holes: true } });
        const holes = Math.min(event.holes, course?.holes ?? event.holes);
        // Under the event's lock, as placement and moves by hand are (#751 review): the list is read inside it, so a
        // player who signs up or is placed meanwhile is never left out of, or put twice into, the new groups.
        const paired = await prisma.$transaction(async tx => {
          await tx.$queryRaw`SELECT id FROM "CourseEvent" WHERE id = ${id} FOR UPDATE`;
          const players = await tx.courseEventPlayer.findMany({ where: { eventId: id, status: 'in' }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: { id: true, groupKey: true, name: true, email: true, playWith: true, source: true } });
          if (!players.length) return 0;
          const plan = autoPairings(players, groupSizeOf(size), event.format === 'shotgun', holes);
          await tx.courseEvent.update({ where: { id }, data: { groupSize: groupSizeOf(size) } });
          // One write per group and hole, not per player, with placement's longer timeout, so a large event fits.
          const byGroup = new Map<string, string[]>();
          for (const p of plan) { const k = `${p.groupNo}:${p.startHole ?? ''}`; byGroup.set(k, [...(byGroup.get(k) ?? []), p.id]); }
          for (const [k, ids] of byGroup) {
            const [gNo, hole] = k.split(':');
            await tx.courseEventPlayer.updateMany({ where: { id: { in: ids }, eventId: id }, data: { groupNo: Number(gNo), startHole: hole === '' ? null : Number(hole), groupManual: false } });
          }
          return players.length;
        }, { timeout: 20_000 });
        if (!paired) return bad('Add the players first.');
        break;
      }
      case 'pairings_clear':
        // Taken out by hand (#751): placement leaves them out until staff pair them again; later arrivals start from group 1.
        // Only the players on the list (#751 review): a waiting-list, removed or held sign-up keeps its own state. Under the
        // event's lock, as placement is, so a placement running now can't put players back behind the clear.
        await prisma.$transaction(async tx => {
          await tx.$queryRaw`SELECT id FROM "CourseEvent" WHERE id = ${id} FOR UPDATE`;
          await tx.courseEventPlayer.updateMany({ where: { eventId: id, status: 'in' }, data: { groupNo: null, startHole: null, groupManual: true } });
        });
        break;

      case 'pairings_send': {
        const [players, course, times] = await Promise.all([
          prisma.courseEventPlayer.findMany({ where: { eventId: id, status: 'in' }, orderBy: [{ groupNo: 'asc' }, { sortOrder: 'asc' }] }),
          prisma.course.findUnique({ where: { id: courseId }, select: { name: true, phone: true } }),
          eventHeldTimes(id, event.date),
        ]);
        const grouped = players.filter(p => p.groupNo != null);
        if (!grouped.length) return bad('Put the players into groups first.');
        // Revamp 3 fix 10: never email a group a time the event doesn't hold (it may be a public booking's).
        const timeless = event.format === 'shotgun' ? [] : [...new Set(grouped.map(p => p.groupNo!))].filter(g => !groupStartTime(g, times));
        if (timeless.length) return bad(`Group ${timeless.join(', ')} ${timeless.length === 1 ? 'has' : 'have'} no tee time held — hold more times or merge groups first.`);
        // A group's hole is its first player's, as the sheet shows it.
        const firstOf = new Map<number, { groupNo: number; startHole: number | null }>();
        for (const p of grouped) if (!firstOf.has(p.groupNo!)) firstOf.set(p.groupNo!, { groupNo: p.groupNo!, startHole: p.startHole });
        const labels = shotgunLabels([...firstOf.values()]);
        const to = grouped.filter(p => p.email && !isPlaceholderEmail(p.email));
        if (!to.length) return bad('None of the grouped players has an email. Print the pairings instead.');
        let sent = 0; const failed: string[] = []; const notSent: string[] = [];
        const started = Date.now();
        for (const p of to) {
          if (Date.now() - started > SEND_BUDGET_MS) { notSent.push(p.name); continue; }
          const g2 = p.groupNo!;
          const start = event.format === 'shotgun' ? event.startTime : groupStartTime(g2, times)!;
          try {
            await sendEventPairingsEmail({
              courseId, name: p.name, email: p.email, courseName: course?.name ?? '', coursePhone: course?.phone ?? '', replyTo: g.session.email,
              eventName: event.name, dateLabel: formatTeeDay(event.date), startLabel: formatTeeTime(start),
              groupNo: g2, startHole: event.format === 'shotgun' && firstOf.get(g2)?.startHole != null ? (labels.get(g2) ?? null) : null,
              groupmates: grouped.filter(o => o.groupNo === g2 && o.id !== p.id).map(o => o.name),
            });
            sent++;
          } catch { failed.push(p.name); }
        }
        return NextResponse.json({
          ...(await load(courseId, id)),
          sent, failed, notSent, noEmail: grouped.length - to.length,
        });
      }
      default:
        return bad('Unknown action.');
    }
  } catch (err) {
    if (err instanceof EventError) return bad(err.message);
    throw err;
  }
  return NextResponse.json(await load(courseId, id));
}

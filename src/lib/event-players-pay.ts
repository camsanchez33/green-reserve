// Event setup, simpler (Cam 2026-12-02, lanes/build.md "Event setup, simpler"):
// the players' pay link. When players pay their own way and there are no
// sign-ups (the course has its own list), the course sends ONE link to its
// players ("the course emails it itself"); each player opens it, finds
// themselves on the list by their email, and pays their own entry.
//
//   /events/[id]/pay?token=…            (the page is the Golfer lane's)
//   GET/POST /api/event-players-pay/[id]  (this file's functions)
//
// The link never makes a new player: someone not on the list is told to ask
// the course. A player found on the list gets their OWN pay link — the same
// one staff would send them (lib/event-payments createPayLink: one live link
// per player under their row lock, a direct charge on the course's Stripe
// account, through recordMove() when paid). If they already have an open link
// it is the one they get; if they've paid, they're told so. The page shows
// nothing about any other player, and a miss and a hit on someone without an
// email read the same.
import { prisma } from './prisma';
import { todayIn } from './course-time';
import { formatTeeDay, formatTeeTime } from './format';
import { bookingLookOf } from './booking-look';
import { createPayLink, eventFeeFor, playerPaymentsWhere, playerPayState } from './event-payments';
import { describeEventTerms, hasTerms, eventTermsLive } from './event-terms';
import { newOrganizerToken, tokenMatches } from './event-organizer';

type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string };
const fail = (status: number, error: string) => ({ ok: false as const, status, error });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const base = () => process.env.NEXT_PUBLIC_URL || 'https://greenreserve.app';

export function playersPayUrl(eventId: string, token: string) {
  return `${base()}/events/${eventId}/pay?token=${encodeURIComponent(token)}`;
}

/** Why the event can't take players' own payments through one link; null = it can. */
export function playersPayProblem(e: { status: string; paymentsOn: boolean; payer: string; pricePerPlayerCents: number },
  course: { stripeAccountId: string | null; stripeAccountActive: boolean }): string | null {
  if (e.status !== 'planned') return 'This event was cancelled.';
  if (!e.paymentsOn) return 'Payments are off for this event.';
  if (e.payer !== 'players') return 'The players’ pay link is for events where each player pays their own way.';
  if (e.pricePerPlayerCents <= 0) return 'Set the price per player first.';
  if (!course.stripeAccountId || !course.stripeAccountActive) return 'Connect Stripe in Settings before players can pay online.';
  return null;
}

/** Staff side: the players' pay link (made the first time; `rotate` makes a new one and stops the old). */
export async function playersPayLinkFor(courseId: string, eventId: string, opts: { rotate?: boolean } = {}): Promise<Result<{ url: string; made: boolean }>> {
  const e = await prisma.courseEvent.findFirst({ where: { id: eventId, courseId },
    select: { id: true, status: true, paymentsOn: true, payer: true, pricePerPlayerCents: true, playersPayToken: true, course: { select: { stripeAccountId: true, stripeAccountActive: true } } } });
  if (!e) return fail(404, 'Event not found');
  const problem = playersPayProblem(e, e.course);
  if (problem) return fail(409, problem);
  if (e.playersPayToken && !opts.rotate) return { ok: true, value: { url: playersPayUrl(e.id, e.playersPayToken), made: false } };
  const token = newOrganizerToken();
  const r = await prisma.courseEvent.updateMany({ where: { id: e.id, courseId, playersPayToken: e.playersPayToken }, data: { playersPayToken: token } });
  if (!r.count) {
    const now = await prisma.courseEvent.findFirst({ where: { id: eventId, courseId }, select: { playersPayToken: true } });
    return now?.playersPayToken ? { ok: true, value: { url: playersPayUrl(eventId, now.playersPayToken), made: false } } : fail(409, 'Try again.');
  }
  return { ok: true, value: { url: playersPayUrl(e.id, token), made: true } };
}

async function eventForToken(eventId: string, token: string) {
  if (typeof eventId !== 'string' || !eventId || eventId.length > 64) return null;
  const e = await prisma.courseEvent.findUnique({
    where: { id: eventId },
    include: { course: { select: { name: true, phone: true, timezone: true, brandColor: true, bookingLook: true, bookingAccent: true, logoUrl: true, heroImageUrl: true, stripeAccountId: true, stripeAccountActive: true } } },
  });
  if (!e || !tokenMatches(e.playersPayToken, token)) return null;
  return e;
}

/** What the players' pay page shows before they find themselves. Null = not a valid link. */
export async function playersPayView(eventId: string, token: string) {
  const e = await eventForToken(eventId, token);
  if (!e) return null;
  const problem = playersPayProblem(e, e.course);
  return {
    name: e.name, kind: e.kind, kindLabel: e.kindLabel, dateLabel: formatTeeDay(e.date), startLabel: formatTeeTime(e.startTime), holes: e.holes,
    priceCents: e.pricePerPlayerCents, feeCents: eventFeeFor('player', null), includes: e.includes,
    open: !problem && e.date >= todayIn(e.course.timezone), closedReason: problem,
    course: { name: e.course.name, phone: e.course.phone, brandColor: e.course.brandColor, booking_look: bookingLookOf(e.course), logoUrl: e.course.logoUrl, photoUrl: e.course.heroImageUrl },
    terms: eventTermsLive() && hasTerms(e) ? describeEventTerms(e) : [],
  };
}

const NOT_FOUND = 'We couldn’t find that email on the list for this event. Use the email you gave the course, or ask the course.';

/**
 * A player finds themselves by email and gets their own pay link (made now,
 * or the open one they already have). The amount is the event's price per
 * player; GreenReserve's fee follows eventFeeFor, as on every player link.
 */
export async function playerPayLink(eventId: string, token: string, emailIn: unknown): Promise<Result<{ payUrl: string } | { paid: true }>> {
  const e = await eventForToken(eventId, token);
  if (!e) return fail(404, 'This link isn’t valid any more. Ask the course for a new one.');
  const problem = playersPayProblem(e, e.course);
  if (problem) return fail(409, problem === 'This event was cancelled.' ? problem : 'The course isn’t taking payments for this event online. Ask the course how to pay.');
  if (e.date < todayIn(e.course.timezone)) return fail(409, 'This event has already happened.');
  const email = String(emailIn ?? '').trim().toLowerCase().slice(0, 200);
  if (!EMAIL.test(email)) return fail(400, 'Enter your email.');
  // Exact match on the list (emails are stored lowercased); the first one on the list if the course entered it twice.
  const player = await prisma.courseEventPlayer.findFirst({ where: { eventId: e.id, status: 'in', email }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  if (!player) return fail(404, NOT_FOUND);
  const theirs = await prisma.courseEventPayment.findMany({ where: playerPaymentsWhere(e.id, player), orderBy: { createdAt: 'desc' },
    select: { id: true, status: true, amountCents: true, refundedCents: true, payToken: true } });
  const state = playerPayState(theirs);
  if (state === 'paid') return { ok: true, value: { paid: true } };
  const open = theirs.find(p => (p.status === 'open' || p.status === 'paying') && p.payToken);
  if (open) return { ok: true, value: { payUrl: `${base()}/pay/event/${open.id}?token=${open.payToken}` } };
  const made = await createPayLink(e.courseId, e.id, { playerId: player.id, amount: (e.pricePerPlayerCents / 100).toFixed(2) }, 'players’ pay link');
  if (!made.ok) {
    // Two taps at once: the other made the link; hand back that one.
    const again = await prisma.courseEventPayment.findFirst({ where: { ...playerPaymentsWhere(e.id, player), status: { in: ['open', 'paying'] } }, select: { id: true, payToken: true } });
    if (again?.payToken) return { ok: true, value: { payUrl: `${base()}/pay/event/${again.id}?token=${again.payToken}` } };
    if (made.status === 409 && /already paid/.test(made.error)) return { ok: true, value: { paid: true } };
    return fail(made.status, made.error);
  }
  return { ok: true, value: { payUrl: `${base()}/pay/event/${made.value.id}?token=${made.value.payToken}` } };
}

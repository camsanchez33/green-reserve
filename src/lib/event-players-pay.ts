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
//
// #750 (Cam 2026-12-13, "Tighten it"): a player proves the email first. They
// type it (askPlayerPayCode) and are emailed a 6-digit code (lib/event-pay-code:
// 10 minutes, once, hashed, 5 tries); only a right code (payWithCode) shows
// their own pay link or tells them they've paid. Asking for a code answers the
// same whether or not the email is on the list (the lookup and the send run
// after the answer, and every address gets a code row; only a listed one is
// emailed), and both steps are capped per connection, per link and per address.
// How money moves is unchanged. EVENT-PAY-CODE (Cam 2026-12-13, "Yes, cover
// all"): one right code covers every player on the list under that email (a
// couple, or an organizer's own email on every player), each with their own
// pay link or "paid".
import { prisma } from './prisma';
import { todayIn } from './course-time';
import { formatTeeDay, formatTeeTime } from './format';
import { bookingLookOf } from './booking-look';
import { createPayLink, eventFeeFor, playerPaymentsWhere, playerPayState, settleOpenPayment } from './event-payments';
import { describeEventTerms, hasTerms, eventTermsLive } from './event-terms';
import { newOrganizerToken, tokenMatches } from './event-organizer';
import { issueEventPayCode, useEventPayCode } from './event-pay-code';
import { sendEventPayCode } from './email';
import { rateLimit, evidentiaryIp } from './rate-limit';
import { securityEvent } from './security-events';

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

/** Who made a link through this page (its createdBy), so only those links are re-made when the price changes. */
export const PLAYERS_LINK_ACTOR = 'players’ pay link';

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
const LINK_GONE = 'This link isn’t valid any more. Ask the course for a new one.';

/** The event behind a valid link, when it is taking players' payments now. Says nothing about any player. */
async function openEventForToken(eventId: string, token: string) {
  const e = await eventForToken(eventId, token);
  if (!e) return fail(404, LINK_GONE);
  const problem = playersPayProblem(e, e.course);
  if (problem) return fail(409, problem === 'This event was cancelled.' ? problem : 'The course isn’t taking payments for this event online. Ask the course how to pay.');
  if (e.date < todayIn(e.course.timezone)) return fail(409, 'This event has already happened.');
  return { ok: true as const, value: e };
}

/** One player on the email, after a right code: their own pay link, "paid", or why there is no link right now. */
export type PlayerPay = { name: string; payUrl: string } | { name: string; paid: true } | { name: string; error: string };

/**
 * Everyone on the list ('in') under this email, each with their own pay link (made now, or the open one they
 * already have) or "paid". EVENT-PAY-CODE (Cam 2026-12-13, "Yes, cover all"): several players can share an email
 * (a couple, or an organizer's own email on every player), and one right code covers every one of them, so the
 * person holding that email can pay for all. The amount is the event's price per player; GreenReserve's fee follows
 * eventFeeFor, as on every player link. #750: says whether the email is on the list, so only payWithCode calls it,
 * after a right code.
 */
export async function playerPayLink(eventId: string, token: string, emailIn: unknown): Promise<Result<{ players: PlayerPay[] }>> {
  const opened = await openEventForToken(eventId, token);
  if (!opened.ok) return opened;
  const e = opened.value;
  const email = String(emailIn ?? '').trim().toLowerCase().slice(0, 200);
  if (!EMAIL.test(email)) return fail(400, 'Enter your email.');
  // Exact match on the list (emails are stored lowercased), in list order.
  const listed = await prisma.courseEventPlayer.findMany({ where: { eventId: e.id, status: 'in', email }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], take: 50 });
  const players: PlayerPay[] = [];
  for (const p of listed) {
    const r = await payFor(e, p, email);
    if (r) players.push(r);
  }
  // Nobody (or nobody any more: each was swapped for a substitute while this ran).
  if (!players.length) return fail(404, NOT_FOUND);
  return { ok: true, value: { players } };
}

type OpenEvent = { id: string; courseId: string; pricePerPlayerCents: number };
type ListedPlayer = { id: string; name: string; groupKey: string };
const payUrlOf = (p: { id: string; payToken: string }) => `${base()}/pay/event/${p.id}?token=${p.payToken}`;

/** One player's link or "paid". Null = no longer on the list under this email (a substitute was made meanwhile). */
async function payFor(e: OpenEvent, player: ListedPlayer, email: string): Promise<PlayerPay | null> {
  const name = player.name;
  const theirs = await prisma.courseEventPayment.findMany({ where: playerPaymentsWhere(e.id, player), orderBy: { createdAt: 'desc' },
    select: { id: true, status: true, amountCents: true, refundedCents: true, payToken: true, createdBy: true } });
  if (playerPayState(theirs) === 'paid') return { name, paid: true };
  const open = theirs.find(p => (p.status === 'open' || p.status === 'paying') && p.payToken);
  // A link this page made at an old price is re-made at the price now (a link staff made for their own amount stays).
  const stale = !!open && open.status === 'open' && open.createdBy === PLAYERS_LINK_ACTOR && open.amountCents !== e.pricePerPlayerCents;
  if (open && !stale) return { name, payUrl: payUrlOf(open) };
  if (open && stale) {
    const v = await settleOpenPayment(e.courseId, open.id, 'void');
    if (!v.ok) return { name, error: 'This pay link is being used right now. Wait a moment, then send a new code.' };
  }
  // The player must still have the email typed here once their row is locked: an edit made meanwhile (a substitute)
  // means this person isn't on the list under that email any more (audit 2026-12-11).
  const made = await createPayLink(e.courseId, e.id, { playerId: player.id, amount: (e.pricePerPlayerCents / 100).toFixed(2) }, PLAYERS_LINK_ACTOR, { expectEmail: email });
  if (made.ok) return { name, payUrl: payUrlOf(made.value) };
  if (made.status === 404) return null;
  // Two taps at once: the other made the link; hand back that one, only while the player still has this email.
  const still = await prisma.courseEventPlayer.findFirst({ where: { id: player.id, eventId: e.id, status: 'in', email }, select: { id: true } });
  if (!still) return null;
  const again = await prisma.courseEventPayment.findFirst({ where: { ...playerPaymentsWhere(e.id, player), status: { in: ['open', 'paying'] } }, select: { id: true, payToken: true } });
  if (again?.payToken) return { name, payUrl: payUrlOf({ id: again.id, payToken: again.payToken }) };
  if (made.status === 409 && /already paid/.test(made.error)) return { name, paid: true };
  return { name, error: made.error };
}

// ── #750: the emailed code ──────────────────────────────────────────────────────────────────────────────────────────

/**
 * Caps (fixed windows, lib/rate-limit), each [limit, seconds]. EVENT-PAY-CODE (Cam 2026-12-13): every one fails
 * CLOSED (the send keys start 'send:', each is an email; the tries keys start 'event-pay-try:'). Two are daily
 * (#755 security review), both per address AND connection, so neither is a cap a stranger can use to lock a real
 * player out for a day: sends, 20 a day, so one connection can't keep emailing an address 5 an hour all day; and
 * tries, 25 a day, so guessing from one connection is bounded. Each daily cap is checked before its hourly
 * per-address cap and counts every ask that reaches it, so a connection past its day stops spending the address's
 * hour. The real bound: one connection can hold an address (use up its hour, so the real player is refused) at most
 * about 4 hours a day on sends (20 / 5) and 2.5 on tries (25 / 10); several connections can hold it longer, each up
 * to that. Whoever is refused is told so plainly (TOO_MANY_FOR_ADDRESS, TOO_MANY_FOR_ADDRESS_TODAY), never a silent
 * lock.
 */
export const PAY_CODE_LIMITS = {
  sendPerIp: [10, 600], sendPerLink: [300, 3600], sendPerAddress: [5, 3600], sendPerAddressIpDay: [20, 86400],
  triesPerIp: [20, 600], triesPerLink: [600, 3600], triesPerAddress: [10, 3600], triesPerAddressIpDay: [25, 86400],
} as const satisfies Record<string, readonly [number, number]>;
/** Each cap's counter (the tests read them, so they check the keys the doors use). */
export const PAY_CODE_KEYS = {
  sendPerIp: (ip: string) => `send:event-pay-code:ip:${ip}`,
  sendPerLink: (eventId: string) => `send:event-pay-code:event:${eventId}`,
  sendPerAddress: (eventId: string, email: string) => `send:event-pay-code:addr:${eventId}:${email}`,
  sendPerAddressIpDay: (eventId: string, email: string, ip: string) => `send:event-pay-code:addr-ip-day:${eventId}:${email}:${ip}`,
  triesPerIp: (ip: string) => `event-pay-try:ip:${ip}`,
  triesPerLink: (eventId: string) => `event-pay-try:event:${eventId}`,
  triesPerAddress: (eventId: string, email: string) => `event-pay-try:addr:${eventId}:${email}`,
  triesPerAddressIpDay: (eventId: string, email: string, ip: string) => `event-pay-try:addr-ip:${eventId}:${email}:${ip}`,
} as const satisfies Record<keyof typeof PAY_CODE_LIMITS, (...a: string[]) => string>;
const cap = (key: string, [limit, windowS]: readonly [number, number]) => rateLimit(key, limit, windowS);

export const CODE_SENT = { sent: true } as const;
export const BAD_CODE = { error: 'That code didn’t work. Check it, or send a new one.', code: 'bad_code' } as const;
const TOO_MANY = { error: 'Too many tries. Wait a few minutes, or call the course.' };
/** Over a cap per link (sends or tries): the window is an hour, so the wording says an hour. */
export const TOO_MANY_ON_LINK = { error: 'Too many tries on this link. Wait an hour, or call the course.' } as const;
/**
 * Over a cap per address (sends or tries). Said plainly (Cam 2026-12-13, security review of #750), so a player whose
 * address someone else has been trying knows to wait or call instead of waiting for a code that won't come. The
 * counter runs the same for an address on the list and one that isn't, so the answer doesn't say whether the address
 * is on the list; it can show that the address was used on this event within the hour (for the daily caps, only that
 * this same connection used it within the day). That is the accepted trade-off for not failing silently. The
 * player can still type a code already in their inbox (the page keeps the code box open after a 429).
 */
export const TOO_MANY_FOR_ADDRESS = { error: 'Too many codes for this address. Wait an hour, or call the course.', code: 'too_many' } as const;
/** Over a daily cap (sends or tries, per address and connection): the same plain answer, honest about the day. */
export const TOO_MANY_FOR_ADDRESS_TODAY = { error: 'Too many codes for this address today. Try again tomorrow, or call the course.', code: 'too_many' } as const;
type Door = { status: number; body: Record<string, unknown> };
type CodeSender = (d: { email: string; courseName: string; eventName: string; code: string; courseId?: string }) => Promise<unknown>;

/**
 * Step 1: a player types their email and asks for a code. Every address gets the same answers: CODE_SENT, or over
 * its own caps TOO_MANY_FOR_ADDRESS_TODAY (the day, from one connection; checked first) or TOO_MANY_FOR_ADDRESS (the
 * hour), counted alike on the list or off it. What differs is only `deliver`, which the route runs with after(), once
 * the answer has gone: it makes a code row for the address and emails the code only
 * when the address is on the list ('in', exact email). The other answers (no link, the event not open, a bad email,
 * a cap per connection, or per link, TOO_MANY_ON_LINK) say nothing about any address.
 */
export async function askPlayerPayCode(req: Request, eventId: string, body: { token?: unknown; email?: unknown }, send: CodeSender = sendEventPayCode): Promise<Door & { deliver: (() => Promise<void>) | null }> {
  const no = (status: number, error: string) => ({ status, body: { error }, deliver: null });
  const ip = evidentiaryIp(req);
  if (!(await cap(PAY_CODE_KEYS.sendPerIp(ip), PAY_CODE_LIMITS.sendPerIp))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'golfer', detail: 'event pay code (per connection)' });
    return { status: 429, body: TOO_MANY, deliver: null };
  }
  const opened = await openEventForToken(eventId, String(body.token ?? ''));
  if (!opened.ok) return no(opened.status, opened.error);
  const e = opened.value;
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 200);
  if (!EMAIL.test(email)) return no(400, 'Enter your email.');
  if (!(await cap(PAY_CODE_KEYS.sendPerLink(e.id), PAY_CODE_LIMITS.sendPerLink))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'golfer', detail: 'event pay code (per link)' });
    return { status: 429, body: TOO_MANY_ON_LINK, deliver: null };
  }
  // Per address and connection, for the day: checked first (as the tries door does), so a connection past it stops
  // spending the address's hour, and a stranger's connection can't keep the real player out all day.
  if (!(await cap(PAY_CODE_KEYS.sendPerAddressIpDay(e.id, email, ip), PAY_CODE_LIMITS.sendPerAddressIpDay))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'golfer', email, detail: 'event pay code (per address and connection, daily)' });
    return { status: 429, body: TOO_MANY_FOR_ADDRESS_TODAY, deliver: null };
  }
  if (!(await cap(PAY_CODE_KEYS.sendPerAddress(e.id, email), PAY_CODE_LIMITS.sendPerAddress))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'golfer', email, detail: 'event pay code (per address)' });
    return { status: 429, body: TOO_MANY_FOR_ADDRESS, deliver: null };
  }
  const deliver = async () => {
    const code = await issueEventPayCode(e.id, email);
    const listed = await prisma.courseEventPlayer.findFirst({ where: { eventId: e.id, status: 'in', email }, select: { id: true } });
    if (listed) await send({ email, courseName: e.course.name, eventName: e.name, code, courseId: e.courseId });
  };
  return { status: 200, body: CODE_SENT, deliver };
}

/**
 * Step 2: the email and the code. One answer (BAD_CODE) for every code that isn't right — wrong, expired, used,
 * replaced, out of tries, never sent, or an address not on the list. Over the cap per address and connection for the
 * day, TOO_MANY_FOR_ADDRESS_TODAY; over the cap per address for the hour, TOO_MANY_FOR_ADDRESS (each counted alike on
 * the list or off it). A right code is used up, then the person gets every player on that email
 * with their own pay link or "paid" (playerPayLink).
 */
export async function payWithCode(req: Request, eventId: string, body: { token?: unknown; email?: unknown; code?: unknown }): Promise<Door> {
  const ip = evidentiaryIp(req);
  if (!(await cap(PAY_CODE_KEYS.triesPerIp(ip), PAY_CODE_LIMITS.triesPerIp))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'golfer', detail: 'event pay code tries (per connection)' });
    return { status: 429, body: TOO_MANY };
  }
  const token = String(body.token ?? '');
  // The event's shared limit is spent only with a valid link, so a stranger can't use it up (final review 2026-12-11).
  const opened = await openEventForToken(eventId, token);
  if (!opened.ok) return { status: opened.status, body: { error: opened.error } };
  const e = opened.value;
  if (!(await cap(PAY_CODE_KEYS.triesPerLink(e.id), PAY_CODE_LIMITS.triesPerLink))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'golfer', detail: 'event pay code tries (per link)' });
    return { status: 429, body: TOO_MANY_ON_LINK };
  }
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 200);
  if (!EMAIL.test(email)) return { status: 400, body: { error: 'Enter your email.' } };
  // Not six digits: refused before any try is counted.
  const typed = String(body.code ?? '').replace(/\D/g, '');
  if (typed.length !== 6) return { status: 400, body: { error: 'Enter the 6 digits from the email.', code: 'bad_code' } };
  // Per address and connection, for the day: checked first, so a connection past it stops spending the address's hour.
  if (!(await cap(PAY_CODE_KEYS.triesPerAddressIpDay(e.id, email, ip), PAY_CODE_LIMITS.triesPerAddressIpDay))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'golfer', email, detail: 'event pay code tries (per address and connection, daily)' });
    return { status: 429, body: TOO_MANY_FOR_ADDRESS_TODAY };
  }
  // Per address, on top of the code's own 5 tries.
  if (!(await cap(PAY_CODE_KEYS.triesPerAddress(e.id, email), PAY_CODE_LIMITS.triesPerAddress))) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'golfer', email, detail: 'event pay code tries (per address)' });
    return { status: 429, body: TOO_MANY_FOR_ADDRESS };
  }
  if (!(await useEventPayCode(e.id, email, typed))) {
    await securityEvent(req, { kind: 'signin_failed', surface: 'golfer', email, detail: 'event pay code wrong or expired' });
    return { status: 400, body: BAD_CODE };
  }
  await securityEvent(req, { kind: 'signin_ok', surface: 'golfer', email, detail: 'event pay code' });
  const r = await playerPayLink(e.id, token, email);
  if (!r.ok) return { status: r.status, body: { error: r.error } };
  return { status: 200, body: r.value };
}

// Event setup, simpler (Cam 2026-12-02, lanes/build.md "Event setup, simpler"):
// the organizer's link. "The organizer fills them in": one page, no login,
// where the organizer pays the course's bill (when payments are on and the
// organizer pays) and enters every player. Cam's reason: "people aren't going
// to join our website for the events", so the link is the organizer's key.
//
//   /events/[id]/organizer?token=…   (the page is the Golfer lane's)
//   GET/POST /api/event-organizer/[id]   (this file's functions)
//
// The token is per event (CourseEvent.organizerToken), random, compared in
// constant time; staff can make a new one, which stops the old link. The page
// shows only what the organizer needs: the event, the course's open pay links
// for the organizer's bill, and the players THEY entered (with contact
// details). Players who came another way (staff, sign-ups) are only counted —
// their contact details are never shown on a link (Build's conservative
// choice, For Cam).
//
// Players the organizer enters go on the event's list (status 'in', source
// 'organizer') and into groups as they come in (#751, lib/event-groups): with
// whoever each one names under "Plays with". Staff can move them by hand.
//
// Money: the organizer pays only through the existing event pay links
// (lib/event-payments: a direct charge on the course's Stripe account, through
// recordMove()). Nothing here makes a link or charges.
import { randomBytes, timingSafeEqual } from 'crypto';
import { prisma } from './prisma';
import { todayIn } from './course-time';
import { formatTeeDay, formatTeeTime } from './format';
import { bookingLookOf } from './booking-look';
import { questionsOf, cleanAnswer, type SignupQuestion } from './event-signup';
import { eventMoney, playerPaymentsWhere } from './event-payments';
import { describeEventTerms, eventTermsText, hasTerms, eventTermsLive } from './event-terms';
import { PLAY_FORMAT_LABEL, PLAY_FORMATS } from './course-events';
import { cleanPlayWith, placeNewPlayersSafe } from './event-groups';

type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string };
const fail = (status: number, error: string) => ({ ok: false as const, status, error });
const str = (v: unknown, max: number) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Most players on one event (as staff's paste). */
export const MAX_EVENT_PLAYERS = 1000;
/** Most players the organizer adds in one go. */
export const MAX_ADD_AT_ONCE = 200;
/** A tournament always asks each player's handicap (Cam 2026-12-02), answered under this id. */
export const HANDICAP_QUESTION: SignupQuestion = { id: 'handicap', label: 'Handicap', required: false };

export const newOrganizerToken = () => randomBytes(32).toString('base64url');

export function organizerUrl(eventId: string, token: string) {
  return `${process.env.NEXT_PUBLIC_URL || 'https://greenreserve.app'}/events/${eventId}/organizer?token=${encodeURIComponent(token)}`;
}

/** Constant-time token check; an event without a token has no link. */
export function tokenMatches(stored: string, given: string): boolean {
  if (!stored || !given) return false;
  const a = Buffer.from(stored), b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The questions the organizer answers for each player: the course's own, plus Handicap for a tournament. */
export function organizerQuestions(e: { kind: string; signupQuestions: unknown }): SignupQuestion[] {
  const own = questionsOf(e.signupQuestions);
  return e.kind === 'tournament' && !own.some(q => q.id === HANDICAP_QUESTION.id) ? [HANDICAP_QUESTION, ...own] : own;
}

/**
 * Staff side: the organizer's link for an event of this course, made the first
 * time (or anew with `rotate`, which stops the old link). Null when the event
 * isn't this course's.
 */
export async function organizerLinkFor(courseId: string, eventId: string, opts: { rotate?: boolean } = {}): Promise<Result<{ url: string; made: boolean }>> {
  const e = await prisma.courseEvent.findFirst({ where: { id: eventId, courseId }, select: { id: true, status: true, organizerToken: true } });
  if (!e) return fail(404, 'Event not found');
  if (e.status !== 'planned') return fail(409, 'This event was cancelled.');
  if (e.organizerToken && !opts.rotate) return { ok: true, value: { url: organizerUrl(e.id, e.organizerToken), made: false } };
  const token = newOrganizerToken();
  // Conditional on the token we read, so two clicks at once can't leave staff holding a link that no longer works.
  const r = await prisma.courseEvent.updateMany({ where: { id: e.id, courseId, organizerToken: e.organizerToken }, data: { organizerToken: token } });
  if (!r.count) {
    const now = await prisma.courseEvent.findFirst({ where: { id: eventId, courseId }, select: { organizerToken: true } });
    return now?.organizerToken ? { ok: true, value: { url: organizerUrl(eventId, now.organizerToken), made: false } } : fail(409, 'Try again.');
  }
  return { ok: true, value: { url: organizerUrl(e.id, token), made: true } };
}

/** True when the link is valid (checked before a request may spend the event's shared rate limit). */
export async function organizerTokenValid(eventId: string, token: string): Promise<boolean> {
  if (typeof eventId !== 'string' || !eventId || eventId.length > 64 || !token) return false;
  const e = await prisma.courseEvent.findUnique({ where: { id: eventId }, select: { organizerToken: true } });
  return !!e && tokenMatches(e.organizerToken, token);
}

async function eventForToken(eventId: string, token: string) {
  if (typeof eventId !== 'string' || !eventId || eventId.length > 64) return null;
  const e = await prisma.courseEvent.findUnique({
    where: { id: eventId },
    include: { course: { select: { name: true, phone: true, timezone: true, brandColor: true, bookingLook: true, bookingAccent: true, logoUrl: true, heroImageUrl: true, liveStatus: true } } },
  });
  if (!e || !tokenMatches(e.organizerToken, token)) return null;
  return e;
}

/** What the organizer's page shows. Null = not a valid link (wrong or replaced token). */
export async function organizerView(eventId: string, token: string) {
  const e = await eventForToken(eventId, token);
  if (!e) return null;
  const [mine, others, payments, entrantsIn] = await Promise.all([
    prisma.courseEventPlayer.findMany({ where: { eventId: e.id, source: 'organizer', status: 'in' }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, name: true, email: true, phone: true, answers: true, groupNo: true, playWith: true } }),
    prisma.courseEventPlayer.count({ where: { eventId: e.id, status: 'in', source: { not: 'organizer' } } }),
    prisma.courseEventPayment.findMany({ where: { eventId: e.id, courseId: e.courseId }, orderBy: { createdAt: 'asc' },
      select: { id: true, kind: true, label: true, amountCents: true, feeCents: true, status: true, refundedCents: true, payToken: true, playerId: true, groupKey: true } }),
    prisma.courseEventPlayer.count({ where: { eventId: e.id, status: 'in' } }),
  ]);
  const today = todayIn(e.course.timezone);
  // The organizer's bill: only when payments are on and the organizer pays. Players' own payments are theirs, not the bill.
  const organizerPays = e.paymentsOn && e.payer === 'organizer';
  // kind 'player' too: a removed player's payment keeps its kind after its playerId is cleared (final review 2026-12-11).
  const bill = payments.filter(p => !p.playerId && !p.groupKey && p.kind !== 'player');
  const money = organizerPays ? eventMoney({ ...e, entrants: entrantsIn }, bill) : null;
  const terms = eventTermsLive() && hasTerms(e) ? describeEventTerms(e) : [];
  return {
    id: e.id, name: e.name, kind: e.kind, kindLabel: e.kindLabel, dateLabel: formatTeeDay(e.date), date: e.date,
    startLabel: formatTeeTime(e.startTime), format: e.format, holes: e.holes,
    playFormat: (PLAY_FORMATS as readonly string[]).includes(e.playFormat) ? PLAY_FORMAT_LABEL[e.playFormat as keyof typeof PLAY_FORMAT_LABEL] : null,
    cancelled: e.status !== 'planned', past: e.date < today,
    course: { name: e.course.name, phone: e.course.phone, brandColor: e.course.brandColor, booking_look: bookingLookOf(e.course), logoUrl: e.course.logoUrl, photoUrl: e.course.heroImageUrl },
    questions: organizerQuestions(e),
    players: mine.map(p => ({ id: p.id, name: p.name, email: p.email, phone: p.phone, answers: (p.answers && typeof p.answers === 'object' ? p.answers : {}) as Record<string, string>, groupNo: p.groupNo, playWith: p.playWith })),
    othersOnList: others, expected: e.players,
    pay: organizerPays && money ? {
      owedCents: money.owedCents, paidCents: money.keptCents,
      // Only links still open; the token stays inside the URL the organizer already holds the key to.
      links: bill.filter(p => p.status === 'open' && p.payToken).map(p => ({ label: p.label, totalCents: p.amountCents + p.feeCents,
        payUrl: `${process.env.NEXT_PUBLIC_URL || 'https://greenreserve.app'}/pay/event/${p.id}?token=${p.payToken}` })),
    } : null,
    terms,
  };
}

type PlayerIn = { name: string; email: string; phone: string; answers: Record<string, string>; playWith: string };

/** Clean one player the organizer typed. `who` names them in an error ("Player 3"). */
function cleanPlayer(raw: unknown, questions: SignupQuestion[], who: string): PlayerIn | string {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = str(r.name, 120);
  if (!name) return `${who}: the name is missing.`;
  const email = str(r.email, 200).toLowerCase();
  if (email && !EMAIL.test(email)) return `${who}: the email doesn’t look right.`;
  const phone = str(r.phone, 40);
  if (phone && phone.replace(/\D/g, '').length < 10) return `${who}: the phone number looks too short.`;
  const given = (r.answers && typeof r.answers === 'object' ? r.answers : {}) as Record<string, unknown>;
  const answers: Record<string, string> = {};
  for (const q of questions) {
    const c = cleanAnswer(q, given[q.id], `${who}: the`);
    if ('error' in c) return c.error;
    if (q.required && !c.value) return `${who}: the answer to “${q.label}” is missing.`;
    if (c.value) answers[q.id] = c.value;
  }
  // #751: the people they want in their group (names or emails).
  return { name, email, phone, answers, playWith: cleanPlayWith(r.playWith) };
}

export type OrganizerInput = { action?: unknown; players?: unknown; player?: unknown; playerId?: unknown; termsAccepted?: unknown };

/**
 * The organizer changes their list: add players (up to MAX_ADD_AT_ONCE at a
 * time), edit one, or remove one. Only players the organizer entered can be
 * edited or removed, and never one with money on them (the course handles that).
 * When the event's terms are live, adding players needs the organizer to agree,
 * and the agreement is recorded on every player added.
 */
export async function organizerChange(eventId: string, token: string, input: OrganizerInput, now: Date = new Date()): Promise<Result<{ added?: number; edited?: boolean; removed?: boolean }>> {
  const e = await eventForToken(eventId, token);
  if (!e) return fail(404, 'This link isn’t valid any more. Ask the course for a new one.');
  if (e.status !== 'planned') return fail(409, 'This event was cancelled.');
  if (e.date < todayIn(e.course.timezone)) return fail(409, 'This event has already happened.');
  const questions = organizerQuestions(e);
  const action = String(input.action ?? '');

  if (action === 'add') {
    const raw = Array.isArray(input.players) ? input.players : [];
    if (!raw.length) return fail(400, 'Add at least one player.');
    if (raw.length > MAX_ADD_AT_ONCE) return fail(400, `Add up to ${MAX_ADD_AT_ONCE} players at a time.`);
    const players: PlayerIn[] = [];
    for (let i = 0; i < raw.length; i++) {
      const p = cleanPlayer(raw[i], questions, `Player ${i + 1}`);
      if (typeof p === 'string') return fail(400, p);
      players.push(p);
    }
    const needsTerms = eventTermsLive() && hasTerms(e);
    if (needsTerms && input.termsAccepted !== true) return fail(400, 'Agree to the terms first.');
    const accepted = needsTerms ? { termsAcceptedAt: now, termsText: eventTermsText(e) } : {};
    const out = await prisma.$transaction(async tx => {
      // One change at a time per event (the same lock as a sign-up), so the 1,000 cap and the order hold.
      await tx.$queryRaw`SELECT id FROM "CourseEvent" WHERE id = ${e.id} FOR UPDATE`;
      const ev = await tx.courseEvent.findUniqueOrThrow({ where: { id: e.id }, select: { status: true, organizerToken: true } });
      if (ev.status !== 'planned') return { stop: 'This event was cancelled.' };
      if (!tokenMatches(ev.organizerToken, token)) return { stop: 'This link isn’t valid any more. Ask the course for a new one.' };
      const count = await tx.courseEventPlayer.count({ where: { eventId: e.id } });
      if (count + players.length > MAX_EVENT_PLAYERS) return { stop: `An event can have up to ${MAX_EVENT_PLAYERS.toLocaleString('en-US')} players.` };
      const last = await tx.courseEventPlayer.findFirst({ where: { eventId: e.id }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
      const base = (last?.sortOrder ?? -1) + 1;
      await tx.courseEventPlayer.createMany({ data: players.map((p, i) => ({ ...p, eventId: e.id, status: 'in', source: 'organizer', sortOrder: base + i, ...accepted })) });
      const ids = (await tx.courseEventPlayer.findMany({ where: { eventId: e.id, sortOrder: { gte: base } }, select: { id: true } })).map(p => p.id);
      return { added: players.length, ids };
    });
    if ('stop' in out) return fail(409, out.stop!);
    // #751: into groups, with whoever each one named.
    await placeNewPlayersSafe(e.id, out.ids);
    return { ok: true, value: { added: out.added } };
  }

  if (action === 'edit' || action === 'remove') {
    const playerId = String(input.playerId ?? '');
    const player = playerId ? await prisma.courseEventPlayer.findFirst({ where: { id: playerId, eventId: e.id, source: 'organizer' } }) : null;
    if (!player) return fail(404, 'That player isn’t on your list any more. Refresh the page.');
    if (action === 'edit') {
      const p = cleanPlayer(input.player, questions, 'This player');
      if (typeof p === 'string') return fail(400, p);
      // Spec: the organizer changes only their own players, never one with a payment, link or charge on them.
      // Same check and row lock as remove below, so a link can't land as they change.
      const edited = await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "CourseEventPlayer" WHERE id = ${player.id} FOR UPDATE`;
        const money = await tx.courseEventPayment.count({ where: { ...playerPaymentsWhere(e.id, player), status: { not: 'void' } } });
        if (money) return false;
        await tx.courseEventPlayer.updateMany({ where: { id: player.id, eventId: e.id, source: 'organizer' }, data: p });
        return true;
      });
      if (!edited) return fail(409, `${player.name} has a payment, so ask the course to change their details.`);
      // #751: who they named may have changed; their group follows (a group staff set by hand stays).
      await placeNewPlayersSafe(e.id, [player.id]);
      return { ok: true, value: { edited: true } };
    }
    // Money on a player (paid, being paid or a link out) is the course's to sort out.
    // Under the player's row lock, as a payment for them is made (lib/event-payments), so a link can't land as they go.
    const gone = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "CourseEventPlayer" WHERE id = ${player.id} FOR UPDATE`;
      const money = await tx.courseEventPayment.count({ where: { ...playerPaymentsWhere(e.id, player), status: { not: 'void' } } });
      if (money) return false;
      await tx.courseEventPlayer.deleteMany({ where: { id: player.id, eventId: e.id, source: 'organizer' } });
      return true;
    });
    if (!gone) return fail(409, `${player.name} has a payment, so ask the course to take them off.`);
    return { ok: true, value: { removed: true } };
  }
  return fail(400, 'Unknown action.');
}

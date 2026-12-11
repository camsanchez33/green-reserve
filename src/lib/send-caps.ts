// Audit 2026-11-24 M11: a login with sheet.checkin could loop "send pay link" or "send receipt" (and a
// receipt goes to any number typed, with consent recorded as verbal), so every call cost Twilio money
// and sender reputation with no limit. Each send is now counted before it goes, three ways, in the
// atomic RateLimit table: per booking, per destination for this course, and per course. Printing
// sends nothing and is never capped.
import { rateLimit } from './rate-limit';
import { prisma } from './prisma';

/** Sends of one kind for one booking in an hour (a golfer needs one; a resend or two is normal). */
export const SENDS_PER_BOOKING_HOUR = 5;
/** Sends from one course to one number or address in an hour (a golfer has a few bookings at most). */
export const SENDS_PER_DESTINATION_HOUR = 6;
/** Every pay-link and receipt text or email from one course in an hour. */
export const SENDS_PER_COURSE_HOUR = 150;
export const SEND_CAP_MESSAGE = 'That’s a lot of sends for now. Wait a while, or print the receipt / take payment at the counter.';

export async function golferSendAllowed(a: { courseId: string; bookingId: string; kind: 'pay_link' | 'receipt'; via: 'sms' | 'email'; to: string }): Promise<boolean> {
  const dest = a.to.trim().toLowerCase().slice(0, 200);
  // In this order, stopping at the first refusal: a loop on one booking uses up that booking's sends, never
  // the whole course's (which would stop every desk's sends for the hour).
  if (!(await rateLimit(`send:${a.kind}:${a.via}:booking:${a.bookingId}`, SENDS_PER_BOOKING_HOUR, 3600))) return false;
  if (!(await rateLimit(`send:${a.via}:dest:${a.courseId}:${dest}`, SENDS_PER_DESTINATION_HOUR, 3600))) return false;
  return rateLimit(`send:course:${a.courseId}`, SENDS_PER_COURSE_HOUR, 3600);
}

// DUPLICATE-GUARD (Build 2026-12-08, backing the Caddie confirm-once fix): the hourly caps above let an identical
// pay link go again seconds later (a double click, a retry, two desks, a confirm card applied twice), so the golfer
// got a second text or email. One send per booking and channel in PAY_LINK_REPEAT_SECONDS is now claimed atomically
// before anything goes out. A send that DEFINITELY didn't go gives its claim back so a real retry isn't refused; one
// whose fate is unknown keeps it (sendDefinitelyRefused), so a fast retry can't send twice.
export const PAY_LINK_REPEAT_SECONDS = 120;
export const JUST_SENT_MESSAGE = 'A pay link was just sent to this golfer.';
export const payLinkOnceKey = (bookingId: string, via: 'sms' | 'email') => sendOnceKey('pay_link', bookingId, via);

// DUP-GUARD-2 (Cam 2026-12-11, "Yes, guard all of them"): receipts use the same claim. A receipt goes to an address
// staff can type, so its claim also names the destination: the same receipt to the same number or address seconds
// apart is refused, a corrected one goes. 'receipt' is a round's (a booking), 'shop_receipt' a register sale's.
export type SendOnceKind = 'pay_link' | 'receipt' | 'shop_receipt';
export const JUST_SENT_RECEIPT_MESSAGE = 'This receipt was just sent.';
/** The destination as a claim names it: a number's digits, an address lowercased. */
export const sendOnceDest = (via: 'sms' | 'email', to: string) => (via === 'sms' ? to.replace(/\D/g, '') : to.trim().toLowerCase()).slice(0, 200);
export function sendOnceKey(kind: SendOnceKind, id: string, via: 'sms' | 'email', dest?: string): string {
  return `send:once:${kind}:${via}:${id}${dest === undefined ? '' : `:${sendOnceDest(via, dest)}`}`;
}

/** A claim this request holds: only its holder can give it back. */
export type SendClaim = { key: string; windowStart: Date };
export type PayLinkClaim = SendClaim;

/**
 * Claims one send (kind, booking or sale, channel, and for receipts the destination), or null when a claim younger
 * than PAY_LINK_REPEAT_SECONDS exists. It is taken (or an expired one renewed) in one statement, so two at the same
 * instant can't both win. Throws when the database can't be reached, so a send is never made unclaimed.
 */
export async function claimSendOnce(kind: SendOnceKind, id: string, via: 'sms' | 'email', dest?: string): Promise<SendClaim | null> {
  const rows = await prisma.$queryRaw<{ key: string; windowStart: Date }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart")
    VALUES (${sendOnceKey(kind, id, via, dest)}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET "count" = 1, "windowStart" = now()
      WHERE "RateLimit"."windowStart" < now() - make_interval(secs => ${PAY_LINK_REPEAT_SECONDS})
    RETURNING "key", "windowStart"
  `;
  return rows.length === 1 ? { key: rows[0].key, windowStart: rows[0].windowStart } : null;
}

/** Gives the claim back (the send did not go) — only if it is still this request's own (same windowStart):
 *  a claim another request has since taken over is never deleted. */
export async function releaseSendOnce(claim: SendClaim): Promise<void> {
  await prisma.rateLimit.deleteMany({ where: { key: claim.key, windowStart: claim.windowStart } });
}

/** A booking's pay link on one channel (its destination is the booking's own). */
export const claimPayLinkSend = (bookingId: string, via: 'sms' | 'email') => claimSendOnce('pay_link', bookingId, via);
export const releasePayLinkSend = releaseSendOnce;

/**
 * Whether a failed send definitely did not reach the golfer, so its claim can be given back. Definite:
 *  - refused before the provider was asked: no text consent (SmsNoConsentError), texts not set up, a number outside
 *    the US and Canada or in the 555-01xx block, a number that replied STOP (lib/twilio marks these `notSent`);
 *  - the provider answered with a 4xx-style rejection: Twilio's RestException `status`, Resend's `statusCode`
 *    (lib/email getResend), 400–499 (bad request, unauthorised, refused address, rate limited).
 * Anything else is ambiguous — a timeout, a dropped connection, Resend "Unable to fetch" (statusCode null), a 5xx,
 * an error with no status — and the message may have gone, so the claim is kept until it expires.
 * The caps, the consent ask and a database error before the send are handled by the caller (nothing was sent).
 */
export function sendDefinitelyRefused(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { notSent?: unknown; status?: unknown; statusCode?: unknown };
  if (e.notSent === true) return true;
  const s = typeof e.status === 'number' ? e.status : typeof e.statusCode === 'number' ? e.statusCode : NaN;
  return s >= 400 && s < 500;
}

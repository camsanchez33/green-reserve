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
// before anything goes out; a send that didn't go (a cap, no consent, Twilio or Resend refused it) gives its claim
// back, so a real retry isn't refused.
export const PAY_LINK_REPEAT_SECONDS = 120;
export const JUST_SENT_MESSAGE = 'A pay link was just sent to this golfer.';
export const payLinkOnceKey = (bookingId: string, via: 'sms' | 'email') => `send:once:pay_link:${via}:${bookingId}`;

/**
 * Claims this booking's pay-link send on this channel: true when no claim younger than PAY_LINK_REPEAT_SECONDS
 * exists (it is taken, or an old one renewed, in one statement, so two at the same instant can't both win).
 * Throws when the database can't be reached, so a send is never made unclaimed.
 */
export async function claimPayLinkSend(bookingId: string, via: 'sms' | 'email'): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ key: string }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart")
    VALUES (${payLinkOnceKey(bookingId, via)}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET "count" = 1, "windowStart" = now()
      WHERE "RateLimit"."windowStart" < now() - make_interval(secs => ${PAY_LINK_REPEAT_SECONDS})
    RETURNING "key"
  `;
  return rows.length === 1;
}

/** Gives the claim back: the pay link did not go. */
export async function releasePayLinkSend(bookingId: string, via: 'sms' | 'email'): Promise<void> {
  await prisma.rateLimit.deleteMany({ where: { key: payLinkOnceKey(bookingId, via) } });
}

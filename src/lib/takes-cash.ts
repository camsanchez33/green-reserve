// Takes cash (Cam 2026-11-17: "Takes cash" OFF means no cash anywhere). When a
// course's Course.takesCash is off, every path that puts cash in or takes it
// out of the drawer refuses, in the lib function that records it, so every
// route that reaches it is covered: register cash sales and their cash refunds
// and voids, tee-sheet Take cash / split + cash / walk-in cash (all through
// ringUpCash), settleAtCounter's cash path, dues, statements and event cash.
// Checks, charge-to-account, the card reader and pay links are unchanged.
// Turning it off never touches money that has already moved: nothing here
// rewrites a sale, payment or ledger row; it only refuses new cash.
// With cash off there is no drawer, so the register needn't be open to take a
// card (lib/register-open requireRegisterOpen).

import { prisma } from './prisma';

export const CASH_OFF = 'This course doesn’t take cash — take a card or send a pay link. The owner can turn cash on in Settings.';

// COUNTER-MODE part 4b (Cam 2026-12-08, "One drawer per counter"): cash taken at a counter goes in that counter's
// drawer, so a counter that takes card only (Counter.takesCash off) has no drawer and refuses cash the same way.
// Part 4b (Cam 2026-12-08, "Pick a counter's drawer"): at a course with counters an email login has no drawer until it
// picks the counter it is at (lib/register-drawer registerFor); until then its drawer is this marker, and cash refuses.
export const PICK_DRAWER = '?pick';
export { DRAWER_NOT_PICKED } from './drawer-words';
import { DRAWER_NOT_PICKED } from './drawer-words';
/** Course.takesCash, read fresh. false for a course that isn't found: never offer cash when unsure. */
export async function courseTakesCash(courseId: string): Promise<boolean> {
  const c = await prisma.course.findUnique({ where: { id: courseId }, select: { takesCash: true } });
  return c?.takesCash === true;
}

/**
 * #458 follow-up (TAKES-CASH-1, "no cash anywhere"): a message that offers cash as the way out offers it only when the
 * course takes cash; otherwise the other words. Called only on the refusal path, so a sale that goes through pays no
 * extra read.
 */
export async function cashOr(courseId: string, withCash: string, noCash: string): Promise<string> {
  return (await courseTakesCash(courseId)) ? withCash : noCash;
}

/**
 * CASH-OFF-WORDS (Cam 2026-12-11, "if they dont take cash there should be no wording about taking cash"): what the
 * assistants are told about a course with Takes cash off, since their dashboard guide is the same text for every course.
 */
export const CASH_OFF_ASSISTANT_NOTE = 'This course does not take cash. Never offer, suggest or mention cash, paying in cash, the cash drawer, starting cash, opening or counting the register, or Close out. The ways to pay are the card reader, a typed card, a pay link and a member\'s account. Past cash amounts in a tool result may be given as figures only when asked.';

export const COUNTER_CARD_ONLY = 'This counter takes card only — take a card or send a pay link, or take the cash at a counter that takes cash.';

/**
 * null when the course takes cash (and, given a counter's drawer, that counter does); otherwise the plain error every
 * cash path answers with. `drawer` is lib/register-drawer's: '' = the course's own register.
 */
export async function cashRefused(courseId: string, drawer = ''): Promise<string | null> {
  const c = await prisma.course.findUnique({ where: { id: courseId }, select: { takesCash: true } });
  if (!c) return 'Course not found.';
  if (!c.takesCash) return CASH_OFF;
  if (!drawer) return null;
  if (drawer === PICK_DRAWER) return DRAWER_NOT_PICKED;
  const counter = await prisma.counter.findFirst({ where: { id: drawer, courseId, archivedAt: null }, select: { takesCash: true } });
  if (!counter) return 'This counter isn’t set up any more — ask the owner.';
  return counter.takesCash ? null : COUNTER_CARD_ONLY;
}

// #750 (Cam 2026-12-13, "Tighten it"; from #734's security review): the players' pay link (/events/[id]/pay) used
// to answer an email straight away, so anyone holding the link could check whether an address was on the event's
// list. Now the player is emailed a 6-digit code first, and only a right code shows their own pay link.
//
// The rules, in one place (the doors are askPlayerPayCode and payWithCode in lib/event-players-pay):
//   - One live code per event and email: a new one ends the last. It works for 10 minutes, once, and dies after 5
//     wrong tries.
//   - A code row is made for EVERY address asked about, on the list or not; only a listed address is emailed. So a
//     wrong code reads exactly the same (same answer, same work) whether or not the address is on the list.
//   - Only an HMAC under the server secret is stored, bound to the event and the email (as the member log-in code,
//     lib/member-login-code), so a copy of the table can't be turned back into codes and a code is nothing elsewhere.
//   - A try is claimed BEFORE the guess is compared, in one conditional update, so parallel guesses can never compare
//     more than EVENT_CODE_MAX_TRIES times; a right code is used up in a conditional update, so two taps at once
//     get one success.
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { prisma } from './prisma';

export const EVENT_CODE_TTL_MS = 10 * 60 * 1000;
export const EVENT_CODE_MAX_TRIES = 5;

const rawSecret = process.env.JWT_SECRET || (process.env.NODE_ENV !== 'production' ? 'dev-secret-change-me' : undefined);
if (!rawSecret) throw new Error('JWT_SECRET is not set — refusing to issue event pay codes in production');
const KEY = `event-pay-code:${rawSecret}`;

const norm = (email: string) => String(email ?? '').trim().toLowerCase();
function hashCode(eventId: string, email: string, code: string): string {
  return createHmac('sha256', KEY).update(`${eventId}\n${norm(email)}\n${code}`).digest('hex');
}

/** A fresh code for this event and email; any unused earlier one stops working. Returns the code to email. */
export async function issueEventPayCode(eventId: string, email: string, now = new Date()): Promise<string> {
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
  const e = norm(email);
  // One send at a time per event and email (a transaction-scoped advisory lock), so two sends at the same instant
  // can't each leave a live code.
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`event-pay-code:${eventId}:${e}`}))`;
    await tx.eventPayCode.updateMany({ where: { eventId, email: e, usedAt: null }, data: { usedAt: now } });
    await tx.eventPayCode.create({ data: { eventId, email: e, codeHash: hashCode(eventId, e, code), expiresAt: new Date(now.getTime() + EVENT_CODE_TTL_MS) } });
  });
  return code;
}

/**
 * Uses the code up when it is this event's live code for this email. Only the NEWEST code counts. False for every
 * other case alike: wrong, expired, used, replaced, out of tries, or never sent.
 */
export async function useEventPayCode(eventId: string, email: string, codeRaw: string, now = new Date()): Promise<boolean> {
  const code = String(codeRaw ?? '').replace(/\D/g, '');
  const e = norm(email);
  const row = await prisma.eventPayCode.findFirst({ where: { eventId, email: e }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  if (!row || row.usedAt || row.expiresAt <= now || row.attempts >= EVENT_CODE_MAX_TRIES) return false;
  const claimed = await prisma.eventPayCode.updateMany({ where: { id: row.id, usedAt: null, attempts: { lt: EVENT_CODE_MAX_TRIES } }, data: { attempts: { increment: 1 } } });
  if (claimed.count !== 1) return false;
  const want = Buffer.from(row.codeHash, 'hex');
  const got = Buffer.from(hashCode(eventId, e, code), 'hex');
  if (code.length === 6 && want.length === got.length && timingSafeEqual(want, got)) {
    const used = await prisma.eventPayCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
    return used.count === 1;
  }
  // The try that reaches the cap ends the code.
  await prisma.eventPayCode.updateMany({ where: { id: row.id, usedAt: null, attempts: { gte: EVENT_CODE_MAX_TRIES } }, data: { usedAt: now } });
  return false;
}

/** Housekeeping (the hourly security check): codes older than a day are of no use to anyone. */
export async function purgeOldEventPayCodes(now = new Date()): Promise<number> {
  const r = await prisma.eventPayCode.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 24 * 60 * 60 * 1000) } } });
  return r.count;
}

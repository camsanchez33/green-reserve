// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"; behind SETUP_V2_ON in
// lib/onboarding-switch): the one setup link admin sends to a course owner (or, later, a manager). It opens
// /setup, where they choose a password inside the setup frame, so there is no reset-password page in the middle.
//
// Like the operator setup link (lib/operator-setup) and OwnerDevice, only the SHA-256 of the token is stored
// (SetupLink.tokenHash, lib/token-hash); the token is 32 random bytes, base64url, and lives only in the email.
// It is never logged, returned to admin, or written anywhere else.
//
// A link works while it is not used, not revoked, not expired, its course is not archived, and its recipient
// still exists, is still active, still belongs to that course and still has the address it was sent to. Every
// refusal gives the same answer (SETUP_LINK_FAILED, 400) after the same reads, so nothing says which reason it
// was or whether an email or course exists; the reason goes only into the security log. Failures are counted
// per address (the sign-in route's per-IP limit, lib/login-guard's companion): after SETUP_LINK_FAILS_PER_IP in
// SETUP_LINK_FAIL_WINDOW_S the address is refused before any lookup.
//
// Every open, use and refusal writes securityEvent(): 'setup_link_opened' on open; 'password_changed' and, when
// it signs them in, 'signin_ok' on use; 'signin_failed' (linkRefusalEvent, like every refused set-password
// link) on a refusal; 'rate_limited' when the address is over its limit.
//
// Using the link sets the password exactly as /api/auth/reset-password's setup mode does: the same strength
// rules (lib/password), bcrypt cost 12, sessionVersion bumped (every other session ends), the email confirmed;
// and it signs an owner in only on their first setup and only when their sign-in codes go to that inbox (the
// link is the same factor as the emailed code; an owner who gets codes by text signs in normally). A manager
// (CourseStaff, which has no second factor) is signed in as the staff sign-in does. The session is the normal
// gr_operator cookie (setDashboardSessionCookie, the login route's options).
//
// SETUP-LINK-CODE (Cam 2026-12-07; rules in lib/setup-link-code): the link alone no longer sets a password. The
// page asks for a 6-digit code (sendSetupLinkCode emails it to the link's own address), the person types it
// (verifySetupLinkCode), and useSetupLink refuses unless that code was verified for THIS link, in THIS browser,
// in the last SETUP_CODE_VERIFIED_MS. Events: 'setup_code_sent', 'setup_code_send_failed', 'second_factor_failed' (a wrong code), 'locked_out' (the link revoked after 20 wrong codes),
// 'setup_code_verified', and the 'password_changed' above. Every refused link still gets the one answer; the code
// answers are given only to a link that works, which the open door already tells apart.
import { randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { after, type NextResponse } from 'next/server';
import { sendPasswordChangedNotification, sendSetupLinkCodeEmail } from './email';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { hashToken, tokenMatches } from './token-hash';
import { emailSite } from './email-layout';
import { securityEvent, linkRefusalEvent } from './security-events';
import { rateLimit, rateLimitCount, clientIp } from './rate-limit';
import { validatePasswordStrength } from './password';
import { signToken, signStaffToken } from './auth';
import {
  SETUP_CODE_TTL_MS, SETUP_CODE_MAX_TRIES, SETUP_CODE_VERIFIED_MS, SETUP_CODES_PER_LINK_HOUR, SETUP_CODES_PER_IP_HOUR,
  SETUP_CODES_PER_LINK_LIFE, SETUP_CODE_WRONG_PER_LINK_LIFE, SETUP_CODE_LIFE_WINDOW_S,
  SETUP_CODE_TRIES_PER_IP, SETUP_CODE_TRIES_WINDOW_S, SETUP_CODE_WRONG, SETUP_CODE_NEEDED, SETUP_CODE_TOO_MANY, SETUP_CODE_SEND_FAILED,
  newSetupCode, hashSetupCode, setupCodeMatches, newSetupProof, readSetupProof, maskEmail,
} from './setup-link-code';

export const SETUP_V2_LINK_DAYS = 7;
export const SETUP_LINK_FAILS_PER_IP = 10;
export const SETUP_LINK_FAIL_WINDOW_S = 15 * 60;
/** The one answer to every refused link. */
export const SETUP_LINK_FAILED = 'This setup link doesn’t work any more. Ask GreenReserve to send you a new one.';
export const SETUP_LINK_RATE_LIMITED = 'Too many tries from your network, try again in a few minutes.';

export type SetupRecipient = { operatorId: string } | { staffId: string };
export type SetupRole = 'owner' | 'manager';

/** 32 random bytes, base64url (43 characters). */
export function newSetupToken(): string {
  return randomBytes(32).toString('base64url');
}

/** The emailed URL. base64url needs no escaping. */
export function setupLinkUrl(token: string): string {
  return `${emailSite()}/setup?t=${token}`;
}

/** A token we could have minted: base64url, 43 characters. Anything else is refused without a special answer. */
export function looksLikeSetupToken(t: unknown): t is string {
  return typeof t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(t);
}

export type LinkRow = {
  courseId: string; operatorId: string | null; staffId: string | null; email: string;
  usedAt: Date | null; revokedAt: Date | null; expiresAt: Date;
};
export type RecipientFacts = {
  course: { id: string; operatorId: string | null; archivedAt: Date | null } | null;
  operator: { id: string; email: string } | null;
  staff: { id: string; courseId: string; email: string; active: boolean; removedAt: Date | null; disabledAt: Date | null } | null;
};
export type RefusalReason = 'missing' | 'used' | 'revoked' | 'expired' | 'course gone' | 'recipient gone' | 'recipient off' | 'wrong course' | 'email changed';

const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Pure: why this link can't be used now, or null when it can. The reason is for the security log only. */
export function linkRefusal(link: LinkRow | null, f: RecipientFacts, now: Date): RefusalReason | null {
  if (!link) return 'missing';
  if (link.revokedAt) return 'revoked';
  if (link.usedAt) return 'used';
  if (link.expiresAt.getTime() <= now.getTime()) return 'expired';
  if (!f.course || f.course.id !== link.courseId || f.course.archivedAt) return 'course gone';
  if (link.operatorId) {
    if (!f.operator || f.operator.id !== link.operatorId) return 'recipient gone';
    if (f.course.operatorId !== link.operatorId) return 'wrong course';
    if (!sameEmail(f.operator.email, link.email)) return 'email changed';
    return null;
  }
  if (link.staffId) {
    if (!f.staff || f.staff.id !== link.staffId) return 'recipient gone';
    if (f.staff.removedAt || f.staff.disabledAt || !f.staff.active) return 'recipient off';
    if (f.staff.courseId !== link.courseId) return 'wrong course';
    if (!sameEmail(f.staff.email, link.email)) return 'email changed';
    return null;
  }
  return 'recipient gone';
}

// ---------- Issuing (admin side) ----------

export class SetupLinkRecipientError extends Error {
  constructor(msg: string) { super(msg); this.name = 'SetupLinkRecipientError'; }
}

/** A database handle: the global client, or the transaction client inside withSetupLinkLock. */
export type SetupDb = Prisma.TransactionClient;

/**
 * A new setup link for the course's owner (or one of its managers). Earlier links to the same person for the same
 * course that are still unused are revoked in the same step, so only the newest works; with `revokeEarlier: false`
 * the caller revokes them itself once the email has gone (revokeEarlierSetupLinks), so a failed send leaves the
 * old link working. Returns the URL for the email only: the caller never logs it or returns it.
 * `db`: run every statement on this transaction client (inside withSetupLinkLock), never on another connection.
 */
export async function issueSetupLinkV2(courseId: string, recipient: SetupRecipient, opts: { sentBy?: string | null; now?: Date; revokeEarlier?: boolean; db?: SetupDb } = {}): Promise<{ url: string; linkId: string; email: string; role: SetupRole }> {
  const now = opts.now ?? new Date();
  const db: SetupDb = opts.db ?? prisma;
  const course = await db.course.findUnique({ where: { id: courseId }, select: { operatorId: true, archivedAt: true } });
  if (!course || course.archivedAt) throw new SetupLinkRecipientError('Course not found');
  let email: string;
  let role: SetupRole;
  if ('operatorId' in recipient) {
    if (course.operatorId !== recipient.operatorId) throw new SetupLinkRecipientError('That person is not this course’s owner');
    const op = await db.courseOperator.findUnique({ where: { id: recipient.operatorId }, select: { email: true } });
    if (!op) throw new SetupLinkRecipientError('Owner not found');
    email = op.email; role = 'owner';
  } else {
    const st = await db.courseStaff.findUnique({ where: { id: recipient.staffId }, select: { courseId: true, email: true, active: true, removedAt: true, disabledAt: true } });
    if (!st || st.courseId !== courseId || !st.active || st.removedAt || st.disabledAt) throw new SetupLinkRecipientError('That person is not on this course’s team');
    email = st.email; role = 'manager';
  }
  const token = newSetupToken();
  const who = 'operatorId' in recipient ? { operatorId: recipient.operatorId } : { staffId: recipient.staffId };
  const write = async (tx: SetupDb) => {
    if (opts.revokeEarlier !== false) await tx.setupLink.updateMany({ where: { courseId, ...who, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
    return tx.setupLink.create({ data: {
      courseId, ...who, email, role, tokenHash: hashToken(token), sentAt: now, sentBy: opts.sentBy ?? null,
      expiresAt: new Date(now.getTime() + SETUP_V2_LINK_DAYS * 86_400_000),
    } });
  };
  const link = opts.db ? await write(opts.db) : await prisma.$transaction(write);
  return { url: setupLinkUrl(token), linkId: link.id, email, role };
}

/**
 * After a new link's email went: every unused link to the same person for the same course made BEFORE it stops
 * working (created earlier, or at the same instant with a smaller id). A link made after it is never touched, so
 * an older press finishing late can't kill the newer link (review of PR 2): whatever order overlapping presses
 * finish in, the newest link that was actually sent is the one left working.
 */
export async function revokeEarlierSetupLinks(linkId: string, now = new Date(), db: SetupDb = prisma): Promise<number> {
  const l = await db.setupLink.findUnique({ where: { id: linkId }, select: { courseId: true, operatorId: true, staffId: true, createdAt: true } });
  if (!l) return 0;
  const who = l.operatorId ? { operatorId: l.operatorId } : { staffId: l.staffId ?? '' };
  const r = await db.setupLink.updateMany({
    where: { courseId: l.courseId, ...who, usedAt: null, revokedAt: null, OR: [{ createdAt: { lt: l.createdAt } }, { createdAt: l.createdAt, id: { lt: linkId } }] },
    data: { revokedAt: now },
  });
  return r.count;
}

/**
 * Admin's Send again and Email them a reminder: the database steps of one press (check, claim, mint; then revoke)
 * run inside this lock, one per course and recipient, so overlapping presses take turns. The email is sent
 * BETWEEN two locked steps, never inside one: the send writes its own SentMessage row on the global client.
 *
 * CONNECTIONS: the lock is a transaction holding one connection; `fn` must do ALL its database work on the `tx`
 * it is given. A statement on the global client inside `fn` needs a second connection, and with
 * ?connection_limit=1 (see src/lib/prisma.ts) that waits for the one the lock holds until the pool times out
 * (P2024). scripts/setup-link-onecon-db-test.ts runs the admin route on a one-connection client to pin this.
 */
export async function withSetupLinkLock<T>(courseId: string, recipient: SetupRecipient, fn: (tx: SetupDb) => Promise<T>): Promise<T> {
  const key = `setup-link:${courseId}:${'operatorId' in recipient ? `op:${recipient.operatorId}` : `st:${recipient.staffId}`}`;
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    return fn(tx);
  }, { maxWait: 15_000, timeout: 30_000 });
}

/** Staff: the same "first password" rule as /api/auth/reset-password (invited by email, no password set yet). */
export const staffChoosingFirstPassword = (s: { invitedAt: Date | null; passwordSetAt: Date | null }) => !!s.invitedAt && !s.passwordSetAt;

/** Has this person already got a password of their own (so a setup link would only reset it)? Owner: signed in
 *  before or used a setup link. Manager: anything but invited-and-not-yet-set (staffChoosingFirstPassword). */
export async function recipientHasPassword(courseId: string, recipient: SetupRecipient, db: SetupDb = prisma): Promise<boolean> {
  if ('operatorId' in recipient) {
    const op = await db.courseOperator.findUnique({ where: { id: recipient.operatorId }, select: { lastLoginAt: true } });
    if (op?.lastLoginAt) return true;
    return (await db.setupLink.count({ where: { operatorId: recipient.operatorId, usedAt: { not: null } } })) > 0;
  }
  const st = await db.courseStaff.findUnique({ where: { id: recipient.staffId }, select: { invitedAt: true, passwordSetAt: true } });
  return !!st && !staffChoosingFirstPassword(st);
}

/** A password set anywhere else (reset link, Settings): the person's unused setup links stop working. Call it in
 *  the same transaction as the password write. */
export async function revokeLinksOnPasswordChange(tx: Pick<typeof prisma, 'setupLink'>, who: { operatorId: string } | { staffId: string }, now = new Date()): Promise<number> {
  const r = await tx.setupLink.updateMany({ where: { ...who, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
  return r.count;
}

/** Revoke every unused link of a course (admin's Revoke), or of one staff member (Team's disable and remove). */
export async function revokeSetupLinks(where: { courseId: string } | { staffId: string } | { id: string; courseId: string }, now = new Date(), db: SetupDb = prisma): Promise<number> {
  const r = await db.setupLink.updateMany({ where: { ...where, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
  return r.count;
}

// ---------- Redeeming (the recipient) ----------

const failKey = (req: Request) => `setup-link:fail:${clientIp(req).slice(0, 64)}`;

/** Is this address over its failure limit? Read only: checking never counts as a try. */
async function addressBlocked(req: Request): Promise<boolean> {
  try {
    const rows = await prisma.$queryRaw<{ count: number }[]>`
      SELECT "count" FROM "RateLimit" WHERE "key" = ${failKey(req)}
        AND "windowStart" >= now() - make_interval(secs => ${SETUP_LINK_FAIL_WINDOW_S})`;
    return Number(rows[0]?.count ?? 0) >= SETUP_LINK_FAILS_PER_IP;
  } catch { return false; /* fails open, like every sign-in limiter */ }
}

/** `wrongCode`: the link works but the code typed doesn't. `needCode`: the link works but no code was verified for
 *  it in this browser lately. Both are said only to a working link. */
export type LinkFailure = { ok: false; status: 400 | 429 | 502; error: string; wrongCode?: true; needCode?: true };
type CodeState = { codeHash: string | null; codeExpiresAt: Date | null; codeAttempts: number; codeVerifiedAt: Date | null; codeProofHash: string | null };
type Door = 'open' | 'use' | 'code send' | 'code check';
type Checked = { ok: true; link: LinkRow & CodeState & { id: string; role: string; openedAt: Date | null }; facts: RecipientFacts } | LinkFailure;

async function refuse(req: Request, door: Door, link: { email: string; operatorId: string | null; staffId: string | null } | null, why: string): Promise<LinkFailure> {
  await rateLimit(failKey(req), SETUP_LINK_FAILS_PER_IP, SETUP_LINK_FAIL_WINDOW_S);
  await linkRefusalEvent(req, { surface: 'course', email: link?.email ?? null, accountId: link?.operatorId ?? link?.staffId ?? null, detail: `setup link ${door}, ${why}` });
  return { ok: false, status: 400, error: SETUP_LINK_FAILED };
}

/** The same reads for every token, valid or not, so the answer's timing doesn't separate them. */
async function check(req: Request, token: unknown, door: Door, now: Date): Promise<Checked> {
  if (await addressBlocked(req)) {
    await securityEvent(req, { kind: 'rate_limited', surface: 'course', detail: 'setup link' });
    return { ok: false, status: 429, error: SETUP_LINK_RATE_LIMITED };
  }
  // A malformed token is looked up too (as the hash of '', which no row has), so it takes the same reads.
  const link = await prisma.setupLink.findUnique({ where: { tokenHash: hashToken(looksLikeSetupToken(token) ? token : '') } });
  const [course, operator, staff] = await Promise.all([
    prisma.course.findUnique({ where: { id: link?.courseId ?? '' }, select: { id: true, operatorId: true, archivedAt: true } }),
    prisma.courseOperator.findUnique({ where: { id: link?.operatorId ?? '' }, select: { id: true, email: true } }),
    prisma.courseStaff.findUnique({ where: { id: link?.staffId ?? '' }, select: { id: true, courseId: true, email: true, active: true, removedAt: true, disabledAt: true } }),
  ]);
  const facts: RecipientFacts = { course, operator, staff };
  const why = linkRefusal(link, facts, now);
  if (why || !link) return refuse(req, door, link, why ?? 'missing');
  return { ok: true, link, facts };
}

/**
 * Opening the link (/setup?t=…): checks it and stamps openedAt the first time. It does not spend it. The
 * answer names who it is for, so the frame can say whose password is being set; only a working link gets it.
 */
export async function redeemSetupLink(req: Request, token: unknown, now = new Date()): Promise<{ ok: true; courseId: string; email: string; maskedEmail: string; codeVerified: boolean; role: SetupRole; recipient: SetupRecipient } | LinkFailure> {
  const c = await check(req, token, 'open', now);
  if (!c.ok) return c;
  const { link } = c;
  if (!link.openedAt) await prisma.setupLink.updateMany({ where: { id: link.id, openedAt: null }, data: { openedAt: now } });
  const role: SetupRole = link.operatorId ? 'owner' : 'manager';
  await securityEvent(req, { kind: 'setup_link_opened', surface: 'course', email: link.email, accountId: link.operatorId ?? link.staffId, detail: `${role}, setup link` });
  const recipient: SetupRecipient = link.operatorId ? { operatorId: link.operatorId } : { staffId: link.staffId! };
  return { ok: true, courseId: link.courseId, email: link.email, maskedEmail: maskEmail(link.email), codeVerified: codeVerifiedHere(req, link, now), role, recipient };
}

// ---------- The emailed code (SETUP-LINK-CODE) ----------

/** Was a right code typed for this link, in this browser (its proof cookie), inside the window? */
function codeVerifiedHere(req: Request, link: CodeState, now: Date): boolean {
  if (!link.codeVerifiedAt || now.getTime() - link.codeVerifiedAt.getTime() >= SETUP_CODE_VERIFIED_MS) return false;
  return tokenMatches(readSetupProof(req), link.codeProofHash);
}

const eventFor = (link: { email: string; operatorId: string | null; staffId: string | null }) => ({ surface: 'course' as const, email: link.email, accountId: link.operatorId ?? link.staffId });

/**
 * "Send me a code": a fresh 6-digit code to the link's own address (never one from the request), replacing any
 * earlier code. Capped per address and per link; both caps fail closed. Only a pressed button calls this, never a
 * page load. The code is stored (as its HMAC) before the email goes and taken back if the send fails.
 */
export async function sendSetupLinkCode(req: Request, token: unknown, now = new Date()): Promise<{ ok: true } | LinkFailure> {
  const c = await check(req, token, 'code send', now);
  if (!c.ok) return c;
  const { link } = c;
  const ip = clientIp(req).slice(0, 64);
  const tooMany = async (): Promise<LinkFailure> => {
    await securityEvent(req, { kind: 'rate_limited', ...eventFor(link), detail: 'setup link code, send' });
    return { ok: false, status: 429, error: SETUP_CODE_TOO_MANY };
  };
  if (!(await rateLimit(`setup-code:send:ip:${ip}`, SETUP_CODES_PER_IP_HOUR, 3600)) || !(await rateLimit(`setup-code:send:link:${link.id}`, SETUP_CODES_PER_LINK_HOUR, 3600))) return tooMany();
  // The link's whole life (it lasts 7 days): fails closed like the two above. Waiting doesn't help here, so once the
  // link really is over it (read back from the counter: a broken counter refuses the send but revokes nothing) the
  // link is revoked and the answer is the link's one answer, "ask GreenReserve to send you a new one".
  const lifeKey = `setup-code:send:life:${link.id}`;
  if (!(await rateLimit(lifeKey, SETUP_CODES_PER_LINK_LIFE, SETUP_CODE_LIFE_WINDOW_S))) {
    let over = false;
    try {
      const rows = await prisma.$queryRaw<{ count: number }[]>`SELECT "count" FROM "RateLimit" WHERE "key" = ${lifeKey}`;
      over = Number(rows[0]?.count ?? 0) > SETUP_CODES_PER_LINK_LIFE;
    } catch { /* the counter is unreachable: refuse this send, revoke nothing */ }
    if (!over) return tooMany();
    const revoked = await prisma.setupLink.updateMany({ where: { id: link.id, usedAt: null, revokedAt: null }, data: { revokedAt: now, codeHash: null, codeExpiresAt: null, codeProofHash: null } });
    if (revoked.count) await securityEvent(req, { kind: 'locked_out', ...eventFor(link), detail: `setup link revoked after ${SETUP_CODES_PER_LINK_LIFE} codes sent` });
    return refuse(req, 'code send', link, 'over its lifetime of codes, revoked');
  }
  const code = newSetupCode();
  const codeHash = hashSetupCode(link.id, code);
  const stored = await prisma.setupLink.updateMany({
    where: { id: link.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
    data: { codeHash, codeExpiresAt: new Date(now.getTime() + SETUP_CODE_TTL_MS), codeAttempts: 0, codeSentAt: now },
  });
  if (stored.count !== 1) return refuse(req, 'code send', link, 'used or revoked at the same moment');
  try {
    await sendSetupLinkCodeEmail({ email: link.email, code, courseId: link.courseId });
  } catch (err) {
    console.error(JSON.stringify({ ev: 'setup_code.send_fail', error: err instanceof Error ? err.message : String(err) }));
    // The code that never arrived is ended (only if it is still the live one: a newer send keeps its own).
    await prisma.setupLink.updateMany({ where: { id: link.id, codeHash }, data: { codeHash: null, codeExpiresAt: null } });
    await securityEvent(req, { kind: 'setup_code_send_failed', ...eventFor(link), detail: `${link.operatorId ? 'owner' : 'manager'}, setup link` });
    return { ok: false, status: 502, error: SETUP_CODE_SEND_FAILED };
  }
  await securityEvent(req, { kind: 'setup_code_sent', ...eventFor(link), detail: `${link.operatorId ? 'owner' : 'manager'}, setup link` });
  return { ok: true };
}

/**
 * The code typed back. A try is claimed BEFORE the guess is compared (one conditional update, as the member log-in
 * code), so parallel guesses never compare more than SETUP_CODE_MAX_TRIES times; the try that reaches the cap ends
 * the code. A right code is used up at once and answers with the proof for this browser's cookie. Every other
 * outcome is the same answer (SETUP_CODE_WRONG); why goes to the security log only.
 */
export async function verifySetupLinkCode(req: Request, token: unknown, codeRaw: unknown, now = new Date()): Promise<{ ok: true; proof: string } | LinkFailure> {
  const c = await check(req, token, 'code check', now);
  if (!c.ok) return c;
  const { link } = c;
  if (!(await rateLimit(`setup-code:try:ip:${clientIp(req).slice(0, 64)}`, SETUP_CODE_TRIES_PER_IP, SETUP_CODE_TRIES_WINDOW_S))) {
    await securityEvent(req, { kind: 'rate_limited', ...eventFor(link), detail: 'setup link code, tries' });
    return { ok: false, status: 429, error: SETUP_LINK_RATE_LIMITED };
  }
  const wrong = async (why: string): Promise<LinkFailure> => {
    await securityEvent(req, { kind: 'second_factor_failed', ...eventFor(link), detail: `setup link code, ${why}` });
    return { ok: false, status: 400, error: SETUP_CODE_WRONG, wrongCode: true };
  };
  const code = typeof codeRaw === 'string' ? codeRaw.replace(/\D/g, '') : '';
  if (!link.codeHash || !link.codeExpiresAt) return wrong('no live code');
  if (link.codeExpiresAt.getTime() <= now.getTime()) return wrong('expired');
  if (link.codeAttempts >= SETUP_CODE_MAX_TRIES) return wrong('out of tries');
  const live = { id: link.id, codeHash: link.codeHash, usedAt: null, revokedAt: null };
  const claimed = await prisma.setupLink.updateMany({ where: { ...live, codeAttempts: { lt: SETUP_CODE_MAX_TRIES } }, data: { codeAttempts: { increment: 1 } } });
  if (claimed.count !== 1) return wrong('replaced or out of tries at the same moment');
  if (!setupCodeMatches(link.id, code, link.codeHash)) {
    const ended = await prisma.setupLink.updateMany({ where: { ...live, codeAttempts: { gte: SETUP_CODE_MAX_TRIES } }, data: { codeHash: null, codeExpiresAt: null } });
    // Wrong codes over the link's whole life: at SETUP_CODE_WRONG_PER_LINK_LIFE the link itself is revoked, and
    // GreenReserve sends a new one. This try still gets the wrong-code answer; the next gets the link's one answer.
    // (A broken counter revokes nothing: the five tries per code still hold.)
    const total = await rateLimitCount(`setup-code:wrong:life:${link.id}`, SETUP_CODE_WRONG_PER_LINK_LIFE, SETUP_CODE_LIFE_WINDOW_S);
    if (total.used >= SETUP_CODE_WRONG_PER_LINK_LIFE) {
      const revoked = await prisma.setupLink.updateMany({ where: { id: link.id, usedAt: null, revokedAt: null }, data: { revokedAt: now, codeHash: null, codeExpiresAt: null, codeProofHash: null } });
      if (revoked.count) await securityEvent(req, { kind: 'locked_out', ...eventFor(link), detail: `setup link revoked after ${SETUP_CODE_WRONG_PER_LINK_LIFE} wrong codes` });
      return wrong('wrong, the link is revoked');
    }
    return wrong(ended.count ? 'wrong, the code is ended' : 'wrong');
  }
  const proof = newSetupProof();
  // Used once: the same statement that records the verification clears the code, and only one caller can win it.
  const used = await prisma.setupLink.updateMany({ where: live, data: { codeHash: null, codeExpiresAt: null, codeAttempts: 0, codeVerifiedAt: now, codeProofHash: hashToken(proof) } });
  if (used.count !== 1) return wrong('used at the same moment');
  await securityEvent(req, { kind: 'setup_code_verified', ...eventFor(link), detail: `${link.operatorId ? 'owner' : 'manager'}, setup link` });
  return { ok: true, proof };
}

class LinkRace extends Error {}

/** `firstPassword` false: they already had a password of their own, so this was a change and they are told by email
 *  (as reset-password tells them). */
export type UsedLink = { ok: true; courseId: string; role: SetupRole; signedIn: boolean; session: string | null; redirect: string; firstPassword: boolean };

/**
 * Using the link: sets the recipient's password, spends the link, and signs them in (see the header for when).
 * `session` is the gr_operator token to set with setDashboardSessionCookie; null when they sign in normally.
 *
 * NOTE for PR 3 (the owner route): when the link replaced a password they already had (firstPassword false), this
 * sends the "your password was changed" email ITSELF, with after(), as /api/auth/reset-password does. So its
 * caller must be a route handler (after() needs a request) and must NOT send that notice again.
 */
export async function useSetupLink(req: Request, token: unknown, newPassword: unknown, now = new Date()): Promise<UsedLink | LinkFailure> {
  if (typeof newPassword !== 'string' || !newPassword) return { ok: false, status: 400, error: 'Missing fields' };
  const weak = validatePasswordStrength(newPassword);
  if (weak) return { ok: false, status: 400, error: weak };
  const c = await check(req, token, 'use', now);
  if (!c.ok) return c;
  const { link } = c;
  // SETUP-LINK-CODE: no password without a code verified for this link, in this browser, lately. Said only to a
  // working link; it does not count against the address (the person is mid-way, not guessing links).
  if (!codeVerifiedHere(req, link, now)) {
    await linkRefusalEvent(req, { ...eventFor(link), detail: 'setup link use, no verified code' });
    return { ok: false, status: 400, error: SETUP_CODE_NEEDED, needCode: true };
  }
  // The claim below re-checks the same verification in its own statement, so one that is replaced or runs out
  // between this read and the write loses.
  const verified = { codeProofHash: link.codeProofHash, codeVerifiedAt: { gt: new Date(now.getTime() - SETUP_CODE_VERIFIED_MS) } };
  const hashed = await bcrypt.hash(newPassword, 12);

  if (link.operatorId) {
    const op = await prisma.courseOperator.findUniqueOrThrow({ where: { id: link.operatorId } });
    // As reset-password's setup mode: only a first setup, and never past a phone second factor.
    const signIn = !op.lastLoginAt && !(op.twoFactorMethod === 'sms' && op.phone);
    const firstPassword = !op.lastLoginAt && (await prisma.setupLink.count({ where: { operatorId: op.id, usedAt: { not: null }, id: { not: link.id } } })) === 0;
    try {
      await prisma.$transaction(async tx => {
        const claim = await tx.setupLink.updateMany({ where: { id: link.id, usedAt: null, revokedAt: null, expiresAt: { gt: now }, ...verified }, data: { usedAt: now, openedAt: link.openedAt ?? now, codeProofHash: null } });
        if (claim.count !== 1) throw new LinkRace();
        await tx.courseOperator.update({ where: { id: op.id }, data: {
          // SD-5: a new password signs every existing session out. Any older reset or setup link dies with it.
          password: hashed, resetToken: null, resetTokenExpiry: null, sessionVersion: { increment: 1 },
          emailVerified: true, verificationToken: null, onboardingStep: Math.max(op.onboardingStep, 1),
          ...(signIn ? { lastLoginAt: now, failedLoginAttempts: 0, lockoutUntil: null } : {}),
        } });
      });
    } catch (e) {
      if (e instanceof LinkRace) return refuse(req, 'use', link, 'used by another submit at the same moment');
      throw e;
    }
    await securityEvent(req, { kind: 'password_changed', surface: 'course', email: op.email, accountId: op.id, detail: 'owner, onboarding setup link' });
    // As reset-password: choosing a first password is not a "your password was changed" moment; replacing one is.
    if (!firstPassword) passwordChangedNotice(op.name, op.email);
    if (!signIn) return { ok: true, courseId: link.courseId, role: 'owner', signedIn: false, session: null, redirect: '/dashboard/login', firstPassword };
    await securityEvent(req, { kind: 'signin_ok', surface: 'course', email: op.email, accountId: op.id, detail: 'owner, onboarding setup link' });
    const session = await signToken({ operatorId: op.id, email: op.email, sv: op.sessionVersion + 1 });
    return { ok: true, courseId: link.courseId, role: 'owner', signedIn: true, session, redirect: '/dashboard/setup', firstPassword };
  }

  const st = c.facts.staff!;
  const staffRow = await prisma.courseStaff.findUniqueOrThrow({ where: { id: st.id }, select: { name: true, invitedAt: true, passwordSetAt: true } });
  const firstPassword = staffChoosingFirstPassword(staffRow);
  let sv = 0;
  try {
    await prisma.$transaction(async tx => {
      const claim = await tx.setupLink.updateMany({ where: { id: link.id, usedAt: null, revokedAt: null, expiresAt: { gt: now }, ...verified }, data: { usedAt: now, openedAt: link.openedAt ?? now, codeProofHash: null } });
      if (claim.count !== 1) throw new LinkRace();
      // As reset-password does for staff: the lockout cleared, Invited ends (passwordSetAt), every other session signed out.
      const upd = await tx.courseStaff.updateMany({ where: { id: st.id, courseId: link.courseId, active: true, removedAt: null, disabledAt: null }, data: {
        password: hashed, failedLoginAttempts: 0, lockoutUntil: null, passwordSetAt: now, sessionVersion: { increment: 1 },
      } });
      if (upd.count !== 1) throw new LinkRace();
      sv = (await tx.courseStaff.findUniqueOrThrow({ where: { id: st.id }, select: { sessionVersion: true } })).sessionVersion;
    });
  } catch (e) {
    if (e instanceof LinkRace) return refuse(req, 'use', link, 'used by another submit, or the person was turned off, at the same moment');
    throw e;
  }
  await securityEvent(req, { kind: 'password_changed', surface: 'course', email: st.email, accountId: st.id, detail: 'manager, onboarding setup link' });
  if (!firstPassword) passwordChangedNotice(staffRow.name, st.email);
  await securityEvent(req, { kind: 'signin_ok', surface: 'course', email: st.email, accountId: st.id, detail: 'manager, onboarding setup link' });
  const session = await signStaffToken({ staffId: st.id, courseId: st.courseId, email: st.email, sv });
  return { ok: true, courseId: link.courseId, role: 'manager', signedIn: true, session, redirect: '/dashboard/setup', firstPassword };
}

/** Exactly as /api/auth/reset-password sends it: after the response (after()), a failure logged. */
function passwordChangedNotice(name: string, email: string) {
  after(sendPasswordChangedNotification({ operatorName: name, operatorEmail: email })
    .catch(err => console.error('Password-changed notification failed:', err)));
}

/** The dashboard session cookie, with exactly the options /api/auth/login sets it with. */
export function setDashboardSessionCookie(res: NextResponse, session: string): void {
  res.cookies.set('gr_operator', session, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 60 * 60 * 24 * 7, path: '/' });
}

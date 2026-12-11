// OUTREACH-LOCK (Cam 2026-12-02, lanes/build.md "Outreach page": "make sure that it can't contact courses until I
// give it permission"). Contact with courses is OFF by default: no row, or allowed false, is off. While off,
// sendOutreachEmail() (lib/email.ts) refuses before anything reaches Resend, so every caller — the Outreach page, the
// assistant, a script — is stopped on the server, not by a hidden button. Only the owner turns it on, by typing ALLOW;
// each change writes its AdminAuditLog row in the same transaction, so the switch never moves without a record.
//
// Scope (Build 2026-12-11, conservative, listed for Cam): the lock covers cold outreach, i.e. a course that has not
// asked to hear from us. A course that talked to us on a call already gets its call confirmation and its after-call
// follow-up from the Inquiries page (lib/course-path-server.ts sendPathEmail refuses a lead that has not talked);
// those keep working whatever the lock says.
import { prisma } from '@/lib/prisma';
import { redact } from '@/lib/admin-audit';

export const OUTREACH_LOCK_ID = 'outreach';
/** Typed exactly to turn contact on (the mockup's ALLOW box). */
export const OUTREACH_ALLOW_WORD = 'ALLOW';

export type OutreachLockState = { allowed: boolean; changedAt: string | null; changedBy: string };

export class OutreachLockedError extends Error {
  constructor() {
    super('Contact with courses is off. Only the owner can turn it on, on the Outreach page.');
    this.name = 'OutreachLockedError';
  }
}

export async function outreachLockState(): Promise<OutreachLockState> {
  const row = await prisma.outreachContactLock.findUnique({ where: { id: OUTREACH_LOCK_ID } });
  return { allowed: row?.allowed === true, changedAt: row?.changedAt ? row.changedAt.toISOString() : null, changedBy: row?.changedBy ?? '' };
}

/** True only when the owner has turned contact on. Any read failure is treated as off by the caller (it throws). */
export async function outreachContactAllowed(): Promise<boolean> {
  return (await outreachLockState()).allowed;
}

/** Throws OutreachLockedError unless contact is on. Called first thing by every path that writes to a course in outreach. */
export async function assertOutreachContactAllowed(): Promise<void> {
  if (!(await outreachContactAllowed())) throw new OutreachLockedError();
}

export type LockInput = { allowed?: unknown; confirm?: unknown };

/** Checks the body of a change. Turning it on needs the word ALLOW typed exactly; turning it off needs nothing. */
export function validateLockChange(body: LockInput | null): { allowed: boolean } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.allowed !== 'boolean') {
    return { error: 'Send { allowed: true | false }.' };
  }
  if (body.allowed && body.confirm !== OUTREACH_ALLOW_WORD) {
    return { error: `Type ${OUTREACH_ALLOW_WORD} to let outreach contact courses.` };
  }
  return { allowed: body.allowed };
}

/** Sets the lock and writes the audit row in one transaction. Same state again = no change, no audit row. */
export async function setOutreachContact(admin: { adminId: string; name: string }, allowed: boolean): Promise<{ state: OutreachLockState; changed: boolean }> {
  return prisma.$transaction(async tx => {
    const before = await tx.outreachContactLock.findUnique({ where: { id: OUTREACH_LOCK_ID } });
    const was = before?.allowed === true;
    if (was === allowed && before) {
      return { state: { allowed, changedAt: before.changedAt ? before.changedAt.toISOString() : null, changedBy: before.changedBy }, changed: false };
    }
    const now = new Date();
    const row = await tx.outreachContactLock.upsert({
      where: { id: OUTREACH_LOCK_ID },
      create: { id: OUTREACH_LOCK_ID, allowed, changedAt: now, changedBy: admin.name || '' },
      update: { allowed, changedAt: now, changedBy: admin.name || '' },
    });
    await tx.adminAuditLog.create({
      data: {
        adminId: admin.adminId,
        actorName: admin.name || '',
        action: 'outreach_contact',
        targetType: 'outreach_contact_lock',
        targetId: OUTREACH_LOCK_ID,
        before: redact({ allowed: was }) as object,
        after: redact({ allowed }) as object,
        detail: allowed ? 'Contact with courses turned on' : 'Contact with courses turned off',
      },
    });
    return { state: { allowed: row.allowed, changedAt: row.changedAt ? row.changedAt.toISOString() : null, changedBy: row.changedBy }, changed: true };
  });
}

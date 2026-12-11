// OUTREACH-LOCK (Cam 2026-12-02, lanes/build.md "Outreach page": "make sure that it can't contact courses until I
// give it permission"). Contact with courses is OFF by default: no row, or allowed false, is off. While off,
// sendOutreachEmail() (lib/email.ts) refuses before anything reaches Resend, so every caller — the Outreach page, the
// assistant, a script — is stopped on the server, not by a hidden button. Only the owner turns it on, by typing ALLOW;
// each change writes its AdminAuditLog row in the same transaction, so the switch never moves without a record.
//
// Scope (Build 2026-12-11, conservative, listed for Cam): the lock covers every email to a course that has not engaged
// with us (courseEngaged below): sendOutreachEmail always, and the Inquiries page's emails (lib/course-path-server.ts:
// the call-booked email and Write to them / the after-call follow-up) whenever the course has not engaged. A course
// that came to us by itself (the inquiry form or a Cal.com booking), talked to us on a call, or replied keeps getting
// those emails whatever the lock says. Moving a course along by hand (Talking, Said yes) is not engagement, so the
// setup link (api/admin/course-setup create_and_send and Send again) obeys the lock too. A lead added by hand can
// only carry a source we enter (outreach-server SOURCES_FOR_ADD), never one that means it came to us.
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

/** Where an inquiry came from when the course reached us by itself (lib/inquiry-status INQUIRY_SOURCES; null = the
 *  inquiry form before sources were recorded). Every other source is a course we added. */
export const CAME_TO_US_SOURCES = ['Inbound form', 'Demo booking'] as const;

/** True when the course has engaged with us: it came to us by itself, talked to us on a call, or replied. */
export async function courseEngaged(inquiryId: string): Promise<boolean> {
  const inq = await prisma.courseInquiry.findUnique({ where: { id: inquiryId }, select: { source: true } });
  if (!inq) return false;
  if (inq.source == null || (CAME_TO_US_SOURCES as readonly string[]).includes(inq.source)) return true;
  const [talked, replied] = await Promise.all([
    prisma.call.count({ where: { inquiryId, kind: 'discovery', outcome: 'talked' } }),
    prisma.outreachTouch.count({ where: { inquiryId, direction: 'in' } }),
  ]);
  return talked > 0 || replied > 0;
}

/** Throws OutreachLockedError when the course has not engaged with us and contact is off. */
export async function assertMayEmailCourse(inquiryId: string): Promise<void> {
  if (await courseEngaged(inquiryId)) return;
  await assertOutreachContactAllowed();
}

/** A course made from inquiries (CourseInquiry.builtCourseId): emailed while contact is off only if one of those
 *  inquiries engaged. A course with no inquiry behind it was never in outreach. */
export async function assertMayEmailBuiltCourse(courseId: string): Promise<void> {
  const from = await prisma.courseInquiry.findMany({ where: { builtCourseId: courseId }, select: { id: true } });
  if (from.length === 0) return;
  for (const i of from) if (await courseEngaged(i.id)) return;
  await assertOutreachContactAllowed();
}

// @brain call-form-data
// The structured call form (Cam 2026-12-07, lib/call-form.ts): the database side. Read by /api/admin/course-path
// only; every function here is admin-only through that route (signed in, areaGate 'pipeline', manager and up).
//
//   saveCallForm   the autosave: what changed since the last save, merged into the call's form under its row lock
//                  (the same lock the notes autosave takes), so two saves, or a save and the log, each keep the other's.
//   logCallForm    logs the call in one go: the last of the form, then how it went through the ONE call log
//                  (lib/outreach-server logOutreachCall: Said yes hands over, a close closes), then, for a follow-up
//                  call, the next call on the calendar (lib/course-path-server scheduleCall).
//                  Then the summary is emailed to the admin inbox (Cam 2026-12-07: his ops agent drafts the
//                  follow-up from it); a failed send is recorded and shown, and never undoes the log.
//   callPrefill    what the inquiry's logged calls can pre-fill on its new course (lib/call-form setupPrefill).
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { parseCallAnswers } from './call-answers';
import { mergeNotes, logOutreachCall, type Fail } from './outreach-server';
import { scheduleCall } from './course-path-server';
import { CLOSED_STATUSES, fmtWhen, fmtDay } from './course-path';
import { applyFormPatch, validateForm, planOutcome, setupPrefill, formLines, FORM_RESULT_LABEL, NOT_FIT_REASONS, type CallForm, type SetupPrefill, type OutcomePlan, type FormOutcome } from './call-form';
import { townLabel } from './outreach';
import { sendCallLoggedEmail, CALL_LOGGED_KIND } from './email';
import { logSent } from './sent-messages';
import { ADMIN_EMAIL } from './contact';

const fail = (status: number, error: string, extra: Record<string, unknown> = {}): Fail => ({ ok: false, status, error, ...extra });
const NOT_HERE = 'That call is not on this course.';
type Row = { id: string; kind: string; inquiryId: string | null; outcome: string; answersJson: string; formJson: unknown };

/** Merge an autosave into the call. It never carries how the call went: that is written by logCallForm alone, once
 *  the log has succeeded (`outcome`), so a log that is refused leaves no outcome behind on the draft. */
export async function saveCallForm(inquiryId: string, body: Record<string, unknown>, outcome?: FormOutcome) {
  const callId = typeof body.callId === 'string' ? body.callId : '';
  if (!callId) return fail(400, 'Which call?');
  const notes = typeof body.notes === 'string' ? body.notes.slice(0, 8000) : undefined;
  const r = await prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<Row[]>`SELECT id, kind, "inquiryId", outcome, "answersJson", "formJson" FROM "Call" WHERE id = ${callId} FOR UPDATE`;
    const call = rows[0];
    if (!call || call.kind !== 'discovery' || call.inquiryId !== inquiryId) return fail(404, NOT_HERE);
    const patch = body.patch && typeof body.patch === 'object' && !Array.isArray(body.patch) ? { ...(body.patch as Record<string, unknown>) } : body.patch;
    if (patch && typeof patch === 'object') delete (patch as Record<string, unknown>).outcome;
    const merged = applyFormPatch(validateForm(call.formJson), patch);
    const form = typeof merged === 'string' || !outcome ? merged : applyFormPatch(merged, { outcome });
    if (typeof form === 'string') return fail(400, form);
    const answers = mergeNotes(parseCallAnswers(call.answersJson), body.agendaNotes);
    if (typeof answers === 'string') return fail(400, answers);
    await tx.call.update({ where: { id: call.id }, data: { formJson: form as unknown as Prisma.InputJsonValue, answersJson: JSON.stringify(answers), ...(notes !== undefined ? { notes } : {}) } });
    return null;
  });
  if (r) return r;
  return { ok: true as const, savedAt: new Date().toISOString() };
}

/**
 * Log the call from the form. Each result needs its next step (lib/call-form planOutcome): a follow-up call its
 * time, thinking it over a day to check back, not a fit a reason. Nothing is logged until all of it is good.
 */
export async function logCallForm(inquiryId: string, body: Record<string, unknown>, admin: { id: string; name: string }) {
  const callId = typeof body.callId === 'string' ? body.callId : '';
  const call = callId ? await prisma.call.findUnique({ where: { id: callId }, select: { id: true, kind: true, inquiryId: true, outcome: true, formJson: true, inquiry: { select: { status: true } } } }) : null;
  if (!call || call.kind !== 'discovery' || call.inquiryId !== inquiryId || !call.inquiry) return fail(404, NOT_HERE);
  if (call.outcome !== 'scheduled') return fail(409, 'This call is already logged.');
  if (CLOSED_STATUSES.includes(call.inquiry.status)) return fail(409, 'This course is closed — restore it first.');
  const plan = planOutcome(body);
  if ('error' in plan) return fail(400, plan.error);
  const patch = body.patch && typeof body.patch === 'object' && !Array.isArray(body.patch) ? body.patch as Record<string, unknown> : {};
  const dry = applyFormPatch(validateForm(call.formJson), { ...patch, outcome: plan.outcome });
  if (typeof dry === 'string') return fail(400, dry);
  // The form first (still a draft if the log is refused: nothing typed is lost), then the one call log.
  const saved = await saveCallForm(inquiryId, { callId, patch, agendaNotes: body.agendaNotes, notes: body.notes });
  if (!saved.ok) return saved;
  const logged = await logOutreachCall(callId, { ...plan.log, nextStep: body.nextStep, email: body.email, resultLabel: FORM_RESULT_LABEL[plan.result] }, admin.name);
  if (!logged.ok) return logged;
  // How it went, on the form, only now that the call log holds it. The call IS logged by this point: if this write
  // fails, nothing is undone or refused. The page then reads the call log's own word for the result (lib/call-form
  // loggedOutcome finds no form outcome), and the summary email and the audit row still go.
  try {
    const kept = await saveCallForm(inquiryId, { callId }, plan.outcome);
    if (!kept.ok) console.error('[call-form] outcome not kept on the form:', kept.error);
  } catch (err) {
    console.error('[call-form] outcome not kept on the form:', err instanceof Error ? err.message : String(err));
  }
  let next: { ok: boolean; error?: string; scheduledAt?: string } | null = null;
  if (plan.nextCallAt) {
    const b = await scheduleCall(inquiryId, { scheduledAt: plan.nextCallAt, durationMin: body.nextCallMin, direction: body.nextCallDirection }, admin.name);
    next = b.ok ? { ok: true, scheduledAt: plan.nextCallAt } : { ok: false, error: b.error };
  }
  // The summary to the admin inbox, only now that the log is saved. Awaited (never fire-and-forget); a send that
  // fails never blocks or undoes the log: it is recorded (SentMessage) and the page says so.
  const summary = await emailCallSummary(inquiryId, callId, plan, admin.name);
  return { ok: true as const, result: plan.result, handoff: logged.handoff, next, summary };
}

/** Email the logged call's summary to the admin inbox (lib/email sendCallLoggedEmail: that address only). */
async function emailCallSummary(inquiryId: string, callId: string, plan: OutcomePlan, adminName: string): Promise<{ sent: boolean; error?: string }> {
  const started = new Date();
  try {
    const [call, inq] = await Promise.all([
      prisma.call.findUniqueOrThrow({ where: { id: callId }, select: { scheduledAt: true, nextStep: true, notes: true, answersJson: true, formJson: true, attendeeName: true, attendeeEmail: true } }),
      prisma.courseInquiry.findUniqueOrThrow({ where: { id: inquiryId }, select: { courseName: true, city: true, state: true, contactName: true, contactTitle: true, email: true, phone: true } }),
    ]);
    const answers = parseCallAnswers(call.answersJson);
    const notes = Object.fromEntries(Object.entries(answers.items).map(([k, v]) => [k, v.note]));
    const reasonLabel = plan.outcome.reason ? NOT_FIT_REASONS.find(([k]) => k === plan.outcome.reason)?.[1] ?? plan.outcome.reason : null;
    const nextDate = plan.nextCallAt ? `Next call ${fmtWhen(plan.nextCallAt)}`
      : plan.result === 'thinking' && plan.log.followUpAt ? `Check back ${fmtDay(plan.log.followUpAt)}`
      : plan.log.recheckAt ? `Recheck ${fmtDay(plan.log.recheckAt)}`
      : plan.result === 'no_answer' && plan.log.followUpAt ? `Try again ${fmtDay(plan.log.followUpAt)}` : null;
    await sendCallLoggedEmail({
      inquiryId, courseName: inq.courseName || 'Unnamed course', town: townLabel(inq.city, inq.state), loggedBy: adminName,
      who: { name: call.attendeeName || inq.contactName, role: inq.contactTitle, email: call.attendeeEmail || inq.email, phone: inq.phone },
      when: fmtWhen(call.scheduledAt), result: FORM_RESULT_LABEL[plan.result],
      reason: reasonLabel ? [reasonLabel, plan.outcome.reasonNote].filter(Boolean).join(' — ') : null,
      nextStep: call.nextStep, nextDate, topics: formLines(validateForm(call.formJson), notes, true), otherNotes: call.notes,
    });
    return { sent: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : 'unknown error';
    // getResend() records a send Resend refused. Anything that failed before it got that far (the call could not be
    // read back, mail is not set up) is recorded here, so the page always shows that the summary did not go.
    try {
      if (!(await prisma.sentMessage.count({ where: { inquiryId, kind: CALL_LOGGED_KIND, createdAt: { gte: started } } }))) {
        await logSent({ kind: CALL_LOGGED_KIND, inquiryId, channel: 'email', to: ADMIN_EMAIL, status: 'failed', error });
      }
    } catch { /* the log stands either way */ }
    return { sent: false, error };
  }
}

/** The forms of an inquiry's talked calls, newest first. */
async function talkedForms(inquiryId: string, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<CallForm[]> {
  const calls = await db.call.findMany({ where: { inquiryId, kind: 'discovery', outcome: 'talked' }, orderBy: { scheduledAt: 'desc' }, take: 20, select: { formJson: true } });
  return calls.filter(c => c.formJson != null).map(c => validateForm(c.formJson));
}

/** What the inquiry's calls pre-fill on its NEW course (plain facts only; see lib/call-form SetupPrefill). */
export async function callPrefill(inquiryId: string, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<SetupPrefill> {
  return setupPrefill(await talkedForms(inquiryId, db));
}

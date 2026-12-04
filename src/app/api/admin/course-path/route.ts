// One page per course (Cam 2026-12-04, lib/course-path.ts): what the page reads and the writes that are its own.
//   GET ?inquiryId=   the course's page by its inquiry: brief, stage, calls with their agenda notes, the follow-up
//   GET ?courseId=    draft, notes, emails, timeline, the course made for it. (courseId: a course opened from
//                     Onboarding; one added by hand has no inquiry and answers with its setup only.)
//   GET ?list=open    the Inquiries list's first group: open inquiries with no course yet, by stage.
//   POST { action, inquiryId, … }
//     add_note       { body }                                       one dated note on the course's one notes list
//     said_yes       { email? }                                     they said yes (a course in outreach is handed over)
//     schedule_call  { scheduledAt, durationMin?, direction?, phone?, emailContact? }   book a call from the page
//     send_email     { subject, body, callId? }                     the after-call follow-up (or a plain message)
// Everything else the page does goes to the routes that already own it: course facts (PATCH /api/admin/outreach/[id]),
// call notes and the call log (/api/admin/outreach/calls/[id]), create_and_send, resend, remind and revoke
// (/api/admin/course-setup), Set live (PATCH /api/admin/course-detail).
// Pipeline area; GET viewer+ (contact details, notes and email words support+), POST manager+, each audited.
import { NextRequest, NextResponse } from 'next/server';
import { resolveAdminSession, areaGate } from '@/lib/admin-session';
import { coursePath, openInquiries, addPipelineNote, markSaidYes, scheduleCall, sendPathEmail } from '@/lib/course-path-server';
import { auditAdmin } from '@/lib/admin-audit';
import { signedOut, outreachRole, viewerOf, failRes, readJson } from '../outreach/gate';

export async function GET(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return signedOut();
  const noArea = areaGate(session, 'pipeline');
  if (noArea) return noArea;
  const denied = outreachRole(session, false);
  if (denied) return denied;
  const viewer = viewerOf(session);
  const q = req.nextUrl.searchParams;
  if (q.get('list') === 'open') return NextResponse.json({ rows: await openInquiries(viewer) });
  const inquiryId = q.get('inquiryId'), courseId = q.get('courseId');
  if (!inquiryId && !courseId) return NextResponse.json({ error: 'Which course?' }, { status: 400 });
  const path = await coursePath({ inquiryId, courseId }, viewer);
  if (!path) return NextResponse.json({ error: 'That course is not on the list any more.' }, { status: 404 });
  return NextResponse.json(path);
}

export async function POST(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return signedOut();
  const noArea = areaGate(session, 'pipeline');
  if (noArea) return noArea;
  const denied = outreachRole(session, true);
  if (denied) return denied;
  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: 'Send what to do.' }, { status: 400 });
  const action = String(body.action ?? '');
  const inquiryId = typeof body.inquiryId === 'string' ? body.inquiryId : '';
  if (!inquiryId) return NextResponse.json({ error: 'Which course?' }, { status: 400 });
  const admin = { id: session.adminId, name: session.name || 'Admin' };

  if (action === 'add_note') {
    const r = await addPipelineNote(inquiryId, body.body, admin);
    if (!r.ok) return failRes(r);
    await auditAdmin(session, { action: 'pipeline_note_add', targetType: 'inquiry', targetId: inquiryId });
    return NextResponse.json({ success: true, note: r.note });
  }
  if (action === 'said_yes') {
    const r = await markSaidYes(inquiryId, admin.name, body.email);
    if (!r.ok) return failRes(r);
    await auditAdmin(session, { action: 'pipeline_said_yes', targetType: 'inquiry', targetId: inquiryId });
    return NextResponse.json({ success: true });
  }
  if (action === 'schedule_call') {
    const r = await scheduleCall(inquiryId, body, admin.name);
    if (!r.ok) return failRes(r);
    await auditAdmin(session, { action: 'pipeline_call_book', targetType: 'inquiry', targetId: inquiryId, after: { callId: r.callId } });
    return NextResponse.json({ success: true, callId: r.callId, emailSent: r.emailSent, emailError: r.emailError });
  }
  if (action === 'send_email') {
    const r = await sendPathEmail(inquiryId, body, admin);
    if (!r.ok) return failRes(r);
    // The audit names the email, not its words (they are on the course's timeline).
    await auditAdmin(session, { action: 'pipeline_email_send', targetType: 'inquiry', targetId: inquiryId, after: { emailId: r.id, callId: typeof body.callId === 'string' ? body.callId : null } });
    return NextResponse.json({ success: true, sentTo: r.sentTo });
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}

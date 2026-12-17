import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireOwner, ownerGateError, stepUpRequired, freshStepUpRequired } from '@/lib/admin-session';
import { needReason, reasonOf, auditAdmin } from '@/lib/admin-audit';
import { previewCourseReset, resetTestCourse, deleteTestCourse } from '@/lib/data-reset';
import { fillTestCourse, hasSampleData } from '@/lib/sample-data';

// Filling ~80 days of a course takes a while.
export const maxDuration = 300;

// TEST-1: a course's test mark and the reset of a test course
// (src/lib/data-reset.ts). Owner only.
//   GET   ?courseId=      whether it is a test course, and what a reset would clear
//   PATCH { courseId, isTest }          mark or unmark it
//   POST  { courseId, confirm, reason } reset it — confirm is the course's name
//   PUT   { courseId }                  fill an empty test course with sample data (src/lib/sample-data.ts)
//   DELETE { courseId, confirm, reason } delete a test course for good (#772) — confirm is the course's name

export async function GET(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!requireOwner(session)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
  const courseId = req.nextUrl.searchParams.get('courseId') || '';
  const preview = courseId ? await previewCourseReset(courseId) : null;
  if (!preview) return NextResponse.json({ error: 'That course no longer exists — refresh the page.' }, { status: 404 });
  return NextResponse.json(preview, { headers: { 'Cache-Control': 'no-store' } });
}

export async function PATCH(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!requireOwner(session)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const courseId = typeof body?.courseId === 'string' ? body.courseId : '';
  if (!courseId || typeof body?.isTest !== 'boolean') return NextResponse.json({ error: 'Send the course and whether it is a test course.' }, { status: 400 });
  const prior = await prisma.course.findUnique({ where: { id: courseId }, select: { isTest: true } });
  if (!prior) return NextResponse.json({ error: 'That course no longer exists — refresh the page.' }, { status: 404 });
  // Sample data would land in every platform number the moment the test mark came off.
  if (!body.isTest && prior.isTest && await hasSampleData(courseId)) {
    return NextResponse.json({ error: 'This course has sample data on it. Reset its activity first, then unmark it.' }, { status: 409 });
  }
  // LAUNCH-BONUS (security review of #786): a course holding a launch bonus slot is a real signed course; making it a test
  // course would let it be deleted with its bonus record. Free the slot first (Golf courses → Who claimed).
  // The check and the mark run under the claim lock, so a one-year claim can't land between them.
  const held = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('launch_bonus_claim'))`;
    if (body.isTest && await tx.launchBonusClaim.findFirst({ where: { courseId, releasedAt: null }, select: { id: true } })) return true;
    await tx.course.update({ where: { id: courseId }, data: { isTest: body.isTest } });
    return false;
  });
  if (held) return NextResponse.json({ error: 'This course holds a launch bonus slot. Free the slot before marking it as a test course.' }, { status: 409 });
  await auditAdmin(session, { action: 'course_test_mark', targetType: 'course', targetId: courseId, courseId, before: { isTest: prior.isTest }, after: { isTest: body.isTest } });
  return NextResponse.json({ success: true, isTest: body.isTest });
}

export async function POST(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!requireOwner(session)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
  const su = stepUpRequired(session); if (su) return su;
  const body = await req.json().catch(() => ({}));
  const nr = needReason('course_reset', body); if (nr) return nr;
  const courseId = typeof body?.courseId === 'string' ? body.courseId : '';
  const course = courseId ? await prisma.course.findUnique({ where: { id: courseId }, select: { name: true } }) : null;
  if (!course) return NextResponse.json({ error: 'That course no longer exists — refresh the page.' }, { status: 404 });
  if (typeof body?.confirm !== 'string' || body.confirm.trim() !== course.name.trim()) return NextResponse.json({ error: `Type the course's name — ${course.name} — to confirm.` }, { status: 400 });
  const result = await resetTestCourse(courseId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  await auditAdmin(session, { action: 'course_reset', targetType: 'course', targetId: courseId, courseId, after: result.cleared, reason: reasonOf(body) });
  return NextResponse.json({ success: true, cleared: result.cleared });
}

// Cam 2026-10-28: sample bookings, members, shop sales and an outing on an EMPTY
// test course, so every page can be judged with data on it. Reset clears it.
export async function PUT(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!requireOwner(session)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const courseId = typeof body?.courseId === 'string' ? body.courseId : '';
  if (!courseId) return NextResponse.json({ error: 'Send the course to fill.' }, { status: 400 });
  const result = await fillTestCourse(courseId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  await auditAdmin(session, { action: 'course_sample_fill', targetType: 'course', targetId: courseId, courseId, after: result.made });
  return NextResponse.json({ success: true, made: result.made });
}

// TEST-DELETE (#772, Cam 2026-12-17): a test course deleted for good. Only isTest courses
// (deleteTestCourse refuses any other); a delete can't be undone, so it asks for a fresh
// second step each time, checked last so a refused delete doesn't spend it.
export async function DELETE(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!requireOwner(session)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const nr = needReason('course_delete', body); if (nr) return nr;
  const courseId = typeof body?.courseId === 'string' ? body.courseId : '';
  const course = courseId ? await prisma.course.findUnique({ where: { id: courseId }, select: { name: true, isTest: true } }) : null;
  if (!course) return NextResponse.json({ error: 'That course no longer exists — refresh the page.' }, { status: 404 });
  if (!course.isTest) return NextResponse.json({ error: 'Only a course marked as a test course can be deleted. A real course can be archived instead.' }, { status: 400 });
  if (typeof body?.confirm !== 'string' || body.confirm.trim() !== course.name.trim()) return NextResponse.json({ error: `Type the course's name — ${course.name} — to confirm.` }, { status: 400 });
  // Checked before the step-up so this refusal doesn't spend it; deleteTestCourse checks again.
  if (await prisma.launchBonusClaim.count({ where: { courseId } })) return NextResponse.json({ error: 'This course has a launch bonus record, so it can be archived but not deleted.' }, { status: 409 });
  const su = await freshStepUpRequired(session); if (su) return su;
  const result = await deleteTestCourse(courseId, body.confirm, session.name);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  await auditAdmin(session, { action: 'course_delete', targetType: 'course', targetId: courseId, courseId, before: { name: result.name, isTest: true }, after: { deleted: true, operatorDeleted: result.operatorDeleted, inquiryArchived: result.inquiryArchived }, reason: reasonOf(body) });
  return NextResponse.json({ success: true });
}

import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireRole, VIEWER_PLUS, SUPPORT_PLUS, MANAGER_PLUS, areaGate, type AdminSession } from '@/lib/admin-session';
import { withAudit, auditAdmin } from '@/lib/admin-audit';
import { setupV2Switch } from '@/lib/onboarding-switch';
import { setupFacts } from '@/lib/course-golive';
import { issueSetupLinkV2, revokeEarlierSetupLinks, revokeSetupLinks, withSetupLinkLock, recipientHasPassword, SetupLinkRecipientError, SETUP_V2_LINK_DAYS } from '@/lib/setup-link';
import { LEAD_STATUS } from '@/lib/inquiry-status';
import { sendSetupLinkEmail, sendSetupReminderEmail } from '@/lib/email';
import { emailSite } from '@/lib/email-layout';
import { slugFromName, uniqueCourseSlug, unusablePasswordHash } from '@/lib/course-create';

// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"), PR 2: the admin side of the setup
// link. Answers 404 to everything while SETUP_V2_ON is off (lib/onboarding-switch), so nothing changes until Cam
// flips it. No page reads it yet (the course page's Setup tab is PR 6).
//
// Gate: the Pipeline area, as /api/admin/onboarding and /api/admin/create-course. GET viewer+ (the recipient's
// email only for support+, Golf Courses' rule); POST manager+ (create-course's role). No answer ever carries a
// setup token or its hash: the link exists only in the email (lib/setup-link).
// NOTE for PR 6: the Setup tab lands on the course page (/admin/courses/[id]?tab=setup), which is the Courses
// area. This route gates on 'pipeline' only today; PR 6 must let a login with the 'courses' area in too.
//
// GET ?courseId=  the course's setup: progress (lib/setup-steps, built from real data by lib/course-golive's
//                 setupFacts), reminders, and each link with when it was sent, opened, used, expires or was revoked.
// POST { action }:
//   create_and_send  { inquiryId?, courseName, city, state, ownerName, ownerEmail } — with an inquiry, a field left
//                    out is taken from it. The inquiry must have said yes: SETUP_FROM_STATUSES (pending, in_review,
//                    details_requested, details_submitted). A lead (status 'lead', a course still in outreach) is
//                    refused unless its source is inbound (INBOUND_SOURCES: 'Inbound form', 'Demo booking').
//                    building, live, rejected and archived are refused. Makes the owner login and the course the way the inquiry build does
//                    (lib/course-create; a random password nobody is told, email unconfirmed until they set theirs),
//                    a CourseSetup row and a setup link, and emails it. Links the inquiry (builtCourseId) and moves
//                    it to building with a status event, as build_course does. A second press for the same owner
//                    email (a double click) finds what the first made and sends nothing.
//   resend           { courseId, staffId? } — a new link to the owner (or that manager); the old one stops working
//                    once the email has gone. Someone who already has a password of their own gets no link (it
//                    would only reset it): the email tells them to sign in instead (alreadySetUp: true).
//   remind           { courseId } — emails the owner the step they are on; at most once per 24 hours.
//   revoke           { courseId, linkId? } — that link, or every unused link of the course, stops working.

/** Inquiry statuses a course can be created from: it said yes (Said yes moves a lead to in_review) or wrote in. */
const SETUP_FROM_STATUSES = ['pending', 'in_review', 'details_requested', 'details_submitted'];
/** Sources that mean the course came to us, so even a lead row is not cold outreach. */
const INBOUND_SOURCES = ['Inbound form', 'Demo booking'];
const STAFF_HREF = (courseId: string) => `/admin/courses/${encodeURIComponent(courseId)}?tab=setup`;
const REMIND_EVERY_MS = 24 * 60 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

type Gate = { session: AdminSession } | { refusal: NextResponse };
async function gate(roles: string[]): Promise<Gate> {
  const session = await resolveAdminSession();
  if (!session) return { refusal: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const noArea = areaGate(session, 'pipeline');
  if (noArea) return { refusal: noArea };
  if (!requireRole(session, roles)) return { refusal: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { session };
}

function linkState(l: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date; openedAt: Date | null }, now: Date) {
  if (l.usedAt) return 'used';
  if (l.revokedAt) return 'revoked';
  if (l.expiresAt <= now) return 'expired';
  return l.openedAt ? 'opened' : 'sent';
}

export async function GET(req: NextRequest) {
  if (!setupV2Switch.isOn()) return notFound();
  const g = await gate(VIEWER_PLUS);
  if ('refusal' in g) return g.refusal;
  const seesContact = requireRole(g.session, SUPPORT_PLUS);
  const courseId = req.nextUrl.searchParams.get('courseId') || '';
  if (!courseId) return NextResponse.json({ error: 'Missing courseId' }, { status: 400 });
  const [facts, setup, links] = await Promise.all([
    setupFacts(courseId),
    prisma.courseSetup.findUnique({ where: { courseId }, select: { startedAt: true, reminderCount: true, lastReminderAt: true, hasMemberships: true, runsEvents: true } }),
    prisma.setupLink.findMany({ where: { courseId }, orderBy: { sentAt: 'desc' }, take: 20, select: { id: true, role: true, email: true, operatorId: true, staffId: true, sentAt: true, sentBy: true, openedAt: true, usedAt: true, expiresAt: true, revokedAt: true } }),
  ]);
  if (!facts?.progress || !setup) return notFound();
  const now = new Date();
  return NextResponse.json({
    courseId,
    live: facts.live,
    progress: facts.progress,
    // What the stamps would say if trusted alone vs what the course really has: the tab can say why a page isn't done.
    checks: { ratesReal: facts.ratesReal, cancelReal: facts.cancelReal },
    setup: {
      startedAt: setup.startedAt.toISOString(), reminderCount: setup.reminderCount,
      lastReminderAt: setup.lastReminderAt?.toISOString() ?? null, hasMemberships: setup.hasMemberships, runsEvents: setup.runsEvents,
    },
    links: links.map(l => ({
      id: l.id, role: l.role, email: seesContact ? l.email : null, staffId: l.staffId,
      sentAt: l.sentAt.toISOString(), sentBy: l.sentBy, openedAt: l.openedAt?.toISOString() ?? null, usedAt: l.usedAt?.toISOString() ?? null,
      expiresAt: l.expiresAt.toISOString(), revokedAt: l.revokedAt?.toISOString() ?? null, state: linkState(l, now),
    })),
  });
}

class Conflict extends Error { constructor(msg: string, public courseId?: string) { super(msg); } }

async function createAndSend(body: Record<string, unknown>, session: AdminSession): Promise<NextResponse> {
  const inquiryId = typeof body.inquiryId === 'string' && body.inquiryId ? body.inquiryId : null;
  const inquiry = inquiryId ? await prisma.courseInquiry.findUnique({ where: { id: inquiryId } }) : null;
  if (inquiryId && !inquiry) return notFound();
  if (inquiry && !inquiry.builtCourseId) {
    const inbound = inquiry.status === LEAD_STATUS && INBOUND_SOURCES.includes(inquiry.source ?? '');
    if (!SETUP_FROM_STATUSES.includes(inquiry.status) && !inbound) {
      return NextResponse.json({ error: inquiry.status === LEAD_STATUS ? 'This course is still in outreach. Mark it Said yes first.' : 'This inquiry can’t be set up from where it is now.' }, { status: 409 });
    }
  }
  const courseName = clean(body.courseName, 120) || clean(inquiry?.courseName, 120);
  const city = clean(body.city, 80) || clean(inquiry?.city, 80);
  const state = clean(body.state, 40) || clean(inquiry?.state, 40);
  const ownerName = clean(body.ownerName, 120) || clean(inquiry?.contactName, 120);
  const ownerEmail = (clean(body.ownerEmail, 200) || clean(inquiry?.email, 200)).toLowerCase();
  if (!courseName || !city || !state || !ownerName || !ownerEmail) return NextResponse.json({ error: 'Course name, town, state, owner name and owner email are required' }, { status: 400 });
  if (!EMAIL_RE.test(ownerEmail)) return NextResponse.json({ error: 'That email doesn’t look right.' }, { status: 400 });

  const password = await unusablePasswordHash();
  const slug = await uniqueCourseSlug(slugFromName(courseName) || 'course');
  const adminName = session.name || 'Admin';
  let made: { courseId: string; operatorId: string } | { already: string };
  try {
    made = await prisma.$transaction(async tx => {
      // One at a time per owner email and per inquiry, so a double click makes one course.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`setup-create:${ownerEmail}`}))`;
      if (inquiryId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`setup-create-inq:${inquiryId}`}))`;
      const inq = inquiryId ? await tx.courseInquiry.findUnique({ where: { id: inquiryId }, select: { status: true, builtCourseId: true } }) : null;
      if (inq?.builtCourseId) {
        const hasSetup = await tx.courseSetup.count({ where: { courseId: inq.builtCourseId } });
        if (hasSetup) return { already: inq.builtCourseId };
        throw new Conflict('This inquiry already has a course.', inq.builtCourseId);
      }
      const existing = await tx.courseOperator.findUnique({ where: { email: ownerEmail }, select: { id: true, course: { where: { setup: { isNot: null } }, select: { id: true, name: true } } } });
      if (existing) {
        const same = existing.course.find(c => c.name.trim().toLowerCase() === courseName.toLowerCase());
        if (same && !inquiryId) return { already: same.id };
        throw new Conflict('An operator with this email already exists');
      }
      // A staff login with this email would be shadowed by the new owner login at sign-in.
      if (await tx.courseStaff.count({ where: { email: ownerEmail, removedAt: null } })) throw new Conflict('That email already signs in as staff at a course');
      const op = await tx.courseOperator.create({
        data: {
          email: ownerEmail, password, name: ownerName,
          // As the inquiry build: confirmed when they set their password from the link (lib/setup-link).
          emailVerified: false, verificationToken: randomBytes(32).toString('hex'), onboardingStep: 0,
          course: { create: { slug, name: courseName, city, state, active: false, liveStatus: 'draft', builtByHand: !inquiryId, setup: { create: {} } } },
        },
        include: { course: { select: { id: true } } },
      });
      const courseId = op.course[0].id;
      if (inquiryId && inq) {
        await tx.courseInquiry.update({ where: { id: inquiryId }, data: { status: 'building', builtCourseId: courseId } });
        await tx.inquiryStatusEvent.create({ data: { inquiryId, fromStatus: inq.status, toStatus: 'building', trigger: 'admin', actorName: adminName } });
      }
      return { courseId, operatorId: op.id };
    });
  } catch (e) {
    if (e instanceof Conflict) return NextResponse.json({ error: e.message, ...(e.courseId ? { courseId: e.courseId } : {}) }, { status: 409 });
    throw e;
  }
  if ('already' in made) return NextResponse.json({ success: true, alreadyCreated: true, courseId: made.already, href: STAFF_HREF(made.already) });

  const { courseId, operatorId } = made;
  let emailError: string | null = null;
  try {
    const link = await issueSetupLinkV2(courseId, { operatorId }, { sentBy: session.adminId });
    await sendSetupLinkEmail({ to: ownerEmail, courseName, setupUrl: link.url, linkDays: SETUP_V2_LINK_DAYS, courseId });
  } catch (err) {
    // The course is made either way; the admin sees the send failed and presses Send again.
    emailError = err instanceof Error ? err.message : 'unknown error';
    console.error('Setup link email failed:', emailError);
  }
  await auditAdmin(session, {
    action: 'setup_create_and_send', targetType: 'course', targetId: courseId, courseId,
    after: { courseName, city, state, ownerName, ownerEmail, inquiryId }, detail: emailError ? 'setup email did not send' : '',
  });
  return NextResponse.json({ success: true, courseId, operatorId, sentTo: ownerEmail, emailSent: !emailError, emailError, href: STAFF_HREF(courseId) });
}

async function v2Course(courseId: unknown) {
  if (typeof courseId !== 'string' || !courseId) return null;
  return prisma.course.findFirst({ where: { id: courseId, setup: { isNot: null } }, select: { id: true, name: true, operatorId: true, archivedAt: true, operator: { select: { email: true, lastLoginAt: true } } } });
}

// Send again and remind: the database steps run under withSetupLinkLock on its transaction client only (lib/setup-link,
// CONNECTIONS); the email goes between the locked steps. Overlapping presses mint one after the other, and each
// revokes only the links older than its own, so the newest link that was sent is the one left working.
async function resend(body: Record<string, unknown>, session: AdminSession): Promise<NextResponse> {
  const course = await v2Course(body.courseId);
  if (!course) return notFound();
  const staffId = typeof body.staffId === 'string' && body.staffId ? body.staffId : null;
  if (!staffId && !course.operatorId) return NextResponse.json({ error: 'This course has no owner login' }, { status: 400 });
  const recipient = staffId ? { staffId } : { operatorId: course.operatorId! };

  type Step = { kind: 'already'; to: string | null } | { kind: 'link'; link: Awaited<ReturnType<typeof issueSetupLinkV2>> } | { kind: 'refused'; error: string };
  const step: Step = await withSetupLinkLock(course.id, recipient, async tx => {
    if (await recipientHasPassword(course.id, recipient, tx)) {
      const to = staffId
        ? (await tx.courseStaff.findFirst({ where: { id: staffId, courseId: course.id, active: true, removedAt: null }, select: { email: true } }))?.email ?? null
        : course.operator?.email ?? null;
      return { kind: 'already', to };
    }
    try {
      return { kind: 'link', link: await issueSetupLinkV2(course.id, recipient, { sentBy: session.adminId, revokeEarlier: false, db: tx }) };
    } catch (e) {
      if (e instanceof SetupLinkRecipientError) return { kind: 'refused', error: e.message };
      throw e;
    }
  });
  if (step.kind === 'refused') return NextResponse.json({ error: step.error }, { status: 400 });

  if (step.kind === 'already') {
    // They already chose a password: a setup link would only reset it. As inquiries' resend for an owner who
    // already signs in, the email carries no link and sends them to sign in; their sign-in is not touched.
    if (!step.to) return NextResponse.json({ error: 'That person is not on this course’s team' }, { status: 400 });
    try {
      await sendSetupLinkEmail({ to: step.to, courseName: course.name, setupUrl: null, linkDays: 0, courseId: course.id });
    } catch (err) {
      return NextResponse.json({ error: `The email didn’t send (${err instanceof Error ? err.message : 'unknown error'}). Try again.` }, { status: 502 });
    }
    return NextResponse.json({ success: true, sentTo: step.to, alreadySetUp: true, revoked: 0 });
  }

  const { link } = step;
  try {
    await sendSetupLinkEmail({ to: link.email, courseName: course.name, setupUrl: link.url, linkDays: SETUP_V2_LINK_DAYS, courseId: course.id });
  } catch (err) {
    await revokeSetupLinks({ id: link.linkId, courseId: course.id });
    return NextResponse.json({ error: `The email didn’t send (${err instanceof Error ? err.message : 'unknown error'}). Their earlier link still works — try again.` }, { status: 502 });
  }
  const revoked = await withSetupLinkLock(course.id, recipient, tx => revokeEarlierSetupLinks(link.linkId, new Date(), tx));
  return NextResponse.json({ success: true, sentTo: link.email, alreadySetUp: false, revoked });
}

async function remind(body: Record<string, unknown>, session: AdminSession): Promise<NextResponse> {
  const course = await v2Course(body.courseId);
  if (!course) return notFound();
  if (!course.operatorId || !course.operator) return NextResponse.json({ error: 'This course has no owner login' }, { status: 400 });
  const facts = await setupFacts(course.id);
  const next = facts?.progress?.next;
  if (!facts?.progress || facts.live || !next) return NextResponse.json({ error: 'Nothing is left for them to do.' }, { status: 400 });
  const operatorId = course.operatorId;
  const operator = course.operator;
  const recipient = { operatorId };

  // Claimed before sending, so two presses at once send one reminder. An owner who has never used a link gets a
  // fresh one (a stored link can't be re-sent: only its hash is kept).
  const now = new Date();
  type Claim = { ok: false } | { ok: true; before: Date | null; link: Awaited<ReturnType<typeof issueSetupLinkV2>> | null };
  const claim: Claim = await withSetupLinkLock(course.id, recipient, async tx => {
    const before = (await tx.courseSetup.findUniqueOrThrow({ where: { courseId: course.id }, select: { lastReminderAt: true } })).lastReminderAt;
    const c = await tx.courseSetup.updateMany({
      where: { courseId: course.id, OR: [{ lastReminderAt: null }, { lastReminderAt: { lte: new Date(now.getTime() - REMIND_EVERY_MS) } }] },
      data: { lastReminderAt: now, reminderCount: { increment: 1 } },
    });
    if (c.count !== 1) return { ok: false };
    const usedOne = !!operator.lastLoginAt || (await recipientHasPassword(course.id, recipient, tx));
    const link = usedOne ? null : await issueSetupLinkV2(course.id, recipient, { sentBy: session.adminId, revokeEarlier: false, now, db: tx });
    return { ok: true, before, link };
  });
  if (!claim.ok) return NextResponse.json({ error: 'A reminder already went in the last 24 hours.' }, { status: 429 });
  const { link } = claim;
  try {
    await sendSetupReminderEmail({
      to: operator.email, courseName: course.name, nextStep: next.label,
      url: link ? link.url : `${emailSite()}/dashboard/setup`, linkDays: link ? SETUP_V2_LINK_DAYS : null, courseId: course.id,
    });
  } catch (err) {
    // Not sent: the reminder is not counted, and a link minted for it never works.
    await withSetupLinkLock(course.id, recipient, async tx => {
      await tx.courseSetup.updateMany({ where: { courseId: course.id, lastReminderAt: now }, data: { lastReminderAt: claim.before, reminderCount: { decrement: 1 } } });
      if (link) await revokeSetupLinks({ id: link.linkId, courseId: course.id }, new Date(), tx);
    });
    return NextResponse.json({ error: `The email didn’t send (${err instanceof Error ? err.message : 'unknown error'}). Try again.` }, { status: 502 });
  }
  if (link) await withSetupLinkLock(course.id, recipient, tx => revokeEarlierSetupLinks(link.linkId, now, tx));
  return NextResponse.json({ success: true, sentTo: operator.email, nextStep: next.label, newLink: !!link });
}

async function revoke(body: Record<string, unknown>): Promise<NextResponse> {
  const course = await v2Course(body.courseId);
  if (!course) return notFound();
  const linkId = typeof body.linkId === 'string' && body.linkId ? body.linkId : null;
  const revoked = await revokeSetupLinks(linkId ? { id: linkId, courseId: course.id } : { courseId: course.id });
  return NextResponse.json({ success: true, revoked });
}

async function postSetup(req: NextRequest): Promise<NextResponse> {
  if (!setupV2Switch.isOn()) return notFound();
  const g = await gate(MANAGER_PLUS);
  if ('refusal' in g) return g.refusal;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  switch (body.action) {
    case 'create_and_send': return createAndSend(body, g.session);
    case 'resend': return resend(body, g.session);
    case 'remind': return remind(body, g.session);
    case 'revoke': return revoke(body);
    default: return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  }
}

// Every action is recorded once it succeeds. create_and_send records itself (above), because the course it made
// is only known after it ran and the course's timeline reads the entry by that course.
export const POST = withAudit(postSetup, body => {
  const action = String(body.action || '');
  if (!['resend', 'remind', 'revoke'].includes(action)) return null;
  const courseId = typeof body.courseId === 'string' ? body.courseId : '';
  return { action: `setup_${action}`, targetType: 'course', targetId: courseId, courseId: courseId || null };
});

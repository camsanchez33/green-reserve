import { NextRequest, NextResponse } from 'next/server';
import { assertMayEmailCourse, assertMayEmailBuiltCourse, OutreachLockedError } from '@/lib/outreach-lock';
import { randomBytes } from 'crypto';
import { prisma } from '@/lib/prisma';
import { resolveAdminSession, requireRole, requireOwner, stepUpRequired, VIEWER_PLUS, SUPPORT_PLUS, MANAGER_PLUS, areaGate, type AdminSession } from '@/lib/admin-session';
import { hasArea } from '@/lib/admin-areas';
import { withAudit, auditAdmin, needReason, reasonOf } from '@/lib/admin-audit';
import { setupV2Switch } from '@/lib/onboarding-switch';
import { setupFacts } from '@/lib/course-golive';
import { issueSetupLinkV2, revokeEarlierSetupLinks, revokeSetupLinks, withSetupLinkLock, recipientHasPassword, SetupLinkRecipientError, SETUP_V2_LINK_DAYS } from '@/lib/setup-link';
import { LEAD_STATUS } from '@/lib/inquiry-status';
import { callPrefill } from '@/lib/call-form-server';
import { PREFILL_LABEL } from '@/lib/call-form';
import { sendSetupLinkEmail, sendSignInEmailChanged } from '@/lib/email';
import { securityEvent } from '@/lib/security-events';
import { changeOwnerEmail, changeDay, normalizeOwnerEmail, OWNER_EMAIL_WORDS } from '@/lib/owner-email-change';
import { sendSetupReminder, nextReminderPreview, reminderHistory, reminderTotal } from '@/lib/setup-remind';
import { setupIndex } from '@/lib/setup-index';
import { slugFromName, uniqueCourseSlug, unusablePasswordHash } from '@/lib/course-create';

// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"), PR 2: the admin side of the setup
// link. Answers 404 to everything while SETUP_V2_ON is off (lib/onboarding-switch), so nothing changes until Cam
// flips it. No page reads it yet (the course page's Setup tab is PR 6).
//
// Gate: the Pipeline area (as /api/admin/onboarding and /api/admin/create-course) OR the Courses area (the Setup
// tab lives on the course page, /admin/courses/[id]?tab=setup; PR 7). A login with neither gets areaGate's usual
// refusal, naming Pipeline. create_and_send makes a course, which is Pipeline's alone: it gates on 'pipeline'
// again. GET viewer+ (the recipient's email only for support+, Golf Courses' rule); POST manager+ (create-course's
// role). No answer ever carries a setup token or its hash: the link exists only in the
// email (lib/setup-link).
//
// GET ?probe=1    { on: true } (the Setup tab's check that v2 is on; off, the route is a 404 like everything else).
// GET ?list=1     the /admin/onboarding index: every v2 course with x of 7, next step, who it waits on (the owner's
//                 first name for support+, 'Owner' for a viewer; 'Stripe'; or null), startedAt, live (lib/setup-index).
// GET ?courseId=  the course's setup: progress (lib/setup-steps, built from real data by lib/course-golive's
//                 setupFacts), reminders, and each link with when it was sent, opened, used, expires or was revoked.
//                 REMINDER-HISTORY (Cam 2026-12-05): `reminders` (the last 20 that went, newest first),
//                 `reminderTotal` (how many are kept in all) and
//                 `nextReminder` (the one the owner would get next, built by the same email builder with
//                 "[setup link]" for the link; null when none would go). The address, subject and text follow the
//                 contact rule above: a viewer gets the dates, who sent it and the step only.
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
//   remind           { courseId } — emails the owner the step they are on; at most once per 24 hours
//                    (lib/setup-remind, the same path the chase cron uses).
//   revoke           { courseId, linkId? } — that link, or every unused link of the course, stops working.
//   change_owner_email { courseId, email, reason? } — the email the owner signs in with (Cam 2026-12-05;
//                    lib/owner-email-change). Before they have a password of their own (manager+): the email changes,
//                    their unused links stop working, and the answer offers a link to the new address (resend).
//                    Once they sign in (a live login): the GreenReserve owner only, with step-up and a reason; every
//                    session they hold ends and both addresses are emailed. Refused (409) when another owner, staff
//                    login or admin uses the address. securityEvent('account_email_changed') and an audit row.

/** Inquiry statuses a course can be created from: it said yes (Said yes moves a lead to in_review) or wrote in. */
const SETUP_FROM_STATUSES = ['pending', 'in_review', 'details_requested', 'details_submitted'];
/** Sources that mean the course came to us, so even a lead row is not cold outreach. */
const INBOUND_SOURCES = ['Inbound form', 'Demo booking'];
const STAFF_HREF = (courseId: string) => `/admin/courses/${encodeURIComponent(courseId)}?tab=setup`;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

type Gate = { session: AdminSession } | { res: NextResponse };
async function gate(roles: string[]): Promise<Gate> {
  const session = await resolveAdminSession();
  if (!session) return { res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  // Pipeline OR Courses: a Courses login passes here; anyone else must have Pipeline (areaGate's refusal).
  if (!hasArea(session, 'courses')) {
    const noArea = areaGate(session, 'pipeline');
    if (noArea) return { res: noArea };
  }
  if (!requireRole(session, roles)) return { res: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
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
  if ('res' in g) return g.res;
  const seesContact = requireRole(g.session, SUPPORT_PLUS);
  // The Setup tab asks whether v2 is on; while it is off the route stays a 404 (above), never {on:false}.
  if (req.nextUrl.searchParams.get('probe') === '1') return NextResponse.json({ on: true });
  // The /admin/onboarding index: every v2 course (lib/setup-index). Owner names follow the contact rule above.
  if (req.nextUrl.searchParams.get('list') === '1') return NextResponse.json({ courses: await setupIndex({ seesNames: seesContact }) });
  const courseId = req.nextUrl.searchParams.get('courseId') || '';
  if (!courseId) return NextResponse.json({ error: 'Missing courseId' }, { status: 400 });
  const [facts, setup, links, sentReminders, keptTotal] = await Promise.all([
    setupFacts(courseId),
    prisma.courseSetup.findUnique({ where: { courseId }, select: { startedAt: true, reminderCount: true, lastReminderAt: true, hasMemberships: true, runsEvents: true, readyAt: true } }),
    prisma.setupLink.findMany({ where: { courseId }, orderBy: { sentAt: 'desc' }, take: 20, select: { id: true, role: true, email: true, operatorId: true, staffId: true, sentAt: true, sentBy: true, openedAt: true, usedAt: true, expiresAt: true, revokedAt: true } }),
    reminderHistory(courseId, 20),
    reminderTotal(courseId),
  ]);
  if (!facts?.progress || !setup) return notFound();
  const preview = await nextReminderPreview(courseId, facts);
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
      // The owner pressed We're ready to go live; admin's Set live is the approval (Cam 2026-12-03).
      // Ready only while nothing blocks (review), so the tab never offers a Set live that would be refused.
      readyAt: setup.readyAt && facts.progress.canGoLive && !facts.live ? setup.readyAt.toISOString() : null,
    },
    links: links.map(l => ({
      id: l.id, role: l.role, email: seesContact ? l.email : null, staffId: l.staffId,
      sentAt: l.sentAt.toISOString(), sentBy: l.sentBy, openedAt: l.openedAt?.toISOString() ?? null, usedAt: l.usedAt?.toISOString() ?? null,
      expiresAt: l.expiresAt.toISOString(), revokedAt: l.revokedAt?.toISOString() ?? null, state: linkState(l, now),
    })),
    reminderWords: seesContact,
    reminderTotal: keptTotal,
    reminders: sentReminders.map(r => ({
      id: r.id, sentAt: r.sentAt.toISOString(), automatic: !r.sentBy, sentByName: r.sentBy ? r.sentByName : null,
      stepKey: r.stepKey, stepLabel: r.stepLabel, newLink: r.newLink,
      to: seesContact ? r.to : null, subject: seesContact ? r.subject : null, text: seesContact ? r.text : null,
    })),
    nextReminder: preview && {
      stepKey: preview.stepKey, stepLabel: preview.stepLabel, newLink: preview.newLink,
      to: seesContact ? preview.to : null, subject: seesContact ? preview.subject : null, text: seesContact ? preview.text : null,
    },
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
  // OUTREACH-LOCK: the setup link is an email to the course; a course that never engaged (Said yes by hand) gets it
  // only while contact is on. Refused before anything is made, so nothing is left half done.
  if (inquiry && !inquiry.builtCourseId) {
    try { await assertMayEmailCourse(inquiry.id); } catch (err) { if (err instanceof OutreachLockedError) return NextResponse.json({ error: err.message }, { status: 409 }); throw err; }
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
  let made: { courseId: string; operatorId: string; prefilled: string[] } | { already: string };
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
      // Call answers that are also setup data (Cam 2026-12-07, lib/call-form setupPrefill): holes, par, website and
      // street address go on the NEW course, so the owner's setup opens with them filled in. Only at creation:
      // nothing the owner typed exists yet, so nothing is overwritten, and no setup page is marked done by it.
      // Rates, tee times, memberships and the range stay the owner's to set.
      const prefill = inquiryId ? await callPrefill(inquiryId, tx) : { course: {}, owner: {} };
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
          // `prefill.course`: plain facts from the call form, on a row nobody has typed into yet (above).
          course: { create: { slug, name: courseName, city, state, active: false, liveStatus: 'draft', builtByHand: !inquiryId, ...prefill.course, setup: { create: {} } } },
        },
        include: { course: { select: { id: true } } },
      });
      const courseId = op.course[0].id;
      if (inquiryId && inq) {
        await tx.courseInquiry.update({ where: { id: inquiryId }, data: { status: 'building', builtCourseId: courseId } });
        await tx.inquiryStatusEvent.create({ data: { inquiryId, fromStatus: inq.status, toStatus: 'building', trigger: 'admin', actorName: adminName } });
        const filled = (Object.keys(prefill.course) as (keyof typeof PREFILL_LABEL)[]).map(k => PREFILL_LABEL[k]);
        if (filled.length) await tx.inquiryStatusEvent.create({ data: { inquiryId, fromStatus: 'building', toStatus: 'building', trigger: 'admin', actorName: `Setup filled in from the call: ${filled.join(', ')}` } });
      }
      return { courseId, operatorId: op.id, prefilled: Object.keys(prefill.course) };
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
    after: { courseName, city, state, ownerName, ownerEmail, inquiryId, prefilled: made.prefilled }, detail: emailError ? 'setup email did not send' : '',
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
  // OUTREACH-LOCK: a course made from a cold inquiry that never engaged is not emailed while contact is off.
  try { await assertMayEmailBuiltCourse(course.id); } catch (err) { if (err instanceof OutreachLockedError) return NextResponse.json({ error: err.message }, { status: 409 }); throw err; }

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

// The one reminder path (lib/setup-remind), shared with the chase cron.
async function remind(body: Record<string, unknown>, session: AdminSession): Promise<NextResponse> {
  const r = await sendSetupReminder(body.courseId, { sentBy: session.adminId, sentByName: session.name || null });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ success: true, sentTo: r.sentTo, nextStep: r.nextStep, newLink: r.newLink });
}

async function revoke(body: Record<string, unknown>): Promise<NextResponse> {
  const course = await v2Course(body.courseId);
  if (!course) return notFound();
  const linkId = typeof body.linkId === 'string' && body.linkId ? body.linkId : null;
  const revoked = await revokeSetupLinks(linkId ? { id: linkId, courseId: course.id } : { courseId: course.id });
  return NextResponse.json({ success: true, revoked });
}

// Cam 2026-12-05: change the owner's email (see the header and lib/owner-email-change).
async function changeEmail(req: NextRequest, body: Record<string, unknown>, session: AdminSession): Promise<NextResponse> {
  const course = await v2Course(body.courseId);
  if (!course) return notFound();
  if (!course.operatorId || !course.operator) return NextResponse.json({ error: 'This course has no owner login' }, { status: 400 });
  const email = normalizeOwnerEmail(body.email);
  if (!email) return NextResponse.json({ error: OWNER_EMAIL_WORDS.bad }, { status: 400 });
  if (email === course.operator.email.toLowerCase()) return NextResponse.json({ error: OWNER_EMAIL_WORDS.same }, { status: 400 });
  const live = await recipientHasPassword(course.id, { operatorId: course.operatorId });
  if (live) {
    // A live login: only the GreenReserve owner, with a reason and a fresh second factor (AW-1c).
    if (!requireOwner(session)) return NextResponse.json({ error: 'They already sign in with this email. Only the owner can change it.', code: 'owner_only' }, { status: 403 });
    const nr = needReason('owner_sign_in_email', body); if (nr) return nr;
    const su = stepUpRequired(session); if (su) return su;
  }
  const r = await changeOwnerEmail({ courseId: course.id, operatorId: course.operatorId, email, live, actorName: session.name || 'Admin' });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });

  await securityEvent(req, { kind: 'account_email_changed', surface: 'course', email: r.email, accountId: course.operatorId,
    detail: r.live ? 'owner sign-in email changed by GreenReserve admin; sessions ended, both addresses emailed' : 'owner email corrected by GreenReserve admin before first sign-in' });
  // The record first, so the change is on file whatever happens to the emails.
  await auditAdmin(session, {
    action: r.live ? 'owner_sign_in_email' : 'setup_owner_email', targetType: 'course', targetId: course.id, courseId: course.id,
    before: { email: r.oldEmail }, after: { email: r.email, linksStopped: r.revoked, sessionsEnded: true, inquiryId: r.inquiryId },
    reason: reasonOf(body),
  });
  // (b) both addresses are told. A failed send never undoes the change: admin sees which one didn't go, and it is
  // recorded on its own row after the sends.
  const notified: { old: boolean; new: boolean } | null = r.live ? { old: false, new: false } : null;
  if (notified) {
    const when = changeDay(new Date());
    const [o, n] = await Promise.allSettled([r.oldEmail, r.email].map(to => sendSignInEmailChanged({ to, courseName: course.name, when, courseId: course.id })));
    notified.old = o.status === 'fulfilled'; notified.new = n.status === 'fulfilled';
    const why = (x: PromiseSettledResult<void>) => (x.status === 'rejected' ? (x.reason instanceof Error ? x.reason.message : String(x.reason)) : '');
    for (const x of [o, n]) if (x.status === 'rejected') console.error('Sign-in email change notice failed:', why(x));
    if (!notified.old || !notified.new) {
      await auditAdmin(session, {
        action: 'owner_sign_in_email_notice_failed', targetType: 'course', targetId: course.id, courseId: course.id,
        after: { oldAddressTold: notified.old, newAddressTold: notified.new }, detail: [why(o) && `old: ${why(o)}`, why(n) && `new: ${why(n)}`].filter(Boolean).join('; '),
      });
    }
  }
  return NextResponse.json({ success: true, email: r.email, live: r.live, revoked: r.revoked, notified, canSendLink: !r.live });
}

async function postSetup(req: NextRequest): Promise<NextResponse> {
  if (!setupV2Switch.isOn()) return notFound();
  const g = await gate(MANAGER_PLUS);
  if ('res' in g) return g.res;
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (body.action === 'create_and_send') {
    // Making a course is Pipeline's work: a Courses-only login (let in above for the Setup tab) is refused here.
    const { session } = g;
    const noArea = areaGate(session, 'pipeline');
    if (noArea) return noArea;
    return createAndSend(body, session);
  }
  switch (body.action) {
    case 'resend': return resend(body, g.session);
    case 'remind': return remind(body, g.session);
    case 'revoke': return revoke(body);
    case 'change_owner_email': return changeEmail(req, body, g.session);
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

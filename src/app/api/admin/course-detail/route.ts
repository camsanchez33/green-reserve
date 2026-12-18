import { NextRequest, NextResponse } from 'next/server';
import type { GoLiveClaim } from '@/lib/contract-plans';

/** The Set live audit line for a one-year course's term and bonus place; '' when there is nothing to say. */
function goLiveDetail(g: GoLiveClaim | null | undefined): string {
  if (g === undefined) return '';
  if (g === null) return 'launch bonus and term step failed: check the course’s plan card';
  const parts: string[] = [];
  if (g.bonus.claimed) parts.push(`launch bonus ${g.bonus.tier} slot ${g.bonus.slot} claimed`);
  else if (g.bonus.why === 'needs_owner' || g.bonus.why === 'none_left') parts.push(g.bonus.why === 'needs_owner' ? 'launch bonus place waits for the owner to claim it' : 'no launch bonus places left');
  if (g.termStartedAt) parts.push(`one-year term moved to start ${g.termStartedAt.slice(0, 10)}${g.termWasFrom ? ` (was ${g.termWasFrom.slice(0, 10)})` : ''}`);
  return parts.join('; ');
}
import { goLive } from '@/lib/course-golive';
import { prisma } from '@/lib/prisma';
import { resolveMemberPermissions } from '@/lib/team-access';
import { resolveAdminSession, requireRole, requireOwner, MANAGER_PLUS, SUPPORT_PLUS, areaGate, stepUpRequired } from '@/lib/admin-session';
import { sendCourseLiveOrientationEmail } from '@/lib/email';
import { isPubliclyBookable, formatOpensAt } from '@/lib/booking-open';
import { goLivePlanNow, goLiveBuilt, readReviewed, sameReviewed, parseOpensAt, OPENS_GRACE_MS, REVIEW_CHANGED_ERROR, REVIEW_REQUIRED_ERROR, OPENS_REQUIRED_ERROR, OPENS_PAST_ERROR, type GoLiveEmailPlan } from '@/lib/setup-answers';
import { getApprovalState } from '@/lib/approval-state';
import { COMPLETED_BOOKING_STATUSES, computeCourseHealth } from '@/lib/course-metrics';
import { closureImpact, cancelFutureBookingsForClosure, notifyOperatorOfClosure } from '@/lib/course-closure';
import { sheetVsLive } from '@/lib/sheet-vs-live';
import { computeOpenChanges, CATEGORY_LABEL } from '@/lib/change-requests';
import { getCourseTimeline, isRemindersPaused, latestAgreementAcceptance } from '@/lib/course-timeline';
import { agreementStatus } from '@/lib/agreement-gate';
import { buildRelationshipFeed } from '@/lib/course-feed';
import { courseWeeks, courseMoney } from '@/lib/admin-course-page';
import { needReason, reasonOf, auditAdmin, changedFields } from '@/lib/admin-audit';
import { hasArea } from '@/lib/admin-areas';
import { platformFeesCents } from '@/lib/platform-fees';

// A part split off a group (SPLIT-1 / PARTIAL-1, splitFromId set) is not a booking made — analytics.ts's and
// Golf Courses' rule — so a group that paid separately counts once.
const MADE = { status: { in: COMPLETED_BOOKING_STATUSES }, splitFromId: null };

export async function GET(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'courses');
  if (noArea) return noArea;
  // MP-2c: this is the per-course twin of /api/admin/courses. Gating the list and leaving this open just meant iterating detail calls instead.
  if (!requireRole(session, SUPPORT_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const courseId = req.nextUrl.searchParams.get('courseId');
  if (!courseId) return NextResponse.json({ error: 'Missing courseId' }, { status: 400 });
  // M10 / MONEY-VIEW-1 (Cam 2026-11-26): GreenReserve's fees and failed charges
  // only for a login with the Money area. Without it they go out as null
  // (never read), and the page leaves the Money tab out.
  const seesMoney = hasArea(session, 'money');

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const sixtyDaysAgo = new Date();
  sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);

  const [course, recentBookings, totalBookings, revenue, staff, lastBookingAgg, priorBookingsCount, approval, unreadMessages, linkedInquiry, timeline] = await Promise.all([
    prisma.course.findUnique({ where: { id: courseId }, include: { operator: { select: { id: true, name: true, email: true, emailVerified: true, onboardingStep: true, phone: true, lastLoginAt: true, twoFactorMethod: true } }, schedules: true } }),
    // The last 30 days' bookings made, cancelled ones too (labelled on the tab); each opens on admin Bookings.
    prisma.booking.findMany({ where: { courseId, splitFromId: null, createdAt: { gte: thirtyDaysAgo } }, select: { id: true, golferName: true, golferEmail: true, players: true, totalAmount: true, createdAt: true, status: true, noShowAt: true, teeTime: { select: { date: true, time: true } } }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.booking.count({ where: { courseId, ...MADE } }),
    // Money sums every part of a group (a split-off part carries its own share); the count below counts groups once.
    prisma.booking.aggregate({ where: { courseId, status: { in: COMPLETED_BOOKING_STATUSES }, createdAt: { gte: thirtyDaysAgo } }, _sum: { greenFeeTotal: true, accessFeeTotal: true, totalAmount: true } }),
    prisma.courseStaff.findMany({ where: { courseId, removedAt: null }, select: { id: true, courseId: true, name: true, email: true, role: true, active: true, permissions: true, preset: true, permissionsSetAt: true, roleId: true, grantKeys: true, revokeKeys: true, courseRole: { select: { courseId: true, permissions: true, name: true } } } }),
    // MP-5a: unfiltered, so a cancelled booking read as "Last booking: today".
    prisma.booking.aggregate({ where: { courseId, ...MADE }, _max: { createdAt: true } }),
    prisma.booking.count({ where: { courseId, ...MADE, createdAt: { gte: sixtyDaysAgo, lt: thirtyDaysAgo } } }),
    getApprovalState(courseId),
    prisma.message.count({ where: { thread: { courseId }, senderType: 'operator', readAt: null, isBroadcast: false } }),
    // MP-5e: the intake side of the sheet-vs-live comparison. detailsJson can
    // be large, so it is read here and DIFFED here — only the drift rows go
    // over the wire, never the whole sheet.
    prisma.courseInquiry.findFirst({
      where: { builtCourseId: courseId },
      select: {
        id: true, createdAt: true,
        courseName: true, courseType: true, address: true, city: true,
        state: true, zipCode: true, phone: true, website: true, detailsJson: true,
        events: { select: { actorName: true, fromStatus: true, toStatus: true, createdAt: true } },
      },
    }),
    getCourseTimeline(courseId),
  ]);

  if (!course) return NextResponse.json({ error: 'Course not found' }, { status: 404 });

  // CS-3: every call about this course — its own check-ins and the linked
  // inquiry's discovery calls (which count as contact). Few rows.
  const [calls, agreements, earnedAgg, earnedCents, bookings30d, recentMessages] = await Promise.all([
    prisma.call.findMany({
      where: { OR: [{ courseId }, { inquiry: { builtCourseId: courseId } }] },
      orderBy: { scheduledAt: 'desc' },
    }),
    // AG-2 §3: the Setup checklist counts signed documents.
    agreementStatus(courseId),
    // MP-5e part 3: what this course has earned GreenReserve, all time — the
    // ledger's GreenReserve part (lib/platform-fees), the definition Revenue and the
    // Money tab's "this month" use, so all time is never less than this month.
    seesMoney ? prisma.booking.count({ where: { courseId, paymentStatus: 'paid', roundPaymentIntentId: { not: '' } } }) : null,
    seesMoney ? platformFeesCents(new Date(0), new Date(), courseId) : null,
    prisma.booking.count({ where: { courseId, ...MADE, createdAt: { gte: thirtyDaysAgo } } }),
    prisma.message.findMany({
      where: { thread: { courseId } },
      orderBy: { createdAt: 'desc' }, take: 25,
      select: { createdAt: true, senderType: true, senderName: true, body: true, isBroadcast: true },
    }),
  ]);

  // AW-7: the Bookings and Money tabs.
  const [weeks, money] = await Promise.all([courseWeeks(courseId, course.timezone), seesMoney ? courseMoney(courseId) : null]);
  // "Staff seen", as on Today: staff use of the dashboard, else the owner's last sign-in.
  const ownerLogin = course.operator?.lastLoginAt ?? null;
  const staffSeenAt = course.staffLastSeenAt && (!ownerLogin || course.staffLastSeenAt > ownerLogin) ? course.staffLastSeenAt : ownerLogin;

  const health = computeCourseHealth({
    archivedAt: course.archivedAt,
    active: course.active,
    liveStatus: course.liveStatus,
    stripeAccountActive: course.stripeAccountActive,
    welcomeEmailSentAt: course.welcomeEmailSentAt,
    firstWentLiveAt: course.firstWentLiveAt,
    createdAt: course.createdAt,
    bookings30d,
    bookingsPrev30d: priorBookingsCount,
    // A course built by hand has no inquiry on purpose — never an orphan.
    hasLinkedInquiry: !!linkedInquiry || course.builtByHand,
  });

  const openChanges = linkedInquiry ? computeOpenChanges(linkedInquiry.events) : [];

  // MP-5e: what the course told us vs what golfers see. Computed server-side
  // so the sheet itself never has to be shipped to the browser.
  const configDrift = sheetVsLive(linkedInquiry, {
    name: course.name, type: course.type, address: course.address, city: course.city,
    state: course.state, zipCode: course.zipCode, phone: course.phone,
    website: course.website, holes: course.holes, par: course.par,
    cancellationHours: course.cancellationHours, description: course.description,
  });

  // A-05/ORPHAN SWEEP item 2 (FUTURE-PROOF) — the origin card: when did this
  // inquiry get picked up? First transition out of 'pending', falling back
  // to the inquiry's own createdAt if it was never explicitly moved (e.g.
  // built straight from the manual wizard).
  const acceptedEvent = linkedInquiry?.events.find(e => e.toStatus === 'in_review');
  const origin = linkedInquiry
    ? { inquiryId: linkedInquiry.id, acceptedAt: (acceptedEvent?.createdAt ?? linkedInquiry.createdAt).toISOString() }
    : null;

  // COURSE_LAYOUT L3: what the course actually configured (nines, products,
  // tee sets with per-product rating/slope), so the admin can see the layout
  // the sheet's answers became without opening the operator dashboard.
  const [nines, products, teeSets] = await Promise.all([
    prisma.nine.findMany({ where: { courseId }, orderBy: { sortOrder: 'asc' }, select: { id: true, name: true, par: true } }),
    prisma.courseProduct.findMany({
      where: { courseId }, orderBy: { sortOrder: 'asc' },
      select: { id: true, label: true, holes: true, nineIds: true, active: true, teeSetRatings: { select: { rating: true, slope: true, teeSet: { select: { id: true, name: true } } } } },
    }),
    prisma.teeSet.findMany({ where: { courseId }, orderBy: { sortOrder: 'asc' }, select: { id: true, name: true, yardage: true, rating: true, slope: true, nineYardages: { select: { nineId: true, yardage: true } } } }),
  ]);
  const nineName = new Map(nines.map(n => [n.id, n.name]));
  const layout = {
    nines,
    products: products.map(pr => ({
      id: pr.id, label: pr.label, holes: pr.holes, active: pr.active,
      nines: pr.nineIds.map(id => nineName.get(id) ?? '(deleted nine)'),
      ratings: pr.teeSetRatings.map(r => ({ teeSet: r.teeSet.name, rating: r.rating, slope: r.slope })),
    })),
    teeSets: teeSets.map(t => ({ id: t.id, name: t.name, yardage: t.yardage, rating: t.rating, slope: t.slope, perNine: t.nineYardages.map(y => ({ nine: nineName.get(y.nineId) ?? '?', yardage: y.yardage })) })),
    // A simple 18-hole course configures none of this — the flat Course fields are its layout.
    configured: nines.length > 0 || products.length > 0,
  };

  return NextResponse.json({
    course,
    // OPENS-LATER: set live, the booking page opens later (null once it has, or for a course with no time).
    bookingOpens: course.active && course.bookingOpensAt && !isPubliclyBookable(course) ? { at: course.bookingOpensAt.toISOString(), text: formatOpensAt(course.bookingOpensAt, course.timezone) } : null,
    // SP-A: what each person may do, resolved the way the session resolves it (support reads it; the owner edits it).
    // Team (Cam 2026-11-17): a person with a role reads as that role, plus their own overrides.
    staff: staff.map(({ permissions, preset, permissionsSetAt, roleId, grantKeys, revokeKeys, courseRole, courseId: cid, ...st }) => {
      const keys = resolveMemberPermissions({ courseId: cid, permissions, permissionsSetAt, roleId, grantKeys, revokeKeys, courseRole });
      return { ...st, preset: roleId ? (courseRole?.name ?? 'role') : permissionsSetAt ? (preset || 'custom') : 'legacy', permissions: keys };
    }),
    recentBookings,
    totalBookings,
    // gross includes our fee (gross less green fees gives it away), so both go without Money.
    revenue30d: {
      gross: seesMoney ? (revenue._sum.totalAmount ?? 0) / 100 : null,
      platform: seesMoney ? (revenue._sum.accessFeeTotal ?? 0) / 100 : null,
      greenFees: (revenue._sum.greenFeeTotal ?? 0) / 100,
    },
    bookings30d,
    lastBookingAt: lastBookingAgg._max.createdAt?.toISOString() ?? null,
    bookingsPrior30d: priorBookingsCount,
    configDrift,
    layout,
    // Approval is course-level truth, not inquiry trivia (RUN_QUEUE
    // "approval propagates + gates previews", item 1).
    approval: { status: approval.status, approvedAt: approval.approvedAt?.toISOString() ?? null },
    // A-04/A-05 shared brain: same worded-status logic the courses list uses.
    health,
    // ORPHAN SWEEP item 2 (FUTURE-PROOF) — the origin card. null means no
    // linked inquiry; the client shows that loudly, never pretends.
    origin,
    // A-05 item 3: Overview's "open items" — same computeOpenChanges brain
    // the inquiry detail page and the dashboard action queue use.
    openItems: {
      unreadMessages,
      openChanges: openChanges.map(c => CATEGORY_LABEL[c.category] || c.category),
      hasSchedule: (course.schedules ?? []).length > 0,
    },
    // MP-5e part 3: the relationship at a glance — one chronological feed
    // across notes, messages, pipeline moves and calls; when the operator was
    // last in their dashboard; and what the course has earned GreenReserve.
    relationship: {
      feed: buildRelationshipFeed({ timeline, messages: recentMessages, statusEvents: linkedInquiry?.events ?? [], calls }),
      operatorLastLoginAt: course.operator?.lastLoginAt?.toISOString() ?? null,
      earnedCents,
      paidRounds: earnedAgg,
      firstWentLiveAt: course.firstWentLiveAt?.toISOString() ?? null,
    },
    // A-05 items 4/5: course-timeline events (settings edits, reminders,
    // agreement acceptance, uploaded docs, notes) — null if there's no
    // linked inquiry to log against.
    timeline,
    calls,
    remindersPaused: timeline ? isRemindersPaused(timeline) : false,
    // AGREEMENT = GO-LIVE GATE (RUN_QUEUE) — feeds the Setup checklist step
    // and the Overview health block the same way Stripe/approval already do.
    agreementAccepted: timeline ? !!latestAgreementAcceptance(timeline) : false,
    agreements: { signed: agreements.signed, total: agreements.total, missing: agreements.missing },
    weeks,
    money,
    staffSeenAt: staffSeenAt?.toISOString() ?? null,
  });
}

export async function PATCH(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'courses');
  if (noArea) return noArea;
  if (!requireRole(session, MANAGER_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json();
  const { courseId, active, featured, cancelBookings } = body;
  if (!courseId) return NextResponse.json({ error: 'Missing courseId' }, { status: 400 });
  // Checked before anything is written (review of onboarding v2 PR 2): a bad field used to throw at the final
  // update, after Set live had already gone through goLive(), leaving the course live with no audit entry.
  if (typeof courseId !== 'string') return NextResponse.json({ error: 'Invalid courseId' }, { status: 400 });
  if (active !== undefined && typeof active !== 'boolean') return NextResponse.json({ error: 'Invalid active' }, { status: 400 });
  if (featured !== undefined && typeof featured !== 'boolean') return NextResponse.json({ error: 'Invalid featured' }, { status: 400 });
  // BRAIN-1a: taking a course offline cancels and refunds its bookings — say why.
  if (active === false) { const nr = needReason('course_offline', body); if (nr) return nr; }

  // STRIPE RULE FINAL + AGREEMENT = GO-LIVE GATE (RUN_QUEUE) — "Set live" is
  // preflight-aware: the SAME two checks (go-live-preflight.ts /
  // course-timeline.ts) goLive() enforces, so this
  // page can never promise a go-live the server then refuses. Exactly two
  // absolutes, no override, ever — the old fee-conditional override path is
  // gone entirely.
  // Onboarding v2: the gate, the flip and the CS-1 / MP-5e hooks are the one shared goLive() (lib/course-golive).
  // `prior` is read first, so the audit entry below still records the course as it was before.
  let prior: { active: boolean; liveStatus: string; featured: boolean; bookingOpensAt: Date | null } | null | undefined;
  // LAUNCH-BONUS: what Set live did about a one-year course's term and bonus place (null: the step failed; see logs).
  let goLiveBonus: GoLiveClaim | null | undefined;
  let mail: GoLiveEmailPlan | null = null;
  if (active === true) {
    // Cam 2026-12-07: Set live is a risky action like the others. The owner must have confirmed it's them in the last
    // few minutes (403 code 'step_up', which stepUpFetch turns into "Confirm it's you"), checked before anything is
    // read or changed. Employees have no second factor; their role and area gates above are unchanged.
    const su = stepUpRequired(session); if (su) return su;
    // Bound to what was reviewed (final review 2026-12-07). Set live must carry `reviewed`, what the review showed of
    // the go-live email: the version, the recipient and a hash of the built subject and text. The email is built again
    // here from the course as it is now; on any difference (dashboard access sent meanwhile, the owner's address, the
    // course's name or address changed, someone else already set it live) nothing happens and admin reviews again.
    // The send below uses this same plan, so what goes is what was compared.
    const reviewed = readReviewed(body.reviewed);
    if (!reviewed) return NextResponse.json({ error: REVIEW_REQUIRED_ERROR, code: 'review_required' }, { status: 400 });
    // OPENS-LATER (Cam 2026-12-07): when the booking page opens is part of what was reviewed. It must be a real time,
    // not behind the clock; the email is built with it, and `reviewed` carries it too, so a different time is a 409.
    const opensAt = parseOpensAt(body.bookingOpensAt);
    if (!opensAt) return NextResponse.json({ error: OPENS_REQUIRED_ERROR, code: 'opens_required' }, { status: 400 });
    if (opensAt.getTime() < Date.now() - OPENS_GRACE_MS) return NextResponse.json({ error: OPENS_PAST_ERROR, code: 'opens_past' }, { status: 400 });
    mail = await goLivePlanNow(courseId, opensAt);
    if (mail && !sameReviewed(goLiveBuilt(mail).reviewed, reviewed)) {
      return NextResponse.json({ error: REVIEW_CHANGED_ERROR, code: 'review_changed' }, { status: 409 });
    }
    prior = await prisma.course.findUnique({ where: { id: courseId }, select: { active: true, liveStatus: true, featured: true, bookingOpensAt: true } });
    const live = await goLive(courseId, { kind: 'admin', adminId: session.adminId, name: session.name, mayClaimBonus: requireOwner(session) }, mail?.opensAt ?? null);
    if (!live.ok) return NextResponse.json({ error: live.error, missing: live.missing, ...(live.blocking ? { blocking: live.blocking } : {}) }, { status: live.status });
    goLiveBonus = live.bonus;
  }

  // MP-5b: closing a course is a booking-consequence action, and it used to
  // pretend it was not. Refuse to strand golfers: if standing future bookings
  // exist, the caller must have SEEN the count and asked for them to be
  // cancelled. A 409 carrying the impact is how the confirm gets its numbers.
  //
  // Cancel BEFORE flipping the flag. If a refund fails we abort with the course
  // still live and every booking still valid, which is the recoverable failure;
  // flipping first would leave golfers holding tee times at a dead page.
  let closureCancelled = 0;
  let closureFailed: { bookingId: string; golferEmail: string; error: string }[] = [];
  if (active === false) {
    const impact = await closureImpact(courseId);
    if (impact.bookings > 0 && cancelBookings !== true) {
      return NextResponse.json({
        error: `${impact.bookings} upcoming booking${impact.bookings === 1 ? '' : 's'} would be left stranded at a course golfers can no longer see.`,
        needsBookingDecision: true,
        impact,
      }, { status: 409 });
    }
    if (impact.bookings > 0) {
      const result = await cancelFutureBookingsForClosure(courseId);
      closureCancelled = result.cancelled;
      closureFailed = result.failed;
      if (result.failed.length > 0) {
        return NextResponse.json({
          error: `${result.failed.length} booking${result.failed.length === 1 ? '' : 's'} could not be cancelled, so the course is still live and nobody has been stranded. Resolve these in Stripe, then try again.`,
          cancelled: result.cancelled,
          failed: result.failed,
        }, { status: 502 });
      }
    }
  }

  const data: Record<string, unknown> = {};
  if (active !== undefined) {
    data.active = active;
    data.liveStatus = active ? 'live' : 'draft';
  }
  // 2026-09-04, Cam's call: the admin's Feature button was removed. It set
  // this flag to push a course up a golfer-facing browse page that does not
  // exist — /api/courses supports `featured=1` and orders by it, but has no
  // callers and there is no /courses index. The column and this write stay so
  // that building the directory later re-enables featuring in one line;
  // nothing in the UI calls it today.
  if (featured !== undefined) data.featured = featured;
  if (prior === undefined) prior = await prisma.course.findUnique({ where: { id: courseId }, select: { active: true, liveStatus: true, featured: true, bookingOpensAt: true } });
  const updated = await prisma.course.update({ where: { id: courseId }, data, include: { operator: { select: { name: true, email: true } } } });

  // The linked inquiry goes live with its course, from any stage that is not closed (RETIRE-OLD-INQUIRY: Set live is
  // the one go-live path, so it does what the inquiry's old mark_live did: an old-era inquiry may be in any setup stage).
  // The go-live email is awaited and its outcome returned (never hidden): `emailDue` false means none was due because
  // the course was already welcomed (welcomeEmailSentAt), or it has no owner login.
  let golive: { emailDue: boolean; emailWhyNot: 'welcomed' | 'no_owner' | null; emailSent: boolean | null; emailError: string | null; emailTo: string | null } | null = null;
  if (active === true) {
    // CS-1 and MP-5e's first-go-live hooks ran in goLive() above.
    const linked = await prisma.courseInquiry.findFirst({
      where: { builtCourseId: courseId, status: { notIn: ['live', 'rejected', 'archived'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (linked) {
      await prisma.courseInquiry.update({
        where: { id: linked.id },
        data: { status: 'live', wentLiveAt: new Date() },
      });
      await prisma.inquiryStatusEvent.create({
        data: {
          inquiryId: linked.id, fromStatus: linked.status, toStatus: 'live',
          trigger: 'admin', actorName: `Set live by ${session.name}`,
        },
      });
    }
    // Send welcome email once only — guard via welcomeEmailSentAt. Whether one is due and which version (the short
    // one for an owner who already had dashboard access, without the dashboard map) is lib/setup-answers
    // goLiveEmailPlan: the one rule the Set live review's preview reads too. `mail` is the plan compared with the
    // review above (the course existed, so it is set), so what admin saw is what goes.
    mail ??= (await goLivePlanNow(courseId, null))!;
    const due = mail.due;
    golive = { emailDue: due, emailWhyNot: due ? null : updated.welcomeEmailSentAt ? 'welcomed' : 'no_owner', emailSent: null, emailError: null, emailTo: updated.operator?.email ?? null };
    if (due && mail.send) {
      try {
        await sendCourseLiveOrientationEmail({ ...mail.send });
        await prisma.course.update({ where: { id: courseId }, data: { welcomeEmailSentAt: new Date() } });
        golive.emailSent = true;
      } catch (e) {
        console.error('Go-live orientation email (course-detail activate) failed:', e);
        golive.emailSent = false;
        golive.emailError = e instanceof Error ? e.message : String(e);
      }
    }
  }

  // MP-5b: the operator hears it from us, not from a golfer ringing the pro
  // shop. Awaited so a bounce is reported rather than logged and forgotten —
  // but never allowed to undo a closure that has already happened.
  let operatorNotified: boolean | null = null;
  if (active === false) {
    operatorNotified = await notifyOperatorOfClosure(courseId, 'offline', closureCancelled);
  }
  await auditAdmin(session, {
    action: active === true ? 'course_go_live' : active === false ? 'course_offline' : 'course_featured',
    targetType: 'course', targetId: courseId, courseId,
    ...changedFields(prior ?? {}, { active: updated.active, liveStatus: updated.liveStatus, featured: updated.featured, bookingOpensAt: updated.bookingOpensAt }),
    ...(active === false ? { detail: `${closureCancelled} booking(s) cancelled` } : {}),
    ...(active === true && goLiveDetail(goLiveBonus) ? { detail: goLiveDetail(goLiveBonus) } : {}),
    reason: reasonOf(body),
  });

  return NextResponse.json({
    ...updated,
    ...(golive ?? {}),
    ...(active === true ? { launchBonus: goLiveBonus ?? null } : {}),
    // OPENS-LATER: when the booking page opens (null when it is open already).
    ...(active === true ? { bookingOpensText: updated.bookingOpensAt && !isPubliclyBookable(updated) ? formatOpensAt(updated.bookingOpensAt, updated.timezone) : null } : {}),
    ...(active === false
      ? { cancelledBookings: closureCancelled, failedCancellations: closureFailed, operatorNotified }
      : {}),
  });
}

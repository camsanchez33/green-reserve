import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  ACTIVE_STATUSES, ARCHIVED_STATUSES, ALIVE_STATUSES, CLOSED_REASONS,
  RESUBMIT_PREFIX, RESUBMIT_REVIEWED_ACTOR, RESUBMIT_FIELDS, RESUBMIT_FIELD_LABEL,
  decodeResubmit, stageEnteredAt, daysSince, STATUS_LABEL, LEAD_STATUS, LEAD_ACTIONS, TOUCH_CHANNELS, TOUCH_DIRECTIONS, type InquiryStatus,
} from '@/lib/inquiry-status';
import { stillNeed } from '@/lib/inquiry-needs';
import { SOURCES_FOR_ADD } from '@/lib/outreach-server';
import { assertMayEmailCourse, OutreachLockedError } from '@/lib/outreach-lock';
import { sendDashboardSetupEmail, sendInquiryDeclinedEmail } from '@/lib/email';
import { resolveAdminSession, requireRole, requireOwner, ownerGateError, MANAGER_PLUS, SUPPORT_PLUS, VIEWER_PLUS, type AdminSession, areaGate } from '@/lib/admin-session';
import { nextCall, latestCall, parseJson } from '@/lib/inquiry-call';
import { issueCallInvite } from '@/lib/call-invite';
import { calcomBookingUrl, calcomEmbedUrl } from '@/lib/calcom';
import { coursesWithSetup, isNewSetup, isOldBuilding } from '@/lib/new-setup';
import { oldGates } from '@/lib/old-golive';
import { issueSetupLink, hasSetUp, SETUP_LINK_DAYS, NewSetupCourseError } from '@/lib/operator-setup';
import { deleteInquiryOrPair } from '@/lib/lifecycle';
import { withAudit, needReason, reasonOf, auditAdmin } from '@/lib/admin-audit';
import { ciEquals } from '@/lib/like-exact';

// MP-2 (ADMIN_V4 V4-2 leak): this returned the whole CourseInquiry row, which
// includes detailsToken — the sole credential for the public setup-sheet routes.
// Any admin session could read every lead's token and then read or overwrite
// their sheet. The token never leaves the server now; it is only ever used to
// build the emailed link (the old setup sheet's request_details, retired with RETIRE-OLD-INQUIRY).
function stripSecrets<T extends { detailsToken?: string | null; callInviteToken?: string | null }>(inquiry: T) {
  // SC-2: callInviteToken is the same kind of credential (the public booking page).
  const { detailsToken: _detailsToken, callInviteToken: _callInviteToken, ...safe } = inquiry;
  return safe;
}

// The call columns this read sends: every one it sent before the structured call form, and NOT Call.formJson
// (Cam 2026-12-07). The form holds typed names and words, and this route answers viewers; the one page reads the
// form from /api/admin/course-path, which redacts it by role (lib/call-form redactForm). A new Call column is not
// sent from here until it is added to this list on purpose.
const CALL_SELECT = {
  id: true, kind: true, inquiryId: true, courseId: true, scheduledAt: true, durationMin: true, direction: true, phone: true, agendaJson: true,
  agendaExtra: true, outcome: true, answersJson: true, notes: true, followUpAt: true, completedAt: true, createdBy: true, createdAt: true,
  updatedAt: true, bookedByCourse: true, gcalEventId: true, attendeeName: true, attendeeEmail: true, meetingUrl: true, result: true, nextStep: true,
} as const;

export async function GET(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'pipeline');
  if (noArea) return noArea;
  if (!requireRole(session, VIEWER_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  // The spreadsheet of every course's contact details leaves the building: support+ only, not viewers.
  if (req.nextUrl.searchParams.get('format') === 'csv' && !requireRole(session, SUPPORT_PLUS)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const id = req.nextUrl.searchParams.get('id');
  if (id) {
    const inquiry = await prisma.courseInquiry.findUnique({ where: { id }, include: { events: { orderBy: { createdAt: 'asc' } }, calls: { where: { kind: 'discovery' }, orderBy: { scheduledAt: 'desc' }, select: CALL_SELECT }, touches: { orderBy: { at: 'desc' } } } });
    if (!inquiry) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json(stripSecrets(inquiry));
  }
  // MP-10: the list used to ship every inquiry's full setup sheet
  // (detailsJson — the largest column in the table) and its entire event
  // history, and the list page reads neither blob. The sheet stays on `?id=`.
  // Events are bounded to the newest 25 per inquiry (returned oldest-first as
  // before): the page derives "entered this stage at" (newest event into the
  // current status) and "why closed" (the last event) — both live at the tail.
  const inquiries = await prisma.courseInquiry.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      events: { orderBy: { createdAt: 'desc' }, take: 25 },
      // IC-1: few per inquiry; newest first.
      calls: { where: { kind: 'discovery' }, orderBy: { scheduledAt: 'desc' }, select: { id: true, scheduledAt: true, outcome: true, durationMin: true, direction: true, agendaJson: true, agendaExtra: true, answersJson: true, phone: true, followUpAt: true, bookedByCourse: true, completedAt: true } },
    },
  });
  // IC-3: "Still need from them" is computed HERE, where the sheet and the
  // needs blobs still are — the list never ships them (MP-10), and the column
  // needs both. Building-stage rows also need to know whether the built course
  // has a logo yet.
  const builtIds = inquiries.filter(i => i.status === 'building' && i.builtCourseId).map(i => i.builtCourseId as string);
  const logos = builtIds.length
    ? new Map((await prisma.course.findMany({ where: { id: { in: builtIds } }, select: { id: true, logoUrl: true } })).map(c => [c.id, c.logoUrl]))
    : new Map<string, string | null>();
  // One page per course (Cam 2026-12-04): which of these are of the new setup (no setup sheet, no preview), so the
  // board's next step and whose-move never ask for either (lib/new-setup, lib/inquiry-board, lib/inquiry-status).
  const withSetup = await coursesWithSetup(inquiries.map(i => i.builtCourseId).filter((v): v is string => !!v));
  // RETIRE-OLD-INQUIRY: a course built from the old sheet, in setup, carries its go-live gate, so the board's next
  // step is the one its page offers (Waiting on Stripe / the agreement, or Ready: Set live).
  const oldBuilding = (i: { builtCourseId: string | null; status: string }) => isOldBuilding({ ...i, newSetup: isNewSetup(i, withSetup) });
  const gates = await oldGates(inquiries.filter(oldBuilding).map(i => i.builtCourseId!));
  const rows = inquiries.map(inq => {
    const sheet = parseJson<Record<string, unknown> | null>(inq.detailsJson, null);
    const needs = parseJson<Record<string, unknown> | null>(inq.needsJson, null);
    const needsInput = {
      ...inq,
      events: inq.events,
      builtCourseLogoUrl: inq.status === 'building' && inq.builtCourseId ? (logos.get(inq.builtCourseId) ?? null) : undefined,
    };
    const need = stillNeed(needsInput, sheet, needs, inq.calls);
    const { detailsJson: _detailsJson, needsJson: _needsJson, facilitiesNotes: _facilitiesNotes, events, ...rest } = stripSecrets(inq);
    return { ...rest, events: events.slice().reverse(), stillNeed: need, newSetup: isNewSetup(inq, withSetup), oldGate: oldBuilding(inq) ? gates.get(inq.builtCourseId!) ?? null : null };
  });

  // IC-3 §5: the one-time "organized excel sheet". Same auth as the JSON.
  if (req.nextUrl.searchParams.get('format') === 'csv') {
    const now = new Date();
    // Security review: a value that starts with a formula trigger is prefixed
    // with an apostrophe so a spreadsheet shows it as text — public forms feed
    // these columns.
    const esc = (v: unknown) => { const str = String(v ?? ''); const safe = /^[=+\-@\t\r]/.test(str) ? "'" + str : str; return '"' + safe.replace(/"/g, '""') + '"'; };
    const header = ['course', 'city', 'state', 'course type', 'contact', 'title', 'email', 'phone', 'stage', 'next call', 'last call outcome', 'still need', 'days in stage', 'inquired', 'source', 'closed reason'];
    const lines = [header.map(esc).join(',')];
    for (const r of rows) {
      const upcoming = nextCall(r.calls);
      const last = latestCall(r.calls.filter(c => c.outcome !== 'scheduled'));
      lines.push([
        r.courseName, r.city, r.state, r.courseType, r.contactName, r.contactTitle, r.email, r.phone,
        STATUS_LABEL[r.status] || r.status,
        upcoming ? new Date(upcoming.scheduledAt).toISOString() : '',
        last ? last.outcome : '',
        r.stillNeed.map(n => n.label).join('; '),
        daysSince(stageEnteredAt(r.status, r.createdAt, r.events), now),
        new Date(r.createdAt).toISOString(),
        r.source ?? '', r.closedReason ?? '',
      ].map(esc).join(','));
    }
    const stamp = now.toISOString().slice(0, 10);
    return new NextResponse(lines.join(NL_CSV), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="inquiries-${stamp}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }
  return NextResponse.json(rows);
}
const NL_CSV = String.fromCharCode(13, 10);

async function logEvent(
  inquiryId: string,
  fromStatus: string,
  toStatus: string,
  trigger: 'system' | 'admin',
  actorName?: string,
) {
  await prisma.inquiryStatusEvent.create({
    data: { inquiryId, fromStatus, toStatus, trigger, actorName: actorName || null },
  });
}

async function handleAction(
  inquiryId: string,
  action: string,
  payload?: Record<string, unknown>,
  session?: AdminSession | null,
) {
  const inquiry = await prisma.courseInquiry.findUnique({ where: { id: inquiryId } });
  if (!inquiry) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const adminName = session?.name || 'Admin';

  // AW-6c: a lead has not talked to us, and may have no email or address yet.
  // Every other action emails the course, books a call or builds — none of
  // which fits a lead. Move it to Talking first.
  if (inquiry.status === LEAD_STATUS && !(LEAD_ACTIONS as readonly string[]).includes(action)) {
    return NextResponse.json({ error: 'This is still a lead — move it to Talking first.' }, { status: 400 });
  }
  if (action === 'start_talking') {
    if (inquiry.status !== LEAD_STATUS) return NextResponse.json({ error: 'Only a lead can be moved to Talking.' }, { status: 400 });
    // Everything in Talking emails them (call invite, setup sheet), so an
    // email is needed here — taken from the dialog when the lead has none.
    const given = String(payload?.email ?? '').trim().toLowerCase();
    if (given && !EMAIL_RE.test(given)) return NextResponse.json({ error: 'That email doesn’t look right.' }, { status: 400 });
    const email = given || inquiry.email;
    if (!email) return NextResponse.json({ error: 'Add their email first — everything in Talking emails them.' }, { status: 400 });
    // Conditional on still being a lead, so a double click moves it once.
    const moved = await prisma.courseInquiry.updateMany({ where: { id: inquiryId, status: LEAD_STATUS }, data: { status: 'in_review', email } });
    if (moved.count === 0) return NextResponse.json({ error: 'It was already moved — refresh.' }, { status: 409 });
    await logEvent(inquiryId, LEAD_STATUS, 'in_review', 'admin', `Moved to Talking by ${adminName}`);
    return NextResponse.json({ success: true, status: 'in_review' });
  }

  // ── IC-1: the discovery call ─────────────────────────────────────────
  const CLOSED = ['rejected', 'archived', 'live'];

  if (action === 'calcom_link') {
    if (CLOSED.includes(inquiry.status)) return NextResponse.json({ error: 'This inquiry is closed — reopen it before booking a call.' }, { status: 409 });
    const base = calcomBookingUrl();
    if (!base) return NextResponse.json({ error: 'Cal.com is not set up in this deployment — see Admin → System → Call booking.' }, { status: 409 });
    const token = inquiry.callInviteToken || (await issueCallInvite(inquiryId)).token;
    return NextResponse.json({ url: calcomEmbedUrl(base, { token, name: inquiry.contactName, email: inquiry.email, phone: inquiry.phone }) });
  }

  // MP-4c: Reject captures WHY. "Why do we lose leads" was unanswerable
  // because nothing recorded it — the reason is stored on the row (countable)
  // and named in the ledger (readable), and it is validated against one shared
  // vocabulary so the answers stay aggregatable.
  if (action === 'reject') {
    const raw = String(payload?.closedReason ?? '').trim();
    if (raw && !(CLOSED_REASONS as readonly string[]).includes(raw)) {
      return NextResponse.json({ error: `Unknown close reason "${raw}"` }, { status: 400 });
    }
    const from = inquiry.status;
    await prisma.courseInquiry.update({
      where: { id: inquiryId },
      data: { status: 'rejected', closedReason: raw || null, snoozeUntil: null, nextFollowUpAt: null },
    });
    await logEvent(inquiryId, from, 'rejected', 'admin', raw ? `${adminName} — ${raw}` : adminName);

    // Notifying the course is EXPLICIT, never implied by the status change:
    // bulk archive routes through this same action, and a flag that defaulted
    // to "on" would turn one mis-aimed bulk confirm into a mailshot of
    // rejections that cannot be recalled.
    //
    // Awaited, not fire-and-forget. Every other email on this page is
    // fire-and-forget and the "Email failed" UI that was supposed to catch it
    // is dead code, so a bounced send is invisible — a new email should not
    // join that pile. The caller is told whether it actually went.
    let emailSent: boolean | null = null;
    let emailError: string | null = null;
    // A lead never asked us for anything, so it is never sent a decline.
    if (payload?.sendEmail === true && from !== LEAD_STATUS) {
      try {
        // OUTREACH-LOCK: a course that never engaged (one moved along by hand) is not emailed while contact is off.
        await assertMayEmailCourse(inquiryId);
        await sendInquiryDeclinedEmail({
          contactName: inquiry.contactName,
          email: inquiry.email,
          courseName: inquiry.courseName,
        });
        emailSent = true;
        await logEvent(inquiryId, 'rejected', 'rejected', 'admin', `Decline email sent to ${inquiry.email}`);
      } catch (e) {
        emailSent = false;
        emailError = e instanceof Error ? e.message : String(e);
        await logEvent(inquiryId, 'rejected', 'rejected', 'admin', `Decline email FAILED to ${inquiry.email}`);
      }
    }
    return NextResponse.json({ success: true, emailSent, emailError });
  }

  // ── MP-4e: acting on a re-submission ──────────────────────────────
  // The course sent the intake form again and the duplicate guard kept it out
  // of the pipeline. Its contents are on the ledger; these two actions are the
  // only way they reach the inquiry, and only the fields the founder ticks.
  if (action === 'apply_resubmit' || action === 'dismiss_resubmit') {
    const latest = await prisma.inquiryStatusEvent.findFirst({
      where: { inquiryId, actorName: { startsWith: RESUBMIT_PREFIX } },
      orderBy: { createdAt: 'desc' },
      select: { actorName: true },
    });
    const submitted = decodeResubmit(latest?.actorName);

    if (action === 'dismiss_resubmit') {
      await logEvent(inquiryId, inquiry.status, inquiry.status, 'admin',
        `${RESUBMIT_REVIEWED_ACTOR} — nothing applied, by ${adminName}`);
      return NextResponse.json({ success: true, applied: [] });
    }

    if (!submitted) {
      return NextResponse.json({ error: 'No re-submitted details are on file for this inquiry' }, { status: 400 });
    }
    const asked: string[] = Array.isArray(payload?.fields) ? (payload!.fields as unknown[]).map(String) : [];
    // The allow-list is RESUBMIT_FIELDS itself, so a crafted request cannot
    // reach status, adminNotes, detailsToken or anything else on the row.
    const data: Record<string, unknown> = {};
    for (const f of asked) {
      if (!(RESUBMIT_FIELDS as string[]).includes(f)) continue;
      const v = (submitted as Record<string, unknown>)[f];
      if (v === undefined || v === null || v === '') continue;
      data[f] = v;
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Nothing selected to apply' }, { status: 400 });
    }
    await prisma.courseInquiry.update({ where: { id: inquiryId }, data });
    const labels = Object.keys(data).map(f => RESUBMIT_FIELD_LABEL[f] || f).join(', ');
    await logEvent(inquiryId, inquiry.status, inquiry.status, 'admin',
      `${RESUBMIT_REVIEWED_ACTOR} — applied ${labels}, by ${adminName}`);
    return NextResponse.json({ success: true, applied: Object.keys(data) });
  }

  // ── MP-4c growth columns ──────────────────────────────────────────
  // Onboarding's Launch column: when the course expects to go live. A platform day
  // (YYYY-MM-DD), stored at noon UTC so it reads as that day in every US zone;
  // null or '' clears it. Manager+ in Pipeline (the PATCH/POST gates), audited.
  if (action === 'set_expected_launch') {
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const raw = payload?.expectedLaunchAt == null ? '' : String(payload.expectedLaunchAt).trim();
    let at: Date | null = null;
    if (raw) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
      const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)) : null;
      if (!m || !d || d.toISOString().slice(0, 10) !== raw || +m[1] < 2020 || +m[1] > 2100) {
        return NextResponse.json({ error: 'Pick a real date (YYYY-MM-DD).' }, { status: 400 });
      }
      at = d;
    }
    const before = inquiry.expectedLaunchAt ? inquiry.expectedLaunchAt.toISOString().slice(0, 10) : null;
    await prisma.courseInquiry.update({ where: { id: inquiryId }, data: { expectedLaunchAt: at } });
    await logEvent(inquiryId, inquiry.status, inquiry.status, 'admin',
      at ? `Expected launch set to ${raw} by ${adminName}` : `Expected launch cleared by ${adminName}`);
    await auditAdmin(session, { action: 'inquiry_expected_launch', targetType: 'inquiry', targetId: inquiryId, before: { expectedLaunchAt: before }, after: { expectedLaunchAt: at ? raw : null } });
    return NextResponse.json({ success: true, expectedLaunchAt: at ? raw : null });
  }

  // ADMIN-REDO Business analytics (Cam via Build 2026-11-12): log one contact with a course — an
  // email, call or text we sent ('out') or a reply ('in'). Allowed on a lead (that is where outreach
  // happens). A mis-logged one can be removed (Inquiries data: POST /api/admin/outreach/[id] delete_touch,
  // manager+, audited with what it held). Manager+ in Pipeline (the PATCH/POST gates); withAudit records it.
  if (action === 'add_touch') {
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const channel = String(payload?.channel ?? '');
    const direction = String(payload?.direction ?? '');
    if (!(TOUCH_CHANNELS as readonly string[]).includes(channel)) return NextResponse.json({ error: `Pick how: ${TOUCH_CHANNELS.join(', ')}.` }, { status: 400 });
    if (!(TOUCH_DIRECTIONS as readonly string[]).includes(direction)) return NextResponse.json({ error: "Say whether we reached out ('out') or they replied ('in')." }, { status: 400 });
    const now = Date.now();
    let at = new Date(now);
    if (payload?.at != null && payload.at !== '') {
      const d = new Date(String(payload.at));
      if (Number.isNaN(d.getTime()) || d.getTime() > now + 5 * 60_000 || d.getUTCFullYear() < 2020) {
        return NextResponse.json({ error: 'When it happened must be a real date, not in the future.' }, { status: 400 });
      }
      at = d;
    }
    const note = payload?.note == null ? '' : String(payload.note).trim();
    if (note.length > 1000) return NextResponse.json({ error: 'Keep the note under 1,000 characters.' }, { status: 400 });
    const touch = await prisma.outreachTouch.create({
      data: { inquiryId, at, channel, direction, note: note || null, adminId: session.adminId, adminName },
    });
    return NextResponse.json({ success: true, touch });
  }

  // Where this lead came from. The pre-launch question the schema could not
  // answer at all before MP-3 added the column.
  if (action === 'snooze') {
    if (!(ALIVE_STATUSES as readonly string[]).includes(inquiry.status) && inquiry.status !== LEAD_STATUS) {
      return NextResponse.json({ error: 'Only an open inquiry can be snoozed' }, { status: 400 });
    }
    const until = new Date(String(payload?.until ?? ''));
    if (isNaN(until.getTime())) return NextResponse.json({ error: 'Pick a date to snooze until' }, { status: 400 });
    if (until.getTime() <= Date.now()) return NextResponse.json({ error: 'Snooze date must be in the future' }, { status: 400 });
    if (until.getTime() > Date.now() + 366 * 86400000) {
      return NextResponse.json({ error: 'Snooze at most a year out — past that, close it instead' }, { status: 400 });
    }
    await prisma.courseInquiry.update({
      where: { id: inquiryId },
      data: { snoozeUntil: until, nextFollowUpAt: until },
    });
    const label = until.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    await logEvent(inquiryId, inquiry.status, inquiry.status, 'admin', `Snoozed until ${label} by ${adminName}`);
    return NextResponse.json({ success: true, snoozeUntil: until.toISOString() });
  }

  // ── Add / replace admin note ───────────────────────────────────────
  if (action === 'add_note') {
    const note = String(payload?.note ?? '').trim();
    if (!note) return NextResponse.json({ error: 'Note is empty' }, { status: 400 });
    const timestamp = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    const existing = inquiry.adminNotes ? inquiry.adminNotes.trim() : '';
    const updated = existing ? `${existing}\n\n[${timestamp}]\n${note}` : `[${timestamp}]\n${note}`;
    await prisma.courseInquiry.update({ where: { id: inquiryId }, data: { adminNotes: updated } });
    await logEvent(inquiryId, inquiry.status, inquiry.status, 'admin', `Note added by ${adminName}`);
    return NextResponse.json({ success: true, adminNotes: updated });
  }

  // ── Send dashboard access ───────────────────────────────────────
  // Cam 2026-10-27: no password is emailed any more. Both send the one "set your
  // password" email (lib/operator-setup) to an owner still setting up; an owner
  // who already signs in is told the page is in their dashboard, and their
  // sign-in is not touched (these used to reset the password every time).
  if (action === 'send_dashboard_access') {
    if (!inquiry.builtCourseId) return NextResponse.json({ error: 'No course built yet' }, { status: 400 });
    const course = await prisma.course.findUnique({ where: { id: inquiry.builtCourseId }, include: { operator: true } });
    if (!course?.operator) return NextResponse.json({ error: 'No operator account found' }, { status: 404 });
    const op = course.operator;
    const alreadyIn = hasSetUp(op);
    // OUTREACH-LOCK: a course that never engaged is not emailed while contact is off.
    try { await assertMayEmailCourse(inquiryId); } catch (err) { if (err instanceof OutreachLockedError) return NextResponse.json({ error: err.message }, { status: 409 }); throw err; }
    try {
      if (alreadyIn) await sendDashboardSetupEmail({ operatorName: op.name, operatorEmail: op.email, courseName: inquiry.courseName, setupUrl: null, pageReady: true, linkDays: 0 });
      else await sendDashboardSetupEmail({ operatorName: op.name, operatorEmail: op.email, courseName: inquiry.courseName, setupUrl: await issueSetupLink(op.id), pageReady: inquiry.status === 'building', linkDays: SETUP_LINK_DAYS });
    } catch (err) {
      // SETUP-LINK-CODE: a new-setup course gets its setup link, never the older set-your-password email.
      if (err instanceof NewSetupCourseError) return NextResponse.json({ error: err.message }, { status: 409 });
      return NextResponse.json({ error: `The email didn't send (${err instanceof Error ? err.message : 'unknown error'}). Their sign-in is unchanged — try again.` }, { status: 502 });
    }
    await logEvent(inquiryId, inquiry.status, inquiry.status, 'admin', `${alreadyIn ? 'Dashboard reminder' : 'Set-your-password email'} sent by ${adminName}`);
    // The setup link is never returned — only the email carries it.
    return NextResponse.json({ success: true, sentTo: op.email, alreadySetUp: alreadyIn });
  }

  // ── restore (reopen a closed lead) ─────────────────────────────────
  // MP-1 fix-now #2: both Restore paths used to call set_status, which
  // requires the CURRENT status to already be a pipeline stage — and a closed
  // inquiry's is 'archived' or 'rejected'. So every restore of an unbuilt lead
  // 400'd, the UI offered a button that never worked, and a mis-clicked bulk
  // archive permanently ate leads. This is its own guarded transition rather
  // than a loosening of set_status, whose pipeline-only rule exists so a stage
  // override can never silently un-reject something.
  //
  // The target stage is computed HERE, from the ledger, not taken from the
  // client: the fromStatus of the most recent event that closed this inquiry.
  if (action === 'restore') {
    if (!ARCHIVED_STATUSES.includes(inquiry.status as InquiryStatus)) {
      return NextResponse.json({ error: 'Only a rejected or archived inquiry can be restored.' }, { status: 400 });
    }
    const closingEvent = await prisma.inquiryStatusEvent.findFirst({
      where: { inquiryId, toStatus: { in: ARCHIVED_STATUSES } },
      orderBy: { createdAt: 'desc' },
      select: { fromStatus: true },
    });
    // Fall back to in_review when the history is missing or predates the
    // completeness fix — always land on a real pipeline stage, never a
    // lifecycle state.
    const prior = closingEvent?.fromStatus ?? '';
    // A closed lead goes back to being a lead (AW-6c).
    const target = ACTIVE_STATUSES.includes(prior as InquiryStatus) || prior === LEAD_STATUS ? prior : 'in_review';
    const from = inquiry.status;
    // MP-4c: the close reason described a decision that has just been undone.
    // Leaving it would make a reopened lead read as "Rejected · Price" the
    // next time it is closed for something else entirely.
    await prisma.courseInquiry.update({
      where: { id: inquiryId },
      data: { status: target, closedReason: null },
    });
    await logEvent(inquiryId, from, target, 'admin', `Restored by ${adminName}`);
    return NextResponse.json({ success: true, status: target });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}

async function patchInquiry(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'pipeline');
  if (noArea) return noArea;
  if (!requireRole(session, MANAGER_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json();
  const inquiryId = body.id || body.inquiryId;
  return handleAction(inquiryId, body.action, body, session);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// AW-6c: "Add a lead" — a course we found, not one that inquired. Only the
// course name is required; everything else can come later (Edit contact).
// No email goes anywhere and no call invite is minted: a lead is ours alone
// until it is moved to Talking.
async function createLead(body: Record<string, unknown>, session: AdminSession) {
  const str = (v: unknown, max: number) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
  const courseName = str(body.courseName, 200);
  if (!courseName) return NextResponse.json({ error: 'Course name is required.' }, { status: 400 });
  const email = str(body.email, 200).toLowerCase();
  if (email && !EMAIL_RE.test(email)) return NextResponse.json({ error: 'That email doesn’t look right.' }, { status: 400 });
  const source = str(body.source, 60) || 'Cold outreach';
  // OUTREACH-LOCK: a lead we add carries only a source we enter (SOURCES_FOR_ADD), never one meaning it came to us.
  if (!SOURCES_FOR_ADD.includes(source)) return NextResponse.json({ error: `Unknown source "${source}"` }, { status: 400 });
  const city = str(body.city, 100);
  const state = str(body.state, 40);
  // Same identity as the public form's duplicate guard (name + town), across
  // leads and the open pipeline — a course already in it is not a new lead.
  const existing = await prisma.courseInquiry.findFirst({
    where: {
      status: { in: [LEAD_STATUS, ...ALIVE_STATUSES] },
      courseName: ciEquals(courseName),
      ...(city ? { city: ciEquals(city) } : {}),
      ...(state ? { state: ciEquals(state) } : {}),
    },
    select: { id: true, status: true },
  });
  if (existing && body.force !== true) {
    return NextResponse.json({ error: 'duplicate', id: existing.id, stage: STATUS_LABEL[existing.status] || existing.status }, { status: 409 });
  }
  // The same "[date]\nnote" shape add_note writes, so the notes read as one log.
  const note = String(body.notes ?? '').trim().slice(0, 4000);
  const stamp = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const contactName = str(body.contactName, 120);
  const [firstName, ...rest] = contactName.split(' ');
  const lead = await prisma.courseInquiry.create({
    data: {
      status: LEAD_STATUS, courseName, contactName, firstName: firstName || '', lastName: rest.join(' '),
      contactTitle: str(body.contactTitle, 120), email, phone: str(body.phone, 40),
      address: '', city, state, zipCode: '', website: str(body.website, 200), courseType: '',
      lookingFor: [], source, adminNotes: note ? `[${stamp}]\n${note}` : '',
    },
  });
  await logEvent(lead.id, LEAD_STATUS, LEAD_STATUS, 'admin', `Lead added by ${session.name}`);
  return NextResponse.json({ success: true, id: lead.id });
}

async function postInquiry(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'pipeline');
  if (noArea) return noArea;
  if (!requireRole(session, MANAGER_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json();
  if (body.action === 'create_lead') return createLead(body, session);
  const inquiryId = body.id || body.inquiryId;
  return handleAction(inquiryId, body.action, body, session);
}

async function deleteInquiry(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'pipeline');
  if (noArea) return noArea;
  if (!requireOwner(session)) return NextResponse.json({ error: ownerGateError(session) }, { status: 403 });
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  const confirmName = searchParams.get('confirmName');
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  const why = { reason: searchParams.get('reason') ?? '' };
  const nr = needReason('inquiry_delete', why); if (nr) return nr;
  // LIFECYCLE PARITY LAW: a linked inquiry routes through the same
  // deletePair the courses tab uses (payment-history guard, operator-
  // stranding check) instead of deleting the inquiry row and leaving its
  // course dangling. Unlinked inquiries still just delete the row.
  const result = await deleteInquiryOrPair(id, confirmName, session.name);
  if (!result.ok) return NextResponse.json({ error: result.error, hasHistory: result.hasHistory }, { status: result.error === 'Inquiry not found' ? 404 : 400 });
  await auditAdmin(session, { action: 'inquiry_delete', targetType: 'inquiry', targetId: id, after: { changed: result.changed }, reason: reasonOf(why) });
  return NextResponse.json({ success: true, changed: result.changed });
}

// BRAIN-1a: every inquiry action is recorded once it succeeds; deleting one
// needs a reason. set_expected_launch writes its own row (with the date before and after),
// so it is not recorded twice.
const inquiryAudit = (body: Record<string, unknown>) => {
  const action = String(body.action || '');
  if (!action || action === 'set_expected_launch') return null;
  return { action: `inquiry_${action}`, targetType: 'inquiry', targetId: String(body.id || body.inquiryId || '') };
};
export const PATCH = withAudit(patchInquiry, inquiryAudit);
export const POST = withAudit(postInquiry, inquiryAudit);
export const DELETE = deleteInquiry;

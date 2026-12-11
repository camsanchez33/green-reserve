// @brain course-path-data
// One page per course (Cam 2026-12-04): the database side of lib/course-path.ts. Read by /api/admin/course-path only;
// every function here is admin-only through that route (signed in, areaGate 'pipeline', then the role).
//
// The page it feeds replaces the inquiry record, the call page and the onboarding course page as the place a course
// is worked, for every course (RETIRE-OLD-INQUIRY, Cam 2026-12-06: the old record is gone). A course of the old
// setup-sheet era (`era: 'old'`: built from its sheet with no CourseSetup, or its sheet out or back with no course yet)
// opens the same page with `old`: its sheet answers read-only (lib/old-sheet), where the old setup stands, and the go-live
// gate it really has (goLive()'s two absolutes, read with the same two calls: lib/old-golive).
//
// What it gathers, from where it already lives:
//   the brief     CourseInquiry's own columns and its CourseContact rows (outreach research included)
//   calls         Call rows (kind 'discovery'), each with its agenda notes (lib/inquiry-call AGENDA, call-answers)
//                 and its structured form (lib/call-form: fields per topic, topics covered, the outcome picked)
//   emails        PipelineEmail (written here, with their words) and SentMessage rows that name the inquiry
//   notes         PipelineNote, newest first, above the older CourseInquiry.adminNotes text
//   timeline      status events, outreach touches, calls, emails and notes, newest first
// Contact emails and phones, notes, call notes and email bodies go to support+ only (Onboarding's rule).
import { assertMayEmailCourse, OutreachLockedError } from '@/lib/outreach-lock';
import { prisma } from './prisma';
import { LEAD_STATUS, STATUS_LABEL, ACTIVE_STATUSES, CALL_STATUSES, REPLY_EVENT_PREFIX } from './inquiry-status';
import { describeChangeEvent } from './change-requests';
import { AGENDA } from './inquiry-call';
import { parseCallAnswers, summarize } from './call-answers';
import { validateForm, redactForm, formLines, lineText, coveredCount, loggedOutcome, FORM_RESULT_LABEL } from './call-form';
import { calcomUidOf, calcomManageLinks } from './calcom';
import { CALL_RESULT_LABEL, NOT_NOW_REASON, EMAIL_RE, courseKind, townLabel, type CallResult } from './outreach';
import { saidYes, stampSaidYes, lastClosedAt, type Fail, type Viewer } from './outreach-server';
import { SETUP_V2_LINK_DAYS } from './setup-link';
import { sendCallScheduledEmail, sendPipelineEmail, CALL_LOGGED_KIND } from './email';
import { RESUBMIT_ACTOR, RESUBMIT_FIELD_LABEL, decodeResubmit, stageEnteredAt, daysSince, unreviewedResubmit, diffResubmit } from './inquiry-status';
import { latestPageDecision, computeOpenChanges, CATEGORY_LABEL, APPROVED_MARKER } from './change-requests';
import { oldGate } from './old-golive';
import { sheetAnswers, needsRows } from './old-sheet';
import {
  pathStage, setupEra, saidYesMoment, plainFactsEdit, OLD_SHEET_STATUSES, missingBasics, draftFollowUp, draftMessage, validateEmail, fmtWhen, byNewest, CLOSED_STATUSES, NOTE_BODY_MAX,
  type PathStage, type TimelineItem,
} from './course-path';

const fail = (status: number, error: string, extra: Record<string, unknown> = {}): Fail => ({ ok: false, status, error, ...extra });
const SAID_YES_EVENT = 'Said yes';
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

async function logEvent(inquiryId: string, status: string, actorName: string) {
  await prisma.inquiryStatusEvent.create({ data: { inquiryId, fromStatus: status, toStatus: status, trigger: 'admin', actorName } });
}

const COURSE_SELECT = { id: true, name: true, slug: true, city: true, state: true, holes: true, website: true, phone: true, active: true, firstWentLiveAt: true, setup: { select: { id: true } }, operator: { select: { name: true, email: true } } } as const;

const EMAIL_KIND: Record<string, string> = {
  inquiry_reply: 'Reply sent', inquiry_confirmation: 'Inquiry confirmation sent', call_scheduled_email: 'Call confirmation sent', call_invite: 'Call invite sent',
  call_recap_email: 'Call recap sent', call_followup_email: 'Call follow-up sent', [CALL_LOGGED_KIND]: 'Call summary emailed to admin',
};

/**
 * One status event as a timeline line, or null to leave it out. Onboarding's rule (api/admin/onboarding/plan
 * historyLine): below support a viewer gets stage moves only, with no detail, because a marker's text can carry an
 * email address, a name or a free-text reason. Machine markers ("SOMETHING::…") are never shown raw.
 */
export function eventLine(e: { fromStatus: string; toStatus: string; actorName: string | null }, full: boolean): { text: string; detail: string | null } | null {
  const raw = (e.actorName ?? '').trim();
  if (e.fromStatus !== e.toStatus) {
    if (e.toStatus === 'contact_updated') return full ? { text: 'Contact details updated', detail: null } : null;
    const actor = raw.split('::')[0].trim().slice(0, 160);
    return { text: `Moved ${STATUS_LABEL[e.fromStatus] ?? e.fromStatus} → ${STATUS_LABEL[e.toStatus] ?? e.toStatus}`, detail: full && actor ? actor : null };
  }
  if (!full || !raw) return null;
  // A logged call is on the timeline as the call itself (with what was covered), so its status note is not repeated.
  if (raw.startsWith('Call logged')) return null;
  // The interest form filled in again (MP-4e): its payload rides after the marker and is never shown raw. Support and up
  // see which fields they sent (the payload can carry an email or a phone).
  if (raw.startsWith(RESUBMIT_ACTOR)) {
    const p = decodeResubmit(raw);
    const sent = p ? Object.keys(RESUBMIT_FIELD_LABEL).filter(k => { const v = (p as Record<string, unknown>)[k]; return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== ''; }) : [];
    return { text: 'They filled in the interest form again', detail: sent.length ? `Sent: ${sent.map(k => RESUBMIT_FIELD_LABEL[k]).join(', ')}` : null };
  }
  const change = describeChangeEvent(raw);
  if (change) return { text: change, detail: null };
  if (/^[A-Z][A-Z_]+::/.test(raw)) return null;
  if (raw.startsWith(REPLY_EVENT_PREFIX)) return { text: REPLY_EVENT_PREFIX, detail: raw.slice(REPLY_EVENT_PREFIX.length).trim() || null };
  return { text: plainFactsEdit(raw).slice(0, 200), detail: null };
}

/** Everything the one page shows for a course, by its inquiry or (a course added by hand) by the course. null = not found. */
export async function coursePath(ref: { inquiryId?: string | null; courseId?: string | null }, viewer: Viewer, now: Date = new Date()): Promise<CoursePath | null> {
  const full = viewer.canSeeContactDetails;
  let inquiryId = ref.inquiryId || null;
  if (!inquiryId && ref.courseId) {
    inquiryId = (await prisma.courseInquiry.findFirst({ where: { builtCourseId: ref.courseId }, orderBy: { createdAt: 'desc' }, select: { id: true } }))?.id ?? null;
    if (!inquiryId) {
      // A course added by hand: no inquiry, so no brief, calls or notes list. The page shows its setup.
      const c = await prisma.course.findUnique({ where: { id: ref.courseId }, select: COURSE_SELECT });
      if (!c || !c.setup) return null;
      const stage: PathStage = c.active ? 'live' : 'setup';
      return {
        id: null, courseId: c.id, era: 'v2', name: c.name, town: townLabel(c.city, c.state), stage, status: null, statusLabel: null, closed: null, inOutreach: false,
        byHand: true, brief: null, calls: [], nextCallId: null, followUp: null, saidYesAt: null, summaryEmail: null, notes: null, emails: [], timeline: [] as TimelineItem[],
        course: { id: c.id, name: c.name, slug: c.slug, live: c.active, hasSetup: true, firstWentLiveAt: iso(c.firstWentLiveAt) },
        owner: full && c.operator ? { name: c.operator.name, email: c.operator.email } : null, launch: null, today: today(), seesContact: full, messageDraft: null,
        old: null, resubmit: null,
      };
    }
  }
  if (!inquiryId) return null;
  return inquiryPath(inquiryId, viewer, now);
}

async function inquiryPath(inquiryId: string, viewer: Viewer, now: Date) {
  const full = viewer.canSeeContactDetails;
  const inq = await prisma.courseInquiry.findUnique({
    where: { id: inquiryId },
    include: {
      contacts: { orderBy: [{ decisionMaker: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] },
      touches: { orderBy: { at: 'desc' }, take: 100 },
      calls: { where: { kind: 'discovery' }, orderBy: { scheduledAt: 'desc' }, take: 50 },
      events: { orderBy: { createdAt: 'desc' }, take: 150 },
      pipelineNotes: { orderBy: { createdAt: 'desc' }, take: 200 },
      pipelineEmails: { orderBy: { createdAt: 'desc' }, take: 100 },
    },
  });
  if (!inq) return null;
  const [summaryMail, course, sent] = await Promise.all([
    // The logged call's summary to the admin inbox (lib/call-form-server): the latest try, sent or failed.
    prisma.sentMessage.findFirst({ where: { inquiryId, kind: CALL_LOGGED_KIND }, orderBy: { createdAt: 'desc' }, select: { status: true, error: true, createdAt: true } }),
    inq.builtCourseId ? prisma.course.findUnique({ where: { id: inq.builtCourseId }, select: COURSE_SELECT }) : null,
    // Emails that name the inquiry. (The setup link and reminders name the course: the page reads those from the
    // setup itself, with when each link was opened and used.)
    prisma.sentMessage.findMany({ where: { inquiryId, status: 'sent', kind: { not: 'pipeline_email' } }, orderBy: { createdAt: 'desc' }, take: 50, select: { kind: true, createdAt: true } }),
  ]);
  // The old setup: its course was built by us from their sheet, or its sheet is out or back with no course built yet.
  // It opens this same page, with its sheet and the old setup's state (`old`, below).
  const era = setupEra({ status: inq.status, course: course ? { hasSetup: !!course.setup } : null });
  // A yes from before the inquiry was last closed does not count: a restored one starts over (saidYesMoment).
  const closedAt = inq.events.find(e => e.fromStatus !== e.toStatus && CLOSED_STATUSES.includes(e.toStatus))?.createdAt ?? null;
  const yesCalls = inq.calls.filter(c => c.result === 'said_yes');
  // The old setup sheet went out only once they had agreed to set up: for an old-era inquiry with no course yet, the
  // sheet going out counts as the yes, so the page offers what comes next (create the course, the new setup).
  const sheetOut = era === 'old' && !course ? inq.events.filter(e => e.fromStatus !== e.toStatus && OLD_SHEET_STATUSES.includes(e.toStatus)).map(e => e.createdAt) : [];
  const saidYesAt = saidYesMoment([inq.saidYesAt, ...inq.events.filter(e => (e.actorName ?? '').startsWith(SAID_YES_EVENT)).map(e => e.createdAt), ...yesCalls.map(c => c.completedAt ?? c.scheduledAt), ...sheetOut], closedAt);
  const stage = pathStage({ saidYes: !!saidYesAt, calls: inq.calls.map(c => ({ outcome: c.outcome, result: c.result === 'said_yes' && !saidYesAt ? null : c.result })), course: course ? { hasSetup: !!course.setup, live: course.active } : null });
  const closed = CLOSED_STATUSES.includes(inq.status) ? { reason: inq.closedReason === NOT_NOW_REASON ? NOT_NOW_REASON : (STATUS_LABEL[inq.status] ?? inq.status), recheckAt: iso(inq.snoozeUntil) } : null;

  const emailed = new Set(inq.pipelineEmails.map(e => e.callId).filter(Boolean));
  const calls = inq.calls.map(c => {
    const answers = parseCallAnswers(c.answersJson);
    const uid = calcomUidOf(c.createdBy);
    // The structured call form (Cam 2026-12-07). What was typed (short text, notes) is support and up; the picks and
    // numbers are a summary any pipeline login reads.
    const whole = validateForm(c.formJson);
    const shown = { ...whole, outcome: loggedOutcome(whole, c) ?? {} };
    const form = full ? shown : redactForm(shown);
    const agenda = AGENDA.map(a => ({ key: a.key, label: a.label, short: a.short, note: full ? (answers.items[a.key]?.note || summarize(a.key, answers.items[a.key]) || '') : '' }));
    // How it went in the form's words, only when the call log agrees (lib/call-form loggedOutcome).
    const went = loggedOutcome(whole, c);
    return {
      id: c.id, scheduledAt: c.scheduledAt.toISOString(), durationMin: c.durationMin, direction: c.direction, phone: full ? c.phone : '',
      outcome: c.outcome, result: c.result, resultLabel: went?.result ? FORM_RESULT_LABEL[went.result] : c.result === 'said_yes' ? 'Said yes' : c.result ? CALL_RESULT_LABEL[c.result as CallResult] ?? c.result : c.outcome === 'talked' ? 'Talked' : c.outcome === 'no_answer' ? 'No answer' : c.outcome === 'cancelled' ? 'Cancelled' : null,
      upcoming: c.outcome === 'scheduled', due: c.outcome === 'scheduled' && c.scheduledAt.getTime() <= now.getTime() + 15 * 60_000,
      nextStep: full ? c.nextStep : null, followUpAt: iso(c.followUpAt), notes: full ? c.notes : '', bookedByCourse: c.bookedByCourse,
      joinUrl: full ? c.meetingUrl : null, calcom: full && uid ? calcomManageLinks(uid) : null, attendee: full ? c.attendeeName : null,
      // The ONE call guide: the agenda's topics, each with its note (a detail captured the old way reads as the note).
      agenda,
      form, covered: coveredCount(whole),
      // One readable line per topic covered or captured: the timeline's record of the call, and the call summary.
      lines: formLines(form, Object.fromEntries(agenda.map(a => [a.key, a.note])), full),
      // Why it was not a fit, as picked; the note typed with it is support and up.
      reason: went?.reason ?? null, reasonNote: full ? went?.reasonNote ?? null : null,
      followUpSent: emailed.has(c.id),
    };
  });
  const scheduled = [...calls].filter(c => c.upcoming).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const nextCall = scheduled.length ? scheduled[0] : null;
  const lastLogged = calls.find(c => !c.upcoming && c.outcome !== 'cancelled') ?? null;
  const lastLoggedAt = lastLogged ? inq.calls.find(c => c.id === lastLogged.id)?.completedAt ?? null : null;
  const contactName = inq.firstName || inq.contactName || inq.contacts[0]?.name || '';

  // The follow-up waiting to be sent: the latest logged call with no email after it. Drafted from the call.
  // Not for a course still in outreach that has not talked to us (a call nobody answered): sendPathEmail refuses
  // that one, so no draft is offered. Its next outreach email is logged from the outreach panel.
  const mayEmail = inq.status !== LEAD_STATUS || inq.calls.some(c => c.outcome === 'talked');
  const followUp = full && lastLogged && !lastLogged.followUpSent && !closed && mayEmail ? {
    callId: lastLogged.id, to: inq.email,
    ...draftFollowUp({
      contactName, courseName: inq.courseName, result: lastLogged.result,
      // Topics covered, with the note typed under each. The picks and numbers stay off the email (it never states a
      // price or a policy): a topic with no note is named only.
      covered: lastLogged.lines.map(l => ({ topic: l.short, note: l.note })),
      nextStep: lastLogged.nextStep, followUpAt: lastLogged.followUpAt, nextCall: nextCall ? { scheduledAt: nextCall.scheduledAt, direction: nextCall.direction } : null,
      saidYes: !!saidYesAt, courseMade: !!course, linkDays: SETUP_V2_LINK_DAYS,
    }),
  } : null;

  const contacts = inq.contacts.length
    ? inq.contacts.map(c => ({ id: c.id, name: c.name, role: c.role, email: full ? c.email : '', phone: full ? c.phone : '', decides: c.decisionMaker, bestTime: c.bestTime }))
    : [{ id: null, name: inq.contactName, role: inq.contactTitle, email: full ? inq.email : '', phone: full ? inq.phone : '', decides: false, bestTime: '' }].filter(c => c.name || c.email);
  const briefCourse = { city: inq.city, state: inq.state, holes: inq.holes, website: inq.website, greenFeeRange: inq.greenFeeRange, currentBookingMethod: inq.currentBookingMethod };
  const old = era === 'old' ? await oldSetup(inq, course, full, now) : null;
  // The interest form filled in again while it is new or in review (MP-4e, kept on the one page by RETIRE-OLD-INQUIRY):
  // what they sent that differs from what is on file, to apply or dismiss (PATCH /api/admin/inquiries apply_resubmit /
  // dismiss_resubmit). It can carry an email or a phone, so support and up.
  const resent = full && !CLOSED_STATUSES.includes(inq.status) && (inq.status === 'pending' || inq.status === 'in_review') ? unreviewedResubmit(inq.events) : null;
  const resubmit = resent ? {
    at: resent.at.toISOString(), stored: !!resent.payload, verified: resent.payload?.verified !== false,
    diff: resent.payload ? diffResubmit(inq as unknown as Record<string, unknown>, resent.payload) : [],
  } : null;
  const booked = inq.events.find(e => /^Booked a demo|booked a call/i.test(e.actorName ?? ''));

  const timeline: TimelineItem[] = [
    { at: inq.createdAt.toISOString(), kind: 'inquiry' as const, text: inq.status === LEAD_STATUS || /outreach/i.test(inq.source ?? '') ? 'Added to outreach' : 'Inquiry received', detail: full && inq.source ? `From ${inq.source}` : null },
    // A reply line written with a page email (sendPathEmail) is that email, already on the timeline: not shown twice.
    ...inq.events.filter(e => !(e.actorName ?? '').startsWith(REPLY_EVENT_PREFIX) || !inq.pipelineEmails.some(m => !m.callId && Math.abs(m.createdAt.getTime() - e.createdAt.getTime()) < 120_000))
      .flatMap((e): TimelineItem[] => { const l = eventLine(e, full); return l ? [{ at: e.createdAt.toISOString(), kind: 'status', ...l }] : []; }),
    ...inq.touches.map((t): TimelineItem => ({ at: t.at.toISOString(), kind: 'touch', text: `${t.direction === 'in' ? 'They' : 'We'} ${t.channel === 'email' ? 'emailed' : t.channel === 'call' ? 'called' : t.channel === 'text' ? 'texted' : t.channel === 'visit' ? 'visited' : `made contact (${t.channel})`}`, detail: full ? t.note : null, by: full ? t.adminName : null })),
    ...calls.filter(c => !c.upcoming).map((c): TimelineItem => ({ at: c.scheduledAt, kind: 'call', text: `Call · ${c.resultLabel ?? 'logged'} · ${c.durationMin} min`, detail: full ? [c.nextStep ? `Next: ${c.nextStep}` : '', c.notes].filter(Boolean).join(' · ') || null : null, lines: [...c.lines.map(lineText), ...(c.reason ? [`Not a fit: ${c.reason}${c.reasonNote ? ` — ${c.reasonNote}` : ''}`] : [])] })),
    ...inq.pipelineEmails.map((e): TimelineItem => ({ at: e.createdAt.toISOString(), kind: 'email', text: full ? `Email sent: ${e.subject}` : 'Email sent', detail: full ? e.body : null, by: full ? e.sentByName : null })),
    ...sent.map((m): TimelineItem => ({ at: m.createdAt.toISOString(), kind: 'email', text: EMAIL_KIND[m.kind] ?? `Email sent (${m.kind.replace(/_/g, ' ')})` })),
    ...(full ? inq.pipelineNotes.map((n): TimelineItem => ({ at: n.createdAt.toISOString(), kind: 'note', text: 'Note', detail: n.body, by: n.authorName })) : []),
  ].sort(byNewest);

  return {
    id: inq.id, courseId: course?.id ?? null, era, name: inq.courseName || course?.name || 'Unnamed course', town: townLabel(inq.city, inq.state),
    stage, status: inq.status, statusLabel: STATUS_LABEL[inq.status] ?? inq.status, closed, inOutreach: inq.status === LEAD_STATUS, byHand: false,
    brief: {
      course: { ...briefCourse, kind: courseKind(inq.ownerType, inq.holes), ownerType: inq.ownerType, coursePhone: inq.coursePhone, address: inq.address, currentSoftware: inq.currentSoftware, softwareContractEnds: inq.softwareContractEnds, roundsPerYear: inq.roundsPerYear, season: inq.season, hasResidentPricing: inq.hasResidentPricing, hasProShop: inq.hasProShop, hasRange: inq.hasRange,
        // The interest form's own answers (the old record's "What they told us"): shown when given.
        zipCode: inq.zipCode, courseType: inq.courseType, teeTimesPerDay: inq.teeTimesPerDay, hasMemberPricing: inq.hasMemberPricing, hasCaddies: inq.hasCaddies,
        // Their own free text: support and up (the file's rule for what they wrote).
        pricingNotes: full ? inq.pricingNotes : '' },
      needs: needsRows(inq.needsJson), receivedAt: inq.createdAt.toISOString(),
      // What they wrote is their own free text (it can carry a name, a number or an address): support and up.
      contacts, source: inq.source, wrote: full ? inq.additionalNotes?.trim() || null : null, lookingFor: inq.lookingFor, booked: full ? booked?.actorName ?? null : null,
      fitTags: inq.fitTags, missing: missingBasics(briefCourse),
    },
    calls, nextCallId: nextCall?.id ?? null, followUp, saidYesAt: iso(saidYesAt),
    // Whether the last call's summary reached the admin inbox; why not is support and up.
    summaryEmail: summaryMail && lastLoggedAt && summaryMail.createdAt.getTime() >= lastLoggedAt.getTime() - 1000 ? { sent: summaryMail.status === 'sent', at: summaryMail.createdAt.toISOString(), error: full && summaryMail.status !== 'sent' ? summaryMail.error : null } : null,
    notes: full ? { older: inq.adminNotes?.trim() || null, list: inq.pipelineNotes.map(n => ({ id: n.id, body: n.body, authorName: n.authorName, createdAt: n.createdAt.toISOString() })) } : null,
    emails: full ? inq.pipelineEmails.map(e => ({ id: e.id, callId: e.callId, subject: e.subject, body: e.body, toEmail: e.toEmail, sentByName: e.sentByName, createdAt: e.createdAt.toISOString() })) : [],
    timeline,
    course: course ? { id: course.id, name: course.name, slug: course.slug, live: course.active, hasSetup: !!course.setup, firstWentLiveAt: iso(course.firstWentLiveAt) } : null,
    owner: full ? { name: inq.contactName, email: inq.email } : null,
    launch: inq.expectedLaunchAt ? inq.expectedLaunchAt.toISOString().slice(0, 10) : null, today: today(), seesContact: full,
    messageDraft: full ? draftMessage({ contactName, courseName: inq.courseName }) : null,
    old, resubmit,
  };
}

type OldInquiry = { id: string; status: string; createdAt: Date; detailsJson: string; courseType: string; snoozeUntil: Date | null };
type PathCourse = { id: string; active: boolean } | null;

/**
 * A course of the old setup-sheet era, on the one page (RETIRE-OLD-INQUIRY): the old record's facts that the page's
 * stages, brief, notes and timeline don't already carry. The sheet answers; where the old setup stands (status, days in
 * it, when the sheet went out and came back, the preview the course approved or asked changes to); and, for a built
 * course not yet live, the go-live gate it really has. A course with no CourseSetup row is gated by goLive() on exactly
 * two absolutes, Stripe connected and the Operator Agreement accepted (lib/course-golive goLiveGate), read here with the
 * same two calls, so `canGoLive` is never more hopeful than Set live. The rest (the sheet, the page approved, the
 * owner's email confirmed) never blocked and are shown as such.
 */
async function oldSetup(inq: OldInquiry, course: PathCourse, full: boolean, now: Date) {
  const events = await prisma.inquiryStatusEvent.findMany({ where: { inquiryId: inq.id }, orderBy: { createdAt: 'asc' }, select: { fromStatus: true, toStatus: true, actorName: true, createdAt: true } });
  const lastMove = (to: string) => [...events].reverse().find(e => e.fromStatus !== e.toStatus && e.toStatus === to)?.createdAt ?? null;
  const lastMark = (test: (a: string) => boolean) => [...events].reverse().find(e => test(e.actorName ?? ''))?.createdAt ?? null;
  let preview = null as null | { sentAt: string | null; decision: 'approved' | 'changes_requested' | null; approvedAt: string | null; changes: { label: string; detail: string | null }[] };
  let gate = null as null | { stripe: boolean; agreement: boolean; reader?: boolean; emailConfirmed: boolean; canGoLive: boolean };
  if (course) {
    preview = {
      sentAt: iso(lastMark(a => a.startsWith('Preview sent'))),
      decision: latestPageDecision(events),
      approvedAt: iso(lastMark(a => a === APPROVED_MARKER)),
      // What the course wrote about each change is its own free text: support and up (null below).
      changes: computeOpenChanges(events).map(c => ({ label: CATEGORY_LABEL[c.category] || c.category, detail: full ? c.detail : null })),
    };
    if (!course.active) {
      // The one reading of the gate every list shares (lib/old-golive: goLiveGate's two calls).
      const [g, op] = await Promise.all([
        oldGate(course.id),
        prisma.course.findUnique({ where: { id: course.id }, select: { operator: { select: { emailVerified: true } } } }),
      ]);
      // READER-LEND: `reader` only while a card reader is required (absent otherwise), and then it blocks too.
      gate = { stripe: g.stripe, agreement: g.agreement, ...(g.reader !== undefined ? { reader: g.reader } : {}), emailConfirmed: !!op?.operator?.emailVerified, canGoLive: g.stripe && g.agreement && g.reader !== false };
    }
  }
  return {
    status: inq.status, statusLabel: STATUS_LABEL[inq.status] ?? inq.status,
    daysInStage: daysSince(stageEnteredAt(inq.status, inq.createdAt, events), now),
    snoozedUntil: inq.snoozeUntil && inq.snoozeUntil.getTime() > now.getTime() ? inq.snoozeUntil.toISOString() : null,
    sheetSentAt: iso(lastMove('details_requested')), sheetBackAt: iso(lastMove('details_submitted')),
    sheet: sheetAnswers(inq.detailsJson, { courseType: inq.courseType, full }),
    preview, gate,
  };
}

type InquiryPath = NonNullable<Awaited<ReturnType<typeof inquiryPath>>>;
/** What the page reads. A course added by hand has no inquiry: no id, brief, status or notes list. */
export type CoursePath = Omit<InquiryPath, 'id' | 'brief' | 'status' | 'statusLabel'> & { id: string | null; brief: InquiryPath['brief'] | null; status: string | null; statusLabel: string | null };

/** The Inquiries list's first group: every open inquiry that wrote in, booked a demo or said yes, and has no course
 *  yet. (Courses still in outreach are the outreach list's; courses in setup, and inquiries mid-way through the
 *  old setup sheet, are Onboarding's.) */
export async function openInquiries(viewer: Viewer, now: Date = new Date()) {
  const rows = await prisma.courseInquiry.findMany({
    // Not one mid-way through the old setup sheet: that one is on Onboarding's old list, with its record.
    where: { status: { in: ACTIVE_STATUSES.filter(s => !OLD_SHEET_STATUSES.includes(s)) }, builtCourseId: null },
    orderBy: { createdAt: 'desc' }, take: 300,
    select: {
      id: true, courseName: true, city: true, state: true, source: true, createdAt: true, saidYesAt: true, contactName: true, nextFollowUpAt: true,
      calls: { where: { kind: 'discovery' }, select: { outcome: true, result: true, scheduledAt: true, completedAt: true } },
      events: { where: { OR: [{ actorName: { startsWith: SAID_YES_EVENT } }, { toStatus: { in: CLOSED_STATUSES } }] }, select: { createdAt: true, fromStatus: true, toStatus: true, actorName: true } },
    },
  });
  const ORDER: PathStage[] = ['yes', 'followup', 'call', 'lead'];
  return rows.map(r => {
    const closedAt = r.events.filter(e => e.fromStatus !== e.toStatus && CLOSED_STATUSES.includes(e.toStatus)).map(e => e.createdAt).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    const yes = saidYesMoment([r.saidYesAt, ...r.events.filter(e => (e.actorName ?? '').startsWith(SAID_YES_EVENT)).map(e => e.createdAt), ...r.calls.filter(c => c.result === 'said_yes').map(c => c.completedAt ?? c.scheduledAt)], closedAt);
    const stage = pathStage({ saidYes: !!yes, calls: r.calls.map(c => ({ outcome: c.outcome, result: c.result === 'said_yes' && !yes ? null : c.result })), course: null });
    const next = r.calls.filter(c => c.outcome === 'scheduled').sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime())[0] ?? null;
    return {
      id: r.id, courseName: r.courseName || 'Unnamed course', town: townLabel(r.city, r.state), source: r.source, stage,
      contact: viewer.canSeeContactDetails ? r.contactName : null, createdAt: r.createdAt.toISOString(),
      nextCallAt: iso(next?.scheduledAt), callDue: !!next && next.scheduledAt.getTime() <= now.getTime(), followUpAt: iso(r.nextFollowUpAt),
    };
  }).sort((a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage) || b.createdAt.localeCompare(a.createdAt));
}

// ─── Writes (manager+, each audited by the route) ────────────────────────────

export async function addPipelineNote(inquiryId: string, bodyRaw: unknown, admin: { id: string; name: string }) {
  const body = String(bodyRaw ?? '').replace(/\r\n/g, '\n').trim();
  if (!body) return fail(400, 'Write the note first.');
  if (body.length > NOTE_BODY_MAX) return fail(400, `Keep a note under ${NOTE_BODY_MAX.toLocaleString()} characters.`);
  const inq = await prisma.courseInquiry.findUnique({ where: { id: inquiryId }, select: { id: true } });
  if (!inq) return fail(404, 'That course is not on the list any more.');
  const note = await prisma.pipelineNote.create({ data: { inquiryId, body, authorId: admin.id, authorName: admin.name } });
  return { ok: true as const, note: { id: note.id, body: note.body, authorName: note.authorName, createdAt: note.createdAt.toISOString() } };
}

/** They said yes. A course still in outreach is handed over (the existing Said yes: lead → in_review, needs an
 *  email); any other open inquiry just gets the moment stamped. Once only. */
export async function markSaidYes(inquiryId: string, adminName: string, givenEmail?: unknown) {
  const inq = await prisma.courseInquiry.findUnique({ where: { id: inquiryId }, select: { status: true, saidYesAt: true, builtCourseId: true } });
  if (!inq) return fail(404, 'That course is not on the list any more.');
  if (CLOSED_STATUSES.includes(inq.status)) return fail(409, 'This course is closed — restore it first.');
  if (inq.builtCourseId) return fail(409, 'This course is already in setup.');
  if (inq.status === LEAD_STATUS) {
    const r = await saidYes(inquiryId, adminName, givenEmail);
    if (!r.ok) return r;
    return { ok: true as const };
  }
  // Once per time it is open: a yes stamped before the inquiry was last closed no longer counts, so it is said again.
  const closedAt = await lastClosedAt(inquiryId);
  if (!saidYesMoment([inq.saidYesAt], closedAt)) {
    await logEvent(inquiryId, inq.status, `${SAID_YES_EVENT} — by ${adminName}`);
    await stampSaidYes(inquiryId);
  }
  return { ok: true as const };
}

/** Book a call from the page: any open inquiry, and a course still in outreach. The call guide is the whole agenda. */
export async function scheduleCall(inquiryId: string, body: Record<string, unknown>, adminName: string) {
  const inq = await prisma.courseInquiry.findUnique({ where: { id: inquiryId }, select: { status: true, phone: true, email: true, contactName: true, firstName: true, courseName: true } });
  if (!inq) return fail(404, 'That course is not on the list any more.');
  if (!(CALL_STATUSES as readonly string[]).includes(inq.status)) return fail(409, 'This course is closed — restore it before booking a call.');
  // One call on the calendar at a time: the page shows one call guide, for the next call.
  const booked = await prisma.call.findFirst({ where: { inquiryId, kind: 'discovery', outcome: 'scheduled' }, orderBy: { scheduledAt: 'asc' }, select: { scheduledAt: true } });
  if (booked) return fail(409, `A call is already booked for ${fmtWhen(booked.scheduledAt)}. Log it before booking the next one.`);
  const scheduledAt = new Date(String(body.scheduledAt ?? ''));
  if (Number.isNaN(scheduledAt.getTime())) return fail(400, 'Pick a date and time for the call.');
  if (scheduledAt.getTime() < Date.now() - 86_400_000 || scheduledAt.getTime() > Date.now() + 366 * 86_400_000) return fail(400, 'Pick a time in the next year.');
  const durationMin = Math.max(5, Math.min(240, Number(body.durationMin) || 30));
  const direction = body.direction === 'they_call' ? 'they_call' : 'we_call';
  const phone = String(body.phone ?? inq.phone ?? '').replace(/[^0-9+()\-. x]/g, '').trim().slice(0, 40);
  // OUTREACH-LOCK: a course that has not engaged with us gets no email while contact is off; the call is still booked.
  // Decided before the call row is written, so a failed check never leaves a booked call behind a 500.
  const wantsEmail = body.emailContact === true && !!inq.email && EMAIL_RE.test(inq.email);
  let lockedOut: string | null = null;
  if (wantsEmail) try { await assertMayEmailCourse(inquiryId); } catch (err) { if (!(err instanceof OutreachLockedError)) throw err; lockedOut = err.message; }
  const call = await prisma.call.create({ data: { kind: 'discovery', inquiryId, scheduledAt, durationMin, direction, phone, agendaJson: JSON.stringify(AGENDA.map(a => a.key)), createdBy: adminName } });
  await logEvent(inquiryId, inq.status, `Call booked for ${fmtWhen(scheduledAt)} by ${adminName}`);
  let emailSent: boolean | null = null; let emailError: string | null = null;
  if (wantsEmail && lockedOut) { emailSent = false; emailError = lockedOut; }
  else if (wantsEmail && inq.email) {
    try {
      await sendCallScheduledEmail({ contactName: inq.firstName || inq.contactName, email: inq.email, courseName: inq.courseName, scheduledAt, durationMin, direction, phone, agendaLabels: [] });
      emailSent = true;
    } catch (err) { emailSent = false; emailError = err instanceof Error ? err.message : 'send failed'; }
  }
  return { ok: true as const, callId: call.id, emailSent, emailError };
}

/** Send an email written on the page (the after-call follow-up when callId is given). The email goes first; the
 *  record is written only once it has gone, so the timeline never shows an email that was not sent. */
export async function sendPathEmail(inquiryId: string, body: Record<string, unknown>, admin: { id: string; name: string }) {
  const v = validateEmail(body);
  if ('error' in v) return fail(400, v.error);
  const inq = await prisma.courseInquiry.findUnique({ where: { id: inquiryId }, select: { status: true, email: true } });
  if (!inq) return fail(404, 'That course is not on the list any more.');
  if (CLOSED_STATUSES.includes(inq.status)) return fail(409, 'This course is closed — restore it first.');
  if (!inq.email || !EMAIL_RE.test(inq.email)) return fail(400, 'This course has no email address — add one in the brief first.');
  // A course still in outreach has not asked to hear from us: outreach emails go out from the Outreach lane and are
  // logged as touches. Once we have talked on a call, the follow-up to that call may go from here.
  if (inq.status === LEAD_STATUS && !(await prisma.call.count({ where: { inquiryId, kind: 'discovery', outcome: 'talked' } }))) {
    return fail(409, 'This course is still in outreach and has not talked to us yet. Log outreach emails as sent instead.');
  }
  const callId = typeof body.callId === 'string' && body.callId ? body.callId : null;
  if (callId && !(await prisma.call.count({ where: { id: callId, inquiryId } }))) return fail(404, 'That call is not on this course.');
  // One follow-up per call: a second press, or a second tab, never sends it twice.
  if (callId && (await prisma.pipelineEmail.count({ where: { inquiryId, callId } }))) return fail(409, 'The follow-up for that call has already been sent — refresh.');
  // OUTREACH-LOCK: whatever its status, a course that has not engaged with us is emailed only while contact is on.
  try { await assertMayEmailCourse(inquiryId); } catch (err) { if (err instanceof OutreachLockedError) return fail(409, err.message); throw err; }
  try {
    await sendPipelineEmail({ inquiryId, to: inq.email, subject: v.subject, body: v.body, adminName: admin.name });
  } catch (err) {
    return fail(502, `The email didn’t send (${err instanceof Error ? err.message : 'unknown error'}). Nothing was recorded — try again.`);
  }
  const row = await prisma.pipelineEmail.create({ data: { inquiryId, callId, toEmail: inq.email, subject: v.subject, body: v.body, sentById: admin.id, sentByName: admin.name } });
  // A plain email (Write to them, the old record's Reply): the ledger line the old reply wrote, which is what tells the
  // pipeline the ball is with them now (queueSignal: "Replied — waiting on them"). The timeline shows the email itself.
  if (!callId) await logEvent(inquiryId, inq.status, `${REPLY_EVENT_PREFIX} by ${admin.name}`);
  return { ok: true as const, id: row.id, sentTo: inq.email };
}

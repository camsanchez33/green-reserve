// @brain inquiry-statuses
// @brain whose-move-is-it
// Single source of truth for what every inquiry status means and which pipeline
// segment it belongs to. Used by /admin/inquiries (list + funnel), the inquiry
// detail page, the Overview strip, and the action queue — so counts can never
// disagree and no status can silently fall off the pipeline (A-02c).


export type InquiryStatus =
  | 'lead' | 'pending' | 'in_review' | 'details_requested' | 'details_submitted'
  | 'building' | 'live' | 'rejected' | 'archived';

// Statuses that count as "in the active pipeline" (not live, not archived/rejected).
export const ACTIVE_STATUSES: InquiryStatus[] = [
  'pending', 'in_review', 'details_requested', 'details_submitted', 'building',
];

export const ARCHIVED_STATUSES: InquiryStatus[] = ['rejected', 'archived'];

// A-02d "alive vs closed never mix": every inquiry is either somewhere on
// the funnel (ALIVE) or out of the pipeline for good (CLOSED — rejected or
// archived-via-the-lifecycle-parity-law). "All" means every ALIVE inquiry
// (the funnel total) — closed records live only in the Closed tab.
export const ALIVE_STATUSES: InquiryStatus[] = [...ACTIVE_STATUSES, 'live'];

// AW-6c (Cam 2026-10-21: "one pipeline"): a lead is a course WE added — a
// cold call, a referral — that has not inquired or talked to us yet. It is
// deliberately in none of the lists above: the public interest form, Cal.com,
// the call-invite page, the action queue and Today all read those lists, so a
// lead never matches a submission, gets an email or counts as onboarding. On
// a lead the admin route allows only LEAD_ACTIONS; "Move to Talking" turns it
// into an ordinary in_review inquiry.
export const LEAD_STATUS = 'lead' as const;
// Inquiries data (Cam 2026-11-17): calcom_link too — "Send Cal.com link" on a course in outreach. It only
// returns the booking link (no email is sent); the lead keeps its status when it books.
export const LEAD_ACTIONS = ['start_talking', 'add_note', 'snooze', 'reject', 'add_touch', 'calcom_link'] as const;

/** Inquiries data: the statuses that can hold a discovery call — every open one, and a course in outreach. */
export const CALL_STATUSES: InquiryStatus[] = [...ALIVE_STATUSES, LEAD_STATUS];

// ADMIN-REDO Business analytics: the outreach log (OutreachTouch). One list, read by the route and the page.
export const TOUCH_CHANNELS = ['email', 'call', 'text', 'in_person'] as const;
export const TOUCH_DIRECTIONS = ['out', 'in'] as const;
export type TouchChannel = typeof TOUCH_CHANNELS[number];
export type TouchDirection = typeof TOUCH_DIRECTIONS[number];

// Every status the app knows about. Anything outside this set is "unmapped" —
// a bug, not a silent omission.
export const KNOWN_STATUSES: InquiryStatus[] = [LEAD_STATUS, ...ACTIVE_STATUSES, 'live', ...ARCHIVED_STATUSES];

export const STATUS_DOT_MAP: Record<string, string> = {
  lead: 'neutral', pending: 'warn', in_review: 'neutral', details_requested: 'neutral',
  details_submitted: 'neutral', building: 'warn', live: 'ok', rejected: 'bad', archived: 'neutral',
};

export const STATUS_LABEL: Record<string, string> = {
  lead: 'Lead', pending: 'Pending', in_review: 'In Review', details_requested: 'Sheet Sent',
  details_submitted: 'Sheet In', building: 'Building', live: 'Live', rejected: 'Rejected',
  archived: 'Archived',
};

// The funnel: every active/live status maps to EXACTLY one segment, in stage
// order. If a new status is ever introduced, it must be added here or the
// completeness check below will flag it.
export const FUNNEL_SEGMENTS = [
  { key: 'new', label: 'New', statuses: ['pending'] as InquiryStatus[] },
  { key: 'in-review', label: 'In review', statuses: ['in_review'] as InquiryStatus[] },
  { key: 'sheet-sent', label: 'Sheet sent', statuses: ['details_requested'] as InquiryStatus[] },
  { key: 'sheet-in', label: 'Sheet in', statuses: ['details_submitted'] as InquiryStatus[] },
  { key: 'building', label: 'Building', statuses: ['building'] as InquiryStatus[] },
  { key: 'live', label: 'Live', statuses: ['live'] as InquiryStatus[] },
] as const;

export function statusToSegmentKey(status: string): string | null {
  for (const seg of FUNNEL_SEGMENTS) {
    if ((seg.statuses as readonly string[]).includes(status)) return seg.key;
  }
  return null;
}

// ─── "Your move" ─────────────────────────────────────────────────────────────
// "Your move" = this inquiry is waiting on US, not on the course. Two things
// that has to get right, both of which it previously got wrong:
//
// 1. HOW LONG IT HAS SAT. The stall thresholds measure time in the CURRENT
//    stage, so they need the moment the inquiry entered that stage. Callers
//    passed `updatedAt` — but CourseInquiry.updatedAt moves on EVERY write, so
//    saving an admin note or fixing a typo reset the clock and made a
//    three-week-old stalled inquiry look like it arrived today. The event
//    ledger is the only honest record of when a stage began.
//
// 2. WHOSE TURN IT IS IN `building`. That was unconditionally "your move",
//    which is true only until the preview goes out. After that the ball is in
//    the course's court, yet every waiting-on-them inquiry kept sitting in the
//    queue as if it needed work — the exact noise that makes a queue stop
//    being read.
const PENDING_STALL_DAYS = 3;    // pending/in_review — "waiting on us"
const OLD_GOLIVE_STALL_DAYS = 5; // building, old setup — waiting on the owner's Stripe or agreement (RETIRE-OLD-INQUIRY)

// The subset of an InquiryStatusEvent these derivations read. Structurally
// compatible with change-requests' own event shape, so the same rows feed both
// and there is no second definition of "whose move is it" to drift.
export type InquiryEventLike = {
  fromStatus: string;
  toStatus: string;
  actorName: string | null;
  createdAt: string | Date;
};

/**
 * When the inquiry entered the stage it is in NOW.
 *
 * The last real transition into the current status. Self-loop events
 * (fromStatus === toStatus) are markers, not transitions — "Preview sent by
 * X", "Course approved their page", a changes-requested payload — and counting
 * them would restart the stage clock every time one was written, which is the
 * same bug as trusting updatedAt.
 *
 * Falls back to createdAt: an inquiry still in its birth status ('pending')
 * has no transition event, and createdAt is the right answer for it anyway.
 */
export function stageEnteredAt(
  status: string,
  createdAt: string | Date,
  events: InquiryEventLike[] | undefined,
): Date {
  let entered: Date | null = null;
  for (const ev of events || []) {
    if (ev.toStatus !== status || ev.fromStatus === ev.toStatus) continue;
    const at = new Date(ev.createdAt);
    if (!entered || at.getTime() > entered.getTime()) entered = at;
  }
  return entered || new Date(createdAt);
}

/** Whole days elapsed since `from`, floored at 0. */
export function daysSince(from: Date, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - from.getTime()) / 86400000));
}

/** The event the admin's Reply writes (actorName "Replied by email by <name>"). */
export const REPLY_EVENT_PREFIX = 'Replied by email';

function lastEventStarting(events: InquiryEventLike[], prefix: string): InquiryEventLike | null {
  let latest: InquiryEventLike | null = null;
  for (const ev of events) {
    if (!ev.actorName?.startsWith(prefix)) continue;
    if (!latest || new Date(ev.createdAt).getTime() > new Date(latest.createdAt).getTime()) latest = ev;
  }
  return latest;
}

/** How deep in the funnel a status sits. Deeper = closer to revenue, so it
 *  wins ties in the queue. -1 for anything off the funnel (closed). */
export function stageDepth(status: string): number {
  return FUNNEL_SEGMENTS.findIndex(s => (s.statuses as readonly string[]).includes(status));
}

// Written by POST /api/inquiries when a course fills the interest form for an
// inquiry that is already alive (MP-4a's duplicate guard). Exported so the
// writer and every reader share one string — a magic literal in two files is
// a silent break waiting for a typo.
export const RESUBMIT_ACTOR = 'Course submitted the interest form again';

// MP-4e. A swallowed re-submission used to record only that it happened, so a
// course correcting its phone number or its own name got a timeline entry and
// nothing else — the correction was thrown away. The payload now rides in the
// event, encoded after this prefix.
//
// This is JSON stuffed into actorName, the same debt the change-request loop
// carries. It is the established pattern here and it needs no migration, but
// it belongs in a real table alongside the ChangeRequest migration — one
// reworded log line breaks any of it.
export const RESUBMIT_PREFIX = `${RESUBMIT_ACTOR}::`;

// Written when the founder has looked at a re-submission (applied part of it,
// or decided none of it was worth keeping). Re-submissions before this marker
// are history; only later ones still demand attention.
export const RESUBMIT_REVIEWED_ACTOR = 'Re-submission reviewed';

// Exactly the intake fields a re-submission can carry. This is also the
// allow-list the apply action writes through — a payload cannot reach status,
// adminNotes, or anything else it has no business touching.
export type ResubmitPayload = {
  /** Security (IF-1 review): true only when the re-submission came from the email on file.
   *  Unverified payloads carry no email/phone, so a stranger who knows a course's
   *  name + town cannot steer outreach to themselves through the admin's diff. */
  verified?: boolean;
  contactName?: string; contactTitle?: string; email?: string; phone?: string;
  courseName?: string; address?: string; city?: string; state?: string; zipCode?: string;
  website?: string; courseType?: string; currentBookingMethod?: string; teeTimesPerDay?: number | null;
  greenFeeRange?: string; pricingNotes?: string; additionalNotes?: string;
  lookingFor?: string[];
};

export const RESUBMIT_FIELDS: (keyof ResubmitPayload)[] = [
  'courseName', 'contactName', 'contactTitle', 'email', 'phone', 'website',
  'address', 'city', 'state', 'zipCode', 'courseType', 'currentBookingMethod', 'teeTimesPerDay',
  'greenFeeRange', 'lookingFor', 'pricingNotes', 'additionalNotes',
];

export const RESUBMIT_FIELD_LABEL: Record<string, string> = {
  courseName: 'Course name', contactName: 'Contact name', contactTitle: 'Title',
  email: 'Email', phone: 'Phone', website: 'Website', address: 'Address',
  city: 'City', state: 'State', zipCode: 'ZIP', courseType: 'Course type',
  currentBookingMethod: 'Booking method today',
  teeTimesPerDay: 'Tee times per day', greenFeeRange: 'Green fees',
  lookingFor: 'Looking for', pricingNotes: 'Pricing notes', additionalNotes: 'Additional notes',
};

export function encodeResubmit(payload: ResubmitPayload): string {
  return RESUBMIT_PREFIX + JSON.stringify(payload);
}

export function decodeResubmit(actorName: string | null | undefined): ResubmitPayload | null {
  if (!actorName?.startsWith(RESUBMIT_PREFIX)) return null;
  try {
    const parsed = JSON.parse(actorName.slice(RESUBMIT_PREFIX.length));
    return parsed && typeof parsed === 'object' ? parsed as ResubmitPayload : null;
  } catch {
    // A malformed payload is still a real re-submission — the event counts,
    // there is just nothing to diff.
    return null;
  }
}

/** Display value for one field, on either side of the diff. */
function fieldText(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  if (Array.isArray(v)) return v.join(', ');
  return String(v);
}

/**
 * What the re-submission would change. Only fields the course actually filled
 * in are considered — a blank on the new form is silence, not a request to
 * erase what is on file.
 */
export function diffResubmit(
  current: Record<string, unknown>,
  submitted: ResubmitPayload,
): { field: string; label: string; from: string; to: string }[] {
  const out: { field: string; label: string; from: string; to: string }[] = [];
  for (const field of RESUBMIT_FIELDS) {
    const to = fieldText(submitted[field]);
    if (!to) continue;
    const from = fieldText(current[field]);
    if (from.trim().toLowerCase() === to.trim().toLowerCase()) continue;
    out.push({ field, label: RESUBMIT_FIELD_LABEL[field] || field, from, to });
  }
  return out;
}

/** The most recent re-submission the founder has not yet dealt with. */
export function unreviewedResubmit(
  events: InquiryEventLike[] | null | undefined,
): { at: Date; payload: ResubmitPayload | null } | null {
  let reviewedAt = 0;
  for (const ev of events || []) {
    if (ev.actorName?.startsWith(RESUBMIT_REVIEWED_ACTOR)) {
      reviewedAt = Math.max(reviewedAt, new Date(ev.createdAt).getTime());
    }
  }
  let latest: InquiryEventLike | null = null;
  for (const ev of events || []) {
    if (!ev.actorName?.startsWith(RESUBMIT_ACTOR)) continue;
    const at = new Date(ev.createdAt).getTime();
    if (at <= reviewedAt) continue;
    if (!latest || at > new Date(latest.createdAt).getTime()) latest = ev;
  }
  if (!latest) return null;
  return { at: new Date(latest.createdAt), payload: decodeResubmit(latest.actorName) };
}

// MP-4c vocabularies. Defined once so the admin UI's options and the API's
// validation can never drift into "the dropdown offers a value the server
// rejects" — and so the answers stay countable instead of becoming free text
// nobody can aggregate. Both are nullable in the schema: "not recorded" is an
// honest state and must not masquerade as a category.
export const INQUIRY_SOURCES = [
  // 'Demo booking' (UI-H-1): opened by the Cal.com webhook from a homepage "Book a demo".
  'Inbound form', 'Demo booking', 'Cold outreach', 'Referral', 'Event or conference', 'Partner', 'Other',
] as const;

export const CLOSED_REASONS = [
  'Price', 'Timing — not ready', 'Uses another platform', 'Never responded',
  'Not a fit', 'Duplicate', 'Other',
  // Inquiries data (Cam 2026-11-17): outreach "Not now" — closed with a recheck date (lib/outreach NOT_NOW_REASON).
  'Not now',
] as const;


/**
 * Everything the work queue needs to know about one inquiry, from one pass
 * over its event ledger.
 *
 * `waitingOn` is whose court the ball is in. `yourMove` is whether it needs
 * action NOW — those are different questions: a lead that arrived an hour ago
 * is waiting on us but is not yet due. `pressureDays` is how far past due it
 * is (negative = not due yet), and it is the queue's ranking number.
 */
export type QueueSignal = {
  status: string;
  enteredAt: Date;
  waitingOn: 'us' | 'them' | 'snoozed' | 'none';
  yourMove: boolean;
  pressureDays: number;
  reason: string;
  resubmits: number;
};

/**
 * The shape the queue reads. Taking the inquiry itself rather than four loose
 * arguments is deliberate: MP-4c added snooze and follow-up dates, and an
 * object means a caller that forgets to pass them fails to compile instead of
 * silently ranking against a stale rulebook.
 */
export type QueueInput = {
  status: string;
  createdAt: string | Date;
  events?: InquiryEventLike[] | null;
  snoozeUntil?: string | Date | null;
  nextFollowUpAt?: string | Date | null;
  /** IC-1: discovery calls on the books. */
  calls?: { scheduledAt: string | Date; outcome: string; bookedByCourse?: boolean }[] | null;
  /** SC-3 §2: when the "pick a call time" link went out (null = never). */
  callInviteSentAt?: string | Date | null;
  /** One page per course (Cam 2026-12-04): the course is of the new setup (no course built yet, or its course has a
   *  CourseSetup row). The owner sets it up themselves, so there is no setup sheet and no preview to send:
   *  the callers that know (lib/new-setup newSetupOf) pass it; left out, the old rules apply unchanged. */
  newSetup?: boolean;
  /** RETIRE-OLD-INQUIRY: for a course of the old setup-sheet era not yet live, the go-live gate it really has
   *  (lib/old-golive; goLive() checks exactly these two). Left out: not known, and the step says to look. */
  oldGate?: OldGate | null;
};

/** goLive()'s two absolutes for a course with no CourseSetup row (lib/old-golive reads them), and READER-LEND's card
 *  reader: `reader` is absent while no reader is required (READER_REQUIRED off, or a test course). */
export type OldGate = { stripe: boolean; agreement: boolean; live?: boolean; reader?: boolean };
/** What an old-era course still waits on to go live, in words ("Stripe and the agreement"), or null when nothing. */
export function oldGateWaiting(g: OldGate): string | null {
  const w = [!g.stripe ? 'Stripe' : '', !g.agreement ? 'the agreement' : '', g.reader === false ? 'the card reader' : ''].filter(Boolean);
  return w.length ? w.join(' and ') : null;
}

const shortDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
import { overdueCall, nextCall, isSameEasternDay, fmtCallClock, fmtCallTime } from './inquiry-call';

export function queueSignal(inq: QueueInput, now: Date = new Date()): QueueSignal {
  const { status, createdAt } = inq;
  const evs = inq.events || [];
  const enteredAt = stageEnteredAt(status, createdAt, evs);
  const inStage = daysSince(enteredAt, now);
  // Only re-submissions since this stage began count. One from three stages
  // ago was already answered by moving the inquiry forward.
  // startsWith, not equality: the event carries what was submitted after the
  // marker so a swallowed duplicate can be told apart from an over-eager guard.
  //
  // A re-submission the founder has already looked at must stop forcing "your
  // move" — otherwise reviewing one is impossible and the inquiry stays hot
  // for ever (MP-4e).
  let reviewedAt = 0;
  for (const e of evs) {
    if (e.actorName?.startsWith(RESUBMIT_REVIEWED_ACTOR)) {
      reviewedAt = Math.max(reviewedAt, new Date(e.createdAt).getTime());
    }
  }
  const resubmits = evs.filter(e => {
    if (!e.actorName?.startsWith(RESUBMIT_ACTOR)) return false;
    const at = new Date(e.createdAt).getTime();
    return at >= enteredAt.getTime() && at > reviewedAt;
  }).length;
  const base = { status, enteredAt, resubmits };

  if (status === 'live' || (ARCHIVED_STATUSES as readonly string[]).includes(status)) {
    return { ...base, waitingOn: 'none', yourMove: false, pressureDays: 0,
      reason: status === 'live' ? 'Live' : 'Closed' };
  }

  // MP-4c: a snooze is a decision ("the GM said call after Labor Day"), so it
  // suppresses the whole queue verdict — except when the course itself gets
  // back in touch, which is exactly the news the snooze was betting against.
  const snoozeUntil = inq.snoozeUntil ? new Date(inq.snoozeUntil) : null;
  if (snoozeUntil && snoozeUntil.getTime() > now.getTime() && resubmits === 0) {
    return { ...base, waitingOn: 'snoozed', yourMove: false,
      // Ranked below everything live, furthest-out snooze last.
      pressureDays: -daysSince(now, snoozeUntil),
      reason: `Snoozed until ${shortDate(snoozeUntil)}` };
  }

  // AW-6c: a lead is waiting on us, but nothing is due — it never nags.
  if (status === LEAD_STATUS) {
    return { ...base, waitingOn: 'us', yourMove: false, pressureDays: -1, reason: 'Lead — not in touch yet' };
  }

  // IC-1 §4: calls, applied after snooze and before the stage-stall clocks.
  // An overdue call is your move (log it); a call today is your move (make
  // it); a call on the books suppresses the stage stall the way a snooze does
  // — a lead with a call scheduled is not stalled.
  const calls = inq.calls || [];
  const overdue = overdueCall(calls, now);
  if (overdue && resubmits === 0) {
    return { ...base, waitingOn: 'us', yourMove: true, pressureDays: daysSince(new Date(overdue.scheduledAt), now),
      reason: `Log the call from ${shortDate(new Date(overdue.scheduledAt))}` };
  }
  const upcoming = nextCall(calls, now);
  if (upcoming && resubmits === 0) {
    const at = new Date(upcoming.scheduledAt);
    if (isSameEasternDay(at, now)) {
      return { ...base, waitingOn: 'us', yourMove: true, pressureDays: 0, reason: `Call today · ${fmtCallClock(at)}` };
    }
    return { ...base, waitingOn: 'them', yourMove: false, pressureDays: -daysSince(now, at), reason: `Call ${fmtCallTime(at)}` };
  }

  // SC-3 §2: a booking link sent and unanswered for 5+ days is a lead going
  // cold, not a lead waiting on us — so it is your move.
  if (inq.callInviteSentAt && resubmits === 0 && (status === 'pending' || status === 'in_review')
      && !calls.some(c => c.outcome === 'scheduled' || c.outcome === 'talked')) {
    const sentDays = daysSince(new Date(inq.callInviteSentAt), now);
    if (sentDays >= 5) {
      return { ...base, waitingOn: 'us', yourMove: true, pressureDays: sentDays, reason: `Invite sent ${sentDays} days ago, no time picked` };
    }
  }

  const signal = ((): Omit<QueueSignal, 'status' | 'enteredAt' | 'resubmits'> => {
    // RETIRE-OLD-INQUIRY (Cam 2026-12-06): the old setup sheet is retired. An inquiry with its sheet out or back and no
    // course yet moves to the new setup: its page offers Create course and send setup link, which is ours to do.
    if (status === 'details_submitted' || status === 'details_requested') {
      return { waitingOn: 'us', yourMove: true, pressureDays: inStage,
        reason: status === 'details_submitted' ? 'Old setup sheet back — create the course and send the setup link' : 'Old setup sheet out — create the course and send the setup link' };
    }

    if (status === 'building' && inq.newSetup) {
      // The owner is setting the course up themselves; Onboarding tracks it and says when it is ready to go live.
      return { waitingOn: 'them', yourMove: false, pressureDays: -1, reason: 'In setup — the owner is setting up their course' };
    }
    if (status === 'building') {
      // RETIRE-OLD-INQUIRY: a course built from the old sheet goes live through Set live like every course, gated on
      // Stripe and the agreement only (the preview loop is retired). Its page says what blocks, with Send a reminder.
      const g = inq.oldGate;
      if (!g) return { waitingOn: 'us', yourMove: true, pressureDays: inStage, reason: 'Built from the old sheet — see what blocks going live' };
      // Its course is already live (the inquiry's status lags): nothing to do, never "set it live".
      if (g.live) return { waitingOn: 'none', yourMove: false, pressureDays: 0, reason: 'Live' };
      const waiting = oldGateWaiting(g);
      if (!waiting) return { waitingOn: 'us', yourMove: true, pressureDays: inStage, reason: 'Nothing blocking — set it live' };
      return { waitingOn: 'them', yourMove: inStage > OLD_GOLIVE_STALL_DAYS, pressureDays: inStage - OLD_GOLIVE_STALL_DAYS,
        reason: `Waiting on ${waiting} to go live` };
    }

    // Cam 2026-10-26 ("who would it be waiting on"): once we have replied, the
    // ball is with them until they go quiet for PENDING_STALL_DAYS.
    // Only a reply in this stage counts (as with resubmits); a talked call answers the question too.
    const reply = lastEventStarting(evs.filter(e => new Date(e.createdAt).getTime() >= enteredAt.getTime()), REPLY_EVENT_PREFIX);
    const talked = (inq.calls || []).some(c => c.outcome === 'talked');
    if (reply && !talked) {
      const since = daysSince(new Date(reply.createdAt), now);
      return { waitingOn: 'them', yourMove: since > PENDING_STALL_DAYS, pressureDays: since - PENDING_STALL_DAYS,
        reason: since < 1 ? 'Replied today — waiting on them' : `Replied ${since}d ago — no answer yet` };
    }
    // A new question nobody has answered is our move from the moment it arrives.
    if (status === 'pending' && !reply && !talked) {
      return { waitingOn: 'us', yourMove: true, pressureDays: inStage,
        reason: inStage < 1 ? 'New question — reply' : `New question, unanswered for ${inStage}d` };
    }

    // in_review — ours to work through.
    return { waitingOn: 'us', yourMove: inStage > PENDING_STALL_DAYS,
      pressureDays: inStage - PENDING_STALL_DAYS,
      reason: `${status === 'pending' ? 'Open' : 'In review'} for ${inStage}d` };
  })();

  // A course that fills the form again is asking for attention, whatever
  // stage it is in and whoever we thought the ball was with.
  if (resubmits > 0) {
    return { ...base, ...signal, waitingOn: 'us', yourMove: true,
      reason: resubmits === 1
        ? 'Submitted the interest form again — they are waiting on us'
        : `Submitted the interest form ${resubmits} more times — they are waiting on us` };
  }

  // MP-4c: a follow-up date is a promise the founder made to himself. Once it
  // lands, this is your move no matter what the stage clock says — and it
  // outranks the stage clock only when it is the more overdue of the two, so
  // a kept promise can never bury a genuinely rotting inquiry.
  const followUp = inq.nextFollowUpAt ? new Date(inq.nextFollowUpAt) : null;
  if (followUp && followUp.getTime() <= now.getTime()) {
    const over = daysSince(followUp, now);
    const winsOnPressure = over >= signal.pressureDays;
    return { ...base, ...signal, waitingOn: 'us', yourMove: true,
      pressureDays: Math.max(over, signal.pressureDays),
      reason: winsOnPressure
        ? (over < 1 ? 'Follow-up due today' : `Follow-up was due ${over}d ago`)
        : signal.reason };
  }

  return { ...base, ...signal };
}

/**
 * Queue order: most overdue first, then the deepest stage (closest to
 * revenue), then whoever has been sitting there longest.
 */
export function compareQueue(a: QueueSignal, b: QueueSignal): number {
  // Parked work sorts below live work, always. Without this tier a two-day
  // snooze (-2) and a day-old lead (-2) collide, and the two states have
  // nothing to do with each other — one is a decision, one is a clock.
  const snoozed = Number(a.waitingOn === 'snoozed') - Number(b.waitingOn === 'snoozed');
  if (snoozed !== 0) return snoozed;
  if (a.pressureDays !== b.pressureDays) return b.pressureDays - a.pressureDays;
  const depth = stageDepth(b.status) - stageDepth(a.status);
  if (depth !== 0) return depth;
  return a.enteredAt.getTime() - b.enteredAt.getTime();
}


// AW-6a (Cam 2026-10-21): the Inquiries board. Four stages, in Cam's words —
// Lead → Talking → Setting up → Live (Lead since AW-6c) — over the
// existing statuses, which stay as they are underneath: a card in "Setting up"
// still knows whether the sheet is out, in, or the course is being built, and
// says so in its next step. Client-safe: no database, no server imports.
import { saidYesMoment, CLOSED_STATUSES } from './course-path';
import { queueSignal, type QueueInput, type QueueSignal } from './inquiry-status';
import { overdueCall, nextCall, isSameEasternDay, fmtCallClock } from './inquiry-call';
import { computeOpenChanges, latestPageDecision, hasRequestedChangesThisRound } from './change-requests';

export type BoardColumn = 'leads' | 'talking' | 'setup' | 'live';

export const BOARD_COLUMNS: { key: BoardColumn; label: string; hint: string }[] = [
  { key: 'leads', label: 'Leads', hint: 'Courses we found, not in touch yet' },
  { key: 'talking', label: 'Talking', hint: 'Inquired, call to book or have' },
  { key: 'setup', label: 'Setting up', hint: 'Sheet out, sheet in, building' },
  { key: 'live', label: 'Live', hint: 'Went live in the last 30 days' },
];

/** Live cards stay on the board this long, then live only in "All". */
export const LIVE_ON_BOARD_DAYS = 30;
/** Matches Today's "stuck" (src/lib/admin-today.ts STUCK_DAYS). */
export const BOARD_STUCK_DAYS = 7;

export function boardColumn(status: string): BoardColumn | null {
  if (status === 'lead') return 'leads';
  if (status === 'pending' || status === 'in_review') return 'talking';
  if (status === 'details_requested' || status === 'details_submitted' || status === 'building') return 'setup';
  if (status === 'live') return 'live';
  return null; // rejected / archived — Closed, not the board
}

/** What the card's button does: open the inquiry, or fire one of the existing resend actions in place. */
export type StepKey =
  | 'log_call' | 'call_today' | 'review_resubmit' | 'snoozed' | 'prep_call' | 'book_call' | 'send_sheet'
  | 'resend_sheet' | 'build' | 'send_preview' | 'go_live' | 'make_changes' | 'send_updated_preview' | 'resend_preview'
  | 'start_talking' | 'reply' | 'open' | 'follow_up' | 'open_setup' | 'create_course';
export type NextStep = { key: StepKey; label: string; action: 'open' | 'resend_sheet' | 'resend_preview' | 'start_talking' } | null;

export type BoardInquiry = QueueInput & {
  id: string;
  /** The Said yes moment (CourseInquiry.saidYesAt), when the caller has it. */
  saidYesAt?: string | Date | null;
  events?: { fromStatus: string; toStatus: string; actorName: string | null; createdAt: string | Date }[] | null;
  callSkippedReason?: string | null;
};

/** The one next step on a card. Same order of precedence as the Today queue (calls first, then a resubmission, then the stage). */
export function nextStep(inq: BoardInquiry, signal: QueueSignal = queueSignal(inq), now = new Date()): NextStep {
  if (inq.status === 'live') return null;
  const calls = inq.calls ?? [];
  if (overdueCall(calls, now)) return { key: 'log_call', label: 'Log the call', action: 'open' };
  const upcoming = nextCall(calls, now);
  if (upcoming && isSameEasternDay(upcoming.scheduledAt, now)) return { key: 'call_today', label: `Call at ${fmtCallClock(upcoming.scheduledAt)}`, action: 'open' };
  if (signal.resubmits > 0) return { key: 'review_resubmit', label: 'Review what they resent', action: 'open' };
  if (signal.waitingOn === 'snoozed') return { key: 'snoozed', label: 'Snoozed — open', action: 'open' };
  switch (inq.status) {
    case 'lead':
      return { key: 'start_talking', label: 'Move to Talking', action: 'start_talking' };
    case 'pending':
    case 'in_review': {
      const callDone = calls.some(c => c.outcome === 'talked');
      if (upcoming) return { key: 'prep_call', label: 'Get ready for the call', action: 'open' };
      // One page per course: a course of the new setup that said yes (and has not been closed since) is waiting for
      // its course to be created, not for another call.
      if (inq.newSetup && inq.saidYesAt) {
        const closes = (inq.events ?? []).filter(e => e.fromStatus !== e.toStatus && CLOSED_STATUSES.includes(e.toStatus)).map(e => new Date(e.createdAt).getTime());
        if (saidYesMoment([new Date(inq.saidYesAt)], closes.length ? new Date(Math.max(...closes)) : null)) return { key: 'create_course', label: 'Create the course', action: 'open' };
      }
      // Cam 2026-10-26: a new question is answered first — then the call.
      if (signal.reason.startsWith('New question') && !inq.callSkippedReason) return { key: 'reply', label: 'Reply', action: 'open' };
      if (!callDone && !inq.callSkippedReason) return { key: 'book_call', label: 'Book a call', action: 'open' };
      // One page per course (Cam 2026-12-04): no setup sheet in the new setup. After the call the course's page
      // has the follow-up and, once they say yes, Create course and send setup link.
      if (inq.newSetup) return { key: 'follow_up', label: 'Follow up', action: 'open' };
      return { key: 'send_sheet', label: 'Send the setup sheet', action: 'open' };
    }
    case 'details_requested':
      return { key: 'resend_sheet', label: 'Resend the sheet', action: 'resend_sheet' };
    case 'details_submitted':
      return { key: 'build', label: 'Build the course', action: 'open' };
    case 'building': {
      // The new setup has no preview: the owner sets the course up, and its page shows the seven steps.
      if (inq.newSetup) return { key: 'open_setup', label: 'Open setup', action: 'open' };
      // From the ledger, not whose-move: a follow-up date can flip that
      // without the course having seen anything.
      const events = inq.events ?? [];
      // A first (or updated) preview opens the inquiry: sending one resets the
      // operator's password, so it stays behind the page's own confirm.
      if (!events.some(e => e.actorName?.startsWith('Preview sent'))) return { key: 'send_preview', label: 'Send the preview', action: 'open' };
      if (latestPageDecision(events) === 'approved') return { key: 'go_live', label: 'Finish and go live', action: 'open' };
      if (computeOpenChanges(events).length > 0) return { key: 'make_changes', label: 'Make their changes', action: 'open' };
      if (hasRequestedChangesThisRound(events)) return { key: 'send_updated_preview', label: 'Send the updated preview', action: 'open' };
      return { key: 'resend_preview', label: 'Resend the preview', action: 'resend_preview' };
    }
  }
  return { key: 'open', label: 'Open', action: 'open' };
}

// The Overview action queue's inquiry rows.
//
// MP-4d. This used to live inside api/admin/stats as four overlapping SQL
// heuristics — "waiting on us", "sheet sent no response", "preview sent no
// reply" and "changes requested" — each guessing at staleness from
// `updatedAt` with its own threshold. Two problems, both real:
//
//   1. It was a second answer to "whose move is it". The Inquiries list
//      derives that from the event ledger; Overview derived it from the last
//      write. Saving a note moved one and not the other, so the two surfaces
//      could disagree about whether an inquiry needed attention at all.
//   2. The four sources overlapped. One building inquiry with a stale preview
//      and open change requests produced THREE rows and was counted three
//      times in the amber badge — a count of reasons, not of things to do.
//
// Now it is one pass over the active pipeline through `queueSignal`, the same
// derivation the Inquiries list uses, producing exactly one row per inquiry.
import { queueSignal, compareQueue, daysSince, oldGateWaiting, type QueueInput } from './inquiry-status';
import { overdueCall, nextCall, isSameEasternDay, fmtCallClock } from './inquiry-call';

export type ActionQueueRow = {
  id: string;
  who: string;
  why: string;
  doThis: string;
  ageDays: number;
  actionLabel: string;
  href: string;
  /** Retired with the old setup sheet (RETIRE-OLD-INQUIRY): no inquiry row fires a resend in place any more. */
  fire?: { kind: 'resend_preview' | 'resend_sheet'; inquiryId: string };
};

export type QueueInquiry = QueueInput & {
  id: string;
  courseName: string;
  events?: { fromStatus: string; toStatus: string; actorName: string | null; createdAt: string | Date }[] | null;
};

export function buildInquiryQueueRows(inquiries: QueueInquiry[], now: Date = new Date()): ActionQueueRow[] {
  return inquiries
    .map(inq => ({ inq, signal: queueSignal(inq, now) }))
    .filter(({ signal }) => signal.yourMove)
    .sort((a, b) => compareQueue(a.signal, b.signal))
    .map(({ inq, signal }) => {
      let why = signal.reason;
      let doThis = 'Open the inquiry and take the next step.';
      // IC-1 §4: calls outrank the stage copy below.
      const overdue = overdueCall(inq.calls || [], now);
      const today = !overdue ? nextCall(inq.calls || [], now) : null;
      if (overdue) {
        doThis = `Log the call — what happened on ${new Date(overdue.scheduledAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}?`;
      } else if (today && isSameEasternDay(today.scheduledAt, now)) {
        doThis = `Call ${inq.courseName} at ${fmtCallClock(today.scheduledAt)} — agenda is on the inquiry.`;
      }
      const callSet = !!overdue || (!!today && isSameEasternDay(today.scheduledAt, now));

      if (callSet) {
        // the call line above stands
      } else if (inq.status === 'details_requested' || inq.status === 'details_submitted') {
        // RETIRE-OLD-INQUIRY: the old sheet is retired; the course's page has its answers and Create.
        doThis = 'Open the course’s page: their old sheet answers are there. Create the course and send the setup link.';
      } else if (inq.status === 'building' && !inq.newSetup) {
        // A course built from the old sheet: its page has Set live (the same approval as every course) once Stripe and
        // the agreement are in, and Send a reminder for each until then.
        const waiting = inq.oldGate ? oldGateWaiting(inq.oldGate) : null;
        doThis = !inq.oldGate ? 'Open the course’s page: it shows what blocks going live, with Send a reminder and Set live.'
          : waiting ? `Waiting on ${waiting}. Send a reminder from the course’s page.`
          : 'Nothing blocks it. Set it live from the course’s page.';
      } else if (signal.reason.startsWith('New question')) {
        doThis = 'Reply to their question from the inquiry.';
      } else if ((inq.status === 'pending' || inq.status === 'in_review') && inq.newSetup) {
        // One page per course (Cam 2026-12-04): no details sheet in the new setup.
        doThis = 'Open the course’s page: book a call, send the follow-up, or create the course once they say yes.';
      } else if (inq.status === 'pending' || inq.status === 'in_review') {
        doThis = 'Review the inquiry and either request their details sheet or reject it.';
      }

      // A course that filled the form in again outranks whatever the stage
      // clock was saying — they are actively asking.
      if (signal.resubmits > 0) {
        doThis = 'They filled in the interest form again — review what they sent on the inquiry and apply anything worth keeping.';
      }

      return {
        id: `iq-${inq.id}`,
        who: inq.courseName,
        why,
        doThis,
        // Time in the CURRENT stage, from the ledger — not time since the last
        // write, which reset every time a note was saved.
        ageDays: daysSince(signal.enteredAt, now),
        actionLabel: 'Open',
        href: `/admin/inquiries/${inq.id}`,
      };
    });
}

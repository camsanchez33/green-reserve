// One page per course (Cam 2026-12-04): the sentences behind the page's labels (DENSE: wording that changes with the
// course's stage, the notes under an action and the words of each refusal live here, not on the page). Pure.
import type { PathStage } from '@/lib/course-path';
import { ADMIN_EMAIL } from '@/lib/contact';

export const P = {
  notFound: 'That course is not on the list any more, or your login can’t open it.',
  closed: (reason: string, recheck: string | null) => `Closed: ${reason}.${recheck ? ` Recheck on ${recheck}.` : ''} Restore it from All inquiries to work on it again.`,
  // The one status line, by stage
  say: {
    lead: (inOutreach: boolean, missing: number) => (inOutreach ? 'In outreach. No call yet.' : missing ? 'New. Fill in the brief, then book a call.' : 'New. Book a call, or write back.'),
    callSoon: (when: string) => `Call ${when}. The guide is below.`,
    callNow: 'The call is on. Take notes under each topic and log it when you hang up.',
    callLate: (when: string) => `The call was ${when} and isn’t logged yet.`,
    followUpToSend: 'Call logged. Read the follow-up below, edit it and send it.',
    followUpThenCall: (when: string) => `Call logged. Read the follow-up below and send it. Next call ${when}.`,
    followUpNone: 'Call logged. Book the next call, or mark that they said yes.',
    followUpSent: 'Follow-up sent. Book the next call, or mark that they said yes.',
    yes: 'They said yes. Create the course and send the setup link.',
    setup: 'In setup. The steps are below.',
    ready: 'Ready to go live. Set live is below.',
    oldSetup: 'In setup, from the old setup sheet. What it still needs is below.',
    oldReady: 'From the old setup sheet. Nothing is blocking: Set live is below.',
    live: 'Live.',
  } as const,
  // A course of the old setup-sheet era has no seven steps: it waits on Stripe and the agreement, then Set live.
  oldSetupHint: 'Old setup sheet',
  stageHint: { lead: 'First contact', call: 'On the calendar', followup: 'After the call', yes: 'Create the course', setup: 'Seven steps', live: 'Taking bookings' } as Record<PathStage, string>,
  // The brief
  briefMissing: (labels: string[]) => `Not known yet: ${labels.join(', ')}.`,
  briefNoResearch: (cameToUs: boolean) => (cameToUs ? 'No outreach research on this course: it came to us.' : 'No outreach research recorded yet.'),
  wroteNothing: 'They wrote nothing with it.',
  wroteNeedsRole: 'What they wrote shows for support and up.',
  contactNeedsRole: 'Your role doesn’t include contact details.',
  // The call guide
  showEmail: 'Read the email',
  guideLead: 'One guide for every call. Notes save as you type.',
  guideNotYet: 'It can be logged from 15 minutes before the call.',
  guideLogged: 'Logged. Notes can still be added.',
  emailNeeded: 'Their email, so the setup link can reach them',
  // Booking a call
  bookLead: 'Pick a time, or copy the Cal.com link and let them choose.',
  bookConfirm: 'Email them a confirmation',
  calcomCopied: 'Copied. A booking made with it lands on this page.',
  booked: (emailed: boolean | null, why: string | null) => (emailed === false ? `Call booked, but the confirmation didn’t send (${why ?? 'unknown error'}).` : emailed ? 'Call booked. Confirmation sent.' : 'Call booked.'),
  // The email
  emailLead: `Drafted from the call notes. Edit it, then send. It goes from ${ADMIN_EMAIL} with your name under it.`,
  messageLead: `A plain email from ${ADMIN_EMAIL} with your name under it.`,
  emailNoAddress: 'No email address on this course. Add one in the brief first.',
  emailOutreach: 'This course is still in outreach. Outreach emails go from Gmail and are logged here as sent.',
  emailSent: (to: string) => `Sent to ${to}.`,
  // Said yes and Create
  yesLead: 'Makes the course (not live), the owner’s login and the setup, and emails the setup link. It works for 7 days.',
  yesNeedsAreas: 'Creating the course needs a manager login with the Pipeline and Courses areas.',
  createdNoEmail: (why: string) => `The course is made, but the setup email didn’t send (${why}). Send the link again from Who’s setting it up.`,
  // Notes and timeline
  notesRole: 'Notes show for support and up.',
  olderNotes: 'Earlier notes',
  byHand: 'Added by hand, with no inquiry: there is no brief, call or notes list for it. Its setup is below.',
  pageFoot: 'Rates, policy and the tee sheet are the owner’s, set in their setup.',
} as const;

export const RESULT_OPTIONS: { key: 'said_yes' | 'follow_up' | 'not_now' | 'no_answer'; label: string }[] = [
  { key: 'said_yes', label: 'Said yes' },
  { key: 'follow_up', label: 'Follow up on a date' },
  { key: 'not_now', label: 'Not now' },
  { key: 'no_answer', label: 'No answer' },
];

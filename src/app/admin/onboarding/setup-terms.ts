// Onboarding v2, admin pages: the sentences behind the labels (DENSE: wording that changes with the course's state,
// the notes under an action and the words of each confirm box live here, not on the page), as courses/terms.ts and
// ./terms.ts do. Pure.
import { emailFailedNotice } from '@/lib/email-failed-notice';

/** A setup link works this many days (lib/setup-link SETUP_V2_LINK_DAYS; that file is server-only). */
export const LINK_DAYS = 7;

export const T = {
  missing: 'This course has no setup to show here. It may not exist, it may be in the old setup, or your login can’t open it.',
  stepsFoot: (live: boolean) => `${live ? 'Every check passed when it went live.' : 'Set live needs every Blocking check under step 7 to be ready.'} The owner can answer Counters, PINs and devices now; they are set up with counter mode and don’t block Set live.`,
  // Who's setting it up
  usedNote: (first: string, on: string) => `${first} set a password on ${on} and signs in at greenreserve.app now. No link needed.`,
  linkNeedsManager: 'Sending or turning off a link needs a manager login.',
  resendNote: 'Resending turns off this link and sends a new one.',
  noLinkNote: (first: string) => `No working link. ${first} can’t start until a new one goes out.`,
  ownerNeedsArea: 'Owner details need the Courses area (support or above).',
  ownerNotLoaded: 'Owner details didn’t load.',
  // Change email (Cam 2026-12-05)
  emailNeedsOwner: 'They already sign in with this email, so only the owner can change it.',
  // Reminders
  remindLive: 'Stopped when the course went live.',
  remindNothingLeft: (first: string) => `Nothing left for ${first} to do.`,
  remindStripe: (first: string) => `Nothing for ${first} to do while Stripe reviews.`,
  remindUsed: (first: string, step: string) => `Emails ${first} the step they’re on: ${step}.`,
  remindFresh: (first: string) => `${first} hasn’t used a link yet, so the reminder carries a fresh one and the old link stops working.`,
  remindNeedsManager: 'Sending a reminder needs a manager login.',
  reminded: (to: string, newLink: boolean) => `Reminder sent to ${to}${newLink ? ', with a new setup link' : ''}.`,
  autoNoInquiry: 'The daily reminder skips a course with no inquiry. Remind now still works.',
  noneSent: 'None yet',
  sentBefore: (n: number) => `${n} earlier ${n === 1 ? 'reminder was' : 'reminders were'} sent before their words were kept.`,
  andEarlier: (n: number) => `and ${n} earlier`,
  earlierSent: (n: number) => `${n} earlier sent`,
  wordsNeedRole: 'The words of each email show for support and up.',
  nextNewLink: 'Carries a fresh setup link, shown here as [setup link]. The old link stops working.',
  nextPlainLink: 'Links to their setup, shown here as [setup link].',
  nextTo: (to: string) => `To ${to}`,
  paused: 'Automatic reminders paused.',
  unpaused: 'Automatic reminders are back on.',
  // Notes and inquiry
  inquiryFoot: 'Notes and the launch date are kept on the inquiry this course came from.',
  // GAP: notes and the expected launch live on an inquiry; a course added by hand, or one whose inquiry this login can't read, has neither here.
  noInquiry: 'Notes and a launch date are kept on an inquiry, and none is linked to this course (or your login can’t open Pipeline).',
  notesRole: 'Your role doesn’t include notes.',
  noteSaved: 'Note saved.',
  // Activity
  activityNeedsArea: 'Notes, messages and calls show here for a login with the Courses area.',
  pageFoot: 'Rates, policy and the tee sheet are edited by the owner in their setup.',
  wentLive: (name: string, first: string) => `${name} is live. ${first} has been emailed.`,
} as const;

/** The confirm boxes. */
export const D = {
  networkError: 'Network error. Nothing was changed.',
  failed: (status: number) => `Something went wrong (${status}).`,
  liveBlocked: 'It can’t go live until every check above is ready.',
  resendTo: (email: string | null) => (email ? `It goes to ${email} and works for ${LINK_DAYS} days.` : `It goes to the email on their login and works for ${LINK_DAYS} days.`),
  resendOld: (since: string | null) => (since ? `The link sent ${since} stops working as soon as the new one is sent.` : 'The old link already doesn’t work.'),
  resent: (to: string, alreadySetUp: boolean) => (alreadySetUp ? `They already chose a password, so ${to} got a sign-in email instead.` : `New setup link sent to ${to}.`),
  revokeBody: (who: string) => `${who} won’t be able to open setup until you send a new link. Nothing they’ve saved is lost.`,
  revoked: (who: string, n: number) => (n > 0 ? `Link turned off. ${who} can’t use it now.` : 'That link had already stopped working.'),
  createLead: 'For a course that came to you directly, with no inquiry.',
  createSteps: ['The course is created. It is not live.', `The owner gets the setup link by email. It works for ${LINK_DAYS} days.`, 'The course shows on Pipeline, under Setting up.'],
  // Change email (Cam 2026-12-05; POST course-setup change_owner_email)
  emailTitle: (who: string) => `Change ${who}’s email`,
  emailFresh: (who: string) => `${who} hasn’t set a password yet. Their setup links to the old address stop working when you save.`,
  emailLive: (who: string, texted: boolean) => `${who} already signs in with this email. Saving ends their current sign-ins and emails the old and new address. ${texted
    ? 'Their phone still gets the sign-in codes; after signing in, the dashboard asks them to confirm the new address from an emailed link.'
    : 'Their next sign-in code goes to the new address, which confirms it.'}`,
  emailWhy: 'Why',
  emailChanged: (to: string, stopped: number) => `Email changed to ${to}.${stopped > 0 ? ' The old setup link stopped working.' : ''}`,
  emailChangedLive: (to: string, told: { old: boolean; new: boolean } | null) =>
    `Sign-in email changed to ${to}. They were signed out.${!told ? '' : told.old && told.new ? ' Both addresses were emailed.' : ` The email to the ${!told.old && !told.new ? 'old and new addresses' : !told.old ? 'old address' : 'new address'} didn’t send.`}`,
  emailSendLink: 'Send a setup link to the new address',
  createdNoEmail: (why: string) => `The course is made, but the email didn’t send (${why}). Open it and send the link again.`,
} as const;

/** What Set live answers (PATCH course-detail active:true): the go-live email's real outcome, never assumed. A failed
 *  send is `failed` (the page keeps it on screen, with emailFailedNotice's words); none due says why. */
export type LiveAnswer = { emailDue?: unknown; emailWhyNot?: unknown; emailSent?: unknown; emailError?: unknown; emailTo?: unknown; bookingOpensText?: unknown; launchBonus?: unknown };
export function liveSaid(name: string, first: string, b: LiveAnswer): { text: string; failed: boolean } {
  let r = liveSaidEmail(name, first, b);
  // OPENS-LATER: the dashboard is open, the booking page opens later: say when.
  if (typeof b.bookingOpensText === 'string' && b.bookingOpensText) r = { ...r, text: `${r.text} Golfers can book from ${b.bookingOpensText}.` };
  // LAUNCH-BONUS (Cam 2026-12-18): a one-year course's place waits for the owner; a failed step is said, never hidden.
  const lb = b.launchBonus as { bonus?: { why?: string } } | null | undefined;
  if (lb === null) return { text: `${r.text} Its launch bonus and term step failed; check its plan card.`, failed: true };
  if (lb?.bonus?.why === 'needs_owner') return { ...r, text: `${r.text} Its launch bonus place waits for the owner: Claim bonus place on its plan card.` };
  return r;
}
function liveSaidEmail(name: string, first: string, b: LiveAnswer): { text: string; failed: boolean } {
  if (b.emailSent === false) return { text: `${name} is live. ${emailFailedNotice({ emailError: b.emailError }, typeof b.emailTo === 'string' ? b.emailTo : '')}`, failed: true };
  if (b.emailSent === true) return { text: T.wentLive(name, first), failed: false };
  if (b.emailDue === false) return { text: b.emailWhyNot === 'no_owner' ? `${name} is live. No email went: it has no owner login.` : `${name} is live. No email sent: ${first} was already welcomed when it first went live.`, failed: false };
  return { text: `${name} is live.`, failed: false };
}

// Emails and texts redo (Cam 2026-11-19, lanes/build.md "Emails and texts redo — APPROVED", mockup
// lanes/build/emails-texts-mockup.html v17): every email GreenReserve sends in its own name — to
// course staff, to courses in onboarding, and to Cam — on the one Letter layout (lib/email-layout)
// with the GreenReserve logo at the top and greenreserve.app in the footer. Cam's own replies are
// plain personal emails (plainEmail), with no layout.
//
// Where replies go is unchanged from before: admin@ (a reply reaches Cam) for everything but codes,
// sign-in links and security alerts, which come from noreply@ and name admin@ instead (MAIL-1).
//
// Pure: each builder takes the data and returns { subject, html, text }. scripts/emails-staff-test.ts
// renders every one.
import { letterEmail, plainEmail, emailSite, emailDate, emailTime, usd, plural, subjectLine, type EmailRow, type EmailNote, type LetterInput } from './email-layout';
import { welcomeParts, type WelcomeInput } from './team-welcome';
import { adminSetupParts, RESET_LINK_HOURS, type AdminSetupInput } from './admin-team-words';
import { sheetRecap, SHEET_NEXT_STEPS } from './setup-sheet-recap';
import { ADMIN_EMAIL } from './contact';
import { formatOpensAt } from './booking-open';
import { reminderJob } from './reminder-cadence';

export type BuiltEmail = { subject: string; html: string; text: string };
const gr = (subject: string, input: Omit<LetterInput, 'from'>): BuiltEmail => ({ subject: subjectLine(subject), ...letterEmail({ from: 'greenreserve', ...input }) });
const site = () => emailSite();
const first = (full: string | null | undefined) => (full ?? '').trim().split(/\s+/)[0] || 'there';

/** The line routine staff notices end with (they come from admin@, so a reply reaches Cam). */
export const STAFF_QUESTIONS = 'Questions? Reply to this email, or open Help in your dashboard.';
/** LQ-2 (legal/LQ-2_FEE_COPY.md), the allowed sentences, verbatim. */
export const FEE_SENTENCES = 'Golfers pay $1.50 per player on each online booking, added to your price. Stripe’s standard card-processing fee applies to the payment, the same as any card you take today. GreenReserve charges you nothing on top of it.';

// ---------- Course staff ----------

export type OperatorBookingData = {
  golferName: string; golferEmail: string; courseName: string; date: string; time: string; players: number; holes: number; productLabel?: string | null;
  greenFeeTotal: number; cartFeeTotal: number; rangeBallsTotal?: number; noCard?: boolean; feePaidAtBooking?: boolean;
};
/** A golfer booked online (if the course wants these). "Expected" = green + cart, as Payments shows it: nothing is charged yet. */
export function operatorBookingEmail(d: OperatorBookingData): BuiltEmail {
  const rows: EmailRow[] = [
    { label: 'Golfer', value: `${d.golferName}\n${d.golferEmail}` },
    { label: 'Date', value: emailDate(d.date) }, { label: 'Time', value: emailTime(d.time) },
    { label: 'Players', value: String(d.players) },
    { label: 'Holes', value: d.productLabel ? `${d.holes} · ${d.productLabel}` : String(d.holes) },
    { label: 'Green fee', value: usd(d.greenFeeTotal) },
  ];
  if (d.cartFeeTotal > 0) rows.push({ label: 'Cart', value: usd(d.cartFeeTotal) });
  if ((d.rangeBallsTotal ?? 0) > 0) rows.push({ label: 'Range balls', value: usd(d.rangeBallsTotal ?? 0) });
  rows.push({ label: 'Expected', value: usd(d.greenFeeTotal + d.cartFeeTotal) });
  const card = d.noCard
    ? 'No card was taken: the golfer pays at the course or with the check-in link.'
    : d.feePaidAtBooking
      ? 'Their card is saved. Only GreenReserve’s booking fee was charged; the round is charged when they check in (or when free cancellation ends).'
      : 'Their card is saved. Nothing is charged until they check in (or when free cancellation ends).';
  return gr(`New booking at ${d.courseName}: ${plural(d.players, 'player')} – ${emailDate(d.date)} at ${emailTime(d.time)}`, {
    preheader: `${d.golferName}, ${plural(d.players, 'player')}.`,
    line: `New online booking at ${d.courseName}.`,
    rows,
    after: [card, `Expected once they check in and pay. ${FEE_SENTENCES.split('. ')[0]}.`, STAFF_QUESTIONS],
    button: { label: 'Open the tee sheet', url: `${site()}/dashboard` },
    small: { label: 'See it in Payments', url: `${site()}/dashboard/money?tab=payments` },
  });
}

/** MP-5b: the course was taken offline or archived. From admin@: a reply reaches Cam. */
export function courseClosedEmail(d: { courseName: string; action: 'offline' | 'archived'; cancelledCount: number }): BuiltEmail {
  const what = d.action === 'archived' ? 'archived' : 'taken offline';
  const bookingLine = d.cancelledCount === 0
    ? 'There were no upcoming bookings, so no golfers were affected.'
    : `${d.cancelledCount} upcoming booking${d.cancelledCount === 1 ? ' was' : 's were'} cancelled, and ${d.cancelledCount === 1 ? 'that golfer has' : 'those golfers have'} been emailed. Nobody was charged for a round they won’t play.`;
  return gr(`${d.courseName} is no longer taking bookings on GreenReserve`, {
    line: `${d.courseName} has been ${what}.`,
    paragraphs: ['Your GreenReserve booking page is no longer taking tee times.', bookingLine,
      'Nothing has been deleted: your tee sheet, bookings and history are all still here, and we can put you back online whenever you’re ready. If this isn’t what you expected, reply to this email.'],
  });
}

/** Team: the invite. Its words come from lib/team-welcome (the Invite popup previews this exact email). */
export function staffWelcomeEmail(d: WelcomeInput, setupLink: string): BuiltEmail {
  const w = welcomeParts(d);
  return gr(w.subject, {
    preheader: w.preheader,
    line: w.line,
    paragraphs: [w.intro],
    rows: w.rows,
    button: { label: w.button, url: setupLink },
    after: [w.footer],
  });
}

export function staffResetLinkEmail(d: { to: string; personName: string; ownerName: string; courseName: string; resetLink: string }): BuiltEmail {
  const owner = d.ownerName.trim() || 'The course owner';
  return gr(`Set a new password for ${d.courseName}`, {
    preheader: 'The link works once, for 1 hour.',
    line: 'Set a new password.',
    paragraphs: [`${owner} at ${d.courseName} sent you a link to set a new password for your GreenReserve login (${d.to}). Your current password works until you change it.`],
    button: { label: 'Set a new password', url: d.resetLink },
    after: [`This link works once, for 1 hour. Didn’t expect this? Ask ${owner}, or write to ${ADMIN_EMAIL}.`],
  });
}

// Audit 2026-11-24 L7: the admin "resend staff login" email, which was built by hand from the course-chosen
// name (unescaped) and sent with its own Resend client. Now through letterEmail(), which escapes every string.
export function staffLoginLinkEmail(d: { personName: string; courseName: string; to: string }): BuiltEmail {
  return gr(`Your GreenReserve staff login${d.courseName ? ` for ${d.courseName}` : ''}`, {
    line: 'Your staff login.',
    paragraphs: [`Hi ${first(d.personName)}, here is the link to sign in to ${d.courseName || 'your course'}’s tee sheet. Your login email is ${d.to}.`],
    button: { label: 'Sign in', url: `${site()}/dashboard/login` },
    after: ['Forgot your password? Use the reset link on the sign-in page.', STAFF_QUESTIONS],
  });
}

export function operatorPasswordResetEmail(d: { operatorEmail: string; resetLink: string }): BuiltEmail {
  return gr('Reset your GreenReserve password', {
    preheader: 'This link expires in 1 hour.',
    line: 'Reset your password.',
    paragraphs: [`We got a request to reset the password on your GreenReserve dashboard (${d.operatorEmail}). If this wasn’t you, you can ignore this email.`],
    button: { label: 'Set a new password', url: d.resetLink },
    after: [`This link expires in 1 hour. Questions? Email ${ADMIN_EMAIL}.`],
  });
}

export function operatorVerifyEmail(d: { operatorEmail: string; verifyLink: string }): BuiltEmail {
  return gr('Confirm your GreenReserve account', {
    preheader: 'Confirm your email to finish setting up.',
    line: 'Confirm your email.',
    paragraphs: [`Confirm ${d.operatorEmail} to finish setting up your GreenReserve dashboard.`],
    button: { label: 'Confirm my email', url: d.verifyLink },
    after: [`Didn’t ask for this? You can ignore this email. Questions? Email ${ADMIN_EMAIL}.`],
  });
}

export function twoFactorCodeEmail(d: { code: string }): BuiltEmail {
  return gr(`Your GreenReserve verification code: ${d.code}`, {
    preheader: 'It expires in 10 minutes.',
    line: 'Your sign-in code',
    code: d.code,
    paragraphs: ['Enter this code to finish signing in to your GreenReserve dashboard. It expires in 10 minutes.'],
    after: [`Didn’t try to sign in? Email ${ADMIN_EMAIL}.`],
  });
}

/** SETUP-LINK-CODE (Cam 2026-12-07): the code a setup link asks for before a password is chosen. The subject is
 *  "Your GreenReserve code: 123456" and the code sits alone on its own line, which is what mail apps read to offer
 *  it in the box (CODE-AUTOFILL). */
export function setupLinkCodeEmail(d: { code: string }): BuiltEmail {
  return gr(`Your GreenReserve code: ${d.code}`, {
    preheader: 'It works for 10 minutes.',
    line: 'Your setup code',
    code: d.code,
    paragraphs: ['Enter this code on your setup page to choose your password. It works for 10 minutes.'],
    after: [`Didn’t open your setup link? Email ${ADMIN_EMAIL}.`],
  });
}

export function passwordChangedEmail(d: { email: string; admin?: boolean }): BuiltEmail {
  const what = d.admin ? 'admin account' : 'dashboard';
  return gr(d.admin ? 'Your GreenReserve admin password was changed' : 'Your GreenReserve password was changed', {
    line: 'Your password was changed.',
    paragraphs: [`This confirms the password on your GreenReserve ${what} (${d.email}) was just changed.`],
    after: [`Wasn’t you? Email ${ADMIN_EMAIL} right away.`],
  });
}

export function messageNotificationEmail(d: { senderName: string; courseName: string; messageBody: string; replyUrl: string }): BuiltEmail {
  const preview = d.messageBody.length > 200 ? d.messageBody.slice(0, 200) + '…' : d.messageBody;
  return gr(`Message from ${d.senderName} – ${d.courseName}`, {
    preheader: preview.slice(0, 90),
    line: `${d.senderName} sent a message about ${d.courseName}.`,
    paragraphs: [preview],
    button: { label: 'View and reply', url: d.replyUrl },
    after: ['Reply from the button so the conversation stays in one place.'],
  });
}

/** Cam's announcement to every course. The text is Cam's, escaped (it was never meant as HTML). */
export function announcementEmail(d: { title: string; body: string }): BuiltEmail {
  return gr(`[GreenReserve] ${d.title}`, {
    preheader: d.body.slice(0, 90),
    line: d.title,
    paragraphs: d.body.split(/\n{2,}/).map(x => x.trim()).filter(Boolean),
    after: ['From the GreenReserve team to every course on GreenReserve.', STAFF_QUESTIONS],
  });
}

/** BI-1: the monthly review. No metrics in the email (Cam 2026-11-19): the review lives in the dashboard. */
export function monthlyReviewEmail(d: { courseName: string; monthLabel: string }): BuiltEmail {
  const month = d.monthLabel.replace(/\s+\d{4}$/, '');
  return gr(`${d.courseName}: your ${d.monthLabel} review`, {
    preheader: 'Open it in your dashboard.',
    line: `Your ${month} review from GreenReserve is ready.`,
    button: { label: 'Open your review', url: `${site()}/dashboard/analytics#reviews` },
    topBar: false,
  });
}

export function lowStockEmail(d: { courseName: string; items: { name: string; stockCount: number; reorderAt: number }[] }): BuiltEmail {
  const one = d.items.length === 1;
  return gr(one ? `Low stock: ${d.items[0].name}` : `Low stock: ${d.items.length} items at ${d.courseName}`, {
    line: one ? 'An item is running low.' : `${d.items.length} items are running low.`,
    paragraphs: [`${one ? 'This item' : 'These items'} in the ${d.courseName} pro shop reached the number you set to be reminded at. We won’t email about ${one ? 'it' : 'them'} again until ${one ? 'it’s' : 'each is'} restocked above that number.`],
    rows: d.items.map(i => ({ label: i.name, value: `${Math.max(0, i.stockCount)} left (reminder at ${i.reorderAt})` })),
    button: { label: 'Open the pro shop', url: `${site()}/dashboard/shop` },
    after: [STAFF_QUESTIONS],
  });
}

/**
 * NS-HEADSUP (Build 2026-11-30, for Cam's approval): about 9pm course time, the groups on today's tee sheet that
 * midnight will charge a no-show fee (lib/no-show-fee dayEndChargeList). From admin@, as other course alerts are.
 */
export type NoShowHeadsUpData = { courseName: string; date: string; groups: { golferName: string; players: number; time: string; feeCents: number; bookingFeeCents: number; marked: boolean }[] };
export function noShowHeadsUpEmail(d: NoShowHeadsUpData): BuiltEmail {
  const one = d.groups.length === 1;
  return gr(one ? `1 group will be charged a no-show fee at midnight` : `${d.groups.length} groups will be charged a no-show fee at midnight`, {
    preheader: `${d.courseName}, ${emailDate(d.date)}.`,
    line: one ? 'This group hasn’t checked in or paid today.' : 'These groups haven’t checked in or paid today.',
    paragraphs: [
      `At midnight ${one ? 'it is' : 'each is'} marked a no-show and charged the no-show fee the golfer agreed to when they booked (less any hold already taken), plus GreenReserve’s booking fee. The amount below is what the card is charged. If a group played, check them in or take their payment before midnight and nothing is charged. If one was marked a no-show by mistake, use “Undo no-show” on its card.`,
    ],
    rows: d.groups.map(g => ({ label: `${emailTime(g.time)} · ${g.golferName}`, value: `${plural(g.players, 'player')} · ${usd(g.feeCents + g.bookingFeeCents)}${g.marked ? ' · marked a no-show' : ''}` })),
    button: { label: 'Open the tee sheet', url: `${site()}/dashboard?date=${d.date}` },
    after: [STAFF_QUESTIONS],
  });
}

export type SignedAgreementsData = { courseName: string; legalName: string; signerName: string; signerEmail: string; acceptedAt: Date; documents: { title: string; version: string }[]; pending: string[]; attached: boolean };
export function signedAgreementsEmail(d: SignedAgreementsData): BuiltEmail {
  const when = d.acceptedAt.toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'long', timeStyle: 'short' }) + ' ET';
  const after: string[] = [];
  if (d.pending.length) after.push(`The PDF for ${d.pending.join(' and ')} is still being prepared and will follow.`);
  after.push(`Signed electronically from ${d.signerEmail}. Keep this email for your records. Questions? Reply to this email.`);
  return gr(`Your signed GreenReserve agreements – ${d.courseName}`, {
    line: 'Your signed GreenReserve agreements.',
    paragraphs: [`${d.signerName || 'You'} signed these for ${d.legalName || d.courseName} on ${when}.${d.attached ? ' The signed copies are attached.' : ''}`],
    rows: d.documents.map(x => ({ label: x.title, value: `v${x.version}` })),
    after,
  });
}

export function signedAgreementPdfEmail(d: { title: string; version: string; courseName: string; legalName: string; signerName: string; acceptedAt: Date }): BuiltEmail {
  const when = d.acceptedAt.toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'long', timeStyle: 'short' }) + ' ET';
  return gr(`Your signed ${d.title} PDF – ${d.courseName}`, {
    line: `Your signed ${d.title} PDF.`,
    paragraphs: [`The PDF for the ${d.title} (v${d.version}) that ${d.signerName || 'you'} signed for ${d.legalName || d.courseName} on ${when} is attached.`],
    after: ['Keep this email for your records. Questions? Reply to this email.'],
  });
}

export function agreementBumpEmail(d: { courseName: string; title: string; version: string; effectiveAt: Date; reacceptBy: Date; changeSummary: string }): BuiltEmail {
  const day = (x: Date) => x.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
  return gr(`Action needed: the GreenReserve ${d.title} changed – sign by ${day(d.reacceptBy)}`, {
    preheader: `Please sign it by ${day(d.reacceptBy)}.`,
    line: `The ${d.title} has changed.`,
    paragraphs: [`A new version (v${d.version}) of the GreenReserve ${d.title} took effect on ${day(d.effectiveAt)} for ${d.courseName}. Please review and sign it by ${day(d.reacceptBy)}.`],
    notes: d.changeSummary ? [{ label: 'What changed', text: d.changeSummary }] : [],
    button: { label: 'Review and sign', url: `${site()}/dashboard/sign` },
    after: [`After ${day(d.reacceptBy)}, course settings in your dashboard become read-only until the new version is signed. Bookings and check-ins are never affected.`, 'Questions? Reply to this email.'],
  });
}

// ---------- Courses in onboarding (from admin@: replies reach Cam) ----------

export const INQUIRY_CALL_FALLBACK_URL = 'https://calendly.com/greenreserve';

export function inquiryConfirmationEmail(d: { firstName: string; courseName: string; callUrl?: string | null }): BuiltEmail {
  return gr(`We got your question – ${d.courseName}`, {
    line: `Got it, ${d.firstName}.`,
    paragraphs: [`Thanks for your question about ${d.courseName}. We’ll reply to this address. If you’d rather see GreenReserve working, book a demo: we’ll walk through your tee sheet, your green fees and what going live looks like.`],
    button: { label: 'Book a demo', url: d.callUrl || INQUIRY_CALL_FALLBACK_URL },
    after: ['Questions? Reply to this email.'],
  });
}

/** Cam 2026-09-16: a built course used the intake form. Says where the right door is. */
export function inquiryAlreadyBuiltEmail(d: { firstName: string; courseName: string }): BuiltEmail {
  return gr(`${d.courseName} already has a GreenReserve page`, {
    line: `You’re already set up, ${d.firstName}.`,
    paragraphs: [`${d.courseName} already has a GreenReserve page, so there’s nothing to set up again. To change your contact details, your rates or anything else on the page, sign in to your dashboard: that’s the one place those live, and changes there go out straight away.`],
    button: { label: 'Sign in to your dashboard', url: `${site()}/dashboard` },
    after: ['Use the email address your course is registered under. Can’t get in, or think this isn’t your course? Reply to this email.'],
  });
}

/** SD-11: proves someone reads the address on file. NOT a way in (lib/inquiry-signin), and it says so. */
export function inquirySigninCodeEmail(d: { courseName: string; code: string }): BuiltEmail {
  return gr(`${d.code} is your GreenReserve code`, {
    preheader: 'It expires in 10 minutes.',
    line: 'Your code',
    code: d.code,
    paragraphs: [`Someone just asked to get back into ${d.courseName} from the GreenReserve sign-up form. Enter this code on that page to confirm it’s you, and we’ll show you where to sign in. It expires in 10 minutes.`],
    after: ['This code doesn’t sign you in on its own: you’ll still use your normal password. If you didn’t ask for it, ignore this email; nothing has changed and nobody has been let in.', `Questions? Email ${ADMIN_EMAIL}.`],
  });
}

export function detailsSheetConfirmationEmail(d: { firstName: string; contactName: string; courseName: string; details: Record<string, unknown> }): BuiltEmail {
  const recap = sheetRecap(d.details);
  return gr(`Your setup sheet is in – ${d.courseName}`, {
    line: `Your setup sheet is in, ${first(d.firstName || d.contactName)}.`,
    paragraphs: [`Thanks for the details for ${d.courseName}. Here’s what happens next, and a copy of what you sent us.`],
    sections: [
      { title: 'What happens next', notes: SHEET_NEXT_STEPS.map((t, i) => ({ label: String(i + 1), text: t })) },
      ...(recap.length ? [{ title: 'What you sent us', rows: recap.map(r => ({ label: r.label, value: r.value })) }] : []),
    ],
    after: ['Something wrong? Reply to this email and we’ll fix it before we build.'],
  });
}

export function detailsRequestEmail(d: { courseName: string; detailsLink: string }): BuiltEmail {
  return gr(`Quick setup sheet for ${d.courseName}`, {
    line: `One short form to get ${d.courseName} live.`,
    paragraphs: [`We reviewed your inquiry and we’d love to have ${d.courseName} on GreenReserve. Before we build your booking page, we need a few specifics: tee sheet schedule, green fees, policies and facilities. It takes about 5 minutes and saves as you go, so you can close it and come back any time.`],
    rows: [{ label: '1. Fill out the sheet', value: 'About 5 minutes' }, { label: '2. We build your page', value: 'Usually the same business day' }, { label: '3. You go live', value: 'After you review everything' }],
    button: { label: 'Open the setup sheet', url: d.detailsLink },
    after: ['Questions? Reply to this email.'],
  });
}

const etWhen = (d: Date) => d.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

/** SC-3 §3: 24 hours before a scheduled call. */
export function callReminderEmail(d: { courseName: string; scheduledAt: Date; durationMin?: number; direction: string; phone: string; manageUrl: string | null }): BuiltEmail {
  const clock = d.scheduledAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
  return gr(`Talking tomorrow at ${clock} – GreenReserve`, {
    line: `Talking tomorrow at ${clock}.`,
    paragraphs: [`A quick reminder about our call about ${d.courseName}.`],
    rows: [{ label: 'When', value: `${etWhen(d.scheduledAt)} ET` }, { label: 'Length', value: `About ${d.durationMin || 30} minutes` },
      { label: 'Who calls', value: d.direction === 'they_call' ? 'You call us (the number is in your confirmation email)' : `We call you at ${d.phone}` }],
    small: d.manageUrl ? { label: 'Reschedule or cancel', url: d.manageUrl } : undefined,
    after: d.manageUrl ? [] : ['Need to move it? Reply to this email.'],
  });
}

/** IC-1 §5: a discovery call was put on the books. */
export function callScheduledEmail(d: { courseName: string; scheduledAt: Date; durationMin: number; direction: string; phone: string; agendaLabels: string[] }): BuiltEmail {
  const when = etWhen(d.scheduledAt);
  return gr(`Your call with GreenReserve – ${when} ET`, {
    line: 'Your call with GreenReserve.',
    paragraphs: [`Here are the details for our call about ${d.courseName}.`],
    rows: [{ label: 'When', value: `${when} ET` }, { label: 'Length', value: `About ${d.durationMin} minutes` },
      { label: 'Who calls', value: d.direction === 'they_call' ? `You call us${d.phone ? ` at ${d.phone}` : ''}` : `We call you${d.phone ? ` at ${d.phone}` : ''}` }],
    sections: d.agendaLabels.length ? [{ title: 'What we’ll go over', notes: d.agendaLabels.map(l => ({ text: l })) }] : [],
    after: ['Reply to this email if the time doesn’t work and we’ll find another.'],
  });
}

/** A-05 4b: the auto-chase for a course that hasn't finished onboarding. */
export function onboardingChaseEmail(d: { courseName: string; remainingSteps: string[] }): BuiltEmail {
  return gr(`${d.courseName} is still waiting to go live`, {
    line: `Finish setting up ${d.courseName}.`,
    paragraphs: [`${d.courseName} isn’t bookable yet. Here’s what’s left:`],
    notes: d.remainingSteps.map((t, i) => ({ label: String(i + 1), text: t })),
    button: { label: 'Finish setup', url: `${site()}/dashboard` },
    after: ['Stuck on something? Reply to this email.'],
  });
}

// ---------- Cam's own, plain personal emails ----------

const signature = (name: string) => [name, `GreenReserve · ${ADMIN_EMAIL}`];

/** A reply Cam wrote in the admin (Pipeline → the inquiry → Reply). */
export function inquiryReplyEmail(d: { contactName: string; courseName: string; body: string; question?: string | null; adminName: string }): BuiltEmail {
  return {
    subject: subjectLine(`Re: your question about ${d.courseName}`),
    ...plainEmail({
      paragraphs: [`Hi ${first(d.contactName)},`, ...d.body.trim().split(/\n{2,}/).map(x => x.trim())],
      signature: signature(d.adminName),
      quote: d.question?.trim() ? `You asked: ${d.question.trim()}` : undefined,
    }),
  };
}

/** One page per course (Cam 2026-12-04): an email admin wrote on a course's page and sent, usually the after-call
 *  follow-up (drafted by lib/course-path draftFollowUp, then edited). The words are admin's own; this only lays them out. */
export function pipelineEmail(d: { subject: string; body: string; adminName: string }): BuiltEmail {
  return {
    subject: subjectLine(d.subject),
    ...plainEmail({ paragraphs: d.body.trim().split(/\n{2,}/).map(x => x.trim()).filter(Boolean), signature: signature(d.adminName) }),
  };
}

/**
 * A call was logged on the course's page (Cam 2026-12-07, the structured call form): the summary Cam's ops agent
 * drafts the follow-up from. INTERNAL ONLY: it carries the contact's details and what was typed on the call, so it
 * goes to the admin inbox and nowhere else (lib/email sendCallLoggedEmail has no recipient to pass).
 */
export type CallLoggedData = {
  inquiryId: string; courseName: string; town: string;
  who: { name: string; role: string; email: string; phone: string };
  when: string; result: string; loggedBy: string;
  /** "Not a fit" only: the reason picked and the words typed with it. */
  reason?: string | null;
  nextStep?: string | null;
  /** What the result set, in words: "Next call Thu, Dec 10 at 10:00 AM ET", "Check back Thu, Dec 17". */
  nextDate?: string | null;
  /** One per agenda topic covered or captured, in agenda order (lib/call-form formLines). */
  topics: { short: string; text: string; note: string }[];
  otherNotes?: string | null;
};
export function callLoggedEmail(d: CallLoggedData): BuiltEmail {
  const url = `${site()}/admin/inquiries/${encodeURIComponent(d.inquiryId)}`;
  const rows: EmailRow[] = [
    { label: 'Who', value: [[d.who.name, d.who.role].filter(Boolean).join(', '), d.who.email, d.who.phone].filter(Boolean).join('\n') || 'Not known' },
    { label: 'When', value: d.when },
    { label: 'Result', value: d.reason ? `${d.result}: ${d.reason}` : d.result },
  ];
  if (d.nextStep?.trim()) rows.push({ label: 'Next step', value: d.nextStep.trim() });
  if (d.nextDate) rows.push({ label: 'Date', value: d.nextDate });
  const topics: EmailRow[] = d.topics.map(t => ({ label: t.short, value: [t.text, t.note].filter(Boolean).join('\n') || 'Covered' }));
  return gr(`Call logged: ${d.courseName}`, {
    preheader: `${d.result}${d.nextDate ? `. ${d.nextDate}` : ''}`.slice(0, 90),
    line: `Call logged: ${d.courseName}`,
    paragraphs: [[d.town, `logged by ${d.loggedBy}`].filter(Boolean).join(' · ')],
    rows,
    sections: [{ title: 'By agenda topic', ...(topics.length ? { rows: topics } : { notes: [{ text: 'Nothing was captured under the agenda topics.' }] }) }],
    notes: d.otherNotes?.trim() ? [{ label: 'Other notes', text: d.otherNotes.trim() }] : [],
    button: { label: 'Open the course', url },
  });
}

/** Declined. Deliberately doesn't name the internal close reason, and leaves the door open. */
export function inquiryDeclinedEmail(d: { contactName: string; courseName: string }): BuiltEmail {
  return {
    subject: subjectLine(`Your GreenReserve inquiry – ${d.courseName}`),
    ...plainEmail({
      paragraphs: [`Hi ${first(d.contactName)},`,
        `Thanks for considering GreenReserve. We’ve looked over your inquiry for ${d.courseName}, and we’re not able to take it on right now.`,
        'That isn’t a verdict on your course. We’re a small team bringing courses on in a deliberate order, and where we are in that order changes. If you’d like us to take another look later, just reply to this email: we keep every inquiry on file.',
        `Either way, thank you for the time you spent telling us about ${d.courseName}.`],
      signature: signature('Cam Sanchez'),
    }),
  };
}

/** SC-2 §1: pick a 30-minute time. Signed by name. */
export function callInviteEmail(d: { firstName: string; courseName: string; url: string; agendaLines: string[] }): BuiltEmail {
  return {
    subject: 'Set up your call with GreenReserve',
    ...plainEmail({
      paragraphs: [`Hi ${d.firstName},`,
        `Thanks for the note about ${d.courseName}. Pick a 30-minute time that suits you and I’ll call you then: ${d.url}`,
        ...(d.agendaLines.length ? [`What the call covers:\n${d.agendaLines.map(l => `- ${l}`).join('\n')}`] : []),
        'If none of the times work, just reply to this email.'],
      signature: signature('Cam'),
    }),
  };
}

// ---------- To Cam (admin@) ----------

const adminUrl = (href: string) => `${site()}${href}`;

export function inquiryNotificationEmail(d: { inquiryId?: string | null; contactName: string; contactTitle: string; email: string; phone: string; courseName: string; city: string; state: string; additionalNotes: string; inviteNote?: string | null }): BuiltEmail {
  const url = d.inquiryId ? `${site()}/admin/inquiries/${encodeURIComponent(d.inquiryId)}` : `${site()}/admin/inquiries`;
  const q = d.additionalNotes.trim();
  const rows: EmailRow[] = [{ label: 'Contact', value: d.contactName + (d.contactTitle ? `, ${d.contactTitle}` : '') }];
  const where = [d.city, d.state].filter(Boolean).join(', ');
  if (where) rows.push({ label: 'Where', value: where });
  if (d.phone) rows.push({ label: 'Phone', value: d.phone });
  rows.push({ label: 'Email', value: d.email });
  return gr(`${d.courseName} asked a question`, {
    preheader: (q || 'No question written.').slice(0, 90),
    line: d.courseName,
    paragraphs: [q || 'No question written.'],
    rows,
    after: d.inviteNote ? [`The call-booking link didn’t send (${d.inviteNote}). Send it from the inquiry.`] : [],
    button: { label: 'Reply', url: `${url}?reply=1` },
    small: { label: 'Open inquiry', url },
  });
}

export function lockedOutAlertEmail(d: { courseName: string; inquiryId: string; operatorEmail: string; reason: 'no-account' | 'unverified' }): BuiltEmail {
  return gr(`Locked out: ${d.courseName} confirmed their email but has no login`, {
    line: 'An operator proved their email and still can’t get in.',
    paragraphs: [`Someone at ${d.courseName} used the public sign-up form, confirmed a code sent to ${d.operatorEmail} (so they do read that inbox), and hit a dead end. They were told someone would email them; this is that alert.`,
      d.reason === 'no-account' ? 'No CourseOperator row exists for that address at all.' : 'A CourseOperator row exists but its email is still unverified, so they can’t complete a login.'],
    button: { label: 'Open the inquiry', url: adminUrl(`/admin/inquiries/${encodeURIComponent(d.inquiryId)}`) },
  });
}

export function detailsSubmittedEmail(d: { courseName: string; contactName: string }): BuiltEmail {
  return gr(`Setup sheet ready: ${d.courseName}`, {
    line: `${d.courseName} sent their setup sheet.`,
    paragraphs: [`${d.contactName} from ${d.courseName} just submitted their setup sheet. It’s ready to build.`],
    button: { label: 'Review in Admin', url: adminUrl('/admin') },
  });
}

export function courseApprovedEmail(d: { courseName: string; contactName: string }): BuiltEmail {
  return gr(`Approved: ${d.courseName}`, {
    line: `${d.courseName} approved their page.`,
    paragraphs: [`${d.contactName} from ${d.courseName} reviewed their preview page and approved it. It’s ready to go live.`],
    button: { label: 'Review in Admin', url: adminUrl('/admin') },
  });
}

export function agreementBumpSummaryEmail(d: { title: string; version: string; reacceptBy: Date; notified: number; failures: string[] }): BuiltEmail {
  return gr(`[GreenReserve] ${d.title} v${d.version} notice sent to ${d.notified}`, {
    line: `${d.title} v${d.version}: the day-0 notice went out.`,
    rows: [{ label: 'Notified', value: plural(d.notified, 'operator') }, { label: 'Sign by', value: d.reacceptBy.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }) }],
    after: d.failures.length ? [`Failed to send to: ${d.failures.join(', ')}. Contact them another way.`] : [],
  });
}

export function adminUrgentEmail(d: { findings: { title: string; detail: string; href: string }[] }): BuiltEmail {
  const n = d.findings.length;
  return gr(n === 1 ? `[GreenReserve] ${d.findings[0].title}` : `[GreenReserve] ${n} things need you`, {
    line: n === 1 ? 'Something needs you.' : `${n} things need you.`,
    paragraphs: [`The hourly check just found ${n === 1 ? 'this' : 'these'}. You won’t be emailed about ${n === 1 ? 'it' : 'them'} again unless ${n === 1 ? 'it clears and comes back' : 'one clears and comes back'}.`],
    notes: d.findings.map(f => ({ label: f.title, text: f.detail, url: adminUrl(f.href) })),
    button: { label: 'Open Today', url: adminUrl('/admin') },
  });
}

/** ADMIN-DAILY-DIGEST (Cam 2026-12-07): what the daily admin digest says. lib/admin-digest builds it; test courses
 *  and test inquiries are already left out there (TEST-2). Every href is an admin path.
 *  DIGEST-FOLD (Cam 2026-12-07): it also carries what the 7 AM morning digest did (summary, problems, Needs you, the
 *  month's money, the pipeline counts), each thing once: nothing listed in one section is repeated in another. */
export type DailyDigest = {
  /** The Eastern day it is for, YYYY-MM-DD. */
  date: string;
  /** Two sentences from the model, already checked against the facts; '' when there is none. */
  summary: string;
  /** Open problems from the hourly check (lib/admin-checks), oldest first. `detail` is '' for one that would name a
   *  golfer (a chargeback, a failed refund, a declined hold): the email then says "Open it for the detail." */
  problems: { title: string; detail: string; since: string; href: string }[];
  /** Booked calls on that day, soonest first. `time` is Eastern ("10:30 AM"). */
  calls: { time: string; course: string; who: string; role: string; checkIn: boolean; href: string }[];
  /** Inquiries where the next move is ours (lib/inquiry-status queueSignal), most pressing first. */
  replies: { course: string; reason: string; days: number; href: string }[];
  /** Courses in setup whose owner has finished no step for `stuckDays` days or more, longest first. */
  stuck: { course: string; step: string; done: number; total: number; days: number; waitingOn: string | null; reminders: number; href: string }[];
  stuckDays: number;
  /** The owner asked to go live and nothing blocks (lib/setup-index). */
  ready: { course: string; days: number; href: string }[];
  /** The rest of Needs you (lib/admin-action-queue): what is not a problem, a reply or a setup above. */
  needs: { who: string; why: string; days: number; href: string }[];
  /** Online bookings paid at the counter the day before, whose booking fee was never collected (lib/access-fee). */
  fees: { day: string; rounds: number; cents: number; byCourse: { course: string; rounds: number; cents: number; href: string }[] };
  /** This month so far against the same point last month, in dollars; net is null when Stripe didn't answer. */
  money: { daysIn: number; volume: number; volumeLastMonth: number; fees: number; feesLastMonth: number; net: number | null; netLastMonth: number | null };
  /** How many courses sit at each pipeline stage. */
  pipeline: { stage: string; count: number }[];
  /** READER-LEND: card readers a course has asked GreenReserve for (lent free) that are not ordered yet, oldest
   *  first (lib/reader-orders readersRequestedNotOrdered). Left out (no section) while READER_LEND_ON is off and none
   *  is waiting. */
  readers?: { course: string; model: string; days: number; href: string }[];
  /** OPENS-LATER: courses set live whose booking page opens today, soonest first ("Thursday, Dec 10 at 9:00 AM", the
   *  course's own zone). Left out (no section) when none opens today. */
  opening?: { course: string; text: string; href: string }[];
};
/** The admin pages each section of the daily digest links to. */
export const DAILY_DIGEST_PAGES = {
  problems: '/admin/problems',
  calls: '/admin/inquiries?tab=calls',
  replies: '/admin/inquiries?stage=talking',
  stuck: '/admin/inquiries?stage=setup',
  ready: '/admin/inquiries?stage=ready',
  needs: '/admin',
  fees: '/admin/revenue',
  money: '/admin/revenue',
  pipeline: '/admin/inquiries',
} as const;
/** READER-1: where "Card readers to order" links (its section is there only while one can be owed). */
export const DAILY_DIGEST_READERS_PAGE = '/admin/inquiries';
export const DAILY_DIGEST_SUBJECT = 'Daily admin digest';
// Line breaks, tabs, control characters and invisible or direction-changing ones.
const NOT_ONE_LINE = /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF\uFFF9-\uFFFB]+/g;
/** One line of plain text from a value that someone typed (a course name, a person, a note) or the model wrote:
 *  line breaks, tabs, control and invisible characters become one space, so a value can never start a new line in the
 *  plain-text part or a <br> in the HTML, and it is cut at `max`. */
export function digestLine(v: unknown, max = 300): string {
  const t = String(v ?? '').replace(NOT_ONE_LINE, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}
/** The daily admin digest, to admin@ only. The plain-text part keeps one fact per line under fixed headings, so the
 *  morning brief can read it without the database. An empty section says "None." and still links its page.
 *  Every value that came from a person or the model goes through digestLine. */
export function adminDailyDigestEmail(d: DailyDigest): BuiltEmail {
  const L = digestLine;
  const days = (n: number) => (n < 1 ? 'today' : plural(n, 'day'));
  const dollars = (v: number | null) => v === null ? '—' : `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(2)}`;
  const pageNote = (page: { label: string; href: string }): EmailNote => ({ label: page.label, text: 'Open in admin.', url: adminUrl(page.href) });
  const section = (title: string, items: EmailNote[], page: { label: string; href: string }): { title: string; notes: EmailNote[] } =>
    ({ title, notes: [...(items.length ? items : [{ text: 'None.' }]), pageNote(page)] });
  const f = d.fees;
  const m = d.money;
  const summary = L(d.summary, 600);
  return gr(`[GreenReserve] ${DAILY_DIGEST_SUBJECT} – ${L(d.date, 20)}`, {
    preheader: `${plural(d.problems.length, 'problem')}, ${plural(d.calls.length, 'call')} today, ${d.replies.length} waiting on us, ${d.stuck.length} stuck, ${d.ready.length} ready to go live.`,
    line: `Admin digest for ${emailDate(L(d.date, 20))}.`,
    paragraphs: summary ? [summary] : [],
    sections: [
      section(`Problems (${d.problems.length})`, d.problems.map(p => ({
        label: L(p.title), url: adminUrl(p.href), text: `${L(p.detail) || 'Open it for the detail.'} · since ${L(p.since, 20)}`,
      })), { label: 'Problems', href: DAILY_DIGEST_PAGES.problems }),
      section(`Calls today (${d.calls.length})`, d.calls.map(c => ({
        label: `${L(c.time, 20)} Eastern, ${L(c.course)}`, url: adminUrl(c.href),
        text: [[L(c.who), L(c.role)].filter(Boolean).join(', ') || 'Nobody named yet', c.checkIn ? 'check-in call' : ''].filter(Boolean).join(' · '),
      })), { label: 'All calls', href: DAILY_DIGEST_PAGES.calls }),
      section(`Replies waiting on us (${d.replies.length})`, d.replies.map(r => ({
        label: L(r.course), url: adminUrl(r.href), text: `${L(r.reason)} · at this stage ${r.days < 1 ? 'since today' : `for ${plural(r.days, 'day')}`}`,
      })), { label: 'Pipeline, talking', href: DAILY_DIGEST_PAGES.replies }),
      section(`Setups stuck (${d.stuck.length})`, d.stuck.map(x => ({
        label: L(x.course), url: adminUrl(x.href),
        text: [`On "${L(x.step)}" (${x.done} of ${x.total} steps done)`, `nothing finished for ${days(x.days)}`, x.waitingOn ? `waiting on ${L(x.waitingOn)}` : '', `${plural(x.reminders, 'reminder')} sent`].filter(Boolean).join(' · '),
      })), { label: 'Pipeline, setting up', href: DAILY_DIGEST_PAGES.stuck }),
      section(`Ready to go live (${d.ready.length})`, d.ready.map(r => ({
        label: L(r.course), url: adminUrl(r.href), text: `Asked to go live ${r.days < 1 ? 'today' : `${plural(r.days, 'day')} ago`} · nothing blocks · set it live`,
      })), { label: 'Pipeline, ready to go live', href: DAILY_DIGEST_PAGES.ready }),
      section(`Also needs you (${d.needs.length})`, d.needs.map(x => ({
        label: L(x.who), url: adminUrl(x.href), text: `${L(x.why)} · ${x.days < 1 ? 'since today' : `for ${plural(x.days, 'day')}`}`,
      })), { label: 'Overview', href: DAILY_DIGEST_PAGES.needs }),
      ...(d.opening?.length ? [section(`Booking pages opening today (${d.opening.length})`, d.opening.map(o => ({
        label: L(o.course), url: adminUrl(o.href), text: `Opens ${L(o.text, 60)} · golfers can book from then`,
      })), { label: 'Pipeline, live', href: DAILY_DIGEST_READERS_PAGE })] : []),
      ...(d.readers ? [section(`Card readers to order (${d.readers.length})`, d.readers.map(r => ({
        label: r.course, url: adminUrl(r.href), text: `${r.model} · requested ${r.days < 1 ? 'today' : `${plural(r.days, 'day')} ago`} · not ordered yet`,
      })), { label: 'Pipeline, readers to order', href: DAILY_DIGEST_READERS_PAGE })] : []),
      section(`Fees missed yesterday (${plural(f.rounds, 'round')}, ${usd(f.cents)})`, f.byCourse.map(c => ({
        label: L(c.course), url: adminUrl(c.href), text: `${plural(c.rounds, 'round')} paid at the counter · ${usd(c.cents)} in booking fees not collected`,
      })), { label: 'Revenue', href: DAILY_DIGEST_PAGES.fees }),
      { title: `This month so far (${plural(m.daysIn, 'day')})`, rows: [
        { label: 'Booked through courses', value: `${dollars(m.volume)}\n${dollars(m.volumeLastMonth)} by now last month` },
        { label: 'GreenReserve fees', value: `${dollars(m.fees)}\n${dollars(m.feesLastMonth)} by now last month` },
        { label: 'Net after Stripe and expenses', value: `${dollars(m.net)}\n${m.net === null ? 'Stripe didn’t answer' : `${dollars(m.netLastMonth)} by now last month`}` },
      ] },
      { title: 'Pipeline', rows: d.pipeline.map(o => ({ label: L(o.stage, 80), value: String(o.count) })), notes: [...(d.pipeline.length ? [] : [{ text: 'None.' }]), pageNote({ label: 'Pipeline', href: DAILY_DIGEST_PAGES.pipeline })] },
    ],
    button: { label: 'Open Overview', url: adminUrl('/admin') },
    after: [`A stuck setup is one whose owner has finished no step for ${d.stuckDays} days. Fees missed are for ${emailDate(L(f.day, 20))}, Eastern. Test courses are left out.`],
  });
}

// ---------- Owner and admin security (noreply@) ----------

const deviceRows = (d: { device: string; place?: string; when: string }, deviceLabel = 'Device'): EmailRow[] =>
  [{ label: deviceLabel, value: d.device }, ...(d.place !== undefined ? [{ label: 'Where', value: d.place || 'Unknown' }] : []), { label: 'When', value: d.when }];

export function adminTwoFactorEmail(d: { code: string }): BuiltEmail {
  return gr(`GreenReserve admin code: ${d.code}`, {
    preheader: 'It expires in 10 minutes.',
    line: 'Your admin code',
    code: d.code,
    paragraphs: ['Enter this code to finish signing in to the GreenReserve admin. It expires in 10 minutes.'],
    after: [`Not you? Email ${ADMIN_EMAIL} right away.`],
  });
}

export function adminPasswordResetEmail(d: { adminEmail: string; resetLink: string }): BuiltEmail {
  return gr('Reset your GreenReserve admin password', {
    preheader: 'This link expires in 24 hours.',
    line: 'Reset your admin password.',
    paragraphs: [`We got a request to reset the password on your GreenReserve admin account (${d.adminEmail}). If this wasn’t you, you can ignore this email.`],
    button: { label: 'Set a new password', url: d.resetLink },
    after: [`This link expires in 24 hours. Questions? Email ${ADMIN_EMAIL}.`],
  });
}

/** Admin Team (#769): the setup email an employee gets when the owner adds them. Its words come from
 *  lib/admin-team-words (the Add dialog previews this exact email). From admin@: a reply reaches Cam. */
export function adminSetupEmail(d: AdminSetupInput, setupLink: string): BuiltEmail {
  const w = adminSetupParts(d, site());
  return gr(w.subject, {
    preheader: w.preheader,
    line: w.line,
    paragraphs: [w.intro],
    rows: w.rows,
    button: { label: w.button, url: setupLink },
    after: w.after,
  });
}

/** Admin Team (#769): the owner's Reset password. A one-use link, never a temporary password. From noreply@. */
export function adminResetLinkEmail(d: { adminEmail: string; ownerName: string; resetLink: string }): BuiltEmail {
  const owner = d.ownerName.trim() || 'The owner';
  const ownerFirst = d.ownerName.trim() ? first(d.ownerName) : 'the owner';
  const hours = `${RESET_LINK_HOURS} hour${RESET_LINK_HOURS === 1 ? '' : 's'}`;
  return gr('Set a new GreenReserve admin password', {
    preheader: `The link works once, for ${hours}.`,
    line: 'Set a new admin password.',
    paragraphs: [`${owner} reset the password on your GreenReserve admin login (${d.adminEmail}). Your old password no longer works and you’ve been signed out everywhere.`],
    button: { label: 'Set a new password', url: d.resetLink },
    after: [
      `The link works once, for ${hours}. If it has run out, use Forgot password at ${site().replace(/^https?:\/\//, '')}/admin/login, or ask ${ownerFirst} to reset it again.`,
      `Didn’t expect this? Write to ${ADMIN_EMAIL}.`,
    ],
  });
}

export function ownerDeviceApprovalEmail(d: { approvalUrl: string; device: string; place: string; when: string }): BuiltEmail {
  return gr('Approve a new device for GreenReserve', {
    line: 'Approve a new device.',
    paragraphs: ['Someone with your password is signing in to the GreenReserve owner account from a device it hasn’t seen before.'],
    rows: deviceRows(d),
    button: { label: 'Review this device', url: d.approvalUrl },
    after: ['The link works for 15 minutes. If this wasn’t you, don’t approve it: change your password now, because whoever it was knows it.'],
  });
}

export function ownerSignInEmail(d: { device: string; place: string; when: string; method: string }): BuiltEmail {
  const how = d.method === 'passkey' ? 'a passkey' : d.method === 'totp' ? 'your authenticator app' : d.method === 'recovery' ? 'a recovery code' : 'an emailed code';
  return gr('GreenReserve owner sign-in', {
    line: 'You signed in.',
    paragraphs: [`The GreenReserve owner account just signed in with ${how}.`],
    rows: deviceRows(d),
    after: ['Not you? Sign in, go to My profile and choose “Sign out everywhere”, then change your password.'],
  });
}

export function ownerPasswordChangedEmail(d: { how: string; device: string; place: string; when: string }): BuiltEmail {
  return gr('Your GreenReserve owner password was changed', {
    line: 'Your password was changed.',
    paragraphs: [`The password on the GreenReserve owner account was just changed (${d.how}).`],
    rows: deviceRows(d),
    after: ['Not you? Use “Forgot password” on the admin sign-in page to set a new one right away, then sign in, go to My profile and choose “Sign out everywhere”.'],
  });
}

export function ownerPasskeyChangedEmail(d: { change: 'added' | 'removed'; passkey: string; device: string; when: string }): BuiltEmail {
  return gr(`GreenReserve passkey ${d.change}`, {
    line: `A passkey was ${d.change}.`,
    paragraphs: [`A passkey was ${d.change} ${d.change === 'added' ? 'to' : 'from'} the GreenReserve owner account.`],
    rows: [{ label: 'Passkey', value: d.passkey }, ...deviceRows({ device: d.device, when: d.when }, 'From')],
    after: ['Not you? Sign in, go to My profile and choose “Sign out everywhere”, remove the passkey, then change your password.'],
  });
}

// Audit 2026-11-24 M6: the owner's authenticator app or recovery codes changed — like a passkey change,
// it alters how the account signs in, so it is always announced. No link in it.
export function ownerTwoFactorChangedEmail(d: { change: 'set_up' | 'replaced' | 'recovery_codes'; device: string; when: string }): BuiltEmail {
  const what = d.change === 'set_up' ? 'An authenticator app was set up' : d.change === 'replaced' ? 'The authenticator app was moved to a new phone' : 'New recovery codes were made';
  const after = d.change === 'set_up'
    ? 'From now on, signing in at /admin/cam asks for a code from the app instead of an emailed code. Not you? Sign in, go to My profile and choose “Sign out everywhere”, set up the authenticator again, then change your password.'
    : d.change === 'replaced'
      ? 'Your old recovery codes stopped working too. Not you? Someone is signed in as you: sign in at once with a passkey if you have one, choose “Sign out everywhere”, set up the app again and change your password. With no passkey, the account is recovered from the database (docs/RUNBOOK.md, “Owner 2FA recovery”).'
      : 'Not you? Sign in, go to My profile and choose “Sign out everywhere”, make new codes, then change your password.';
  const tail = d.change === 'set_up' ? '' : d.change === 'recovery_codes' ? ' The old codes no longer work.' : ' The old app’s codes no longer work.';
  return gr(d.change === 'recovery_codes' ? 'GreenReserve recovery codes replaced' : d.change === 'set_up' ? 'GreenReserve authenticator app set up' : 'GreenReserve authenticator app changed', {
    line: `${what}.`,
    paragraphs: [`${what} for the GreenReserve owner account.${tail}`],
    rows: deviceRows({ device: d.device, when: d.when }, 'From'),
    after: [after],
  });
}

// ---------- Outreach to new courses (plain, personal, with the CAN-SPAM footer) ----------

/** The footer's one line: "<postal address> · Reply “no thanks” to stop." Throws while the address is empty. */
export function outreachFooterLine(postalAddress: string): string {
  const a = String(postalAddress ?? '').replace(/\s+/g, ' ').trim();
  if (!a) throw new Error('Outreach is off until GreenReserve’s postal address is set (the OUTREACH_POSTAL_ADDRESS environment variable): the law needs it in every outreach email.');
  return `${a} · Reply “no thanks” to stop.`;
}

/** An outreach email, as the mockup's "Outreach email 1": Cam's words, signed, then the logo and the footer line. */
export function outreachEmail(d: { subject: string; paragraphs: string[]; senderName?: string }, postalAddress: string): BuiltEmail {
  return {
    subject: subjectLine(d.subject),
    ...plainEmail({ paragraphs: d.paragraphs, signature: signature(d.senderName || 'Cam Sanchez'), footerLine: outreachFooterLine(postalAddress) }),
  };
}

// ---------- Merged pairs (emails redo: 78 → 72) ----------

/**
 * Dashboard access for a course in onboarding. One email for both cases (merged with the old
 * "page ready in your dashboard" email): with a set-your-password link for an owner who has never
 * signed in, or straight to the dashboard for one who already does (their sign-in is never touched).
 */
export function dashboardAccessEmail(d: { operatorName: string; operatorEmail: string; courseName: string; setupUrl: string | null; pageReady: boolean; linkDays: number }): BuiltEmail {
  const firstName = first(d.operatorName);
  if (!d.setupUrl) {
    return gr(`Your ${d.courseName} booking page is ready for a look`, {
      line: `Your booking page is ready for a look, ${firstName}.`,
      paragraphs: [`We’ve updated the booking page for ${d.courseName}. Sign in to review it, then approve it or tell us what to change.`],
      button: { label: 'Review it in your dashboard', url: `${site()}/dashboard` },
      after: ['Questions? Reply to this email.'],
    });
  }
  const steps = [
    d.pageReady ? 'Review your booking page, and approve it or tell us what to change.' : 'Look over your booking page as we finish it.',
    'Sign the operator agreement.',
    'Connect Stripe so payments reach your bank.',
  ];
  return gr(d.pageReady ? `Your ${d.courseName} booking page is ready for a look` : `Set up your ${d.courseName} dashboard`, {
    line: `${d.pageReady ? 'Your booking page is ready for a look' : 'Your dashboard is ready'}, ${firstName}.`,
    paragraphs: [`Set your password to get into the GreenReserve dashboard for ${d.courseName}.`],
    button: { label: 'Set your password', url: d.setupUrl },
    sections: [{ title: 'Then your dashboard walks you through', notes: steps.map((t, i) => ({ label: String(i + 1), text: t })) }],
    after: [`The link works once and expires in ${plural(d.linkDays, 'day')}. If it has expired, use “Forgot password” on the sign-in page with ${d.operatorEmail}.`, 'Questions? Reply to this email.'],
  });
}

// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"; behind SETUP_V2_ON): the one
// setup link an owner or manager gets, the reminder of the step they are on, and the admin's note when an owner
// presses Go live. Cam's style: one line, one button, no explainer paragraphs.

/** The setup link (lib/setup-link). It opens /setup, where they choose a password and carry on in one frame.
 *  setupUrl null: they already have a password, so no link (it would only reset it) — they sign in instead. */
export function setupLinkEmail(d: { courseName: string; setupUrl: string | null; linkDays: number }): BuiltEmail {
  if (!d.setupUrl) {
    return gr(`Set up ${d.courseName} on GreenReserve`, {
      line: `You’re already set up for ${d.courseName}.`,
      paragraphs: ['Sign in with your own password to carry on.'],
      button: { label: 'Sign in', url: `${site()}/dashboard/login` },
      after: ['Forgot it? Use “Forgot password” on the sign-in page.'],
    });
  }
  return gr(`Set up ${d.courseName} on GreenReserve`, {
    line: `Set up ${d.courseName} on GreenReserve.`,
    button: { label: `Set up ${d.courseName}`, url: d.setupUrl },
    after: [`The link works once and expires in ${plural(d.linkDays, 'day')}.`],
  });
}

/** Cam 2026-12-05: GreenReserve changed the email a course owner signs in with, after they had already signed in.
 *  Sent to BOTH the old and the new address, from admin@ so a reply reaches Cam. `when`: the date, already in words. */
export function signInEmailChangedEmail(d: { courseName: string; when: string }): BuiltEmail {
  return gr(`The sign-in email for ${d.courseName} was changed`, {
    line: `The sign-in email for ${d.courseName} was changed.`,
    paragraphs: [`The sign-in email for ${d.courseName} was changed by GreenReserve on ${d.when}. If this wasn’t expected, reply to this email.`],
  });
}

/** Admin's "Email them a reminder": the step they are on. `url` is a fresh setup link when they have never used one. */
/** Cam 2026-12-06: each setup reminder does a different job, chosen by which reminder it is (`reminderJob` in
 *  lib/reminder-cadence: the 1st a nudge, the 2nd what's waiting, the 3rd a call, then weekly). `reminderNumber`
 *  is this reminder's place in the course's count (1 for the first). `done` / `total`: setup steps done, of all.
 *  The call is offered by reply, never by a Cal.com link (final review 2026-12-06: a booking there from an existing
 *  owner opens a new prospect lead and asks the intake questions again). The setup link is always the button; the
 *  expiry line goes with a fresh link, which is also how "where you left off" is decided (a fresh link goes only to
 *  an owner who never used one, so they have nowhere to have left off). lib/setup-remind's preview uses this same
 *  builder, so the admin card shows the words that go. */
export function setupReminderEmail(d: { courseName: string; nextStep: string; url: string; linkDays: number | null; reminderNumber: number; done: number; total: number }): BuiltEmail {
  const c = d.courseName, step = d.nextStep;
  const button = { label: `Set up ${c}`, url: d.url };
  const after = d.linkDays ? [`The link works once and expires in ${plural(d.linkDays, 'day')}.`] : [];
  switch (reminderJob(d.reminderNumber)) {
    case 'nudge':
      return gr(`${c}: next, ${step}`, {
        line: `Next for ${c}: ${step}.`,
        paragraphs: [`When you have a few minutes, the link below opens your setup${d.linkDays ? '' : ' where you left off'}.`],
        button, after,
      });
    case 'waiting':
      return gr(`${c} is waiting on ${step}`, {
        line: `${c}: ${d.done} of ${plural(d.total, 'step')} done.`,
        paragraphs: [`What’s waiting on you is ${step}.`, 'If you’re stuck on it, or on anything else, just reply to this email.'],
        button, after,
      });
    case 'call':
      return gr(`${c}: finish your setup on a short call`, {
        line: `Want to finish setting up ${c} together?`,
        paragraphs: [`Next is ${step}. If it’s easier, reply to this email and we’ll set up a short call to go through the rest with you.`],
        button, after,
      });
    case 'weekly':
      return gr(`${c}: setup reminder`, {
        line: `${c}: ${step} is next.`,
        paragraphs: ['Reply to this email if anything’s in the way.'],
        button, after,
      });
  }
}

/** To admin@: an owner pressed We're ready to go live in their setup. The course is NOT live until admin sets it live. */
export function courseReadyToGoLiveAdminEmail(d: { courseName: string; courseId: string; ownerName: string }): BuiltEmail {
  return gr(`${d.courseName} is ready to go live`, {
    line: `${d.courseName} is ready to go live.`,
    paragraphs: [`${d.ownerName || 'The owner'} finished their setup and pressed We're ready to go live. Check the course, then press Set live on its Setup tab.`],
    button: { label: 'Open the course', url: adminUrl(`/admin/courses/${encodeURIComponent(d.courseId)}?tab=setup`) },
  });
}

/**
 * The course was set live (OPENS-LATER, Cam 2026-12-07): the dashboard is open now and the booking page opens later,
 * at `opensAt` in the course's time zone (null: it is open now). Short. An owner who already had dashboard access gets
 * just that; one who didn't also gets where things are, by the dashboard's own labels (Tee sheet, Schedule, Settings,
 * Team; blocking a day is Schedule, then Closed days). The review's preview and the send both come from this builder.
 */
export function goLiveEmail(d: { courseName: string; courseSlug: string; tour: boolean; opensAt: Date | null; timezone: string }): BuiltEmail {
  const shown = `${site()}/courses/${d.courseSlug}`.replace(/^https?:\/\//, '');
  const when = d.opensAt ? formatOpensAt(d.opensAt, d.timezone) : null;
  const sections = d.tour ? [
    { title: 'Where things are', notes: [
      { label: 'Tee sheet', text: 'Every booking, with the golfer’s details and payment status.' },
      { label: 'Schedule', text: 'Hours, interval and prices, and Closed days.' },
      { label: 'Settings', text: 'Course info and policies. Your Stripe payouts are under Revenue, then Payouts.' },
      { label: 'Team', text: 'Logins for your pro shop staff.' },
    ] },
  ] : [];
  return gr(when ? `${d.courseName} is live on GreenReserve. Your booking page opens ${when}` : `${d.courseName} is live on GreenReserve`, {
    line: `${d.courseName} is live on GreenReserve.`,
    paragraphs: [
      when
        ? `Your dashboard is open now. Your booking page opens ${when} at ${shown}. Until then golfers can’t see it or book.`
        : `Your dashboard is open, and golfers can book at ${shown}.`,
      FEE_SENTENCES,
      'Need to close a day for weather or an outing? Open Schedule, then Closed days.',
    ],
    sections,
    button: { label: 'Open your dashboard', url: `${site()}/dashboard` },
    after: ['Questions, or something looks wrong? Reply to this email: a real person reads it.'],
  });
}

/**
 * After a call (merged with the old "recap plus setup sheet" email): what we wrote down, and, when the
 * call ended with one, their setup sheet link, what happens next and the fee in LQ-2's words. Plain, from Cam.
 */
export function callRecapEmail(d: { contactName: string; courseName: string; scheduledAt?: Date | null; items?: [string, string][]; recap?: string[]; detailsLink?: string | null; liveTarget?: string | null }): BuiltEmail {
  const when = d.scheduledAt ? d.scheduledAt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York' }) : '';
  const lines = [...(d.items ?? []).map(([k, v]) => `- ${k}: ${v}`), ...(d.recap ?? []).map(l => `- ${l}`)];
  const paragraphs = [`Hi ${first(d.contactName)},`,
    `Thanks for the call about ${d.courseName}${when ? ` on ${when}` : ''}.${lines.length ? ' Here’s what we wrote down:' : ''}`];
  if (lines.length) paragraphs.push(lines.join('\n'));
  if (d.detailsLink) {
    paragraphs.push(`Your setup sheet, built from our call (the first four steps take about 5 minutes; the rest is optional): ${d.detailsLink}`);
    paragraphs.push(`What happens next${d.liveTarget ? `, aiming for ${d.liveTarget}` : ''}:\n1. Your setup sheet: tee times, prices and cancellation, in your own words.\n2. We build your page and send a private preview for you to approve.\n3. Sign the operator agreement and connect Stripe in your course’s name (about 10 minutes).\n4. Go live: add the link to your website.`);
    paragraphs.push(FEE_SENTENCES);
  } else if (lines.length) {
    paragraphs.push('It will show up filled in on your setup sheet, where you can change any of it.');
  }
  paragraphs.push('Anything off? Just reply to this email.');
  return {
    subject: subjectLine(d.detailsLink ? `${d.courseName}: recap of our call and your setup sheet` : `What we captured on our call – ${d.courseName}`),
    ...plainEmail({ paragraphs, signature: signature('Cam Sanchez') }),
  };
}

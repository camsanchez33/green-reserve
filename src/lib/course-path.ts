// @brain course-path
// One page per course (Cam 2026-12-04, docs/DECISIONS.md "One page per course"): a course is worked on ONE admin
// page from first contact to live, with its stage across the top. This file is the rules, pure and client-safe (no
// database, no server imports); lib/course-path-server.ts reads the data and /api/admin/course-path serves it.
//
// The stage is DERIVED from what is on record, never stored, so it cannot drift:
//   lead      nothing booked and no call logged
//   call      a call is on the calendar (or went off and is not logged yet)
//   followup  a call is logged and nothing else is booked: send the follow-up, book the next call
//   yes       they said yes and no course is made yet: Create course and send setup link
//   setup     the course exists with its setup (CourseSetup) and is not live
//   live      the course is live
// "Said yes" is CourseInquiry.saidYesAt (a call logged Said yes, or the page's button); for rows from before that
// column, a call whose result is said_yes, or the old Said yes → Onboarding move. A yes from before the inquiry was
// last closed does not count (saidYesMoment): a restored inquiry starts over.

export const PATH_STAGES = [
  { key: 'lead', label: 'Lead' },
  { key: 'call', label: 'Call' },
  { key: 'followup', label: 'Follow-up' },
  { key: 'yes', label: 'Said yes' },
  { key: 'setup', label: 'Setup' },
  { key: 'live', label: 'Live' },
] as const;
export type PathStage = typeof PATH_STAGES[number]['key'];
export const STAGE_WORD: Record<PathStage, string> = Object.fromEntries(PATH_STAGES.map(s => [s.key, s.label])) as Record<PathStage, string>;

export type StageCall = { outcome: string; result?: string | null };
export type StageInput = {
  saidYes: boolean;
  calls: StageCall[];
  /** The course made for it, if any: with a v2 setup, and live or not. */
  course: { hasSetup: boolean; live: boolean } | null;
};

export function pathStage(i: StageInput): PathStage {
  if (i.course?.live) return 'live';
  if (i.course) return 'setup';
  if (i.saidYes || i.calls.some(c => c.result === 'said_yes')) return 'yes';
  if (i.calls.some(c => c.outcome === 'scheduled')) return 'call';
  if (i.calls.some(c => c.outcome === 'talked' || c.outcome === 'no_answer')) return 'followup';
  return 'lead';
}

/**
 * The Said yes moment that still counts. Closing an inquiry (rejected, archived, Not now) undoes its yes, so one that
 * is restored later starts over instead of opening at Said yes: only evidence from AFTER it was last closed counts.
 * `evidence`: the stamped moment, the old Said yes event, a call logged Said yes. The earliest that counts wins.
 */
export function saidYesMoment(evidence: (Date | null | undefined)[], lastClosedAt: Date | null): Date | null {
  const ok = evidence.filter((d): d is Date => !!d && (!lastClosedAt || d.getTime() > lastClosedAt.getTime()));
  return ok.length ? new Date(Math.min(...ok.map(d => d.getTime()))) : null;
}

/** Where each stage sits against the current one: done, now, or still to come. */
export function stageStates(now: PathStage): { key: PathStage; label: string; state: 'done' | 'now' | 'todo' }[] {
  const at = PATH_STAGES.findIndex(s => s.key === now);
  return PATH_STAGES.map((s, i) => ({ key: s.key, label: s.label, state: i < at || now === 'live' ? 'done' : i === at ? 'now' : 'todo' }));
}

/** Mid-way through the OLD setup sheet with no course built yet: the sheet is out, or back and waiting to be built.
 *  Such an inquiry is of the old setup until its course is built or it is closed. It opens the one page like every
 *  course (RETIRE-OLD-INQUIRY), with its sheet answers read-only; its next step there is the new setup (Create). */
export const OLD_SHEET_STATUSES = ['details_requested', 'details_submitted'];
/** Pure: which setup an inquiry belongs to. A built course decides (it has a CourseSetup or it does not). */
export function setupEra(i: { status: string; course: { hasSetup: boolean } | null }): 'v2' | 'old' {
  if (i.course) return i.course.hasSetup ? 'v2' : 'old';
  return OLD_SHEET_STATUSES.includes(i.status) ? 'old' : 'v2';
}

/** The inquiry is out of the pipeline (rejected, archived or Not now). */
export const CLOSED_STATUSES = ['rejected', 'archived'];

// ── The brief: what we should know before the call ──
export type BriefCourse = {
  city: string; state: string; holes: number | null; website: string; greenFeeRange: string; currentBookingMethod: string;
};
/** The basics a brief should not be missing. Asked for once, on the page. */
export const BASICS: { key: keyof BriefCourse; label: string }[] = [
  { key: 'city', label: 'Town' },
  { key: 'state', label: 'State' },
  { key: 'holes', label: 'Holes' },
  { key: 'website', label: 'Website' },
  { key: 'greenFeeRange', label: 'Public rates' },
  { key: 'currentBookingMethod', label: 'How they take bookings today' },
];
export function missingBasics(c: BriefCourse): string[] {
  return BASICS.filter(b => { const v = c[b.key]; return v == null || String(v).trim() === ''; }).map(b => b.label);
}

/** Plain words for each course fact, for the record of an edit ("Course facts edited (Town, Holes)"). */
export const FACT_LABEL: Record<string, string> = {
  courseName: 'Course name', city: 'Town', state: 'State', address: 'Address', zipCode: 'ZIP', website: 'Website', coursePhone: 'Course phone',
  holes: 'Holes', ownerType: 'Owner type', currentBookingMethod: 'How they take bookings today', currentSoftware: 'Software',
  softwareContractEnds: 'Software contract end', greenFeeRange: 'Public rates', roundsPerYear: 'Rounds a year', hasResidentPricing: 'Resident rate',
  hasProShop: 'Pro shop', hasRange: 'Range', season: 'Season', fitTags: 'Why it fits', latitude: 'Location', longitude: 'Location', osmRef: 'Map reference',
};
export const factLabels = (keys: string[]) => [...new Set(keys.map(k => FACT_LABEL[k] ?? k))];
/** An edit recorded with field names (before the labels were written) reads in plain words too. */
export function plainFactsEdit(text: string): string {
  const m = /^(Course facts edited) \(([^)]*)\)(.*)$/.exec(text);
  return m ? `${m[1]} (${factLabels(m[2].split(',').map(k => k.trim()).filter(Boolean)).join(', ')})${m[3]}` : text;
}

// ── The after-call email ──
const TZ = 'America/New_York';
export const fmtDay = (d: string | Date) => new Date(d).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
export const fmtWhen = (d: string | Date) => `${fmtDay(d)} at ${new Date(d).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })} ET`;

/** The same cap every email's subject is cut to (lib/email-layout subjectLine), so what is typed is what is sent. */
export const EMAIL_SUBJECT_MAX = 140;
export const EMAIL_BODY_MAX = 8000;
export const NOTE_BODY_MAX = 4000;

export type FollowUpInput = {
  contactName: string;
  courseName: string;
  /** How the call went (lib/outreach CALL_RESULTS), or null for a call logged the old way. */
  result: string | null;
  /** What was covered: each agenda topic ticked or noted on the call form, in agenda order (the note may be empty). */
  covered: { topic: string; note: string }[];
  nextStep: string | null;
  followUpAt: string | Date | null;
  /** The next call on the calendar, if one is booked. */
  nextCall: { scheduledAt: string | Date; direction: string } | null;
  saidYes: boolean;
  /** The course is already made, so the setup link has gone out in its own email. */
  courseMade: boolean;
  linkDays: number;
};

/** A drafted subject never starts out over the cap (a very long course name). */
const clipSubject = (s: string) => s.slice(0, EMAIL_SUBJECT_MAX).trim();
const firstOf = (name: string) => name.trim().split(/\s+/)[0] || 'there';

/**
 * The follow-up, drafted from the call: what was covered, the next call's time, and what happens with setup when
 * they said yes. A DRAFT: admin reads it, edits it and presses Send. It never states a price or a policy (those
 * are the course's own, set in their setup) and never carries a setup link: only the setup-link email does, so
 * the follow-up names that email instead. The sign-off is added by the email itself.
 */
export function draftFollowUp(i: FollowUpInput): { subject: string; body: string } {
  const hi = `Hi ${firstOf(i.contactName)},`;
  if (i.result === 'no_answer') {
    const again = i.nextCall ? `I have us down for ${fmtWhen(i.nextCall.scheduledAt)}.` : i.followUpAt ? `I’ll try you again on ${fmtDay(i.followUpAt)}.` : 'Reply with a time that suits you and I’ll call then.';
    return { subject: clipSubject(`${i.courseName}: sorry I missed you`), body: [hi, 'Sorry I missed you on our call today.', again].join('\n\n') };
  }
  const parts: string[] = [hi, 'Thanks for the time on our call.'];
  if (i.covered.length) parts.push(['Here is what we covered:', ...i.covered.map(c => { const note = c.note.replace(/\s+/g, ' ').trim(); return note ? `- ${c.topic}: ${note}` : `- ${c.topic}`; })].join('\n'));
  const next: string[] = [];
  if (i.saidYes) {
    next.push(i.courseMade
      ? `Your setup link is in a separate email from GreenReserve, titled “Set up ${i.courseName} on GreenReserve”. It works for ${i.linkDays} days and takes you through setup in seven steps, starting with the agreements.`
      : 'Next I’ll send your setup link. It takes you through setup in seven steps, starting with the agreements.');
  }
  if (i.nextCall) next.push(`Our next call is ${fmtWhen(i.nextCall.scheduledAt)}${i.nextCall.direction === 'they_call' ? '. You call me' : '. I’ll call you'}.`);
  else if (i.followUpAt && !i.saidYes) next.push(`I’ll follow up on ${fmtDay(i.followUpAt)}.`);
  if (i.nextStep?.trim()) next.push(`Before then: ${i.nextStep.trim().replace(/\.$/, '')}.`);
  if (next.length) parts.push(next.join(' '));
  parts.push('Reply to this email with any questions.');
  return { subject: clipSubject(`${i.courseName}: what we covered${next.length ? ' and what’s next' : ''}`), body: parts.join('\n\n') };
}

/** A plain message from the page that follows no call. */
export function draftMessage(i: { contactName: string; courseName: string }): { subject: string; body: string } {
  return { subject: clipSubject(`${i.courseName} and GreenReserve`), body: `Hi ${firstOf(i.contactName)},\n\n` };
}

export function validateEmail(input: { subject?: unknown; body?: unknown }): { subject: string; body: string } | { error: string } {
  const subject = String(input.subject ?? '').replace(/\s+/g, ' ').trim();
  const body = String(input.body ?? '').replace(/\r\n/g, '\n').trim();
  if (!subject) return { error: 'Give the email a subject.' };
  if (subject.length > EMAIL_SUBJECT_MAX) return { error: `Keep the subject under ${EMAIL_SUBJECT_MAX} characters.` };
  if (!body) return { error: 'Write the email first.' };
  if (body.length > EMAIL_BODY_MAX) return { error: `That email is too long — keep it under ${EMAIL_BODY_MAX.toLocaleString()} characters.` };
  return { subject, body };
}

// ── The timeline ──
export type TimelineKind = 'inquiry' | 'email' | 'call' | 'touch' | 'status' | 'note' | 'setup';
/** `lines`: for a call, what was covered, one line per agenda topic that has a note. */
export type TimelineItem = { at: string; kind: TimelineKind; text: string; detail?: string | null; by?: string | null; lines?: string[] };
export const byNewest = (a: { at: string }, b: { at: string }) => new Date(b.at).getTime() - new Date(a.at).getTime();

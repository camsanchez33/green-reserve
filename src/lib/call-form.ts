// @brain call-form
// The structured call form (Cam 2026-12-07: "the call form for when they first do the call should be a lot more
// structured and better for the admin"). The call guide on the one page per course (/admin/inquiries/[id]) is the
// approved 11-topic agenda (lib/inquiry-call AGENDA, in its order); this file gives each topic a few quick fields
// (chips, picks, short inputs) in place of one notes box, the outcome at the foot with what each result needs, a
// readable line per topic for the timeline, and what the answers can pre-fill in the owner's setup.
//
// Pure and client-safe: no database, no server imports. Stored on Call.formJson (nullable JSON, additive); the
// per-topic note stays where it always was (Call.answersJson, lib/call-answers), so every older reader still works.
// lib/call-form-server.ts saves and logs; /api/admin/course-path serves both (pipeline area, manager+ to write).
//
// Who sees what (the page's existing rule): the picks and numbers are a summary any pipeline login may read; what
// was typed (a short text field, a note, a reason's note) can carry a name or a number, so it is support and up.
import { AGENDA } from './inquiry-call';
import { normalizeHttpUrl } from './settings-validation';

export type FormFieldType = 'money' | 'time' | 'date' | 'int' | 'yn' | 'pick' | 'chips' | 'days' | 'text';
export type FormField = {
  key: string;
  label: string;
  type: FormFieldType;
  /** pick and chips: [value, label] */
  options?: readonly (readonly [string, string])[];
  /** int: the range accepted */
  min?: number;
  max?: number;
  /** A word after the value in the summary ("min", "members"). */
  unit?: string;
};
export type FormValue = string | number | boolean | string[] | number[];
export type TopicAnswers = { covered: boolean; fields: Record<string, FormValue> };
export type FormResult = 'said_yes' | 'follow_up_call' | 'thinking' | 'not_a_fit' | 'no_answer';
export type FormOutcome = { result?: FormResult; reason?: string; reasonNote?: string };
export type CallForm = { v: 1; topics: Record<string, TopicAnswers>; outcome: FormOutcome };

export const FORM_TEXT_MAX = 160;
export const FORM_MONEY_MAX_CENTS = 1_000_000;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map(m => [m, m] as const);
const WHO_SENDS = [['they_send', 'They send it'], ['from_site', 'We take it from their site'], ['none_yet', 'None yet']] as const;
export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The fields under each agenda topic, by the topic's key (lib/inquiry-call AGENDA). Every field is optional. */
export const TOPIC_FIELDS: Record<string, FormField[]> = {
  green_fees: [
    { key: 'weekday', label: 'Weekday', type: 'money' },
    { key: 'weekend', label: 'Weekend', type: 'money' },
    { key: 'twilight', label: 'Twilight', type: 'money' },
    { key: 'nine', label: '9 holes', type: 'money' },
    { key: 'seniorJunior', label: 'Senior or junior rates', type: 'yn' },
  ],
  tee_times: [
    { key: 'holes', label: 'Holes', type: 'pick', options: [['9', '9'], ['18', '18'], ['27', '27'], ['36', '36']] },
    { key: 'par', label: 'Par', type: 'int', min: 27, max: 150 },
    { key: 'interval', label: 'Interval', type: 'pick', unit: 'min', options: [['7', '7'], ['8', '8'], ['9', '9'], ['10', '10'], ['12', '12'], ['15', '15']] },
    { key: 'first', label: 'First tee time', type: 'time' },
    { key: 'last', label: 'Last tee time', type: 'time' },
    { key: 'perDay', label: 'Tee times a day', type: 'int', min: 1, max: 400 },
  ],
  booking_today: [
    { key: 'how', label: 'Takes tee times by', type: 'chips', options: [['phone', 'Phone'], ['walk_in', 'Walk-in'], ['paper', 'Paper sheet'], ['own_site', 'Own website'], ['marketplace', 'GolfNow or similar'], ['software', 'Other software']] },
    { key: 'software', label: 'Which software', type: 'text' },
    { key: 'contractEnds', label: 'Contract ends', type: 'text' },
    { key: 'pains', label: 'Pain points', type: 'chips', options: [['no_shows', 'No-shows'], ['phone_tied_up', 'Phone tied up'], ['marketplace_fees', 'Marketplace fees or barter times'], ['double_bookings', 'Double bookings'], ['no_online', 'No online booking'], ['collecting', 'Collecting payment'], ['staff_time', 'Staff time'], ['reporting', 'No reporting']] },
  ],
  resident_member: [
    { key: 'resident', label: 'Resident rate', type: 'yn' },
    { key: 'residentProof', label: 'Residency shown by', type: 'pick', options: [['id', 'ID at the counter'], ['list', 'A list they keep'], ['none', 'Nothing today']] },
    { key: 'memberships', label: 'Memberships or passes', type: 'yn' },
    { key: 'memberCount', label: 'Members', type: 'int', min: 0, max: 20000 },
    { key: 'membersPayPerRound', label: 'Members pay per round', type: 'yn' },
    { key: 'membersBookEarlier', label: 'Members book earlier', type: 'yn' },
  ],
  cancellation: [
    { key: 'hasPolicy', label: 'Has a policy', type: 'yn' },
    { key: 'window', label: 'Cancel by', type: 'pick', unit: 'h before', options: [['24', '24'], ['48', '48'], ['72', '72']] },
    { key: 'chargesFee', label: 'Charges a late fee', type: 'yn' },
    { key: 'noShows', label: 'No-shows happen', type: 'pick', options: [['rarely', 'Rarely'], ['weekly', 'Every week'], ['daily', 'Most days']] },
  ],
  carts_caddies: [
    { key: 'carts', label: 'Carts', type: 'pick', options: [['walk', 'Walking allowed'], ['weekdays', 'Walking weekdays only'], ['required', 'Cart required']] },
    { key: 'cartFee', label: 'Cart fee', type: 'money' },
    { key: 'cartIncluded', label: 'Cart included in the green fee', type: 'yn' },
    { key: 'range', label: 'Driving range', type: 'yn' },
    { key: 'caddies', label: 'Caddies', type: 'yn' },
  ],
  season_hours: [
    { key: 'yearRound', label: 'Open all year', type: 'yn' },
    { key: 'opens', label: 'Season opens', type: 'pick', options: MONTHS },
    { key: 'closes', label: 'Season closes', type: 'pick', options: MONTHS },
    { key: 'days', label: 'Days open', type: 'days' },
  ],
  protected_times: [
    { key: 'leagues', label: 'Leagues', type: 'yn' },
    { key: 'outings', label: 'Outside outings', type: 'yn' },
    { key: 'outingsOften', label: 'Outings', type: 'pick', options: [['weekly', 'Weekly'], ['monthly', 'Monthly'], ['seasonally', 'A few a season'], ['rarely', 'Rarely']] },
    { key: 'memberBlocks', label: 'Member-only times', type: 'yn' },
  ],
  assets: [
    { key: 'logo', label: 'Logo', type: 'pick', options: WHO_SENDS },
    { key: 'photos', label: 'Photos', type: 'pick', options: WHO_SENDS },
    { key: 'by', label: 'By', type: 'date' },
    { key: 'website', label: 'Website', type: 'text' },
    { key: 'address', label: 'Street address', type: 'text' },
  ],
  people: [
    { key: 'decider', label: 'Who decides', type: 'text' },
    { key: 'deciderRole', label: 'Their role', type: 'pick', options: [['owner', 'Owner'], ['gm', 'General manager'], ['pro', 'Head pro'], ['parks', 'Parks director'], ['board', 'Board or town'], ['other', 'Other']] },
    { key: 'others', label: 'Who else is involved', type: 'text' },
    { key: 'dayToDay', label: 'Runs the tee sheet day to day', type: 'text' },
    { key: 'needsSignOff', label: 'Needs a board or town sign-off', type: 'yn' },
  ],
  fee_model: [
    { key: 'showed', label: 'What we showed', type: 'chips', options: [['fee_model', 'Fee model'], ['booking_page', 'Golfer booking page'], ['tee_sheet', 'Tee sheet'], ['check_in', 'Check-in and register'], ['memberships', 'Memberships'], ['go_live', 'Go-live steps']] },
    { key: 'timing', label: 'Wants to start', type: 'pick', options: [['asap', 'As soon as possible'], ['2w', 'Within 2 weeks'], ['month', 'Within a month'], ['season', 'Before next season'], ['unsure', 'Not sure yet']] },
    { key: 'objections', label: 'Objections', type: 'chips', options: [['golfer_fee', 'Golfers paying the booking fee'], ['switching', 'Effort to switch'], ['contract', 'Under contract'], ['happy', 'Happy with what they have'], ['sign_off', 'Needs sign-off'], ['payouts', 'Stripe and payouts'], ['training', 'Staff training'], ['other', 'Something else']] },
  ],
};

/** The form's topics: the agenda, in order, each with its fields. */
export const FORM_TOPICS = AGENDA.map(a => ({ key: a.key, label: a.label, short: a.short, fields: TOPIC_FIELDS[a.key] ?? [] }));

// ── The outcome ──
export const FORM_RESULTS: { key: FormResult; label: string }[] = [
  { key: 'said_yes', label: 'Said yes' },
  { key: 'follow_up_call', label: 'Follow-up call' },
  { key: 'thinking', label: 'Thinking it over' },
  { key: 'not_a_fit', label: 'Not a fit' },
  { key: 'no_answer', label: 'No answer' },
];
export const FORM_RESULT_LABEL = Object.fromEntries(FORM_RESULTS.map(r => [r.key, r.label])) as Record<FormResult, string>;
/** Why it is not a fit: the closed reasons the pipeline already counts (lib/inquiry-status CLOSED_REASONS). */
export const NOT_FIT_REASONS: readonly (readonly [string, string])[] = [
  ['Not a fit', 'Not a fit for us'],
  ['Uses another platform', 'Staying with what they use'],
  ['Price', 'Price'],
  ['Not now', 'Timing: not now'],
  ['Other', 'Something else'],
];
/** The one reason that keeps a recheck date (the Outreach list's Not now). */
export const RECHECK_REASON = 'Not now';

export const emptyForm = (): CallForm => ({ v: 1, topics: {}, outcome: {} });

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩﻿]/g;
const oneLine = (v: string, max: number) => v.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

/** One value, cleaned to its field's type, or undefined when it is not usable. */
export function cleanValue(f: FormField, v: unknown): FormValue | undefined {
  const has = (x: unknown): x is string => typeof x === 'string' && (f.options ?? []).some(([val]) => val === x);
  switch (f.type) {
    case 'money': return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= FORM_MONEY_MAX_CENTS ? v : undefined;
    case 'int': return typeof v === 'number' && Number.isInteger(v) && v >= (f.min ?? 0) && v <= (f.max ?? 1_000_000) ? v : undefined;
    case 'time': return typeof v === 'string' && TIME_RE.test(v) ? v : undefined;
    case 'date': return typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()) ? v : undefined;
    case 'yn': return typeof v === 'boolean' ? v : undefined;
    case 'pick': return has(v) ? v : undefined;
    case 'chips': {
      if (!Array.isArray(v)) return undefined;
      const picked = (f.options ?? []).map(([val]) => val).filter(val => v.includes(val));
      return picked.length ? picked : undefined;
    }
    case 'days': {
      if (!Array.isArray(v)) return undefined;
      const days = [...new Set(v.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
      return days.length ? days : undefined;
    }
    case 'text': { const s = typeof v === 'string' ? oneLine(v, FORM_TEXT_MAX) : ''; return s || undefined; }
  }
}

function cleanOutcome(o: unknown): FormOutcome {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
  const i = o as Record<string, unknown>;
  const out: FormOutcome = {};
  if (FORM_RESULTS.some(r => r.key === i.result)) out.result = i.result as FormResult;
  if (out.result === 'not_a_fit') {
    if (NOT_FIT_REASONS.some(([k]) => k === i.reason)) out.reason = i.reason as string;
    const note = typeof i.reasonNote === 'string' ? oneLine(i.reasonNote, FORM_TEXT_MAX) : '';
    if (note) out.reasonNote = note;
  }
  return out;
}

/** Anything (a stored row, a request body, junk) → a form holding only known topics, known fields, well-typed values. */
export function validateForm(input: unknown): CallForm {
  const out = emptyForm();
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  const i = input as { topics?: unknown; outcome?: unknown };
  const topics = i.topics && typeof i.topics === 'object' && !Array.isArray(i.topics) ? i.topics as Record<string, unknown> : {};
  for (const t of FORM_TOPICS) {
    const raw = topics[t.key];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const r = raw as { covered?: unknown; fields?: unknown };
    const rf = r.fields && typeof r.fields === 'object' && !Array.isArray(r.fields) ? r.fields as Record<string, unknown> : {};
    const fields: Record<string, FormValue> = {};
    for (const f of t.fields) { const v = cleanValue(f, rf[f.key]); if (v !== undefined) fields[f.key] = v; }
    if (r.covered === true || Object.keys(fields).length) out.topics[t.key] = { covered: r.covered === true, fields };
  }
  out.outcome = cleanOutcome(i.outcome);
  return out;
}

/** What an autosave sends: only what changed. A field set to null is cleared. */
export type FormPatch = { topics?: Record<string, { covered?: boolean; fields?: Record<string, unknown> }>; outcome?: FormOutcome | null };

/** The form with a patch applied, or the reason the patch is refused (an unknown topic or field, a bad value). */
export function applyFormPatch(form: CallForm, patch: unknown): CallForm | string {
  if (patch == null) return form;
  if (typeof patch !== 'object' || Array.isArray(patch)) return 'Send the call form as topics and fields.';
  const p = patch as FormPatch;
  const next: CallForm = { v: 1, topics: Object.fromEntries(Object.entries(form.topics).map(([k, t]) => [k, { covered: t.covered, fields: { ...t.fields } }])), outcome: { ...form.outcome } };
  if (p.topics != null) {
    if (typeof p.topics !== 'object' || Array.isArray(p.topics)) return 'Send the call form as topics and fields.';
    for (const [key, change] of Object.entries(p.topics)) {
      const topic = FORM_TOPICS.find(t => t.key === key);
      if (!topic) return `Unknown agenda topic "${key}".`;
      if (!change || typeof change !== 'object' || Array.isArray(change)) return 'Send each topic as its fields.';
      const cur = next.topics[key] ?? { covered: false, fields: {} };
      if (change.covered !== undefined) { if (typeof change.covered !== 'boolean') return 'A topic is covered or it is not.'; cur.covered = change.covered; }
      if (change.fields != null) {
        if (typeof change.fields !== 'object' || Array.isArray(change.fields)) return 'Send each topic as its fields.';
        for (const [fk, v] of Object.entries(change.fields)) {
          const f = topic.fields.find(x => x.key === fk);
          if (!f) return `Unknown field "${fk}" under ${topic.short}.`;
          if (v === null || v === '' || (Array.isArray(v) && v.length === 0)) { delete cur.fields[fk]; continue; }
          const clean = cleanValue(f, v);
          if (clean === undefined) return `${topic.short}: ${f.label} isn’t a value that fits.`;
          cur.fields[fk] = clean;
        }
      }
      next.topics[key] = cur;
    }
  }
  if (p.outcome !== undefined) next.outcome = cleanOutcome(p.outcome);
  return validateForm(next);
}

// ── Reading it back ──
const money = (c: number) => (c % 100 === 0 ? `$${c / 100}` : `$${(c / 100).toFixed(2)}`);
const clock = (v: string) => { const [h, m] = v.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const optLabel = (f: FormField, v: string) => (f.options ?? []).find(([val]) => val === v)?.[1] ?? v;

/** One field's value in words ("$38", "7:00 AM", "Phone, Walk-in"). */
export function valueText(f: FormField, v: FormValue): string {
  switch (f.type) {
    case 'money': return money(v as number);
    case 'int': return `${(v as number).toLocaleString('en-US')}${f.unit ? ` ${f.unit}` : ''}`;
    case 'time': return clock(v as string);
    case 'date': return new Date(`${v}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
    case 'yn': return v ? 'yes' : 'no';
    case 'pick': return `${optLabel(f, v as string)}${f.unit ? ` ${f.unit}` : ''}`;
    case 'chips': return (v as string[]).map(x => optLabel(f, x)).join(', ');
    case 'days': return (v as number[]).length === 7 ? 'every day' : (v as number[]).map(d => DAY_LABELS[d]).join(' ');
    case 'text': return v as string;
  }
}

export type FormLine = { key: string; short: string; text: string; note: string };

/**
 * One readable line per topic that was covered or has anything captured, in agenda order: the timeline's record of
 * the call. `full` false (below support) leaves out what was typed: short text fields and notes.
 */
export function formLines(form: CallForm, notes: Record<string, string>, full: boolean): FormLine[] {
  const out: FormLine[] = [];
  for (const t of FORM_TOPICS) {
    const a = form.topics[t.key];
    const note = full ? (notes[t.key] ?? '').replace(/\s+/g, ' ').trim() : '';
    const parts = t.fields.filter(f => a?.fields[f.key] !== undefined && (full || f.type !== 'text'))
      .map(f => (f.type === 'money' || f.type === 'time' ? `${f.label} ${valueText(f, a!.fields[f.key])}` : `${f.label}: ${valueText(f, a!.fields[f.key])}`));
    if (!a?.covered && !parts.length && !note) continue;
    out.push({ key: t.key, short: t.short, text: parts.join(' · '), note });
  }
  return out;
}
/** A line as the timeline prints it: "Green fees: Weekday $38 · Weekend $46 — note". */
export const lineText = (l: FormLine) => { const body = [l.text, l.note].filter(Boolean).join(' — '); return body ? `${l.short}: ${body}` : `${l.short}: covered`; };

/** What a login below support may read of a form: no typed text. */
export function redactForm(form: CallForm): CallForm {
  const out = emptyForm();
  for (const t of FORM_TOPICS) {
    const a = form.topics[t.key];
    if (!a) continue;
    out.topics[t.key] = { covered: a.covered, fields: Object.fromEntries(t.fields.filter(f => f.type !== 'text' && a.fields[f.key] !== undefined).map(f => [f.key, a.fields[f.key]])) };
  }
  out.outcome = { ...(form.outcome.result ? { result: form.outcome.result } : {}), ...(form.outcome.reason ? { reason: form.outcome.reason } : {}) };
  return out;
}

/**
 * How a logged call went, in the form's words, or null. The form's outcome is trusted only when it agrees with what
 * the call log itself recorded (Call.result) and the call was not cancelled: an outcome left on a draft by a log
 * that was refused, on a call later cancelled or logged another way, is never read back as how it went.
 */
export const LOGGED_AS: Record<FormResult, string> = { said_yes: 'said_yes', follow_up_call: 'follow_up', thinking: 'follow_up', not_a_fit: 'not_now', no_answer: 'no_answer' };
export function loggedOutcome(form: CallForm, call: { outcome: string; result: string | null }): FormOutcome | null {
  const r = form.outcome.result;
  if (!r || call.outcome === 'scheduled' || call.outcome === 'cancelled' || LOGGED_AS[r] !== call.result) return null;
  return form.outcome;
}

export const coveredCount = (form: CallForm) => FORM_TOPICS.filter(t => form.topics[t.key]?.covered).length;

// ── The outcome's required next step ──
export type OutcomeInput = { result?: unknown; nextCallAt?: unknown; checkBackAt?: unknown; reason?: unknown; reasonNote?: unknown; recheckAt?: unknown; tryAgainAt?: unknown };
export type OutcomePlan = {
  result: FormResult;
  /** What lib/outreach-server logOutreachCall is asked to log (its four results). */
  log: { result: 'said_yes' | 'follow_up' | 'not_now' | 'no_answer'; followUpAt?: string; recheckAt?: string; closedReason?: string };
  /** A follow-up call: the next call to put on the calendar once this one is logged. */
  nextCallAt: string | null;
  outcome: FormOutcome;
};
const DAY = 86_400_000;
const instant = (v: unknown): Date | null => { if (typeof v !== 'string' || !v) return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d; };

/** Each result with the next step it needs: a follow-up call needs its time, thinking it over a day to check back,
 *  not a fit a reason. Returns what to log, or the sentence that says what is missing. */
export function planOutcome(i: OutcomeInput, now: Date = new Date()): OutcomePlan | { error: string } {
  const result = FORM_RESULTS.find(r => r.key === i.result)?.key;
  if (!result) return { error: 'Pick how the call went.' };
  const future = (d: Date | null, maxDays: number) => !!d && d.getTime() > now.getTime() && d.getTime() <= now.getTime() + maxDays * DAY;
  if (result === 'said_yes') return { result, log: { result: 'said_yes' }, nextCallAt: null, outcome: { result } };
  if (result === 'follow_up_call') {
    const at = instant(i.nextCallAt);
    if (!at) return { error: 'Pick the date and time of the follow-up call.' };
    if (!future(at, 365)) return { error: 'Pick a time for the follow-up call in the next year.' };
    return { result, log: { result: 'follow_up', followUpAt: at.toISOString() }, nextCallAt: at.toISOString(), outcome: { result } };
  }
  if (result === 'thinking') {
    const at = instant(i.checkBackAt);
    if (!at) return { error: 'Pick the day to check back with them.' };
    if (!future(at, 730)) return { error: 'Pick a day to check back in the next two years.' };
    return { result, log: { result: 'follow_up', followUpAt: at.toISOString() }, nextCallAt: null, outcome: { result } };
  }
  if (result === 'not_a_fit') {
    const reason = NOT_FIT_REASONS.find(([k]) => k === i.reason)?.[0];
    if (!reason) return { error: 'Pick why it isn’t a fit.' };
    const note = typeof i.reasonNote === 'string' ? oneLine(i.reasonNote, FORM_TEXT_MAX) : '';
    const recheck = reason === RECHECK_REASON ? instant(i.recheckAt) : null;
    if (recheck && !future(recheck, 730)) return { error: 'Pick a recheck date in the next two years.' };
    return { result, log: { result: 'not_now', closedReason: reason, ...(recheck ? { recheckAt: recheck.toISOString() } : {}) }, nextCallAt: null, outcome: { result, reason, ...(note ? { reasonNote: note } : {}) } };
  }
  const again = instant(i.tryAgainAt);
  if (again && !future(again, 730)) return { error: 'Pick a day to try again in the next two years.' };
  return { result, log: { result: 'no_answer', ...(again ? { followUpAt: again.toISOString() } : {}) }, nextCallAt: null, outcome: { result } };
}

// ── What the answers pre-fill in the owner's setup ──
/**
 * Call answers that are also setup data. `course` is written onto the NEW course when it is created from the inquiry
 * (Create course and send setup link): plain facts on a row nobody has typed into yet, so nothing of the owner's is
 * ever overwritten, and no setup page is marked done by it (a page is done only when the owner presses Continue).
 * `owner` is the rest (tee times, rates, memberships, the cart fee, the range): the owner's own to set (rates and the
 * tee sheet are a priced schedule; memberships and the range are their answers to setup questions, and a range
 * written here would read as "range balls are free"), so it is read here and NOT written.
 */
export type SetupPrefill = {
  course: { holes?: number; par?: number; website?: string; address?: string };
  owner: {
    intervalMinutes?: number; firstTeeTime?: string; lastTeeTime?: string;
    weekdayCents?: number; weekendCents?: number; twilightCents?: number; cartFeeCents?: number; hasMemberships?: boolean; hasDrivingRange?: boolean;
  };
};
export const PREFILL_LABEL: Record<keyof SetupPrefill['course'], string> = { holes: 'Holes', par: 'Par', website: 'Website', address: 'Address' };

/** `forms`: the inquiry's logged calls, newest first. The newest call that answered a question wins. */
export function setupPrefill(forms: CallForm[]): SetupPrefill {
  const get = (topic: string, key: string): FormValue | undefined => { for (const f of forms) { const v = f.topics[topic]?.fields[key]; if (v !== undefined) return v; } return undefined; };
  const num = (v: FormValue | undefined) => (typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : undefined);
  const str = (v: FormValue | undefined) => (typeof v === 'string' ? v : undefined);
  const out: SetupPrefill = { course: {}, owner: {} };
  // Holes and par only as a shape the course row can hold by itself: 9 or 18 holes, and a par inside that shape's
  // range (the owner's Holes and nines step, lib/course-shape-setup validate: 27 to 40 for nine, 54 to 80 for 18).
  // 27 or 36 holes need nines and rounds, which only that step makes, so both are left for the owner there.
  const holesAnswer = num(get('tee_times', 'holes'));
  const holes = holesAnswer === 9 || holesAnswer === 18 ? holesAnswer : undefined;
  if (holes) out.course.holes = holes;
  const par = num(get('tee_times', 'par'));
  // With holes unanswered the new course is 18 holes (the column's default), so par is checked against 18.
  const shape = holes ?? (holesAnswer === undefined ? 18 : null);
  if (par !== undefined && shape && (shape === 9 ? par >= 27 && par <= 40 : par >= 54 && par <= 80)) out.course.par = par;
  // The website as the owner's own save stores it (lib/settings-validation normalizeHttpUrl): a whole http(s) address.
  const site = normalizeHttpUrl(str(get('assets', 'website')) ?? ''); if (site) out.course.website = site;
  const address = str(get('assets', 'address')); if (address) out.course.address = address;
  const interval = num(get('tee_times', 'interval')); if (interval) out.owner.intervalMinutes = interval;
  const first = str(get('tee_times', 'first')); if (first) out.owner.firstTeeTime = first;
  const last = str(get('tee_times', 'last')); if (last) out.owner.lastTeeTime = last;
  for (const [k, to] of [['weekday', 'weekdayCents'], ['weekend', 'weekendCents'], ['twilight', 'twilightCents']] as const) { const c = num(get('green_fees', k)); if (c !== undefined) out.owner[to] = c; }
  const cart = num(get('carts_caddies', 'cartFee')); if (cart !== undefined) out.owner.cartFeeCents = cart;
  const mem = get('resident_member', 'memberships'); if (typeof mem === 'boolean') out.owner.hasMemberships = mem;
  const range = get('carts_caddies', 'range'); if (typeof range === 'boolean') out.owner.hasDrivingRange = range;
  return out;
}

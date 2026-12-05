// Cal.com booking questions → the course's call brief (Cam 2026-12-05: "can we make it so the Cal.com booking asks
// the information needed for the call, like course name and some other general questions").
//
// CALCOM_QUESTIONS is the ONE list of booking questions Cam creates in Cal.com (Event type → Advanced → Booking
// questions); docs/CALCOM.md walks through it field by field, and the two must match. The webhook
// (src/app/api/calcom/webhook/route.ts) reads the answers by identifier and fills the inquiry's EMPTY brief fields
// only; what admin or the inquiry form already filled is never overwritten.
//
// Pure and client-safe: no database, no server imports. Every answer is untrusted text typed by a stranger: it is
// trimmed, length-capped, stripped of control and bidi-override characters, and stored as plain text (React
// renders it as text; nothing here is ever HTML).
import { cleanWebsite, LIMITS } from './outreach';

export type CalcomQuestionType = 'short' | 'long' | 'select';
export type CalcomQuestion = {
  /** Cal.com's "Identifier" box, exactly. Matching also ignores case, hyphens and underscores (course_name = course-name). */
  id: string;
  /** What the course sees on the booking form. Also matched, for Cal.com's older customInputs (keyed by label). */
  label: string;
  type: CalcomQuestionType;
  required: boolean;
  /** For a select: what the course picks, and the words the brief shows for it. */
  options?: { label: string; brief: string }[];
  /** Placeholder text Cal.com can show in the box (optional). */
  hint?: string;
};

export const ROLE_OPTIONS = [
  { label: 'Owner', brief: 'Owner' }, { label: 'General manager', brief: 'General manager' },
  { label: 'Head pro', brief: 'Head pro' }, { label: 'Something else', brief: 'Other' },
];

/**
 * In form order. Cal.com's own Name, Email and phone fields come first and stay as they are. Cam 2026-12-05: the
 * form does NOT ask holes, how they take tee times today or green fees; those stay brief basics admin fills in on
 * the call, and the webhook never maps them even if a question with that identifier is added.
 */
export const CALCOM_QUESTIONS: CalcomQuestion[] = [
  { id: 'course-name', label: 'Course name', type: 'short', required: true },
  { id: 'town-state', label: 'Town and state', type: 'short', required: true, hint: 'Springfield, IL' },
  { id: 'website', label: 'Course website', type: 'short', required: false },
  { id: 'role', label: 'Your role at the course', type: 'select', required: true, options: ROLE_OPTIONS },
  { id: 'anything-else', label: 'Anything you want us to know before the call?', type: 'long', required: false },
];

/** Older spellings the webhook has always accepted for the course name. */
const COURSE_NAME_ALIASES = ['coursename', 'course', 'golfcourse'];
export const NOTES_MAX = 1000;

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
// C0/C1 controls (except newline and tab, handled per field), zero-width and bidi-override characters.
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
// Half of a surrogate pair on its own (in the input, or left by cutting an emoji in two): Postgres refuses the string,
// so the demo booking would fail and Cal.com retry it forever. Dropped before and after every cut.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export const wellFormed = (v: string) => v.replace(LONE_SURROGATE, '');
const cut = (v: string, max: number) => wellFormed(v.slice(0, max));
/** One line: no newlines or tabs, runs of spaces collapsed, capped. */
export const oneLine = (v: string, max: number) => cut(wellFormed(v).replace(INVISIBLE, '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim(), max).trim();
/** Several lines kept (the course's own paragraphs), at most two blank lines in a row, capped. */
const paragraphs = (v: string, max: number) => cut(wellFormed(v).replace(/\r\n?/g, '\n').replace(INVISIBLE, '').replace(/[ \t]+/g, ' ')
  .split('\n').map(l => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim(), max).trim();

/** A response value as text. Cal.com sends a string, a number, a boolean, a list (checkbox/multiselect) or `{ value }`. */
function textOf(v: unknown, depth = 0): string {
  if (depth > 2 || v == null) return '';
  if (typeof v === 'string') return v.length > 20_000 ? cut(v, 20_000) : wellFormed(v);
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (Array.isArray(v)) return v.slice(0, 10).map(x => textOf(x, depth + 1)).filter(s => s.trim()).join(', ');
  if (typeof v === 'object' && 'value' in (v as object)) return textOf((v as { value?: unknown }).value, depth + 1);
  return '';
}

/**
 * Every answer in a booking payload, by normalised identifier (lower case, letters and digits only). Reads, in order
 * of trust: `responses` (Cal.com today: `{ [identifier]: { label, value, isHidden } }` or a bare value),
 * `userFieldsResponses` (same shape, the event's own questions only) and the old `customInputs` (`{ [label]: value }`).
 * The first non-empty answer for a key wins. A field hidden from the course is ignored.
 */
export function readCalcomAnswers(p: { responses?: unknown; userFieldsResponses?: unknown; customInputs?: unknown } | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const src of [p?.responses, p?.userFieldsResponses, p?.customInputs]) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    for (const [k, v] of Object.entries(src as Record<string, unknown>).slice(0, 100)) {
      if (v && typeof v === 'object' && !Array.isArray(v) && (v as { isHidden?: unknown }).isHidden === true) continue;
      const nk = key(k);
      const s = textOf(v).trim();
      if (nk && s && !out.has(nk)) out.set(nk, s);
    }
  }
  return out;
}

function answerFor(a: Map<string, string>, q: CalcomQuestion, aliases: string[] = []): string {
  for (const k of [key(q.id), key(q.label), ...aliases]) { const v = a.get(k); if (v) return v; }
  return '';
}

/** The option picked, by its label (any case, spacing or punctuation); a typed answer that matches none is kept as typed. */
function pick(v: string, options: { label: string; brief: string }[]): string {
  const parts = v.split(',').map(s => s.trim()).filter(Boolean);
  const mapped = parts.map(p => options.find(o => key(o.label) === key(p) || key(o.brief) === key(p))?.brief ?? p);
  return [...new Set(mapped)].join(', ');
}

const STATES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE',
  districtofcolumbia: 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
  kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', newhampshire: 'NH', newjersey: 'NJ', newmexico: 'NM',
  newyork: 'NY', northcarolina: 'NC', northdakota: 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', rhodeisland: 'RI',
  southcarolina: 'SC', southdakota: 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA',
  westvirginia: 'WV', wisconsin: 'WI', wyoming: 'WY',
};
const CODES = new Set(Object.values(STATES));
const stateCode = (s: string): string | null => {
  const t = s.replace(/\./g, '').trim();
  if (/^[a-z]{2}$/i.test(t) && CODES.has(t.toUpperCase())) return t.toUpperCase();
  return STATES[key(t)] ?? null;
};

/**
 * "Springfield, IL", "Springfield, Illinois", "Springfield, IL 62701", "Springfield, IL, USA" → city + state code: a
 * state after a comma, by code or full name, in any case. Without a comma, only a two-letter code typed in CAPITALS
 * after the town ("Springfield IL"): a trailing state NAME without a comma is too often part of the town (Port
 * Washington, Kansas City Missouri being rare next to Port Washington NY), and a lower-case pair is too often a word
 * ("Come on in"). Anything else is kept whole as the town, state left unknown.
 */
export function parseTownState(input: string): { city: string; state: string } {
  const v = oneLine(input, LIMITS.town + LIMITS.state).replace(/[\s,]+\d{5}(-\d{4})?$/, '').replace(/,\s*(usa?|united states( of america)?)\.?$/i, '').trim();
  if (!v) return { city: '', state: '' };
  const comma = v.lastIndexOf(',');
  if (comma > 0) {
    const st = stateCode(v.slice(comma + 1));
    const city = v.slice(0, comma).replace(/,+$/, '').trim();
    if (st && city) return { city: cut(city, LIMITS.town).trim(), state: st };
  }
  const m = /^(.*\S)\s+([A-Z]{2})$/.exec(v);
  if (m && comma < 0 && CODES.has(m[2])) return { city: cut(m[1], LIMITS.town).trim(), state: m[2] };
  return { city: cut(v, LIMITS.town).trim(), state: '' };
}

/** What the booking told us, each field cleaned and only when it is usable. */
export type CalcomBrief = {
  courseName?: string; city?: string; state?: string; website?: string; role?: string; notes?: string;
};

export function briefFromAnswers(a: Map<string, string>): CalcomBrief {
  const q = Object.fromEntries(CALCOM_QUESTIONS.map(x => [x.id, x])) as Record<string, CalcomQuestion>;
  const b: CalcomBrief = {};
  const name = oneLine(answerFor(a, q['course-name'], COURSE_NAME_ALIASES), LIMITS.name);
  if (name) b.courseName = name;
  const town = answerFor(a, q['town-state']);
  if (town) {
    const t = parseTownState(town);
    if (t.city) b.city = t.city;
    if (t.state) b.state = t.state;
  }
  const site = cleanWebsite(oneLine(answerFor(a, q.website), LIMITS.text));
  if (site) b.website = site;
  const role = oneLine(pick(oneLine(answerFor(a, q.role), 100), ROLE_OPTIONS), 100);
  if (role) b.role = role;
  const notes = paragraphs(answerFor(a, q['anything-else']), NOTES_MAX);
  if (notes) b.notes = notes;
  return b;
}

export type BriefFields = {
  courseName: string; city: string; state: string; website: string; contactTitle: string; additionalNotes: string;
};

/**
 * The update for an inquiry: only the fields that are empty now and answered in the booking. Never overwrites.
 * Town and state are one answer, so they are filled together, and only when both are empty: a town from the
 * booking next to a state from somewhere else could name a place that does not exist.
 * The course's note fills "They wrote" (additionalNotes) only when that is empty. When the course already wrote
 * something there (the inquiry form), the note is kept apart (bookingNote): additionalNotes is quoted back to the
 * course as "You asked: …" in an admin reply (email-staff inquiryReplyEmail), so nothing is ever added to it.
 */
export function fillEmpty(current: BriefFields, b: CalcomBrief, opts: { bookerIsPrimary: boolean }): Partial<BriefFields> {
  const patch: Partial<BriefFields> = {};
  const empty = (v: string | null | undefined) => !v || !v.trim();
  if (b.courseName && empty(current.courseName)) patch.courseName = b.courseName;
  if (b.city && empty(current.city) && empty(current.state)) {
    patch.city = b.city;
    if (b.state) patch.state = b.state;
  }
  if (b.website && empty(current.website)) patch.website = b.website;
  // contactTitle is the role of the inquiry's own contact (its email). Someone else booking (a colleague on an
  // invite link, a second contact of a lead) answers for themselves, not for that person.
  if (b.role && opts.bookerIsPrimary && empty(current.contactTitle)) patch.contactTitle = b.role;
  if (b.notes && empty(current.additionalNotes)) patch.additionalNotes = b.notes;
  return patch;
}

/** The booking's note when it cannot go in "They wrote" (already holding other words), to keep as a page note. */
export function bookingNote(current: Pick<BriefFields, 'additionalNotes'>, b: CalcomBrief): string | null {
  const had = (current.additionalNotes ?? '').trim();
  return b.notes && had && had !== b.notes.trim() ? b.notes : null;
}
/** Who a kept booking note is by, on the page's notes list. */
export const BOOKING_NOTE_AUTHOR = 'From the Cal.com booking';

/** Plain words for each brief field the booking can fill, for the timeline's record of where they came from. */
const FILLED_LABEL: Record<string, string> = {
  courseName: 'Course name', city: 'Town', state: 'State', website: 'Website', contactTitle: 'Role', contactRole: 'Role', additionalNotes: 'What they wrote', note: 'A note',
};
/** "Filled in from the Cal.com booking: Town, State, Role" — null when nothing was filled. */
export function filledLine(keys: string[]): string | null {
  const order = Object.keys(FILLED_LABEL);
  const labels = [...new Set([...keys].sort((x, y) => order.indexOf(x) - order.indexOf(y)).map(k => FILLED_LABEL[k]).filter(Boolean))];
  return labels.length ? `Filled in from the Cal.com booking: ${labels.join(', ')}` : null;
}
/** The brief fields a new demo inquiry takes from its answers, by the names filledLine reads. */
export const demoFilledKeys = (b: CalcomBrief) => [
  b.courseName && 'courseName', b.city && 'city', b.state && 'state', b.website && 'website', b.role && 'contactTitle', b.notes && 'additionalNotes',
].filter((k): k is string => !!k);

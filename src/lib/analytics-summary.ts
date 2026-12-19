// ANALYTICS-6 part 3 (Cam 2026-12-18, decision card; issue #782; approved mockup lanes/dashboard/analytics-mockup.html):
// the written Summary at the bottom of the Tee sheet, Bookings, Golfers, No-shows and Pro shop tabs. Cam: it is written
// by the AI, like the monthly review, not from fixed sentence patterns; two short paragraphs that read the tab's
// numbers for the dates picked; no "Helping" or "Hurting" wording.
//
// This file is the pure part (no database, no model, safe for the page to import): what the model is given, and the
// check its words must pass before anyone sees them. The reads, the stored text, the caps and the model call are in
// lib/analytics-summary-data.
//
// What the model is given (summaryFacts): ONLY the tab's own rows as that login is sent them (lib/analytics-tabs,
// already cut on the server: money rows only with money.payments, cost and margin only for the owner), written the way
// the tab writes them ("$1,240", "64%", "+4 pts"), with the course's name and the dates. So a login without
// money.payments gets a summary written from rows that hold no dollar figure. No golfer is in those rows: the tables
// that name golfers (golfer groups, most bookings, the no-show list) are not part of lib/analytics-tabs' rows, and only
// the tables named in SUMMARY_TABLES are ever passed on, so a table added to a tab later is not sent until it is
// listed here. A custom-amount line's name is free text typed at the register and is never sent (CUSTOM_AMOUNT).
//
// The check (summaryProblems) works from what is allowed, not from a list of what is not. With every name written in
// full taken out of the text (a row's label, a table's name, the course, the dates):
//   - every run of digits must be a value a row shows, written exactly as the row writes it, with its "$", "%", "pts"
//     or unit ("3.4 days") and its minus when the row shows it below zero, standing on its own (never touching a letter: "26k", "5x", "about20%");
//   - no number or quantity is spelled in words (one, two, half, a third, double, dozen, twofold);
//   - two figures side by side only as "from X to Y" (period before, this period), "X against Y" or "X from Y" (this
//     period, period before) or "by X to Y" (the change, this period) of one row; never "N in M", "N out of M", "N/M", "N to M", "N times";
//   - percent only as "%" or "pts";
//   - a label that holds digits only in full, and not straight after a word that would make it read as a quantity
//     ("improved by 1–2 days");
//   - only unaccented letters, the digits 0 to 9 and a short list of punctuation.
// Digits and characters are held to what is allowed. Number words, percent words, unit words, joining words and
// lead-in words are fixed lists: a word that is not on its list passes.
// And on the whole text, names included: no markup, links, addresses or sites, and no telling the reader to get in
// touch or go somewhere. A name the course typed that itself reads like a site or such an instruction is never sent
// to the model at all (NEUTRAL). Text for a login with no money rows may not speak of dollars. What the check cannot
// see is meaning: it does not know which row a figure belongs to, or whether a sentence says up when the row went
// down, beyond those few checked orders and signs. docs/DECISIONS.md (ANALYTICS-6 part 3) lists what it misses.
import { changeOf, changeText, toneOf, valueText, type Range } from './analytics-overview';
import type { DetailRow, DetailTable, TabDetail } from './analytics-tabs';

export type SummaryTab = 'sheet' | 'book' | 'golfers' | 'noshow' | 'shop';
export const SUMMARY_TABS: SummaryTab[] = ['sheet', 'book', 'golfers', 'noshow', 'shop'];
export const isSummaryTab = (v: unknown): v is SummaryTab => typeof v === 'string' && (SUMMARY_TABS as string[]).includes(v);
export const TAB_NAME: Record<SummaryTab, string> = { sheet: 'Tee sheet', book: 'Bookings', golfers: 'Golfers', noshow: 'No-shows', shop: 'Pro shop' };

/** The one line shown instead of a summary when the dates hold too little to write one from. */
export const NOT_ENOUGH = 'Not enough in these dates to write a summary.';
/** The one line shown when a summary could not be written (no model, a failed call, a draft that failed the check, a cap). */
export const NOT_NOW = 'No summary for these dates right now.';
/** Under a summary, so the reader knows what wrote it. */
export const WRITTEN_BY = 'Written by AI from the numbers on this tab.';

/** What the route replies: the two paragraphs, or the one line to show instead, or (another request is writing this
 *  same summary at this moment) nothing yet: ask once more shortly. Never two of them. */
export type SummaryReply = { summary: string[]; line: null; wait?: undefined } | { summary: null; line: string; wait?: undefined } | { summary: null; line: null; wait: true };

/**
 * The tables of each tab that the model may be given, by lib/analytics-tabs' key, with the name the tab shows above
 * each. A table not listed here is never sent. None of these names a golfer.
 */
export const SUMMARY_TABLES: Record<SummaryTab, [key: string, title: string][]> = {
  sheet: [['hours', 'Busiest and quietest hours'], ['days', 'By day of the week'], ['times', 'By time of day'], ['placed', 'Golfers you could not place'], ['closed', 'Days the course closed']],
  book: [['lead', 'How far ahead they booked'], ['channel', 'By how they booked'], ['posted', 'Paid against the posted price'], ['beyond', 'Beyond the green fee']],
  golfers: [['coming', 'First-timers and returning'], ['use', 'Member use'], ['tiers', 'Where the revenue comes from'], ['residents', 'Residents and everyone else']],
  noshow: [['how', 'By how they booked'], ['when', 'By day and time'], ['short', 'Groups arriving short'], ['repeat', 'Repeat no-shows'], ['refill', 'When they cancelled'], ['late', 'Late cancels'], ['who', 'Who cancelled']],
  shop: [['category', 'By category'], ['rounds', 'Shop sales against rounds'], ['best', 'Best sellers']],
};
/**
 * Key numbers left out of what the model is given. Golfers' "At risk, gone quiet" is a count as things stand today,
 * not a number of the dates: it moves from day to day, and a summary of a past month must not be written again
 * because of it.
 */
export const SUMMARY_SKIP_KEYS: Record<SummaryTab, string[]> = { sheet: [], book: [], golfers: ['quiet'], noshow: [], shop: [] };

/** Fewer rows than this with both a number for these dates and one for the period before: nothing to say moved. */
export const SUMMARY_MIN_COMPARED = 3;
/** Fewer bookings (Pro shop: transactions) than this in the dates: too few for a share or a rate to mean anything.
 *  The same floor as the spend tiers' (lib/analytics-tabs SPEND_TIER_MIN). */
export const SUMMARY_MIN_VOLUME = 10;
export const SUMMARY_PARAGRAPHS = 2;
export const SUMMARY_MAX_CHARS = 700;

// ── What the model is given ──────────────────────────────────────────────────
export type FactRow = {
  label: string; thisPeriod?: string; periodBefore?: string; change?: string;
  /** Which way the figure as written went against the period before. For a loss ("−$416" against "−$520") "down" is a smaller loss. */
  moved?: 'up' | 'down' | 'same';
  /** Whether the change is good for the course, by the tab's own colour rule (lib/analytics-overview toneOf). */
  reading?: 'better' | 'a little worse' | 'worse' | 'no real change';
  meaning?: string;
  /** The table's other columns for these dates, by their heading; and the change in dollars under its heading. */
  more?: Record<string, string>;
};
export type SummaryFacts = { course: string; tab: string; dates: string; periodBefore?: string; keyNumbers: FactRow[]; tables: { name: string; firstColumn: string; measure: string; rows: FactRow[] }[] };

const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayText = (d: string) => `${MO[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
/** The dates as the page's own header writes them: "Oct 17 – Nov 16". */
export const datesText = (r: Range) => (r.from === r.to ? dayText(r.from) : `${dayText(r.from)} – ${dayText(r.to)}`);

/**
 * A name the course typed (an item, a category, a rate, a membership, the course itself), made safe to sit in the
 * prompt as a name: one line, no markup characters, no longer than a name is.
 */
export function cleanName(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f<>`*#\[\]{}|\\_@]|\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u200d\ufe0f\u20e3]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** An address or a site: "@", any letters.letters with no space between ("pinehollow.golf", "bit.ly/abc"; not a.m.,
 *  p.m., e.g., i.e.), "www", or one spelled out ("gr-billing dot com"). Nothing on a tab is one. */
const DOTTED = /\p{L}\.\p{L}/u, DOT_OK = /\b(?:a\.m|p\.m|e\.g|i\.e)\b\.?/gi;
const SPELLED_SITE = /\b(?:dot|d0t)\s*(?:com|net|org|co|io|app|us|uk|info|biz|golf|club|shop|site|online|link|xyz|dev|ly|me|support)\b|\[dot\]|\(dot\)/i;
const reaches = (t: string) => /@|\bwww\b/i.test(t) || DOTTED.test(t.replace(DOT_OK, ' ')) || SPELLED_SITE.test(t);
/** Telling the reader to get in touch or go somewhere. Narrow on purpose: "text reminders" and "online bookings" are
 *  ordinary words here; what makes it an instruction is its object ("contact us", "click here", "call this number"). */
const DIRECTS = /\b(?:call|email|e-mail|text|visit|contact|click|message|write to|go to|log in|sign in|re-enter|enter)\s+(?:us|me|now|here|this|that|them at|(?:the|your|a)\s+(?:link|number|site|page|address|bank|card|password|details))\b|\bclick\b/gi;
const directs = (t: string) => t.match(DIRECTS) ?? [];
// Every word that spells a number or a quantity (the check refuses them all; a name made only of them is not sent).
const NUMBER_WORD = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|dozen|couple|half|third|quarter|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|hundredth|thousandth)s?\b|\b(?:halves|halv\w*|doubl\w*|tripl\w*|trebl\w*|quadrupl\w*|quintupl\w*|twice|thrice|\w+fold)\b/gi;

/** What a name the course typed is sent as when it cannot be sent as itself: by the table it is in. */
const NEUTRAL: Record<string, string> = { best: 'An item', category: 'A category', use: 'A membership', posted: 'A rate', times: 'A rate' };
export const NEUTRAL_NAME = 'A named row';
export const NEUTRAL_COURSE = 'the course';
/**
 * Whether a name may be sent to the model as itself. Not when it reads like a site or an address, tells the reader to
 * do something, holds "$" or "%" ("Sales rose 50% this month"), or is nothing but number words ("Double"): the check
 * lets a row's name be written in full, so such a name would let that text through. Only names the course typed are
 * held to this (COURSE_TYPED): a label the tab makes itself ("Top 10% by what they paid") is sent as it is. The row keeps its figures and gets a neutral name.
 */
export function nameIsPlain(raw: string): boolean {
  const name = cleanName(raw);
  return !/[@$%]/.test(raw) && !reaches(name) && directs(name).length === 0 && /\p{L}/u.test(name.replace(NUMBER_WORD, ''));
}

/**
 * A custom-amount line's name is free text typed at the register for one sale (lib/shop-report keys it
 * "custom:<name>", lib/analytics-tabs "i:custom:<name>"): it can be a person's name or a phone number, so it is never
 * sent. One such row is sent as "Custom amount" with its own figures. Several are left out of what the model is given
 * altogether: one row for them would need their total, and that is a figure the tab does not show.
 */
export const CUSTOM_AMOUNT = 'Custom amount';
const isCustom = (r: DetailRow) => r.key.startsWith('i:custom:');
/** Rows named by the course: items, categories, rates and memberships (lib/analytics-tabs keys them so). */
const COURSE_TYPED = /^(?:i|c|rate|m):/;

const READING = { better: 'better', little: 'a little worse', worse: 'worse' } as const;
const shownValue = (r: Pick<DetailRow, 'unit' | 'plus' | 'suffix'>, v: number | null, suffix = false) => (r.plus && v != null && v > 0 ? '+' : '') + valueText(r.unit, v) + (suffix && r.suffix ? r.suffix : '');

function factRow(r: DetailRow, t?: DetailTable, tableKey?: string): FactRow {
  const out: FactRow = { label: isCustom(r) ? CUSTOM_AMOUNT : !COURSE_TYPED.test(r.key) || nameIsPlain(r.label) ? cleanName(r.label) : NEUTRAL[tableKey ?? ''] ?? NEUTRAL_NAME };
  if (r.now != null) out.thisPeriod = shownValue(r, r.now, true);
  if (r.before != null) out.periodBefore = shownValue(r, r.before, true);
  const d = changeOf(r.unit, r.now, r.before);
  if (d != null && r.now != null && r.before != null) {
    out.change = changeText(r.unit, d);
    // By the size of the figure as written when both are losses (held below 0), otherwise by the figure itself.
    const size = r.now <= 0 && r.before <= 0 ? -d : d;
    out.moved = size > 0 ? 'up' : size < 0 ? 'down' : 'same';
    const tone = toneOf(r);
    if (tone !== 'plain') out.reading = READING[tone]; else if (r.good !== 'none') out.reading = 'no real change';
  }
  if (r.note) out.meaning = r.note;
  const more: Record<string, string> = {};
  if (t?.dollarsHead && r.dollars) { const $ = changeOf('cents', r.dollars.now, r.dollars.before); if ($ != null) more[t.dollarsHead] = changeText('cents', $); }
  t?.extras.forEach((head, i) => { const v = r.extra?.[i]; if (v && v !== '—') more[head] = v; });
  if (Object.keys(more).length) out.more = more;
  return out;
}

/**
 * The one thing the model is given: this tab's rows, as this login is sent them, in the tab's own words. `detail` must
 * be the rows already cut to the login (lib/analytics-tabs shapeTab); nothing is added to them here.
 */
export function summaryFacts(o: { course: string; tab: SummaryTab; range: Range; before: Range | null; detail: TabDetail }): SummaryFacts {
  const skip = SUMMARY_SKIP_KEYS[o.tab];
  const tables = SUMMARY_TABLES[o.tab].flatMap(([key, name]) => {
    const t = o.detail.tables[key];
    if (!t) return [];
    const several = t.rows.filter(isCustom).length > 1;
    const rows = t.rows.filter(r => !(several && isCustom(r)));
    return rows.length ? [{ name, firstColumn: t.first, measure: t.measure, rows: rows.map(r => factRow(r, t, key)) }] : [];
  });
  return {
    course: nameIsPlain(o.course) ? cleanName(o.course) : NEUTRAL_COURSE, tab: TAB_NAME[o.tab], dates: datesText(o.range), ...(o.before ? { periodBefore: datesText(o.before) } : {}),
    keyNumbers: o.detail.keys.filter(k => !skip.includes(k.key)).map(k => factRow(k)), tables,
  };
}

const rowsOf = (facts: SummaryFacts) => [...facts.keyNumbers, ...facts.tables.flatMap(t => t.rows)];

/** Whether the rows hold enough to write from: enough of them set against the period before. */
export function enoughToSummarise(facts: SummaryFacts): boolean {
  return rowsOf(facts).filter(r => r.thisPeriod != null && r.periodBefore != null).length >= SUMMARY_MIN_COMPARED;
}

// ── The check ────────────────────────────────────────────────────────────────
// A value as a row writes it: an optional sign, an optional "$", the digits, an optional "%", an optional unit word
// ("+4 pts", "−$416", "3.4 days", "64%", "1,402"). Nothing else a row could hold is a figure a draft may use.
const VALUE = /^([+\-−])?(\$?\d+(?:,\d{3})*(?:\.\d+)?%?)(?: ([A-Za-z]+))?$/;
const signOf = (c: string | undefined) => (c === '+' ? '+' : c ? '-' : '');
type Shown = { sign: '' | '+' | '-'; core: string; unit: string; bare: string };
function shownOf(v: string | undefined): Shown | null {
  const m = v ? VALUE.exec(v.trim()) : null;
  return m ? { sign: signOf(m[1]), core: m[2], unit: m[3] ?? '', bare: m[2] + (m[3] ? ` ${m[3]}` : '') } : null;
}

/**
 * Every figure the tab shows, as written: `bare` without its sign ("$910", "4 pts", "3.4 days"), `signed` with it
 * ("+$910"), each row's "this period|period before" pair, and its "change|this period" step. A row whose values carry a unit word lends it to its
 * change too ("3.4 days" and "+0.4" allow "0.4 days").
 */
export function allowedFigures(facts: SummaryFacts): { bare: Set<string>; signed: Set<string>; pairs: Set<string>; steps: Set<string> } {
  const bare = new Set<string>(), signed = new Set<string>(), pairs = new Set<string>(), steps = new Set<string>();
  // A value shown below zero is that value only with its minus ("Net came to $3,060" is not "−$3,060"). A change may
  // be written without its sign, since the sentence says which way ("fell by 5").
  const add = (v: Shown, change = false) => { if (v.sign !== '-' || change) bare.add(v.bare); if (v.sign) signed.add(v.sign + v.bare); };
  for (const r of rowsOf(facts)) {
    for (const v of [r.thisPeriod, r.periodBefore, ...Object.values(r.more ?? {})]) { const x = shownOf(v); if (x) add(x); }
    const now = shownOf(r.thisPeriod), was = shownOf(r.periodBefore), d = shownOf(r.change);
    if (d) add(d, true);
    if (now && was) pairs.add(`${now.bare}|${was.bare}`);
    const unit = now?.unit || was?.unit;
    if (d && !d.unit && unit) add({ ...d, unit, bare: `${d.core} ${unit}` }, true);
    // "by" the change "to" this period.
    if (d && now) { steps.add(`${d.bare}|${now.bare}`); if (!d.unit && unit) steps.add(`${d.core} ${unit}|${now.bare}`); }
  }
  return { bare, signed, pairs, steps };
}

// Names: what a draft may write in full without its digits or words being read as figures. `lead`: a row's label
// that holds digits, which may not follow a word that would make it read as a quantity.
type Name = { text: string; lead: boolean };
const TIME_OF_DAY = /\b\d{1,2}(?::\d\d)?\s?(?:AM|PM)\b/i;
function namesOf(facts: SummaryFacts): Name[] {
  const free = [facts.dates, facts.periodBefore ?? ''].flatMap(d => [d, ...d.split(' – ')]).concat(facts.course, facts.tables.map(t => t.name));
  const labels = rowsOf(facts).map(r => r.label);
  // A time of day inside a label ("Busiest, Sat 9 AM") may be written without the rest of the label.
  const times = labels.flatMap(l => l.split(', ').slice(1).filter(x => TIME_OF_DAY.test(x)));
  const all: Name[] = [...free.map(text => ({ text, lead: false })), ...times.map(text => ({ text, lead: false })), ...labels.map(text => ({ text, lead: /\d/.test(text) }))];
  const seen = new Set<string>();
  return all.map(n => ({ ...n, text: n.text.normalize('NFC') })).filter(n => n.text.length >= 3 && /\p{L}/u.test(n.text) && !seen.has(n.text.toLowerCase()) && !!seen.add(n.text.toLowerCase())).sort((a, b) => b.text.length - a.text.length);
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Where each name is written in full in the text (any case), longest name first. Not when a digit is joined to it by
 *  ".", "," or ":" ("5.8+ days" is not the label "8+ days"). */
function quotedWhole(text: string, names: Name[]): { a: number; b: number; name: Name }[] {
  const out: { a: number; b: number; name: Name }[] = [];
  for (const name of names) for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])(?<!\\p{N}[.,:])${esc(name.text)}(?![\\p{L}\\p{N}])(?![.,:]\\p{N})`, 'giu'))) {
    const a = m.index ?? 0, b = a + m[0].length;
    if (!out.some(x => a < x.b && b > x.a)) out.push({ a, b, name });
  }
  return out;
}
/** Words that make what follows read as a quantity: "improved by 1–2 days", "is now 8+ days". */
const LEAD_IN = new Set(['by', 'to', 'at', 'of', 'is', 'are', 'was', 'were', 'now', 'about', 'around', 'nearly', 'over', 'under', 'than', 'average', 'averaging', 'almost', 'roughly', 'approximately', 'only', 'just']);

/** Everything a draft may hold once its names are taken out: unaccented letters, the digits 0 to 9, spaces and this
 *  punctuation. An accented letter, a combining mark and a number written any other way ("Ⅻ", "½", "９") are not in it. */
const NOT_PLAIN = /[^A-Za-z0-9 \n.,;:'"’“”%$+\-−–()\/&]/gu;
const MARKUP = /[<>`*#\[\]{}|\\_]|https?:|www\./i;
/** Percent in any form but "%" and "pts". */
const PERCENT_WORD = /\bper[\s-]?cent\w*|\bpct\b|\bpc\b|\bp\.\s?c\b|\bpoints?\b/gi;
/** A word after a figure that would give it a unit the row does not show, or make a ratio of it. */
const UNIT_WORD = new Set(['pt', 'pts', 'day', 'days', 'hour', 'hours', 'hr', 'hrs', 'minute', 'minutes', 'min', 'mins', 'week', 'weeks', 'month', 'months', 'year', 'years', 'time', 'times', 'x', 'fold', 'k', 'm', 'bn', 'grand', 'dollar', 'dollars', 'buck', 'bucks', 'usd', 'cent', 'cents']);
/** Between two figures: a ratio or a range, whatever the figures are. */
const RATIO_GAP = /^(?:in|in every|out of|out of every|of|of every|for every|per|to|x|by|or so of|\/|:|-|–|−)$/;
const REJECTED_WORDS = /\b(helping|hurting)\b/gi;
const MONEY_WORDS = /\$|\b(?:dollars?|bucks?|usd|cents?)\b/i;

type Token = { text: string; sign: '' | '+' | '-'; bare: string; start: number; end: number };

/**
 * Everything wrong with a draft, as a list for the retry note; empty when it may be shown. `money`: the login's rows
 * may hold dollar figures (money.payments); without it the text may not speak of dollars at all.
 */
export function summaryProblems(paragraphs: string[], facts: SummaryFacts, money: boolean): string[] {
  const out: string[] = [];
  if (paragraphs.length !== SUMMARY_PARAGRAPHS) out.push(`${paragraphs.length} paragraphs, not ${SUMMARY_PARAGRAPHS}`);
  if (paragraphs.some(p => !p.trim() || p.length > SUMMARY_MAX_CHARS || /[\r\n]/.test(p))) out.push('a paragraph that is empty, too long or broken over lines');
  // One form for the text and the names, so a name written in full is found however its accents are encoded.
  const text = paragraphs.join('\n').normalize('NFC');
  const ok = allowedFigures(facts);

  // On the whole text, names included: nothing a reader could follow.
  if (MARKUP.test(text)) out.push('markup or a link');
  if (reaches(text)) out.push('an address or a site');
  for (const w of directs(text)) out.push(`"${w.toLowerCase()}" (telling the reader to get in touch or go somewhere)`);
  if (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(text)) out.push('an emoji');

  // The names written in full, then the text without them: everything below reads only what is left.
  const whole = quotedWhole(text, namesOf(facts));
  for (const q of whole) if (q.name.lead) {
    const before = /([\p{L}]+)[^\p{L}\p{N}]*$/u.exec(text.slice(0, q.a))?.[1].toLowerCase() ?? '';
    if (LEAD_IN.has(before)) out.push(`"${before} ${text.slice(q.a, q.b)}" (a row's name used as a quantity: write it only as the name of its row, "the ${text.slice(q.a, q.b)} group")`);
  }
  const said = whole.reduce((t, q) => t.slice(0, q.a) + ' '.repeat(q.b - q.a) + t.slice(q.b), text);

  for (const c of new Set(said.match(NOT_PLAIN) ?? [])) out.push(/\p{L}|\p{M}/u.test(c) ? `the character "${c}" (plain unaccented letters only)` : /\p{N}/u.test(c) ? `the character "${c}" (write numbers only with the digits 0 to 9)` : `the character "${c}" (not in the allowed punctuation)`);
  for (const w of said.match(NUMBER_WORD) ?? []) out.push(`"${w.toLowerCase()}" (a number or quantity in words: use digits copied from a row, or leave the number out)`);
  for (const w of said.match(PERCENT_WORD) ?? []) out.push(`"${w.toLowerCase()}" (write percent only as % or pts, as the row does)`);
  if (/\p{L}\d|\d\p{L}/u.test(said)) for (const w of said.match(/[^\s]*(?:\p{L}\d|\d\p{L})[^\s]*/gu) ?? []) out.push(`"${w}" (a number run into letters: a figure stands on its own, exactly as its row writes it)`);

  // Every run of digits: a value a row shows, as the row writes it, standing on its own.
  const tokens: Token[] = [];
  for (const m of said.matchAll(/([+\-−])?(\$?\d+(?:,\d{3})*(?:\.\d+)?%?)/g)) {
    let start = m.index ?? 0; const coreAt = start + (m[1]?.length ?? 0); let end = start + m[0].length;
    // A sign only at the start of a word; otherwise the mark belongs to what came before ("24-48").
    const signed = !!m[1] && (start === 0 || /[\s(]/.test(said[start - 1]));
    if (!signed) start = coreAt;
    const pre = said[start - 1] ?? ' ', post = said[end] ?? ' ', post2 = said[end + 1] ?? ' ';
    const next = /^ ([A-Za-z]+)/.exec(said.slice(end))?.[1] ?? '';
    let bare = m[2];
    if (next && ok.bare.has(`${bare} ${next}`)) { bare = `${bare} ${next}`; end += next.length + 1; }
    const tok: Token = { text: said.slice(start, end), sign: signed ? signOf(m[1]) : '', bare, start, end };
    tokens.push(tok);
    const alone = /[\s("“']/.test(pre) && (/[\s)"”’']/.test(post) || (/[.,;:]/.test(post) && !/\d/.test(post2)));
    if (!alone) out.push(`"${said.slice(Math.max(0, start - 1), Math.min(said.length, end + 1)).trim()}" (a number run into other characters: put a space before it and a space or a full stop after it)`);
    else if (!(tok.sign ? ok.signed.has(tok.sign + bare) : ok.bare.has(bare))) out.push(tok.sign && ok.bare.has(bare) ? `${tok.text} (not written with that sign on the tab)` : !tok.sign && ok.signed.has(`-${bare}`) ? `${tok.text} (the row shows it below zero: write −${bare})` : tok.text);
    else if (bare === m[2] && (UNIT_WORD.has(next.toLowerCase()) || /^ ?[ap]\.?m\b/i.test(said.slice(end)))) out.push(`"${tok.text} ${next}" (the row does not show it with that unit)`);
    if (/^usd$/i.test(/([A-Za-z]+) $/.exec(said.slice(0, start))?.[1] ?? '')) out.push(`"USD ${tok.text}" (write money only with $, as the row does)`);
  }
  // Two figures side by side: only a row's own pair, in a checked order. Never a ratio or a range. One plain word
  // may stand between the first figure and the joining word ("21 no-shows against 26", "7 golfers in 8"). Only
  // "to" is let by, and only when words and then a name stand between the two figures, which are then two rows'
  // ("eased to 44% and Everyone else to 18%"). A name straight after the first figure changes nothing: "162
  // First-timers out of 734" is still a ratio.
  for (let i = 0; i + 1 < tokens.length; i++) {
    const a = tokens[i], b = tokens[i + 1], between = said.slice(a.end, b.start).trim().toLowerCase();
    const across = whole.some(q => q.a >= a.end && q.b <= b.start && /\S/.test(said.slice(a.end, q.a)));
    for (const gap of new Set([between, between.replace(/^[A-Za-z'’-]+\s+/, '')])) {
      if (gap === 'to' && across) continue;
      const both = `"${a.text} ${between} ${b.text}"`, lead = said.slice(0, a.start);
      if (gap === 'to' && /\bfrom\s*$/i.test(lead)) { if (!ok.pairs.has(`${b.bare}|${a.bare}`)) out.push(`"from ${a.text} to ${b.text}" (no row has those as its period before and its this period: write "from" the period before "to" this period of the same row)`); }
      else if (gap === 'to' && ok.steps.has(`${a.bare}|${b.bare}`)) { /* a row's own change, to its own value: "rose 5 pts to 66%", "by $910 to $15,980" */ }
      else if (gap === 'to') out.push(`${both} (two figures joined by "to": write "from X to Y" with a row's period before and this period, or "by X to Y" with a row's change and its value)`);
      else if (RATIO_GAP.test(gap)) out.push(`${both} (a ratio or a range: never set two figures against each other this way)`);
      else if (/^,?\s*against$/.test(gap) || /^,?\s*(?:up |down )?from$/.test(gap)) { if (!ok.pairs.has(`${a.bare}|${b.bare}`)) out.push(`${both} (no row has those as this period and the period before: write this period first, then the same row's period before)`); }
    }
  }
  if (/\$(?!\d)|(?<!\d)%/.test(said)) out.push('a "$" or "%" standing apart from its figure');
  for (const w of said.match(REJECTED_WORDS) ?? []) out.push(w.toLowerCase());
  if (!money && MONEY_WORDS.test(said)) out.push('money, which is not in the data');
  return [...new Set(out)];
}

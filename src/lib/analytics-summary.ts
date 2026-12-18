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
// The check (summaryProblems), the monthly review's rule made stricter: every figure in the text must be one a row
// holds as a value (this period, the period before, the change, another column), as written there. A number in a
// name is not a figure of the tab: the dates, the course's name and the row labels allow nothing, though a draft may
// still quote them ("Top 10%", "Oct 17", "9 AM"). A figure written as dollars must be a dollar figure in the rows, one
// written as a percent a percent in the rows, one written with a sign must carry that sign in the rows, and nothing
// is rounded (the monthly review lets a decimal be dropped; here "$26" is refused when the tab shows "$26.40").
// "From X to Y" and "X against Y" must be a row's own two values in that order. Numbers in words, fractions and
// multiples are refused. Text for a login with no money rows may not speak of dollars at all. Markup, links,
// addresses, sites, emojis, telling the reader to get in touch, and the words Cam rejected are refused too. What the
// check cannot see is meaning: beyond those few orders and signs it proves each figure is on the tab, not that the
// sentence around it reads it the right way.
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
  return s.replace(/[\u0000-\u001f\u007f<>`*#\[\]{}|\\_@]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/**
 * A custom-amount line's name is free text typed at the register for one sale (lib/shop-report keys it
 * "custom:<name>", lib/analytics-tabs "i:custom:<name>"): it can be a person's name or a phone number, so it is never
 * sent. One such row is sent as "Custom amount" with its own figures. Several are left out of what the model is given
 * altogether: one row for them would need their total, and that is a figure the tab does not show.
 */
export const CUSTOM_AMOUNT = 'Custom amount';
const isCustom = (r: DetailRow) => r.key.startsWith('i:custom:');

const READING = { better: 'better', little: 'a little worse', worse: 'worse' } as const;
const shownValue = (r: Pick<DetailRow, 'unit' | 'plus' | 'suffix'>, v: number | null, suffix = false) => (r.plus && v != null && v > 0 ? '+' : '') + valueText(r.unit, v) + (suffix && r.suffix ? r.suffix : '');

function factRow(r: DetailRow, t?: DetailTable): FactRow {
  const out: FactRow = { label: isCustom(r) ? CUSTOM_AMOUNT : cleanName(r.label) };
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
    return rows.length ? [{ name, firstColumn: t.first, measure: t.measure, rows: rows.map(r => factRow(r, t)) }] : [];
  });
  return {
    course: cleanName(o.course), tab: TAB_NAME[o.tab], dates: datesText(o.range), ...(o.before ? { periodBefore: datesText(o.before) } : {}),
    keyNumbers: o.detail.keys.filter(k => !skip.includes(k.key)).map(k => factRow(k)), tables,
  };
}

const rowsOf = (facts: SummaryFacts) => [...facts.keyNumbers, ...facts.tables.flatMap(t => t.rows)];

/** Whether the rows hold enough to write from: enough of them set against the period before. */
export function enoughToSummarise(facts: SummaryFacts): boolean {
  return rowsOf(facts).filter(r => r.thisPeriod != null && r.periodBefore != null).length >= SUMMARY_MIN_COMPARED;
}

// ── The check ────────────────────────────────────────────────────────────────
// A figure: an optional sign, "$" or "USD" before it, the digits (never digits that are part of a word, "V1"), and
// after it a percent ("%", "percent", "per cent", "pct", "624-percent") or dollars ("dollars", "bucks", "USD").
const FIGURE = /([+\-−–])?((?:\$|USD)\s*)?(?<![A-Za-z\d])(\d+(?:,\d{3})*(?:\.\d+)?)([\s-]?(?:%|percent\b|per\s?cent\b|pct\b)|\s?(?:dollars?|bucks?|USD)\b)?/gi;
type Figure = { n: number; money: boolean; pct: boolean; sign: '+' | '-' | null; text: string; /** Where the whole figure starts, where its digits start, where it ends. */ start: number; at: number; end: number };
function figuresIn(s: string): Figure[] {
  return [...s.matchAll(FIGURE)].map(m => {
    const start = m.index ?? 0, at = start + m[0].indexOf(m[3]);
    // A sign only at the start of a word: the dash in "24–48" or "Oct-17" is not one.
    const signed = !!m[1] && (start === 0 || /[\s(]/.test(s[start - 1]));
    const suf = (m[4] ?? '').toLowerCase();
    return { n: Number(m[3].replace(/,/g, '')), money: !!m[2] || /dollar|buck|usd/.test(suf), pct: /%|cent|pct/.test(suf), sign: signed ? (m[1] === '+' ? '+' as const : '-' as const) : null,
      text: (signed ? m[0] : m[0].slice(m[1] ? 1 : 0)).trim(), start, at, end: start + m[0].length };
  }).filter(f => Number.isFinite(f.n));
}
const signedKey = (f: Figure) => `${f.sign}${f.money ? '$' : ''}${f.n}${f.pct ? '%' : ''}`;

/** The cells of the rows that hold figures: this period, the period before, the change and the other columns. Never a
 *  label, the course's name or the dates: a number in a name ("9 AM", "Top 10%", "Oct 17") is not a figure of the tab. */
const valuesOf = (r: FactRow) => [r.thisPeriod, r.periodBefore, r.change, ...Object.values(r.more ?? {})].filter((v): v is string => !!v);

/**
 * Every figure the tab shows: all of them, those written as dollars, those written as a percent, those written with
 * a sign, and each row's (this period, period before) pair.
 */
export function allowedFigures(facts: SummaryFacts): { any: Set<number>; money: Set<number>; pct: Set<number>; signed: Set<string>; pairs: Set<string> } {
  const any = new Set<number>(), money = new Set<number>(), pct = new Set<number>(), signed = new Set<string>(), pairs = new Set<string>();
  for (const r of rowsOf(facts)) {
    for (const v of valuesOf(r)) for (const f of figuresIn(v)) { any.add(f.n); if (f.money) money.add(f.n); if (f.pct) pct.add(f.n); if (f.sign) signed.add(signedKey(f)); }
    const now = r.thisPeriod ? figuresIn(r.thisPeriod)[0] : null, was = r.periodBefore ? figuresIn(r.periodBefore)[0] : null;
    if (now && was) pairs.add(`${now.n}|${was.n}`);
  }
  return { any, money, pct, signed, pairs };
}

// Names: what a draft may quote without it being a figure. The dates, each day in them, the course's name, every row
// label and table name.
function namesOf(facts: SummaryFacts): string[] {
  const dates = [facts.dates, facts.periodBefore ?? ''].flatMap(d => [d, ...d.split(' – ')]);
  return [...new Set([...dates, facts.course, ...rowsOf(facts).map(r => r.label), ...facts.tables.map(t => t.name)].filter(n => n.length >= 3 && /[A-Za-z]/.test(n)))].sort((a, b) => b.length - a.length);
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Where each name is quoted whole in the text (any case), longest name first. */
function quotedWhole(text: string, names: string[]): [number, number][] {
  const out: [number, number][] = [];
  for (const n of names) for (const m of text.matchAll(new RegExp(`(?<![A-Za-z0-9])${esc(n)}(?![A-Za-z0-9])`, 'gi'))) {
    const a = m.index ?? 0, b = a + m[0].length;
    if (!out.some(([x, y]) => a < y && b > x)) out.push([a, b]);
  }
  return out;
}
type Word = { w: string; at: number; end: number };
const wordsIn = (s: string): Word[] => [...s.matchAll(/[^\s–—]+/g)].map(m => ({ w: m[0].toLowerCase().replace(/^[.,;:!?()"'“”‘’]+|[.,;:!?()"'“”‘’]+$/g, ''), at: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
/** Words too common to mark a quoted name: "with 2" is not the label "Golfers with 2 or more no-shows". */
const COMMON = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'from', 'by', 'in', 'on', 'at', 'for', 'with', 'than', 'per', 'up', 'down', 'is', 'was', 'were', 'had', 'against', 'about', 'only', 'just', 'over', 'under', 'more', 'fewer', 'less', '']);

/**
 * Whether a figure in the text is part of a quoted name or date rather than a figure: it sits inside a name quoted
 * whole, or it stands beside the same word it stands beside in a name ("Top 10%" from "Top 10% by what they paid",
 * "Oct 17" from the dates), when that word is not a common one.
 */
function quotedFigures(text: string, facts: SummaryFacts, whole: [number, number][]): (f: Figure) => boolean {
  const pairs = new Set<string>();
  for (const n of namesOf(facts)) { const ws = wordsIn(n); for (let i = 0; i + 1 < ws.length; i++) pairs.add(`${ws[i].w} ${ws[i + 1].w}`); }
  const ws = wordsIn(text);
  return f => {
    if (whole.some(([a, b]) => f.at >= a && f.at < b)) return true;
    const i = ws.findIndex(x => f.at >= x.at && f.at < x.end);
    if (i < 0) return false;
    const prev = ws[i - 1]?.w ?? '', next = ws[i + 1]?.w ?? '';
    return (!COMMON.has(prev) && pairs.has(`${prev} ${ws[i].w}`)) || (!COMMON.has(next) && pairs.has(`${ws[i].w} ${next}`));
  };
}

const WORD_NUMBER: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const SMALL_WORDS = new RegExp(`\\b(${Object.keys(WORD_NUMBER).join('|')})\\b`, 'gi');
/** Number words with no figure to hold them to: never allowed. */
const BIG_WORDS = /\b(thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|dozens?)\b/gi;
/** Fractions and multiples carry a number the figure check can't see: the monthly review's ratio words (lib/monthly-review
 *  RATIO_WORDS) and the ones it lets by ("two-thirds", "a fifth", "quadrupled", "a halving", "twofold", "2x"). */
const RATIO = /\b(doubl\w*|tripl\w*|quadrupl\w*|twice|thrice|half|halv\w*|(?:third|quarter|fifth|sixth|seventh|eighth|ninth|tenth)s?|\w+fold)\b|\d\s?x\b/gi;
const MARKUP = /[<>`*#\[\]{}|\\_]|https?:|www\./i;
/** An address or a site: nothing in the rows is one, so none belongs in a summary. */
const REACH = /@|\b[a-z0-9-]+\.(?:com|net|org|co|io|app|us|info|biz)\b/i;
/** Telling the reader to get in touch or go somewhere. Narrow on purpose: "text reminders" and "online bookings" are
 *  ordinary words here; what makes it an instruction is its object ("contact us", "click here", "call this number"). */
const DIRECTS = /\b(?:call|email|e-mail|text|visit|contact|click|message|write to)\s+(?:us|me|now|here|this|that|them at|the\s+(?:link|number|site|page|address))\b|\bclick\b/gi;
const EMOJI = /\p{Extended_Pictographic}/u;
/** A digit that is not 0 to 9 (full-width, other scripts, "½", "²"): a figure the check would not read. */
const OTHER_DIGIT = /[^\P{N}0-9]/u;
const REJECTED_WORDS = /\b(helping|hurting)\b/gi;
const MONEY_WORDS = /\$|\b(?:dollars?|bucks?|usd|cents?)\b/i;

/**
 * Everything wrong with a draft, as a list for the retry note; empty when it may be shown. `money`: the login's rows
 * may hold dollar figures (money.payments); without it the text may not speak of dollars at all.
 */
export function summaryProblems(paragraphs: string[], facts: SummaryFacts, money: boolean): string[] {
  const out: string[] = [];
  if (paragraphs.length !== SUMMARY_PARAGRAPHS) out.push(`${paragraphs.length} paragraphs, not ${SUMMARY_PARAGRAPHS}`);
  if (paragraphs.some(p => !p.trim() || p.length > SUMMARY_MAX_CHARS || /[\r\n]/.test(p))) out.push('a paragraph that is empty, too long or broken over lines');
  const text = paragraphs.join('\n');
  const ok = allowedFigures(facts);
  const whole = quotedWhole(text, namesOf(facts)), quoted = quotedFigures(text, facts, whole);
  // The text with every name quoted whole taken out: a word inside a name ("Quarter zip pullover") is not a claim.
  const said = whole.reduce((t, [a, b]) => t.slice(0, a) + ' '.repeat(b - a) + t.slice(b), text);

  const figs = figuresIn(text).filter(f => !quoted(f));
  for (const f of figs) {
    if (f.money ? !ok.money.has(f.n) : f.pct ? !ok.pct.has(f.n) : !ok.any.has(f.n)) out.push(f.text);
    else if (f.sign && !ok.signed.has(signedKey(f))) out.push(`${f.text} (not written with that sign on the tab)`);
  }
  // "from X to Y" and "X against Y": some row must have gone that way.
  for (let i = 0; i + 1 < figs.length; i++) {
    const a = figs[i], b = figs[i + 1], gap = text.slice(a.end, b.start).trim().toLowerCase();
    if (gap === 'to' && /\bfrom\s*$/i.test(text.slice(0, a.start)) && !ok.pairs.has(`${b.n}|${a.n}`)) out.push(`"from ${a.text} to ${b.text}" (no row went from the first to the second)`);
    if ((gap === 'against' || gap === ', against') && !ok.pairs.has(`${a.n}|${b.n}`)) out.push(`"${a.text} against ${b.text}" (no row has those as this period and the period before)`);
  }
  for (const w of (said.match(SMALL_WORDS) ?? []).map(x => x.toLowerCase())) if (!ok.any.has(WORD_NUMBER[w])) out.push(w);
  for (const w of (said.match(BIG_WORDS) ?? []).map(x => x.toLowerCase())) out.push(w);
  for (const w of (said.match(RATIO) ?? []).map(x => x.toLowerCase())) out.push(w);
  if (OTHER_DIGIT.test(text)) out.push('a digit that is not 0 to 9');
  if (MARKUP.test(said)) out.push('markup or a link');
  if (REACH.test(said)) out.push('an address or a site');
  for (const w of (said.match(DIRECTS) ?? []).map(x => x.toLowerCase())) out.push(`"${w}" (telling the reader to get in touch or go somewhere)`);
  if (EMOJI.test(text)) out.push('an emoji');
  for (const w of said.match(REJECTED_WORDS) ?? []) out.push(w.toLowerCase());
  if (!money && MONEY_WORDS.test(said)) out.push('money, which is not in the data');
  return [...new Set(out)];
}

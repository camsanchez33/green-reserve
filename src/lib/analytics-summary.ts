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
// listed here.
//
// The check (summaryProblems), the monthly review's rule made stricter: every figure in the text must be one the rows
// hold, as written there. A figure with a $ must be a dollar figure in the rows, a figure with a % must be a percent
// in the rows, and nothing is rounded (the monthly review lets a decimal be dropped; here "$26" is refused when the
// tab shows "$26.40"). A number spelled out in words is held to the same rule. Text for a login with no money rows may
// not speak of dollars at all. Markup, links and the words Cam rejected are refused too. What the check cannot see is
// meaning: it proves each figure is on the tab, not that the sentence around it reads it the right way.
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

/** What the route replies: the two paragraphs, or the one line to show instead. Never both. */
export type SummaryReply = { summary: string[]; line: null } | { summary: null; line: string };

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
  return s.replace(/[\u0000-\u001f\u007f<>`*#\[\]{}|\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

const READING = { better: 'better', little: 'a little worse', worse: 'worse' } as const;
const shownValue = (r: Pick<DetailRow, 'unit' | 'plus' | 'suffix'>, v: number | null, suffix = false) => (r.plus && v != null && v > 0 ? '+' : '') + valueText(r.unit, v) + (suffix && r.suffix ? r.suffix : '');

function factRow(r: DetailRow, t?: DetailTable): FactRow {
  const out: FactRow = { label: cleanName(r.label) };
  if (r.now != null) out.thisPeriod = shownValue(r, r.now, true);
  if (r.before != null) out.periodBefore = shownValue(r, r.before, true);
  const d = changeOf(r.unit, r.now, r.before);
  if (d != null) {
    out.change = changeText(r.unit, d);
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
    return t && t.rows.length ? [{ name, firstColumn: t.first, measure: t.measure, rows: t.rows.map(r => factRow(r, t)) }] : [];
  });
  return {
    course: cleanName(o.course), tab: TAB_NAME[o.tab], dates: datesText(o.range), ...(o.before ? { periodBefore: datesText(o.before) } : {}),
    keyNumbers: o.detail.keys.filter(k => !skip.includes(k.key)).map(k => factRow(k)), tables,
  };
}

/** Whether the rows hold enough to write from: enough of them set against the period before. */
export function enoughToSummarise(facts: SummaryFacts): boolean {
  const rows = [...facts.keyNumbers, ...facts.tables.flatMap(t => t.rows)];
  return rows.filter(r => r.thisPeriod != null && r.periodBefore != null).length >= SUMMARY_MIN_COMPARED;
}

// ── The check ────────────────────────────────────────────────────────────────
const FIGURE = /(\$\s?)?(\d[\d,]*(?:\.\d+)?)(\s?%|\s+percent\b)?/gi;
type Figure = { n: number; money: boolean; pct: boolean; text: string };
function figuresIn(s: string): Figure[] {
  return [...s.matchAll(FIGURE)].map(m => ({ n: Number(m[2].replace(/,/g, '')), money: !!m[1], pct: !!m[3], text: m[0].trim() })).filter(f => Number.isFinite(f.n));
}

/** Every figure the rows hold: all of them, those written as dollars, those written as a percent. */
export function allowedFigures(facts: SummaryFacts): { any: Set<number>; money: Set<number>; pct: Set<number> } {
  const any = new Set<number>(), money = new Set<number>(), pct = new Set<number>();
  for (const f of figuresIn(JSON.stringify(facts))) { any.add(f.n); if (f.money) money.add(f.n); if (f.pct) pct.add(f.n); }
  return { any, money, pct };
}

const WORD_NUMBER: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const SMALL_WORDS = new RegExp(`\\b(${Object.keys(WORD_NUMBER).join('|')})\\b`, 'gi');
/** Number words with no figure to hold them to: never allowed. */
const BIG_WORDS = /\b(thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|dozens?)\b/gi;
const MARKUP = /[<>`*#\[\]{}|\\]|https?:|www\./i;
const REJECTED_WORDS = /\b(helping|hurting)\b/gi;
const MONEY_WORDS = /\$|\bdollars?\b|\bcents?\b/i;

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
  for (const f of figuresIn(text)) {
    if (f.money ? !ok.money.has(f.n) : f.pct ? !ok.pct.has(f.n) : !ok.any.has(f.n)) out.push(f.text);
  }
  // A number word is fine when the rows hold that number, or hold the word itself in a name ("Pro V1 dozen").
  const names = JSON.stringify(facts).toLowerCase();
  const named = (w: string) => new RegExp(`\\b${w}\\b`).test(names);
  for (const w of (text.match(SMALL_WORDS) ?? []).map(x => x.toLowerCase())) if (!ok.any.has(WORD_NUMBER[w]) && !named(w)) out.push(w);
  for (const w of (text.match(BIG_WORDS) ?? []).map(x => x.toLowerCase())) if (!named(w)) out.push(w);
  if (MARKUP.test(text)) out.push('markup or a link');
  for (const w of text.match(REJECTED_WORDS) ?? []) out.push(w.toLowerCase());
  if (!money && MONEY_WORDS.test(text)) out.push('money, which is not in the data');
  return [...new Set(out)];
}

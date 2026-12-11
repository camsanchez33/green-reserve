// Event setup, simpler — Terms (Cam 2026-12-02, lanes/build.md "Event setup,
// simpler"): "completely up to course", asked as plain questions; players or
// the organizer agree to it before paying. This file is the ONE place the
// golfer-facing wording of an event's terms is built (like describePolicy() for
// cancellation policies): the setup preview, the sign-up page, the organizer's
// page and the pay pages all read describeEventTerms(), never their own copy.
//
// What the answers DO (not only what they say):
//   - refunds + refundDaysBefore: fullRefundUntil() is the last day a full
//     refund is due; staff see it on the event (the course still decides every
//     refund itself — nothing is refunded automatically, and admin never refunds).
//   - weatherPlan 'move' + rainDate: the rain date's tee times are held too
//     (lib/event-hold eventDays), and a rain-out moves the event there;
//     'cancel': a rain-out cancels it. weatherRefunds says whether the money
//     paid is due back when weather calls it off (shown to staff, not automatic).
//
// Pure: no database, so the setup page can show the wording live.
import { addDaysStr } from './course-time';
import { formatTeeDay } from './format';

/**
 * Event terms need the same legal review as the agreements before golfers
 * accept them (Cam 2026-12-02). Until Cam flips this, golfer-facing pages
 * don't ask anyone to agree to them and nothing requires acceptance; the
 * course's answers are still saved and shown to staff.
 */
export const EVENT_TERMS_LIVE = false;

let termsLiveForTests: boolean | null = null;
/** Whether golfers are asked to agree to an event's terms (EVENT_TERMS_LIVE; a DB test may turn it on for its own run). */
export const eventTermsLive = () => termsLiveForTests ?? EVENT_TERMS_LIVE;
/** Tests only: never in production. */
export function setEventTermsLiveForTests(on: boolean | null) {
  if (process.env.NODE_ENV === 'production') throw new Error('setEventTermsLiveForTests is for tests only');
  termsLiveForTests = on;
}

export const WEATHER_PLANS = ['move', 'cancel'] as const;
export type WeatherPlan = typeof WEATHER_PLANS[number];

export type EventTerms = {
  paymentsOn: boolean;
  refunds: boolean | null;
  refundDaysBefore: number | null;
  weatherPlan: string;
  rainDate: string | null;
  weatherRefunds: boolean | null;
  termsNote: string;
};

type Ok<T> = { ok: true; value: T };
type Bad = { ok: false; error: string };

const isDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T12:00:00Z'));
const yesNo = (v: unknown): boolean | null | undefined =>
  v === true || v === 'yes' ? true : v === false || v === 'no' ? false : v === null || v === '' ? null : undefined;

/** The most days before the event a full refund can run to (a typo guard: a year). */
export const MAX_REFUND_DAYS = 365;

/**
 * Validate the Terms step's answers. `paymentsOn` and `date` come from the
 * rest of the event; refund questions are asked only when payments are on, so
 * with payments off they are cleared, whatever was sent. Fields left out of
 * `input` keep `existing` (an older form that doesn't send them can't wipe them).
 */
export function cleanTerms(input: Record<string, unknown>, ctx: { paymentsOn: boolean; date: string; existing?: Partial<EventTerms> | null }): Ok<Omit<EventTerms, 'paymentsOn'>> | Bad {
  const ex = ctx.existing ?? {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k) && input[k] !== undefined;

  let refunds: boolean | null = has('refunds') ? (yesNo(input.refunds) ?? null) : (ex.refunds ?? null);
  if (has('refunds') && yesNo(input.refunds) === undefined) return { ok: false, error: 'Say whether there are refunds.' };
  let refundDaysBefore: number | null = has('refundDaysBefore') ? null : (ex.refundDaysBefore ?? null);
  if (has('refundDaysBefore') && input.refundDaysBefore !== '' && input.refundDaysBefore !== null) {
    const n = Number(input.refundDaysBefore);
    if (!Number.isInteger(n) || n < 0 || n > MAX_REFUND_DAYS) return { ok: false, error: 'Full refund until how many days before? A whole number from 0 to 365.' };
    refundDaysBefore = n;
  }

  let weatherPlan = has('weatherPlan') ? String(input.weatherPlan ?? '') : (ex.weatherPlan ?? '');
  if (weatherPlan && !(WEATHER_PLANS as readonly string[]).includes(weatherPlan)) return { ok: false, error: 'Say what happens if there is bad weather.' };
  let rainDate: string | null = has('rainDate') ? (input.rainDate === '' || input.rainDate === null ? null : String(input.rainDate)) : (ex.rainDate ?? null);
  let weatherRefunds: boolean | null = has('weatherRefunds') ? (yesNo(input.weatherRefunds) ?? null) : (ex.weatherRefunds ?? null);
  if (has('weatherRefunds') && yesNo(input.weatherRefunds) === undefined) return { ok: false, error: 'Say whether there are refunds for bad weather.' };
  const termsNote = has('termsNote') ? String(input.termsNote ?? '').trim().slice(0, 2000) : (ex.termsNote ?? '');

  if (weatherPlan === 'move') {
    if (!rainDate) return { ok: false, error: 'Set the rain date.' };
    if (!isDate(rainDate)) return { ok: false, error: 'Pick a real rain date.' };
    if (rainDate === ctx.date) return { ok: false, error: 'The rain date has to be a different day from the event.' };
    if (rainDate < ctx.date) return { ok: false, error: 'The rain date has to be after the event.' };
  } else rainDate = null;

  if (!ctx.paymentsOn) { refunds = null; refundDaysBefore = null; weatherRefunds = null; }
  else {
    if (refunds === true && refundDaysBefore == null) return { ok: false, error: 'Full refund until how many days before the event?' };
    if (refunds !== true) refundDaysBefore = null;
  }
  if (!weatherPlan) weatherRefunds = ctx.paymentsOn ? weatherRefunds : null;
  return { ok: true, value: { refunds, refundDaysBefore, weatherPlan, rainDate, weatherRefunds, termsNote } };
}

/** The last day (YYYY-MM-DD) a full refund is due; null = no refunds, or not set. */
export function fullRefundUntil(e: Pick<EventTerms, 'paymentsOn' | 'refunds' | 'refundDaysBefore'> & { date: string }): string | null {
  if (!e.paymentsOn || e.refunds !== true || e.refundDaysBefore == null) return null;
  return addDaysStr(e.date, -e.refundDaysBefore);
}

/** Whether the terms give a full refund on `today` (the course's day). Staff see it; nothing is refunded by itself. */
export function fullRefundDue(e: Pick<EventTerms, 'paymentsOn' | 'refunds' | 'refundDaysBefore'> & { date: string }, today: string): boolean {
  const until = fullRefundUntil(e);
  return !!until && today <= until;
}

/** True when the course answered any of the Terms questions (an event set up before Terms has none). */
export function hasTerms(e: EventTerms): boolean {
  return e.refunds != null || !!e.weatherPlan || e.weatherRefunds != null || !!e.termsNote.trim();
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/**
 * The terms as players or the organizer read them, one sentence per line,
 * built only from the course's answers. Empty when the course answered nothing.
 */
export function describeEventTerms(e: EventTerms & { date: string }): string[] {
  const lines: string[] = [];
  if (e.paymentsOn && e.refunds === false) lines.push('No refunds.');
  if (e.paymentsOn && e.refunds === true && e.refundDaysBefore != null) {
    lines.push(e.refundDaysBefore === 0
      ? `Full refund until the day of the event (${formatTeeDay(e.date)}).`
      : `Full refund until ${days(e.refundDaysBefore)} before the event (${formatTeeDay(fullRefundUntil(e)!)}). No refunds after that.`);
  }
  if (e.weatherPlan === 'move' && e.rainDate) lines.push(`If there is bad weather, the event moves to ${formatTeeDay(e.rainDate)}.`);
  if (e.weatherPlan === 'cancel') lines.push('If there is bad weather, the event is cancelled.');
  if (e.paymentsOn && e.weatherRefunds === true) lines.push('If bad weather moves or cancels the event, you get a full refund.');
  if (e.paymentsOn && e.weatherRefunds === false) lines.push('No refunds for bad weather.');
  const note = e.termsNote.trim();
  if (note) lines.push(note);
  return lines;
}

/** The terms as one block of text (what an acceptance records). */
export function eventTermsText(e: EventTerms & { date: string }): string {
  return describeEventTerms(e).join('\n');
}

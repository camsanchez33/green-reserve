'use client';
// Event setup, simpler (Cam 2026-12-02, "very nice events are good to push through"; lanes/dashboard.md item 11,
// lanes/build.md "Event setup, simpler"; mockup lanes/dashboard/events-setup-mockup.html v6 is the spec). It replaces
// the EVENTS-2/EVENTS-3 setup (terms dropdowns, the included list, the roster radio, the Review step). Cam's reason:
// "people aren't going to join our website for the events… we focus on what we are there for, which is helping
// manage the tee sheet for their events", with payments and sign-ups offered, never forced.
//
// One five-step pop-up for every kind: What it is · Tee sheet · Payments · Players · Terms. No explainer line under
// the step bar, Back is an arrow, every input has a visible label, a required field left empty turns red under itself
// and clears as soon as it is fixed. Change details runs the same steps without Players (players, sign-ups and links
// are run from the event's own page).
//
// After Save the pop-up shows what happened on the tee sheet and the links made, each with Copy link and, with an
// organizer, "Email it to <address>". Only the routes Build made for this: the event POST/PATCH ('update'),
// 'signup_settings', 'organizer_link', 'players_pay_link' and 'players_add', and the payments route's 'setup_bill' (Cam
// 2026-12-13 "Bill at Save", #751: the organizer's bill, for the players expected, is made at Save, as one payment or a
// deposit now, and kept up to date by Change details, server side, never twice). The terms' wording comes only from
// lib/event-terms describeEventTerms(). Groups (#751, Cam 2026-12-13): players go into groups as they come in, with the
// people they name under "Plays with" (lib/event-groups), so setup asks nothing about them; staff move them on the
// event's Players tab.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { INPUT } from '@/components/ui/field';
import { Popup, Tiles, LINK, PRIMARY } from '@/components/dashboard/schedule/ui';
import { StatusDot } from '@/components/ui/StatusDot';
import { SaveButton, savedPause, useSaveFeedback } from '@/components/ui/SaveButton';
import type { EventData } from './EventDetail';
import { dfetch } from '@/lib/dashboard-fetch';
import { formatTeeDay, formatTeeTime } from '@/lib/format';
import { describeEventTerms, EVENT_TERMS_LIVE } from '@/lib/event-terms';
import { isSetupBill, setupBillCancelled } from '@/lib/event-shared';

export type EventForm = {
  name: string; kind: string; date: string; format: 'shotgun' | 'tee_times'; startTime: string; holes: number;
  groups: string; players: string; productId: string; holdTo: string;
  /** Cam 2026-10-22: false = the event closes the course in its window; true = it shares it. */
  shareCourse: boolean; holdNineIds: string[]; keepOpen: string[];
  organizerName: string; organizerEmail: string; organizerPhone: string;
  pricePerPlayer: string; includes: string[]; terms: string; notes: string;
  /** Cam 2026-10-24: who pays the course — one organizer, or each player. '' = not chosen (an event from before). */
  payer: '' | 'organizer' | 'players';
  /** Organizer events: the guaranteed headcount is due this many days before; '' = not asked for. Not asked in setup. */
  guaranteeDaysBefore: string;
  /** Event setup, simpler: "Would you like to set up payments for this event?" */
  paymentsOn: boolean;
  /** Tournament: how they play (lib/course-events PLAY_FORMATS); '' = not said. */
  playFormat: string;
  /** League: held every week through repeatUntil. */
  repeatWeekly: boolean; repeatUntil: string;
  /** Terms, as answered ('' = not answered). */
  refunds: '' | 'yes' | 'no'; refundDaysBefore: string; weatherPlan: '' | 'move' | 'cancel'; rainDate: string;
  weatherRefunds: '' | 'yes' | 'no'; termsNote: string;
  /** #751 (Cam 2026-12-13, "it's up to course how they want the organizer to pay"): the organizer's bill made at Save is
   *  one payment, or a deposit now (dollars, or a percent of the bill) with the rest sent later from the Payments tab. */
  billPlan: 'one' | 'deposit'; deposit: string; depositUnit: 'usd' | 'pct';
  /** The plan can still be chosen: a new event, or setup's bill is still waiting (not paid, and the course didn't bill them itself). */
  planOpen: boolean;
};
type Preview = {
  holdFrom: string; holdTo: string; teeTimes: number; teeTimesFound: number | null;
  booked: { date?: string; time: string; golfers: string }[]; otherEvent: boolean; windowTimes: string[]; weeks?: number;
};
export type NineOpt = { id: string; name: string };
export type Product = { id: string; label: string; holes: number };
/** Each round's weekend green fee with a cart, per player (lib/event-weekend-rate, from the events list route). */
export type WeekendRate = { productId: string | null; holes: number | null; label: string; cents: number };
/** The rate for this event: its own round (tee times), else the round with its holes, else the only one. Null = none. */
export function pickWeekendRate(rates: WeekendRate[], event: { productId?: string | null; holes: number }): WeekendRate | null {
  if (!rates.length) return null;
  if (event.productId) { const r = rates.find(x => x.productId === event.productId); if (r) return r; }
  const byHoles = rates.find(x => x.holes === event.holes);
  if (byHoles) return byHoles;
  return rates.length === 1 ? rates[0] : null;
}

/** The kinds (EventsList reads the labels). `title` is how the setup names them. */
export const KINDS: { key: string; label: string; title: string; hint: string }[] = [
  { key: 'outing', label: 'Outing', title: 'Outing', hint: 'A company, charity or club day.' },
  { key: 'tournament', label: 'Tournament', title: 'Tournament', hint: 'Players enter and play for a result.' },
  { key: 'league', label: 'League', title: 'League', hint: 'A regular group taking a block of times.' },
  { key: 'other', label: 'Other', title: 'Your own', hint: 'Anything else that needs the course held.' },
];
/** Tournament formats (the same keys as lib/course-events PLAY_FORMATS, which is server-only). */
const PLAY_FORMATS: [string, string][] = [['scramble', 'Scramble'], ['best_ball', 'Best ball'], ['stroke', 'Stroke play'], ['stableford', 'Stableford'], ['match', 'Match play']];
/** How the players get on the tee sheet (a new event only). */
type Get = 'signup' | 'organizer' | 'list';
/** Each kind starts with its usual answers; every one can change. */
const DEF: Record<string, { format?: 'shotgun' | 'tee_times'; payer?: 'organizer' | 'players'; get?: Get; repeatWeekly?: boolean }> = {
  outing: { format: 'shotgun', payer: 'organizer', get: 'organizer' },
  tournament: { format: 'shotgun', payer: 'players', get: 'signup' },
  league: { format: 'tee_times', payer: 'players', get: 'signup', repeatWeekly: true },
  other: {},
};
/** A course's own question (lib/event-signup SignupQuestion without its id): the mockup's four answer types.
 *  `choices` is what staff type for Pick one, one per line; it is saved as `options`. */
type AnswerType = 'text' | 'yesno' | 'number' | 'choice';
type Question = { label: string; required: boolean; type: AnswerType; choices: string };
const ANSWER_TYPES: [AnswerType, string][] = [['text', 'Short answer'], ['yesno', 'Yes or no'], ['number', 'A number'], ['choice', 'Pick one']];
const choiceList = (s: string) => s.split(/\r?\n/).map(x => x.trim()).filter((x, i, a) => x && a.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i);
/** Why Pick one's choices can't be saved yet ('' = they can), as lib/event-signup checks them. */
const choiceProblem = (s: string) => { const c = choiceList(s); return c.length < 2 ? 'Add at least two choices, one a line.' : c.length > 20 ? 'Up to 20 choices.' : c.some(x => x.length > 60) ? 'Each choice can be up to 60 characters.' : ''; };
/** A question as the sign-up settings route takes it. */
const questionBody = (q: Question) => ({ label: q.label, required: q.required, type: q.type, ...(q.type === 'choice' ? { options: choiceList(q.choices) } : {}) });
/** A tournament always asks each player's handicap (Cam 2026-12-02); the same id lib/event-organizer uses. */
const HANDICAP = { id: 'handicap', label: 'Handicap', required: false };
/** The organizer's page (/events/[id]/organizer) and the players' pay page (/events/[id]/pay) are built, so Save makes
 *  both links. Kept as a switch so either can be turned off again without unpicking the setup. */
export const LINK_PAGES_LIVE = true;

/** An event as the form edits it (Change details, and the page's in-place edits). */
export function toForm(d: EventData): EventForm {
  const e = d.event;
  const yn = (v: boolean | null | undefined): '' | 'yes' | 'no' => v === true ? 'yes' : v === false ? 'no' : '';
  // The organizer's bill (#751): setup's, still waiting, keeps its plan; once paid, or billed from Payments, the plan isn't asked.
  // Nor once staff cancelled setup's bill (#768): a new one comes only from the Payments tab.
  const billed = (e.payments ?? []).filter(p => !p.playerId && !p.groupKey && p.kind !== 'player'
    && (p.status === 'open' || p.status === 'paying' || (p.status === 'paid' && p.amountCents > p.refundedCents)));
  const waiting = billed.find(p => isSetupBill(p) && p.status === 'open');
  return {
    name: e.name, kind: e.kind, date: e.date, format: e.format === 'tee_times' ? 'tee_times' : 'shotgun', startTime: e.startTime, holes: e.holes,
    groups: e.groups ? String(e.groups) : '', players: e.players ? String(e.players) : '', productId: e.productId ?? '',
    // Keep a hold end the course set by hand; an automatic one is worked out again.
    holdTo: e.holdToCustom ? e.holdTo : '',
    shareCourse: e.shareCourse, holdNineIds: e.holdNineIds, keepOpen: e.keepOpen,
    organizerName: e.organizerName, organizerEmail: e.organizerEmail, organizerPhone: e.organizerPhone,
    pricePerPlayer: e.pricePerPlayerCents ? (e.pricePerPlayerCents / 100).toFixed(2) : '', includes: e.includes, terms: e.terms, notes: e.notes,
    payer: e.payer === 'organizer' || e.payer === 'players' ? e.payer : '',
    guaranteeDaysBefore: e.guaranteeDaysBefore != null ? String(e.guaranteeDaysBefore) : '',
    paymentsOn: e.paymentsOn !== false, playFormat: e.playFormat ?? '', repeatWeekly: !!e.repeatWeekly, repeatUntil: e.repeatUntil ?? '',
    refunds: yn(e.refunds), refundDaysBefore: e.refundDaysBefore != null ? String(e.refundDaysBefore) : '',
    weatherPlan: e.weatherPlan === 'move' || e.weatherPlan === 'cancel' ? e.weatherPlan : '', rainDate: e.rainDate ?? '',
    weatherRefunds: yn(e.weatherRefunds), termsNote: e.termsNote ?? '',
    billPlan: waiting?.kind === 'deposit' ? 'deposit' : 'one', deposit: waiting?.kind === 'deposit' ? (waiting.amountCents / 100).toFixed(2) : '', depositUnit: 'usd',
    planOpen: !!waiting || (billed.length === 0 && !setupBillCancelled(e.payments ?? [])),
  };
}
/** The form as the event route takes it. */
export const formBody = ({ billPlan: _p, deposit: _d, depositUnit: _u, planOpen: _o, ...f }: EventForm) => ({
  ...f,
  groups: f.groups === '' ? 0 : Number(f.groups), players: f.players === '' ? 0 : Number(f.players),
  productId: f.format === 'tee_times' ? f.productId || null : null,
  repeatUntil: f.repeatWeekly ? f.repeatUntil || null : null,
  rainDate: f.weatherPlan === 'move' ? f.rainDate || null : null,
});

export const blankForm = (date: string): EventForm => ({
  name: '', kind: 'outing', date, format: 'shotgun', startTime: '08:00', holes: 18, groups: '', players: '', productId: '', holdTo: '', shareCourse: false, holdNineIds: [], keepOpen: [],
  organizerName: '', organizerEmail: '', organizerPhone: '', pricePerPlayer: '', includes: [], terms: '', notes: '', payer: 'organizer', guaranteeDaysBefore: '',
  paymentsOn: false, playFormat: '', repeatWeekly: false, repeatUntil: '',
  refunds: 'yes', refundDaysBefore: '7', weatherPlan: 'move', rainDate: '', weatherRefunds: 'yes', termsNote: '',
  billPlan: 'one', deposit: '', depositUnit: 'usd', planOpen: true,
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const num = (s: string) => Number(s) || 0;
/** Groups worked out from the players when the course leaves it blank (groups of four). */
const groupsOf = (f: EventForm) => f.groups !== '' ? num(f.groups) : Math.ceil(num(f.players) / 4);
const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const longDay = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

type Field = 'name' | 'repeatUntil' | 'date' | 'startTime' | 'players' | 'payer' | 'price' | 'org' | 'deposit' | 'list' | 'refundDays' | 'rainDate';
/** The deposit as typed, in cents of a bill of `totalCents` (0 = none or not a number). */
const depositOf = (f: EventForm, totalCents: number) => f.depositUnit === 'pct' ? Math.round(totalCents * num(f.deposit) / 100) : Math.round(num(f.deposit) * 100);
/** The plan as the payments route's setup_bill takes it (nothing when it can't be chosen: the bill keeps its own). */
const planBody = (f: EventForm): Record<string, string> => !f.planOpen ? {} : f.billPlan === 'one' ? { plan: 'one' }
  : { plan: 'deposit', ...(f.depositUnit === 'pct' ? { depositPercent: f.deposit } : { deposit: f.deposit }) };
/** What each step requires, field by field — shown under the field itself. `key` is the step's name. */
export function fieldErrors(f: EventForm, key: string, x: { get: Get; list: string; file: string }): Partial<Record<Field, string>> {
  const e: Partial<Record<Field, string>> = {};
  const orgOk = f.organizerName.trim() && EMAIL.test(f.organizerEmail.trim());
  if (key === 'What it is') {
    if (!f.name.trim()) e.name = 'Give the event a name.';
    if (f.kind === 'league' && f.repeatWeekly && !f.repeatUntil) e.repeatUntil = 'Pick the last week it runs.';
  }
  if (key === 'Tee sheet') {
    if (!f.date) e.date = 'Pick the date.';
    if (!f.startTime) e.startTime = f.format === 'shotgun' ? 'Pick the shotgun start time.' : 'Pick the first tee time.';
    if (!(num(f.players) > 0)) e.players = 'How many players? It sets the groups and the tee times held.';
  }
  if (key === 'Payments' && f.paymentsOn) {
    if (!f.payer) e.payer = 'Say who pays.';
    if (!(num(f.pricePerPlayer) > 0)) e.price = 'What is the price per player?';
    if (f.payer === 'organizer' && !orgOk) e.org = 'Their name and an email, so we can send the pay link.';
    if (f.payer === 'organizer' && f.planOpen && f.billPlan === 'deposit') {
      const totalCents = Math.round(num(f.pricePerPlayer) * 100) * num(f.players);
      if (f.depositUnit === 'pct') { if (!/^\d+$/.test(f.deposit.trim()) || num(f.deposit) < 1 || num(f.deposit) > 99) e.deposit = 'A whole percent from 1 to 99.'; }
      else if (!(num(f.deposit) > 0)) e.deposit = 'How much is the deposit?';
      else if (totalCents > 0 && depositOf(f, totalCents) >= totalCents) e.deposit = 'A deposit has to be less than the whole bill. Choose One payment to bill it all now.';
    }
  }
  if (key === 'Players') {
    if (x.get === 'organizer' && !orgOk) e.org = 'Their name and an email, so we can send them the link.';
    if (x.get === 'list' && !x.file && !x.list.trim()) e.list = 'Paste the players or attach your list.';
  }
  if (key === 'Terms') {
    if (f.paymentsOn && f.refunds === 'yes' && f.refundDaysBefore.trim() === '') e.refundDays = 'Full refund until how many days before the event?';
    if (f.weatherPlan === 'move' && !f.rainDate) e.rainDate = 'Set the rain date.';
    else if (f.weatherPlan === 'move' && f.rainDate <= f.date) e.rainDate = 'The rain date has to be after the event.';
  }
  return e;
}

const LABEL = 'block text-[13px] font-medium text-ink mb-1.5';
const GHOST = 'inline-flex items-center justify-center min-h-[38px] px-3.5 rounded-lg border border-line-strong text-[13px] font-semibold text-ink hover:bg-line-soft disabled:opacity-50';
const CHIP = (on: boolean) => 'px-3 py-1.5 min-h-[34px] rounded-[10px] border text-[13px] tabular-nums ' + (on ? 'border-ink text-ink font-semibold shadow-[inset_0_0_0_1px_var(--color-ink)]' : 'border-line bg-paper text-ink-soft hover:border-ink-soft');
const ArrowLeft = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7" /><path d="M19 12H5" /></svg>;

/** A step's section: a heading, its fields, a hairline above all but the first. */
function Sec({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 pt-[18px] border-t border-line first:pt-0 first:border-0">
      <h4 className="font-serif text-[20px] leading-tight text-ink">{title}</h4>
      {children}
    </section>
  );
}
/** Tiles two across, or one under another. */
const Two = ({ children }: { children: ReactNode }) => <div className="[&_[role=radiogroup]]:sm:grid-cols-2">{children}</div>;
const Col = ({ children }: { children: ReactNode }) => <div className="[&_[role=radiogroup]]:sm:grid-cols-1">{children}</div>;

/** A link made by saving, as the done view shows it. `paymentId`: the organizer's bill, emailed through the Payments route. */
type MadeLink = { key: string; title: string; url: string; note: string; email?: string; error?: string; paymentId?: string };
type Done = {
  id: string; held: number; booked: number; holdFrom: string; holdTo: string; date: string; weeks: number;
  placed: number | null; listError: string; links: MadeLink[];
  /** The organizer's bill exists, so their link's email ("Pay and enter players") has something to pay. */
  billMade: boolean;
};
/** The organizer's bill as the payments route's 'setup_bill' returns it (lib/event-payments organizerBillAtSave), with
 *  `billNote`, what the save did to it in the page's words (lib/event-payments setupBillNote; '' = nothing to say). */
type SetupBill = {
  state: 'made' | 'remade' | 'kept' | 'cancelled' | 'none'; why: '' | 'paid' | 'staff' | 'cancelled'; leftCents: number; billNote: string;
  bill: { id: string; kind: string; label: string; amountCents: number; feeCents: number; status: string; payUrl: string | null } | null;
};
/** "Bill at Save" (Cam 2026-12-13, #751): make the organizer's bill, or bring it up to date. Never a second one. */
const billFor = (id: string, plan: Record<string, string>) => dfetch<SetupBill>(`/api/operator/events/${id}/payments`, { method: 'POST', body: JSON.stringify({ action: 'setup_bill', ...plan }) });

export default function EventSetup({ initial, eventId, products, nines, weekendRates = [], courseHoles, onSaved, onCancel }: {
  initial: EventForm; eventId?: string; products: Product[]; nines: NineOpt[]; weekendRates?: WeekendRate[]; courseHoles: number;
  /** The course's today (kept for the page's call). */
  today?: string;
  /** `extra`: what else the save did that staff must know (pay links cancelled when payments were turned off). */
  onSaved: (id: string, held: number, booked: number, extra?: string) => void; onCancel: () => void;
}) {
  const [f, setF] = useState<EventForm>(initial);
  const STEPS = eventId ? ['What it is', 'Tee sheet', 'Payments', 'Terms'] : ['What it is', 'Tee sheet', 'Payments', 'Players', 'Terms'];
  const [step, setStep] = useState(0);
  const key = STEPS[step];
  const last = step === STEPS.length - 1;
  // A new event only: how the players get on, the list, the questions.
  const [get, setGet] = useState<Get>(DEF[initial.kind]?.get ?? 'organizer');
  const [list, setList] = useState('');
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [fileError, setFileError] = useState('');
  const [qs, setQs] = useState<Question[]>([]);
  const [q, setQ] = useState<Question | null>(null);
  // The step whose Continue was pressed: its empty required fields show red until fixed.
  const [tried, setTried] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const fb = useSaveFeedback();
  const [error, setError] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [linkState, setLinkState] = useState<Record<string, string>>({});
  const top = useRef<HTMLDivElement>(null);

  const set = <K extends keyof EventForm>(k: K, v: EventForm[K]) => setF(p => ({ ...p, [k]: v }));
  const payOn = f.paymentsOn;
  const orgPays = payOn && f.payer === 'organizer';
  const errs = fieldErrors(f, key, { get, list, file: file?.name ?? '' });
  const err = tried ? errs : {};
  const IN = (k: Field) => INPUT + ' w-full ' + (err[k] ? '!border-bad' : '');
  const Msg = ({ k }: { k: Field }) => err[k] ? <p role="alert" className="text-[12.5px] font-medium text-bad">{err[k]}</p> : null;

  /** The event as the route takes it: groups worked out from the players when left blank. */
  const body = () => ({ ...formBody(f), groups: groupsOf(f) });

  // The hold, worked out by the server as the Tee sheet step changes (the Terms answers come later, so they are left out).
  const previewKey = JSON.stringify([f.kind, f.date, f.format, f.startTime, f.holes, f.groups, f.players, f.productId, f.holdTo, f.shareCourse, f.holdNineIds, f.keepOpen, f.repeatWeekly, f.repeatUntil, f.paymentsOn, f.payer]);
  useEffect(() => {
    if (key !== 'Tee sheet' || !f.date || !f.startTime || !(num(f.players) > 0)) return;
    let live = true;
    const t = setTimeout(async () => {
      const url = eventId ? `/api/operator/events/${eventId}` : '/api/operator/events';
      const r = await dfetch<{ preview: Preview }>(url, { method: eventId ? 'PATCH' : 'POST', body: JSON.stringify({
        ...body(), action: 'update', preview: true, refunds: '', refundDaysBefore: '', weatherPlan: '', rainDate: '', weatherRefunds: '' }) });
      if (!live) return;
      if (!r.ok) { setPreviewError(r.error); setPreview(null); return; }
      setPreviewError(''); setPreview(r.data.preview);
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [key, previewKey, retry]); // eslint-disable-line react-hooks/exhaustive-deps

  const scrollTop = () => setTimeout(() => top.current?.closest('[role=dialog]')?.scrollTo?.({ top: 0 }), 0);

  function pickKind(k: string) {
    const d = DEF[k] ?? {};
    // A new event takes the kind's usual answers; an event being changed keeps what it has.
    if (!eventId) {
      setF(p => ({ ...p, kind: k, ...(d.format ? { format: d.format } : {}), ...(d.payer ? { payer: d.payer } : {}), repeatWeekly: !!d.repeatWeekly,
        playFormat: k === 'tournament' ? p.playFormat || 'scramble' : '',
        ...(d.format === 'shotgun' ? { productId: '' } : {}) }));
      if (d.get) setGet(d.get);
    } else setF(p => ({ ...p, kind: k, playFormat: k === 'tournament' ? p.playFormat || 'scramble' : p.playFormat }));
  }

  function next() {
    if (Object.keys(errs).length) {
      setTried(true);
      setTimeout(() => document.querySelector('[data-event-setup] [role=alert]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
      return;
    }
    // Players paying their own way can't come through the organizer's link: they sign up instead.
    if (key === 'Payments' && payOn && f.payer === 'players' && get === 'organizer') setGet('signup');
    setTried(false); setError('');
    if (!last) { setStep(step + 1); scrollTop(); return; }
    save();
  }
  function back() { setTried(false); setError(''); setStep(step - 1); scrollTop(); }

  async function readFile(fl: File | undefined) {
    setFileError('');
    if (!fl) return;
    if (fl.size > 512 * 1024) { setFileError('That file is too big. Save it as a CSV, or paste the players instead.'); return; }
    try { setFile({ name: fl.name, text: await fl.text() }); }
    catch { setFileError('Couldn’t read that file. Save it as a CSV, or paste the players instead.'); }
  }

  /** The PATCH every after-save step goes through: the event route's actions. */
  const act = <T,>(id: string, action: string, extra: Record<string, unknown> = {}) =>
    dfetch<T>(`/api/operator/events/${id}`, { method: 'PATCH', body: JSON.stringify({ action, ...extra }) });

  async function save() {
    setSaving(true); setError('');
    if (eventId) {
      const r = await dfetch<{ event: { id: string }; hold?: { held: number; booked: unknown[] }; linksVoided?: number; linkErrors?: string[]; billNote?: string; billError?: boolean }>(`/api/operator/events/${eventId}`, { method: 'PATCH', body: JSON.stringify({ ...body(), ...planBody(f), action: 'update' }) });
      setSaving(false);
      if (!r.ok) { setError(r.error); fb.fail(); return; }
      // Payments turned off: the server cancels the pay links still out. One it couldn't cancel can still be paid, so the pop-up stays open and says so.
      const voided = Number(r.data.linksVoided ?? 0), failed = r.data.linkErrors ?? [];
      if (failed.length) {
        setError(`Saved, but ${failed.length === 1 ? 'a pay link' : `${failed.length} pay links`} couldn’t be cancelled and can still be paid: ${failed.join(' ')} Cancel ${failed.length === 1 ? 'it' : 'them'} on the event’s Payments tab.`);
        fb.fail(); return;
      }
      // "Bill at Save" (#751): the server brought the organizer's bill up to date with the save (it follows the new price,
      // headcount or organizer, or is cancelled when it no longer applies; a paid bill is kept). If it couldn't, the
      // pop-up stays open and says why.
      if (r.data.billError) { setError(`Saved, but the organizer’s bill wasn’t updated: ${r.data.billNote}`); fb.fail(); return; }
      const billed = r.data.billNote ?? '';
      fb.ok(); await savedPause();
      onSaved(r.data.event.id, r.data.hold?.held ?? 0, r.data.hold?.booked?.length ?? 0, [voided ? `${voided} unpaid pay link${voided === 1 ? '' : 's'} cancelled.` : '', billed].filter(Boolean).join(' ') || undefined);
      return;
    }
    const r = await dfetch<{ event: { id: string }; hold: { held: number; booked: unknown[] } }>('/api/operator/events', { method: 'POST', body: JSON.stringify(body()) });
    if (!r.ok) { setSaving(false); setError(r.error); fb.fail(); return; }
    const id = r.data.event.id;
    const links: MadeLink[] = [];
    const name = f.organizerName.trim();
    const agree = EVENT_TERMS_LIVE ? ' agrees to your terms,' : '';
    const agreeP = EVENT_TERMS_LIVE ? ' agree to your terms and' : '';
    // A list goes on first, so the organizer's bill counts the players on it (as the Payments tab does).
    let placed: number | null = null, listError = '';
    if (get === 'list') {
      const text = file ? file.text : list;
      const a = await act<{ event: { entrants: unknown[] } }>(id, 'players_add', { text });
      if (a.ok) placed = a.data.event.entrants.length; else listError = `Your list wasn’t added: ${a.error} Add the players on the event’s Players tab.`;
    }
    // "Bill at Save" (Cam 2026-12-13, #751): the organizer's one bill is made now, by the server (never a second one).
    let bill: SetupBill | null = null, billError = '';
    if (orgPays) { const b = await billFor(id, planBody(f)); if (b.ok) bill = b.data; else billError = b.error; }
    const billTotal = bill?.bill ? usd((bill.bill.amountCents + bill.bill.feeCents) / 100) : '';
    const isDeposit = bill?.bill?.kind === 'deposit';
    // The course's questions (and Handicap for a tournament) are asked on the sign-up page and the organizer's link.
    if (get === 'signup' || (get === 'organizer' && (qs.length || f.kind === 'tournament'))) {
      const questions = [...(f.kind === 'tournament' ? [HANDICAP] : []), ...qs.map(questionBody)];
      const pay = get === 'signup' && payOn && f.payer === 'players' ? 'now' : 'later';
      const s = await act<{ signup: { url: string } }>(id, 'signup_settings', { signupOpen: get === 'signup', signupPay: pay, signupMaxGroup: 4, signupQuestions: questions });
      if (get === 'signup') {
        links.push(s.ok
          ? { key: 'signup', title: 'Sign-up link', url: s.data.signup.url,
              note: pay === 'now' ? `Players${agreeP} sign up and pay ${usd(num(f.pricePerPlayer))} each. They go onto the event’s list as they come in.` : `Players${agreeP} sign up. They go onto the event’s list as they come in.` }
          : { key: 'signup', title: 'Sign-up link', url: '', note: '', error: `The sign-up page isn’t open: ${s.error} Open it on the event’s Sign-up tab.` });
      } else if (!s.ok) setError(`${qs.length ? 'Your questions weren’t saved' : 'The Handicap question wasn’t saved'}: ${s.error} Add ${qs.length ? 'them' : 'it'} on the event’s Sign-up tab.`);
    }
    if (get === 'organizer' && !LINK_PAGES_LIVE) {
      links.push({ key: 'organizer', title: 'Organizer’s link', url: '', note: 'The organizer’s page isn’t ready yet, so no link was made. Until it is, enter the players on the event’s Players tab' + (orgPays ? ' and send the bill from its Payments tab.' : '.') });
    }
    if (get === 'organizer' && LINK_PAGES_LIVE) {
      const o = await act<{ organizerUrl: string }>(id, 'organizer_link');
      links.push(o.ok
        ? { key: 'organizer', title: 'Organizer’s link', url: o.data.organizerUrl, email: f.organizerEmail.trim(),
            note: orgPays && bill?.bill ? `${name}${agree} pays the ${billTotal} ${isDeposit ? 'deposit' : 'bill'} and fills in the players in one place.` : `${name} fills in the players in one place.` }
        : { key: 'organizer', title: 'Organizer’s link', url: '', note: '', error: `The organizer’s link wasn’t made: ${o.error} Make it on the event’s page.` });
    }
    if (orgPays) {
      // The bill is on the organizer's own page when they have one; otherwise it has its own pay link here.
      if (billError) links.push({ key: 'bill', title: 'Pay link for the organizer', url: '', note: '', error: `The organizer’s bill wasn’t made: ${billError}` });
      else if (!bill?.bill) links.push({ key: 'bill', title: 'Pay link for the organizer', url: '', note: 'No bill was made: nothing is owed yet.' });
      else if (get !== 'organizer') links.push({ key: 'bill', title: 'Pay link for the organizer', url: bill.bill.payUrl ?? '', email: f.organizerEmail.trim(), paymentId: bill.bill.id,
        note: isDeposit ? `${name}${agree} pays a ${billTotal} deposit now. Send the rest later from the event’s Payments tab.` : `${name}${agree} pays one bill of ${billTotal}.` });
    }
    if (get === 'list') {
      if (payOn && f.payer === 'players' && !LINK_PAGES_LIVE) {
        links.push({ key: 'pay', title: 'Pay link for the players', url: '', note: 'The players’ pay page isn’t ready yet, so no link was made. Until it is, send each player their own pay link from the event’s Players tab.' });
      }
      if (payOn && f.payer === 'players' && LINK_PAGES_LIVE) {
        const p = await act<{ playersPayUrl: string }>(id, 'players_pay_link');
        links.push(p.ok
          ? { key: 'pay', title: 'Pay link for the players', url: p.data.playersPayUrl, note: `Each player${agree} pays ${usd(num(f.pricePerPlayer))}. Email it to your players yourself.` }
          : { key: 'pay', title: 'Pay link for the players', url: '', note: '', error: `The players’ pay link wasn’t made: ${p.error}` });
      }
    }
    // What the tee sheet holds now, from the event itself.
    const ev = await dfetch<EventData & { heldDays?: { date: string; held: number }[] }>(`/api/operator/events/${id}`);
    setSaving(false);
    fb.ok(); await savedPause();
    setDone({
      id, held: r.data.hold?.held ?? 0, booked: r.data.hold?.booked?.length ?? 0,
      holdFrom: ev.ok ? ev.data.event.holdFrom : preview?.holdFrom ?? '', holdTo: ev.ok ? ev.data.event.holdTo : preview?.holdTo ?? '',
      date: f.date, weeks: ev.ok && ev.data.heldDays ? ev.data.heldDays.filter(d => d.date !== f.rainDate).length : 1,
      placed, listError, links, billMade: !!bill?.bill,
    });
    scrollTop();
  }

  async function copy(k: string, url: string) {
    try { await navigator.clipboard.writeText(url); setLinkState(s => ({ ...s, [k]: 'Copied' })); setTimeout(() => setLinkState(s => ({ ...s, [k]: '' })), 1400); }
    catch { setLinkState(s => ({ ...s, [k]: 'Couldn’t copy. Select the link and copy it.' })); }
  }
  async function emailOrganizer() {
    if (!done) return;
    setLinkState(s => ({ ...s, organizer: 'Sending…' }));
    const r = await act<{ emailed?: string | null; emailError?: string }>(done.id, 'organizer_link', { email: true });
    setLinkState(s => ({ ...s, organizer: !r.ok ? r.error : r.data.emailError ? r.data.emailError : 'Emailed' }));
  }
  async function emailBill(paymentId: string) {
    if (!done) return;
    setLinkState(s => ({ ...s, bill: 'Sending…' }));
    const r = await dfetch(`/api/operator/events/${done.id}/payments`, { method: 'POST', body: JSON.stringify({ action: 'resend', paymentId, via: 'email' }) });
    setLinkState(s => ({ ...s, bill: r.ok ? 'Emailed' : r.error }));
  }
  const finish = () => { if (done) onSaved(done.id, done.held, done.booked); };

  // ── After Save: what happened on the tee sheet, and the links made ──
  if (done) {
    const shotgun = f.format === 'shotgun';
    return (
      <Popup title={`${f.name.trim()} is set up`} onClose={finish}>
        <div data-event-setup className="flex flex-col gap-[18px]">
          <Sec title="On your tee sheet">
            <div className="rounded-[10px] border border-line divide-y divide-line text-[14px]">
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5"><span className="text-ink">{longDay(done.date)}</span>{done.held > 0 ? <StatusDot status="ok" label="Held" /> : <StatusDot status="warn" label="Nothing held" />}</div>
              {done.holdFrom && <div className="flex justify-between gap-3 px-3.5 py-2.5 tabular-nums"><span className="text-ink">{formatTeeTime(done.holdFrom)}–{formatTeeTime(done.holdTo)}</span><span className="text-ink-soft">{done.held} tee time{done.held === 1 ? '' : 's'}{done.weeks > 1 ? ` · each week for ${done.weeks} weeks` : ''}</span></div>}
              <div className="flex justify-between gap-3 px-3.5 py-2.5 tabular-nums"><span className="text-ink">{shotgun ? `Shotgun at ${formatTeeTime(f.startTime)}` : `Tee times from ${formatTeeTime(f.startTime)}`}</span><span className="text-ink-soft">{groupsOf(f)} groups of 4</span></div>
              {done.placed != null && <div className="flex justify-between gap-3 px-3.5 py-2.5 tabular-nums"><span className="text-ink">Players from your list</span><span className="text-ink-soft">{done.placed} added</span></div>}
            </div>
            {done.booked > 0 && <p className="text-[13.5px] text-ink border-l-[3px] border-warn pl-3">{done.booked} booked time{done.booked === 1 ? ' is' : 's are'} in the way. Move {done.booked === 1 ? 'it' : 'them'} on the tee sheet, then hold the open times on the event.</p>}
            {done.placed != null && done.placed > 0 && <p className="text-[13.5px] text-ink-soft">They’re in groups now. Move anyone on the event’s Players tab.</p>}
            {done.listError && <p role="alert" className="text-[13.5px] text-bad">{done.listError}</p>}
          </Sec>
          {done.links.length > 0 && (
            <Sec title={done.links.length > 1 ? 'Your links' : 'Your link'}>
              {done.links.map(l => (
                <div key={l.key} className="flex flex-col gap-2 rounded-[10px] border border-line px-3.5 py-3">
                  <div className="flex items-center justify-between gap-3 text-[14px] font-medium text-ink">{l.title}
                    {linkState[l.key] && <span role="status" className={'text-[13px] ' + (linkState[l.key] === 'Emailed' || linkState[l.key] === 'Copied' ? 'text-ok font-semibold' : linkState[l.key] === 'Sending…' ? 'text-ink-muted' : 'text-bad')}>{linkState[l.key]}</span>}
                  </div>
                  {l.error ? <p role="alert" className="text-[13.5px] text-bad">{l.error}</p> : <>
                    {l.url && <p className="text-[14px] text-ink tabular-nums select-all break-all">{l.url}</p>}
                    <p className="text-[13px] text-ink-soft">{l.note}</p>
                    {l.url && (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={GHOST} onClick={() => copy(l.key, l.url)}>Copy link</button>
                        {l.key === 'organizer' && l.email && (!orgPays || done.billMade) && <button type="button" className={GHOST} disabled={linkState.organizer === 'Sending…'} onClick={emailOrganizer}>Email it to {l.email}</button>}
                        {l.key === 'bill' && l.email && l.paymentId && <button type="button" className={GHOST} disabled={linkState.bill === 'Sending…'} onClick={() => emailBill(l.paymentId!)}>Email it to {l.email}</button>}
                      </div>
                    )}
                  </>}
                </div>
              ))}
            </Sec>
          )}
          {!payOn && <p className="text-[13.5px] text-ink-soft">No payments are set up for this event.</p>}
          {error && <p role="alert" className="text-[13.5px] text-bad">{error}</p>}
          <div className="flex items-center gap-3 pt-1"><span className="flex-1" /><button type="button" className={PRIMARY + ' min-h-[40px]'} onClick={finish}>Done</button></div>
        </div>
      </Popup>
    );
  }

  // ── The steps ──
  const shotgunHoles = [18, 9].filter(h => h <= Math.max(courseHoles, 9));
  const total = num(f.pricePerPlayer) * num(f.players);
  const weekend = pickWeekendRate(weekendRates, { productId: f.format === 'tee_times' ? f.productId || null : null, holes: f.holes });
  const weeks = preview?.weeks ?? 1;
  const terms = describeEventTerms({
    paymentsOn: payOn, refunds: f.refunds === 'yes' ? true : f.refunds === 'no' ? false : null,
    refundDaysBefore: f.refundDaysBefore.trim() === '' ? null : Math.max(0, Math.floor(num(f.refundDaysBefore))),
    weatherPlan: f.weatherPlan, rainDate: f.rainDate || null,
    weatherRefunds: f.weatherRefunds === 'yes' ? true : f.weatherRefunds === 'no' ? false : null, termsNote: f.termsNote, date: f.date,
  });
  const orgFields = (
    <div className="grid sm:grid-cols-2 gap-3">
      <label className="block"><span className={LABEL}>Organizer’s name</span>
        <input className={IN('org')} value={f.organizerName} maxLength={120} onChange={e => set('organizerName', e.target.value)} aria-invalid={!!err.org} autoComplete="off" /></label>
      <label className="block"><span className={LABEL}>Organizer’s email</span>
        <input type="email" className={IN('org')} value={f.organizerEmail} maxLength={200} onChange={e => set('organizerEmail', e.target.value)} aria-invalid={!!err.org} autoComplete="off" /></label>
    </div>
  );

  return (
    <Popup title={eventId ? 'Change details' : 'Set up an event'} onClose={onCancel}>
     <div ref={top} data-event-setup className="flex flex-col gap-[18px]">
      <div className="flex flex-col gap-2 -mt-2">
        <p className="text-[13.5px] text-ink-muted">Step {step + 1} of {STEPS.length}<b className="ml-2 font-semibold text-ink">{key}</b></p>
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${STEPS.length}, 1fr)` }} aria-hidden="true">{STEPS.map((s, i) => <i key={s} className={'h-[3px] rounded-sm ' + (i <= step ? 'bg-ink' : 'bg-line-strong')} />)}</div>
      </div>

      {key === 'What it is' && <>
        <Sec title="What kind of event?">
          <Two><Tiles label="What kind of event" value={f.kind} onChange={pickKind} options={KINDS.map(k => ({ key: k.key, title: k.title, line: k.hint }))} /></Two>
        </Sec>
        <Sec title="Name">
          <label className="block"><span className={LABEL}>Event name</span>
            <input className={IN('name')} value={f.name} maxLength={120} onChange={e => set('name', e.target.value)} aria-invalid={!!err.name} autoComplete="off" /></label>
          <Msg k="name" />
        </Sec>
        {f.kind === 'tournament' && (
          <Sec title="Format">
            <label className="block"><span className={LABEL}>How they play</span>
              <select className={INPUT + ' w-full'} value={f.playFormat || 'scramble'} onChange={e => set('playFormat', e.target.value)}>
                {PLAY_FORMATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select></label>
          </Sec>
        )}
        {f.kind === 'league' && (
          <Sec title="How often">
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block"><span className={LABEL}>Repeats</span>
                <select className={INPUT + ' w-full'} value={f.repeatWeekly ? 'week' : 'no'} onChange={e => set('repeatWeekly', e.target.value === 'week')}>
                  <option value="week">Every week</option><option value="no">Does not repeat</option>
                </select></label>
              {f.repeatWeekly && <label className="block"><span className={LABEL}>Last week it runs</span>
                <input type="date" className={IN('repeatUntil')} value={f.repeatUntil} min={f.date} onChange={e => set('repeatUntil', e.target.value)} aria-invalid={!!err.repeatUntil} /></label>}
            </div>
            <Msg k="repeatUntil" />
          </Sec>
        )}
      </>}

      {key === 'Tee sheet' && <>
        <Sec title="How it starts">
          <Two><Tiles label="How it starts" value={f.format} onChange={k => setF(p => ({ ...p, format: k, ...(k === 'shotgun' ? { productId: '' } : {}) }))}
            options={[{ key: 'shotgun', title: 'Shotgun start', line: 'Every group starts at once, each on its own hole.' }, { key: 'tee_times', title: 'Tee times', line: 'Groups go off one after another from a first time.' }]} /></Two>
        </Sec>
        <Sec title="Day and time">
          <div className="grid sm:grid-cols-3 gap-2.5">
            <label className="block"><span className={LABEL}>Date</span>
              <input type="date" className={IN('date')} value={f.date} onChange={e => set('date', e.target.value)} aria-invalid={!!err.date} /></label>
            <label className="block"><span className={LABEL}>{f.format === 'shotgun' ? 'Shotgun at' : 'First tee time'}</span>
              <input type="time" step={60} className={IN('startTime')} value={f.startTime} onChange={e => set('startTime', e.target.value)} aria-invalid={!!err.startTime} /></label>
            <label className="block"><span className={LABEL}>Holes</span>
              <select className={INPUT + ' w-full'} value={f.holes} onChange={e => set('holes', Number(e.target.value))}>
                {shotgunHoles.map(h => <option key={h} value={h}>{h} holes</option>)}
              </select></label>
          </div>
          <Msg k="date" /><Msg k="startTime" />
          {f.format === 'tee_times' && products.length > 1 && (
            <label className="block"><span className={LABEL}>Which round’s tee times</span>
              <select className={INPUT + ' w-full'} value={f.productId} onChange={e => set('productId', e.target.value)}>
                <option value="">Every round at those times</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select></label>
          )}
        </Sec>
        <Sec title="Size">
          <div className="grid sm:grid-cols-3 gap-2.5">
            <label className="block"><span className={LABEL}>Players expected</span>
              <input inputMode="numeric" className={IN('players')} value={f.players} onChange={e => set('players', e.target.value.replace(/\D/g, '').slice(0, 4))} aria-invalid={!!err.players} autoComplete="off" /></label>
            <label className="block"><span className={LABEL}>Groups</span>
              <input inputMode="numeric" className={INPUT + ' w-full'} value={f.groups !== '' ? f.groups : (groupsOf(f) || '')} onChange={e => set('groups', e.target.value.replace(/\D/g, '').slice(0, 3))} autoComplete="off" /></label>
            <label className="block"><span className={LABEL}>Hold ends at</span>
              <input type="time" step={60} className={INPUT + ' w-full'} value={f.holdTo || preview?.holdTo || ''} onChange={e => set('holdTo', e.target.value)} /></label>
          </div>
          <Msg k="players" />
          {previewError ? <p role="alert" className="text-[13.5px] text-bad">{previewError} <button type="button" className="underline font-medium" onClick={() => setRetry(n => n + 1)}>Try again</button></p>
            : preview && num(f.players) > 0 && (
            <div className="flex flex-col gap-2 text-[13.5px] text-ink-soft">
              <p>Holds <b className="font-semibold text-ink tabular-nums">{formatTeeTime(preview.holdFrom)}–{formatTeeTime(preview.holdTo)}</b> · <b className="font-semibold text-ink tabular-nums">{preview.teeTimes} tee time{preview.teeTimes === 1 ? '' : 's'}</b>{weeks > 1 && <> each week for <b className="font-semibold text-ink tabular-nums">{weeks} weeks</b></>}. Golfers can’t book them.</p>
              {preview.teeTimesFound !== null && groupsOf(f) > preview.teeTimesFound && (
                <p className="text-ink border-l-[3px] border-warn pl-3">Your schedule only has {preview.teeTimesFound} tee time{preview.teeTimesFound === 1 ? '' : 's'} from {formatTeeTime(f.startTime)} that day, not {groupsOf(f)}. Start earlier or add times on the Schedule.</p>
              )}
              {preview.booked.length > 0 && (
                <div className="text-ink border-l-[3px] border-warn pl-3">
                  <p>{preview.booked.length} time{preview.booked.length === 1 ? ' is' : 's are'} already booked and won’t be held. Move these groups on the tee sheet, then hold the open times on the event:</p>
                  <ul className="mt-1 text-ink-soft">{preview.booked.map(b => <li key={(b.date ?? '') + b.time}>{b.date && b.date !== f.date ? `${formatTeeDay(b.date)}, ` : ''}{formatTeeTime(b.time)} · {b.golfers}</li>)}</ul>
                </div>
              )}
              {preview.otherEvent && <p className="text-ink border-l-[3px] border-warn pl-3">Another event already holds some of these times. They stay with that event.</p>}
            </div>
          )}
        </Sec>
        <Sec title="How much of the course">
          <Two><Tiles label="How much of the course" value={f.shareCourse ? 'part' : 'whole'} onChange={k => setF(p => ({ ...p, shareCourse: k === 'part', ...(k === 'whole' ? { holdNineIds: [], keepOpen: [] } : {}) }))}
            options={[{ key: 'whole', title: 'The whole course', line: 'Nothing in the event’s hours can be booked.' }, { key: 'part', title: 'Part of it', line: 'Choose the holes it uses and the times golfers can still book.' }]} /></Two>
          {f.shareCourse && f.format === 'shotgun' && nines.length > 1 && (
            <fieldset>
              <legend className="text-[12.5px] font-semibold text-ink-soft mb-2">Holes it uses</legend>
              <div className="flex flex-wrap gap-3">
                {nines.map(n => {
                  const on = f.holdNineIds.length === 0 || f.holdNineIds.includes(n.id);
                  const nx = on ? (f.holdNineIds.length === 0 ? nines.map(x => x.id) : f.holdNineIds).filter(id => id !== n.id) : [...f.holdNineIds, n.id];
                  return (
                    <label key={n.id} className="flex items-center gap-2.5 text-[13.5px] text-ink min-h-[34px]">
                      <input type="checkbox" className="w-[17px] h-[17px] accent-pine" checked={on} disabled={on && nx.length === 0}
                        onChange={() => set('holdNineIds', nx.length === nines.length ? [] : nx)} />
                      {n.name}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
          {f.shareCourse && preview && preview.windowTimes.length > 0 && (
            <fieldset>
              <legend className="text-[12.5px] font-semibold text-ink-soft mb-2">Times golfers can still book</legend>
              <div className="flex flex-wrap gap-1.5">
                {preview.windowTimes.map(t => {
                  const open = f.keepOpen.includes(t);
                  return <button key={t} type="button" aria-pressed={open} className={CHIP(open)}
                    onClick={() => set('keepOpen', open ? f.keepOpen.filter(x => x !== t) : [...f.keepOpen, t].sort())}>{formatTeeTime(t)}{open ? ' · open' : ''}</button>;
                })}
              </div>
            </fieldset>
          )}
        </Sec>
      </>}

      {key === 'Payments' && <>
        <Sec title="Would you like to set up payments for this event?">
          <Two><Tiles label="Set up payments" value={payOn ? 'yes' : 'no'} onChange={k => setF(p => ({ ...p, paymentsOn: k === 'yes', ...(k === 'yes' && !p.payer ? { payer: 'organizer' as const } : {}) }))}
            options={[{ key: 'yes', title: 'Yes', line: 'We make the pay link.' }, { key: 'no', title: 'No', line: 'You take payment your own way.' }]} /></Two>
        </Sec>
        {payOn && (
          <Sec title="Who pays?">
            <Two><Tiles label="Who pays" value={f.payer} onChange={k => set('payer', k)}
              options={[{ key: 'organizer', title: 'One organizer', line: 'One bill for the whole event.' }, { key: 'players', title: 'Players pay separately', line: 'Each player pays their own.' }]} /></Two>
            <Msg k="payer" />
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block"><span className={LABEL}>Price per player</span>
                <span className="relative block"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted text-sm" aria-hidden="true">$</span>
                  <input inputMode="decimal" className={IN('price') + ' pl-7'} value={f.pricePerPlayer} onChange={e => set('pricePerPlayer', e.target.value.replace(/[^\d.]/g, '').slice(0, 9))} aria-invalid={!!err.price} autoComplete="off" /></span>
              </label>
            </div>
            {weekend && <button type="button" className={LINK + ' self-start'} onClick={() => set('pricePerPlayer', (weekend.cents / 100).toFixed(2))}>Use your weekend green fee with a cart · {usd(weekend.cents / 100)}</button>}
            <Msg k="price" />
            {total > 0 && <p className="text-[13.5px] text-ink-soft tabular-nums">{f.players} players × {usd(num(f.pricePerPlayer))} = <b className="font-semibold text-ink">{usd(total)}</b></p>}
          </Sec>
        )}
        {orgPays && (
          <Sec title="The organizer">{orgFields}<Msg k="org" /></Sec>
        )}
        {orgPays && f.planOpen && (
          <Sec title="How the organizer pays">
            <Two><Tiles label="How the organizer pays" value={f.billPlan} onChange={k => set('billPlan', k)}
              options={[{ key: 'one', title: 'One payment', line: 'The whole bill now.' }, { key: 'deposit', title: 'A deposit now', line: 'The rest later, from the Payments tab.' }]} /></Two>
            {f.billPlan === 'deposit' && <>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block"><span className={LABEL}>Deposit</span>
                  <span className="relative block">
                    {f.depositUnit === 'usd' && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted text-sm" aria-hidden="true">$</span>}
                    <input inputMode="decimal" className={IN('deposit') + (f.depositUnit === 'usd' ? ' pl-7' : ' pr-8')} value={f.deposit} onChange={e => set('deposit', e.target.value.replace(/[^\d.]/g, '').slice(0, 9))} aria-invalid={!!err.deposit} autoComplete="off" />
                    {f.depositUnit === 'pct' && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted text-sm" aria-hidden="true">%</span>}
                  </span></label>
                <label className="block"><span className={LABEL}>As</span>
                  <select className={INPUT + ' w-full'} value={f.depositUnit} onChange={e => set('depositUnit', e.target.value === 'pct' ? 'pct' : 'usd')}>
                    <option value="usd">Dollars</option><option value="pct">Percent of the bill</option>
                  </select></label>
              </div>
              <Msg k="deposit" />
              {total > 0 && depositOf(f, Math.round(total * 100)) > 0 && depositOf(f, Math.round(total * 100)) < Math.round(total * 100) && (
                <p className="text-[13.5px] text-ink-soft tabular-nums">{usd(depositOf(f, Math.round(total * 100)) / 100)} now, the other {usd(total - depositOf(f, Math.round(total * 100)) / 100)} later.</p>
              )}
            </>}
          </Sec>
        )}
      </>}

      {key === 'Players' && <>
        <Sec title="How do the players get on the tee sheet?">
          <Col><Tiles label="How the players get on the tee sheet" value={get} onChange={setGet} options={[
            { key: 'signup', title: 'Sign-ups on GreenReserve', line: payOn && f.payer === 'players' ? 'We make a sign-up link. Players add themselves and pay there.' : 'We make a sign-up link. Players add themselves.' },
            ...(payOn && f.payer === 'players' ? [] : [{ key: 'organizer' as Get, title: 'The organizer fills them in', line: orgPays ? 'We send the organizer one link to pay and enter the players.' : 'We send the organizer a link to enter the players.' }]),
            { key: 'list', title: 'You have a list', line: 'Attach or paste it and we add them to the event.' },
          ]} /></Col>
        </Sec>
        {get === 'organizer' && !orgPays && <Sec title="The organizer">{orgFields}<Msg k="org" /></Sec>}
        {get === 'organizer' && orgPays && <Msg k="org" />}
        {get === 'list' && (
          <Sec title="Your list">
            {file ? (
              <div className="flex items-center gap-3 text-[13.5px]"><span className="text-ink-soft">{file.name}</span><button type="button" className={GHOST} onClick={() => setFile(null)}>Remove</button></div>
            ) : <>
              <label className={GHOST + ' self-start cursor-pointer'}>Attach a list
                <input type="file" accept=".csv,.txt,text/csv,text/plain" className="sr-only" onChange={e => { readFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
              {fileError && <p role="alert" className="text-[12.5px] font-medium text-bad">{fileError}</p>}
              <label className="block"><span className={LABEL}>Or paste the players, one on each line (name, email, phone)</span>
                <textarea rows={5} className={IN('list')} value={list} onChange={e => setList(e.target.value)} aria-invalid={!!err.list} /></label>
              <p className="text-[12.5px] text-ink-muted">A header row with a Plays with column keeps people together.</p>
            </>}
            <Msg k="list" />
          </Sec>
        )}
        {get !== 'list' && (
          <Sec title="What we ask each player">
            <div className="divide-y divide-line text-[14px]">
              {['Name', 'Email', 'Phone'].map(x => <div key={x} className="flex justify-between gap-3 py-2"><span className="text-ink">{x}</span><span className="text-ink-muted">Always asked</span></div>)}
              {f.kind === 'tournament' && <div className="flex justify-between gap-3 py-2"><span className="text-ink">Handicap</span><span className="text-ink-muted">Asked for tournaments</span></div>}
              {qs.map((x, i) => (
                <div key={i} className="flex justify-between gap-3 py-2"><span className="text-ink">{x.label}<span className="text-ink-muted"> · {ANSWER_TYPES.find(t => t[0] === x.type)?.[1]}{x.type === 'choice' ? `: ${choiceList(x.choices).join(' / ')}` : ''}{x.required ? ' · required' : ''}</span></span>
                  <button type="button" className="text-[13px] font-semibold text-bad underline underline-offset-[3px]" onClick={() => setQs(qs.filter((_, j) => j !== i))}>Remove</button></div>
              ))}
            </div>
            {q ? (
              <div className="flex flex-col gap-3 rounded-[10px] border border-line px-3.5 py-3">
                <label className="block"><span className={LABEL}>Question</span>
                  <input className={INPUT + ' w-full'} value={q.label} maxLength={120} onChange={e => setQ({ ...q, label: e.target.value })} autoComplete="off" /></label>
                <label className="block"><span className={LABEL}>Answer type</span>
                  <select className={INPUT + ' w-full'} value={q.type} onChange={e => setQ({ ...q, type: e.target.value as AnswerType })}>
                    {ANSWER_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select></label>
                {q.type === 'choice' && <label className="block"><span className={LABEL}>Choices, one a line</span>
                  <textarea rows={3} className={INPUT + ' w-full'} value={q.choices} maxLength={1300} onChange={e => setQ({ ...q, choices: e.target.value })} /></label>}
                {q.type === 'choice' && choiceProblem(q.choices) && <p className="text-[13px] text-ink-soft">{choiceProblem(q.choices)}</p>}
                <label className="flex items-center gap-2.5 text-[13.5px] text-ink min-h-[34px]">
                  <input type="checkbox" className="w-[17px] h-[17px] accent-pine" checked={q.required} onChange={e => setQ({ ...q, required: e.target.checked })} />Required</label>
                <div className="flex items-center gap-3">
                  <button type="button" className={LINK} onClick={() => setQ(null)}>Cancel</button><span className="flex-1" />
                  <button type="button" className={GHOST} disabled={q.label.trim().length < 2 || qs.length >= 9 || (q.type === 'choice' && !!choiceProblem(q.choices))}
                    onClick={() => { setQs([...qs, { ...q, label: q.label.trim() }]); setQ(null); }}>Add question</button>
                </div>
              </div>
            ) : <button type="button" className={LINK + ' self-start'} onClick={() => setQ({ label: '', required: false, type: 'text', choices: '' })} disabled={qs.length >= 9}>Add a question</button>}
          </Sec>
        )}
      </>}

      {key === 'Terms' && <>
        {payOn && (
          <Sec title="Are there refunds?">
            <Two><Tiles label="Are there refunds" value={f.refunds} onChange={k => set('refunds', k)}
              options={[{ key: 'yes', title: 'Yes', line: 'Up to a day you choose.' }, { key: 'no', title: 'No', line: 'Once it is paid, it is paid.' }]} /></Two>
            {f.refunds === 'yes' && <>
              <div className="grid sm:grid-cols-2 gap-3"><label className="block"><span className={LABEL}>Full refund until this many days before the event</span>
                <input inputMode="numeric" className={IN('refundDays')} value={f.refundDaysBefore} onChange={e => set('refundDaysBefore', e.target.value.replace(/\D/g, '').slice(0, 3))} aria-invalid={!!err.refundDays} autoComplete="off" /></label></div>
              <Msg k="refundDays" />
            </>}
          </Sec>
        )}
        <Sec title="If there is bad weather">
          <Col><Tiles label="If there is bad weather" value={f.weatherPlan} onChange={k => set('weatherPlan', k)}
            options={[{ key: 'move', title: 'The event moves to another day' }, { key: 'cancel', title: 'The event is cancelled' }]} /></Col>
          {f.weatherPlan === 'move' && <>
            <div className="grid sm:grid-cols-2 gap-3"><label className="block"><span className={LABEL}>Set rain date</span>
              <input type="date" className={IN('rainDate')} value={f.rainDate} min={f.date} onChange={e => set('rainDate', e.target.value)} aria-invalid={!!err.rainDate} /></label></div>
            <Msg k="rainDate" />
          </>}
        </Sec>
        {payOn && (
          <Sec title="Are there refunds for bad weather?">
            <Two><Tiles label="Are there refunds for bad weather" value={f.weatherRefunds} onChange={k => set('weatherRefunds', k)}
              options={[{ key: 'yes', title: 'Yes', line: f.weatherPlan === 'move' ? 'For anyone who can’t make the new day.' : 'Everyone is refunded.' }, { key: 'no', title: 'No' }]} /></Two>
          </Sec>
        )}
        <Sec title={!eventId && get === 'list' && !payOn ? 'What you tell players' : orgPays && (eventId || get === 'organizer') ? 'What the organizer agrees to' : 'What players agree to'}>
          <div className="flex flex-col gap-1.5 rounded-[10px] border border-line px-3.5 py-3 text-[14px] text-ink" aria-live="polite">
            {terms.length ? terms.map((l, i) => <span key={i}>{l}</span>) : <span className="text-ink-muted">Nothing yet.</span>}
          </div>
          {!EVENT_TERMS_LIVE && <p className="text-[13px] text-ink-muted">Players aren’t asked to agree to these yet: event terms are waiting on a legal review.</p>}
          <label className="block"><span className={LABEL}>Your own note, added under these</span>
            <textarea rows={2} className={INPUT + ' w-full'} value={f.termsNote} maxLength={2000} onChange={e => set('termsNote', e.target.value)} /></label>
        </Sec>
      </>}

      {error && <p role="alert" className="text-[13.5px] text-bad">{error}</p>}

      <div className="flex items-center gap-3 pt-1">
        {step > 0 && <button type="button" onClick={back} aria-label="Back" disabled={saving}
          className="w-11 h-11 shrink-0 grid place-items-center rounded-[10px] border border-line-strong text-ink hover:bg-line-soft disabled:opacity-50"><ArrowLeft /></button>}
        <span className="flex-1" />
        {!last ? <button type="button" onClick={next} className={PRIMARY + ' min-h-[40px]'}>Continue</button>
          : <SaveButton holdWhileSaved type="button" onClick={next} className={PRIMARY + ' min-h-[40px]'} busy={saving} state={fb.state}>
              {eventId ? 'Save changes' : 'Save event'}
            </SaveButton>}
      </div>
     </div>
    </Popup>
  );
}

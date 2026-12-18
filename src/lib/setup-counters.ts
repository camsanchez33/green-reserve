// SETUP-COUNTERS-FORMS (Cam 2026-12-07: "why does it just say can wait what if they want to fill it out"): what the
// owner can answer on setup steps 4-6 today, before counter mode is built. Pure and client-safe: the one place that
// knows the shape of CourseSetup.countersAnswers and CourseSetup.devicesList, read by the setup route (which
// validates with it), the owner's frame (which draws with it) and the tests.
//
// These are ANSWERS, kept for the day counter mode turns on. Nothing here opens a register, changes Course.takesCash,
// makes a PIN (COUNTER-PINS: GreenReserve assigns those, 6 digits, when counter mode is built) or pairs a device.

export const RUNS = ['pro_shop', 'snack_bar', 'both', 'neither'] as const;
export type Runs = typeof RUNS[number];
export const PAYMENTS = ['cash_card', 'card_only'] as const;
export type Payments = typeof PAYMENTS[number];
export const CLOSE_OUTS = ['bank', 'safe', 'owner', 'other'] as const;
export type CloseOut = typeof CLOSE_OUTS[number];

export const RUNS_LABEL: Record<Runs, string> = { pro_shop: 'Pro shop', snack_bar: 'Snack bar', both: 'Both', neither: 'Neither' };
export const PAYMENTS_LABEL: Record<Payments, string> = { cash_card: 'Cash and card', card_only: 'Card only' };
export const CLOSE_OUT_LABEL: Record<CloseOut, string> = { bank: 'Bank deposit', safe: 'Into the safe', owner: 'The owner takes it', other: 'Something else' };

export const MAX_REGISTERS = 9;
/** The most a register can be said to keep overnight: $5,000. */
export const MAX_FLOAT_CENTS = 500_000;
export const CLOSE_OUT_OTHER_MAX = 80;

/** Your counters, as answered. A question that does not apply (no counters; card only) is null, never a guess. */
export type CountersAnswers = {
  runs: Runs;
  /** Registers at the pro shop / the snack bar: 1-9 where they run one, else 0. */
  proShopRegisters: number;
  snackBarRegisters: number;
  /** null when they run no counter. */
  payments: Payments | null;
  /** Cash left in EACH register overnight, in cents. null unless they take cash. */
  floatCents: number | null;
  /** How the rest leaves at close. null unless they take cash. */
  closeOut: CloseOut | null;
  /** Their own words when closeOut is 'other'; else ''. */
  closeOutOther: string;
};

export const hasProShop = (r: Runs) => r === 'pro_shop' || r === 'both';
export const hasSnackBar = (r: Runs) => r === 'snack_bar' || r === 'both';

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const bad = (error: string): Parsed<never> => ({ ok: false, error });
const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);
const registers = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_REGISTERS ? v : null);

/** One strict reading of the form (and of the stored column): every question that applies must be answered. */
export function parseCountersAnswers(raw: unknown): Parsed<CountersAnswers> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('Tell us what you run first.');
  const b = raw as Record<string, unknown>;
  if (!isOneOf(RUNS, b.runs)) return bad('Tell us what you run first.');
  const runs = b.runs;
  if (runs === 'neither') return { ok: true, value: { runs, proShopRegisters: 0, snackBarRegisters: 0, payments: null, floatCents: null, closeOut: null, closeOutOther: '' } };
  const proShopRegisters = hasProShop(runs) ? registers(b.proShopRegisters) : 0;
  const snackBarRegisters = hasSnackBar(runs) ? registers(b.snackBarRegisters) : 0;
  if (proShopRegisters == null || snackBarRegisters == null) return bad(`Registers are a whole number from 1 to ${MAX_REGISTERS}.`);
  if (!isOneOf(PAYMENTS, b.payments)) return bad('Pick cash and card, or card only.');
  const payments = b.payments;
  if (payments === 'card_only') return { ok: true, value: { runs, proShopRegisters, snackBarRegisters, payments, floatCents: null, closeOut: null, closeOutOther: '' } };
  const floatCents = b.floatCents;
  if (typeof floatCents !== 'number' || !Number.isInteger(floatCents) || floatCents < 0) return bad('Enter the cash you leave in each register overnight. 0 is fine.');
  if (floatCents > MAX_FLOAT_CENTS) return bad(`That’s more than $${(MAX_FLOAT_CENTS / 100).toLocaleString('en-US')} a register. Check the amount.`);
  if (!isOneOf(CLOSE_OUTS, b.closeOut)) return bad('Pick how you take the rest out at close.');
  const closeOut = b.closeOut;
  const closeOutOther = closeOut === 'other' && typeof b.closeOutOther === 'string' ? b.closeOutOther.replace(/\s+/g, ' ').trim() : '';
  if (closeOut === 'other' && !closeOutOther) return bad('Say how you take the rest out at close.');
  if (closeOutOther.length > CLOSE_OUT_OTHER_MAX) return bad(`Keep that to ${CLOSE_OUT_OTHER_MAX} characters.`);
  return { ok: true, value: { runs, proShopRegisters, snackBarRegisters, payments, floatCents, closeOut, closeOutOther } };
}

/** The stored column, or null when it holds nothing usable (never answered). */
export function readCountersAnswers(stored: unknown): CountersAnswers | null {
  const p = parseCountersAnswers(stored);
  return p.ok ? p.value : null;
}

/** "$150" / "$150.50": a typed dollar amount to cents, or null when it is not an amount. */
export function dollarsToCents(v: string): number | null {
  const t = v.replace(/[$,\s]/g, '');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
export const centsToDollars = (c: number) => (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2));
const money = (c: number) => '$' + (c / 100).toLocaleString('en-US', c % 100 === 0 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const reg = (n: number) => `${n} ${n === 1 ? 'register' : 'registers'}`;

/** What they run, in one line: "Pro shop, 2 registers · Snack bar, 1 register". */
export function runsLine(a: CountersAnswers): string {
  if (a.runs === 'neither') return 'No pro shop or snack bar';
  return [hasProShop(a.runs) ? `Pro shop, ${reg(a.proShopRegisters)}` : '', hasSnackBar(a.runs) ? `Snack bar, ${reg(a.snackBarRegisters)}` : ''].filter(Boolean).join(' · ');
}
export const floatLine = (a: CountersAnswers) => (a.floatCents == null ? '' : `${money(a.floatCents)} in each register`);
export const closeOutLine = (a: CountersAnswers) => (a.closeOut == null ? '' : a.closeOut === 'other' ? a.closeOutOther : CLOSE_OUT_LABEL[a.closeOut]);

/** The whole answer as one line (the change log's before and after). */
export function countersLine(a: CountersAnswers | null): string {
  if (!a) return '';
  return [runsLine(a), a.payments ? PAYMENTS_LABEL[a.payments] : '', floatLine(a), closeOutLine(a)].filter(Boolean).join(' · ');
}

/** What each counter will show, from the approved plan (lanes/build.md "Course onboarding and counter mode", step 4):
 *  the pro shop gets Tee sheet and Register, plus Memberships and Events when the course said yes to them; the snack
 *  bar gets Register only. A manager's or owner's PIN shows every tab at any counter. */
export function counterTabs(a: CountersAnswers, extras: { hasMemberships: boolean | null; runsEvents: boolean | null }): { counter: string; tabs: string[] }[] {
  const rows: { counter: string; tabs: string[] }[] = [];
  if (hasProShop(a.runs)) rows.push({ counter: 'Pro shop', tabs: ['Tee sheet', 'Register', ...(extras.hasMemberships ? ['Memberships'] : []), ...(extras.runsEvents ? ['Events'] : [])] });
  if (hasSnackBar(a.runs)) rows.push({ counter: 'Snack bar', tabs: ['Register'] });
  return rows;
}

// ── Devices ──
export const DEVICE_TYPES = ['computer', 'tablet', 'phone'] as const;
export type DeviceType = typeof DEVICE_TYPES[number];
export const DEVICE_TYPE_LABEL: Record<DeviceType, string> = { computer: 'Computer', tablet: 'Tablet', phone: 'Phone' };
export const DEVICE_NAME_MAX = 40;
export const MAX_DEVICES = 20;

export type SetupDevice = {
  id: string;
  name: string;
  type: DeviceType;
  /** When someone pressed Done on this device (ISO), or null: not installed yet. */
  installedAt: string | null;
  /** The course owner's own login pressed it (a phone the owner did themselves is "Your own phone has the app"). */
  installedByOwner: boolean;
};

/** A new device's name and type, as typed. */
export function parseNewDevice(raw: unknown): Parsed<{ name: string; type: DeviceType }> {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim() : '';
  if (!name) return bad(SAY.deviceName);
  if (name.length > DEVICE_NAME_MAX) return bad(`Keep the name to ${DEVICE_NAME_MAX} characters.`);
  if (!isOneOf(DEVICE_TYPES, b.type)) return bad('Pick what kind of device it is.');
  return { ok: true, value: { name, type: b.type } };
}

/** The stored column as a list: anything that is not a whole device is dropped, never guessed at. */
export function readDevices(stored: unknown): SetupDevice[] {
  if (!Array.isArray(stored)) return [];
  const out: SetupDevice[] = [];
  for (const d of stored) {
    if (!d || typeof d !== 'object') continue;
    const r = d as Record<string, unknown>;
    if (typeof r.id !== 'string' || !r.id || typeof r.name !== 'string' || !r.name.trim() || !isOneOf(DEVICE_TYPES, r.type)) continue;
    const installedAt = typeof r.installedAt === 'string' && !Number.isNaN(Date.parse(r.installedAt)) ? r.installedAt : null;
    out.push({ id: r.id, name: r.name.slice(0, DEVICE_NAME_MAX), type: r.type, installedAt, installedByOwner: !!installedAt && r.installedByOwner === true });
  }
  return out.slice(0, MAX_DEVICES);
}

export const anyInstalled = (list: readonly SetupDevice[]) => list.some(d => !!d.installedAt);
/** "Your own phone has the app" (Go live's checklist): a phone the owner's own login marked installed. */
export const ownerPhoneInstalled = (list: readonly SetupDevice[]) => list.some(d => d.type === 'phone' && !!d.installedAt && d.installedByOwner);
export const devicesLine = (list: readonly SetupDevice[]) => list.map(d => `${d.name} (${DEVICE_TYPE_LABEL[d.type].toLowerCase()}${d.installedAt ? ', installed' : ''})`).join(' · ');

/** The install steps that exist today (PWA-INSTALL): the browser's own install, per kind of device. No download
 *  link: the Windows desktop app is not offered to courses until its installer is signed (docs/DESKTOP.md). */
export const INSTALL_STEPS: Record<DeviceType, { title: string; steps: string[] }> = {
  computer: {
    title: 'On a computer',
    steps: [
      'Open greenreserve.app/dashboard in Chrome or Edge and sign in.',
      'Press Install app at the foot of the left rail, then Install.',
      'On a Mac in Safari, choose File, then Add to Dock.',
    ],
  },
  tablet: {
    title: 'On a tablet',
    steps: [
      'Open greenreserve.app/dashboard on the tablet and sign in.',
      'iPad: tap Share, then Add to Home Screen.',
      'Android: press Install app, at the foot of the left rail or under More.',
    ],
  },
  phone: {
    title: 'On a phone',
    steps: [
      'Open greenreserve.app/dashboard on the phone and sign in.',
      'iPhone: tap Share, then Add to Home Screen.',
      'Android: tap More at the foot of the dashboard, then Install app.',
    ],
  },
};

// ── The words the three pages share ──
export const SAVED_FOR_COUNTER_MODE = 'Saved. We’ll set these up for you when counter mode turns on.';
export const PINS_COME_LATER = 'GreenReserve gives each person their own 6-digit PIN when counter mode turns on. There is nothing to do now.';
export const PAIRING_COMES_LATER = 'Pairing a device to a counter comes with counter mode. There is nothing to do now.';
export const TABS_COME_LATER = 'We set this from your answers when counter mode turns on. You can change it then.';

// #778 (Beast 2026-12-17: "it says this isnt finished but doesnt give me anything else to do"): with counter mode on,
// steps 4-6 are done by real counters, PINs and tablets made on Team → Counters, so the pages say that, never "when
// counter mode turns on". Counts are lib/course-golive counterSetupGaps.
export const COUNTERS_ON = {
  saved: 'Saved. Your counters are made from these answers.',
  setUp: 'Saving makes your counters from these answers.',
  // Once counters exist, the answers no longer make or change them (lib/counter-admin countersFromSetupOnce).
  savedNone: 'Saved. You run no counter, so there is nothing to set up.',
  savedStaff: 'Saved. The course owner’s counters are made from these answers when they save them here.',
  setUpStaff: 'The course owner’s counters are made from these answers.',
  savedStaffMade: 'Saved. The counters are already made; the course owner changes them from their own login.',
  setUpStaffMade: 'The counters are already made; the course owner changes them from their own login.',
  tabsStart: 'Your counters start with these.',
  savedMade: 'Saved. Your counters are already made, so change them in the counters card above.',
  setUpMade: 'Your counters are already made. Change them in the counters card above.',
  tabs: 'Your counters start with these. You can change them in the counters card above.',
} as const;
export type CounterPageKey = 'counters' | 'tabs' | 'pins' | 'devices';
/** What this page's step needs (lib/course-golive counterSetupPages): step 4 counters and their tabs, step 5 a PIN
 *  each, step 6 a tablet each. */
export const COUNTER_STEP_NOTE: Record<CounterPageKey, string> = {
  counters: 'Your counters are made from your answers below. Change them in the counters card any time.',
  tabs: 'Your counters are made from your answers below. Change them in the counters card any time.',
  pins: 'Give each counter a PIN below. No time now? Press Continue and come back to this step later. Every counter needs one before you go live.',
  devices: 'Pair each tablet or laptop on that device itself: sign in there as the owner, open this setup step and press Make this a counter tablet. Pressing it on your own computer turns your computer into that counter and signs you out of it. Tablets not here yet? Press Continue: you can pair them later, or with us in person. Every counter needs one before you go live.',
};
/** Before any counter exists (the card shows once they do), and for a manager, who never gets the card. */
export const COUNTER_STEP_NOTE_FIRST = 'Save your answers below and your counters are made from them.';
export const COUNTER_STEP_NOTE_STAFF = 'The course owner makes the counters, gives PINs and pairs tablets from their own login, on these steps. Every counter needs a PIN and a tablet before the course goes live.';
/** Which of counterGapRows' rows (by index) this page's step needs. */
export const COUNTER_STEP_ROWS: Record<CounterPageKey, number[]> = { counters: [0, 1], tabs: [0, 1], pins: [0, 2], devices: [0, 3] };
type Gaps = { counters: number; noTabs: number; noPin: number; noTablet: number };
const of = (n: number, total: number, what: string) => (total === 1 ? `Your counter has no ${what} yet.` : n === total ? `None of your ${total} counters has a ${what} yet.` : `${n} of your ${total} counters have no ${what} yet.`);
/** Each Team → Counters row: its label, whether it is done, and what is missing in the owner's words. */
export function counterGapRows(g: Gaps): { label: string; done: boolean; line: string }[] {
  const none = g.counters === 0;
  return [
    { label: 'Counters', done: !none, line: none ? 'None yet' : g.counters === 1 ? '1 counter' : `${g.counters} counters` },
    { label: 'What each counter shows', done: !none && g.noTabs === 0, line: none ? 'Comes with your counters' : g.noTabs ? of(g.noTabs, g.counters, 'tab') : 'Set' },
    { label: 'A PIN for each counter', done: !none && g.noPin === 0, line: none ? 'Comes after your counters' : g.noPin ? of(g.noPin, g.counters, 'PIN') : 'Every counter has one' },
    { label: 'A tablet for each counter', done: !none && g.noTablet === 0, line: none ? 'Comes after your counters' : g.noTablet ? of(g.noTablet, g.counters, 'tablet') : 'Every counter has one' },
  ];
}
/** Whether this page's own part on Team → Counters is done (the panel's status). */
export const counterStepDone = (g: Gaps, page: CounterPageKey) => { const r = counterGapRows(g); return COUNTER_STEP_ROWS[page].every(i => r[i].done); };

/** The pages' sentences (DENSE: the words live here, the pages carry labels). */
export const SAY = {
  floatNeeded: 'Enter the cash you leave in each register overnight, like 150. 0 is fine.',
  noCounter: 'You run no counter.',
  cardOnly: 'Card only, so no cash is kept.',
  cashSwitch: 'Whether your course takes cash today is the Takes cash switch in Settings. This answer doesn’t change it.',
  countersNote: 'Tell us how your counters work. You can change any of this later.',
  floatHint: 'The same amount for every register. 0 if you leave none.',
  setUpLater: 'We set these up for you when counter mode turns on.',
  tabsFirst: 'This comes from your answers on Your counters. Answer those first.',
  tabsNone: 'You run no counter, so there is nothing to show. If that changes, update Your counters.',
  teamNote: 'Add the people who work your counters. Each gets an email to set their own password.',
  ownerAdds: 'The course owner adds people from their own login.',
  rolesOnTeam: 'Roles and what each can do are on your Team page.',
  addAnyTime: 'You can add people any time, here or on your Team page.',
  workingAlone: 'Working alone? Choose Just me for now.',
  roleFirst: 'Everyone you add gets a role. You’ll see what it can do before it’s added.',
  deviceName: 'Give the device a name, like Front desk.',
  devicesNote: 'List each computer, tablet and phone you’ll use GreenReserve on. Install the app on each, then press Done on this device.',
  appNote: 'The app is GreenReserve installed from your browser. It opens in its own window and stays signed in.',
  followSteps: 'Follow the steps for this kind of device.',
} as const;

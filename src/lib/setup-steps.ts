// Onboarding v2 (Build 2026-12-03, behind SETUP_V2_ON in lib/onboarding-switch): THE one step list for setting
// up a course. The owner's frame (/dashboard/setup), the admin course page's Setup tab, the /admin/onboarding
// index and the reminder email all read it, so the owner and admin never see two different lists. It replaces,
// once the switch is flipped, lib/course-setup (its SETUP_STEPS), api/admin/onboarding/plan (STEPS), the course
// page's setupChecks (lib/admin-course-tabs) and the chase cron's own list.
//
// The seven steps, their pages and the Go live checklist are the approved mockup's, word for word
// (lanes/dashboard/onboarding-mockup.html v9: STEPN, PAGES and checks(); lanes/build.md "Course onboarding and
// counter mode — APPROVED"). Pure: no database, no server imports. The caller reads the facts (agreements signed,
// Stripe, live) from where the product already keeps them and passes a plain snapshot; nothing here is ticked by
// hand except a page's doneAt.
//
// Step states: 'done'; 'todo' (the owner can do it now); 'waiting' (nothing for the owner to do on it yet: Stripe
// is reviewing their details, or Go live waits on a Blocking row); 'later' (Your counters, Managers and counter
// PINs, Set up your devices while counter mode is not built).
//
// The Go live gate (the mockup's checks(); blocking is per checklist row, not per step). Blocking until ready:
// Agreements signed, Stripe connected, Name and full address set (GO-LIVE-ADDRESS, Cam 2026-12-07), Rates and tee times set, Cancellation policy set, Counters and PINs set,
// Every counter's device is ready. Can wait: Logo added, Your own phone has the app. Build's interim decision
// (2026-12-03): while counter mode is not built (countersBuilt false) "Counters and PINs set" and "Every counter's
// device is ready" are Can wait, or no course could go live before counter mode ships; once it is built they
// block. The owner's Go live can be pressed only when no Blocking row is unready and the course is not live.
//
// Those two rows are never Ready while counter mode is not built (Build 2026-12-07, SETUP-COUNTERS-FORMS review):
// the owner can answer steps 4-6 now, but no PIN exists and no device is paired, so an answered row reads
// 'Answered' with COUNTER_ROW_ANSWERED under it, and stays not ready and not blocking. The *DoneAt stamps of steps
// 4-6 mean "answered" only; whoever turns countersBuilt on must re-derive or clear them first (docs/DECISIONS.md).
// Done in part 4c: the caller (lib/course-golive setupProgressFor) passes, with counter mode on, the four counter
// pages worked out from real counters, PINs and tablets (counterSetupPages) in place of the answer stamps.
//
// READER-1 (Cam 2026-12-07: "The reader is a big part of set up so it needs to be there"): when the snapshot carries
// `reader` (READER_REQUIRED on and not a test course; lib/reader-orders readerGate), Go live has one more Blocking
// row, "Card reader set up", Ready only once a registered reader has been seen online. Its Fix opens the frame's
// "Your card reader" page, the last page of Set up your devices, so that step is then never 'later': it is To do
// while there is something for the owner to do (ask for a reader, or plug in the one that shipped) and Waiting while
// the reader is on its way. Without `reader` nothing here changes. READER-LEND (Cam 2026-12-08): the reader is lent
// free, so the owner asks for it; nothing is paid.

export type StepKey = 'agreements' | 'course' | 'paid' | 'counters' | 'pins' | 'devices' | 'live';
export type PageKey = 'basics' | 'rates' | 'cancel' | 'look' | 'extras' | 'counters' | 'tabs' | 'pins' | 'devices';
export type StepState = 'done' | 'waiting' | 'todo' | 'later';
export type GoLiveLine = 'Ready' | 'Blocking' | 'Can wait' | 'Answered';
/** Under a counter row of the Go live checklist while counter mode is not built: answered, and not answered. */
export const COUNTER_ROW_ANSWERED = 'Used when counter mode arrives';
export const COUNTER_ROW_OPTIONAL = 'Optional until counter mode';
/** READER-1: Go live's reader row, and the line under it while the course waits (kept here: this file imports nothing). */
export const READER_ROW_LABEL = 'Card reader set up';
export const READER_ROW_WAIT = 'Your reader ships in 3 to 7 days; you can go live once it’s plugged in';
export const READER_ROW_ORDER = 'Ask for your card reader in Set up your devices';
export const READER_ROW_OFFLINE = 'Turn your reader on and connect it to the internet';
export type GoLiveRowKey = 'agreements' | 'stripe' | 'basics' | 'rates' | 'cancel' | 'reader' | 'counters' | 'devices' | 'logo' | 'ownerApp';

/** The CourseSetup fields this list reads (a Prisma CourseSetup row fits it). */
export type SetupFields = { [K in PageKey as `${K}DoneAt`]: Date | string | null } & {
  hasMemberships?: boolean | null;
  runsEvents?: boolean | null;
};

export type SetupSnapshot = {
  /** The course's CourseSetup row; null when it has none (a course from before onboarding v2). */
  setup: SetupFields | null;
  /** Exactly today's go-live gate: hasAcceptedAgreement(courseId) (src/lib/agreement-gate.ts). Never a looser
   *  check of its own, so the gate does not change. */
  agreementsSigned: boolean;
  /** Stripe can take payments: today's go-live gate (computeStripeGoLiveCheck, src/lib/go-live-preflight.ts). */
  stripeActive: boolean;
  /** The owner has submitted their details to Stripe and Stripe is reviewing them (Get paid is waiting on Stripe,
   *  not on the owner). A bare stripeAccountId must NOT be passed as started: the connect route saves it the
   *  moment the owner clicks Connect, before they have filled anything in. */
  stripeStarted?: boolean;
  /** The course is live (active and liveStatus 'live'). */
  live: boolean;
  /** Counter mode is built. Until it is, steps 4–6 are 'later' and their Go live rows Can wait. */
  countersBuilt: boolean;
  /** The course has a logo ("Logo added"). Omitted: read from the Logo and photos page's doneAt. */
  logoAdded?: boolean;
  /** The owner's own phone has the app installed ("Your own phone has the app"). Omitted: not yet. */
  ownerAppInstalled?: boolean;
  /** The course has its name and full address (street, city, state, ZIP) saved. Omitted: read from Course basics'
   *  doneAt. */
  nameAddressSet?: boolean;
  /** READER-1: present only when this course must have a card reader to go live. ready = a registered reader has
   *  been seen online; order = none, 'waiting' (paid for or ordered, not shipped yet) or 'shipped'. */
  reader?: { ready: boolean; order: 'none' | 'waiting' | 'shipped' };
};

export type SetupPage = { key: PageKey; label: string };
export type SetupStepDef = { n: number; key: StepKey; label: string; pages: SetupPage[]; needsCounters: boolean };

/** The seven owner steps, in order, with the pages each one walks through. */
export const SETUP_V2_STEPS: readonly SetupStepDef[] = [
  { n: 1, key: 'agreements', label: 'Agreements', pages: [], needsCounters: false },
  { n: 2, key: 'course', label: 'Set up your course', needsCounters: false, pages: [
    { key: 'basics', label: 'Course basics' },
    { key: 'rates', label: 'Rates and tee times' },
    { key: 'cancel', label: 'Cancellations and no-shows' },
    { key: 'look', label: 'Logo and photos' },
    { key: 'extras', label: 'Memberships and events' },
  ] },
  { n: 3, key: 'paid', label: 'Get paid', pages: [], needsCounters: false },
  { n: 4, key: 'counters', label: 'Your counters', needsCounters: true, pages: [
    { key: 'counters', label: 'Your counters' },
    { key: 'tabs', label: 'What each counter shows' },
  ] },
  { n: 5, key: 'pins', label: 'Managers and counter PINs', pages: [{ key: 'pins', label: 'Managers and counter PINs' }], needsCounters: true },
  { n: 6, key: 'devices', label: 'Set up your devices', pages: [{ key: 'devices', label: 'Set up your devices' }], needsCounters: true },
  { n: 7, key: 'live', label: 'Go live', pages: [], needsCounters: false },
];

export const SETUP_V2_TOTAL = SETUP_V2_STEPS.length;

export type StepStatus = {
  n: number;
  key: StepKey;
  label: string;
  state: StepState;
  /** Each page of the step with whether it is done (empty for a step that is one fact: agreements, Stripe, live). */
  pages: { key: PageKey; label: string; done: boolean }[];
};

/** One row of Go live's "Before golfers can book". `step` is where its Fix goes. */
export type GoLiveCheck = { key: GoLiveRowKey; label: string; step: StepKey; ready: boolean; line: GoLiveLine;
  /** What an 'Answered' or optional counter row means, or why the reader row is waiting, shown under its label. */
  note?: string };

export type SetupProgress = {
  steps: StepStatus[];
  /** Steps done, of SETUP_V2_TOTAL (7). A 'later' step is not done. */
  done: number;
  total: number;
  /** The first step the owner can do now ('todo'); else the first 'waiting' one; null when nothing is left to do. */
  next: { n: number; key: StepKey; label: string } | null;
  /** Go live's checklist, in the mockup's order. */
  goLive: GoLiveCheck[];
  /** True when no Blocking row is unready and the course is not live yet: the owner's Go live may be pressed. */
  canGoLive: boolean;
  /** Counter mode is on (the snapshot's countersBuilt): steps 4-6 then mean real counters, PINs and tablets. */
  countersBuilt?: boolean;
};

const isDone = (v: Date | string | null | undefined) => v != null && v !== '';

/** Whether one page of the setup is done. */
export function setupV2PageDone(setup: SetupFields | null, page: PageKey): boolean {
  return !!setup && isDone(setup[`${page}DoneAt`]);
}

/** The Go live checklist: label, whether it is ready, and whether an unready row blocks. */
function goLiveRows(s: SetupSnapshot): GoLiveCheck[] {
  const pd = (p: PageKey) => setupV2PageDone(s.setup, p);
  // Before counter mode a counter row is only ever answered: nothing it names (a PIN, a paired device) exists yet.
  const counter = (answered: boolean) => (s.countersBuilt ? { ready: answered, blocks: true } : { ready: false, blocks: false, answered });
  const readerWhy = !s.reader || s.reader.ready ? undefined : s.reader.order === 'waiting' ? READER_ROW_WAIT : s.reader.order === 'shipped' ? READER_ROW_OFFLINE : READER_ROW_ORDER;
  const rows: { key: GoLiveRowKey; label: string; step: StepKey; ready: boolean; blocks: boolean; answered?: boolean; why?: string }[] = [
    { key: 'agreements', label: 'Agreements signed', step: 'agreements', ready: s.agreementsSigned, blocks: true },
    { key: 'stripe', label: 'Stripe connected', step: 'paid', ready: s.stripeActive, blocks: true },
    // GO-LIVE-ADDRESS (Cam 2026-12-07, a test course was "Ready to go live" with no full address): the name and full
    // address block going live, read from the course itself, not only the page's stamp.
    { key: 'basics', label: 'Name and full address set', step: 'course', ready: s.nameAddressSet ?? pd('basics'), blocks: true },
    { key: 'rates', label: 'Rates and tee times set', step: 'course', ready: pd('rates'), blocks: true },
    { key: 'cancel', label: 'Cancellation policy set', step: 'course', ready: pd('cancel'), blocks: true },
    ...(s.reader ? [{ key: 'reader' as const, label: READER_ROW_LABEL, step: 'devices' as const, ready: s.reader.ready, blocks: true, why: readerWhy }] : []),
    { key: 'counters', label: 'Counters and PINs set', step: 'counters', ...counter(pd('counters') && pd('pins')) },
    { key: 'devices', label: 'Every counter’s device is ready', step: 'devices', ...counter(pd('devices')) },
    { key: 'logo', label: 'Logo added', step: 'course', ready: s.logoAdded ?? pd('look'), blocks: false },
    { key: 'ownerApp', label: 'Your own phone has the app', step: 'devices', ready: !!s.ownerAppInstalled, blocks: false },
  ];
  return rows.map(r => {
    const line: GoLiveLine = r.ready ? 'Ready' : r.blocks ? 'Blocking' : r.answered ? 'Answered' : 'Can wait';
    const note = r.why ?? (r.answered === undefined ? undefined : r.answered ? COUNTER_ROW_ANSWERED : COUNTER_ROW_OPTIONAL);
    return { key: r.key, label: r.label, step: r.step, ready: r.ready, line, ...(note ? { note } : {}) };
  });
}

export function setupV2Progress(s: SetupSnapshot): SetupProgress {
  const goLive = goLiveRows(s);
  const blocked = goLive.some(r => r.line === 'Blocking');
  const factDone: Partial<Record<StepKey, boolean>> = { agreements: s.agreementsSigned, paid: s.stripeActive, live: s.live };

  const steps: StepStatus[] = SETUP_V2_STEPS.map(d => {
    const pages = d.pages.map(p => ({ key: p.key, label: p.label, done: setupV2PageDone(s.setup, p.key) }));
    // READER-1: with a reader required, Set up your devices is done only with the reader online too.
    const readerOwed = d.key === 'devices' && !!s.reader && !s.reader.ready;
    const done = (d.key in factDone ? !!factDone[d.key] : pages.every(p => p.done)) && !readerOwed;
    let state: StepState;
    if (done) state = 'done';
    else if (readerOwed) state = s.reader!.order === 'waiting' ? 'waiting' : 'todo';
    else if (d.needsCounters && !s.countersBuilt) state = 'later';
    else if (d.key === 'paid' && s.stripeStarted) state = 'waiting';
    else if (d.key === 'live' && blocked) state = 'waiting';
    else state = 'todo';
    return { n: d.n, key: d.key, label: d.label, state, pages };
  });

  const pick = steps.find(x => x.state === 'todo') ?? steps.find(x => x.state === 'waiting') ?? null;
  return {
    steps,
    done: steps.filter(x => x.state === 'done').length,
    total: SETUP_V2_TOTAL,
    next: pick ? { n: pick.n, key: pick.key, label: pick.label } : null,
    goLive,
    canGoLive: !s.live && !blocked,
    countersBuilt: s.countersBuilt,
  };
}

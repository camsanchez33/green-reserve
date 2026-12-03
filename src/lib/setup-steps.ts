// Onboarding v2 (Build 2026-12-03, behind SETUP_V2_ON in lib/onboarding-switch): THE one step list for setting
// up a course. The owner's frame (/dashboard/setup), the admin course page's Setup tab, the /admin/onboarding
// index and the reminder email all read it, so the owner and admin never see two different lists. It replaces,
// once the switch is flipped, lib/course-setup (SETUP_STEPS), api/admin/onboarding/plan (STEPS), the course
// page's setupChecks (lib/admin-course-tabs) and the chase cron's own list.
//
// The seven steps and their pages are the approved spec's, word for word (lanes/build.md "Course onboarding and
// counter mode — APPROVED"; mockup lanes/dashboard/onboarding-mockup.html v9). Pure: no database, no server
// imports. The caller reads the facts (agreements signed, Stripe active, live) from where the product already
// keeps them and passes a plain snapshot; nothing here is ticked by hand except a page's doneAt.
//
// States: 'done'; 'todo' (the owner can do it now); 'waiting' (nothing for the owner to do on it yet: Stripe is
// checking their details, or Go live waits on a step that blocks it); 'later' (Your counters, Managers and counter
// PINs, Set up your devices while counter mode is not built — they never block going live).
//
// The Go live gate is today's, exactly: the agreements and Stripe block, NOTHING else does, with no override
// (the admin mark_live route's "exactly two absolutes"). Everything else not done "Can wait".

export type StepKey = 'agreements' | 'course' | 'paid' | 'counters' | 'pins' | 'devices' | 'live';
export type PageKey = 'basics' | 'rates' | 'cancel' | 'look' | 'extras' | 'counters' | 'tabs' | 'pins' | 'devices';
export type StepState = 'done' | 'waiting' | 'todo' | 'later';
export type GoLiveLine = 'Ready' | 'Blocking' | 'Can wait';

/** The CourseSetup fields this list reads (a Prisma CourseSetup row fits it). */
export type SetupFields = { [K in PageKey as `${K}DoneAt`]: Date | string | null } & {
  hasMemberships?: boolean | null;
  runsEvents?: boolean | null;
};

export type SetupSnapshot = {
  /** The course's CourseSetup row; null when it has none (a course from before onboarding v2). */
  setup: SetupFields | null;
  /** Every signable agreement signed (as today's go-live gate: hasAcceptedAgreement). */
  agreementsSigned: boolean;
  /** Stripe can take payments (as today's go-live gate: computeStripeGoLiveCheck). */
  stripeActive: boolean;
  /** Stripe started (an account exists) but not active yet: Get paid is waiting on Stripe, not on the owner. */
  stripeStarted?: boolean;
  /** The course is live (active and liveStatus 'live'). */
  live: boolean;
  /** Counter mode is built. Until it is, steps 4–6 are 'later' and never count against Go live. */
  countersBuilt: boolean;
};

export type SetupPage = { key: PageKey; label: string };
export type SetupStepDef = { n: number; key: StepKey; label: string; pages: SetupPage[]; blocksGoLive: boolean; needsCounters: boolean };

/** The seven owner steps, in order, with the pages each one walks through. */
export const SETUP_STEPS: readonly SetupStepDef[] = [
  { n: 1, key: 'agreements', label: 'Agreements', pages: [], blocksGoLive: true, needsCounters: false },
  { n: 2, key: 'course', label: 'Set up your course', blocksGoLive: false, needsCounters: false, pages: [
    { key: 'basics', label: 'Course basics' },
    { key: 'rates', label: 'Rates and tee times' },
    { key: 'cancel', label: 'Cancellations and no-shows' },
    { key: 'look', label: 'Logo and photos' },
    { key: 'extras', label: 'Memberships and events' },
  ] },
  { n: 3, key: 'paid', label: 'Get paid', pages: [], blocksGoLive: true, needsCounters: false },
  // The spec names this step's second page only by what it does ("which rail tabs each counter shows").
  { n: 4, key: 'counters', label: 'Your counters', blocksGoLive: false, needsCounters: true, pages: [
    { key: 'counters', label: 'Your counters' },
    { key: 'tabs', label: 'Tabs at each counter' },
  ] },
  { n: 5, key: 'pins', label: 'Managers and counter PINs', pages: [{ key: 'pins', label: 'Managers and counter PINs' }], blocksGoLive: false, needsCounters: true },
  { n: 6, key: 'devices', label: 'Set up your devices', pages: [{ key: 'devices', label: 'Set up your devices' }], blocksGoLive: false, needsCounters: true },
  { n: 7, key: 'live', label: 'Go live', pages: [], blocksGoLive: false, needsCounters: false },
] as const;

export const SETUP_TOTAL = SETUP_STEPS.length;

export type StepStatus = {
  n: number;
  key: StepKey;
  label: string;
  state: StepState;
  /** Each page of the step with whether it is done (empty for a step that is one fact: agreements, Stripe, live). */
  pages: { key: PageKey; label: string; done: boolean }[];
};

export type GoLiveCheck = { key: StepKey; label: string; line: GoLiveLine };

export type SetupProgress = {
  steps: StepStatus[];
  /** Steps done, of SETUP_TOTAL (7). A 'later' step is not done. */
  done: number;
  total: number;
  /** The first step the owner can do now ('todo'); else the first 'waiting' one; null when nothing is left to do. */
  next: { n: number; key: StepKey; label: string } | null;
  /** Go live's checklist: steps 1–6, each Ready / Blocking / Can wait. */
  goLive: GoLiveCheck[];
  /** True when nothing blocks and the course is not live yet: the owner's Go live button may be pressed. */
  canGoLive: boolean;
};

const isDone = (v: Date | string | null | undefined) => v != null && v !== '';

/** Whether one page of the setup is done. */
export function pageDone(setup: SetupFields | null, page: PageKey): boolean {
  return !!setup && isDone(setup[`${page}DoneAt`]);
}

export function setupProgress(s: SetupSnapshot): SetupProgress {
  const factDone: Partial<Record<StepKey, boolean>> = { agreements: s.agreementsSigned, paid: s.stripeActive, live: s.live };
  const blockersDone = SETUP_STEPS.every(d => !d.blocksGoLive || !!factDone[d.key]);

  const steps: StepStatus[] = SETUP_STEPS.map(d => {
    const pages = d.pages.map(p => ({ key: p.key, label: p.label, done: pageDone(s.setup, p.key) }));
    const done = d.key in factDone ? !!factDone[d.key] : pages.every(p => p.done);
    let state: StepState;
    if (done) state = 'done';
    else if (d.needsCounters && !s.countersBuilt) state = 'later';
    else if (d.key === 'paid' && s.stripeStarted) state = 'waiting';
    else if (d.key === 'live' && !blockersDone) state = 'waiting';
    else state = 'todo';
    return { n: d.n, key: d.key, label: d.label, state, pages };
  });

  const goLive: GoLiveCheck[] = SETUP_STEPS.filter(d => d.key !== 'live').map(d => {
    const st = steps.find(x => x.key === d.key)!;
    return { key: d.key, label: d.label, line: st.state === 'done' ? 'Ready' : d.blocksGoLive ? 'Blocking' : 'Can wait' };
  });

  const pick = steps.find(x => x.state === 'todo') ?? steps.find(x => x.state === 'waiting') ?? null;
  return {
    steps,
    done: steps.filter(x => x.state === 'done').length,
    total: SETUP_TOTAL,
    next: pick ? { n: pick.n, key: pick.key, label: pick.label } : null,
    goLive,
    canGoLive: !s.live && !goLive.some(l => l.line === 'Blocking'),
  };
}

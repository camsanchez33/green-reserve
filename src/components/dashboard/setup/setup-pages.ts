// Onboarding v2, PRs 4+5 (lanes/build.md "Onboarding v2 — build plan"; the approved mockup
// lanes/dashboard/onboarding-mockup.html is the spec): the setup frame's pages, in order. Pure and client-safe.
// Everything here comes from the one step list (src/lib/setup-steps SETUP_V2_STEPS): a step with pages walks them,
// a step that is one fact (Agreements, Get paid, Go live) is one page of its own. The page ids are the API's own
// (FIX_PAGE in lib/setup-owner, the stripe return's ?step=paid), so a Fix link or Stripe's return lands on its page.
import { SETUP_V2_STEPS, type GoLiveLine, type PageKey, type StepKey } from '@/lib/setup-steps';
import type { CountersAnswers, SetupDevice } from '@/lib/setup-counters';
import type { ReaderStepView } from '@/lib/reader-catalog';

export type FramePageId = PageKey | 'agreements' | 'paid' | 'live' | 'reader';
export type FramePage = { id: FramePageId; label: string; step: StepKey; stepIndex: number };

const ONE_FACT: Partial<Record<StepKey, FramePageId>> = { agreements: 'agreements', paid: 'paid', live: 'live' };

/** Every page of the frame, in the order Continue walks them. */
export const FRAME_PAGES: readonly FramePage[] = SETUP_V2_STEPS.flatMap((s, i) =>
  s.pages.length
    ? s.pages.map(p => ({ id: p.key as FramePageId, label: p.label, step: s.key, stepIndex: i }))
    : [{ id: ONE_FACT[s.key] as FramePageId, label: s.label, step: s.key, stepIndex: i }]);

/**
 * READER-1 (Cam 2026-12-07): "Your card reader", the last page of Set up your devices and so the last page before
 * Go live. It is not one of the step list's pages: it exists only while the server says so (the setup API's
 * `reader` is not null, READER_LEND_ON), so the frame asks for its pages with framePages(). Why a page inside
 * step 6 and not an eighth step: the reader is a device, the approved seven steps and "x of 7" stay as they are
 * everywhere they are shown (the rail, admin's tracker, the reminder emails), and it still comes right before Go live.
 */
export const READER_PAGE: FramePage = (() => {
  const at = FRAME_PAGES.findIndex(p => p.id === 'devices');
  return { id: 'reader' as const, label: 'Your card reader', step: FRAME_PAGES[at].step, stepIndex: FRAME_PAGES[at].stepIndex };
})();
const PAGES_WITH_READER: readonly FramePage[] = FRAME_PAGES.flatMap(p => (p.id === 'devices' ? [p, READER_PAGE] : [p]));
/** The frame's pages for this course: with "Your card reader" when the setup API returned one. */
export const framePages = (withReader: boolean): readonly FramePage[] => (withReader ? PAGES_WITH_READER : FRAME_PAGES);

/** The rail's seven step names, from the one list. */
export const STEP_LABELS: readonly string[] = SETUP_V2_STEPS.map(s => s.label);

/** Step 2's pages: each renders a real dashboard component in its setup mode. */
export const COURSE_PAGES = ['basics', 'rates', 'cancel', 'look', 'extras'] as const;
export type CoursePageId = typeof COURSE_PAGES[number];
export const isCoursePage = (id: string): id is CoursePageId => (COURSE_PAGES as readonly string[]).includes(id);

type Pages = readonly FramePage[];
export const isFramePage = (v: unknown, pages: Pages = FRAME_PAGES): v is FramePageId => typeof v === 'string' && pages.some(p => p.id === v);
export const pageOf = (id: FramePageId): FramePage => PAGES_WITH_READER.find(p => p.id === id)!;
export const pageIndex = (id: FramePageId, pages: Pages = FRAME_PAGES) => pages.findIndex(p => p.id === id);
export const nextPage = (id: FramePageId, pages: Pages = FRAME_PAGES): FramePageId | null => pages[pageIndex(id, pages) + 1]?.id ?? null;
export const prevPage = (id: FramePageId, pages: Pages = FRAME_PAGES): FramePageId | null => pages[pageIndex(id, pages) - 1]?.id ?? null;

/** What the frame reads from GET /api/operator/setup (lib/setup-owner OwnerSetupView), as far as it needs. */
export type FrameView = {
  live: boolean;
  progress: {
    steps: { key: StepKey; state: 'done' | 'waiting' | 'todo' | 'later'; pages: { key: PageKey; done: boolean }[] }[];
    done: number; total: number;
    next: { key: StepKey } | null;
    goLive: { key: string; label: string; ready: boolean; line: GoLiveLine; note?: string }[];
    canGoLive: boolean;
    /** COUNTER-MODE part 4c: counter mode is on (steps 4-6 read real counters, PINs and tablets). */
    countersBuilt?: boolean;
  };
  pages: Partial<Record<PageKey, boolean>>;
  hasMemberships: boolean | null;
  runsEvents: boolean | null;
  /** Steps 4-6 as answered (SETUP-COUNTERS-FORMS, lib/setup-counters): null / false / [] until they are. */
  counters: CountersAnswers | null;
  pinsJustMe: boolean;
  devices: SetupDevice[];
  /** READER-1: the "Your card reader" page; null or absent while READER_LEND_ON is off (then there is no such page). */
  reader?: ReaderStepView | null;
  /** #778: with counter mode on, what is still missing for counters, PINs and tablets; null or absent with it off. */
  counterGaps?: { counters: number; noTabs: number; noPin: number; noTablet: number } | null;
  fix: Record<string, string>;
  canPressGoLive: boolean;
  /** The owner pressed We're ready to go live and admin has not set the course live yet. */
  waitingForApproval: boolean;
};

/** This course's pages: with "Your card reader" when the setup API returned one. */
export const pagesFor = (v: Pick<FrameView, 'reader'>): Pages => framePages(!!v.reader);

export const stepState = (v: FrameView, step: StepKey) => v.progress.steps.find(s => s.key === step)?.state ?? 'todo';

/** The pages of steps 4-6 (counters, PINs, tablets): never required to move on through setup. */
export const isCounterPage = (id: FramePageId): boolean => id === 'counters' || id === 'tabs' || id === 'pins' || id === 'devices';

/** Whether one page is done: a page of a step by its own doneAt, a one-fact page by its step. */
export function pageDone(v: FrameView, id: FramePageId): boolean {
  const p = pageOf(id);
  if (p.id === 'agreements' || p.id === 'paid' || p.id === 'live') return stepState(v, p.step) === 'done';
  // Asked for (READER-LEND: lent free, nothing paid), or a reader is already connected.
  if (p.id === 'reader') return !!v.reader?.passed;
  return !!v.pages[p.id as PageKey];
}

/**
 * SETUP-ORDER (Cam 2026-12-07: "if someone didnt fill something out they shouldnt be able to move forward"): the
 * pages go in order. A page is passed when it is done, with these exceptions, which follow the step list's own
 * states (lib/setup-steps): a step that comes with counter mode ('later') never holds anything up; Get paid is
 * mandatory but passed once the owner has connected Stripe and sent their details (done, or 'waiting' while Stripe
 * reviews them, read from Stripe by the setup API as before; charges enabled stays a Go live check only); Go live is
 * the last page. `passFor` lets a login move past a page it may not finish itself (a manager on Cancellations, or
 * on Rates without schedule.edit, or on Get paid, which is the owner's), as the frame already let them.
 *
 * READER-1: "Your card reader" is passed once the reader is asked for (or one is connected), and always while no reader
 * is required. So an owner whose reader is on its way goes on to Go live, where the row says why they wait: a
 * waiting step 6 never traps them. And while the reader is what keeps step 6 from being 'later', the devices page
 * itself stays as optional as it was (it still comes with counter mode).
 */
export function pagePassed(v: FrameView, id: FramePageId, passFor: (id: FramePageId) => boolean = () => false): boolean {
  const p = pageOf(id);
  const st = stepState(v, p.step);
  if (id === 'reader') return passFor(id) || !v.reader?.required || v.reader.passed;
  if (p.step === READER_PAGE.step && v.reader?.required && !v.reader.ready) return true;
  // Beast 2026-12-17 (#778): "the set up should continue and then they can set up the devices later or if we come in
  // person". Steps 4-6 never hold Continue, with counter mode on or off; counters, PINs and tablets are done whenever they are ready (still needed to go live).
  if (isCounterPage(id)) return true;
  if (st === 'later' || id === 'live' || passFor(id)) return true;
  if (id === 'paid') return st === 'done' || st === 'waiting';
  return pageDone(v, id);
}

/** The first page not passed, in order (Go live when every page before it is passed). */
export function firstOpenPage(v: FrameView, passFor?: (id: FramePageId) => boolean): FramePageId {
  return pagesFor(v).find(p => !pagePassed(v, p.id, passFor))?.id ?? 'live';
}

/** A page can be opened when every page before it is passed: pages already passed stay open to go back and edit. */
export function pageOpen(v: FrameView, id: FramePageId, passFor?: (id: FramePageId) => boolean): boolean {
  const pages = pagesFor(v);
  return pageIndex(id, pages) <= pageIndex(firstOpenPage(v, passFor), pages);
}

/** Why Continue can't move on from a page (it is not passed yet), in the owner's words, or null. */
export function lockReason(v: FrameView, id: FramePageId, passFor?: (id: FramePageId) => boolean): string | null {
  if (pagePassed(v, id, passFor)) return null;
  if (id === 'agreements') return 'Sign the agreements first.';
  if (id === 'paid') return 'Connect with Stripe and send your details first.';
  if (id === 'reader') return 'Ask for your card reader first, or connect one you already have.';
  return 'Finish this page first.';
}

/** Where the frame opens: the ?step= page when it names one that is open, else the first page not passed. A link to a
 *  page further on lands on the first page not passed. */
export function startPage(v: FrameView, asked: string | null, passFor?: (id: FramePageId) => boolean): FramePageId {
  if (isFramePage(asked, pagesFor(v)) && pageOpen(v, asked, passFor)) return asked;
  return firstOpenPage(v, passFor);
}

/** What Continue sends for a page: step 2's first four pages stamp page_done; the switches page sends its answers
 *  (the server stamps it); every other page saves through its own component (steps 4-6 save each answer as it is
 *  given, and Continue always moves on: they are optional until counter mode), or is a fact the server reads. */
export function continueAction(id: FramePageId): 'page_done' | 'extras' | null {
  if (id === 'extras') return 'extras';
  return isCoursePage(id) ? 'page_done' : null;
}

/**
 * Continue on one page: the page's own save first (when it has one waiting), and only after it succeeds the setup
 * API's page_done. Returns the message to show at the button (the save's refusal, or the server's 409 that the data
 * is not there yet), or null when the frame may move on.
 */
export async function continuePage(id: FramePageId, deps: {
  save?: () => Promise<string | null>;
  markDone: (id: FramePageId) => Promise<string | null>;
}): Promise<string | null> {
  if (deps.save) {
    const e = await deps.save();
    if (e) return e;
  }
  return continueAction(id) ? deps.markDone(id) : null;
}

/** Only the owner presses We're ready to go live (Cam 2026-12-03: GreenReserve then sets the course live); a
 *  manager sees the checklist and no button, and nobody sees it once it was pressed or the course is live. */
export const showGoLiveButton = (isOwner: boolean, live: boolean, waiting = false) => isOwner && !live && !waiting;
export const READY_LABEL = 'We’re ready to go live';

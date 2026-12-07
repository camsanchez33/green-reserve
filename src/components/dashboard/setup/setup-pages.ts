// Onboarding v2, PRs 4+5 (lanes/build.md "Onboarding v2 — build plan"; the approved mockup
// lanes/dashboard/onboarding-mockup.html is the spec): the setup frame's pages, in order. Pure and client-safe.
// Everything here comes from the one step list (src/lib/setup-steps SETUP_V2_STEPS): a step with pages walks them,
// a step that is one fact (Agreements, Get paid, Go live) is one page of its own. The page ids are the API's own
// (FIX_PAGE in lib/setup-owner, the stripe return's ?step=paid), so a Fix link or Stripe's return lands on its page.
import { SETUP_V2_STEPS, type GoLiveLine, type PageKey, type StepKey } from '@/lib/setup-steps';
import type { CountersAnswers, SetupDevice } from '@/lib/setup-counters';

export type FramePageId = PageKey | 'agreements' | 'paid' | 'live';
export type FramePage = { id: FramePageId; label: string; step: StepKey; stepIndex: number };

const ONE_FACT: Partial<Record<StepKey, FramePageId>> = { agreements: 'agreements', paid: 'paid', live: 'live' };

/** Every page of the frame, in the order Continue walks them. */
export const FRAME_PAGES: readonly FramePage[] = SETUP_V2_STEPS.flatMap((s, i) =>
  s.pages.length
    ? s.pages.map(p => ({ id: p.key as FramePageId, label: p.label, step: s.key, stepIndex: i }))
    : [{ id: ONE_FACT[s.key] as FramePageId, label: s.label, step: s.key, stepIndex: i }]);

/** The rail's seven step names, from the one list. */
export const STEP_LABELS: readonly string[] = SETUP_V2_STEPS.map(s => s.label);

/** Step 2's pages: each renders a real dashboard component in its setup mode. */
export const COURSE_PAGES = ['basics', 'rates', 'cancel', 'look', 'extras'] as const;
export type CoursePageId = typeof COURSE_PAGES[number];
export const isCoursePage = (id: string): id is CoursePageId => (COURSE_PAGES as readonly string[]).includes(id);

export const isFramePage = (v: unknown): v is FramePageId => typeof v === 'string' && FRAME_PAGES.some(p => p.id === v);
export const pageOf = (id: FramePageId): FramePage => FRAME_PAGES.find(p => p.id === id)!;
export const pageIndex = (id: FramePageId) => FRAME_PAGES.findIndex(p => p.id === id);
export const nextPage = (id: FramePageId): FramePageId | null => FRAME_PAGES[pageIndex(id) + 1]?.id ?? null;
export const prevPage = (id: FramePageId): FramePageId | null => FRAME_PAGES[pageIndex(id) - 1]?.id ?? null;

/** What the frame reads from GET /api/operator/setup (lib/setup-owner OwnerSetupView), as far as it needs. */
export type FrameView = {
  live: boolean;
  progress: {
    steps: { key: StepKey; state: 'done' | 'waiting' | 'todo' | 'later'; pages: { key: PageKey; done: boolean }[] }[];
    done: number; total: number;
    next: { key: StepKey } | null;
    goLive: { key: string; label: string; ready: boolean; line: GoLiveLine; note?: string }[];
    canGoLive: boolean;
  };
  pages: Partial<Record<PageKey, boolean>>;
  hasMemberships: boolean | null;
  runsEvents: boolean | null;
  /** Steps 4-6 as answered (SETUP-COUNTERS-FORMS, lib/setup-counters): null / false / [] until they are. */
  counters: CountersAnswers | null;
  pinsJustMe: boolean;
  devices: SetupDevice[];
  fix: Record<string, string>;
  canPressGoLive: boolean;
  /** The owner pressed We're ready to go live and admin has not set the course live yet. */
  waitingForApproval: boolean;
};

export const stepState = (v: FrameView, step: StepKey) => v.progress.steps.find(s => s.key === step)?.state ?? 'todo';

/** Whether one page is done: a page of a step by its own doneAt, a one-fact page by its step. */
export function pageDone(v: FrameView, id: FramePageId): boolean {
  const p = pageOf(id);
  if (p.id === 'agreements' || p.id === 'paid' || p.id === 'live') return stepState(v, p.step) === 'done';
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
 */
export function pagePassed(v: FrameView, id: FramePageId, passFor: (id: FramePageId) => boolean = () => false): boolean {
  const p = pageOf(id);
  const st = stepState(v, p.step);
  if (st === 'later' || id === 'live' || passFor(id)) return true;
  if (id === 'paid') return st === 'done' || st === 'waiting';
  return pageDone(v, id);
}

/** The first page not passed, in order (Go live when every page before it is passed). */
export function firstOpenPage(v: FrameView, passFor?: (id: FramePageId) => boolean): FramePageId {
  return FRAME_PAGES.find(p => !pagePassed(v, p.id, passFor))?.id ?? 'live';
}

/** A page can be opened when every page before it is passed: pages already passed stay open to go back and edit. */
export function pageOpen(v: FrameView, id: FramePageId, passFor?: (id: FramePageId) => boolean): boolean {
  return pageIndex(id) <= pageIndex(firstOpenPage(v, passFor));
}

/** Why Continue can't move on from a page (it is not passed yet), in the owner's words, or null. */
export function lockReason(v: FrameView, id: FramePageId, passFor?: (id: FramePageId) => boolean): string | null {
  if (pagePassed(v, id, passFor)) return null;
  if (id === 'agreements') return 'Sign the agreements first.';
  if (id === 'paid') return 'Connect with Stripe and send your details first.';
  return 'Finish this page first.';
}

/** Where the frame opens: the ?step= page when it names one that is open, else the first page not passed. A link to a
 *  page further on lands on the first page not passed. */
export function startPage(v: FrameView, asked: string | null, passFor?: (id: FramePageId) => boolean): FramePageId {
  if (isFramePage(asked) && pageOpen(v, asked, passFor)) return asked;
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

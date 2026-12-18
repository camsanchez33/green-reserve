'use client';
// Onboarding v2, PRs 4+5 (lanes/build.md "Onboarding v2 — build plan" and "Course onboarding and counter mode —
// APPROVED"; the approved mockup lanes/dashboard/onboarding-mockup.html is the spec, both looks): the owner's setup
// frame at /dashboard/setup. One frame, the seven steps where the rail's tabs are, "x of 7 done", Back as an arrow,
// Continue, and every page saving as it goes. All of it reads and writes /api/operator/setup (lib/setup-owner):
// 404 there (SETUP_V2_ON off, or no CourseSetup row) sends the login to /dashboard, so the frame is unreachable until
// the API says so. The login redirect into this frame is PR 7's switch-over, not wired here.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import SignAgreements from '@/components/dashboard/SignAgreements';
import { ContractPlanNotice } from '@/components/dashboard/ContractPlanNotice';
import { Toaster } from '@/components/dashboard/Toast';
import { LoadError } from '@/components/dashboard/LoadError';
import { SettingsAreaSkeleton } from '@/components/dashboard/PageSkeletons';
import { SaveButton, useSaveFeedback } from '@/components/ui/SaveButton';
import { dfetch } from '@/lib/dashboard-fetch';
import { useDashboardAccess } from '@/lib/use-dashboard-access';
import { saveSettings, PRIMARY, LINK, type Course, type Ctx } from '@/components/dashboard/settings/ui';
import { SETUP_V2_STEPS } from '@/lib/setup-steps';
import { CoursePage } from './CoursePages';
import { PaidPage, GoLivePage } from './OtherPages';
import { CounterPage } from './CounterPages';
import { ReaderPage } from './ReaderPage';
import { GateProvider, makeGate } from './SetupRows';
import { SetupBand, SetupRail, SetupStrip, StepList, type RailStep } from './SetupRail';
import {
  framePages, continuePage, firstOpenPage, isCoursePage, lockReason, nextPage, pageDone, pageIndex, pageOf, pageOpen, prevPage, showGoLiveButton, startPage, stepState, READY_LABEL,
  type FrameView, type FramePageId,
} from './setup-pages';

/** The course's settings didn't load: say so, with Try again, never a skeleton that stays. */
function FormError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="max-w-[780px] flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[10px] border border-line text-[13.5px] text-bad">
      <span>{message}</span>
      <button type="button" onClick={onRetry} className={LINK + ' min-h-[44px]'}>Try again</button>
    </div>
  );
}

const ArrowLeft = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7" /><path d="M19 12H5" /></svg>;

export default function SetupFrame() {
  const router = useRouter();
  const params = useSearchParams();
  const access = useDashboardAccess();
  const owner = access.loaded && !access.isStaff;

  const [view, setView] = useState<FrameView | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [form, setForm] = useState<Course>({});
  const [formLoaded, setFormLoaded] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [extrasBusy, setExtrasBusy] = useState(false);
  const [page, setPage] = useState<FramePageId | null>(null);
  const [mopen, setMopen] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [schedDirty, setSchedDirty] = useState(false);
  const [extras, setExtras] = useState({ mem: false, ev: false });
  const fb = useSaveFeedback();
  /** Steps 4-6: the open page's unsaved form, saved by Continue before it moves on (null when nothing is typed). */
  const pageSave = useRef<(() => Promise<string | null>) | null>(null);
  /** Basics and Cancellations save each answer as it is left: Continue waits for those saves and stops on a failed one. */
  const gate = useRef(makeGate());
  const pageRef = useRef<FramePageId | null>(null);
  pageRef.current = page;
  // READER-1: "Your card reader" is a page only while the setup API returns one (READER_LEND_ON).
  const pages = framePages(!!view?.reader);
  // The newest view, for Continue's order check right after its own page_done answered.
  const viewRef = useRef<FrameView | null>(null);
  viewRef.current = view;

  const load = useCallback(async () => {
    const r = await dfetch<FrameView>('/api/operator/setup');
    if (r.status === 404) { router.replace('/dashboard'); return null; }
    if (!r.ok) { setLoadErr(r.error); return null; }
    setLoadErr(''); setView(r.data); viewRef.current = r.data;
    return r.data;
  }, [router]);
  // Only the newest read of the course lands: a reply to an older request, or one sent before a save was merged in,
  // is dropped, so a slow read can't put back what a save just changed.
  const formSeq = useRef(0);
  const loadForm = useCallback(async () => {
    const seq = ++formSeq.current;
    const r = await dfetch<Course>('/api/operator/settings');
    if (seq !== formSeq.current) return;
    if (r.ok && r.data) { setForm(r.data); setFormLoaded(true); setFormErr(''); }
    else if (!r.ok) setFormErr(r.error);
  }, []);
  useEffect(() => {
    load().then(v => { if (v) setExtras({ mem: !!v.hasMemberships, ev: !!v.runsEvents }); });
    loadForm();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps


  /** page_done for step 2's pages (the switches page sends its answers); the server's refusal comes back as text. */
  const markDone = useCallback(async (id: FramePageId, answers = extras): Promise<string | null> => {
    const body = id === 'extras' ? { action: 'extras', hasMemberships: answers.mem, runsEvents: answers.ev } : { action: 'page_done', page: id };
    const r = await dfetch<FrameView>('/api/operator/setup', { method: 'POST', body: JSON.stringify(body) });
    if (!r.ok) return r.error;
    setView(r.data); viewRef.current = r.data;
    return null;
  }, [extras]);
  /** Steps 4-6 (SETUP-COUNTERS-FORMS): one answer sent to the setup API; the new view comes back, or its refusal. */
  const act = useCallback(async (body: Record<string, unknown>): Promise<string | null> => {
    const r = await dfetch<FrameView>('/api/operator/setup', { method: 'POST', body: JSON.stringify(body) });
    if (!r.ok) return r.error;
    // The ref too: Continue reads the order rule from it (lockReason) before the next render.
    setView(r.data); viewRef.current = r.data;
    return null;
  }, []);
  /** Whether this login's page_done would be refused by the route, so Continue moves on without stamping: the
   *  cancellation policy is the owner's (SP-A), and Rates also needs schedule.edit. A manager reads those pages. */
  const stampsPage = useCallback((id: FramePageId) => !(id === 'cancel' && !owner) && !(id === 'rates' && !access.can('schedule.edit')), [owner, access]);
  /** SETUP-ORDER: the pages this login may move past without finishing them (setup-pages pagePassed): the ones it
   *  can't stamp, and Get paid and Your card reader, which are the owner's alone. */
  const passFor = useCallback((id: FramePageId) => !stampsPage(id) || ((id === 'paid' || id === 'reader') && !owner), [stampsPage, owner]);
  // The first page opens once both the setup and who this login is have loaded (a page further on than the first
  // one not passed lands there instead: setup-pages startPage).
  useEffect(() => {
    if (!view || !(access.loaded || access.failed) || page) return;
    const first = startPage(view, params.get('step'), passFor);
    setPage(first);
    // A link to a page not reached yet shows where the owner really is.
    if (params.get('step') && params.get('step') !== first) router.replace(`/dashboard/setup?step=${first}`, { scroll: false });
  }, [view, access.loaded, access.failed]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = useCallback((want: FramePageId) => {
    // SETUP-ORDER: a page not reached yet is not opened; the first page not passed is.
    const v = viewRef.current;
    const id = v && !pageOpen(v, want, passFor) ? firstOpenPage(v, passFor) : want;
    gate.current.reset();
    setPage(id); setErr(''); setMopen(false); fb.reset();
    router.replace(`/dashboard/setup?step=${id}`, { scroll: false });
    window.scrollTo({ top: 0 });
    // Every page opens on the course as it is saved now, never on a copy another page has since changed.
    loadForm();
  }, [router, fb, loadForm, passFor]);
  /** After a page's own save succeeds: stamp it quietly (a 409 only means more is needed; Continue says so).
   *  Cancellations is stamped only by Continue: seeing describePolicy()'s wording and moving on is the acceptance. */
  const savedOn = useCallback(() => {
    const id = pageRef.current;
    if (id && isCoursePage(id) && id !== 'extras' && id !== 'cancel' && stampsPage(id)) markDone(id);
  }, [markDone, stampsPage]);

  const ctx: Ctx = {
    form,
    merge: p => { setForm(f => ({ ...f, ...p })); savedOn(); },
    // A save that went through clears Continue's last refusal (it may be the very thing just added, e.g. the address).
    save: async p => { const e = await saveSettings(p); if (!e) { setForm(f => ({ ...f, ...p })); loadForm(); setErr(''); savedOn(); } return e; },
    canEdit: access.can('settings.edit'), owner, accessLoaded: access.loaded, email: '', goArea: () => undefined,
  };

  async function cont() {
    if (!page || busy) return;
    setErr('');
    if (page === 'rates' && schedDirty && access.can('schedule.edit')) { setErr('Review and save your schedule first.'); fb.fail(); return; }
    if (page === 'live') {
      setBusy(true);
      const r = await dfetch<FrameView>('/api/operator/setup', { method: 'POST', body: JSON.stringify({ action: 'ready' }) });
      setBusy(false);
      if (!r.ok) { setErr(r.error); fb.fail(); load(); return; }
      setView(r.data); fb.ok(); window.scrollTo({ top: 0 });
      return;
    }
    setBusy(true);
    if ((page === 'basics' || page === 'cancel' || page === 'look') && !(await gate.current.settle())) { setBusy(false); setErr('Fix the highlighted answer first.'); fb.fail(); return; }
    // Continue on Cancellations is the owner's acceptance of describePolicy()'s wording; a manager reads it and moves
    // on (so does a manager without schedule.edit on Rates). Logo and photos' page_done always stamps.
    const e = await continuePage(page, { save: pageSave.current ?? undefined, markDone: id => (stampsPage(id) ? markDone(id) : Promise.resolve(null)) });
    setBusy(false);
    if (e) { setErr(e); fb.fail(); return; }
    const next = nextPage(page, pages);
    // SETUP-ORDER: Continue moves on only once this page is passed (Agreements signed, Stripe details sent, a page
    // saved and stamped); the server's own refusal, when it had one, was shown above.
    const locked = viewRef.current ? lockReason(viewRef.current, page, passFor) : null;
    if (locked) { setErr(locked); fb.fail(); return; }
    fb.ok();
    if (next && await fb.pause()) go(next);
  }

  // One answer at a time: a second tap waits for the first POST, so an older answer can't land last.
  const onExtras = async (mem: boolean, ev: boolean) => {
    if (extrasBusy) return;
    const was = extras;
    setExtras({ mem, ev }); setErr(''); setExtrasBusy(true);
    const e = await markDone('extras', { mem, ev });
    setExtrasBusy(false);
    if (e) { setErr(e); setExtras(was); }
  };

  const name = String(form.name ?? '');
  const band = <SetupBand name={name} logoUrl={typeof form.logoUrl === 'string' && form.logoUrl ? form.logoUrl : undefined} colour={typeof form.brandColor === 'string' ? form.brandColor : undefined} />;

  if (!view || !page) return (
    <div className="flex flex-col min-h-screen">
      {band}
      <SetupRail total={SETUP_V2_STEPS.length} />
      <main className="px-4 md:px-6 py-7">{loadErr ? <LoadError message={loadErr} onRetry={load} /> : <SettingsAreaSkeleton />}</main>
    </div>
  );

  const cur = pageOf(page);
  const steps: RailStep[] = SETUP_V2_STEPS.map(s => {
    const inStep = pages.filter(p => p.step === s.key);
    return {
      state: stepState(view, s.key),
      pagesDone: Object.fromEntries(inStep.map(p => [p.id, pageDone(view, p.id)])),
      // SETUP-ORDER: a step or page not reached yet shows, muted, and doesn't open.
      pagesOpen: Object.fromEntries(inStep.map(p => [p.id, pageOpen(view, p.id, passFor)])),
      open: inStep.some(p => pageOpen(view, p.id, passFor)),
    };
  });
  const onGo = (i: number, id?: FramePageId) => {
    if (id) return go(id);
    const inStep = pages.filter(p => p.stepIndex === i);
    go((inStep.find(p => !pageDone(view, p.id) && pageOpen(view, p.id, passFor)) ?? inStep[0]).id);
  };
  const isLive = page === 'live';
  const title = isLive && view.live ? `${name} is live` : cur.label;
  // Agreements has its own Sign and continue (SignAgreements); We're ready to go live is the owner's alone, once,
  // and GreenReserve then sets the course live (Cam 2026-12-03).
  const showButton = page !== 'agreements' && (!isLive || showGoLiveButton(owner, view.live, view.waitingForApproval));
  // The server's answer: the owner, nothing Blocking, the course's first go-live, not pressed yet.
  const disabled = isLive && !view.canPressGoLive;

  let body: React.ReactNode;
  if (page === 'agreements') body = <div className="max-w-[860px]"><ContractPlanNotice /><SignAgreements onSigned={async () => { await load(); go(nextPage('agreements')!); }} /></div>;
  else if (isCoursePage(page)) body = page === 'rates' || page === 'extras' || formLoaded
    ? <CoursePage page={page} ctx={ctx} extras={{ ...extras, onChange: onExtras, busy: extrasBusy }} onSaved={savedOn} onScheduleDirty={setSchedDirty} />
    : formErr ? <FormError message={formErr} onRetry={loadForm} /> : <SettingsAreaSkeleton />;
  else if (page === 'paid') body = <PaidPage connected={stepState(view, 'paid') === 'done'} reviewing={stepState(view, 'paid') === 'waiting'} owner={owner} stripeParam={params.get('stripe')} />;
  else if (page === 'live') body = <GoLivePage view={view} slug={String(form.slug ?? '')} onFix={go} />;
  else if (page === 'reader') body = view.reader
    ? <ReaderPage reader={view.reader} owner={owner} accessLoaded={access.loaded} reload={load} onGo={go} />
    : null;
  else body = <CounterPage page={page} view={view} act={act} owner={owner} accessLoaded={access.loaded} onGo={go} saveRef={pageSave} onChanged={load} />;

  return (
    <div className="flex flex-col min-h-screen">
      <Toaster />
      {band}
      <SetupRail done={view.progress.done} total={view.progress.total} steps={steps} current={page} onGo={onGo} pages={pages} />
      <SetupStrip open={mopen} onToggle={() => setMopen(o => !o)}
        label={<><b className="font-semibold">Step {cur.stepIndex + 1} of {view.progress.total}</b> · {view.progress.done} done</>}>
        <StepList steps={steps} current={page} onGo={onGo} pages={pages} />
      </SetupStrip>
      <main className="flex-1 flex flex-col gap-4 px-4 md:px-6 pt-5 md:pt-7 min-w-0">
        <h1 className="font-serif text-[30px] md:text-[34px] font-semibold leading-none text-ink">{title}</h1>
        {/* Who this login is decides Go live and which pages it stamps: if that didn't load, say so rather than hide. */}
        {access.failed && <FormError message="Your login’s access didn’t load." onRetry={() => window.location.reload()} />}
        <div className="flex-1 flex flex-col gap-3.5 w-full max-w-[980px] min-w-0"><GateProvider value={gate.current}>{body}</GateProvider></div>
        <footer className="sticky bottom-0 z-[12] -mx-4 md:-mx-6 mt-2.5 px-4 md:px-6 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] bg-page border-t border-line flex items-center gap-3.5">
          {pageIndex(page, pages) > 0 && (
            <button type="button" onClick={() => go(prevPage(page, pages)!)} aria-label="Back"
              className="w-11 h-11 shrink-0 grid place-items-center rounded-[10px] border border-line-strong text-ink hover:bg-[var(--op-field)]"><ArrowLeft /></button>
          )}
          {err ? <p role="alert" className="flex-1 text-[13px] text-bad">{err}</p> : <span className="flex-1 text-[12.5px] text-ink-muted">Your progress is saved as you go.</span>}
          {showButton && (
            <SaveButton holdWhileSaved type="button" onClick={cont} busy={busy} state={fb.state} disabled={disabled}
              className={PRIMARY + ' min-w-[120px] md:min-w-[150px] min-h-[44px] !text-[14px] px-[18px]'}>{isLive ? READY_LABEL : 'Continue'}</SaveButton>
          )}
        </footer>
      </main>
    </div>
  );
}

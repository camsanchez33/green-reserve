'use client';
// SETUP-COUNTERS-FORMS (Cam 2026-12-07: "why does it just say can wait what if they want to fill it out and should
// also be more structured. this goes for managers and pins and set up your devices too"): steps 4-6 of the setup
// frame as real pages the owner can answer now and change later, before counter mode is built.
//   Your counters            what they run and how many registers, cash and card or card only, the cash left in each
//                            register overnight, how the rest leaves at close (POST /api/operator/setup counters).
//   What each counter shows  read from those answers; set for real when counter mode turns on.
//   Managers and counter PINs  the owner adds people with Team's own role and invite popups (never a copy), or says
//                            Just me for now. PINs are GreenReserve's to hand out with counter mode (COUNTER-PINS).
//   Set up your devices      #802: "What is this device?" on the device itself (install, then pair and its PIN), and
//                            the course's real devices, read again while the page is open (./DevicesPage).
// No row just says it can wait: each says Answered or Not answered, or gives the one-line reason it has to wait.
import { CountersPage, TabsPage } from './CountersPage';
import { PinsPage } from './PinsPage';
import { DevicesPage } from './DevicesPage';
import { LABEL, ROW, Sheet, type SaveRef, type SetupAct } from './CounterParts';
import { StateWord } from './OtherPages';
import { CountersCard } from '@/components/dashboard/team/CountersCard';
import { COUNTER_STEP_NOTE, COUNTER_STEP_NOTE_FIRST, COUNTER_STEP_NOTE_STAFF, counterGapRows, counterStepDone, type CounterPageKey } from '@/lib/setup-counters';
import type { FrameView, FramePageId } from './setup-pages';

/** Steps 4-6, by page. COUNTER-MODE part 4c: with counter mode on these steps are done only by real counters, PINs and
 *  tablets (lib/course-golive counterSetupPages), made right here in setup (#778); each page says what is left first. */
export function CounterPage({ page, view, act, owner, accessLoaded, onGo, saveRef, onChanged }: { page: FramePageId; view: FrameView; act: SetupAct; owner: boolean; accessLoaded: boolean; onGo: (id: FramePageId) => void; saveRef: SaveRef; onChanged?: () => void }) {
  const body = page === 'counters' ? <CountersPage view={view} act={act} saveRef={saveRef} owner={owner} />
    : page === 'tabs' ? <TabsPage view={view} onGo={onGo} owner={owner} />
    : page === 'pins' ? <PinsPage view={view} act={act} owner={owner} accessLoaded={accessLoaded} />
    : <DevicesPage view={view} owner={owner} accessLoaded={accessLoaded} onChanged={onChanged} />;
  if (!view.progress.countersBuilt) return body;
  // Beast 2026-12-17 (#778): "make it so it asks the counters pins and tablets section but if they dont have access at
  // the moment ... it can set up later", and "that has to be in the onbaording screen and process that should not bring
  // you to the dashboard page". So the owner makes PINs and pairs tablets right here, with Team's own counters card
  // (never a copy, and no link out of setup); Continue always moves on, so anything left waits for later.
  const key = page as CounterPageKey;
  const made = (view.counterGaps?.counters ?? 0) > 0;
  const card = accessLoaded && owner && (key === 'pins' || key === 'devices' || made);
  return (
    <>
      <CounterStatus page={key} view={view} owner={owner} accessLoaded={accessLoaded} />
      {/* #802: on Set up your devices the device is set up from "What is this device?" below, so the card's own
          "Make this a counter tablet" (the same flow) is left off there. */}
      {card && <div className="mb-4 max-w-[720px]"><CountersCard onChange={onChanged} pairLinks={key !== 'devices'} /></div>}
      {body}
    </>
  );
}

/** #778: with counter mode on, what is still missing for counters, row by row. The doing happens in the card below it
 *  (the owner's), inside setup. Beast 2026-12-17 (decision card): counters, PINs and tablets stay required to go live;
 *  setup just doesn't stop on them. */
function CounterStatus({ page, view, owner, accessLoaded }: { page: CounterPageKey; view: FrameView; owner: boolean; accessLoaded: boolean }) {
  const g = view.counterGaps;
  const rows = g ? counterGapRows(g) : [];
  // This page's own part decides its status (step 4 counters and tabs, 5 PINs, 6 tablets); the rest is shown for the way ahead.
  const allDone = !!g && counterStepDone(g, page);
  return (
    <div className="mb-4">
      <Sheet title="Your counters so far" status={rows.length ? <StateWord tone={allDone ? 'ok' : 'neutral'}>{allDone ? 'Done' : 'Needed to go live'}</StateWord> : undefined} note={!owner ? COUNTER_STEP_NOTE_STAFF : (page === 'counters' || page === 'tabs') && !(g && g.counters > 0) ? COUNTER_STEP_NOTE_FIRST : COUNTER_STEP_NOTE[page]}>
        {rows.map(r => (
          <div key={r.label} className={ROW}>
            <span className={LABEL}>{r.label}</span>
            <span className={'text-[13px] sm:text-right ' + (r.done ? 'text-ink' : 'text-ink-soft')}>{r.line}</span>
          </div>
        ))}
              </Sheet>
    </div>
  );
}

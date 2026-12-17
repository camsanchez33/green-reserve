'use client';
// SETUP-COUNTERS-FORMS (Cam 2026-12-07: "why does it just say can wait what if they want to fill it out and should
// also be more structured. this goes for managers and pins and set up your devices too"): steps 4-6 of the setup
// frame as real pages the owner can answer now and change later, before counter mode is built.
//   Your counters            what they run and how many registers, cash and card or card only, the cash left in each
//                            register overnight, how the rest leaves at close (POST /api/operator/setup counters).
//   What each counter shows  read from those answers; set for real when counter mode turns on.
//   Managers and counter PINs  the owner adds people with Team's own role and invite popups (never a copy), or says
//                            Just me for now. PINs are GreenReserve's to hand out with counter mode (COUNTER-PINS).
//   Set up your devices      the devices they'll use, today's install steps (PWA-INSTALL), Done on this device.
// No row just says it can wait: each says Answered or Not answered, or gives the one-line reason it has to wait.
import Link from 'next/link';
import { CountersPage, TabsPage } from './CountersPage';
import { PinsPage } from './PinsPage';
import { DevicesPage } from './DevicesPage';
import { LABEL, ROW, Sheet, type SaveRef, type SetupAct } from './CounterParts';
import { StateWord } from './OtherPages';
import { CountersCard } from '@/components/dashboard/team/CountersCard';
import { PRIMARY } from '@/components/dashboard/settings/ui';
import { COUNTERS_ON, COUNTER_STEP_NOTE, counterGapRows, counterStepDone, type CounterPageKey } from '@/lib/setup-counters';
import type { FrameView, FramePageId } from './setup-pages';

/** Steps 4-6, by page. COUNTER-MODE part 4c: with counter mode on these steps are done only by real counters, PINs and
 *  tablets (lib/course-golive counterSetupPages), which are made on Team → Counters; each page says so first. */
export function CounterPage({ page, view, act, owner, accessLoaded, onGo, saveRef, onChanged }: { page: FramePageId; view: FrameView; act: SetupAct; owner: boolean; accessLoaded: boolean; onGo: (id: FramePageId) => void; saveRef: SaveRef; onChanged?: () => void }) {
  const body = page === 'counters' ? <CountersPage view={view} act={act} saveRef={saveRef} owner={owner} />
    : page === 'tabs' ? <TabsPage view={view} onGo={onGo} />
    : page === 'pins' ? <PinsPage view={view} act={act} owner={owner} accessLoaded={accessLoaded} />
    : <DevicesPage view={view} act={act} saveRef={saveRef} />;
  if (!view.progress.countersBuilt) return body;
  // Beast 2026-12-17 (#778): "make it so it asks the counters pins and tablets section but if they dont have access at
  // the moment ... it can set up later". The owner gives PINs and sees tablets right here with Team → Counters' own card
  // (never a copy); Continue always moves on, so anything left waits for later.
  if ((page === 'pins' || page === 'devices') && accessLoaded && owner) return (
    <>
      <div className="mb-4 max-w-[720px] flex flex-col gap-2">
        <p className="text-[13.5px] leading-snug text-ink-soft">{COUNTER_STEP_NOTE[page]}</p>
        <CountersCard onChange={onChanged} />
      </div>
      {body}
    </>
  );
  return (
    <>
      <OnTeamCounters page={page as CounterPageKey} view={view} owner={owner} accessLoaded={accessLoaded} />
      {body}
    </>
  );
}

/** #778 (Beast 2026-12-17: "it says this isnt finished but doesnt give me anything else to do"): with counter mode on,
 *  what is still missing on Team → Counters, row by row, and the way there. */
// Beast 2026-12-17 (decision card): counters, PINs and tablets stay required to go live; setup just doesn't stop on them.
function OnTeamCounters({ page, view, owner, accessLoaded }: { page: CounterPageKey; view: FrameView; owner: boolean; accessLoaded: boolean }) {
  const g = view.counterGaps;
  const rows = g ? counterGapRows(g) : [];
  // This page's own part decides its status (step 4 counters and tabs, 5 PINs, 6 tablets); the rest is shown for the way ahead.
  const allDone = !!g && counterStepDone(g, page);
  return (
    <div className="mb-4">
      <Sheet title="On Team → Counters" status={rows.length ? <StateWord tone={allDone ? 'ok' : 'neutral'}>{allDone ? 'Done' : 'Needed to go live'}</StateWord> : undefined} note={COUNTER_STEP_NOTE[page]}>
        {rows.map(r => (
          <div key={r.label} className={ROW}>
            <span className={LABEL}>{r.label}</span>
            <span className={'text-[13px] sm:text-right ' + (r.done ? 'text-ink' : 'text-ink-soft')}>{r.line}</span>
          </div>
        ))}
        {!allDone && accessLoaded && (
          <div className="px-4 pt-3 pb-2.5 border-t border-line">
            {owner ? <Link href="/dashboard/team#counters" className={PRIMARY + ' inline-flex items-center min-h-[44px]'}>{COUNTERS_ON.open}</Link>
              : <p className="text-[13px] leading-snug text-ink-soft py-2">{COUNTERS_ON.ownerOnly}</p>}
          </div>
        )}
      </Sheet>
    </div>
  );
}

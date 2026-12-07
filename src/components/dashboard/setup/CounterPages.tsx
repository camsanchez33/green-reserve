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
import { CountersPage, TabsPage } from './CountersPage';
import { PinsPage } from './PinsPage';
import { DevicesPage } from './DevicesPage';
import type { SaveRef, SetupAct } from './CounterParts';
import type { FrameView, FramePageId } from './setup-pages';

/** Steps 4-6, by page. */
export function CounterPage({ page, view, act, owner, accessLoaded, onGo, saveRef }: { page: FramePageId; view: FrameView; act: SetupAct; owner: boolean; accessLoaded: boolean; onGo: (id: FramePageId) => void; saveRef: SaveRef }) {
  if (page === 'counters') return <CountersPage view={view} act={act} saveRef={saveRef} />;
  if (page === 'tabs') return <TabsPage view={view} onGo={onGo} />;
  if (page === 'pins') return <PinsPage view={view} act={act} owner={owner} accessLoaded={accessLoaded} />;
  return <DevicesPage view={view} act={act} saveRef={saveRef} />;
}

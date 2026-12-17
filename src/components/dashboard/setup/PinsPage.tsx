'use client';
// SETUP-COUNTERS-FORMS (Cam 2026-12-07), step 5 of the setup frame: the owner adds managers and staff with Team's own
// role and invite popups (never a copy), or says Just me for now. PINs are GreenReserve's to hand out when counter
// mode turns on (COUNTER-PINS), so that part is one line. See ./CounterPages.
import { useCallback, useEffect, useRef, useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { LINK, PRIMARY, Popup } from '@/components/dashboard/settings/ui';
import { InvitePopup } from '@/components/dashboard/team/InvitePopup';
import { RolePopup } from '@/components/dashboard/team/RolePopup';
import { statusWord, type Suggested, type Team } from '@/components/dashboard/team/shared';
import { PINS_COME_LATER, SAY } from '@/lib/setup-counters';
import { StateWord } from './OtherPages';
import { GHOST, LABEL, NOTE, NotAnswered, ROW, Sheet, type SetupAct } from './CounterParts';
import type { FrameView } from './setup-pages';

type Open = null | { kind: 'pickRole' } | { kind: 'role'; suggested: Suggested } | { kind: 'invite' };

export function PinsPage({ view, act, owner, accessLoaded }: { view: FrameView; act: SetupAct; owner: boolean; accessLoaded: boolean }) {
  const [team, setTeam] = useState<Team | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const done = !!view.pages.pins;
  const stamped = useRef(false);

  const load = useCallback(async () => {
    const r = await dfetch<Team>('/api/operator/team');
    if (!r.ok) { setLoadErr(r.error); return null; }
    setLoadErr(''); setTeam(r.data);
    return r.data;
  }, []);
  useEffect(() => { if (owner) load(); }, [owner, load]);
  // People on the team (added here, or earlier on the Team page) are the answer: stamp the page once.
  const people = team?.people ?? [];
  useEffect(() => {
    if (!owner || stamped.current || !people.length || (done && !view.pinsJustMe)) return;
    stamped.current = true;
    act({ action: 'pins_team' }).then(e => { if (e) setErr(e); });
  }, [owner, people.length, done, view.pinsJustMe, act]);

  // A popup closes only itself: the role popup's own close, arriving after the invite popup opened, leaves that open.
  const close = (kind: NonNullable<Open>['kind']) => setOpen(o => (o?.kind === kind ? null : o));
  async function justMe() {
    if (busy) return;
    setBusy(true); setErr('');
    const e = await act({ action: 'pins_just_me' });
    setBusy(false);
    if (e) setErr(e);
  }
  const roles = team?.roles ?? [];
  const canInvite = roles.some(r => !r.owner);
  const add = () => setOpen(canInvite ? { kind: 'invite' } : { kind: 'pickRole' });
  const roleName = (id: string | null) => roles.find(r => r.id === id)?.name ?? 'No role';
  const state = people.length ? <StateWord tone="ok">{people.length === 1 ? '1 person added' : `${people.length} people added`}</StateWord>
    : view.pinsJustMe ? <StateWord tone="ok">Just you for now</StateWord> : <NotAnswered />;

  return (
    <>
      <Sheet title="Managers and staff" status={owner ? state : undefined}
        note={owner ? SAY.teamNote : undefined}>
        {!accessLoaded ? <div className={ROW}><span className={NOTE}>Loading…</span></div>
          : !owner ? <div className={ROW}><span className="text-ink">{SAY.ownerAdds}</span></div>
          : loadErr ? <div className={ROW}><span role="alert" className="text-bad">{loadErr}</span><button type="button" className={LINK + ' min-h-[44px] -my-3 px-1 justify-self-start'} onClick={load}>Try again</button></div>
          : !team ? <div className={ROW}><span className={NOTE}>Loading…</span></div>
          : (
            <>
              <div className={ROW}>
                <span className="min-w-0"><span className={LABEL}>{team.owner.name || 'You'}</span><span className={'block mt-0.5 ' + NOTE}>Owner</span></span>
                <StateWord tone="ok">Active</StateWord>
              </div>
              {people.map(p => (
                <div key={p.id} className={ROW}>
                  <span className="min-w-0"><span className={LABEL + ' [overflow-wrap:anywhere]'}>{p.name}</span><span className={'block mt-0.5 [overflow-wrap:anywhere] ' + NOTE}>{roleName(p.roleId)} · {p.email}</span></span>
                  <StateWord tone={p.status === 'active' ? 'ok' : 'neutral'}>{statusWord(p.status)}</StateWord>
                </div>
              ))}
              <div className="px-4 pt-3 pb-2.5 border-t border-line flex flex-wrap items-center gap-3">
                <button type="button" className={PRIMARY + ' min-h-[44px]'} onClick={add}>Add someone</button>
                {!people.length && !view.pinsJustMe && <button type="button" className={GHOST} onClick={justMe} disabled={busy}>Just me for now</button>}
                {err ? <p role="alert" className="flex-1 min-w-[200px] text-[13px] text-bad">{err}</p>
                  : <span className={'flex-1 min-w-[200px] ' + NOTE}>{people.length ? SAY.rolesOnTeam : view.pinsJustMe ? SAY.addAnyTime : SAY.workingAlone}</span>}
              </div>
            </>
          )}
      </Sheet>
      {/* #778: with counter mode on, the panel above says what is left on Team → Counters, not "nothing to do yet". */}
      {!view.progress.countersBuilt && (
        <Sheet title="Counter PINs">
          <div className={ROW}>
            <span className="min-w-0"><span className={LABEL}>A PIN for each person</span><span className={'block mt-0.5 ' + NOTE}>{PINS_COME_LATER}</span></span>
            <span className="text-[13px] text-ink-muted whitespace-nowrap">Nothing to do yet</span>
          </div>
        </Sheet>
      )}

      {open?.kind === 'pickRole' && team && (
        <RolePicker suggested={team.suggested} onPick={s => setOpen({ kind: 'role', suggested: s })} onClose={() => close('pickRole')} />
      )}
      {open?.kind === 'role' && (
        <RolePopup suggested={open.suggested} onClose={() => close('role')}
          onChanged={async () => { const t = await load(); if (t?.roles.some(r => !r.owner)) setOpen({ kind: 'invite' }); }} />
      )}
      {open?.kind === 'invite' && team && (
        <InvitePopup roles={roles} onClose={() => close('invite')} onChanged={async () => { stamped.current = false; await load(); }} />
      )}
    </>
  );
}

/** A new course has no roles yet (TEAM-1: never made for it): pick a Suggested one, which Team's own role popup
 *  then shows in full before it is added. */
function RolePicker({ suggested, onPick, onClose }: { suggested: Suggested[]; onPick: (s: Suggested) => void; onClose: () => void }) {
  return (
    <Popup label="Pick their role" onClose={onClose}>
      <div>
        <h3 className="text-[18px] font-semibold text-ink">Pick their role first</h3>
        <p className={'mt-0.5 ' + NOTE}>{SAY.roleFirst}</p>
      </div>
      <div className="flex flex-col gap-2">
        {suggested.map(s => (
          <button key={s.key} type="button" onClick={() => onPick(s)}
            className="flex items-center justify-between gap-3 min-h-[46px] px-3 py-2 rounded-[10px] border border-line hover:border-ink-muted text-left text-[13.5px] font-semibold text-ink">{s.name}</button>
        ))}
      </div>
      <div className="flex justify-start"><button type="button" className={LINK + ' min-h-[40px]'} onClick={onClose}>Cancel</button></div>
    </Popup>
  );
}


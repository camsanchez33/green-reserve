'use client';
// READER-1 (Cam 2026-12-07: "The reader is a big part of set up so it needs to be there"), then READER-LEND (Cam
// 2026-12-08: GreenReserve lends every course its reader free): "Your card reader", the last page of Set up your
// devices and the last page before Go live. The owner picks the S700 or the S710 (only these two: lib/reader-catalog),
// says where to send it (the course's address unless changed) and presses "Request my reader" (POST
// /api/operator/reader-order). Nothing is paid and no price is shown: the reader is GreenReserve's, lent free, and
// goes back if the course leaves. Then the page says where the request is, and the reader is connected with
// Settings' own card (CardReaderCard, never a copy), which is also how a course that already has its own Stripe
// reader meets the requirement. The drawings are our own line drawings, not Stripe's product photos.
import { useState } from 'react';
import { CardReaderCard } from '@/components/dashboard/CardReaderCard';
import { FIELD, LINK, PRIMARY } from '@/components/dashboard/settings/ui';
import { dfetch } from '@/lib/dashboard-fetch';
import { READERS, READER_MODELS, READER_SAY as SAY, shipToLine, type ReaderModel, type ReaderStepView, type ShipTo } from '@/lib/reader-catalog';
import { StateWord } from './OtherPages';
import { LABEL, NOTE, ROW, Sheet } from './CounterParts';
import type { FramePageId } from './setup-pages';

/** Our own drawing of the reader: a countertop smart reader with a touchscreen. The S710's mark is its cellular bars. */
function ReaderDrawing({ model }: { model: ReaderModel }) {
  return (
    <svg viewBox="0 0 120 132" width="96" height="106" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-ink-soft shrink-0">
      <rect x="26" y="6" width="60" height="120" rx="9" />
      <rect x="33" y="14" width="46" height="84" rx="3" />
      <path d="M44 112h24" />
      <path d="M50 50a8 8 0 0 1 0 12M56 45a15 15 0 0 1 0 22M62 40a22 22 0 0 1 0 32" />
      {model === 's710'
        ? <path d="M98 30v4M104 25v9M110 20v14M116 15v19" />
        : <path d="M97 27a12 12 0 0 1 17 0M101 31a6.5 6.5 0 0 1 9 0M105.5 35h.01" />}
    </svg>
  );
}

const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const FIELD_LABEL = 'flex flex-col gap-1.5 text-[12.5px] text-ink-muted';
const WORD = { requested: 'Requested', ordered: 'Ordered', shipped: 'Shipped' } as const;

export function ReaderPage({ reader, owner, accessLoaded, reload, onGo }: {
  reader: ReaderStepView; owner: boolean; accessLoaded: boolean;
  reload: () => Promise<unknown>; onGo: (id: FramePageId) => void;
}) {
  const order = reader.order;
  const open = !!order && (order.status === 'requested' || order.status === 'ordered' || order.status === 'shipped');
  const [model, setModel] = useState<ReaderModel>(order?.model ?? 's700');
  const [ship, setShip] = useState<ShipTo>(open ? order.shipTo : reader.defaultShipTo);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [haveOne, setHaveOne] = useState(false);

  async function request() {
    if (busy) return;
    setBusy(true); setErr('');
    const r = await dfetch('/api/operator/reader-order', { method: 'POST', body: JSON.stringify({ action: 'request', model, shipTo: ship }) });
    if (!r.ok) setErr(r.error);
    else setEditing(false);
    await reload();
    setBusy(false);
  }
  const set = (k: keyof ShipTo) => (e: React.ChangeEvent<HTMLInputElement>) => { setShip(s => ({ ...s, [k]: e.target.value })); setErr(''); };

  const connect = owner && reader.stripeReady
    ? <div className="px-4 pt-1 pb-3"><CardReaderCard onChange={reload} /></div>
    : <p className={NOTE + ' px-4 pb-3'}>{reader.stripeReady ? SAY.ownerOnly : SAY.needStripe}</p>;

  // A reader is connected: say whether Stripe has seen it online, and show Settings' own card to manage it.
  if (reader.hasReader && !open) return (
    <Sheet title="Your card reader" status={<StateWord tone={reader.ready ? 'ok' : 'neutral'}>{reader.ready ? 'Online' : 'Not online yet'}</StateWord>} note={reader.ready ? SAY.ready : SAY.offline}>
      {connect}
      {!reader.ready && <div className="px-4 pb-3"><button type="button" className={LINK + ' min-h-[44px]'} onClick={() => reload()}>Check again</button></div>}
    </Sheet>
  );

  // Asked for: where the request is, why they are waiting, and where the reader is connected when it arrives.
  if (order && open && !editing) {
    const st = order.status as keyof typeof WORD;
    return (
      <>
        <Sheet title="Your reader" status={<StateWord tone={st === 'shipped' ? 'ok' : 'neutral'}>{WORD[st]}</StateWord>} note={SAY[st]}>
          <div className={ROW}><span className={LABEL}>{READERS[order.model].name}</span><span className="tabular-nums text-ink">Requested {dayOf(order.requestedAt)}</span></div>
          <div className={ROW}><span className={LABEL}>Ships to</span><span className="text-ink sm:text-right [overflow-wrap:anywhere]">{shipToLine(order.shipTo)}</span></div>
          <p className={NOTE + ' px-4 pt-3 pb-2 border-t border-line'}>{SAY.lent}</p>
          {reader.required && !reader.ready && <p className={NOTE + ' px-4 pb-2'}>{SAY.wait}</p>}
          {owner && st === 'requested' && <div className="px-4 pb-3"><button type="button" className={LINK + ' min-h-[44px]'} onClick={() => { setModel(order.model); setShip(order.shipTo); setEditing(true); }}>Change</button></div>}
        </Sheet>
        <Sheet title="When it arrives" note={SAY.arrive}>
          {connect}
          <div className="px-4 pb-3"><button type="button" className={LINK + ' min-h-[44px]'} onClick={() => reload()}>Check again</button></div>
        </Sheet>
      </>
    );
  }

  // Nothing asked for yet (or changing a request): pick, address, request. No price: the reader is lent free.
  return (
    <>
      <Sheet title="Pick your reader" note={SAY.intro}>
        <div role="radiogroup" aria-label="Card reader" className="grid grid-cols-1 sm:grid-cols-2 gap-3 px-4 pb-3">
          {READER_MODELS.map(m => {
            const r = READERS[m];
            const on = m === model;
            return (
              <button key={m} type="button" role="radio" aria-checked={on} onClick={() => setModel(m)}
                className={'flex gap-3.5 items-start text-left p-3.5 rounded-[10px] border ' + (on ? 'border-ink bg-ink/5' : 'border-line hover:border-ink-muted')}>
                <ReaderDrawing model={m} />
                <span className="min-w-0 flex flex-col gap-1">
                  <span className="flex items-center gap-2">
                    <i aria-hidden="true" className={'shrink-0 w-4 h-4 rounded-full ' + (on ? 'border-[5px] border-ink' : 'border-[1.5px] border-ink-muted')} />
                    <span className="text-[14.5px] font-semibold text-ink">{r.name}</span>
                  </span>
                  <span className="text-[13px] text-ink">{r.connects}</span>
                  <span className={NOTE}><span className="font-medium text-ink">Better for:</span> {r.betterFor}</span>
                </span>
              </button>
            );
          })}
        </div>
        <p className={NOTE + ' px-4 pb-3'}>{SAY.lent}</p>
      </Sheet>

      <Sheet title={SAY.shipTitle} note={SAY.shipNote}>
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 px-4 pb-3">
          <label className={FIELD_LABEL + ' sm:col-span-6'}>Send it to<input value={ship.name} onChange={set('name')} maxLength={100} autoComplete="organization" className={FIELD} /></label>
          <label className={FIELD_LABEL + ' sm:col-span-4'}>Street address<input value={ship.line1} onChange={set('line1')} maxLength={120} autoComplete="address-line1" className={FIELD} /></label>
          <label className={FIELD_LABEL + ' sm:col-span-2'}>Suite or unit<input value={ship.line2} onChange={set('line2')} maxLength={120} autoComplete="address-line2" className={FIELD} /></label>
          <label className={FIELD_LABEL + ' sm:col-span-3'}>City<input value={ship.city} onChange={set('city')} maxLength={80} autoComplete="address-level2" className={FIELD} /></label>
          <label className={FIELD_LABEL + ' sm:col-span-1'}>State<input value={ship.state} onChange={set('state')} maxLength={2} autoComplete="address-level1" className={FIELD} /></label>
          <label className={FIELD_LABEL + ' sm:col-span-2'}>ZIP<input value={ship.zip} onChange={set('zip')} maxLength={10} inputMode="numeric" autoComplete="postal-code" className={FIELD + ' tabular-nums'} /></label>
        </div>
        <div className="px-4 pt-3 pb-2.5 border-t border-line flex flex-col gap-2">
          {!accessLoaded ? null : !owner ? <p className="text-[13.5px] text-ink">{SAY.ownerOnly}</p>
            : !reader.stripeReady ? <p className="text-[13.5px] text-ink">{SAY.needStripe} <button type="button" className={LINK} onClick={() => onGo('paid')}>Get paid</button></p>
            : (
              <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <button type="button" onClick={request} disabled={busy} className={PRIMARY + ' flex-1 min-h-[44px] !text-[14px]'}>
                  {busy ? 'Sending…' : editing ? 'Save my request' : 'Request my reader'}
                </button>
                {editing && <button type="button" className={LINK + ' min-h-[44px]'} onClick={() => { setEditing(false); setErr(''); }}>Keep as it was</button>}
              </span>
            )}
          {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
        </div>
      </Sheet>

      {owner && reader.stripeReady && !editing && (
        <Sheet title={SAY.haveOne} status={<button type="button" className={LINK + ' min-h-[44px] -my-3 px-1'} aria-expanded={haveOne} onClick={() => setHaveOne(v => !v)}>{haveOne ? 'Close' : 'Connect it'}</button>}>
          {haveOne ? connect : null}
        </Sheet>
      )}
    </>
  );
}

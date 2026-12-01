'use client';
// POS-1a (PLATFORM_ROADMAP_SPEC §4, Cam 2026-10-08): pro-shop items on one
// group's booking, in the tee-sheet panel. Items are charged with the round at
// check-in or on the golfer's pay link, plus GreenReserve's 1% service fee when paid by card (SHOP-FEE-1)
// (paid by the golfer). Once the round is paid they lock — a later sale is a
// separate counter sale.
import { useEffect, useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { SHOP_FEE_LABEL } from '@/lib/booking-fees';
import { groupLines, type ShopLineGroup } from '@/lib/shop-lines';

export type ShopLine = { id: string; name: string; unitPriceCents: number; quantity: number };
type CatalogItem = { id: string; name: string; category: string; priceCents: number; active: boolean; parentId?: string | null; stockCount?: number | null; sku?: string; photoUrl?: string | null; rangeBalls?: number | null };

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('');

// Cam 2026-11-04 ("the whole add a pro shop item is poor"): the register's way — tap a tile to add
// one, − / + on each row, search or scan to find (lib/shop-lines groups the saved lines).
export default function ShopItemsForGroup({ bookingId, lines, shopFeeCents, shopTaxCents = 0, editable, canSell, showMoney, onChanged, part = 'all' }: {
  bookingId: string;
  lines: ShopLine[];
  shopFeeCents: number;
  /** W2-7 B2: sales tax on the items (the course's Stripe Tax), charged with them. */
  shopTaxCents?: number;
  /** The round is not yet paid, checked in or cancelled. */
  editable: boolean;
  /** shop.sell */
  canSell: boolean;
  /** Prices: what's owed for whoever can take the payment (STRESS-1110); on a paid round, money.payments only. */
  showMoney: boolean;
  onChanged: () => void | Promise<void>;
  /** CHECKOUT-FS (Cam 2026-12-01, the full-screen checkout): the same component split in two — 'picker' is the search and
   *  big tiles (open from the start), 'lines' the order's rows with − / +. Look only: both add and remove through the
   *  same two calls as before. 'all' (the default) is the tee-time card as it was. */
  part?: 'all' | 'picker' | 'lines';
}) {
  const [picking, setPicking] = useState(false);
  const [catalog, setCatalog] = useState<CatalogItem[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  // W2-7 B2: the item saved but its sales tax couldn't be worked out yet.
  const [taxNote, setTaxNote] = useState('');
  const big = part === 'picker';
  // The full screen's picker is open from the start.
  useEffect(() => { if (big && editable && canSell) openPicker(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadCatalog(): Promise<CatalogItem[] | null> {
    if (catalog) return catalog;
    const r = await dfetch<{ items: CatalogItem[] }>('/api/operator/shop-items');
    if (!r.ok) { setLoadError(r.error); return null; }
    // W2-7: sellable rows only — an item with sizes/colors is picked by its option ("Logo polo — M").
    const parents = new Set(r.data.items.map(i => i.parentId).filter(Boolean));
    const hidden = new Set(r.data.items.filter(i => !i.active).map(i => i.id));
    // RANGE-1: range buckets go on a round with checkout's Range balls rows, never as a shop item.
    const active = r.data.items.filter(i => i.active && i.rangeBalls == null && !parents.has(i.id) && !(i.parentId && hidden.has(i.parentId))).sort((a, b) => (a.category || '~').localeCompare(b.category || '~') || a.name.localeCompare(b.name));
    setCatalog(active);
    return active;
  }

  async function openPicker() {
    setPicking(true); setError(''); setLoadError('');
    await loadCatalog();
  }

  /** "+" on a row: one more of that item. The catalog loads on the first tap (review 2026-11-04). */
  async function more(g: ShopLineGroup) {
    setError('');
    const list = await loadCatalog();
    const it = list?.find(i => i.name === g.name && i.priceCents === g.unitPriceCents);
    if (it) await add(it.id); else { setPicking(true); setError('Pick it again below.'); }
  }

  async function add(itemId: string) {
    setBusy(`add:${itemId}`); setError('');
    const r = await dfetch<{ taxError?: string }>('/api/operator/bookings/shop', { method: 'POST', body: JSON.stringify({ bookingId, shopItemId: itemId, quantity: 1 }) });
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    setTaxNote(r.data?.taxError || '');
    await onChanged();
  }

  async function remove(lineId: string) {
    setBusy(lineId); setError('');
    const r = await dfetch<{ taxError?: string }>('/api/operator/bookings/shop', { method: 'DELETE', body: JSON.stringify({ bookingId, lineId }) });
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    setTaxNote(r.data?.taxError || '');
    await onChanged();
  }

  if (lines.length === 0 && !(editable && canSell)) return null;
  if (part === 'lines' && lines.length === 0) return null;
  if (part === 'picker' && !(editable && canSell)) return null;
  const shopTotal = lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
  const groups = groupLines(lines);
  const term = q.trim().toLowerCase();
  const shown = (catalog ?? []).filter(i => !term || i.name.toLowerCase().includes(term) || (i.category || '').toLowerCase().includes(term) || (i.sku || '').toLowerCase() === term);
  const anyPhoto = shown.some(i => i.photoUrl);
  const canEdit = editable && canSell;
  
  return (
    <div className={part === 'all' ? 'basis-full mt-1 border-t border-line pt-2 text-[13px]' : 'text-[14px]'}>
      {part !== 'picker' && groups.length > 0 && (
        <ul className={part === 'lines' ? 'divide-y divide-line' : 'space-y-1.5 mb-1.5'}>
          {groups.map(g => {
            return (
              <li key={g.key} className={'flex items-center justify-between gap-2' + (part === 'lines' ? ' py-2' : '')}>
                <span className="text-ink truncate">{g.name}</span>
                <span className="flex items-center gap-2 shrink-0">
                  {canEdit ? (
                    <span className="inline-flex items-center rounded-md border border-line bg-white">
                      {/* A line saved several at once (the old quantity box) comes off whole — the button says so. */}
                      <button type="button" onClick={e => { e.stopPropagation(); remove(g.lastId); }} disabled={busy !== null}
                        aria-label={g.lastQty > 1 ? `Remove ${g.lastQty} ${g.name}` : `Less ${g.name}`}
                        className={(g.lastQty > 1 ? 'px-2 text-[12px] ' : part === 'lines' ? 'w-10 ' : 'w-8 ') + (part === 'lines' ? 'h-10' : 'h-8') + ' text-ink-soft hover:text-bad disabled:opacity-50'}>{g.lastQty > 1 ? `−${g.lastQty}` : '−'}</button>
                      <span className="min-w-[1.5rem] text-center tabular-nums text-ink">{g.quantity}</span>
                      <button type="button" onClick={e => { e.stopPropagation(); more(g); }} disabled={busy !== null}
                        aria-label={`More ${g.name}`} className={(part === 'lines' ? 'w-10 h-10' : 'w-8 h-8') + ' text-ink-soft hover:text-ink disabled:opacity-50'}>+</button>
                    </span>
                  ) : g.quantity > 1 && <span className="tabular-nums text-ink-soft">× {g.quantity}</span>}
                  {showMoney && <span className="w-16 text-right tabular-nums text-ink-soft">{usd(g.unitPriceCents * g.quantity)}</span>}
                </span>
              </li>
            );
          })}
          {showMoney && shopFeeCents > 0 && (
            <li className={'flex items-center justify-between gap-2 text-ink-muted' + (part === 'lines' ? ' py-2' : '')}>
              <span>{SHOP_FEE_LABEL}, card only</span><span className="tabular-nums">{usd(shopFeeCents)}</span>
            </li>
          )}
          {showMoney && shopTaxCents > 0 && (
            <li className={'flex items-center justify-between gap-2 text-ink-muted' + (part === 'lines' ? ' py-2' : '')}>
              <span>Sales tax</span><span className="tabular-nums">{usd(shopTaxCents)}</span>
            </li>
          )}
        </ul>
      )}
      {part === 'all' && lines.length > 0 && !editable && showMoney && <p className="text-[12px] text-ink-muted">{usd(shopTotal)} paid with the round.</p>}

      {part === 'all' && canEdit && !picking && (
        <button type="button" onClick={e => { e.stopPropagation(); openPicker(); }}
          className="w-full min-h-[40px] rounded-[7px] border border-dashed border-line-strong text-[13px] font-medium text-ink-soft hover:text-ink hover:bg-paper transition-colors">
          {lines.length ? 'Add items' : 'Add shop items'}
        </button>
      )}

      {part !== 'lines' && canEdit && picking && (
        <div className="mt-1 space-y-2" onClick={e => e.stopPropagation()}>
          {loadError && (
            <p className="text-xs text-bad">{loadError} <button type="button" onClick={() => { setCatalog(null); openPicker(); }} className="underline">Try again</button></p>
          )}
          {!loadError && !catalog && <p className="text-xs text-ink-muted">Loading…</p>}
          {catalog && catalog.length === 0 && (
            <p className="text-xs text-ink-soft">No items yet — add them in Settings → Pro shop.</p>
          )}
          {catalog && catalog.length > 0 && (<>
            <div className={big ? 'relative flex items-center' : 'flex items-center gap-2'}>
              {/* The full screen's search: a magnifier, no placeholder words (design rules). */}
              {big && <svg aria-hidden="true" viewBox="0 0 16 16" className="absolute left-3.5 w-4 h-4 text-ink-muted" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="7" cy="7" r="4.75" /><path d="M10.5 10.5 14 14" strokeLinecap="round" /></svg>}
              <input id={`shop-find-${bookingId}`} aria-label="Find or scan" value={q} onChange={e => setQ(e.target.value)} placeholder={big ? undefined : 'Find or scan'}
                onKeyDown={e => { if (e.key !== 'Enter') return; const exact = shown.find(i => (i.sku || '').toLowerCase() === term) ?? (shown.length === 1 ? shown[0] : undefined); if (exact) { e.preventDefault(); add(exact.id); setQ(''); } }}
                className={big
                  ? 'w-full h-12 bg-white border border-line rounded-[10px] pl-10 pr-3 text-[15px] text-ink focus:border-pine/40 focus:ring-2 focus:ring-pine/10 outline-none'
                  : 'flex-1 min-w-0 bg-white border border-line rounded-md px-2.5 py-1.5 text-[13px] text-ink placeholder-ink-faint focus:border-pine/40 focus:ring-2 focus:ring-pine/10 outline-none'} />
              {!big && <button type="button" onClick={() => { setPicking(false); setQ(''); setError(''); }} className="text-[13px] font-medium text-ink-soft hover:text-ink px-1">Done</button>}
            </div>
            <div className={big ? 'grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2' : 'grid grid-cols-3 gap-1.5 max-h-[16rem] overflow-y-auto'}>
              {shown.map(i => {
                const out = i.stockCount != null && i.stockCount <= 0;
                return (
                  <button key={i.id} type="button" onClick={() => add(i.id)} disabled={busy !== null}
                    aria-label={`Add ${i.name}${showMoney ? `, ${usd(i.priceCents)}` : ''}${out ? ', sold out' : ''}`}
                    className={(big ? 'min-h-[76px] rounded-[10px] ' : 'rounded-[7px] ') + 'min-w-0 bg-white shadow-[0_0_0_1px_var(--color-line)] hover:shadow-[0_0_0_2px_var(--color-pine)] text-left overflow-hidden disabled:opacity-60 transition-shadow'}>
                    {anyPhoto && (i.photoUrl
                      ? <img src={i.photoUrl} alt="" loading="lazy" className={(big ? 'h-20' : 'h-14') + ' w-full object-contain bg-paper'} />
                      : <span aria-hidden="true" className={(big ? 'h-20' : 'h-14') + ' w-full flex items-center justify-center bg-paper text-[13px] font-semibold text-ink-muted'}>{initials(i.name)}</span>)}
                    <span className={big ? 'block px-3 py-2.5' : 'block px-2 py-1.5'}>
                      <span className={(big ? 'text-[14.5px] font-medium' : 'text-[12.5px]') + ' block leading-tight text-ink line-clamp-2'}>{busy === `add:${i.id}` ? 'Adding…' : i.name}</span>
                      <span className={(big ? 'mt-1 text-[13px]' : 'mt-0.5 text-[12px]') + ' block tabular-nums text-ink-muted'}>
                        {showMoney ? usd(i.priceCents) : ''}{out && <span className="font-medium text-bad">{showMoney ? ' · ' : ''}sold out</span>}
                      </span>
                    </span>
                  </button>
                );
              })}
              {shown.length === 0 && <p className="col-span-full py-3 text-center text-[12.5px] text-ink-muted">No match</p>}
            </div>
            {lines.length === 0 && (
              <p className={(big ? 'text-[13px]' : 'text-[12px]') + ' text-ink-muted'}>Charged with the round.</p>
            )}
          </>)}
        </div>
      )}
      {error && <p className="mt-1 text-xs text-bad">{error}</p>}
      {taxNote && <p className="mt-1 text-xs text-warn">Saved, but {taxNote.charAt(0).toLowerCase() + taxNote.slice(1)}</p>}
    </div>
  );
}

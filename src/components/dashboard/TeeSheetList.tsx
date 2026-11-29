'use client';
// VIEWS-1 (Cam 2026-11-03, the glass/views canvas: "I like the three options for the tee
// sheet"): the List view — one line per group on the day, in tee-time order, for scanning
// who still owes and for phones. Same slots, same card: tapping a line opens its time's
// card, where every action lives. Nothing here writes.
// LIST-2 (Cam 2026-11-06, "the same information as the grid, just a different layout"): each line
// carries what the grid shows — the group, what it is playing (tee and round), how it was booked
// and the exact rate. Money is spelled out only where it matters: what an unpaid group owes, a
// declined card, a no-show.
// UI-KIT-4 phase 2 (Cam 2026-11-26, the v4 tee sheet): the same lines as 56px rows. The time, the name with a
// second line (players, cart, what it is playing, how it was booked, the rate) and the status as a coloured word
// with no dot. A red problem state (a declined card, a no-show) also gets the soft red fill on its word, a red
// left edge and a faint tint on the row (ui-kit-v4.css .op-tr). Same props, same tap to the time's card.
import { formatTeeTime } from '@/lib/format';
import { roundName } from '@/lib/tee-rounds';
import { roundChargeCents } from '@/lib/booking-fees';
import { StatusDot } from '@/components/ui/StatusDot';
import { groupTone, rateWords, type BoardSlot } from './TeeSheetRows';

const SOURCE: Record<string, string> = { online: 'Online', walk_in: 'Walk-in', phone: 'Phone', member: 'Member link' };

export default function TeeSheetList({ slots, isPast, selectedId, showMoney, onSelect }: {
  slots: BoardSlot[];
  isPast: (s: BoardSlot) => boolean;
  selectedId: string | null;
  /** Whoever can take the payment sees what a group owes (STRESS-1110); paid groups show no amount here. */
  showMoney: boolean;
  onSelect: (teeTimeId: string) => void;
}) {
  const lines = slots.flatMap(s => (s.bookings ?? []).map(g => ({ s, g })));
  const open = slots.filter(s => s.status !== 'blocked' && !isPast(s)).reduce((n, s) => n + Math.max(0, s.playersAvailable - s.playersBooked), 0);
  if (!lines.length) return <p className="py-10 text-center text-[13.5px] text-ink-muted">No groups booked this day</p>;
  const manyTees = new Set(slots.map(s => s.tee ?? '')).size > 1;
  return (
    <div>
      <div role="list" aria-label="Groups">
        {lines.map(({ s, g }) => {
          const t = groupTone(g);
          const noShow = !!g.noShowAt && g.status === 'confirmed';
          const playing = [manyTees ? s.tee : '', roundName(s)].filter(Boolean).join(' · ');
          const how = s.event ? s.event.name : SOURCE[g.source ?? ''] ?? 'Online';
          const rate = rateWords(g);
          // Only what needs doing: a problem in words, else what's still owed — what the card would charge (POS-1a:
          // shop items ride the round), the same figure as the card; paid and checked in say nothing more.
          const owes = noShow ? 'No-show' : t === 'bad' ? 'Card declined' : t === 'ok' ? '' : showMoney && g.totalAmount != null ? `$${(roundChargeCents({ ...g, totalAmount: g.totalAmount, shopTaxCents: g.shopTaxCents }) / 100).toFixed(2)}` : 'Not paid';
          const state = g.status === 'completed' ? 'checked in' : t === 'ok' ? 'paid' : owes ? `owes, ${owes}` : 'owes';
          const checkedIn = g.status === 'completed';
          const word = checkedIn ? 'Checked in' : t === 'ok' ? 'Paid' : t === 'bad' ? owes : showMoney && g.totalAmount != null ? `Owes ${owes}` : owes;
          const second = [`${g.players} ${g.players === 1 ? 'player' : 'players'}`, g.cartNumbers ? `Cart ${g.cartNumbers}` : '', playing, how, rate].filter(Boolean).join(' · ');
          const [clock, half] = formatTeeTime(s.time).split(' ');
          return (
            <div key={g.id} role="listitem">
              <button type="button" onClick={() => onSelect(s.id)} data-tone={t}
                aria-label={`${[formatTeeTime(s.time), playing, g.golferName].filter(Boolean).join(', ')}, ${g.players} player${g.players === 1 ? '' : 's'}, ${how}${rate ? `, ${rate}` : ''}, ${state}. Open`}
                className={'op-tr w-full grid grid-cols-[4.25rem_minmax(0,1fr)_auto] gap-x-3 sm:gap-x-4 items-center px-4 py-2 text-left text-[14px] min-h-[56px] ' + (selectedId === s.id ? 'op-tr-sel ' : '') + (isPast(s) && g.status !== 'confirmed' ? 'opacity-75' : '')}>
                <span className="tabular-nums font-semibold text-ink">{clock}<span className="ml-1 text-[11px] font-normal text-ink-muted">{half}</span></span>
                <span className="min-w-0 grid">
                  <span className="truncate font-medium text-ink">{g.golferName}</span>
                  <span className="truncate text-[13px] text-ink-muted">{second}</span>
                </span>
                <span className="justify-self-end">{word && <StatusDot status={checkedIn || t === 'ok' ? 'ok' : t} label={word} />}</span>
              </button>
            </div>
          );
        })}
      </div>
      <div className="flex justify-end px-4 pt-3 text-[12.5px] text-ink-muted tabular-nums">{open} open spot{open === 1 ? '' : 's'} left</div>
    </div>
  );
}

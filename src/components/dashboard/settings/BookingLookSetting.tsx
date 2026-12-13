'use client';
// Booking page look (Cam 2026-11-18, Settings → Your course → Booking Page): Light or Dark plus one of four
// preset accents. No red (red means a problem) and no free colour: the accent is the course's one colour (ONE-COLOUR,
// Cam 2026-12-07), so it also paints receipts, emails and the details page. Saves through
// PATCH /api/operator/settings/booking-look (settings.edit, written to the course's settings log).
// Cam 2026-12-07 ("we arent going to be with them"): the choices are drawn, not named — a small picture of each page
// and a swatch per colour — in Settings' popup and inline on the setup page's Your brand card.
import { useState, type CSSProperties } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { BOOKING_LOOKS, BOOKING_ACCENTS, BOOKING_ACCENT_LABELS, BOOKING_ACCENT_COLOURS, bookingLookOf, type BookingLook, type BookingAccent } from '@/lib/booking-look';
import { golferLookVars } from '@/components/golfer/look';
import { type Ctx, type Course, Row, EditPopup, Muted } from './ui';

const LOOK_LABELS: Record<BookingLook, string> = { light: 'Light', dark: 'Dark' };
const TITLE = 'Booking page look';

export function BookingLookRow({ form, onOpen }: { form: Course; onOpen?: () => void }) {
  const bl = bookingLookOf({ bookingLook: form.bookingLook, bookingAccent: form.bookingAccent });
  return (
    <Row id="page-booking-look" label={TITLE} note="The colour is also used on receipts, emails and your course details page."
      value={bl.accent ? <span className="inline-flex items-center gap-2">
        <i aria-hidden="true" className="w-4 h-4 rounded-full border border-line" style={{ background: BOOKING_ACCENT_COLOURS[bl.accent][bl.look].acc }} />
        {LOOK_LABELS[bl.look]} · {BOOKING_ACCENT_LABELS[bl.accent]}</span> : <Muted>Not set</Muted>}
      onOpen={onOpen} />
  );
}

/** The look's own page colours (golferLookVars, the booking page's single source), for the little drawings. */
const pageVars = (look: BookingLook, accent: BookingAccent) => golferLookVars({ booking_look: { look, accent } }) as CSSProperties;
const TILE = 'flex flex-col items-start gap-1.5 p-1.5 rounded-[10px] border text-[12.5px] font-medium disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-soft';
const on = (yes: boolean) => (yes ? 'border-ink text-ink shadow-[inset_0_0_0_1px_var(--color-ink)]' : 'border-line text-ink-soft hover:border-line-strong');

/** Light and Dark as two small pages (band, a tee time, a button), then the four colours as swatches. */
export function BookingLookPicker({ look, accent, onLook, onAccent, disabled }: {
  look: BookingLook; accent: BookingAccent | null; onLook: (l: BookingLook) => void; onAccent: (a: BookingAccent) => void; disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Page" className="flex gap-2.5">
        {BOOKING_LOOKS.map(l => (
          <button key={l} type="button" aria-pressed={look === l} disabled={disabled} onClick={() => onLook(l)} className={TILE + ' ' + on(look === l)}>
            <span aria-hidden="true" className="block w-[92px] h-[58px] rounded-[6px] overflow-hidden border border-line" style={{ ...pageVars(l, accent ?? 'green'), background: 'var(--g-bg)' }}>
              <span className="block h-[13px]" style={{ background: 'var(--g-band)' }} />
              <span className="flex gap-1 p-1.5">
                <span className="block flex-1 h-[22px] rounded-[3px] border" style={{ background: 'var(--g-card)', borderColor: 'var(--g-line)' }} />
                <span className="block flex-1 h-[22px] rounded-[3px] border" style={{ background: 'var(--g-card)', borderColor: 'var(--g-line)' }} />
              </span>
              <span className="block mx-1.5 h-[7px] rounded-[2px]" style={{ background: 'var(--g-acc)' }} />
            </span>
            <span className="px-0.5">{LOOK_LABELS[l]}</span>
          </button>
        ))}
      </div>
      <div role="group" aria-label="Button colour" className="flex flex-wrap gap-2">
        {BOOKING_ACCENTS.map(a => (
          <button key={a} type="button" aria-pressed={accent === a} disabled={disabled} onClick={() => onAccent(a)}
            className={'min-h-[44px] px-3 inline-flex items-center gap-2 rounded-[10px] border text-[13px] font-medium disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-soft ' + on(accent === a)}>
            <i aria-hidden="true" className="w-5 h-5 rounded-full border border-line" style={{ background: BOOKING_ACCENT_COLOURS[a][look].acc }} />
            {BOOKING_ACCENT_LABELS[a]}
          </button>
        ))}
      </div>
    </div>
  );
}

async function saveLook(ctx: Ctx, look: BookingLook, accent: BookingAccent): Promise<string | null> {
  const r = await dfetch<{ bookingLook: string; bookingAccent: string; brandColor: string }>('/api/operator/settings/booking-look', { method: 'PATCH', body: JSON.stringify({ look, accent }) });
  if (!r.ok) return r.error;
  // ONE-COLOUR: the save also set brandColor, so the preview and band wear the same colour at once.
  ctx.merge({ bookingLook: look, bookingAccent: accent, ...(r.data?.brandColor ? { brandColor: r.data.brandColor } : {}) });
  return null;
}

/** The setup page's inline picker: each tap saves (both halves are needed, so Light or Dark waits for a colour).
 *  `bare` drops the padding, for a setup row that already has its own. */
export function BookingLookInline({ ctx, bare }: { ctx: Ctx; bare?: boolean }) {
  const cur = bookingLookOf({ bookingLook: ctx.form.bookingLook, bookingAccent: ctx.form.bookingAccent });
  // The saved look is the truth; a pending Light or Dark exists only while no colour is saved yet (then nothing can
  // be saved until one is picked). Once a colour is saved, every tap saves from the saved pair, never a stale copy.
  const [pending, setPending] = useState<BookingLook | null>(null);
  const look = !cur.accent && pending ? pending : cur.look;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  async function save(l: BookingLook, a: BookingAccent) {
    setBusy(true); setMsg(null);
    const e = await saveLook(ctx, l, a);
    setBusy(false);
    if (e) setMsg({ bad: true, text: e }); else { setPending(null); setMsg({ bad: false, text: 'Saved.' }); }
  }
  function onLook(l: BookingLook) {
    if (cur.accent) { save(l, cur.accent); return; }
    setPending(l); setMsg({ bad: false, text: 'Now pick a colour to save it.' });
  }
  return (
    <div className={bare ? '' : 'px-3 pb-3'}>
      <BookingLookPicker look={look} accent={cur.accent} disabled={!ctx.canEdit || busy} onLook={onLook} onAccent={a => save(look, a)} />
      {msg && <p role={msg.bad ? 'alert' : 'status'} className={'mt-2 text-[12.5px] ' + (msg.bad ? 'text-bad' : 'text-ink-soft')}>{msg.text}</p>}
    </div>
  );
}

/** Booking page look (Cam 2026-11-18): Light or Dark plus one of four preset accents. No red; no free colour. */
export function BookingLookPopup({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const cur = bookingLookOf({ bookingLook: ctx.form.bookingLook, bookingAccent: ctx.form.bookingAccent });
  const [look, setLook] = useState<BookingLook>(cur.look);
  const [accent, setAccent] = useState<BookingAccent | null>(cur.accent);
  return (
    <EditPopup title={TITLE} onClose={onClose} canSave={!!accent}
      onSave={async () => (accent ? saveLook(ctx, look, accent) : 'Pick a colour.')}>
      <BookingLookPicker look={look} accent={accent} onLook={setLook} onAccent={setAccent} />
    </EditPopup>
  );
}

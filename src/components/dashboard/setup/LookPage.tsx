'use client';
// Logo and photos, as the approved mockup draws it (lanes/dashboard/setup-logo-mockup.html; Cam 2026-12-12, "i like the
// photos and logos"): the setup layout's cards and labelled rows, every answer on the page (no popups), and the live
// booking page preview beside them on a laptop (above them on a phone). Nothing is required: Continue on this page
// always passes (lib/setup-owner pageDataMissing 'look'); Go live's "Logo added" reads Course.logoUrl.
// Every save is Settings' own: the logo and banner through ImageUpload's upload (POST/DELETE /api/operator/upload),
// the gallery through Settings' PhotoGrid (/api/operator/photos), the look and colour through BookingLookInline
// (PATCH /api/operator/settings/booking-look), and the description, website and dress code through ctx.save
// (PATCH /api/operator/settings) with the same bodies as Settings' popups, when you leave the box.
// The mockup's "Ask the assistant" link is not here: the setup frame has no assistant (it sits outside the dashboard
// shell), so the link could not open anything. Settings' Description popup keeps it.
import { useEffect, useId, useState } from 'react';
import { dfetch } from '@/lib/dashboard-fetch';
import { toast } from '@/components/dashboard/Toast';
import { useImageUpload } from '@/components/dashboard/ImageUpload';
import { UploadProgress } from '@/components/dashboard/upload';
import { FIELD, LINK, type Ctx } from '@/components/dashboard/settings/ui';
import { PAGE_HELP } from '@/components/dashboard/settings/BookingPageSetup';
import { BookingLookInline } from '@/components/dashboard/settings/BookingLookSetting';
import { BookingPagePreview } from '@/components/dashboard/settings/BookingPagePreview';
import { PhotoGrid, DEFAULT_COLOUR, type Photo } from '@/components/dashboard/settings/CourseArea';
import { SetupCard, QRow, useGate } from './SetupRows';

const s = (v: unknown) => (v == null ? '' : String(v));
const BTN = 'min-h-[44px] md:min-h-[40px] px-3.5 inline-flex items-center rounded-lg border border-line-strong text-[13.5px] font-medium text-ink hover:bg-[var(--op-field)] cursor-pointer';
const NONE = <span className="text-[13.5px] text-ink-muted">Not added</span>;

/** Logo or banner photo: a thumbnail, Upload or Replace, and Remove. Saves on upload (ImageUpload's own calls). */
function ImageRow({ ctx, kind, field, label, help, setupKey }: { ctx: Ctx; kind: 'logo' | 'hero'; field: 'logoUrl' | 'heroImageUrl'; label: string; help: string; setupKey: string }) {
  const value = s(ctx.form[field]);
  const { busy, err, pct, handleFile, remove, adjust, framer } = useImageUpload(kind, url => ctx.merge({ [field]: url }));
  const disabled = !ctx.canEdit;
  return (
    <QRow label={label} help={`${help} Max 8MB.`} error={err} setupKey={setupKey}>
      {framer}
      {value
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={value} alt={kind === 'logo' ? 'Your logo' : 'Your banner photo'} className={(kind === 'logo' ? 'w-11 h-11 object-contain bg-white p-0.5' : 'w-20 h-11 object-cover') + ' rounded-[6px] border border-line'} />
        : NONE}
      {!disabled && <>
        <label className={BTN + (busy ? ' opacity-50 pointer-events-none' : '')}>
          {busy ? (pct !== null ? 'Uploading…' : 'Working…') : value ? 'Replace' : 'Upload'}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={e => { handleFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        </label>
        {value && <button type="button" onClick={adjust} disabled={busy} className={BTN + ' disabled:opacity-50'}>Adjust</button>}
        {value && <button type="button" onClick={remove} disabled={busy} className={LINK + ' min-h-[44px] md:min-h-[40px] disabled:opacity-50'}>Remove</button>}
      </>}
      {pct !== null && <div className="w-full"><UploadProgress pct={pct} /></div>}
    </QRow>
  );
}

/** A text answer saved when you leave the box, only if it changed (`same`), through the page's save gate; Continue
 *  waits for it and stops on a failure (SetupFrame settles the gate on this page). */
function useLeaveSave(ctx: Ctx, stored: string, body: (v: string) => Record<string, unknown>, same: (v: string, stored: string) => boolean = (a, b) => a === b) {
  const [v, setV] = useState(stored);
  const [err, setErr] = useState('');
  const gate = useGate();
  const key = useId();
  useEffect(() => () => gate.forget(key), [gate, key]);
  useEffect(() => { setV(stored); }, [stored]);
  async function leave() {
    if (same(v, stored)) { setV(stored); gate.mark(key, false); setErr(''); return; }
    setErr('');
    const e = await gate.run(key, () => ctx.save(body(v)));
    if (e) setErr(e);
  }
  return { v, setV, err, leave };
}

const dressLines = (v: string) => v.split('\n').map(l => l.trim()).filter(Boolean);

export function LookPage({ ctx }: { ctx: Ctx }) {
  const f = ctx.form;
  const disabled = !ctx.canEdit;
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  useEffect(() => {
    dfetch<Photo[]>('/api/operator/photos').then(r => { if (r.ok && Array.isArray(r.data)) setPhotos(r.data); else if (!r.ok) toast('Could not load your photos — reload to try again.'); });
  }, []);

  const desc = useLeaveSave(ctx, s(f.description), v => ({ description: v }));
  const web = useLeaveSave(ctx, s(f.website), v => ({ website: v }));
  // The dress code is stored as lines; the box compares and saves them as Settings' popup does.
  const storedDress = ((f.dresscode as string[]) || []).map(l => l.trim()).filter(Boolean).join('\n');
  const dress = useLeaveSave(ctx, storedDress, v => ({ dresscode: dressLines(v) }), (v, st) => dressLines(v).join('\n') === st);

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <p className="text-[14px] text-ink-soft max-w-[640px]">How your booking page looks to golfers. All optional: each one saves as you add it, and the preview shows the result.</p>
      <div className="grid gap-5 min-[1100px]:grid-cols-[minmax(0,1fr)_400px] items-start">
        <div className="min-w-0 min-[1100px]:order-2 min-[1100px]:sticky min-[1100px]:top-4"><BookingPagePreview form={f} brandColor={s(f.brandColor) || DEFAULT_COLOUR} fallback={DEFAULT_COLOUR} /></div>
        <div className="flex flex-col gap-3.5 min-w-0 min-[1100px]:order-1">
          <SetupCard title="Your brand">
            <ImageRow ctx={ctx} kind="logo" field="logoUrl" label="Logo" help={PAGE_HELP.logo} setupKey="logo" />
            <QRow label="Booking page look" help={PAGE_HELP.look}><BookingLookInline ctx={ctx} bare /></QRow>
          </SetupCard>

          <SetupCard title="Photos">
            <ImageRow ctx={ctx} kind="hero" field="heroImageUrl" label="Banner photo" help={PAGE_HELP.hero} setupKey="hero" />
            <QRow label="Photos" help={`${PAGE_HELP.photos} Each saves on upload.`} setupKey="gallery"
              more={photos ? <PhotoGrid photos={photos} setPhotos={fn => setPhotos(p => fn(p ?? []))} readOnly={disabled} /> : undefined}>
              <span className="text-[13.5px] text-ink-muted tabular-nums">{photos ? `${photos.length} of 8` : '…'}</span>
            </QRow>
          </SetupCard>

          <SetupCard title="About your course">
            <QRow label="Description" labelFor="f-description" help={PAGE_HELP.desc} error={desc.err} setupKey="description"
              more={<textarea id="f-description" value={desc.v} rows={5} disabled={disabled} onChange={e => desc.setV(e.target.value)} onBlur={desc.leave} className={FIELD + ' resize-y'} />}>
              {null}
            </QRow>
            <QRow label="Website" labelFor="f-website" help={PAGE_HELP.web} error={web.err}>
              <input id="f-website" type="url" inputMode="url" value={web.v} disabled={disabled} onChange={e => web.setV(e.target.value)} onBlur={web.leave} className={FIELD} />
            </QRow>
            <QRow label="Dress code" labelFor="f-dresscode" help={`${PAGE_HELP.dress} Leave it empty if you don’t have one.`} error={dress.err}>
              <textarea id="f-dresscode" value={dress.v} rows={4} disabled={disabled} onChange={e => dress.setV(e.target.value)} onBlur={dress.leave} className={FIELD + ' resize-y'} />
            </QRow>
          </SetupCard>
        </div>
      </div>
    </div>
  );
}

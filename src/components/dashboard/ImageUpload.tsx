'use client';
// The course's logo or course photo: uploads straight to the course
// (/api/operator/upload saves it). Shared by Settings → Your course and the
// onboarding page review (Cam 2026-10-27: add a missing photo "now or later").
import { useEffect, useState } from 'react';
import { downscaleImage } from '@/lib/image-resize';
import { CENTRED, decodeCrop, encodeCrop, outputType, renderCrop, type Crop } from '@/lib/image-crop';
import { ImageFramer } from './ImageFramer';
import { uploadWithProgress, uploadErrorText, UploadProgress } from './upload';

/** The upload and remove themselves, shared by this block and setup's Logo and photos rows (one copy of the calls).
 *  #777: a chosen picture opens the framer first (move and zoom), and `adjust` reopens it on the picture as first
 *  chosen; the caller renders `framer`. What saves is the framed picture, with the original beside it. */
/** Framed picture plus original, kept under Vercel's 4.5MB request-body limit. */
const ORIGINAL_ROOM = 4 * 1024 * 1024;

export function useImageUpload(kind: 'logo' | 'hero', onUploaded: (url: string) => void) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pct, setPct] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ file: File; src: string; start: Crop } | null>(null);

  useEffect(() => () => { if (editing) URL.revokeObjectURL(editing.src); }, [editing]);

  async function open(file: File, start: Crop) {
    setErr('');
    setEditing({ file, src: URL.createObjectURL(file), start });
  }

  async function handleFile(file: File | null) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setErr('Only JPEG, PNG or WebP images.'); return; }
    setBusy(true);
    const small = await downscaleImage(file);
    setBusy(false);
    open(small, CENTRED);
  }

  async function adjust() {
    setBusy(true); setErr('');
    try {
      const res = await fetch(`/api/operator/upload?kind=${kind}`, { cache: 'no-store' });
      if (!res.ok) {
        const j = await res.json().catch(() => null) as { error?: string } | null;
        setErr(j?.error || 'Could not open the picture — try again.');
      } else {
        const blob = await res.blob();
        const type = blob.type || 'image/jpeg';
        open(new File([blob], `${kind}.${type.split('/')[1] || 'jpg'}`, { type }), decodeCrop(res.headers.get('X-Crop')) ?? CENTRED);
      }
    } catch { setErr('Could not open the picture — try again.'); }
    setBusy(false);
  }

  async function save(img: HTMLImageElement, crop: Crop) {
    if (!editing) return;
    const type = outputType(kind, editing.file.type);
    const out = await renderCrop(kind, img, crop, type);
    if (!out) { setErr('Your browser couldn’t save the picture. Try another browser.'); return; }
    setBusy(true); setErr(''); setPct(0);
    const fd = new FormData();
    fd.append('file', new File([out], `${kind}.${type === 'image/png' ? 'png' : 'jpg'}`, { type }));
    fd.append('kind', kind);
    // The original rides along unless the two together would pass the request-size limit; then Adjust later
    // opens the framed picture instead.
    if (out.size + editing.file.size <= ORIGINAL_ROOM) { fd.append('original', editing.file); fd.append('crop', encodeCrop(crop)); }
    const r = await uploadWithProgress('/api/operator/upload', fd, setPct);
    // upload-core only succeeds when the reply carries a non-empty url: never onUploaded('') from here.
    if (r.ok) { onUploaded(r.data.url as string); setEditing(null); }
    else setErr(uploadErrorText(r));
    setPct(null); setBusy(false);
  }

  async function remove() {
    setBusy(true); setErr('');
    try {
      const res = await fetch(`/api/operator/upload?kind=${kind}`, { method: 'DELETE' });
      if (res.ok) onUploaded('');
      else setErr('Could not remove the image — try again.');
    } catch { setErr('Could not remove the image — try again.'); }
    setBusy(false);
  }

  const framer = editing
    ? <ImageFramer kind={kind} src={editing.src} start={editing.start} saving={busy} error={err}
        onCancel={() => { if (!busy) { setEditing(null); setErr(''); } }} onSave={save} />
    : null;

  // While the framer is open its own line shows the error; the row shows it only once the framer is closed.
  return { busy, err: editing ? '' : err, pct, handleFile, remove, adjust, framer };
}

export function ImageUpload({ label, kind, value, onUploaded, hint }: { label: string; kind: 'logo' | 'hero'; value: string; onUploaded: (url: string) => void; hint: string }) {
  const { busy, err, pct, handleFile, remove, adjust, framer } = useImageUpload(kind, onUploaded);
  return (
    <div>
      {framer}
      <label className="block text-[13px] font-semibold text-ink mb-1.5">{label}</label>
      <div className="flex items-center gap-4">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" className={kind === 'logo' ? 'h-14 w-14 object-contain bg-paper rounded-md p-1 border border-line' : 'h-14 w-24 object-cover rounded-md border border-line'}/>
        ) : (
          <div className="h-14 w-24 rounded-md bg-paper border border-dashed border-line flex items-center justify-center text-ink-faint">
            
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <label className="cursor-pointer inline-flex px-3 py-1.5 rounded-md bg-paper border border-line hover:border-line-strong text-xs font-medium text-ink-soft w-fit transition-colors">
            {busy ? (pct !== null ? 'Uploading…' : 'Working…') : value ? 'Replace' : 'Upload image'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={busy} onChange={e => { handleFile(e.target.files?.[0] ?? null); e.target.value = ''; }}/>
          </label>
          {value && <button type="button" onClick={adjust} disabled={busy} className="text-xs text-ink-soft hover:text-ink text-left transition-colors">Adjust</button>}
          {value && <button onClick={remove} disabled={busy} className="text-xs text-ink-faint hover:text-bad text-left transition-colors">Remove</button>}
        </div>
      </div>
      {pct !== null && <UploadProgress pct={pct} />}
      <p className="text-xs text-ink-soft mt-1.5">{hint}</p>
      {err && <p role="alert" className="text-[13px] text-bad mt-1">{err}</p>}
    </div>
  );
}

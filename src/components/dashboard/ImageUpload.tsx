'use client';
// The course's logo or course photo: uploads straight to the course
// (/api/operator/upload saves it). Shared by Settings → Your course and the
// onboarding page review (Cam 2026-10-27: add a missing photo "now or later").
import { useState } from 'react';
import { downscaleImage } from '@/lib/image-resize';
import { uploadWithProgress, uploadErrorText, UploadProgress } from './upload';

/** The upload and remove themselves, shared by this block and setup's Logo and photos rows (one copy of the calls). */
export function useImageUpload(kind: 'logo' | 'hero', onUploaded: (url: string) => void) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pct, setPct] = useState<number | null>(null);

  async function handleFile(file: File | null) {
    if (!file) return;
    setBusy(true); setErr(''); setPct(0);
    const fd = new FormData();
    fd.append('file', await downscaleImage(file));
    fd.append('kind', kind);
    const r = await uploadWithProgress('/api/operator/upload', fd, setPct);
    // upload-core only succeeds when the reply carries a non-empty url: never onUploaded('') from here.
    if (r.ok) onUploaded(r.data.url as string);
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

  return { busy, err, pct, handleFile, remove };
}

export function ImageUpload({ label, kind, value, onUploaded, hint }: { label: string; kind: 'logo' | 'hero'; value: string; onUploaded: (url: string) => void; hint: string }) {
  const { busy, err, pct, handleFile, remove } = useImageUpload(kind, onUploaded);
  return (
    <div>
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
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={busy} onChange={e => handleFile(e.target.files?.[0] ?? null)}/>
          </label>
          {value && <button onClick={remove} disabled={busy} className="text-xs text-ink-faint hover:text-bad text-left transition-colors">Remove</button>}
        </div>
      </div>
      {pct !== null && <UploadProgress pct={pct} />}
      <p className="text-xs text-ink-soft mt-1.5">{hint}</p>
      {err && <p role="alert" className="text-[13px] text-bad mt-1">{err}</p>}
    </div>
  );
}

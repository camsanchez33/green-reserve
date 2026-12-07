'use client';
// An image upload with progress (Cam 2026-12-07: the owner sets up their booking page alone, so an upload says how far
// it has got and, when it fails, why). The same POST and FormData the pages sent with fetch(): only the transport is
// XMLHttpRequest, because fetch() reports no upload progress. Every check stays on the server route.

export type UploadResult = { ok: true; data: Record<string, unknown> } | { ok: false; error: string };

/** POST `body` to `url`, calling `onProgress` with 0–100 as it goes. Never throws. */
export function uploadWithProgress(url: string, body: FormData, onProgress: (pct: number) => void): Promise<UploadResult> {
  return new Promise(resolve => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100))); };
    xhr.onload = () => {
      let data: Record<string, unknown> = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch { /* not JSON: the status decides */ }
      if (xhr.status >= 200 && xhr.status < 300) { onProgress(100); resolve({ ok: true, data }); }
      else resolve({ ok: false, error: typeof data.error === 'string' && data.error ? data.error : 'The upload didn’t go through.' });
    };
    xhr.onerror = () => resolve({ ok: false, error: 'The upload didn’t go through. Check your connection.' });
    xhr.send(body);
  });
}

/** A server message as a sentence (the routes' errors have no full stop). */
export const sentence = (m: string) => (/[.!?]$/.test(m.trim()) ? m.trim() : m.trim() + '.');

/** The progress line under an upload: a thin bar and the percent. */
export function UploadProgress({ pct }: { pct: number }) {
  return (
    <div className="flex items-center gap-2 mt-1.5" role="status" aria-live="polite">
      <div className="h-1 w-28 rounded-full bg-[var(--op-field)] border border-line overflow-hidden" aria-hidden="true">
        <div className="h-full bg-ink-soft transition-[width] motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[12px] text-ink-soft tabular-nums">Uploading {pct}%</span>
    </div>
  );
}

'use client';
// The progress line under an upload. The upload itself is upload-core (pure, tested).
export { uploadWithProgress, uploadErrorText, type UploadResult } from './upload-core';

/** A thin bar and the percent, shown only; screen readers hear "Uploading" once at the start (the image, or the
 *  error's alert, says how it ended), never every percent. */
export function UploadProgress({ pct }: { pct: number }) {
  return (
    <div className="flex items-center gap-2 mt-1.5">
      <span role="status" className="sr-only">Uploading</span>
      <div className="h-1 w-28 rounded-full bg-[var(--op-field)] border border-line overflow-hidden" aria-hidden="true">
        <div className="h-full bg-ink-soft transition-[width] motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
      <span aria-hidden="true" className="text-[12px] text-ink-soft tabular-nums">Uploading {pct}%</span>
    </div>
  );
}

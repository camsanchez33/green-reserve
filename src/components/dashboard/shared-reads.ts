// SHELL-SPEED (Cam 2026-11-30): the sidebar, the agreement banner and a page used to each send their own copy of the
// same read at the same moment (courses, my-courses, sign?status=1 went out twice on every tee sheet load). This
// shares ONE request between whoever asks while it is in flight, and for a moment after it lands, then forgets it.
//
// Memory only (never HTTP caching, never storage). It is per browser tab, so it is per session and per course: a
// course switch and a sign-out both leave the page with a full navigation, and they clear it first anyway.
export type SharedRead<T> = { ok: boolean; status: number; data: T | null };

const KEEP_MS = 2000;
const reads = new Map<string, { done: number; p: Promise<SharedRead<unknown>> }>();

/** GET a JSON route, sharing the request with anyone else reading the same URL right now. Never throws. */
export function sharedRead<T = unknown>(url: string): Promise<SharedRead<T>> {
  const hit = reads.get(url);
  if (hit && (hit.done === 0 || Date.now() - hit.done < KEEP_MS)) return hit.p as Promise<SharedRead<T>>;
  const entry = { done: 0, p: Promise.resolve<SharedRead<unknown>>({ ok: false, status: 0, data: null }) };
  entry.p = fetch(url)
    .then(async r => ({ ok: r.ok, status: r.status, data: r.ok ? await r.json().catch(() => null) : null }))
    .catch(() => ({ ok: false, status: 0, data: null }))
    .then(res => {
      // A failed read is not kept: the next asker tries again.
      if (res.ok) entry.done = Date.now(); else if (reads.get(url) === entry) reads.delete(url);
      return res;
    });
  reads.set(url, entry);
  return entry.p as Promise<SharedRead<T>>;
}

/** Forget every shared read (course switch, sign-out). */
export function clearSharedReads() { reads.clear(); }

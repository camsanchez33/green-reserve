// SHELL-SPEED (Cam 2026-11-30): the sidebar, the agreement banner and a page used to each send their own copy of the
// same read at the same moment (courses, my-courses, sign?status=1 went out twice on every tee sheet load). This
// shares ONE request between whoever asks while it is in flight, and for a moment after it lands, then forgets it.
//
// Only for reads made when something MOUNTS. A re-read after a change (a save, Retry, the window coming back into
// focus, Stripe just connected) passes { fresh: true }: it never gets an answer from before the change, in flight or
// kept, and what it gets becomes the answer later mount reads share.
//
// Memory only (never HTTP caching, never storage). It is per browser tab, so it is per session and per course: a
// course switch and a sign-out both leave the page with a full navigation, and they clear it first anyway.
// Tested: scripts/shared-reads-test.ts.
export type SharedRead<T> = { ok: boolean; status: number; data: T | null };

export const KEEP_MS = 2000;
type Entry = { done: number; p: Promise<SharedRead<unknown>> };
const reads = new Map<string, Entry>();

/** GET a JSON route, sharing the request with anyone else reading the same URL right now. Never throws. */
export function sharedRead<T = unknown>(url: string, opts: { fresh?: boolean } = {}): Promise<SharedRead<T>> {
  const hit = reads.get(url);
  if (!opts.fresh && hit && (hit.done === 0 || Date.now() - hit.done < KEEP_MS)) return hit.p as Promise<SharedRead<T>>;
  const entry: Entry = { done: 0, p: Promise.resolve({ ok: false, status: 0, data: null }) };
  entry.p = fetch(url)
    .then(async r => ({ ok: r.ok, status: r.status, data: r.ok ? await r.json().catch(() => null) : null }))
    .catch(() => ({ ok: false, status: 0, data: null }))
    .then(res => {
      // A failed read is not kept: the next asker tries again. A newer read (fresh) owns the slot once it started.
      if (reads.get(url) === entry) { if (res.ok) entry.done = Date.now(); else reads.delete(url); }
      return res;
    });
  reads.set(url, entry);
  return entry.p as Promise<SharedRead<T>>;
}

/** Forget every shared read (course switch, sign-out). */
export function clearSharedReads() { reads.clear(); }

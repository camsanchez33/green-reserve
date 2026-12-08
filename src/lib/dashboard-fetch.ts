// SD-10 (from the SD review). The operator dashboard's fetches were, almost
import { DRAWER_NOT_PICKED } from './drawer-words';
// without exception, `fetch(...).then(r => r.json())` or `if (r.ok) set...`
// with no else: a 403 became "no schedules yet", a 500 became a blank page
// when `{error}.map` threw, a dropped connection left a button on "Saving…"
// forever. One classifier, the dashboard's counterpart to lib/admin-fetch.
//
// Never throws. `error` is always a sentence a person at a counter can act on:
// the server's own message when it sent one, otherwise a fixed line per status.

/** Fired on window when a route refuses a payment because the register isn't open (detail: the server's sentence). */
export const REGISTER_CLOSED_EVENT = 'gr:register-closed';

export type DFetchResult<T> =
  | { ok: true; status: number; data: T }
  // `code`: the server's machine-readable reason when it sent one (DUPLICATE-GUARD: 'duplicate_booking', 'just_sent').
  | { ok: false; status: number; data: null; error: string; code?: string };

export async function dfetch<T = unknown>(input: string, init?: RequestInit): Promise<DFetchResult<T>> {
  try {
    const res = await fetch(input, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({} as { error?: unknown }));
      // AG-3 §3: a configuration write refused until the new Operator
      // Agreement is signed — open the sign modal, and say why here too.
      if (res.status === 428 && body?.error === 'agreement_required') {
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('gr:agreement-required'));
        return { ok: false, status: 428, data: null, error: typeof body.message === 'string' ? body.message : 'Sign the updated Operator Agreement to keep editing your course.' };
      }
      // DRAWER-1: a payment refused because the register isn't open — pages show a lasting notice with the way to
      // open it (RegisterClosedNotice), on top of the usual error where the button was.
      // Part 4b (second review): "pick your drawer" shows the same notice, which offers the pick.
      if (res.status === 409 && (body?.registerClosed === true || body?.error === DRAWER_NOT_PICKED) && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(REGISTER_CLOSED_EVENT, { detail: typeof body.error === 'string' ? body.error : '' }));
      }
      const server = typeof body?.error === 'string' && body.error.trim() ? body.error.trim() : '';
      const error = server
        || (res.status === 401 ? 'Your session ended — sign in again.'
          : res.status === 403 ? 'You do not have access to do that.'
          : res.status === 404 ? 'That no longer exists — refresh the page.'
          : `Something went wrong (${res.status}). Nothing was changed — try again.`);
      return { ok: false, status: res.status, data: null, error, ...(typeof body?.code === 'string' ? { code: body.code } : {}) };
    }
    // A 2xx with no JSON body is fine for mutations; callers that need data check for null.
    const data = await res.json().catch(() => null);
    return { ok: true, status: res.status, data: data as T };
  } catch {
    return { ok: false, status: 0, data: null, error: 'Network error — check your connection and try again.' };
  }
}

'use client';
// Inquiries (Cam approved the mockup 2026-11-17): what the list, the course page and the call page share — the one
// fetch helper (keeps the server's error, code and extra fields, which the add and Said yes flows need), dates in
// Eastern, the load-error strip and the toast. Data: /api/admin/outreach (Build, lanes/build.md "Inquiries data").
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdminSession } from '@/lib/admin-session-context';
import { MANAGER_PLUS } from '@/lib/admin-roles';
import g from '../admin-glass.module.css';
import iq from './inquiries.module.css';

export type Res<T> = { ok: true; data: T } | { ok: false; status: number; error: string; body: Record<string, unknown> };

/** fetch → JSON, never throws. A failure keeps the status, the server's words and its body (code, duplicates…). */
export async function api<T>(url: string, init?: { method?: string; body?: unknown }): Promise<Res<T>> {
  try {
    const r = await fetch(url, {
      method: init?.method ?? 'GET', cache: 'no-store',
      headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const body = await r.json().catch(() => null) as Record<string, unknown> | null;
    if (r.ok && body) return { ok: true, data: body as T };
    const fallback = r.status === 401 ? 'Your session ended — sign in again.'
      : r.status === 403 ? "Your login can't do that here."
      : `It didn't work (${r.status}). Try again.`;
    return { ok: false, status: r.status, error: typeof body?.error === 'string' ? body.error : fallback, body: body ?? {} };
  } catch {
    return { ok: false, status: 0, error: "Couldn't reach GreenReserve. Check the connection and try again.", body: {} };
  }
}

/** Writes are manager and up (the routes refuse the rest; this only hides the controls). */
export function useCanWrite(): boolean {
  const { role } = useAdminSession();
  return MANAGER_PLUS.includes(role);
}

export * from './dates';

export function LoadError({ error, status, retry, busy }: { error: string; status: number; retry: () => void; busy: boolean }) {
  return (
    <div className={`${g.glass} ${g.note}`} role="alert">
      <span className={g.down}>{error}</span>
      {status === 401 ? <Link href="/admin/login">Sign in</Link> : status === 403 ? null : <button type="button" onClick={retry} disabled={busy}>{busy ? 'Trying…' : 'Try again'}</button>}
    </div>
  );
}

/** `const [toast, say] = useToast()`: a short line at the foot of the screen that clears itself. */
export function useToast(): [React.ReactNode, (m: React.ReactNode) => void] {
  const [msg, setMsg] = useState<React.ReactNode>(null);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((m: React.ReactNode) => {
    setMsg(m);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setMsg(null), 4000);
  }, []);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  return [msg ? <div className={iq.toast} role="status">{msg}</div> : null, say];
}

export const ICON = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
export const Chevron = () => <svg {...ICON} width={14} height={14}><path d="m9 6 6 6-6 6" /></svg>;
export const ExtIcon = () => <svg {...ICON} width={12} height={12}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>;

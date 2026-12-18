'use client';
// SP-A: what the signed-in dashboard login may do, read once per page load from
// /api/operator/my-courses and shared by every component that asks. The routes
// are the gate (requirePermission); this only decides what to show.
//
// Until it loads, `loaded` is false and `can()` answers false — so a slow or
// failed load hides staff-only doors rather than flashing them (the same rule
// the Money page used for its Payments tab).
import { useEffect, useState } from 'react';
import type { PermissionKey } from './staff-permissions';
import { sharedRead } from '@/components/dashboard/shared-reads';

export interface DashboardAccess {
  loaded: boolean;
  /** The load failed — show the limited view and say so. */
  failed: boolean;
  isStaff: boolean;
  permissions: PermissionKey[];
  can: (key: PermissionKey) => boolean;
  /** COUNTER-MODE part 3: set when this is a counter tablet's PIN session (null for an email login). */
  counter: CounterAccess | null;
  /** Part 4b final review: counter mode is on and this is a counter tablet, or an email login at a course in it (lib/counter-mode). */
  counterMode: boolean;
  /** #794: set when this is an email login on a paired counter tablet (lib/paired-login): it locks after the same idle
   *  time as a PIN session. null for a PIN session (see `counter`) and for every other email login. */
  tabletLogin: IdleLimits | null;
  /**
   * CASH-OFF-WORDS (Cam 2026-12-11, "if they dont take cash there should be no wording about taking cash"): the course's
   * Course.takesCash. false until loaded and when the load failed: never offer cash when unsure. Display only.
   */
  takesCash: boolean;
}

/** What the rail needs at a counter (from /api/operator/my-courses). `pin`: 'staff' shows only the counter's tabs. */
export type CounterAccess = { name: string; counterName: string; person: string; pin: 'staff' | 'login' | 'owner'; tabs: string[]; takesCash: boolean; idleMs: number; activityEveryMs: number };
/** The idle lock's timings (lib/counter-session IDLE_MS, ACTIVITY_EVERY_MS), from the server. */
export type IdleLimits = { idleMs: number; activityEveryMs: number };

type Raw = { isStaff: boolean; permissions: PermissionKey[]; counter: CounterAccess | null; counterMode: boolean; takesCash: boolean; tabletLogin: IdleLimits | null };
let pending: Promise<Raw | null> | null = null;

function load(): Promise<Raw | null> {
  if (!pending) {
    // SHELL-SPEED (Cam 2026-11-30): the same request as the dashboard sidebar's course list, sent once between them.
    pending = sharedRead<{ isStaff?: boolean; permissions?: PermissionKey[]; counter?: CounterAccess | null; counterMode?: boolean; takesCash?: boolean; tabletLogin?: IdleLimits | null }>('/api/operator/my-courses')
      .then(r => (r.ok && r.data ? r.data : Promise.reject(new Error(String(r.status))))) // an unreadable body is a failure, never "owner"
      .then(d => ({ isStaff: !!d?.isStaff, permissions: Array.isArray(d?.permissions) ? d.permissions : [], counter: d?.counter && typeof d.counter === 'object' && Array.isArray(d.counter.tabs) ? d.counter : null, counterMode: d?.counterMode === true, takesCash: d?.takesCash === true, tabletLogin: idleLimitsOf(d?.tabletLogin) }))
      .catch(() => { pending = null; return null; });
  }
  return pending;
}

function idleLimitsOf(v: unknown): IdleLimits | null {
  const o = v && typeof v === 'object' ? v as Record<string, unknown> : null;
  return o && typeof o.idleMs === 'number' && o.idleMs > 0 && typeof o.activityEveryMs === 'number' && o.activityEveryMs > 0 ? { idleMs: o.idleMs, activityEveryMs: o.activityEveryMs } : null;
}

/** CASH-OFF-WORDS: after the owner flips Takes cash, the next page that mounts reads my-courses afresh. */
export function refreshDashboardAccess() { pending = null; }

export function useDashboardAccess(): DashboardAccess {
  const [raw, setRaw] = useState<Raw | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    load().then(r => { if (!live) return; if (r) setRaw(r); else setFailed(true); });
    return () => { live = false; };
  }, []);
  const permissions = raw?.permissions ?? [];
  return {
    loaded: !!raw,
    failed,
    isStaff: raw ? raw.isStaff : true,
    permissions,
    can: (key) => !!raw && (!raw.isStaff || permissions.includes(key)),
    counter: raw?.counter ?? null,
    counterMode: !!raw && raw.counterMode,
    tabletLogin: raw?.tabletLogin ?? null,
    takesCash: !!raw && raw.takesCash,
  };
}

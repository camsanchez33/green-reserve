'use client';
// COUNTER-MODE part 3 (Cam: "the tablet locks after 7 minutes idle") and #794 (an email login on a paired counter
// tablet ends after the same idle time, lib/paired-login). DashboardShell mounts this on EVERY session-gated /dashboard
// page (lib/dashboard-public isGatedDashboardPath), with or without the rail, so a tablet on the setup frame, the
// agreement page or the printable starter sheet pings and locks like one on the tee sheet (review of #798: those pages
// never pinged, so a tablet login there died after 7.5 minutes while in use). It renders nothing.
//
// While a PIN session or a tablet email login is open, a touch, a key or a scroll counts as use; the page tells the
// server at most every `activityEveryMs` (POST /api/counter/activity, the only thing that moves the server's own idle
// limit), and locks itself after `idleMs` without use (POST /api/counter/lock, reason idle: the security event). Every
// 30 seconds it also asks the pad whether the session still stands (`unlocked` for a PIN session, `signedIn` for a
// tablet email login: removed device, PIN reset, a newer PIN on this tablet) and goes to the PIN pad if not.
import { useEffect } from 'react';
import { useDashboardAccess, type IdleLimits } from '@/lib/use-dashboard-access';
import { lockCounter, leaveForPad } from '@/components/OperatorSidebar';
import { padHeld } from '@/components/dashboard/pad-hold';

export default function TabletIdle() {
  const access = useDashboardAccess();
  const counter = access.counter;
  useCounterIdle(counter ?? access.tabletLogin, counter ? 'unlocked' : 'signedIn');
  return null;
}

function useCounterIdle(limits: IdleLimits | null, live: 'unlocked' | 'signedIn') {
  const idleMs = limits?.idleMs ?? 0;
  const everyMs = limits?.activityEveryMs ?? 0;
  useEffect(() => {
    if (!idleMs) return;
    let last = Date.now();
    let lastPing = 0;
    let gone = false;
    // #802: never while the device setup flow shows a counter's PIN once (pad-hold); only its own button leaves.
    const toPad = () => { if (gone || padHeld()) return; gone = true; leaveForPad(); };
    const ping = () => {
      lastPing = Date.now();
      fetch('/api/counter/activity', { method: 'POST' }).then(r => { if (r.status === 401) toPad(); }).catch(() => {});
    };
    const used = () => { last = Date.now(); if (last - lastPing >= everyMs) ping(); };
    // Only real input renews the session: a page opening is NOT use (final review 2026-12-08: an automatic reload,
    // which a page or the browser can do on its own, renewed it and kept an untouched tablet unlocked up to 12 hours).
    // A reload after the server's idle limit leaves this page on a dead session; the 30-second check below, or the
    // first touch (its ping gets 401), takes it to the PIN pad. Programmatic scrolling fires no wheel or touch event.
    const kinds = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    for (const k of kinds) window.addEventListener(k, used, { passive: true, capture: true });
    const idle = setInterval(() => { if (!gone && !padHeld() && Date.now() - last >= idleMs) { gone = true; lockCounter('idle'); } }, 5_000);
    const check = setInterval(() => {
      if (document.visibilityState === 'hidden' || padHeld()) return;
      fetch('/api/counter/pad', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(d => { if (d && d[live] !== true) toPad(); }).catch(() => {});
    }, 30_000);
    return () => { for (const k of kinds) window.removeEventListener(k, used, { capture: true }); clearInterval(idle); clearInterval(check); };
  }, [idleMs, everyMs, live]);
}

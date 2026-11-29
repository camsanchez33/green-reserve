'use client';
// UI-KIT-4 signature moment, "Checked in" (Cam 2026-11-26). LOOK ONLY: this reads the tee sheet data the page already
// loaded and names the bookings whose status changed from confirmed to completed between two loads, so the sheet can
// light that row once. It never writes, never calls anything, and never runs before the server's own result is in the
// data (a first load, another day, or a filter change flags nothing: a booking must be seen confirmed, then completed).
import { useEffect, useRef, useState } from 'react';

export function useJustCheckedIn(slots: { bookings?: { id: string; status: string }[] }[]): ReadonlySet<string> {
  const prev = useRef<Map<string, string>>(new Map());
  const [lit, setLit] = useState<ReadonlySet<string>>(() => new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const now = new Map<string, string>();
    const flipped: string[] = [];
    for (const s of slots) for (const b of s.bookings ?? []) {
      now.set(b.id, b.status);
      if (prev.current.get(b.id) === 'confirmed' && b.status === 'completed') flipped.push(b.id);
    }
    prev.current = now;
    if (!flipped.length) return;
    setLit(old => new Set([...old, ...flipped]));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setLit(new Set()), 1800);
  }, [slots]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return lit;
}

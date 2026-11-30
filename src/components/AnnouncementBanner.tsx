'use client';
import { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import { dfetch } from '@/lib/dashboard-fetch';
import { toast } from '@/components/dashboard/Toast';
import { useShellRefresh } from '@/components/dashboard/shell-context';

interface Announcement { id: string; title: string; body: string; createdAt: string; }

export default function AnnouncementBanner() {
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const [visible, setVisible] = useState(false);

  // SHELL-SPEED review fix: the bar lives in the dashboard's persistent shell, so it reads again when the shell says
  // (window back, or a minute of moving between pages) and after a dismiss, so the next announcement shows.
  const [tick, setTick] = useState(0);
  useShellRefresh(({ all }) => { if (all) setTick(n => n + 1); });
  useEffect(() => {
    let live = true;
    fetch('/api/operator/announcements', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : undefined) // undefined: the read failed, so keep what is shown
      .then(d => { if (!live) return; if (d?.id) { setAnnouncement(d); setVisible(true); } else if (d === null) setAnnouncement(null); })
      .catch(() => {});
    return () => { live = false; };
  }, [tick]);

  // Review 2026-10-04: a failed dismiss used to vanish silently and the banner
  // came back on the next page. It now comes back right away and says why.
  async function dismiss() {
    if (!announcement) return;
    setVisible(false);
    const r = await dfetch('/api/operator/announcements/dismiss', { method: 'POST', body: JSON.stringify({ announcementId: announcement.id }) });
    if (!r.ok) { setVisible(true); toast(`Couldn’t dismiss that announcement — ${r.error}`); return; }
    setTick(n => n + 1);
  }

  if (!announcement || !visible) return null;

  const firstLine = announcement.body.split('\n')[0];

  // MP-7b: was an amber bar in font-black (both banned); now the one look —
  // white, a hairline, pine accent. The full text lives on Support, in the chat from GreenReserve.
  return (
    // Cam 2026-10-19 ("doesn't look urgent, looks weird"): the attention style —
    // a 3px left border in warn on white, the one place borders carry color.
    <div className="fixed top-0 left-0 right-0 z-50 bg-white border-b border-line border-l-[3px] border-l-warn shadow-card px-4 py-3 flex items-center gap-3 text-ink">
      
      <div className="flex-1 min-w-0 flex items-baseline gap-2 overflow-hidden">
        <span className="font-semibold text-[14px] whitespace-nowrap">{announcement.title}</span>
        {firstLine && <span className="text-[13px] text-ink-soft truncate">{firstLine}</span>}
      </div>
      <a href="/dashboard/support?c=greenreserve" className="shrink-0 text-[12.5px] font-semibold text-pine hover:underline underline-offset-4">Read</a>
      <button onClick={dismiss} aria-label="Dismiss" className="shrink-0 w-7 h-7 flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-paper transition-colors">
        <X className="w-4 h-4"/>
      </button>
    </div>
  );
}

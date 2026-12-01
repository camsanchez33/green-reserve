// REGISTER-FIX (2026-12-01): close-outs belong to a register session (each opening or reopen that day). Pure, so the
// close-out screen (client) and lib/register-close (server, Revenue's last close-out) group them the same way:
// by day in the order given, and within a day by session, oldest first. A session's latest count stands (the rest
// are its recounts); the day is the sum of its sessions' standing counts.

export type GroupableClose = { day: string; session: number; createdAt: string; expectedCashCents: number; countedCashCents: number; differenceCents: number; depositCents: number | null };
export type SessionClose<C extends GroupableClose> = { session: number; close: C; earlier: C[] };
export type DayClose<C extends GroupableClose> = { day: string; sessions: SessionClose<C>[]; expectedCashCents: number; countedCashCents: number; differenceCents: number; depositCents: number | null };

export function groupCloses<C extends GroupableClose>(closes: C[]): DayClose<C>[] {
  const days: DayClose<C>[] = [];
  for (const c of closes) {
    let d = days.find(x => x.day === c.day);
    if (!d) { d = { day: c.day, sessions: [], expectedCashCents: 0, countedCashCents: 0, differenceCents: 0, depositCents: null }; days.push(d); }
    const s = d.sessions.find(x => x.session === c.session);
    if (!s) d.sessions.push({ session: c.session, close: c, earlier: [] });
    else if (c.createdAt > s.close.createdAt) { s.earlier.unshift(s.close); s.close = c; }
    else s.earlier.push(c);
  }
  for (const d of days) {
    d.sessions.sort((a, b) => a.close.createdAt.localeCompare(b.close.createdAt));
    for (const { close: c } of d.sessions) {
      d.expectedCashCents += c.expectedCashCents; d.countedCashCents += c.countedCashCents; d.differenceCents += c.differenceCents;
      if (c.depositCents != null) d.depositCents = (d.depositCents ?? 0) + c.depositCents;
    }
  }
  return days;
}

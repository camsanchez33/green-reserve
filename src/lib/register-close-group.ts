// REGISTER-FIX (2026-12-01): close-outs belong to a register session (each opening or reopen that day). Pure, so the
// close-out screen (client) and lib/register-close (server, Revenue's last close-out) group them the same way:
// by day in the order given, and within a day by session, oldest first. A session's latest count stands (the rest
// are its recounts); the day is the sum of its sessions' standing counts — over/short and deposit only. Expected and
// counted are not summed: a float left in at one close-out is counted again by the next session, so a sum would
// count it twice.
// COUNTER-MODE part 4b: each drawer has its own sessions (a counter's opening 0 is not the course register's opening
// 0), so a session is told apart by drawer and seq; the day sums every drawer's standing counts.

export type GroupableClose = { day: string; session: number; createdAt: string; differenceCents: number; depositCents: number | null; drawer?: string };
export type SessionClose<C extends GroupableClose> = { session: number; drawer: string; close: C; earlier: C[] };
export type DayClose<C extends GroupableClose> = { day: string; sessions: SessionClose<C>[]; differenceCents: number; depositCents: number | null };

export function groupCloses<C extends GroupableClose>(closes: C[]): DayClose<C>[] {
  const days: DayClose<C>[] = [];
  for (const c of closes) {
    let d = days.find(x => x.day === c.day);
    if (!d) { d = { day: c.day, sessions: [], differenceCents: 0, depositCents: null }; days.push(d); }
    const s = d.sessions.find(x => x.session === c.session && x.drawer === (c.drawer ?? ''));
    if (!s) d.sessions.push({ session: c.session, drawer: c.drawer ?? '', close: c, earlier: [] });
    else if (c.createdAt > s.close.createdAt) { s.earlier.unshift(s.close); s.close = c; }
    else s.earlier.push(c);
  }
  for (const d of days) {
    d.sessions.sort((a, b) => a.close.createdAt.localeCompare(b.close.createdAt));
    for (const { close: c } of d.sessions) {
      d.differenceCents += c.differenceCents;
      if (c.depositCents != null) d.depositCents = (d.depositCents ?? 0) + c.depositCents;
    }
  }
  return days;
}

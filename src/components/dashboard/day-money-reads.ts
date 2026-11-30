// SHELL-SPEED (Cam 2026-11-30), review fix: when the tee sheet reads the day's money (Paid / Not paid yet,
// /api/operator/sheet-money). The read goes out WITH the tee times, not after them, and again only when a group's money
// changed. Pure and tested (scripts/day-money-reads-test.ts) so the page only wires it:
//   - latest wins: every read takes a number, and only the newest read's answer is shown (an old, slow answer never
//     overwrites a newer one);
//   - the first rows of a day are taken as the starting point ONLY when a read for that day has succeeded since the
//     day was picked (or one is still on its way); a failed read is tried again with the next rows (the 30-second
//     re-read or Retry), so Paid / Not paid yet come back on their own.
export type MoneyReadsState = {
  date: string;            // the day being read
  seq: number;             // the newest read's number (shared by every read)
  waiting: boolean;        // the newest read hasn't answered yet
  ok: boolean;             // a read for `date` has succeeded since the day was picked
  baseKey: string | null;  // the money state (moneyKey) the shown answer stands for; null = not settled yet
  seenKey: string | null;  // while the day's first read is out: the money state of the rows seen meanwhile
};

export const initialMoneyReads = (): MoneyReadsState => ({ date: '', seq: 0, waiting: false, ok: false, baseKey: null, seenKey: null });

/** The day was picked (or the login can now see money): start a read. Returns the read's number. `rowsKey` is the
 *  money state of that day's rows if they are already on screen, so a change during the read is still caught. */
export function onDayPicked(s: MoneyReadsState, date: string, rowsKey: string | null = null): number {
  s.date = date; s.ok = false; s.baseKey = null; s.seenKey = rowsKey;
  s.seq += 1; s.waiting = true;
  return s.seq;
}

/** A day's rows came in (first load, a 30-second re-read, Retry). Returns a read's number to send, or 0 for none. */
export function onRows(s: MoneyReadsState, rowsDate: string, key: string): number {
  if (rowsDate !== s.date) return 0;                    // rows of another day: not ours to judge
  if (!s.ok) {
    if (s.waiting) {                                    // the day's read is still on its way:
      if (s.seenKey === null || s.seenKey === key) { s.seenKey = key; return 0; } // the rows it was sent with
      s.seenKey = key; s.seq += 1; return s.seq;        // money changed meanwhile: its answer may be from before, read again
    }
    s.seenKey = key; s.seq += 1; s.waiting = true; return s.seq; // it failed: try again now, sent for these rows
  }
  if (s.baseKey === null) { s.baseKey = key; return 0; } // the read answered for these rows: they are the starting point
  if (s.baseKey === key) return 0;                       // no group's money changed
  s.baseKey = key; s.seq += 1; s.waiting = true; return s.seq;
}

/** A read answered. Returns true when its answer should be shown (it is the newest read). `rowsKey` is the money
 *  state of the rows on screen when it answered, or null when the day's rows aren't in yet. */
export function onAnswer(s: MoneyReadsState, seq: number, ok: boolean, rowsKey: string | null): boolean {
  if (seq !== s.seq) return false;                       // an older read: never shown
  // The rows this read was judged against (onRows saw them while it was out). Settle on those, not on the rows on
  // screen now: rows that changed after the last judgement (a render whose effect hasn't run yet) must still be judged.
  const judged = s.seenKey;
  s.waiting = false;
  s.seenKey = null;
  if (!ok) { s.ok = false; s.baseKey = null; return true; } // shown as "no figures" (as before); the next rows read again
  s.ok = true;
  if (s.baseKey === null) { const k = judged ?? rowsKey; if (k !== null) s.baseKey = k; }
  return true;
}

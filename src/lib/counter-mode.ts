// COUNTER-MODE switch (Build 2026-12-09, from part 4b's final review). Counter mode is built in parts and stays OFF
// until Cam turns it on (part 4c): this is the ONE switch. While it is off:
//   - every email login (owner, manager, staff) works exactly as before counter mode: the course's own register ('')
//     for all cash, no drawer pick, the course register opens and reopens as ever, the register's read gates are
//     Sell's, voids as before, and the staff assistant's get_register reads the course register;
//   - no browser can be made a counter tablet (POST /api/counter/pair refuses), so no new counter session starts;
//   - setup's "Counters and PINs set" / "Every counter's device is ready" rows only record answers (countersBuilt);
//     on, they read real counters, PINs and tablets and block going live.
// Team → Counters (adding counters, PINs) still works: a course may set its counters up ahead of time without anything
// changing for its email logins.
// Part 4c: setup's stamps are re-derived from real counters, PINs and tablets while it is on (lib/course-golive
// counterSetupPages). Before turning it on, read docs/DECISIONS.md "COUNTER-MODE turning on" (the checklist, and the
// reader switches in lib/reader-switch that go on with it).
// COUNTER-ON (Cam 2026-12-11, "Turn on, without reader loans"): on. READER_LEND_ON / READER_REQUIRED stay off.
export const COUNTERS_BUILT = true;

// Tests only: the DB tests turn counter mode on for their own run (never honoured in production).
let forTests: boolean | null = null;
export function setCounterModeForTests(on: boolean | null): void {
  if (process.env.NODE_ENV === 'production') throw new Error('counter-mode: the test switch is not for production');
  forTests = on;
}

/** Is counter mode switched on (for every course)? */
export function counterModeOn(): boolean {
  return forTests ?? COUNTERS_BUILT;
}

export const TABLETS_OFF = 'Counter tablets aren’t switched on yet.';

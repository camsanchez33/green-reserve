// SHELL-SPEED review fix: when the tee sheet reads the day's money (src/components/dashboard/day-money-reads.ts).
//  1. the usual load: one read, sent with the tee times; the first rows are its starting point; a money change reads again;
//  2. latest wins: an older, slower answer never overwrites a newer one ("Paid $999" must not go back to "$111"),
//     and a money change while the day's first read is out sends a newer read;
//  3. a failed first read is tried again with the next rows (the 30-second re-read or Retry), never taken as settled;
//  4. a read that answered before the rows came in still settles them; rows of another day are ignored;
//  5. a failed re-read after a change is tried again too.
// Pure. Run: npx tsx scripts/day-money-reads-test.ts
import { initialMoneyReads, onDayPicked, onRows, onAnswer } from '../src/components/dashboard/day-money-reads';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const D = '2026-11-30';

// 1. The usual load: the read goes out with the tee times; the rows land while it is on its way.
{
  const s = initialMoneyReads();
  const r1 = onDayPicked(s, D);
  ok('picking the day sends a read', r1 > 0);
  ok('the first rows, read on its way: nothing more is sent', onRows(s, D, 'k1') === 0);
  ok('its answer is shown', onAnswer(s, r1, true, 'k1') === true);
  ok('the same rows again (30-second re-read): nothing sent', onRows(s, D, 'k1') === 0);
  const r2 = onRows(s, D, 'k2');
  ok('a group\'s money changed: read again', r2 > r1, r2);
  ok('and that answer is shown', onAnswer(s, r2, true, 'k2') === true);
  ok('then unchanged rows send nothing', onRows(s, D, 'k2') === 0);
}

// 2. Latest wins.
{
  const s = initialMoneyReads();
  const slow = onDayPicked(s, D);
  onAnswer(s, slow, true, 'k1') ; // settled
  const a = onRows(s, D, 'k2');             // a payment: read A (slow)
  const b = onRows(s, D, 'k3');             // another change: read B
  ok('B answers first and is shown ($999)', onAnswer(s, b, true, 'k3') === true);
  ok('A lands later and is NOT shown (no going back to $111)', onAnswer(s, a, true, 'k2') === false);
  const s2 = initialMoneyReads();
  const first = onDayPicked(s2, D);
  const second = onDayPicked(s2, '2026-12-01');
  ok('a new day: the old day\'s answer is not shown', onAnswer(s2, first, true, null) === false);
  ok('the new day\'s answer is', onAnswer(s2, second, true, null) === true);
}

// 2b. A payment lands while the day's first (slow) read is still out: its own read goes out and wins.
{
  const s = initialMoneyReads();
  const slow = onDayPicked(s, D);
  ok('the first rows while the read is out: wait', onRows(s, D, 'k1') === 0);
  const pay = onRows(s, D, 'k2');
  ok('a money change while it is out sends a newer read', pay > slow, pay);
  ok('the payment\'s read answers first and is shown ($999)', onAnswer(s, pay, true, 'k2') === true);
  ok('the slow first read lands later and is NOT shown ($111)', onAnswer(s, slow, true, 'k2') === false);
  ok('then the same rows send nothing', onRows(s, D, 'k2') === 0);
}

// 3. The first read fails.
{
  const s = initialMoneyReads();
  const r1 = onDayPicked(s, D);
  ok('a failed first read is "shown" as no figures', onAnswer(s, r1, false, null) === true);
  const r2 = onRows(s, D, 'k1');
  ok('the first rows after it read again (not taken as the starting point)', r2 > r1, r2);
  ok('which fails too', onAnswer(s, r2, false, 'k1') === true);
  const r3 = onRows(s, D, 'k1');
  ok('the 30-second re-read (same rows) tries again', r3 > r2, r3);
  ok('it answers: shown', onAnswer(s, r3, true, 'k1') === true);
  ok('and now the same rows send nothing', onRows(s, D, 'k1') === 0);
}
{
  // Rows first, then the read fails: the rows were not settled by it.
  const s = initialMoneyReads();
  const r1 = onDayPicked(s, D);
  ok('rows land while the read is out: wait', onRows(s, D, 'k1') === 0);
  onAnswer(s, r1, false, 'k1');
  ok('the read failed: the next rows (unchanged) read again', onRows(s, D, 'k1') > r1);
}

// 4. Read answered before the rows; rows of another day.
{
  const s = initialMoneyReads();
  const r1 = onDayPicked(s, D);
  onAnswer(s, r1, true, null);
  ok('rows after a successful read are its starting point (no second read)', onRows(s, D, 'k1') === 0);
  ok('and a change after that reads', onRows(s, D, 'k2') > r1);
}
{
  const s = initialMoneyReads();
  onDayPicked(s, '2026-12-01');
  ok('rows of the day before (still on screen) are ignored', onRows(s, D, 'k1') === 0);
}
{
  // The login could see money only after the rows were in (access read late): the read settles the rows on screen.
  const s = initialMoneyReads();
  const r1 = onDayPicked(s, D);
  onAnswer(s, r1, true, 'k1');
  ok('the rows on screen when it answered are settled', onRows(s, D, 'k1') === 0);
}

// 5. A failed re-read after a change.
{
  const s = initialMoneyReads();
  const r1 = onDayPicked(s, D); onAnswer(s, r1, true, 'k1');
  const r2 = onRows(s, D, 'k2');
  onAnswer(s, r2, false, 'k2');
  ok('a failed re-read is tried again with the next rows, even unchanged', onRows(s, D, 'k2') > r2);
}

// 6. The day's first answer lands after a render with changed rows but before that render's effect judged them:
//    it settles on the rows it was judged against, so the change still sends a read.
{
  const s = initialMoneyReads();
  const r1 = onDayPicked(s, D);
  onRows(s, D, 'k1');
  ok('the answer is shown', onAnswer(s, r1, true, 'k2') === true);
  ok('the changed rows, judged after the answer, still read again', onRows(s, D, 'k2') > r1);
}

// 7. A retry after a failed read is sent for the rows on screen: a money change while it is out reads again.
{
  const s = initialMoneyReads();
  const r1 = onDayPicked(s, D);
  onAnswer(s, r1, false, null);
  const r2 = onRows(s, D, 'k1');
  ok('the failed read is retried with the rows', r2 > r1);
  const r3 = onRows(s, D, 'k2');
  ok('money changed while the retry is out: read again', r3 > r2, r3);
  ok('the retry\'s answer is not shown', onAnswer(s, r2, true, 'k2') === false);
  ok('the newer answer is', onAnswer(s, r3, true, 'k2') === true);
  ok('then unchanged rows send nothing', onRows(s, D, 'k2') === 0);
}

// 8. The day's rows already on screen when its read starts (access resolved after the rows): a change during it reads again.
{
  const s = initialMoneyReads();
  const r1 = onDayPicked(s, D, 'k1');
  const r2 = onRows(s, D, 'k2');
  ok('a change during the first read, rows already shown: read again', r2 > r1, r2);
}

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');

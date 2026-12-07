// STATEMENT-NAME (Cam 2026-12-07): one-off catch-up for courses whose Stripe account was made before GreenReserve
// set statement names. Without it an existing account gets its name only when Stripe sends account.updated or the
// owner opens Get paid (unreachable for courses set up before onboarding v2), so their golfers keep seeing
// "ONLINE PAYMENTS BY STRIPE".
//
//   npx tsx scripts/statement-name-sync.ts            dry run: what each course's account holds and what would be set
//   npx tsx scripts/statement-name-sync.ts --apply    sets it, one course at a time, through syncStatementName
//
// Every course with a Stripe account, test courses left out. A name already on the account is never replaced (the
// owner's from Stripe's form or dashboard, or ours): it is only recorded, as syncStatementName does. Needs
// DATABASE_URL and STRIPE_SECRET_KEY (live for the live site). Moves no money. Prints no secrets. Exits 1 when any
// course failed. Run on prod by Cam only, after merge.
import type Stripe from 'stripe';
import { prisma } from '../src/lib/prisma';
import { stripe } from '../src/lib/stripe';
import { REAL_COURSE } from '../src/lib/real-courses';
import { statementNameFor } from '../src/lib/statement-name';
import { syncStatementName, NO_NAME_ERROR } from '../src/lib/statement-name-sync';

export type SyncLine = {
  courseId: string; course: string; account: string;
  /** What the account shows on statements now ('' = none: "ONLINE PAYMENTS BY STRIPE"). */
  current: string;
  action: 'would_set' | 'set' | 'keep' | 'no_name' | 'failed';
  /** The name set or to be set (would_set/set), or the one kept. */
  name: string;
  error?: string;
};

export async function runStatementNameSync(opts: { apply: boolean; log?: (l: SyncLine) => void }): Promise<SyncLine[]> {
  const courses = await prisma.course.findMany({
    where: { ...REAL_COURSE, stripeAccountId: { not: '' } },
    select: { id: true, name: true, stripeAccountId: true },
    orderBy: { name: 'asc' },
  });
  const out: SyncLine[] = [];
  for (const c of courses) {
    const base = { courseId: c.id, course: c.name, account: c.stripeAccountId };
    let line: SyncLine;
    try {
      const account: Stripe.Account = await stripe.accounts.retrieve(c.stripeAccountId);
      const current = account.settings?.payments?.statement_descriptor ?? '';
      const auto = statementNameFor(c.name);
      if (current) {
        // Already named (the owner's or ours): never replaced. --apply records it on the Course row.
        if (opts.apply) await syncStatementName({ id: c.id }, { account });
        line = { ...base, current, action: 'keep', name: current };
      } else if (!auto) {
        if (opts.apply) await syncStatementName({ id: c.id }, { account });
        line = { ...base, current, action: 'no_name', name: '', error: NO_NAME_ERROR };
      } else if (!opts.apply) {
        line = { ...base, current, action: 'would_set', name: auto.descriptor };
      } else {
        const state = await syncStatementName({ id: c.id }, { account });
        if (!state) line = { ...base, current, action: 'failed', name: auto.descriptor, error: 'sync failed (see statement_name.sync_failed in the log above)' };
        else if (state.statementError || state.statementDescriptor !== auto.descriptor) line = { ...base, current, action: 'failed', name: auto.descriptor, error: state.statementError || 'name not recorded' };
        else line = { ...base, current, action: 'set', name: state.statementDescriptor };
      }
    } catch (err) {
      line = { ...base, current: '', action: 'failed', name: '', error: err instanceof Error ? err.message : String(err) };
    }
    out.push(line);
    opts.log?.(line);
  }
  return out;
}

async function main() {
  if (!process.env.STRIPE_SECRET_KEY) { console.error('STRIPE_SECRET_KEY is not set.'); process.exit(1); }
  const apply = process.argv.includes('--apply');
  const key = process.env.STRIPE_SECRET_KEY;
  console.log(`Stripe ${key.startsWith('sk_live') || key.startsWith('rk_live') ? 'LIVE' : 'TEST'} mode, ${apply ? 'APPLY' : 'dry run (add --apply to set names)'}`);
  const lines = await runStatementNameSync({ apply, log: l => console.log(JSON.stringify(l)) });
  const count = (a: SyncLine['action']) => lines.filter(l => l.action === a).length;
  console.log(`${lines.length} course(s) with a Stripe account: ${apply ? `${count('set')} set` : `${count('would_set')} would be set`}, ${count('keep')} already named (kept), ${count('no_name')} with no name possible, ${count('failed')} failed.`);
  await prisma.$disconnect();
  process.exit(count('failed') ? 1 : 0);
}

if (/statement-name-sync\.ts$/.test(process.argv[1] ?? '')) main().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });

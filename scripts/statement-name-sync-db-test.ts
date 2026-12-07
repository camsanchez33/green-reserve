// STATEMENT-NAME: scripts/statement-name-sync.ts, the one-off catch-up for existing accounts. Real database, Stripe
// stubbed (every call recorded). The dry run writes nothing and sends nothing; it lists each course with a Stripe
// account (test courses left out), what its account shows now, and what would be set, keeping a name already there.
// --apply then sets only the unnamed ones, and a failure is reported, not thrown.
// Run: npx tsx scripts/statement-name-sync-db-test.ts
import { prisma } from '../src/lib/prisma';
import { stripe } from '../src/lib/stripe';
import { runStatementNameSync, type SyncLine } from './statement-name-sync';

const TAG = 'stmtsync';
let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)?.slice(0, 900)}`); if (!c) failed++; };

type Acct = { id: string; settings: { payments: { statement_descriptor: string | null }; card_payments: { statement_descriptor_prefix: string | null } } };
const accounts = new Map<string, Acct>();
const retrieved: string[] = [];
const updates: { id: string; p: unknown }[] = [];
const put = (id: string, d: string | null = null, p: string | null = null) => { accounts.set(id, { id, settings: { payments: { statement_descriptor: d }, card_payments: { statement_descriptor_prefix: p } } }); };
const st = stripe as unknown as Record<string, Record<string, unknown>>;
st.accounts.retrieve = async (id: string) => { retrieved.push(id); if (id.endsWith('_down')) throw new Error('Stripe is down'); const a = accounts.get(id); if (!a) throw new Error(`No such account: ${id}`); return a; };
st.accounts.update = async (id: string, p: { settings: { payments: { statement_descriptor: string }; card_payments: { statement_descriptor_prefix: string } } }) => {
  updates.push({ id, p });
  put(id, p.settings.payments.statement_descriptor, p.settings.card_payments.statement_descriptor_prefix);
  return accounts.get(id);
};

async function clean() {
  const ids = (await prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true } })).map(c => c.id);
  await prisma.courseSetup.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.courseOperator.deleteMany({ where: { email: { startsWith: TAG } } });
}

(async () => {
  await clean();
  const owner = await prisma.courseOperator.create({ data: { name: 'Pat Owner', email: `${TAG}+owner@t.local`, password: 'x' } });
  const mk = (name: string, slug: string, extra: Record<string, unknown> = {}) => prisma.course.create({ data: { name, slug: `${TAG}-${slug}`, operatorId: owner.id, address: '1 Fairway Dr', city: 'Mahwah', state: 'NJ', zipCode: '07430', holes: 18, timezone: 'UTC', setup: { create: {} }, ...extra } });
  const bare = await mk('Maple Run Golf Club', 'a', { stripeAccountId: `acct_${TAG}_bare` }); put(bare.stripeAccountId);
  const theirs = await mk('Willow Bend Golf Club', 'b', { stripeAccountId: `acct_${TAG}_theirs` }); put(theirs.stripeAccountId, 'WB GOLF AND TENNIS', 'WB GOLF AN');
  const testCourse = await mk('Test Course Golf', 'c', { stripeAccountId: `acct_${TAG}_test`, isTest: true }); put(testCourse.stripeAccountId);
  const noAccount = await mk('No Stripe Yet Golf', 'd');
  const down = await mk('Birch Hill Golf', 'e', { stripeAccountId: `acct_${TAG}_down` });
  const noLatin = await mk('ゴルフ', 'f', { stripeAccountId: `acct_${TAG}_nolatin` }); put(noLatin.stripeAccountId);
  const mine = (ls: SyncLine[]) => ls.filter(l => l.account.includes(TAG) || l.courseId === noAccount.id);
  const snapshot = () => prisma.course.findMany({ where: { slug: { startsWith: TAG } }, select: { id: true, statementDescriptor: true, statementPrefix: true, statementSetBy: true, statementError: true }, orderBy: { id: 'asc' } }).then(r => JSON.stringify(r));

  // ---------- the dry run ----------
  const before = await snapshot();
  const logged: SyncLine[] = [];
  const dry = mine(await runStatementNameSync({ apply: false, log: l => logged.push(l) }));
  const by = (id: string) => dry.find(l => l.courseId === id);
  ok('dry run: sends nothing to Stripe and writes nothing to the database', updates.length === 0 && (await snapshot()) === before, { updates });
  ok('…every course with a Stripe account is listed, each logged as it goes', dry.length === 4 && mine(logged).length === 4, dry);
  ok('…a test course is left out (never even looked up at Stripe)', !by(testCourse.id) && !retrieved.includes(testCourse.stripeAccountId));
  ok('…a course with no Stripe account is left out', !by(noAccount.id));
  ok('…an unnamed account: current "" and would set MAPLE RUN GOLF CLUB', by(bare.id)?.action === 'would_set' && by(bare.id)?.current === '' && by(bare.id)?.name === 'MAPLE RUN GOLF CLUB' && by(bare.id)?.course === 'Maple Run Golf Club', by(bare.id));
  ok('…a name the owner set at Stripe is shown and kept', by(theirs.id)?.action === 'keep' && by(theirs.id)?.current === 'WB GOLF AND TENNIS' && by(theirs.id)?.name === 'WB GOLF AND TENNIS', by(theirs.id));
  ok('…Stripe failing for one course is reported as failed, and the rest still run', by(down.id)?.action === 'failed' && by(down.id)?.error === 'Stripe is down', by(down.id));
  ok('…a course name with nothing a statement can show: no_name, nothing invented', by(noLatin.id)?.action === 'no_name' && by(noLatin.id)?.name === '', by(noLatin.id));

  // ---------- --apply ----------
  const applied = mine(await runStatementNameSync({ apply: true }));
  const a = (id: string) => applied.find(l => l.courseId === id);
  const rowOf = (id: string) => prisma.course.findUniqueOrThrow({ where: { id }, select: { statementDescriptor: true, statementPrefix: true, statementSetBy: true } });
  ok('--apply: only the unnamed account is updated, full and short name together', updates.length === 1 && updates[0].id === bare.stripeAccountId
    && JSON.stringify(updates[0].p) === JSON.stringify({ settings: { payments: { statement_descriptor: 'MAPLE RUN GOLF CLUB' }, card_payments: { statement_descriptor_prefix: 'MAPLE RUN' } } }), updates);
  ok('…reported set, and recorded on the course as GreenReserve’s', a(bare.id)?.action === 'set' && JSON.stringify(await rowOf(bare.id)) === JSON.stringify({ statementDescriptor: 'MAPLE RUN GOLF CLUB', statementPrefix: 'MAPLE RUN', statementSetBy: 'auto' }), a(bare.id));
  ok('…the owner’s name is not replaced, only recorded as theirs', a(theirs.id)?.action === 'keep' && accounts.get(theirs.stripeAccountId)?.settings.payments.statement_descriptor === 'WB GOLF AND TENNIS' && (await rowOf(theirs.id)).statementSetBy === 'owner');
  ok('…the failure is still reported, and the test course untouched', a(down.id)?.action === 'failed' && !a(testCourse.id) && (await rowOf(testCourse.id)).statementDescriptor === '');
  const again = mine(await runStatementNameSync({ apply: true }));
  ok('a second --apply sends nothing new (every name is now kept)', updates.length === 1 && again.find(l => l.courseId === bare.id)?.action === 'keep');

  await clean();
  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})().catch(async e => { console.error(e); await clean().catch(() => {}); process.exit(1); });

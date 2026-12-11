// OUTREACH-LOCK (Cam 2026-12-02): contact with courses is off by default; while off, sendOutreachEmail() refuses
// before anything reaches Resend; only typing ALLOW turns it on; each change writes one audit row in the same
// transaction; the table is company side (kept by the launch wipe). Needs a database.
// Run: npx tsx scripts/outreach-lock-db-test.ts
import { PrismaClient } from '@prisma/client';

// The postal address must be set so the only thing that can stop the send is the lock (set before lib/email loads).
process.env.OUTREACH_POSTAL_ADDRESS = '1 Test Way, Testville, NY 10000';
// The Resend client needs a key to be built; the test only sends to a placeholder inbox, which is never handed to Resend.
if (!process.env.RESEND_API_KEY) process.env.RESEND_API_KEY = 're_test_not_a_real_key';

const prisma = new PrismaClient();
let failed = 0;
const check = (label: string, ok: boolean, detail?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); if (!ok) failed++; };
const EMAIL = 'outreachlocktest@test.local';

async function main() {
  const { outreachLockState, setOutreachContact, validateLockChange, OutreachLockedError, OUTREACH_LOCK_ID } = await import('../src/lib/outreach-lock');
  const { sendOutreachEmail } = await import('../src/lib/email');
  const { KEPT_TABLES, WIPED_TABLES } = await import('../src/lib/data-reset');

  await prisma.outreachContactLock.deleteMany({});
  await prisma.adminUser.deleteMany({ where: { email: EMAIL } });
  const admin = await prisma.adminUser.create({ data: { email: EMAIL, name: 'Lock Tester', passwordHash: 'x', role: 'owner' } });
  const actor = { adminId: admin.id, name: admin.name };

  check('OutreachContactLock is in KEPT_TABLES, not WIPED_TABLES', (KEPT_TABLES as readonly string[]).includes('OutreachContactLock') && !(WIPED_TABLES as readonly string[]).includes('OutreachContactLock'));

  // ── Off by default ──
  check('no row: contact is off', (await outreachLockState()).allowed === false);
  const mail = { to: 'someone@noemail.greenreserve.app', subject: 'Hello', paragraphs: ['Hi.'] };
  let err: unknown = null;
  try { await sendOutreachEmail(mail); } catch (e) { err = e; }
  check('off: sendOutreachEmail refuses with OutreachLockedError', err instanceof OutreachLockedError, String(err));
  check('off: nothing was logged as sent', (await prisma.sentMessage.count({ where: { to: mail.to } })) === 0);

  // ── The body of a change ──
  check('validate: no allowed → error', 'error' in validateLockChange({}));
  check('validate: allowed as a string → error', 'error' in validateLockChange({ allowed: 'true' }));
  check('validate: on without ALLOW → error', 'error' in validateLockChange({ allowed: true }));
  check('validate: on with allow (lower case) → error', 'error' in validateLockChange({ allowed: true, confirm: 'allow' }));
  check('validate: on with ALLOW → ok', JSON.stringify(validateLockChange({ allowed: true, confirm: 'ALLOW' })) === '{"allowed":true}');
  check('validate: off needs no word', JSON.stringify(validateLockChange({ allowed: false })) === '{"allowed":false}');

  // ── On, audited ──
  const on = await setOutreachContact(actor, true);
  check('on: changed, allowed, who and when', on.changed && on.state.allowed && on.state.changedBy === 'Lock Tester' && !!on.state.changedAt);
  const audits1 = await prisma.adminAuditLog.findMany({ where: { adminId: admin.id, action: 'outreach_contact' } });
  check('on: one audit row, before off and after on', audits1.length === 1 && (audits1[0].before as { allowed: boolean }).allowed === false && (audits1[0].after as { allowed: boolean }).allowed === true && audits1[0].targetId === OUTREACH_LOCK_ID, audits1);
  err = null;
  try { await sendOutreachEmail(mail); } catch (e) { err = e; }
  check('on: sendOutreachEmail goes through (placeholder inbox: skipped, never handed to Resend)', err === null, String(err));

  const again = await setOutreachContact(actor, true);
  check('on again: no change, no second audit row', !again.changed && (await prisma.adminAuditLog.count({ where: { adminId: admin.id, action: 'outreach_contact' } })) === 1);

  // ── Off, audited ──
  const off = await setOutreachContact(actor, false);
  check('off: changed and off', off.changed && !off.state.allowed);
  check('off: second audit row', (await prisma.adminAuditLog.count({ where: { adminId: admin.id, action: 'outreach_contact' } })) === 2);
  err = null;
  try { await sendOutreachEmail(mail); } catch (e) { err = e; }
  check('off again: refuses', err instanceof OutreachLockedError);

  // ── No change without its audit row: a failed audit write rolls the switch back ──
  let threw = false;
  try { await setOutreachContact({ adminId: 'no-such-admin', name: 'Ghost' }, true); } catch { threw = true; }
  check('audit fails (unknown admin): the change throws and contact stays off', threw && (await outreachLockState()).allowed === false);

  await prisma.adminAuditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.sentMessage.deleteMany({ where: { to: mail.to } }).catch(() => undefined);
  await prisma.adminUser.delete({ where: { id: admin.id } });
  await prisma.outreachContactLock.deleteMany({});
}

main()
  .catch(e => { console.error(e); failed++; })
  .finally(async () => {
    await prisma.$disconnect();
    console.log(failed ? `\n${failed} FAILED` : '\nall passed');
    process.exit(failed ? 1 : 0);
  });

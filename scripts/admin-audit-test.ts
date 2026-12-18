// BRAIN-1a: every admin write records who did what (and, for money, access
// and deletes, why). Two halves:
//  1. Static: every admin-gated route that writes goes through
//     lib/admin-audit.ts, or is on SKIP with the reason it needs no row.
//  2. The helper's own rules: reasons required where they must be, secrets
//     never stored, only changed fields kept.
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { needReason, redact, changedFields, REASON_ACTIONS, REASON_MIN, ACTION_LABELS } from '../src/lib/admin-audit';
import { withReason, stepUpFetch, registerStepUpHandler, registerReasonHandler } from '../src/lib/step-up-client';

let failed = 0;
const check = (label: string, ok: boolean, detail?: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail && !ok ? ' — ' + detail : ''}`); if (!ok) failed++; };

/** Routes that write but need no audit row, and why. */
const SKIP: Record<string, string> = {
  'src/app/api/admin/login/route.ts': 'sign-in (lockout counters only)',
  'src/app/api/admin/logout/route.ts': 'sign-out',
  'src/app/api/admin/forgot-password/route.ts': 'no session: emails a reset link',
  'src/app/api/admin/set-password/route.ts': 'no session: invite-link password set',
  'src/app/api/admin/set-password/check/route.ts': 'no session, read-only: says what a set-password link is (changes nothing; refusals are security events)',
  'src/app/api/admin/employees/preview/route.ts': 'read-only: draws the setup email for the Add dialog (saves and sends nothing; ../route POST audits the add)',
  'src/app/api/admin/bootstrap/route.ts': 'no session: creates the very first admin',
  'src/app/api/admin/ask/route.ts': 'read-only AI answers',
  'src/app/api/admin/security/ask/route.ts': 'read-only AI answers (the security checker’s Ask)',
  'src/app/api/admin/assistant/route.ts': 'read-only AI answers (owner only; no write tool exists)',
  'src/app/api/admin/support-agent/turn/route.ts': 'owner-only read-only support agent; no transcripts stored (start and delete are audited in ../route)',
  'src/app/api/admin/course-documents/upload/route.ts': 'upload permit only; ../record audits',
  'src/app/api/admin/company-documents/upload/route.ts': 'upload permit only; ../route POST audits',
  'src/app/api/admin/company-documents/[id]/route.ts': 'relabel and rename are audited in lib/company-documents-ops.ts (updateDocument)',
  'src/app/api/cam/login/route.ts': 'owner sign-in: OwnerSession rows are the record',
  'src/app/api/cam/device/route.ts': 'owner device approval: OwnerDevice rows are the record',
  'src/app/api/cam/step-up/route.ts': 'owner re-confirmation: OwnerSession.stepUpAt is the record',
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith('route.ts') ? [p] : []; });
}
const routes = [...walk('src/app/api/admin'), ...walk('src/app/api/cam'), 'src/app/api/preview/send/route.ts'];
const writes = routes.filter(f => /export (async function|const) (POST|PATCH|PUT|DELETE)\b/.test(readFileSync(f, 'utf8')));
check('found the admin write routes', writes.length >= 40, String(writes.length));
for (const f of writes) {
  const src = readFileSync(f, 'utf8');
  const audited = src.includes("from '@/lib/admin-audit'");
  check(`${f} ${SKIP[f] ? 'skipped: ' + SKIP[f] : 'is audited'}`, audited || !!SKIP[f]);
  if (audited) check(`${f} never writes the audit table directly`, !/adminAuditLog\.create/.test(src));
}
for (const f of Object.keys(SKIP)) check(`SKIP entry still exists: ${f}`, writes.includes(f), 'remove it from SKIP');

// The helper.
check('refund needs a reason', needReason('refund', {})?.status === 400);
check('a too-short reason is refused', needReason('refund', { reason: 'x' })?.status === 400);
check(`a ${REASON_MIN}+ character reason passes`, needReason('refund', { reason: 'frost closure' }) === null);
check('a routine action needs none', needReason('note_add', {}) === null);
for (const a of ['refund', 'retry_charge', 'cancel_booking', 'employee_role', 'employee_deactivate', 'course_archive', 'course_offline', 'inquiry_delete', 'expense_delete'])
  check(`${a} is a reason action`, REASON_ACTIONS.has(a));
const r = redact({ name: 'x', passwordHash: 'h', tempPassword: 'p', nested: { otpCode: '123', ok: 1 }, card: '4242' }) as Record<string, unknown>;
check('secrets are hidden', r.passwordHash === '[hidden]' && r.tempPassword === '[hidden]' && (r.nested as Record<string, unknown>).otpCode === '[hidden]' && r.card === '[hidden]');
const deep = redact({ a: { b: { c: { d: { e: { password: 'x' } } } } } });
check('too-deep values are dropped, never stored raw', !JSON.stringify(deep).includes('"x"'), JSON.stringify(deep));
const z = redact({ zipCode: '10990', code: '123456' }) as Record<string, unknown>;
check('a zip code is kept; a bare code is hidden', z.zipCode === '10990' && z.code === '[hidden]');
check('ordinary fields stay', r.name === 'x' && (r.nested as Record<string, unknown>).ok === 1);
const d = changedFields({ a: 1, b: 2, c: null }, { a: 1, b: 3, c: null });
check('only changed fields are kept', JSON.stringify(d) === JSON.stringify({ before: { b: 2 }, after: { b: 3 } }));

// The client retry carries the reason in the body, or on the URL when there is none.
const [u1, i1] = withReason('/api/admin/archive-course', { method: 'POST', body: JSON.stringify({ courseId: 'c1' }) }, 'frost');
check('retry adds the reason to a JSON body', u1 === '/api/admin/archive-course' && JSON.parse(String(i1?.body)).reason === 'frost' && JSON.parse(String(i1?.body)).courseId === 'c1');
const [u2] = withReason('/api/admin/goals?id=g1', { method: 'DELETE' }, 'set by mistake');
check('retry adds ?reason= when there is no body', u2 === '/api/admin/goals?id=g1&reason=set+by+mistake', u2);
for (const a of REASON_ACTIONS) check(`${a} has a plain-words label`, !!ACTION_LABELS[a]);

// The client flow, both orders a route can ask in: reason then second factor
// (Company docs delete spends its fresh check last), and second factor then reason.
async function flow(order: 'reason_first' | 'step_up_first') {
  let confirmed = false; const calls: string[] = []; let asked = { reason: 0, stepUp: 0 };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string) => {
    const hasReason = String(input).includes('reason=');
    const need = order === 'reason_first'
      ? (!hasReason ? 'reason' : !confirmed ? 'step_up' : 'ok')
      : (!confirmed ? 'step_up' : !hasReason ? 'reason' : 'ok');
    calls.push(need);
    if (need === 'reason') return new Response(JSON.stringify({ code: 'reason_required', label: 'Delete' }), { status: 400 });
    if (need === 'step_up') return new Response(JSON.stringify({ code: 'step_up' }), { status: 403 });
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  registerStepUpHandler(async () => { asked.stepUp++; confirmed = true; return true; });
  registerReasonHandler(async () => { asked.reason++; return 'filed twice'; });
  try { return { status: (await stepUpFetch('/api/admin/company-documents?id=d1', { method: 'DELETE' })).status, calls, asked }; }
  finally { globalThis.fetch = realFetch; registerStepUpHandler(null); registerReasonHandler(null); }
}
(async () => {
  const a = await flow('reason_first');
  check('reason first, then confirm: both asked once and the delete goes through', a.status === 200 && a.asked.reason === 1 && a.asked.stepUp === 1, JSON.stringify(a));
  const b = await flow('step_up_first');
  check('confirm first, then reason: both asked once and it goes through', b.status === 200 && b.asked.reason === 1 && b.asked.stepUp === 1, JSON.stringify(b));
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})();

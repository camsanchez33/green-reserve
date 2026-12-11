import { NextRequest, NextResponse } from 'next/server';
import { freshStepUpRequired } from '@/lib/admin-session';
import { auditAdmin } from '@/lib/admin-audit';
import { securityEvent } from '@/lib/security-events';
import { checkerSession, decisionRefusal, decideIncident } from '@/lib/security-checker';

// SECURITY-CHECKER: Approve on an "Approve fix" item. Owner only, with a FRESH second factor (asked again each time).
// It is only RECORDED for a person to do: nothing changes on its own. Audited and a security event.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { session, deny } = await checkerSession();
  if (deny) return deny;
  const { id } = await params;
  // A refused decision must not spend the owner's confirm, so the step-up is checked last, right before it.
  const refused = await decisionRefusal(id);
  if (refused) return refused;
  const stepUp = await freshStepUpRequired(session);
  if (stepUp) {
    await securityEvent(req, { kind: 'step_up_failed', surface: 'owner', email: session.email, accountId: session.adminId, detail: 'security checker approve, no fresh confirm' });
    return stepUp;
  }
  const r = await decideIncident(id, 'approved', session);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  await auditAdmin(session, { action: 'security_fix_approve', targetType: 'security_incident', targetId: id, after: { decision: 'approved' }, detail: r.proposal });
  await securityEvent(req, { kind: 'checker_decision', surface: 'owner', email: session.email, accountId: session.adminId, detail: `approved ${id}` });
  return NextResponse.json({ ok: true });
}

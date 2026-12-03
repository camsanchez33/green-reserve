import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveDashboardSession, STAFF_FORBIDDEN } from '@/lib/session';
import { sessionSetupLanding } from '@/lib/setup-landing';

export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Staff don't have an operator profile — return a synthetic payload that
  // satisfies the dashboard's emailVerified / onboardingStep checks so staff
  // sessions are never bounced to /dashboard/verify or /dashboard/onboarding.
  // Onboarding v2 (behind SETUP_V2_ON, lib/setup-landing): setupLanding 'setup' sends an owner or manager of a v2
  // course not yet live to /dashboard/setup, 'dashboard' keeps a v2 course on the dashboard whatever
  // onboardingStep says; absent (switch off, or an older course) leaves the pages' old rule as it was.
  const setupLanding = await sessionSetupLanding(session);
  if (session.isStaff) {
    return NextResponse.json({ email: session.email, emailVerified: true, onboardingStep: 3, ...(setupLanding ? { setupLanding } : {}) });
  }

  const operator = await prisma.courseOperator.findUnique({
    where: { id: session.operatorId! },
    select: { id: true, email: true, name: true, emailVerified: true, onboardingStep: true },
  });
  // Only when there is one, so with the switch off the answer is exactly what it was.
  return NextResponse.json(operator && setupLanding ? { ...operator, setupLanding } : operator);
}

export async function PATCH() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.isStaff) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });

  const op = await prisma.courseOperator.findUnique({ where: { id: session.operatorId! } });
  if (!op) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const updated = await prisma.courseOperator.update({
    where: { id: session.operatorId! },
    data: { onboardingStep: Math.max(op.onboardingStep, 2) },
  });
  return NextResponse.json({ onboardingStep: updated.onboardingStep });
}

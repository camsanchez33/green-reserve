import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { setupV2Switch } from '@/lib/onboarding-switch';
import { redeemSetupLink, recipientHasPassword } from '@/lib/setup-link';

// Onboarding v2 (Build 2026-12-03, lanes/build.md "Onboarding v2 — build plan"), PR 3: the setup link's first
// door, called by the public /setup page (PR 4) with the token from the emailed URL. No session. 404 while
// SETUP_V2_ON is off.
//
// lib/setup-link does the work: the per-address failure limit, the same reads for every token, one answer
// (SETUP_LINK_FAILED, 400) for every refusal, a security event for every open and refusal. On a working link this
// answers only what the page needs: the course's name, the recipient's first name, whether they are choosing a
// password for the first time, and (SETUP-LINK-CODE, Cam 2026-12-07) where the code will go, masked
// ("j•••@course.com": the first character and the domain, never the address), and whether this browser has already
// typed a right code for this link lately (its proof cookie), so a reload goes back to the password form.
// Opening never sends a code: link scanners and prefetchers open links. Never the course id, the token or anything
// else. The token is never logged.

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!setupV2Switch.isOn()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  const r = await redeemSetupLink(req, body?.token);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  const [course, person, hasPassword] = await Promise.all([
    prisma.course.findUnique({ where: { id: r.courseId }, select: { name: true } }),
    'operatorId' in r.recipient
      ? prisma.courseOperator.findUnique({ where: { id: r.recipient.operatorId }, select: { name: true } })
      : prisma.courseStaff.findUnique({ where: { id: r.recipient.staffId }, select: { name: true } }),
    recipientHasPassword(r.courseId, r.recipient),
  ]);
  return NextResponse.json({
    courseName: course?.name ?? '',
    firstName: (person?.name ?? '').trim().split(/\s+/)[0] ?? '',
    firstPassword: !hasPassword,
    email: r.maskedEmail,
    codeVerified: r.codeVerified,
  });
}

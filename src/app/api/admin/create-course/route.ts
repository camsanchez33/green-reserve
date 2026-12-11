import { NextRequest, NextResponse } from 'next/server';
import { switchOnWherePriced } from '@/lib/pricing-switch';
import { prisma } from '@/lib/prisma';
import { dollarsToCents, dollarsToCentsOr0 } from '@/lib/money';
import { randomBytes } from 'crypto';
import { slugFromName, uniqueCourseSlug, unusablePasswordHash } from '@/lib/course-create';
import { sendDashboardSetupEmail } from '@/lib/email';
import { assertMayEmailCourse, OutreachLockedError } from '@/lib/outreach-lock';
import { issueSetupLink, SETUP_LINK_DAYS } from '@/lib/operator-setup';
import { resolveAdminSession, requireRole, MANAGER_PLUS, areaGate } from '@/lib/admin-session';
import { withAudit } from '@/lib/admin-audit';

const MONTHS = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export async function GET(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'pipeline');
  if (noArea) return noArea;
  // MP-2d: GET is a slug-existence oracle and the nav hides Manual build at MANAGER_PLUS.
  if (!requireRole(session, MANAGER_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const slug = new URL(req.url).searchParams.get('slug') || '';
  if (!slug) return NextResponse.json({ available: false });
  const exists = await prisma.course.findUnique({ where: { slug }, select: { id: true } });
  return NextResponse.json({ available: !exists });
}

async function createCourse(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'pipeline');
  if (noArea) return noArea;
  if (!requireRole(session, MANAGER_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  try {
    const body = await req.json();
    const {
      courseName, courseType, address, city, state, zipCode, phone, website,
      contactName, contactEmail: rawContactEmail, contactPhone,
      holes, par, hasMemberPricing, hasResidentPricing,
      slug: requestedSlug, inquiryId,
      // Fee seed
      seedWeekdayFee, seedWeekendFee, seedCartFee, seedWalkingAllowed,
      seedTwilightFee, seedSeasonOpen, seedSeasonClose,
      seedResidentWeekday, seedResidentWeekend, seedResidentNote,
      seedMemberAdvanceDays, seedStarterTierName, seedStarterTierFee,
      seedGuestRate, seedPackagesNote,
      // Schedule seed (from O2 details sheet)
      seedFirstTeeTime, seedLastTeeTime, seedIntervalMinutes, seedDaysOpen,
      seedHoles, seedDescription,
    } = body;

    if (!courseName || !contactName || !rawContactEmail || !contactPhone) {
      return NextResponse.json({ error: 'Course name, contact name, contact email, and contact phone are required' }, { status: 400 });
    }
    const contactEmail = String(rawContactEmail).trim().toLowerCase();

    // Cam 2026-10-27: a course made here without an inquiry is marked built by hand,
    // so it never reads as an orphan and the orphan sweep leaves it alone.
    const fromInquiry = inquiryId ? !!(await prisma.courseInquiry.findUnique({ where: { id: String(inquiryId) }, select: { id: true } })) : false;
    // OUTREACH-LOCK: this route always emails the course its set-your-password link; a course from an inquiry that
    // never engaged gets it only while contact is on. Refused before anything is made.
    if (fromInquiry) {
      try { await assertMayEmailCourse(String(inquiryId)); } catch (err) { if (err instanceof OutreachLockedError) return NextResponse.json({ error: err.message }, { status: 409 }); throw err; }
    }

    const existing = await prisma.courseOperator.findUnique({ where: { email: contactEmail } });
    if (existing) return NextResponse.json({ error: 'An operator with this email already exists' }, { status: 409 });

    const baseSlug = requestedSlug
      ? String(requestedSlug).toLowerCase().replace(/[^a-z0-9-]/g, '').replace(/^-|-$/g, '') ||
        slugFromName(courseName)
      : slugFromName(courseName);
    const slug = await uniqueCourseSlug(baseSlug);

    // Build description: use sheet description first, then any notes overflow
    const notesLines: string[] = [];
    if (seedTwilightFee != null && seedTwilightFee > 0) notesLines.push(`Twilight rate: $${seedTwilightFee}`);
    if (seedSeasonOpen) notesLines.push(`Season opens: ${MONTHS[parseInt(seedSeasonOpen)] || seedSeasonOpen}`);
    if (seedSeasonClose) notesLines.push(`Season closes: ${MONTHS[parseInt(seedSeasonClose)] || seedSeasonClose}`);
    if (seedResidentNote) notesLines.push(`Resident verification: ${seedResidentNote}`);
    if (seedGuestRate != null && seedGuestRate > 0) notesLines.push(`Guest-of-resort rate: $${seedGuestRate}`);
    if (seedPackagesNote) notesLines.push(`Resort packages: ${seedPackagesNote}`);
    const description = seedDescription
      ? String(seedDescription) + (notesLines.length > 0 ? '\n\n[Notes]\n' + notesLines.map((n: string) => '• ' + n).join('\n') : '')
      : notesLines.length > 0
        ? '[Setup Notes]\n' + notesLines.map((n: string) => '• ' + n).join('\n')
        : '';

    // A random password nobody is told — the owner chooses theirs from the setup link (lib/operator-setup).
    const hashed = await unusablePasswordHash();
    const verificationToken = randomBytes(32).toString('hex');

    const operator = await prisma.courseOperator.create({
      data: {
        email: contactEmail,
        password: hashed,
        name: contactName,
        phone: contactPhone,
        emailVerified: true,
        verificationToken,
        onboardingStep: 1,
        course: {
          create: {
            slug,
            name: courseName,
            type: courseType || 'public',
            address: address || '',
            city: city || '',
            state: state || '',
            zipCode: zipCode || '',
            phone: phone || '',
            website: website || '',
            holes: holes ? Number(holes) : (seedHoles ? Number(seedHoles) : 18),
            par: par ? Number(par) : 72,
            description,
            hasMemberPricing: hasMemberPricing || courseType === 'semi-private',
            hasResidentPricing: hasResidentPricing || (courseType === 'municipal' && !!seedResidentWeekday),
            memberAdvanceDays: seedMemberAdvanceDays ? Number(seedMemberAdvanceDays) : 14,
            active: false,
            builtByHand: !fromInquiry,
          },
        },
      },
      include: { course: { select: { id: true } } },
    });

    const courseId = operator.course?.[0]?.id ?? null;

    // If this was created from an inquiry, mark it
    if (fromInquiry && courseId) {
      await prisma.courseInquiry.update({
        where: { id: String(inquiryId) },
        data: { builtCourseId: courseId, status: 'building' },
      }).catch(() => {});
    }

    // Create seed TeeTimeSchedule if fee data provided
    let seedScheduleCreated = false;
    if (courseId && seedWeekdayFee != null && seedWeekendFee != null) {
      const daysArr = Array.isArray(seedDaysOpen) && seedDaysOpen.length > 0
        ? seedDaysOpen.map(Number)
        : [0, 1, 2, 3, 4, 5, 6];
      // The generated tee sheet plays a standard round, not the course's total
      // hole count — a 27/36-hole course still tees off 18 at a time.
      const courseTotalHoles = holes ? Number(holes) : (seedHoles ? Number(seedHoles) : 18);
      const scheduleHoles = courseTotalHoles === 9 ? 9 : 18;
      await prisma.teeTimeSchedule.create({
        data: {
          courseId,
          tierName: 'standard',
          daysOfWeek: daysArr,
          startTime: seedFirstTeeTime || '07:00',
          endTime: seedLastTeeTime || '17:30',
          intervalMinutes: seedIntervalMinutes ? Number(seedIntervalMinutes) : 10,
          holes: scheduleHoles,
          // MP-3 B2d: TeeTimeSchedule money is cents; seeds are dollars.
          greenFeeWeekdayCents: dollarsToCentsOr0(seedWeekdayFee),
          greenFeeWeekendCents: dollarsToCentsOr0(seedWeekendFee),
          cartFeeCents: dollarsToCentsOr0(seedCartFee),
          walkingAllowed: seedWalkingAllowed !== false,
          residentRateWeekdayCents: dollarsToCents(seedResidentWeekday as number),
          residentRateWeekendCents: dollarsToCents(seedResidentWeekend as number),
        },
      });
      seedScheduleCreated = true;
    }

    // Create starter membership tier (semi-private)
    let seedTierCreated = false;
    if (courseId && seedStarterTierName) {
      await prisma.membershipTier.create({
        data: {
          courseId,
          name: seedStarterTierName,
          // MP-3 B2a: tier money is cents. (The greenFeeWeekday above is a
          // TeeTimeSchedule field and is still dollars — different model.)
          annualFeeCents: dollarsToCentsOr0(seedStarterTierFee),
          advanceBookingDays: seedMemberAdvanceDays ? Number(seedMemberAdvanceDays) : 14,
        },
      });
      seedTierCreated = true;
    }
    // Switch on each kind of price the build wrote (lib/pricing-switch) — e.g. a resident seed on a non-municipal course.
    if (courseId) await switchOnWherePriced(courseId);

    // Cam 2026-10-27: the one "set your password" email — no password in it or in this response.
    let emailError: string | null = null;
    try {
      await sendDashboardSetupEmail({ operatorName: contactName, operatorEmail: contactEmail, courseName, setupUrl: await issueSetupLink(operator.id), pageReady: false, linkDays: SETUP_LINK_DAYS });
    } catch (e) {
      emailError = e instanceof Error ? e.message : 'unknown error';
      console.error('Set-your-password email failed:', e);
    }

    return NextResponse.json({
      success: true, slug, sentTo: contactEmail, emailSent: !emailError, emailError, courseId, operatorId: operator.id,
      seedScheduleCreated, seedTierCreated,
      notesItems: notesLines,
    });

  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// BRAIN-1a: a course built by hand is recorded.
export const POST = withAudit(createCourse, body => ({ action: 'course_create', targetType: 'course', targetId: String(body.slug ?? body.name ?? '') }));

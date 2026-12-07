import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { centsToDollarsOr0 } from '@/lib/money';
import { normalizeDbCourse } from '@/lib/normalize-course';
import { ciContains } from '@/lib/like-exact';
import { bookingOpenedClause } from '@/lib/booking-open';

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const q = searchParams.get('q') || undefined;
  const type = searchParams.get('type') || undefined;
  const state = searchParams.get('state') || undefined;
  const featured = searchParams.get('featured') === '1' || undefined;

  // Only real, live, onboarded courses are shown to golfers. Courses still in
  // the inquiry/build pipeline (draft/building) aren't bookable yet, so they
  // shouldn't appear in search — a course card that dead-ends at checkout is
  // worse than not listing it at all.
  // TEST-2: a test course never lists.
  const where: Record<string, unknown> = { active: true, liveStatus: 'live', city: { not: '' }, archivedAt: null, isTest: false, AND: [bookingOpenedClause()] };
  if (type) where.type = type;
  if (state) where.state = state;
  if (featured) where.featured = true;
  if (q) {
    where.OR = [
      { name: ciContains(q) },
      { city: ciContains(q) },
      { state: ciContains(q) },
    ];
  }

  const dbCourses = await prisma.course.findMany({
    where,
    include: { schedules: { where: { active: true }, select: { greenFeeWeekdayCents: true, walkingAllowed: true, walkingWeekend: true } } },
    orderBy: [{ featured: 'desc' }, { rating: 'desc' }],
  });

  const normalized = dbCourses.map(c => {
    // MP-3 B2d: schedules are cents; the course list shows a "from $X" price, so convert here.
  const cheapestCents = c.schedules.length > 0 ? Math.min(...c.schedules.map((s: { greenFeeWeekdayCents: number }) => s.greenFeeWeekdayCents)) : 0;
  const cheapest = centsToDollarsOr0(cheapestCents);
    return normalizeDbCourse(c, cheapest);
  });

  return NextResponse.json(normalized);
}

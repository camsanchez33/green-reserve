import { CANCELLATION_HOURS_MAX } from '@/lib/settings-validation';
import { NextRequest, NextResponse, after } from 'next/server';
import { prisma } from '@/lib/prisma';
import { courseToWire, courseMoneyFromWire } from '@/lib/course-wire';
import { resolveAdminSession, requireRole, MANAGER_PLUS, SUPPORT_PLUS, areaGate } from '@/lib/admin-session';
import { logSettingsChanged } from '@/lib/course-timeline';
import { auditAdmin, changedFields } from '@/lib/admin-audit';
import { checkNameAddress, checkAddressChange } from '@/lib/course-identity';
import { renamedSlug } from '@/lib/course-identity-db';
import { syncStatementName } from '@/lib/statement-name-sync';
import { US_TIMEZONES } from '@/lib/course-time';
import { windowHorizonDays, generateForLongerWindow, ADMIN_WINDOW_FIELDS, touchesWindow } from '@/lib/window-generation';

// A longer booking window generates its new days after the response (lib/window-generation: a 120 s budget).
export const maxDuration = 150;

// GET /api/admin/course-settings?courseId=X — full course record for the admin editor
export async function GET(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'courses');
  if (noArea) return noArea;
  // MP-2c: findUnique with no select ships the whole Course row, stripeAccountId included.
  if (!requireRole(session, SUPPORT_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const courseId = req.nextUrl.searchParams.get('courseId');
  if (!courseId) return NextResponse.json({ error: 'Missing courseId' }, { status: 400 });
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // MP-3 B2b: cents at rest, dollars on the wire — the admin settings form
  // was not changed and still reads dollar field names.
  return NextResponse.json(courseToWire(course));
}

export async function PATCH(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'courses');
  if (noArea) return noArea;
  if (!requireRole(session, MANAGER_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json();
  const { courseId, ...rest } = body;
  if (!courseId) return NextResponse.json({ error: 'Missing courseId' }, { status: 400 });

  // Same whitelist the operator's own Settings page can edit.
  const allowed = [
    // COURSE-IDENTITY (Cam 2026-12-07): name, full address, time zone and phone, from the course page and the
    // Pipeline course view; checked like the owner's own edit, recorded by auditAdmin below.
    'name','phone','website','description','address','city','state','zipCode','timezone',
    'holes','par','yardage','slope','courseRating','type',
    'hasMemberPricing','memberAdvanceDays',
    'hasResidentPricing','residentCounty','residentState','residentProofRequired',
    'walkingAllowed','walkingNote','cartRequired',
    'cancellationHours','rainCheckPolicy','publicAdvanceDays',
    'dresscode','minPlayers','maxPlayers',
    // rangeBallsFree is not here: it only follows the bucket list (lib/range-buckets withRangeFlag), never a client.
    'hasDrivingRange','drivingRangeType','hasPuttingGreen','hasShortGameArea',
    'hasProShop','proShopPhone','restaurantType','hasCartGirl','hasLessons','hasClubRental',
    'hasPushCartRental','hasBagStorage','hasLockerRoom','hasGpsCarts',
    'hasRestaurant','hasBar','hasSnackBar',
    'hasTournaments','tournamentFrequency','hasCaddies','caddieType','caddieNote',
    'amenities',
  ];
  const data: Record<string, unknown> = {};
  for (const key of allowed) {
    if (key in rest) data[key] = rest[key];
  }
  const identityNow = await prisma.course.findUnique({ where: { id: courseId }, select: { name: true, address: true, city: true, state: true, zipCode: true, active: true, firstWentLiveAt: true, shopTaxOn: true } });
  if (!identityNow) return NextResponse.json({ error: 'Course not found.' }, { status: 404 });
  const identity = checkNameAddress(rest, identityNow);
  if (!identity.ok) return NextResponse.json({ error: identity.error }, { status: 400 });
  // COURSE-IDENTITY, sales tax: the same rule as the owner's own edit (lib/course-identity checkAddressChange).
  const addr = checkAddressChange(identityNow, identity.data, rest.confirmTaxAddress);
  if (!addr.ok) return NextResponse.json({ error: addr.error, ...(addr.confirm ? { confirm: addr.confirm } : {}) }, { status: addr.status });
  Object.assign(data, identity.data);
  if ('timezone' in data && !US_TIMEZONES.some(z => z.id === data.timezone)) return NextResponse.json({ error: 'Pick a US time zone from the list.' }, { status: 400 });
  if ('phone' in data) data.phone = String(data.phone ?? '').trim().slice(0, 40);
  // The booking link follows a new name only while the course has never gone live (lib/course-identity), and only
  // when the name really changed: a form that sends the same name back never moves the link.
  if (typeof data.name === 'string' && data.name !== identityNow.name) {
    const slug = await renamedSlug(prisma, courseId, data.name);
    if (slug) data.slug = slug;
  }
  // AUDIT-1: the same limit as the course's own Settings — every booking copies this window, and the
  // crons read only tee dates up to the longest one ahead (lib/cron-windows).
  if ('cancellationHours' in data) {
    const h = Number(data.cancellationHours);
    if (!Number.isInteger(h) || h < 0 || h > CANCELLATION_HOURS_MAX) return NextResponse.json({ error: `The cancellation window must be a whole number of hours from 0 to ${CANCELLATION_HOURS_MAX} (14 days).` }, { status: 400 });
    data.cancellationHours = h;
  }

  // A-05 item 4c (full mirror, no drift) — every admin-side edit here is
  // logged to the course timeline so the operator's change history stays
  // honest even when Cam makes the fix on the phone with them.
  const keys = Object.keys(data);
  // MP-3 B2b: money arrives in dollars under its old field names and is
  // mapped to the *Cents columns here. Deliberately out of the allowlist so a
  // raw dollar value can never be written straight into a cents column.
  const money = courseMoneyFromWire(body);
  // BRAIN-1a: the audit record covers the money columns too.
  const allKeys = [...keys, ...Object.keys(money)];
  const before = allKeys.length > 0
    ? await prisma.course.findUnique({ where: { id: courseId }, select: Object.fromEntries(allKeys.map(k => [k, true])) })
    : null;
  Object.assign(data, money);
  const horizonBefore = touchesWindow(ADMIN_WINDOW_FIELDS, data) ? await windowHorizonDays(courseId) : null;
  const updated = await prisma.course.update({ where: { id: courseId }, data });
  // STATEMENT-NAME: as the owner's own rename (lib/statement-name-sync): follows only a name GreenReserve set; never throws.
  if (typeof data.name === 'string' && data.name !== identityNow.name) await syncStatementName({ id: courseId }, { renamed: true });
  // A window made longer gets its new days now, not at 03:00 UTC (only if it grew; only this course).
  if (horizonBefore != null) { const id = updated.id; after(() => generateForLongerWindow(id, horizonBefore)); }

  if (before) {
    const changes = keys
      .filter(k => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify(data[k]))
      .map(k => ({ field: k, from: (before as Record<string, unknown>)[k], to: data[k] }));
    if (changes.length > 0) await logSettingsChanged(courseId, changes, session.name);
    const pick = (o: Record<string, unknown>) => Object.fromEntries(allKeys.map(k => [k, o[k]]));
    const diff = changedFields(pick(before as Record<string, unknown>), pick(updated as unknown as Record<string, unknown>));
    if (Object.keys(diff.after).length > 0) await auditAdmin(session, { action: 'course_settings', targetType: 'course', targetId: courseId, courseId, ...diff });
  }

  return NextResponse.json(updated);
}

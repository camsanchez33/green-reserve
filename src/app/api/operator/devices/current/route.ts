import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { DEVICE_COOKIE, DEFAULT_DEVICE_NAME, adoptSignedInBrowser, currentDevice, deviceCookieOptions, counterDeviceName, markDeviceInstalled, nameCurrentDevice } from '@/lib/operator-device';
import { markCounterDeviceInstalled, readCounterDevice } from '@/lib/counter-device';
import { COUNTER_DEVICE_COOKIE } from '@/lib/counter-session';

// DEVICE-NAMES (Cam 2026-12-07): the device this browser is, for the ribbon and the one-time "Name this device" step.
// GET: { name, needsName, suggestion } — name '' when this browser is no device of this course (nothing shows). A browser
// signed in before this shipped, with no device cookie at all, gets its device here once (adoptSignedInBrowser).
// POST { name } names or renames it; POST { skip: true } stores the browser ("Chrome on Mac") or "This device".
// Owner or staff: a login may only ever name the device it is on now. Naming never blocks the dashboard.
// #802: GET ?app=1 (the page runs as the installed app) and POST { installed: true } (the browser's own install was just
// accepted here) record that THIS device has the app: its counter device on a paired tablet, else its dashboard device
// (lib/operator-device markDeviceInstalled). Only ever the device this browser is, for this session's course; a label.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = requirePermission(session, 'sheet.view'); if (denied) return denied;
  // A paired counter tablet takes its counter device's name (COUNTER-MODE part 3: the counter device cookie, this course only).
  if (req.nextUrl.searchParams.get('app') === '1') await noteInstalled(req, session);
  const counter = await counterDeviceName(req, session.courseId);
  if (counter) return NextResponse.json({ name: counter, needsName: false, suggestion: '', counter: true });
  if (session.counter) return NextResponse.json({ name: '', needsName: false, suggestion: '' }); // never starts a dashboard device
  const d = await currentDevice(session, req.cookies.get(DEVICE_COOKIE)?.value);
  if (d) return NextResponse.json({ name: d.name, needsName: !d.name, suggestion: d.browser || DEFAULT_DEVICE_NAME });
  // Signed in before device names shipped (no device cookie at all): start its device now, once (lib/operator-device).
  const adopted = await adoptSignedInBrowser(req, session);
  if (!adopted) return NextResponse.json({ name: '', needsName: false, suggestion: DEFAULT_DEVICE_NAME });
  const res = NextResponse.json({ name: '', needsName: true, suggestion: adopted.device.browser || DEFAULT_DEVICE_NAME });
  res.cookies.set(DEVICE_COOKIE, adopted.token, deviceCookieOptions());
  return res;
}

export async function POST(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = requirePermission(session, 'sheet.view'); if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { name?: unknown; skip?: unknown; installed?: unknown } | null;
  if (body?.installed === true) return NextResponse.json({ success: await noteInstalled(req, session) });
  // A counter tablet's name is set where it was paired (Team → Counters), never from the ribbon at the counter.
  if (session.counter) return NextResponse.json({ error: 'A counter tablet is named by the owner in Team → Counters.' }, { status: 403 });
  const r = await nameCurrentDevice(req, session, req.cookies.get(DEVICE_COOKIE)?.value, { name: body?.name, skip: body?.skip });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ success: true, name: r.device.name });
}

/** This browser has the app: its counter device when it is this course's paired tablet, else its dashboard device. */
async function noteInstalled(req: NextRequest, session: NonNullable<Awaited<ReturnType<typeof resolveDashboardSession>>>): Promise<boolean> {
  const tablet = await readCounterDevice(req.cookies.get(COUNTER_DEVICE_COOKIE)?.value, new Date(), { courseId: session.courseId });
  if (tablet) { if (!tablet.installedAt) await markCounterDeviceInstalled(tablet.id); return true; }
  if (session.counter) return false; // a counter session never marks a dashboard device
  return markDeviceInstalled(session, req.cookies.get(DEVICE_COOKIE)?.value);
}

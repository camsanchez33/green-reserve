import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission, ACTIVE_COURSE_COOKIE } from '@/lib/session';
import { pairCounterDevice, canPairDevices, readCounterDevice, revokeCounterDevice } from '@/lib/counter-device';
import { requireAgreementCurrent } from '@/lib/agreement-required';
import { counterModeOn, TABLETS_OFF } from '@/lib/counter-mode';
import { COUNTER_DEVICE_COOKIE, COUNTER_SESSION_COOKIE, CLEAR_COOKIE, counterDeviceCookieOptions } from '@/lib/counter-session';
import { pairedCounterPin } from '@/lib/setup-devices';
import { DEVICE_COOKIE, releaseDeviceForCounter } from '@/lib/operator-device';

// COUNTER-MODE part 3 (Cam 2026-12-07): "Make this a counter tablet for <counter>". The course OWNER, signed in on the
// tablet itself, pairs this browser to one of the course's counters (COUNTER-DEVICES-OWNER: no staff login, a manager
// included, can). The device's token goes into an httpOnly cookie and nowhere else (never in the body, never logged),
// and the owner's own sign-in is taken off this browser in the same answer, so the tablet shows only the PIN pad from
// now on (the owner's other devices stay signed in). If this browser was already one of this course's counter devices,
// that pairing is removed first (one browser, one live pairing). Pairing writes a new_device security event
// (lib/counter-device); a removed earlier pairing writes access_changed.
//
// #802 (Beast 2026-12-18, "it gives them that pin and then that is officially signed in on that device"): the same
// call, from setup's "What is this device?", also
//   - records whether this device has the app (`installed`: the page runs as the installed app, or the browser's own
//     install was just accepted here), a label on the owner's device list;
//   - with `pin: 'shared'`, hands this counter's shared PIN to THIS answer once: a counter with no shared PIN gets one;
//     with `pin: 'new'` the counter's PIN is reset (the old one stops), or made. Without `pin` nothing about PINs changes. The PIN is made only after the pairing stands, goes only to the
//     owner's own request (the session above, owner only), never into a log, an event or the device's cookie, and
//     the answer is no-store. A counter that keeps its PIN answers `pinKept` and no PIN. If the PIN can't be made the
//     pairing still stands and `pinError` says so (the owner gives one from Team → Counters on their own device);
//   - removes this browser from the owner's own dashboard devices (it is a counter now), with its event.
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = requirePermission(session, 'settings.edit'); if (denied) return denied;
  if (!canPairDevices(session)) return NextResponse.json({ error: 'Only the course owner can set up a counter tablet.' }, { status: 403 });
  // Part 4b final review (2026-12-09): not while counter mode is off (lib/counter-mode); pairCounterDevice refuses too.
  if (!counterModeOn()) return NextResponse.json({ error: TABLETS_OFF }, { status: 409 });
  const blocked = await requireAgreementCurrent(session.courseId); if (blocked) return blocked;
  const body = (await req.json().catch(() => null)) as { counterId?: unknown; name?: unknown; installed?: unknown; pin?: unknown } | null;

  const earlier = await readCounterDevice(req.cookies.get(COUNTER_DEVICE_COOKIE)?.value, new Date(), { courseId: session.courseId });
  const r = await pairCounterDevice(req, session, { counterId: String(body?.counterId ?? ''), name: typeof body?.name === 'string' ? body.name : '', installed: body?.installed === true });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  if (earlier) await revokeCounterDevice(req, session, earlier.id);
  await releaseDeviceForCounter(req, session, req.cookies.get(DEVICE_COOKIE)?.value);
  const pin = body?.pin === 'shared' || body?.pin === 'new' ? await pairedCounterPin(req, session, String(body?.counterId ?? ''), body.pin === 'new') : {};

  const res = NextResponse.json({ success: true, redirect: '/dashboard/counter', counter: r.counterName, ...pin }, { headers: NO_STORE });
  res.cookies.set(COUNTER_DEVICE_COOKIE, r.token, counterDeviceCookieOptions());
  // Sign the owner out of THIS browser only: the tablet must not stay an owner's dashboard.
  res.cookies.set('gr_operator', '', CLEAR_COOKIE);
  res.cookies.set(ACTIVE_COURSE_COOKIE, '', CLEAR_COOKIE);
  res.cookies.set(COUNTER_SESSION_COOKIE, '', CLEAR_COOKIE);
  return res;
}

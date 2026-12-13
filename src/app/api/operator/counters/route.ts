import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission, STAFF_FORBIDDEN, type ResolvedSession } from '@/lib/session';
import { requireAgreementCurrent } from '@/lib/agreement-required';
import { createCounter, archiveCounter, addCounterPerson, resetCounterPin, deactivateCounterPerson, type NewPerson, type CounterKind, type CounterTab } from '@/lib/counter-pin';
import { revokeCounterDevice, readCounterDevice } from '@/lib/counter-device';
import { countersFromSetupOnce, listCounters } from '@/lib/counter-admin';
import { COUNTER_DEVICE_COOKIE } from '@/lib/counter-session';
import { counterModeOn } from '@/lib/counter-mode';

// COUNTER-MODE part 3 (Cam 2026-12-07): Team → Counters. The course OWNER's alone (COUNTER-MODE point 5 and
// COUNTER-DEVICES-OWNER): a staff login gets 403 whatever its permissions, and so does a counter session (always
// isStaff, even for a manager's or the owner's PIN). The libs check owner-only again on every write.
//   GET  → { counters, people, candidates, madeFromSetup }   the first GET with no counters at all makes them from setup
//   POST { action, ... }:
//     add_counter     { name, kind, takesCash, overnightCashCents, tabs }
//     archive_counter { counterId }          its devices and shared PIN stop at once
//     add_pin         { kind: 'shared', counterId } | { kind: 'person', name?, counterId?, staffId?, operatorId? }
//     reset_pin       { personId }           the old PIN stops at once
//     remove_pin      { personId }
//     remove_device   { deviceId }           the tablet stops on its next request; its session ends with it
// add_pin and reset_pin answer { pin } ONCE (COUNTER-PINS: shown once). The body is no-store and nothing logs it.
// Writes need the current Operator Agreement, like Team's.
export const dynamic = 'force-dynamic';

async function owner(): Promise<{ error: NextResponse } | { session: ResolvedSession }> {
  const session = await resolveDashboardSession();
  if (!session) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const denied = requirePermission(session, 'settings.edit'); if (denied) return { error: denied };
  if (session.isStaff || !session.operatorId) return { error: NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 }) };
  return { session };
}

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: NextRequest) {
  const g = await owner(); if ('error' in g) return g.error;
  const made = await countersFromSetupOnce(g.session.courseId);
  const here = await readCounterDevice(req.cookies.get(COUNTER_DEVICE_COOKIE)?.value, new Date(), { courseId: g.session.courseId });
  // Part 4b final review (2026-12-09): tabletsOn = counter mode is switched on (lib/counter-mode); off, no tablet is paired.
  return NextResponse.json({ ...(await listCounters(g.session.courseId, here?.id ?? null)), madeFromSetup: made, tabletsOn: counterModeOn() }, { headers: NO_STORE });
}

export async function POST(req: NextRequest) {
  const g = await owner(); if ('error' in g) return g.error;
  const { session } = g;
  const blocked = await requireAgreementCurrent(session.courseId); if (blocked) return blocked;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const fail = (r: { status: number; error: string }) => NextResponse.json({ error: r.error }, { status: r.status, headers: NO_STORE });

  switch (b.action) {
    case 'add_counter': {
      const r = await createCounter(session, {
        name: str(b.name), kind: str(b.kind) as CounterKind, takesCash: b.takesCash !== false,
        overnightCashCents: typeof b.overnightCashCents === 'number' ? b.overnightCashCents : 0,
        tabs: (Array.isArray(b.tabs) ? b.tabs.filter(t => typeof t === 'string') : []) as CounterTab[], // createCounter keeps only known tabs
      });
      return r.ok ? NextResponse.json({ success: true, counterId: r.counterId }) : fail(r);
    }
    case 'archive_counter': {
      const r = await archiveCounter(req, session, str(b.counterId));
      return r.ok ? NextResponse.json({ success: true }) : fail(r);
    }
    case 'add_pin': {
      const input: NewPerson = b.kind === 'shared'
        ? { kind: 'shared', counterId: str(b.counterId) }
        : { kind: 'person', name: str(b.name), counterId: str(b.counterId) || null, staffId: str(b.staffId) || null, operatorId: str(b.operatorId) || null };
      const r = await addCounterPerson(req, session, input);
      return r.ok ? NextResponse.json({ success: true, personId: r.personId, pin: r.pin }, { headers: NO_STORE }) : fail(r);
    }
    case 'reset_pin': {
      const r = await resetCounterPin(req, session, str(b.personId));
      return r.ok ? NextResponse.json({ success: true, personId: r.personId, pin: r.pin }, { headers: NO_STORE }) : fail(r);
    }
    case 'remove_pin': {
      const r = await deactivateCounterPerson(req, session, str(b.personId));
      return r.ok ? NextResponse.json({ success: true }) : fail(r);
    }
    case 'remove_device': {
      const r = await revokeCounterDevice(req, session, str(b.deviceId));
      return r.ok ? NextResponse.json({ success: true }) : fail(r);
    }
    default:
      return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  }
}

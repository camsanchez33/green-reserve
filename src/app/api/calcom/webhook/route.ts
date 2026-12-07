// CAL-1 — Cal.com booking webhook. Turns a course's Cal.com booking into the
// inquiry's discovery Call, so /admin shows it exactly as it showed calls
// booked on the Google grid. Register in Cal.com → Settings → Developer →
// Webhooks: this URL, triggers Booking Created / Rescheduled / Cancelled, and
// the same secret as CALCOM_WEBHOOK_SECRET.
//
// Emails are Cal.com's job in this mode (it confirms to both sides), so none
// are sent here. Every branch answers 200 once the signature is good: a 4xx
// makes Cal.com retry a payload that will never apply (a test ping, a booking
// made straight on Cal.com without an invite link).
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyCalcomSignature, calcomCreatedBy } from '@/lib/calcom';
import { defaultAgenda, parseJson } from '@/lib/inquiry-call';
import { ALIVE_STATUSES, CALL_STATUSES } from '@/lib/inquiry-status';
import { ciEquals } from '@/lib/like-exact';
import {
  readCalcomAnswers, briefFromAnswers, fillEmpty, fillContact, readCalcomName, readCalcomPhone, bookingNote, BOOKING_NOTE_AUTHOR, filledLine, demoFilledKeys,
  type CalcomBrief, type CalcomName,
} from '@/lib/calcom-answers';

type Attendee = { name?: string; firstName?: string; lastName?: string; email?: string; phoneNumber?: string | null };
type Payload = {
  uid?: string;
  videoCallData?: { url?: string } | null;
  startTime?: string;
  endTime?: string;
  attendees?: Attendee[];
  /** Cal.com's own fields (name: a string, or { firstName, lastName } when the Name field is split; email;
   *  attendeePhoneNumber) and the booking questions, each a bare value or { label, value, isHidden }. */
  responses?: Record<string, unknown>;
  /** Older Cal.com shapes of the same answers (src/lib/calcom-answers readCalcomAnswers). */
  userFieldsResponses?: Record<string, unknown>;
  customInputs?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  rescheduleUid?: string;
};

/**
 * What went wrong, for the log, without what was being saved: a Prisma error's message carries the whole create or
 * update call (the booker's name, phone, email and answers), so only its class and code are ever logged.
 */
function errTag(err: unknown): string {
  const e = err && typeof err === 'object' ? err as { name?: unknown; code?: unknown } : {};
  const name = typeof e.name === 'string' ? e.name.slice(0, 80) : 'Error';
  return typeof e.code === 'string' ? `${name} ${e.code.slice(0, 20)}` : name;
}

const fmtWhen = (d: Date) => d.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

async function timeline(inquiryId: string, status: string, text: string) {
  await prisma.inquiryStatusEvent.create({
    data: { inquiryId, fromStatus: status, toStatus: status, trigger: 'course', actorName: text },
  }).catch(err => console.error('Cal.com timeline event failed:', errTag(err)));
}

/** Inquiries data: who booked, for the Calls tab. Business contact the course gave Cal.com. */
function attendeeOf(p: Payload): { attendeeName: string | null; attendeeEmail: string | null } {
  const a = p.attendees?.[0] ?? {};
  const email = (a.email || '').trim().toLowerCase().slice(0, 200);
  return { attendeeName: readCalcomName(p).name.slice(0, 120).trim() || null, attendeeEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null };
}

/**
 * The meeting link Cal.com made for the video call. Only https; anything else is dropped. Never
 * payload.location: an event type can let the attendee type that, and the Join button must not be theirs.
 */
function meetingUrlOf(p: Payload): string | null {
  const meta = p.metadata?.videoCallUrl;
  for (const v of [p.videoCallData?.url, typeof meta === 'string' ? meta : '']) {
    if (typeof v !== 'string' || !v.trim()) continue;
    try { const u = new URL(v.trim()); if (u.protocol === 'https:') return u.toString().slice(0, 500); } catch { /* not a link */ }
  }
  return null;
}

/**
 * Cal.com booking questions (docs/CALCOM.md) → the inquiry's call brief: only the fields still empty, never what
 * admin or the inquiry form filled (lib/calcom-answers fillEmpty). The role goes on the inquiry only when the booker
 * IS its contact (same email), and on the booker's own contact row when that row has none (a course in outreach
 * shows its contacts). A note that cannot go in "They wrote" is kept as a page note. Who booked (Cal.com's Name and
 * Phone number fields) fills the same way: the inquiry's first/last name and phone when they are empty and the
 * booker is its contact, and the booker's own contact row where its name or phone is empty. A phone from a booking
 * never counts as agreeing to texts. Filling only empties, it is safe to repeat on a
 * reschedule. A failure is logged, not thrown: the call matters more than the answers, which admin can still
 * fill in on the page.
 */
async function applyAnswers(inquiryId: string, status: string, b: CalcomBrief, attendeeEmail: string, who: { name: CalcomName; phone: string }): Promise<void> {
  if (!Object.keys(b).length && !who.name.name && !who.phone) return;
  try {
    const cur = await prisma.courseInquiry.findUnique({
      where: { id: inquiryId },
      select: { email: true, courseName: true, city: true, state: true, website: true, contactTitle: true, additionalNotes: true, firstName: true, lastName: true, contactName: true, phone: true },
    });
    if (!cur) return;
    const email = attendeeEmail.trim();
    const bookerIsPrimary = !!email && email.toLowerCase() === cur.email.trim().toLowerCase();
    const patch = { ...fillEmpty(cur, b, { bookerIsPrimary }), ...fillContact(cur, who, { bookerIsPrimary }) };
    if (Object.keys(patch).length) await prisma.courseInquiry.update({ where: { id: inquiryId }, data: patch });
    // A note the course wrote on the booking when "They wrote" already holds other words: kept as a page note
    // (support and up, like "They wrote"), once — a reschedule repeating it adds nothing.
    const note = bookingNote(cur, b);
    const noted = note && !(await prisma.pipelineNote.findFirst({ where: { inquiryId, body: note, authorName: BOOKING_NOTE_AUTHOR }, select: { id: true } }))
      ? !!(await prisma.pipelineNote.create({ data: { inquiryId, body: note, authorName: BOOKING_NOTE_AUTHOR } }))
      : false;
    const roled = b.role && email ? (await prisma.courseContact.updateMany({ where: { inquiryId, email: ciEquals(email), role: '' }, data: { role: b.role } })).count : 0;
    // Where these came from: admin reading the brief can tell the course's own answers from research.
    // The booker's own contact row (a course in outreach): its phone and name, where it has none.
    const phoned = who.phone && email ? (await prisma.courseContact.updateMany({ where: { inquiryId, email: ciEquals(email), phone: '' }, data: { phone: who.phone } })).count : 0;
    const named = who.name.name && email ? (await prisma.courseContact.updateMany({ where: { inquiryId, email: ciEquals(email), name: '' }, data: { name: who.name.name } })).count : 0;
    const line = filledLine([...Object.keys(patch), ...(roled ? ['contactRole'] : []), ...(phoned ? ['contactPhone'] : []), ...(named ? ['contactRowName'] : []), ...(noted ? ['note'] : [])]);
    if (line) await timeline(inquiryId, status, line);
  } catch (err) {
    console.error('Cal.com booking answers not saved:', errTag(err));
  }
}

/** The number for the call: the booking's (lib/calcom-answers readCalcomPhone), else the one already on record. */
function phoneOf(p: Payload, fallback: string): string {
  return readCalcomPhone(p) || String(fallback).replace(/[^0-9+()\-. x]/g, '').trim().slice(0, 40);
}

export async function POST(req: NextRequest) {
  // Trimmed: a trailing newline pasted into Vercel made every signature fail.
  const secret = process.env.CALCOM_WEBHOOK_SECRET?.trim();
  if (!secret) {
    console.error('CALCOM_WEBHOOK_SECRET not set');
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 });
  }
  const raw = await req.text();
  if (!verifyCalcomSignature(raw, req.headers.get('x-cal-signature-256'), secret)) {
    return NextResponse.json({ error: 'Webhook signature invalid' }, { status: 400 });
  }

  let body: { triggerEvent?: string; payload?: Payload };
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ignored: 'unparseable' }); }
  const event = body.triggerEvent ?? '';
  const p = body.payload ?? {};
  const uid = typeof p.uid === 'string' ? p.uid : '';

  if (event === 'BOOKING_CANCELLED') {
    if (!uid) return NextResponse.json({ ignored: 'no uid' });
    const call = await prisma.call.findFirst({
      where: { createdBy: calcomCreatedBy(uid), outcome: 'scheduled' },
      select: { id: true, scheduledAt: true, inquiry: { select: { id: true, status: true } } },
    });
    if (!call) return NextResponse.json({ ignored: 'no matching call' });
    await prisma.call.update({ where: { id: call.id }, data: { outcome: 'cancelled', completedAt: new Date() } });
    if (call.inquiry) await timeline(call.inquiry.id, call.inquiry.status, `Course cancelled the call set for ${fmtWhen(call.scheduledAt)} (Cal.com)`);
    return NextResponse.json({ ok: true });
  }

  if (event !== 'BOOKING_CREATED' && event !== 'BOOKING_RESCHEDULED') {
    return NextResponse.json({ ignored: event || 'no triggerEvent' });
  }

  const start = p.startTime ? new Date(p.startTime) : null;
  const end = p.endTime ? new Date(p.endTime) : null;
  if (!uid || !start || Number.isNaN(start.getTime())) return NextResponse.json({ ignored: 'no uid or start' });
  const durationMin = end && !Number.isNaN(end.getTime()) ? Math.max(5, Math.round((end.getTime() - start.getTime()) / 60_000)) : 30;

  const token = typeof p.metadata?.invite === 'string' ? p.metadata.invite : '';
  // The booking questions' answers (docs/CALCOM.md), cleaned; filled into the brief below where it is empty.
  const brief = briefFromAnswers(readCalcomAnswers(p));
  // Everything defaultAgenda reads — its type has these optional, so a
  // narrower select would compile and silently mark answered items open.
  const INQ_SELECT = {
    id: true, status: true, phone: true, detailsJson: true, needsJson: true,
    greenFeeRange: true, teeTimesPerDay: true, currentBookingMethod: true,
    hasResidentPricing: true, hasMemberPricing: true, hasCaddies: true, callSkippedReason: true,
  } as const;
  let inq = /^[a-f0-9]{48}$/.test(token)
    ? await prisma.courseInquiry.findUnique({ where: { callInviteToken: token }, select: INQ_SELECT })
    : null;

  // FB-1: the /for-courses thanks page links the plain Cal.com booker (no
  // invite token — a per-inquiry link there leaked which courses were already
  // in the pipeline). Such a booking is matched by the attendee's email, but
  // only when that picks out exactly ONE live inquiry submitted in the last 30
  // days — anything ambiguous is left for Cam to attach by hand, as before.
  // Not for reschedules: those carry the original booking's metadata.
  // Inquiries data (Cam 2026-11-17): a course in OUTREACH (a lead, any age) is matched too — by its own
  // email or any of its contacts' — so a course we emailed that books on the plain link lands on its own
  // page instead of opening a second, pending inquiry. The open-inquiry match runs first and wins as
  // before (a course that also filled in the form books against that inquiry); only when it finds nothing
  // are leads looked at. Each step: exactly one match or none.
  if (!inq && !token && !p.rescheduleUid) {
    const email = (p.attendees?.[0]?.email || '').trim().toLowerCase();
    if (email) {
      const matches = await prisma.courseInquiry.findMany({
        where: {
          email: ciEquals(email),
          status: { in: [...ALIVE_STATUSES] },
          createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
        },
        select: INQ_SELECT,
        take: 2,
      });
      if (matches.length === 1) inq = matches[0];
      if (matches.length === 0) {
        const leads = await prisma.courseInquiry.findMany({
          where: { status: 'lead', OR: [{ email: ciEquals(email) }, { contacts: { some: { email: ciEquals(email) } } }] },
          select: INQ_SELECT,
          take: 2,
        });
        if (leads.length === 1) inq = leads[0];
      }
    }
  }

  // CAL-2 (review): a closed inquiry does not get a Call row from a stale link.
  // Cal.com has already put the booking in Cam's calendar, so say so on the
  // timeline rather than dropping it silently.
  if (inq && !(CALL_STATUSES as readonly string[]).includes(inq.status)) {
    await timeline(inq.id, inq.status, `Course booked ${fmtWhen(start)} on Cal.com, but this inquiry is ${inq.status} — not added as a call. Cancel it in Cal.com if it should not happen.`);
    return NextResponse.json({ ignored: `inquiry ${inq.status}` });
  }

  // Idempotent: Cal.com retries, and a retry of an applied booking is a no-op.
  const already = await prisma.call.findFirst({ where: { createdBy: calcomCreatedBy(uid) }, select: { id: true } });
  if (already) return NextResponse.json({ ok: true, duplicate: true });

  // The call this booking replaces: the rescheduled Cal.com booking, else the
  // inquiry's current scheduled discovery call (a course re-booking fresh).
  const previous = await prisma.call.findFirst({
    where: {
      outcome: 'scheduled',
      OR: [
        ...(p.rescheduleUid ? [{ createdBy: calcomCreatedBy(p.rescheduleUid) }] : []),
        // Only a call that came FROM Cal.com is ever moved by it — never one
        // an admin scheduled by hand (review: the course's booking used to take
        // that over, and a later Cal.com cancel then cancelled the admin's call).
        ...(inq ? [{ inquiryId: inq.id, kind: 'discovery', createdBy: { startsWith: 'calcom:' } }] : []),
      ],
    },
    orderBy: { scheduledAt: 'desc' },
    select: { id: true, scheduledAt: true, inquiryId: true, phone: true },
  });

  const inquiryId = inq?.id ?? previous?.inquiryId ?? null;
  if (!inquiryId) {
    // UI-H-1 (HOMEPAGE_SPEC.md §4.2): a demo booked straight from the homepage
    // (/demo → Cal.com, tagged metadata.source=homepage) — or any fresh Cal.com
    // booking that matches no inquiry — opens a pending inquiry with its call,
    // so it shows in admin instead of living only in Cam's calendar. Only a new
    // booking (never a reschedule, never an invite-token booking), and inquiry
    // + call + timeline are one transaction: the uid check above is what makes
    // a Cal.com retry a no-op, and it only holds once the Call exists.
    if (event !== 'BOOKING_CREATED' || token || p.rescheduleUid) return NextResponse.json({ ignored: 'no invite metadata' });
    const who = p.attendees?.[0] ?? {};
    const email = (who.email || '').trim().slice(0, 200);
    if (!email) return NextResponse.json({ ignored: 'no attendee email' });
    // First and last as the booker typed them when Cal.com's Name field is split; else the one name, split.
    const { firstName, lastName, name } = readCalcomName(p);
    const fromHome = p.metadata?.source === 'homepage';
    const phone = phoneOf(p, '');
    // The booking is never lost to its answers: if the inquiry cannot be made with them (something in them the
    // database refuses), it is made without them and the failure logged, rather than a 500 Cal.com retries forever.
    const openDemo = (a: CalcomBrief) => prisma.$transaction(async tx => {
      const inquiry = await tx.courseInquiry.create({
        data: {
          firstName, lastName, contactName: name || email, contactTitle: a.role ?? '', email, phone,
          courseName: a.courseName ?? '', address: '', city: a.city ?? '', state: a.state ?? '', zipCode: '', courseType: '', lookingFor: [],
          website: a.website ?? '',
          source: 'Demo booking',
          // "They wrote" on the brief: the course's own words when it gave any, else how this inquiry came to be.
          // The Cal.com booking IS the intake (the inquiry form only shows while Cal.com is off), so never imply a form was skipped (Cam 2026-12-07).
          additionalNotes: a.notes ?? `Booked a call on Cal.com${fromHome ? ' from the homepage' : ''}. They left no notes.`,
        },
        select: { id: true, status: true },
      });
      const call = await tx.call.create({
        data: { kind: 'discovery', inquiryId: inquiry.id, scheduledAt: start, durationMin, direction: 'we_call', phone, bookedByCourse: true, createdBy: calcomCreatedBy(uid), ...attendeeOf(p), meetingUrl: meetingUrlOf(p) },
        select: { id: true },
      });
      await tx.inquiryStatusEvent.create({
        data: { inquiryId: inquiry.id, fromStatus: inquiry.status, toStatus: inquiry.status, trigger: 'course', actorName: `Booked a demo for ${fmtWhen(start)} on Cal.com${fromHome ? ' from the homepage' : ''}` },
      });
      const filled = filledLine(demoFilledKeys(a));
      if (filled) await tx.inquiryStatusEvent.create({ data: { inquiryId: inquiry.id, fromStatus: inquiry.status, toStatus: inquiry.status, trigger: 'course', actorName: filled } });
      return { inquiry: inquiry.id, call: call.id };
    });
    const made = await openDemo(brief).catch(async err => {
      if (!Object.keys(brief).length) throw err;
      console.error('Cal.com demo booking: inquiry not made with its answers, making it without them:', errTag(err));
      return openDemo({});
    });
    return NextResponse.json({ ok: true, created: made.call, inquiry: made.inquiry });
  }
  const status = inq?.status ?? (await prisma.courseInquiry.findUnique({ where: { id: inquiryId }, select: { status: true } }))?.status ?? '';
  // A move keeps the number already on the call unless Cal.com sends a new one.
  const phone = phoneOf(p, previous?.phone || inq?.phone || '');
  // Only an inquiry that can still take a call: a reschedule on the plain link reaches the inquiry through the
  // call it moves (inq is null then), so a course closed since booking must not have its brief written to.
  if ((CALL_STATUSES as readonly string[]).includes(status)) await applyAnswers(inquiryId, status, brief, p.attendees?.[0]?.email || '', { name: readCalcomName(p), phone: readCalcomPhone(p) });

  if (previous) {
    await prisma.call.update({
      where: { id: previous.id },
      // A move keeps who booked unless Cal.com names someone; the meeting link is the new booking's.
      data: { scheduledAt: start, durationMin, phone, createdBy: calcomCreatedBy(uid), ...(p.attendees?.[0]?.email || p.attendees?.[0]?.name ? attendeeOf(p) : {}), meetingUrl: meetingUrlOf(p) },
    });
    await timeline(inquiryId, status, `Course moved the call to ${fmtWhen(start)} (Cal.com)`);
    return NextResponse.json({ ok: true, moved: previous.id });
  }

  const agendaKeys = inq ? defaultAgenda(inq, parseJson(inq.detailsJson, null), parseJson(inq.needsJson, null)) : [];
  const created = await prisma.call.create({
    data: {
      kind: 'discovery', inquiryId, scheduledAt: start, durationMin, direction: 'we_call', phone,
      agendaJson: JSON.stringify(agendaKeys), bookedByCourse: true, createdBy: calcomCreatedBy(uid),
      ...attendeeOf(p), meetingUrl: meetingUrlOf(p),
    },
    select: { id: true },
  });
  await timeline(inquiryId, status, `Course booked a call for ${fmtWhen(start)} (Cal.com)`);
  return NextResponse.json({ ok: true, created: created.id });
}

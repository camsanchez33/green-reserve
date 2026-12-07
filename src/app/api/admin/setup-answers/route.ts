import { NextRequest, NextResponse } from 'next/server';
import { resolveAdminSession, requireRole, SUPPORT_PLUS, areaGate } from '@/lib/admin-session';
import { setupAnswers, goLivePreview, parseOpensAt, type StripeFacts } from '@/lib/setup-answers';
import { stripe } from '@/lib/stripe';

// SETUP-ANSWERS (Cam 2026-12-07): what the admin Setup steps card shows when a row is opened, and what the Set live
// review shows before anything is sent. Reads only; nothing here changes a course or sends an email.
//
// Gate: the Courses area, support and up. That is the gate of /api/admin/course-detail, course-settings and
// course-documents, which already return everything here (and more); a viewer, or a login without the Courses
// area, gets what they got before: the steps and their states (/api/admin/course-setup) and the look link
// (/api/admin/course-look).
//
// GET ?courseId=                 { courseId, sections }: plain rows per step or page (lib/setup-answers). The Stripe
//                                rows are status only: never the account id, a bank detail or a person's details.
// GET ?courseId=&part=golive     the go-live email exactly as Set live would send it now (subject, text and HTML from
//                                the same builder, the same short-or-tour rule, and who it goes to), and what goes live.
export async function GET(req: NextRequest) {
  const session = await resolveAdminSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const noArea = areaGate(session, 'courses');
  if (noArea) return noArea;
  if (!requireRole(session, SUPPORT_PLUS)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const courseId = req.nextUrl.searchParams.get('courseId');
  if (!courseId) return NextResponse.json({ error: 'Missing courseId' }, { status: 400 });

  if (req.nextUrl.searchParams.get('part') === 'golive') {
    // OPENS-LATER: the picker's time (an ISO instant), so the email shown says the time that will be sent.
    const preview = await goLivePreview(courseId, new Date(), parseOpensAt(req.nextUrl.searchParams.get('opensAt')));
    return preview ? NextResponse.json(preview) : NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  // Only the four status facts leave this function; the account object is never returned.
  const stripeAccount = async (accountId: string): Promise<StripeFacts> => {
    const a = await stripe.accounts.retrieve(accountId);
    return { details_submitted: a.details_submitted, charges_enabled: a.charges_enabled, payouts_enabled: a.payouts_enabled, capabilities: { card_payments: a.capabilities?.card_payments ?? null } };
  };
  const answers = await setupAnswers(courseId, { stripeAccount });
  return answers ? NextResponse.json(answers) : NextResponse.json({ error: 'Not found' }, { status: 404 });
}

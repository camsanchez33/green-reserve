import { NextRequest, NextResponse } from 'next/server';
import { stripe } from '@/lib/stripe';
import { resolveDashboardSession, STAFF_FORBIDDEN } from '@/lib/session';
import { prisma } from '@/lib/prisma';
import { stripeFrom, stripeReturnUrl } from '@/lib/stripe-return';
import { stampStripeStep } from '@/lib/setup-stripe-step';
import { createAccountWithStatementName } from '@/lib/statement-name-sync';

const CAPABILITIES = {
  card_payments: { requested: true },
  transfers: { requested: true },
} as const;

export async function GET(req: NextRequest) {
  try {
    // Allow-listed (lib/stripe-return): onboarding, setup (onboarding v2's frame), else settings.
    const from = stripeFrom(req.nextUrl.searchParams.get('from'));
    // SD-9: this was findFirst over the operator's courses with no ordering.
    // Settings resolves the ACTIVE course from the switcher cookie, so a
    // two-course operator clicking Connect on course B could attach the Stripe
    // account to course A. Same resolver as every other dashboard route now.
    const session = await resolveDashboardSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (session.isStaff) return NextResponse.json({ error: STAFF_FORBIDDEN }, { status: 403 });

    const course = await prisma.course.findUnique({ where: { id: session.courseId } });
    if (!course) return NextResponse.json({ error: 'No course' }, { status: 404 });

    if (!process.env.NEXT_PUBLIC_URL) {
      return NextResponse.json({ error: 'Server misconfigured: NEXT_PUBLIC_URL is not set.' }, { status: 500 });
    }

    let accountId = course.stripeAccountId;

    if (!accountId) {
      // STATEMENT-NAME: created with the name golfers will see on their card statement (from the course name).
      const account = await createAccountWithStatementName(course, { type: 'express', capabilities: CAPABILITIES });
      accountId = account.id;
      await prisma.course.update({ where: { id: course.id }, data: { stripeAccountId: accountId } });
      // The owner started the Get paid step (lib/setup-stripe-step; never throws).
      await stampStripeStep({ id: course.id });
    } else {
      // Retrieve to check real capability state — also serves as repair path for
      // accounts created before capabilities were requested.
      const account = await stripe.accounts.retrieve(accountId);
      const capActive = account.capabilities?.card_payments === 'active';
      const isFullyActive = capActive && account.charges_enabled && account.payouts_enabled;

      if (isFullyActive) {
        if (!course.stripeAccountActive) {
          await prisma.course.update({ where: { id: course.id }, data: { stripeAccountActive: true } });
          await stampStripeStep({ id: course.id });
        }
        return NextResponse.json({ connected: true, accountId });
      }

      // Request capabilities if not yet active (no-op if already requested/pending)
      if (!capActive) {
        await stripe.accounts.update(accountId, { capabilities: CAPABILITIES });
      }
    }

    // SD-8: as above — an abandoned onboarding returns to Money, not Settings (or to the setup frame it came from).
    const accountLink = await stripe.accountLinks.create({
      account: accountId,
      refresh_url: stripeReturnUrl(process.env.NEXT_PUBLIC_URL, from, 'refresh'),
      return_url: `${process.env.NEXT_PUBLIC_URL}/api/operator/stripe/callback?accountId=${accountId}&from=${from}`,
      type: 'account_onboarding',
    });

    return NextResponse.json({ url: accountLink.url });
  } catch (e) {
    console.error('Stripe connect error:', e);
    const msg = e instanceof Error ? e.message : 'Unknown error creating Stripe Connect link.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

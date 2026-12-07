// DIGEST-FOLD (Cam 2026-12-07): when a course's Get paid step last moved, kept on its CourseSetup row
// (stripeStepAt) so the daily admin digest's "Setups stuck" counts a Stripe step as progress (lib/admin-digest
// lastSetupProgress). Nothing else reads it: Get paid's state is still Course.stripeAccountActive and Stripe itself.
//
// Stamped where the step moves: the owner starts Stripe's form (api/operator/stripe/connect makes the account), comes
// back from it (api/operator/stripe/callback), or Stripe switches the account's payments on or off (the
// account.updated webhook, only when the flag really changes: Stripe sends that event for many other reasons).
// A course with no CourseSetup row (every course before onboarding v2) has nothing to stamp. Never throws: a
// timestamp must not fail a Stripe return or make Stripe retry a webhook.
import { prisma } from './prisma';
import type { Prisma } from '@prisma/client';

export async function stampStripeStep(course: Prisma.CourseWhereInput, at: Date = new Date()): Promise<void> {
  try {
    await prisma.courseSetup.updateMany({ where: { course }, data: { stripeStepAt: at } });
  } catch (err) {
    console.error(JSON.stringify({ ev: 'setup.stripe_step.stamp_failed', error: err instanceof Error ? err.message : String(err) }));
  }
}

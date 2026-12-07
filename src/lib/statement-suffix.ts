// STATEMENT-NAME (Cam 2026-12-07): the suffix a card charge on a course's account carries ("TEE TIME", "PRO SHOP"…),
// from the one map in lib/statement-name. Sent ONLY when the course's Stripe account is known to hold a short name
// (Course.statementPrefix, written by lib/statement-name-sync): a suffix on an account with no name of its own has
// nothing to follow, and a charge must never fail over wording. Never throws: any doubt means no suffix, and the
// charge goes out exactly as it did before.
//
// Card payments only (Stripe ignores nothing here: every caller is a card or card-reader PaymentIntent).
// Idempotency: the suffix is part of the request Stripe compares under an idempotency key. The two paths that can
// share one key (the cutoff hold cron and a late cancel racing it) ask for the same kind, 'hold'.
import { prisma } from './prisma';
import { STATEMENT_SUFFIX, type ChargeKind } from './statement-name';

export async function statementSuffix(kind: ChargeKind | undefined, connectedAccountId: string | null | undefined): Promise<{ statement_descriptor_suffix?: string }> {
  if (!kind || !connectedAccountId) return {};
  try {
    const course = await prisma.course.findFirst({ where: { stripeAccountId: connectedAccountId }, select: { statementPrefix: true } });
    return course?.statementPrefix ? { statement_descriptor_suffix: STATEMENT_SUFFIX[kind] } : {};
  } catch (err) {
    console.error(JSON.stringify({ ev: 'statement_name.suffix_lookup_failed', error: err instanceof Error ? err.message : String(err) }));
    return {};
  }
}

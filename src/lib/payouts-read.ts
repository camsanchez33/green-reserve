// Money rework (Cam 2026-10-19): the course's own Stripe payouts and balance, READ ONLY. One reader for Money →
// Payouts (GET /api/operator/stripe/payouts) and the dashboard assistant's get_payouts tool (lib/birdie/tools), so
// the two can never disagree. The caller checks money.payouts; the course is always the session's.
import { prisma } from './prisma';

export type PayoutRow = { id: string; amountCents: number; currency: string; status: string; createdAt: string; arrivalDate: string; failureMessage: string | null };
export type CoursePayouts =
  | { connected: false; payouts: []; balance: null }
  | { connected: true; payouts: PayoutRow[]; next: PayoutRow | null; balance: { availableCents: number; pendingCents: number } };

/** The latest 24 payouts and the balance on the course's own connected account. Throws when Stripe can't be read. */
export async function coursePayouts(courseId: string): Promise<CoursePayouts> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { stripeAccountId: true, stripeAccountActive: true } });
  if (!course?.stripeAccountId || !course.stripeAccountActive) return { connected: false, payouts: [], balance: null };
  const opts = { stripeAccount: course.stripeAccountId };
  // Perf (cold start): the Stripe SDK loads only when payouts are read (Birdie's route imports this for one tool).
  const { stripe } = await import('./stripe');
  const [list, balance] = await Promise.all([
    stripe.payouts.list({ limit: 24 }, opts),
    stripe.balance.retrieve({}, opts),
  ]);
  const sum = (rows: { amount: number; currency: string }[]) => rows.filter(r => r.currency === 'usd').reduce((s, r) => s + r.amount, 0);
  const payouts: PayoutRow[] = list.data.map(p => ({
    id: p.id, amountCents: p.amount, currency: p.currency, status: p.status,
    createdAt: new Date(p.created * 1000).toISOString(), arrivalDate: new Date(p.arrival_date * 1000).toISOString(),
    failureMessage: p.failure_message ?? null,
  }));
  // The next one to land: the soonest payout still on its way.
  const next = payouts.filter(p => p.status === 'pending' || p.status === 'in_transit').sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate))[0] ?? null;
  return { connected: true, payouts, next, balance: { availableCents: sum(balance.available), pendingCents: sum(balance.pending) } };
}

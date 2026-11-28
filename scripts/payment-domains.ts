// WALLET-1: one-off, idempotent registration of greenreserve.app as a Stripe payment method domain,
// so Apple Pay and Google Pay show on the golfer pay pages. See src/lib/payment-domains.ts for why
// the PLATFORM account is the one that matters.
//
//   npx tsx scripts/payment-domains.ts              read only: what Stripe has now (platform)
//   npx tsx scripts/payment-domains.ts --apply      register on the platform if missing
//   npx tsx scripts/payment-domains.ts --apply --connected
//                                                  also on every connected course account (optional;
//                                                  needs DATABASE_URL to list the courses)
//
// Needs STRIPE_SECRET_KEY (live key for the live site). Moves no money. Prints no secrets.
// The same thing can be done by hand: Stripe Dashboard, Settings, Payment method domains, Add.
import Stripe from 'stripe';
import { ensurePaymentMethodDomains, paymentMethodDomainStatus } from '../src/lib/payment-domains';

async function main() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) { console.error('STRIPE_SECRET_KEY is not set.'); process.exit(1); }
  const apply = process.argv.includes('--apply');
  const connected = process.argv.includes('--connected');
  const stripe = new Stripe(key, { apiVersion: '2024-06-20' });
  console.log(`Stripe ${key.startsWith('sk_live') || key.startsWith('rk_live') ? 'LIVE' : 'TEST'} mode, ${apply ? 'apply' : 'read only'}`);

  const accounts: (string | undefined)[] = [undefined];
  if (connected) {
    const { PrismaClient } = await import('@prisma/client');
    const prisma = new PrismaClient();
    try {
      const courses = await prisma.course.findMany({ where: { stripeAccountActive: true, stripeAccountId: { not: '' } }, select: { stripeAccountId: true } });
      accounts.push(...new Set(courses.map(c => c.stripeAccountId)));
    } finally { await prisma.$disconnect(); }
  }

  let problems = 0;
  for (const acct of accounts) {
    try {
      const rows = apply ? await ensurePaymentMethodDomains(stripe, { stripeAccount: acct }) : await paymentMethodDomainStatus(stripe, { stripeAccount: acct });
      for (const r of rows) {
        console.log(JSON.stringify(r));
        if (r.applePay !== 'active') problems++;
      }
    } catch (e) {
      problems++;
      console.error(JSON.stringify({ account: acct ?? 'platform', error: e instanceof Error ? e.message : String(e) }));
    }
  }
  console.log(problems ? `${problems} domain(s) without Apple Pay active, see above.` : 'Apple Pay active on every domain listed.');
  process.exit(problems ? 1 : 0);
}

main();

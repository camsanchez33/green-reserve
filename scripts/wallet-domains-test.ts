// WALLET-1: Apple Pay / Google Pay on the golfer pay pages. The domain registration is idempotent,
// goes to the account given (Stripe-Account header) or the platform, and every golfer card path
// accepts a wallet's card exactly where it accepts a typed card.
// Run: npx tsx scripts/wallet-domains-test.ts
import { readFileSync } from 'fs';
import { ensurePaymentMethodDomains, paymentMethodDomainStatus, WALLET_DOMAINS, type DomainsClient } from '../src/lib/payment-domains';

let failed = 0;
const ok = (l: string, c: boolean) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failed++; };

type Rec = { domain_name: string; enabled: boolean; id: string; account: string; apple?: 'active' | 'inactive' };
function fakeStripe(seed: Rec[] = []) {
  const store = [...seed];
  const calls: { op: string; account?: string; idempotencyKey?: string }[] = [];
  const view = (r: Rec) => ({ id: r.id, domain_name: r.domain_name, enabled: r.enabled, apple_pay: { status: r.apple ?? 'inactive' }, google_pay: { status: r.enabled ? 'active' : 'inactive' } });
  const client = {
    paymentMethodDomains: {
      list: async (p: { domain_name?: string }, o?: { stripeAccount?: string }) => {
        calls.push({ op: 'list', account: o?.stripeAccount });
        return { data: store.filter(r => r.domain_name === p.domain_name && r.account === (o?.stripeAccount ?? 'platform')).map(view) };
      },
      create: async (p: { domain_name: string; enabled?: boolean }, o?: { stripeAccount?: string; idempotencyKey?: string }) => {
        calls.push({ op: 'create', account: o?.stripeAccount, idempotencyKey: o?.idempotencyKey });
        // Stripe verifies a new domain on create; the fake says it passed.
        const r: Rec = { domain_name: p.domain_name, enabled: p.enabled ?? true, id: `pmd_${store.length + 1}`, account: o?.stripeAccount ?? 'platform', apple: 'active' };
        store.push(r);
        return view(r);
      },
      update: async (id: string, p: { enabled?: boolean }, o?: { stripeAccount?: string }) => {
        calls.push({ op: 'update', account: o?.stripeAccount });
        const r = store.find(x => x.id === id)!;
        r.enabled = p.enabled ?? r.enabled;
        return view(r);
      },
      validate: async (id: string, _p: unknown, o?: { stripeAccount?: string }) => {
        calls.push({ op: 'validate', account: o?.stripeAccount });
        const r = store.find(x => x.id === id)!;
        r.apple = 'active';
        return view(r);
      },
    },
  } as unknown as DomainsClient;
  return { client, calls, store };
}

async function main() {
  ok('the domain golfers pay on is greenreserve.app (www redirects to it)', WALLET_DOMAINS.length === 1 && WALLET_DOMAINS[0] === 'greenreserve.app');

  // Platform: no Stripe-Account header.
  {
    const f = fakeStripe();
    const first = await ensurePaymentMethodDomains(f.client);
    ok('platform: a missing domain is created', first[0].action === 'created' && f.store.length === 1);
    ok('…with no Stripe-Account header', f.calls.every(c => c.account === undefined));
    ok('…and an idempotency key', f.calls.find(c => c.op === 'create')?.idempotencyKey === 'pmd-platform-greenreserve.app');
    const before = f.calls.length;
    const second = await ensurePaymentMethodDomains(f.client);
    ok('platform: a second run creates nothing (idempotent)', second[0].action === 'already' && f.store.length === 1 && f.calls.slice(before).every(c => c.op === 'list'));
  }

  // Connected account: the Stripe-Account header on every call.
  {
    const f = fakeStripe([{ domain_name: 'greenreserve.app', enabled: true, id: 'pmd_platform', account: 'platform', apple: 'active' }]);
    const r = await ensurePaymentMethodDomains(f.client, { stripeAccount: 'acct_123' });
    ok('connected: registered on that account, not satisfied by the platform record', r[0].action === 'created' && r[0].account === 'acct_123' && f.store.filter(s => s.account === 'acct_123').length === 1);
    ok('…every call carries the Stripe-Account header', f.calls.length > 0 && f.calls.every(c => c.account === 'acct_123'));
    ok('…with its own idempotency key', f.calls.find(c => c.op === 'create')?.idempotencyKey === 'pmd-acct_123-greenreserve.app');
    await ensurePaymentMethodDomains(f.client, { stripeAccount: 'acct_123' });
    ok('connected: a second run creates nothing', f.store.filter(s => s.account === 'acct_123').length === 1);
  }

  // A disabled record is re-enabled, not duplicated.
  {
    const f = fakeStripe([{ domain_name: 'greenreserve.app', enabled: false, id: 'pmd_off', account: 'platform' }]);
    const r = await ensurePaymentMethodDomains(f.client);
    ok('a disabled domain is re-enabled in place', r[0].action === 'enabled' && r[0].id === 'pmd_off' && f.store.length === 1 && f.store[0].enabled);
    ok('…and is revalidated, so Apple Pay reports active after', r[0].applePay === 'active' && f.calls.some(c => c.op === 'validate'));
  }

  // Added by hand earlier, enabled, but Apple Pay never verified: revalidated, not left as is.
  {
    const f = fakeStripe([{ domain_name: 'greenreserve.app', enabled: true, id: 'pmd_hand', account: 'platform', apple: 'inactive' }]);
    const r = await ensurePaymentMethodDomains(f.client);
    ok('an enabled domain with Apple Pay inactive is revalidated', r[0].action === 'validated' && r[0].id === 'pmd_hand' && r[0].applePay === 'active' && f.store.length === 1);
    const before = f.calls.length;
    await ensurePaymentMethodDomains(f.client);
    ok('…and an active one is left alone (no write)', f.calls.slice(before).every(c => c.op === 'list'));
  }

  // Read-only status never writes.
  {
    const f = fakeStripe();
    const s = await paymentMethodDomainStatus(f.client);
    ok('status: reports a missing domain without creating it', !s[0].registered && f.calls.every(c => c.op === 'list') && f.store.length === 0);
  }

  // Source checks: why the platform is the account that matters, and that wallets ride the card path.
  const read = (p: string) => readFileSync(p, 'utf8');
  const golferPages = ['src/app/book/BookClient.tsx', 'src/app/checkin/[bookingId]/page.tsx', 'src/app/pay/event/[id]/page.tsx', 'src/app/pay/shop/[id]/page.tsx', 'src/app/statement/[id]/page.tsx', 'src/app/membership/[id]/page.tsx'];
  ok('every golfer pay page loads Stripe.js with the platform key and no stripeAccount (so the platform domain is the one Apple Pay checks; if this changes, register on each connected account)',
    golferPages.every(p => { const s = read(p); return s.includes('loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY') && !/stripeAccount/.test(s); }));
  const walletPages = ['src/app/book/BookClient.tsx', 'src/app/checkin/[bookingId]/page.tsx', 'src/app/pay/event/[id]/page.tsx', 'src/app/pay/shop/[id]/page.tsx'];
  ok('book, check-in, event and shop pay pages show the Apple Pay / Google Pay button', walletPages.every(p => read(p).includes('<PaymentRequestButtonElement') && read(p).includes('canMakePayment()')));

  ok('Link is off on every wallet button (registering the domain would switch it on; untested on the deferred charge)', walletPages.every(p => {
    const s = read(p); return (s.match(/stripe\.paymentRequest\(/g) ?? []).length === 1 && (s.match(/disableWallets: \['link'\]/g) ?? []).length === 1;
  }));

  const book = read('src/app/book/BookClient.tsx');
  ok('book: the wallet is offered exactly where the card form is (the course policy holds a card)', book.includes('needsCard={terms.cardAtBooking}') && /if \(!needsCard \|\| !stripe\) return;\s*const req = stripe\.paymentRequest/.test(book));
  ok('book: the wallet saves the card through the same SetupIntent, nothing charged by the wallet', book.includes('stripe.confirmCardSetup(clientSecret, { payment_method: ev.paymentMethod.id }'));

  const si = read('src/app/api/bookings/setup-intent/route.ts');
  ok('the booking SetupIntent takes card (Apple Pay and Google Pay are cards to Stripe), off-session for the deferred charge', si.includes("payment_method_types: ['card']") && si.includes("usage: 'off_session'"));
  const lib = read('src/lib/stripe.ts') + read('src/lib/event-payments.ts') + read('src/lib/shop-sales.ts');
  ok('no golfer intent switched to automatic_payment_methods (that would add Link, bank debits and the like to deferred charges)', !/automatic_payment_methods/.test(lib + si));

  const cfg = read('next.config.ts');
  ok('Permissions-Policy lets the page and Stripe.js use the Payment Request API', cfg.includes('payment=(self "https://js.stripe.com")'));
  ok('CSP allows the Stripe frames the wallet button lives in', cfg.includes('frame-src https://js.stripe.com'));

  if (failed) { console.error(`${failed} failed`); process.exit(1); }
  console.log('wallet-domains: all passed');
}

main();

// COUNTER-MODE part 4c: the Members page takes dues by card (typed, Stripe's own field) and on the card reader, at the
// listed price only, through the routes that already exist. UI only: pins that the page sends no amount, only what the
// server showed it (expectedTotalCents) and the routes' own verbs; that the buttons show for Manage members and for
// "Add members and take dues"; and that the pay route's GET lists the readers without Sell.
// Run: npx tsx scripts/members-dues-card-test.ts
import { readFileSync } from 'fs';

let failed = 0;
const check = (l: string, c: boolean) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

const ui = read('src/components/dashboard/members/DuesPay.tsx');
const card = read('src/components/dashboard/members/MemberCard.tsx');
const unpaid = read('src/components/dashboard/MemberJoin.tsx');
const route = read('src/app/api/operator/members/pay/route.ts');

check('the form calls only /api/operator/members/pay', (ui.match(/dfetch[^(]*\('([^']+)'/g) ?? []).every(m => m.includes('/api/operator/members/pay')) && ui.includes('`/api/operator/members/pay?id=${encodeURIComponent(id)}&readers=1`'));
check('it never sends an amount: no amountCents anywhere', !/amountCents/.test(ui));
check('a typed card sends the Stripe payment method and the total the server showed', ui.includes("how: 'card', paymentMethodId: paymentMethod.id, expectedTotalCents: totalCents"));
check('the reader is started with how reader and its id only', ui.includes("how: 'reader', readerId }"));
check('the reader is watched, cancelled and (test keys) simulated through PATCH status / cancel / simulate', ui.includes("action: 'status'") && /act\('cancel'\)/.test(ui) && /act\('simulate', 'ok'\)/.test(ui) && ui.includes('testMode && reader?.simulated'));
check('Stripe.js loads only when the form opens (/pure)', ui.includes("from '@stripe/stripe-js/pure'"));
check('the card field box stays light in both looks (op-keep-light), no banned classes', ui.includes('op-keep-light') && !/rounded-(xl|2xl|3xl)|font-black|tracking-widest|gradient/.test(ui));
check('the member card shows Card and Card reader beside "Paid in cash" for Add members and take dues', /Paid in cash · \$\{dollars\(owed\)\}`\}<\/button>\}\s*<DuesCardButtons inline/.test(card));
check('…and beside "Paid at the shop" for Manage members, on an active member who owes', card.includes("{m.status === 'active' && owed > 0 && <DuesCardButtons inline"));
check('Not paid yet: Card and Card reader wherever "Paid in cash" shows', unpaid.includes('{cashOk(m) && <DuesCardButtons'));
check('the pay route GET lists readers only when asked and Stripe is connected, behind the members gate', route.includes("req.nextUrl.searchParams.get('readers') === '1' && cardsReady") && route.indexOf('const g = await gate();') < route.indexOf('listReaders(g.session.courseId)'));
check('the pay route still refuses an amount from a listed-price-only login', route.includes("if (g.listedOnly && body.amountCents !== undefined)"));

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);

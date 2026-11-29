// The homepage demo copies the real tee sheet label for label (HOME-2, "it needs to actually be accurate").
// Each label below must be in the real source AND in the demo, so a change to one fails here until the other
// follows. Source-level. Pure. Run: npx tsx scripts/homepage-demo-test.ts
import { readFileSync, existsSync } from 'fs';
let failed = 0;
const check = (label: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failed++; };
const page = readFileSync('src/app/dashboard/page.tsx', 'utf8');
const rows = readFileSync('src/components/dashboard/TeeSheetRows.tsx', 'utf8');
const rail = readFileSync('src/components/OperatorSidebar.tsx', 'utf8');
const demo = readFileSync('src/components/home/TeeSheetDemo.tsx', 'utf8');
const css = readFileSync('src/app/home.module.css', 'utf8');
const globals = readFileSync('src/app/globals.css', 'utf8');

const both = (label: string, real: string, inDemo = label) => check(`"${label}" on the sheet and in the demo`, real.includes(label) && demo.includes(inDemo));
// The strip (SHEET-3, ONCOURSE-1).
for (const l of ['Players', 'On the course', 'Groups booked', 'Checked in', 'Paid', 'Not paid yet']) both(l, page, `<small>${l}</small>`);
both('spots booked', page);
// The bar, the key and the card.
for (const l of ['All on time', 'Edit group', 'Cancel booking', 'Add players', 'Open seats', 'Closed · reopen this time', 'Close a seat', 'Reopen a seat', 'Booked online', 'Phone booking', 'no card saved', 'Next up', 'Nobody is booked yet.']) both(l, page);
check('"Closed" seat cells on the sheet and in the demo', rows.includes('>Closed</span>') && demo.includes('>Closed</span>'));
for (const l of ['Grid', 'List', 'Calendar']) check(`the ${l} view on the sheet and in the demo`, page.includes(`'${l}'`) || page.includes(`>${l}<`) ? demo.includes(`>${l}<`) : false);
// The rail (DASH-D): its groups and tabs, in order.
for (const l of ['Today', 'Business', 'Course', 'Home', 'Tee sheet', 'Pro shop', 'Revenue', 'Memberships', 'Events', 'Schedule', 'Analytics', 'Team', 'Settings', 'Support']) both(l, rail, `'${l}'`);
// Colours (Cam 2026-11-29): the demo wears the dashboard's default Charcoal look, so the fills, the page, the panels and the rail
// are the dark tokens in globals.css .op-look[data-theme="dark"]; the phone's neutrals are look.ts NEUTRAL.light.
const dcss = readFileSync('src/components/home/TeeSheetDemo.module.css', 'utf8');
const looks = readFileSync('src/components/golfer/look.ts', 'utf8');
for (const [tok, cls] of [['--color-paid-fill: #24402F', '--paid: #24402F'], ['--color-owes-fill: #4A3A1A', '--owes: #4A3A1A'], ['--color-bad-fill: #4F2A23', '--bad: #4F2A23'], ['--color-page: #141414', '--page: #141414'], ['--color-ok: #7BD9A4', '--ok: #7BD9A4'], ['--color-warn: #F2C46B', '--warn: #F2C46B'], ['--color-line: rgb(255 255 255 / .09)', '--line: rgb(255 255 255 / .09)'], ['--color-card: #262626', '--panel: #262626'], ['--color-ink: #EDEDED', '--ink: #EDEDED'], ['--color-rail: #262626', 'background: #262626;']] as const) {
  check(`${cls} matches ${tok}`, globals.includes(tok) && dcss.includes(cls));
}
for (const [tok, cls] of [["bg: '#F2F2F2'", '--g-bg: #F2F2F2'], ["card: '#FFFFFF'", '--g-card: #FFFFFF'], ["ink: '#161616'", '--g-ink: #161616'], ["line: '#E4E4E4'", '--g-line: #E4E4E4']] as const) check(`the phone's ${cls} is the booking page's light token`, looks.includes(tok) && dcss.includes(cls));
check('the strip sums green fees only', demo.includes('courseShare(d, paid)') && demo.includes('courseShare(d, owes)') && demo.includes('v + g.n * d.rate'));
check('the card leaves the booking fee off unpaid and counter-paid groups', demo.includes("g.done && g.src === 'online' ? roundTotal(d, g.n) : g.n * d.rate"));
check('the header says closed before Full, as the real card', page.includes("`${panelSlot.seatsClosed} closed`") && demo.includes('closed > 0 ? `${closed} closed`'));
check('closed seats cut what the golfer phone offers', demo.includes('const free = (r: Row) => CAP - booked(r) - (r.closed ?? 0);') && demo.includes('free(r) >= st.n'));
// Cam 2026-11-11: no GreenReserve fee sentence on the homepage (the hero's "Free for your course." stays); the pro
// shop has its own section, in the register's words; the demo and screenshot course is "Wrenfield Golf Club".
const homeCopy = readFileSync('src/app/HomeContent.tsx', 'utf8');
const seed = readFileSync('scripts/screenshots/seed.ts', 'utf8');
// Cam 2026-11-28 (review): the "Free for your course" band is on NO page. Fees live on /pricing, word for word from LQ-2; the footer
// carries the one sample-course line; the header's Pricing link points at /pricing.
const pricing = readFileSync('src/app/pricing/page.tsx', 'utf8');
const featurePageSrc = readFileSync('src/app/features/[slug]/page.tsx', 'utf8');
const header = readFileSync('src/components/home/MarketingHeader.tsx', 'utf8');
check('the Free for your course band is gone from Home and the feature pages and its file is deleted', !homeCopy.includes('FreeBand') && !featurePageSrc.includes('FreeBand') && !existsSync('src/components/home/FreeBand.tsx'));
check('Pricing carries the LQ-2 sentences word for word, with the shop line only once the agreement is live', pricing.includes('No setup fee, no monthly fee, no commission on your green fees.') && pricing.includes('Golfers pay $1.50 per player on each online booking, added to your price.') && pricing.includes('Your green fee and our fee are collected in one card payment to your own Stripe account; our $1.50 per player is then passed to GreenReserve.') && pricing.includes("Stripe&apos;s standard card-processing fee applies to the payment, the same as any card you take today. GreenReserve charges you nothing on top of it.") && pricing.includes('{shopFee && <li>Pro-shop items paid by card carry a GreenReserve service fee of 1% of the items; cash carries none.</li>}') && !/only fee|keep 100|our only/i.test(pricing));
check('the header Pricing link goes to /pricing and the cost list is off the Payments page', header.includes('href="/pricing"') && !featurePageSrc.includes('1% of the dues') && !readFileSync('src/components/home/feature-pages.ts', 'utf8').includes('What it costs'));
check('"Screens show a sample course." is on no page; the footer says it once', !homeCopy.includes('Screens show') && !featurePageSrc.includes('Screens show') && readFileSync('src/components/Footer.tsx', 'utf8').includes('Product screens show a sample course; names and data are made up.'));
// Homepage redo (Cam 2026-11-18): the pro shop is one of the seven features, with its own page.
check('the pro shop is a feature with its own page', readFileSync('src/components/home/features.ts', 'utf8').includes("slug: 'pro-shop'"));
check('the register keeps its own words', ['Take cash', 'Close out'].every(l => readFileSync('src/app/dashboard/shop/page.tsx', 'utf8').includes(l)));
// Cam 2026-11-28: the sample course is the fictional "Wrenfield Golf Club" (Hollow Creek is a real club).
check('the demo and the screenshot seed are Wrenfield Golf Club, never a real club or the test course', demo.includes('Wrenfield Golf Club') && seed.includes("name: 'Wrenfield Golf Club'") && !demo.includes('GreenReserve Test Course') && !seed.includes('GreenReserve Test Course') && !demo.includes('Hollow Creek') && !seed.includes('Hollow Creek') && !seed.includes('hollow-creek'));
// Book a call (homepage redo): Cal.com's embed is tagged like /demo so the webhook says "from the homepage", never
// leaves a blank box (the /demo link until it is ready), and with Cal.com off the block keeps a Book a call button.
const calEmbed = readFileSync('src/components/home/CalEmbed.tsx', 'utf8');
const closer = readFileSync('src/components/home/HomeCloser.tsx', 'utf8');
check('the embed booking is tagged source=homepage, as /demo', calEmbed.includes("'metadata[source]': 'homepage'") && readFileSync('src/app/demo/route.ts', 'utf8').includes("'metadata[source]', 'homepage'"));
check('the embed falls back to /demo', calEmbed.includes("const fallback = '/demo';") && calEmbed.includes('href={fallback}'));
check('with Cal.com off the block keeps a Book a call button to /demo', closer.includes('calcomBookingUrl()') && closer.includes('<a className={s.btn} href="/demo">Book a call</a>'));
// Labels the product no longer has stay out of the demo.
for (const gone of ['Take cash · check in', 'Close to new bookings', 'Open to anyone', 'tee times</span>', 'No Card Required']) check(`the demo no longer says "${gone}"`, !demo.includes(gone));

// Contact us pop-up (Homepage redo 4/4): the bottom block opens it, it posts every field the public intake needs,
// and it sits centred on desktop (preflight zeroes the dialog's own auto margin).
const bottomBlock = readFileSync('src/components/home/HomeCloser.tsx', 'utf8');
const dlg = readFileSync('src/components/home/ContactDialog.tsx', 'utf8');
const inq = readFileSync('src/app/api/inquiries/route.ts', 'utf8');
const bodyAt = dlg.indexOf('body: JSON.stringify({');
const sent = bodyAt < 0 ? '' : dlg.slice(bodyAt, dlg.indexOf('}),', bodyAt)); // only the posted body, not the form state
check('the bottom block opens the Contact us pop-up', bottomBlock.includes('<ContactDialog />') && !bottomBlock.includes('href="/contact"'));
check('the pop-up posts to the public inquiry intake', dlg.includes("fetch('/api/inquiries'"));
for (const k of ['firstName', 'lastName', 'email', 'courseName', 'city', 'state', 'additionalNotes', 'hp']) check(`the pop-up sends ${k}, which the intake reads`, new RegExp(`\\b${k}:`).test(sent) && inq.includes(k));
check('the pop-up state is a select over the two-letter codes the intake dedupes on', /<select id="cState"[^>]*>/.test(dlg) && dlg.includes('US_STATES.map(') && !/<input id="cState"/.test(dlg));
check('the pop-up honeypot is hardened as the /for-courses one', dlg.includes('name="gr_hp_q7"') && dlg.includes('autoComplete="new-password"') && dlg.includes('data-1p-ignore'));
check('the pop-up is centred on desktop', /\.cdlg \{[^}]*margin: auto;/.test(readFileSync('src/app/home.module.css', 'utf8')));

// Cam 2026-11-27: the demo is really interactive (move, book, cancel with Undo, reset), and it stays a closed toy.
const demoCss = readFileSync('src/components/home/TeeSheetDemo.module.css', 'utf8');
check('a group drags to another time (draggable seat, drop on a time, only a time that has room)', demo.includes('draggable={') && demo.includes('onDragStart=') && demo.includes('onDrop=') && demo.includes('canTake(d, r, drag.t, dragging.n)'));
check('keyboard and phone: Edit group → Move lists the times that fit', demo.includes('<span>Move</span>') && demo.includes('aria-label={`Move ${g.name} to`}') && demo.includes('moveTo(panel.t, gi, r.t)'));
check('a move says "Moved to 8:20 AM" and offers Undo', demo.includes('toast: `Moved to ${fmt(to)}`') && demo.includes('>Undo</button>'));
check('the golfer phone books a group onto the sheet in the course colour', demo.includes('isNew: true') && demo.includes('borderLeftColor: st.acc'));
check('Cancel booking asks first in a centred dialog, then reopens the time with Undo', demo.includes('role="alertdialog"') && demo.includes('Keep booking') && demo.includes('is open again.') && demo.includes('confirm: { t: panel.t, gi }'));
check('"Reset demo" and the "Demo: nothing here is real" label are there', demo.includes('Reset demo') && demo.includes('Demo: nothing here is real') && demo.includes('const resetDemo'));
check('motion respects prefers-reduced-motion (no animation outside no-preference)', demoCss.includes('@media (prefers-reduced-motion: no-preference)') && !/animation:/.test(demoCss.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}\n/, '')));
check('the toast and dialog are glass (blur) and Escape / focus are handled', demoCss.includes('backdrop-filter: blur(18px)') && demo.includes("e.key === 'Escape'") && demo.includes('aria-modal="true"'));
// Closed toy: nothing leaves the page and nothing of the product is imported.
const importLines = demo.split('\n').filter(l => /^\s*import\b/.test(l));
check('the demo makes no network call (no fetch, XMLHttpRequest, sendBeacon, WebSocket, EventSource, server action)', !/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\s*\(|new\s+(WebSocket|EventSource|XMLHttpRequest)|'use server'/.test(demo));
check('the demo imports nothing from src/lib, the API, prisma, stripe or other app code', importLines.every(l => /from '(react|next\/image|@\/app\/home\.module\.css|\.\/TeeSheetDemo\.module\.css)'/.test(l)) && !demo.includes('/api/') && !/@\/lib|@\/server|prisma|stripe/i.test(importLines.join('\n')));
const fee = readFileSync('src/lib/booking-fees.ts', 'utf8').match(/ACCESS_FEE_PER_PLAYER\s*=\s*([0-9.]+)/)?.[1];
check('the demo\'s own $1.50 fee equals ACCESS_FEE_PER_PLAYER in src/lib/booking-fees.ts', !!fee && demo.includes(`const ACCESS_FEE_PER_PLAYER = ${Number(fee)};`));

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');

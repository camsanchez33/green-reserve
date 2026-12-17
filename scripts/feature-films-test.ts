// Feature films (Cam 2026-11-29, the approved mockups): every /features/<slug> page is a film built from
// src/components/home/feature-pages.ts. This pins that data and the page's behaviour rules, source-level and pure.
// Run: npx tsx scripts/feature-films-test.ts
import { readFileSync, existsSync } from 'fs';
import { FEATURE_PAGES, SHOTS, CALL, filmShots, plainShots, PAYMENTS_2_FEE_BAND, BOOKING_3_FEES_END, type Region } from '../src/components/home/feature-pages';
import { FEATURE_MENU } from '../src/components/home/features';

let failed = 0;
const check = (label: string, ok: boolean, info: unknown = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || info === '' ? '' : ' — ' + JSON.stringify(info)}`); if (!ok) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');

// One film per feature, all eight.
check('every feature in the menu has a film page, and no others', FEATURE_MENU.map(f => f.slug).sort().join() === FEATURE_PAGES.map(p => p.slug).sort().join());

// Pixel size of a PNG without a library: width and height are the two big-endian ints after the IHDR tag.
const pngSize = (f: string) => { const b = readFileSync(f); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

// Words that would be a fee (legal/LQ-2_FEE_COPY.md: fees live on /pricing, word for word).
const FEE = /\$\s?\d|\d\s?%|booking fee|service fee|access fee|commission|no fee|free for your/i;

for (const p of FEATURE_PAGES) {
  const where = p.slug;
  // Shots: each file exists (the capture, the film's WebP and its phone-size WebP), at the size SHOTS says.
  for (const shot of filmShots(p)) {
    const info = SHOTS[shot];
    check(`${where}: "${shot}" is described (device and alt text)`, !!info && info.alt.length > 10, shot);
    if (!info) continue;
    const png = `public/home/shots/features/${shot}.png`;
    check(`${where}: ${shot}.png exists, at the size the data says`, existsSync(png) && (() => { const s = pngSize(png); return s.w === info.w && s.h === info.h; })(), shot);
    if (p.slug !== 'tee-sheet') check(`${where}: ${shot} has its film WebP and the phone-size one`, existsSync(`public/home/shots/features/film/${shot}.webp`) && existsSync(`public/home/shots/features/film/${shot}-m.webp`), shot);
  }
  // Regions: inside the picture, with area; the first scene (the title's picture) rings nothing.
  for (const [i, sc] of p.scenes.entries()) for (const [j, st] of sc.steps.entries()) {
    const info = SHOTS[st.shot];
    for (const r of st.regions) check(`${where} scene ${i + 1} step ${j + 1}: region ${JSON.stringify(r)} is inside ${st.shot}`, !!info && r[0] >= 0 && r[1] >= 0 && r[2] <= info.w && r[3] <= info.h && r[2] > r[0] && r[3] > r[1], info);
    if (st.cursor) check(`${where} scene ${i + 1} step ${j + 1}: the cursor is inside ${st.shot}`, !!info && st.cursor[0] >= 0 && st.cursor[1] >= 0 && st.cursor[0] <= info.w && st.cursor[1] <= info.h);
    if (p.slug !== 'tee-sheet') check(`${where} scene ${i + 1} step ${j + 1}: a film step rings something (or shows two devices whole)`, st.regions.length > 0 || !!st.duo);
  }
  // Copy: a title and a line, scenes with a heading and a sentence, no fee amounts or wording.
  check(`${where}: a title, a line and 2 to 4 scenes`, p.title.endsWith('.') && p.line.length > 20 && p.scenes.length >= 2 && p.scenes.length <= 4);
  for (const t of [p.title, p.line, ...p.scenes.flatMap(s => [s.h, s.p]), CALL.h, CALL.p, ...filmShots(p).map(s => SHOTS[s]?.alt ?? '')]) {
    if (FEE.test(t)) check(`${where}: no fee amount or fee wording in "${t.slice(0, 50)}"`, false);
  }
  check(`${where}: no fee amounts or wording anywhere in its copy`, ![p.title, p.line, ...p.scenes.flatMap(s => [s.h, s.p])].some(t => FEE.test(t)));
  check(`${where}: no dashes used as punctuation, no emojis`, ![p.title, p.line, ...p.scenes.flatMap(s => [s.h, s.p])].some(t => /[—–]|\p{Extended_Pictographic}/u.test(t)));
}

// The Pro shop strip: under the film, before Book a call, in both versions (one element after both), from the page's data.
const proShop = FEATURE_PAGES.find(p => p.slug === 'pro-shop')!;
check('Pro shop keeps "Ways to take payment" with its eight payment types and note', proShop.strip?.h === 'Ways to take payment' && proShop.strip.items.length === 8 && !!proShop.strip.note && !FEE.test(proShop.strip.items.join(' ') + proShop.strip.note));
check('only the Pro shop has the strip', FEATURE_PAGES.filter(p => p.strip).length === 1);
{
  const pg = readFileSync('src/app/features/[slug]/page.tsx', 'utf8');
  check('the strip renders after the film and the plain version, before HomeCloser, with the .payStrip styles', pg.indexOf('<Film page') < pg.indexOf('{page.strip &&') && pg.indexOf('<FilmStatic page') < pg.indexOf('{page.strip &&') && pg.indexOf('{page.strip &&') < pg.indexOf('<HomeCloser') && pg.includes('s.payStrip'));
}

// The tee sheet: its words are the film's, and it keeps the full-screen Try it yourself.
const tee = FEATURE_PAGES.find(p => p.slug === 'tee-sheet')!;
check('tee sheet keeps tryIt', tee.tryIt === true);
check('tee sheet scenes and copy are the approved film\'s', tee.scenes.map(s => s.h).join('|') === ['Every booking on one sheet.', 'An easy booking experience for your golfers.', 'Check groups in from the tee sheet.', 'Know who has paid.'].join('|')
  && tee.scenes[2].p === 'Open a group and check them in, right from the sheet.' && tee.scenes[3].p === 'Paid, owes and unpaid show on every group, and the numbers at the top add up as you go.');
check('only the tee sheet has a Try it yourself', FEATURE_PAGES.filter(p => p.tryIt).length === 1);

// The page: every film ends in Book a call (its button goes to the page's Book a call block), the plain version is always
// in the HTML, and the shell and gestures keep their rules.
const film = read('src/components/home/FeatureFilm.tsx'), teeFilm = read('src/components/home/TeeSheetFilm.tsx');
const engine = read('src/components/home/film-engine.ts'), teeEngine = read('src/components/home/tee-film-engine.ts'), input = read('src/components/home/film-input.ts');
const page = read('src/app/features/[slug]/page.tsx'), staticV = read('src/components/home/FilmStatic.tsx'), base = read('src/components/home/film-base.css');
check('Book a call: its words are one place for every film', CALL.h === 'Book a call.' && film.includes('{CALL.h}') && teeFilm.includes('{CALL.h}') && film.includes('data-call') && teeFilm.includes('data-call'));
check('the Book a call button scrolls to #demo, the shared Book a call block', input.includes("getElementById('demo')") && read('src/components/home/HomeCloser.tsx').includes('id="demo"') && engine.includes('scrollToCall()') && teeEngine.includes('scrollToCall()'));
check('the film is the first full screen (100svh, so a phone browser\'s bars sliding away never move it) under a fixed site header', base.includes('height: 100vh; height: 100svh') && !/100dvh/.test(base) && page.indexOf('<FilmHeader') < page.indexOf('<Film page') && read('src/components/home/FilmHeader.tsx').includes("variant={onFilm ? 'dark' : 'solid'}"));
check('the page renders the plain version too, for the HTML, reduced motion and no script', page.includes('<FilmStatic page={page} />') && base.includes('prefers-reduced-motion: reduce') && page.includes('<noscript>') && staticV.includes('<h2 className={s.display}>{sc.h}</h2>') && staticV.includes('<p>{sc.p}</p>') && staticV.includes('ProductShot'));
check('a film does not run with reduced motion', film.includes("(prefers-reduced-motion: reduce)") && teeFilm.includes("(prefers-reduced-motion: reduce)"));
check('one gesture is one scene: ~40px, 180ms idle, 46px swipe', input.includes('WHEEL_STEP = 40') && input.includes('WHEEL_IDLE = 180') && input.includes('SWIPE = 46') && engine.includes('dur + 380') && teeEngine.includes('dur + 380'));
check('after the last scene the gesture is the page\'s: not prevented', input.includes('hasScene(dir)') && input.includes('if (mode === \'page\') return;') && input.includes('the page\'s own swipe') && input.includes('the key scrolls the page'));
check('a film only listens at the top of the page, and never to keys typed in a field or Tab', input.includes('Math.abs(box.getBoundingClientRect().top) < 2') && /INPUT.*TEXTAREA.*SELECT/.test(input) && !input.includes("'Tab'"));
check('a phone keeps the page\'s own scroll (touch-action: pan-y) except while the film is about to take a swipe (data-cap), and the film adds no overscroll lock', read('src/components/home/film-shots.css').includes('[data-cap] { touch-action: none; }') && /background: var\(--night\); touch-action: pan-y;/.test(read('src/components/home/film-shots.css') + read('src/components/home/film-tee.css')) && read('src/components/home/film-tee.css').includes('[data-cap] { touch-action: none; }') && input.includes("toggleAttribute('data-cap'") && input.includes('engaged() && ctl.index() < last') && !/overscroll-behavior: none/.test(read('src/components/home/film-shots.css') + read('src/components/home/film-tee.css')));
check('the touch listeners are on the film stage only, and nothing blocks the page once the last scene is reached', input.includes("stage.addEventListener('touchmove', onTouchMove, { passive: false })") && !/document\.addEventListener\('touch|window\.addEventListener\('touch/.test(input) && input.includes("if (!ctl.busy() && !hasScene(dir)) return;"));
check('no scroll-jacking elsewhere: only the films import film-input', ['src/components/home/film-engine.ts', 'src/components/home/tee-film-engine.ts'].every(f => read(f).includes("from './film-input'")) && !/film-input/.test(read('src/components/home/RevealHeader.tsx') + read('src/components/home/MarketingHeader.tsx')));
check('the picture files are WebP the film chooses by screen (a phone gets the -m size)', engine.includes("mobQ.matches && !hi.has(key) ? '-m' : ''") && engine.includes('/home/shots/features/film/'));

// The tee sheet film: a closed toy, Wrenfield, the dashboard's colours, the full-screen try-it with Exit and Esc.
const teeCss = read('src/components/home/film-tee.css');
check('the live tee sheet is the fictional Wrenfield Golf Club, never a real club or the test course', teeEngine.includes('Wrenfield Golf Club') && !teeEngine.includes('GreenReserve Test Course') && !teeEngine.includes('Hollow Creek'));
for (const [tok, cls] of [['--color-paid-fill: #24402F', '--paid: #24402F'], ['--color-owes-fill: #4A3A1A', '--owes: #4A3A1A'], ['--color-bad-fill: #4F2A23', '--bad: #4F2A23'], ['--color-page: #141414', '--page: #141414'], ['--color-ok: #7BD9A4', '--ok: #7BD9A4'], ['--color-warn: #F2C46B', '--warn: #F2C46B'], ['--color-ink: #EDEDED', '--ink: #EDEDED']] as const) {
  check(`the film's ${cls} is the dashboard's Charcoal token`, read('src/app/globals.css').includes(tok) && teeCss.includes(cls));
}
const looks = read('src/components/golfer/look.ts');
for (const [tok, cls] of [["bg: '#F2F2F2'", '--g-bg: #F2F2F2'], ["card: '#FFFFFF'", '--g-card: #FFFFFF'], ["ink: '#161616'", '--g-ink: #161616'], ["line: '#E4E4E4'", '--g-line: #E4E4E4']] as const) check(`the phone's ${cls} is the booking page's light token`, looks.includes(tok) && teeCss.includes(cls));
for (const l of ['Players', 'On the course', 'Checked in', 'Paid', 'Not paid yet', 'spots booked', 'Check in', 'Cancel booking', 'Add players', 'Booked online', 'Phone booking', 'no card saved', 'Next up', 'Nobody is booked yet.', 'All on time']) check(`"${l}" is on the real tee sheet and in the film`, (read('src/app/dashboard/page.tsx').includes(l) || read('src/components/dashboard/TeeSheetRows.tsx').includes(l)) && teeEngine.includes(l));
check('Try it yourself opens the same sheet full screen, with Exit and Esc back to the film, Reset, and the page behind inert', teeFilm.includes('Try it yourself') && teeEngine.includes('id="exit"') && teeEngine.includes("e.key !== 'Escape'") && teeEngine.includes('const exitDemo = () => { go(4); };') && teeEngine.includes('id="reset"') && teeEngine.includes('setInert(el, true)') && teeCss.includes('.gr-tee.live { position: fixed;'));
check('a group drags to another time, books from the phone, checks in, and cancel asks first then offers Undo', teeEngine.includes('draggable="true"') && teeEngine.includes("addEventListener('drop'") && teeEngine.includes("phView('done', 3)") && teeEngine.includes('data-act="in"') && teeEngine.includes('role="alertdialog"') && teeEngine.includes('data-act="undo"'));
const fee = read('src/lib/booking-fees.ts').match(/ACCESS_FEE_PER_PLAYER\s*=\s*([0-9.]+)/)?.[1];
check("the film's own booking fee equals ACCESS_FEE_PER_PLAYER in src/lib/booking-fees.ts", !!fee && teeEngine.includes(`FEE = ${Number(fee)}`));
const imports = teeEngine.split('\n').filter(l => /^\s*import\b/.test(l));
check('the film makes no network call and imports nothing of the product (no fetch, no src/lib, no API, no prisma, no stripe)', !/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\s*\(|new\s+(WebSocket|EventSource|XMLHttpRequest)|'use server'/.test(teeEngine) && imports.every(l => /from '\.\/film-input'/.test(l)) && !/@\/lib|@\/server|prisma|stripe|\/api\//i.test(teeEngine));
check('look rules: no rounded-xl/2xl/3xl, font-black or tracking-widest, no emoji, no gradients behind a page, in the films', !/rounded-(xl|2xl|3xl)|font-black|tracking-widest/.test(film + teeFilm + staticV) && !/\p{Extended_Pictographic}/u.test(film + teeFilm + engine + teeEngine) && !/background[^;]*gradient/.test(read('src/components/home/film-shots.css').replace(/mask-image[^;]*;/g, '') ) );


// Payments, "Your no-show policy, agreed up front." (Cam 2026-11-29): the booking page's fee wording ("$10 fee", "$25 no-show fee", "$3.00 booking
// fee ($1.50 per player)") is never in the frame, in the film (desktop and phone) or the plain version. Each step of that scene is cropped to a
// rectangle (the rest of the screenshot is not shown) that stays out of the band the policy text is in, and so do its rings.
{
  const [b0, b1] = PAYMENTS_2_FEE_BAND;
  const clear = (r: Region) => r[3] <= b0 || r[1] >= b1;
  const steps = FEATURE_PAGES.flatMap(p => p.scenes.flatMap(sc => sc.steps)).filter(st => st.shot === 'payments-2');
  check('payments-2 is only ever shown cropped, in two steps (the card box, then the agree box)', steps.length === 2 && steps.every(st => !!st.clip));
  check('payments-2: every crop and ring, on a laptop and on a phone, stays clear of the fee wording', steps.every(st => clear(st.clip!) && st.regions.every(clear) && (!st.m || (st.m.regions.every(clear) && (!st.m.clip || clear(st.m.clip))))), steps.map(st => st.clip));
  check('payments-2: each ring is inside its own crop (the card box in the first, the agree box in the second)', steps.every(st => st.regions.every(r => r[0] >= st.clip![0] && r[1] >= st.clip![1] && r[2] <= st.clip![2] && r[3] <= st.clip![3])));
  const sc2 = FEATURE_PAGES.find(p => p.slug === 'payments')!.scenes[1];
  check('payments-2: the plain version shows crops that exclude the band (no whole screenshot)', plainShots(sc2).length === 2 && plainShots(sc2).every(n => !!SHOTS[n]?.from && SHOTS[n].from!.shot === 'payments-2' && clear(SHOTS[n].from!.rect)), plainShots(sc2));
  const shotsInStatic = FEATURE_PAGES.flatMap(p => p.scenes.flatMap(plainShots));
  check('the plain version never draws payments-2, payments-1 or pro-shop-4 whole (their fee lines are cropped out of view)', !shotsInStatic.some(n => ['payments-2', 'payments-1', 'pro-shop-4'].includes(n)));
  for (const n of ['payments-1-crop', 'payments-2-card', 'payments-2-agree', 'pro-shop-4-crop']) {
    const info = SHOTS[n], png = `public/home/shots/features/${n}.png`;
    check(`${n}: a crop of ${info?.from?.shot}, its PNG and WebP exist at the cropped size`, !!info?.from && existsSync(png) && existsSync(`public/home/shots/features/film/${n}.webp`) && (() => { const z = pngSize(png), r = info.from!.rect; return z.w === r[2] - r[0] && z.h === r[3] - r[1] && z.h === info.h; })(), n);
  }
  // the engine crops the picture itself, never only dims it: the crop is on the picture and a picture fading out keeps its own
  check('the film crops the picture (clip-path on the image, set while it is unseen) rather than dimming it', engine.includes('cur.style.clipPath = cp') && engine.includes("cur.classList.remove('on')") && engine.includes('cropOf = (c'));
  const pay1 = FEATURE_PAGES.find(p => p.slug === 'payments')!.scenes[0].steps[0], pro4 = FEATURE_PAGES.find(p => p.slug === 'pro-shop')!.scenes[1].steps[0];
  check('payments-1 starts below its service-fee line, pro-shop-4 stops above its Fees line', pay1.clip![1] >= 1245 && pay1.regions[0][1] >= pay1.clip![1] && pro4.clip![3] <= 1500 && pro4.regions[0][3] <= pro4.clip![3]);
}

// The Golfer booking page film (BOOKING-FILM-2, Cam 2026-12-16): laptop pictures like the other films, the booking step's Fees row never in the
// frame, and "Book from any device." showing the laptop and the phone together.
{
  const bk = FEATURE_PAGES.find(p => p.slug === 'booking-page')!;
  check('booking page: its scenes and copy are the approved film\'s', bk.scenes.map(s => s.h).join('|') === ['Your course’s own page.', 'Players, walking or riding, and range balls.', 'See the total, then book.', 'Book from any device.'].join('|')
    && bk.scenes[3].p === 'The same page fits a phone or a computer, so golfers can book from wherever they are.');
  check('booking page: every picture it zooms into is a laptop picture', bk.scenes.flatMap(sc => sc.steps).every(st => SHOTS[st.shot].device === 'laptop') && SHOTS[bk.intro].device === 'laptop');
  const b3 = bk.scenes.flatMap(sc => sc.steps).filter(st => st.shot === 'booking-3');
  check('booking-3 is only ever shown cropped below its Fees row, on a laptop and on a phone', b3.length === 2 && b3.every(st => !!st.clip && st.clip[1] > BOOKING_3_FEES_END && (!st.m?.clip || st.m.clip[1] > BOOKING_3_FEES_END)), b3.map(st => st.clip));
  check('booking-3: no other film or plain page draws it whole', FEATURE_PAGES.flatMap(p => p.scenes.flatMap(sc => sc.steps)).filter(st => st.shot === 'booking-3' || st.duo === 'booking-3').every(st => !!st.clip) && !FEATURE_PAGES.flatMap(p => p.scenes.flatMap(plainShots)).includes('booking-3') && FEATURE_PAGES.every(p => p.intro !== 'booking-3'));
  const crop = SHOTS['booking-3-crop'], png = 'public/home/shots/features/booking-3-crop.png';
  check('booking-3-crop: the plain version\'s crop starts below the Fees row, and its PNG and WebP exist at the cropped size', plainShots(bk.scenes[2]).join() === 'booking-3-crop' && !!crop?.from && crop.from.shot === 'booking-3' && crop.from.rect[1] > BOOKING_3_FEES_END && existsSync(png) && existsSync('public/home/shots/features/film/booking-3-crop.webp') && (() => { const z = pngSize(png), r = crop.from!.rect; return z.w === r[2] - r[0] && z.h === r[3] - r[1] && z.h === crop.h; })());
  const duo = FEATURE_PAGES.flatMap(p => p.scenes.flatMap(sc => sc.steps)).filter(st => st.duo);
  check('two devices together: only "Book from any device.", a laptop picture with a phone picture beside it, nothing cropped', duo.length === 1 && bk.scenes[3].steps[0] === duo[0] && SHOTS[duo[0].shot].device === 'laptop' && SHOTS[duo[0].duo!]?.device === 'phone' && !duo[0].clip);
  check('the engine places both devices for a duo step and shows the second picture', engine.includes('if (st.duo) {') && engine.includes('also: camP') && engine.includes('function showDuo(') && read('src/components/home/film-shots.css').includes('.gr-shots .dev.P { z-index: 2; }'));
}

// A phone (Cam 2026-11-29: "it actually works and isn't just sized to a phone screen"): every step has its own tighter regions so what is highlighted
// fills the phone's window and its words come out at about 11 CSS px or more on a 390px screen (14px page text; a laptop picture is 2160 pixels wide,
// a phone picture 1170); the words sit under the window, never over it; and the pictures a close-up zooms into load at full size.
{
  const PW = 374, PHT = 300, MIN_PX = 9.4;
  let worst = 99, worstWhere = '';
  for (const p of FEATURE_PAGES.filter(p => p.slug !== 'tee-sheet')) for (const [i, sc] of p.scenes.entries()) for (const [j, st] of sc.steps.entries()) {
    if (st.duo) continue; // two devices whole: nothing is zoomed into
    const info = SHOTS[st.shot], phone = info.device === 'phone', kk = phone ? 390 / 1170 : 1440 / 2160;
    const regs = st.only === 'phone' ? st.regions : (st.m?.regions ?? st.regions);
    const x0 = Math.min(...regs.map(r => r[0])), y0 = Math.min(...regs.map(r => r[1])), x1 = Math.max(...regs.map(r => r[2])), y1 = Math.max(...regs.map(r => r[3]));
    const sPx = Math.min(PW * .98 / ((x1 - x0) * kk + 36), PHT * .98 / ((y1 - y0) * kk + 36), phone ? 2.6 : 2.2);
    const textPx = (phone ? 42 : 21) * kk * sPx;
    if (textPx < worst) { worst = textPx; worstWhere = `${p.slug} scene ${i + 1} step ${j + 1}`; }
    check(`${p.slug} scene ${i + 1} step ${j + 1}: on a phone its 14px text is about ${textPx.toFixed(1)}px (at least ${MIN_PX})`, textPx >= MIN_PX, { regs, textPx });
    check(`${p.slug} scene ${i + 1} step ${j + 1}: its phone regions are inside ${st.shot}`, regs.every(r => r[0] >= 0 && r[1] >= 0 && r[2] <= info.w && r[3] <= info.h && r[2] > r[0] && r[3] > r[1]) && (!st.m?.clip || st.m.clip[2] <= info.w));
    check(`${p.slug} scene ${i + 1} step ${j + 1}: a phone-only step names a phone region of its own`, st.only !== 'phone' || (j > 0 && st.regions.length > 0));
  }
  console.log(`      smallest 14px text on a phone: ${worst.toFixed(1)}px (${worstWhere})`);
  check('the phone steps: the engine takes m (regions, cursor, crop) and the close-ups only a phone makes, and rebuilds them when the screen changes', engine.includes("s.only !== 'phone'") && engine.includes('s.m.regions') && engine.includes('function buildSpots()') && engine.includes('SC = build(mob); buildSpots();'));
  check('the phone window is as tall as each scene\'s words leave it, and the scrim follows the words (they never cover the picture)', engine.includes('txs[n].offsetHeight') && engine.includes("'--sch'") && read('src/components/home/film-shots.css').includes('height .5s ease') && teeEngine.includes('MWS = txs.map') && teeEngine.includes("'--sch'"));
  check('a phone loads the full picture when a close-up would be soft on a 2x or 3x screen, and the small one otherwise', engine.includes('const hi = new Set<string>()') && engine.includes('devicePixelRatio') && engine.includes("mobQ.matches && !hi.has(key) ? '-m' : ''"));
  const sh = read('src/components/home/film-shots.css'), tc = read('src/components/home/film-tee.css');
  check('phone chrome: dots a finger can hit (44px wide) in a row under the words, out of the picture, words and dots respect the notch and home bar (safe-area insets)', [sh, tc].every(c => c.includes('width: 44px; height: 32px') && c.includes('env(safe-area-inset-bottom') && c.includes('env(safe-area-inset-left') && c.includes('env(safe-area-inset-right')));
  check('no 300ms tap delay: touch-action: manipulation on the film\'s buttons, and the page is width=device-width', sh.includes('touch-action: manipulation') && read('src/app/layout.tsx').includes("width: 'device-width'"));
}

// Try it yourself on a phone: tap to move (a group, then a time or an open seat) as well as drag, by touch and by keyboard, and the hint says what the
// device can do. Every action is a 44px target, the page behind never scrolls, and a keyboard or the browser's bars never reset the demo.
{
  const sheet = read('src/components/home/tee-film-engine.ts'), tc = read('src/components/home/film-tee.css');
  check('tap or click a group selects it (tap it again, or Esc, clears it); then a tap on another time, its price or an open seat moves it, with the same toast and Undo as a drag',
    sheet.includes('function selectGroup') && sheet.includes('S.sel.t === t && S.sel.gi === gi) { S.sel = null; S.open = null; }') && sheet.includes('if (!g && rw && S.sel && sg && movable(S.sel.t, sg))') && sheet.includes('moveTo(S.sel.t, S.sel.gi, to)') && sheet.includes("toast('Moved ' + g.name + ' to ' + fmt(to) + '.', () => { S.rows = before; render(); })") && sheet.includes('else if (S.open || S.sel) { S.open = null; S.sel = null; render(); }'));
  check('a selected group says so (aria-pressed, ring) and the times it can move to are marked', sheet.includes('aria-pressed="true"') && sheet.includes("? 'canMove' : ''") && tc.includes('.gr-tee .rw.canMove') && tc.includes('.gr-tee .seat.selG'));
  check('keyboard: a group, a time and an open seat are buttons (Enter or Space), and Esc clears the selection before it exits', sheet.includes('role="button" tabindex="0" data-g=') && sheet.includes('data-row="') && sheet.includes("(e.key === 'Enter' || e.key === ' ')") && sheet.indexOf('else if (S.open || S.sel)') < sheet.indexOf('else exitDemo()'));
  check('a mouse still drags, a finger does not start a drag (draggable only with a mouse)', sheet.includes('mv && FINE ? \'draggable="true"') && sheet.includes("addEventListener('drop'"));
  check('the hint is what the device can do', sheet.includes("'Tap a group, then a time to move it. Tap an open seat to book. Tap a group to check in or cancel.'") && sheet.includes('Drag a group to another time, or click a group then a time. Click an open seat to book. Click a group to check in or cancel.') && sheet.includes("#tbHint') as HTMLElement).textContent = FINE"));
  check('44px targets in the demo on a phone: rows, groups, open seats, the panel\'s buttons, Undo, Reset, Exit, the booking form', tc.includes('@media (pointer: coarse), (max-width: 760px)') && ['.gr-tee.live .rwT, .gr-tee.live .seat, .gr-tee.live .seatOpen, .gr-tee.live .seatBlocked { height: 44px; }', '.gr-tee.live .toast button', '.gr-tee.live .tb-reset', '.gr-tee.live .tb-exit', '.gr-tee.live .seg button', 'width: 44px; height: 44px', '.gr-tee.live .pop input { height: 44px; }'].every(x => tc.includes(x)) && tc.includes('min-height: 44px'));
  check('inputs are 16px on a phone (no zoom on focus) and the booking form is at the top (a keyboard never covers it, and it does not open one by itself)', tc.includes('.gr-tee.live .pop input, .gr-tee.live .find input { font-size: 16px; }') && tc.includes('.gr-tee.live .app.narrow .pop { top: 12px !important;') && sheet.includes("if (FINE) later(() => { (f.querySelector('input')"));
  check('the page behind never scrolls under a finger: only the sheet and the panel scroll, inside themselves', sheet.includes('const lockTouch') && sheet.includes("closest?.('.bd, .pnl')") && sheet.includes("document.addEventListener('touchmove', lockTouch, { passive: false })") && sheet.includes("document.removeEventListener('touchmove', lockTouch)") && tc.includes('.gr-tee .bd, .gr-tee .pnl { overscroll-behavior: contain; }'));
  check('a focused field can never scroll the demo out of place (the demo\'s frames clip, they do not scroll), and the toast and the booking form never sit on each other', (tc.match(/overflow: hidden; overflow: clip;/g) || []).length >= 3 && tc.includes('.gr-tee.live .app.narrow .toasts { top: 8px; bottom: auto; }') && tc.includes('.gr-tee.live .app.narrow.hasPop .toasts { top: auto; bottom: 10px; }'));
  check('the full-screen demo follows the screen in CSS (the browser\'s bars sliding, a keyboard) and safe areas; a resize never resets it', tc.includes('.gr-tee.live .dev { left: env(safe-area-inset-left, 0px); width: calc(100% - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)) !important; height: calc(100% - var(--bar) - env(safe-area-inset-bottom, 0px)) !important; }') && sheet.includes('(liveNow || (Math.abs(host.clientHeight - vh) < 120 && mob))') && sheet.includes('if (keep) { S = keep; render(); }'));
}

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');

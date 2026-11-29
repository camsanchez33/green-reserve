// Feature films (Cam 2026-11-29, the approved mockups): every /features/<slug> page is a film built from
// src/components/home/feature-pages.ts. This pins that data and the page's behaviour rules, source-level and pure.
// Run: npx tsx scripts/feature-films-test.ts
import { readFileSync, existsSync } from 'fs';
import { FEATURE_PAGES, SHOTS, CALL, filmShots } from '../src/components/home/feature-pages';
import { FEATURE_MENU } from '../src/components/home/features';

let failed = 0;
const check = (label: string, ok: boolean, info: unknown = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || info === '' ? '' : ' — ' + JSON.stringify(info)}`); if (!ok) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');

// One film per feature, all seven.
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
    if (p.slug !== 'tee-sheet') check(`${where} scene ${i + 1} step ${j + 1}: a film step rings something`, st.regions.length > 0);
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
check('the film is the first full screen (100dvh) under a fixed site header', base.includes('height: 100dvh') && page.indexOf('<FilmHeader') < page.indexOf('<Film page') && read('src/components/home/FilmHeader.tsx').includes("variant={onFilm ? 'dark' : 'solid'}"));
check('the page renders the plain version too, for the HTML, reduced motion and no script', page.includes('<FilmStatic page={page} />') && base.includes('prefers-reduced-motion: reduce') && page.includes('<noscript>') && staticV.includes('<h2 className={s.display}>{sc.h}</h2>') && staticV.includes('<p>{sc.p}</p>') && staticV.includes('ProductShot'));
check('a film does not run with reduced motion', film.includes("(prefers-reduced-motion: reduce)") && teeFilm.includes("(prefers-reduced-motion: reduce)"));
check('one gesture is one scene: ~40px, 180ms idle, 46px swipe', input.includes('WHEEL_STEP = 40') && input.includes('WHEEL_IDLE = 180') && input.includes('SWIPE = 46') && engine.includes('dur + 380') && teeEngine.includes('dur + 380'));
check('after the last scene the gesture is the page\'s: not prevented', input.includes('hasScene(dir)') && input.includes('if (mode === \'page\') return;') && input.includes('the page\'s own swipe') && input.includes('the key scrolls the page'));
check('a film only listens at the top of the page, and never to keys typed in a field or Tab', input.includes('Math.abs(box.getBoundingClientRect().top) < 2') && /INPUT.*TEXTAREA.*SELECT/.test(input) && !input.includes("'Tab'"));
check('a phone can scroll on after the last scene (touch-action) and the film adds no overscroll lock', read('src/components/home/film-shots.css').includes('[data-cta] { touch-action: pan-y; }') && !/overscroll-behavior: none/.test(read('src/components/home/film-shots.css') + read('src/components/home/film-tee.css')));
check('no scroll-jacking elsewhere: only the films import film-input', ['src/components/home/film-engine.ts', 'src/components/home/tee-film-engine.ts'].every(f => read(f).includes("from './film-input'")) && !/film-input/.test(read('src/components/home/RevealHeader.tsx') + read('src/components/home/MarketingHeader.tsx')));
check('the picture files are WebP the film chooses by screen (a phone gets the -m size)', engine.includes("mobQ.matches ? '-m' : ''") && engine.includes('/home/shots/features/film/'));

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

if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nALL PASS');

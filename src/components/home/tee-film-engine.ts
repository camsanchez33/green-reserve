// Feature films (Cam 2026-11-29, the approved tee sheet film): a live tee sheet and a golfer's phone on a moving camera.
// The sheet is real DOM, the same Charcoal tee sheet as TeeSheetDemo.tsx (its rail, number strip, seat rows, the time's card,
// Check in, the cancel dialog, Undo) for the fictional Wrenfield Golf Club, run by one small piece of local state. Scenes
// act on it: a group is dragged to another time, a golfer books on the phone and lands on the sheet, a group is checked in
// and the numbers add up. The last button opens it full screen to try (Exit or Esc comes back). Nothing here talks to a
// server: no fetch, no import from src/lib (scripts/homepage-demo-test.ts pins it). Client only; the film's words and shell
// are TeeSheetFilm.tsx, its gestures film-input.ts.
import { attachFilmInput, scrollToCall } from './film-input';

type Src = 'online' | 'phone' | 'walk_in';
type Grp = { name: string; n: number; src: Src; done?: boolean; bad?: boolean; /** What the checkout took for the group, and its add-ons within that. */ amt?: number; extra?: number };
type Row = { t: string; g: Grp[]; blocked?: boolean };
type St = { rows: Row[]; sel: { t: string; gi: number } | null; open: string | null; find: string; drag: { t: string; gi: number } | null; landed?: string | null; glow?: string | null };
/** The full-screen checkout's own state: which group, which step (4 is the receipt), who is here, the add-ons, how they pay. */
type Co = { t: string; gi: number; step: number; here: number; qty: Record<string, number>; tender: string; cash: number; rcpt: string; scroll: number; before: Row[]; paid: boolean };
type Rc = { x: number; y: number; w: number; h: number };
type Cam = { fx: number; fy: number; s: number; sx: number; sy: number; rx: number; ry: number; e: number; pa: number; o: number; drift: number; ml0: number; ml1: number; mr0: number; mr1: number };
type Cursor = { el: HTMLElement; x: number; y: number };

/* ── demo data: the fictional Wrenfield Golf Club, Saturday, November 28 ── */
const CAP = 4, NOW = '07:20', RATE = 62, FEE = 1.5;
const INIT: Row[] = [
  { t: '07:00', g: [{ name: 'Marisa Conti', n: 4, src: 'online', done: true }] },
  { t: '07:15', g: [{ name: 'Owen Fisher', n: 2, src: 'phone', bad: true }] },
  { t: '07:30', g: [{ name: 'Grace Okafor', n: 2, src: 'online' }, { name: 'Tom Kowalski', n: 2, src: 'online', done: true }] },
  { t: '07:45', g: [], blocked: true },
  { t: '08:00', g: [{ name: 'Luis Delgado', n: 3, src: 'phone' }] },
  { t: '08:15', g: [] },
  { t: '08:30', g: [{ name: 'Ken Ito', n: 2, src: 'online', done: true }, { name: 'Sam Lee', n: 2, src: 'online' }] },
  { t: '08:45', g: [{ name: 'Nina Shah', n: 1, src: 'walk_in' }] },
  { t: '09:00', g: [{ name: 'Priya Nair', n: 4, src: 'online', done: true }] },
  { t: '09:15', g: [] },
  { t: '09:30', g: [{ name: 'Dana Whitfield', n: 3, src: 'online' }] },
  { t: '09:45', g: [] },
  { t: '10:00', g: [{ name: 'Rosa Beck', n: 2, src: 'online', done: true }] },
  { t: '10:15', g: [] },
  { t: '10:30', g: [{ name: 'Ellen Hart', n: 4, src: 'phone' }] },
  { t: '10:45', g: [] },
];
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const esc = (s: string) => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const fmt = (t: string) => { const p = t.split(':').map(Number); return (p[0] % 12 || 12) + ':' + String(p[1]).padStart(2, '0') + ' ' + (p[0] >= 12 ? 'PM' : 'AM'); };
const money = (v: number) => '$' + v.toFixed(2);
const dollars = (v: number) => '$' + Math.round(v).toLocaleString('en-US');
const plural = (n: number, w: string) => n + ' ' + w + (n === 1 ? '' : 's');
const booked = (r: Row) => r.g.reduce((a, g) => a + g.n, 0);
const openSeats = (r: Row) => CAP - booked(r);
const past = (r: Row) => r.t <= NOW;
const canTake = (r: Row, from: string, n: number) => r.t !== from && !r.blocked && !past(r) && openSeats(r) >= n;
const cardAmount = (g: Grp) => g.amt ?? (g.done && g.src === 'online' ? g.n * (RATE + FEE) : g.n * RATE);
const hourOf = (t: string) => +t.slice(0, 2);
const bezier = (x1: number, y1: number, x2: number, y2: number) => (t: number) => {
  if (t <= 0) return 0; if (t >= 1) return 1;
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 28; i++) {
    const x = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
    if (Math.abs(x - t) < 1e-5) break;
    if (x < t) lo = u; else hi = u;
    u = (lo + hi) / 2;
  }
  return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
};
const EASE = bezier(.65, 0, .35, 1), EASE_C = bezier(.4, 0, .2, 1);
const setInert = (el: Element, v: boolean) => { (el as HTMLElement & { inert: boolean }).inert = v; };

const IC: Record<string, string> = { home: 'M3 11l9-8 9 8M5 10v10h14V10', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', shop: 'M5 7h14l-1 13H6zM9 7a3 3 0 016 0', rev: 'M12 3v18M16 7h-5a3 3 0 000 6h2a3 3 0 010 6H8',
  mem: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2 20c0-4 3-6 7-6s7 2 7 6M16 4.5a3.5 3.5 0 010 6.5M18 14c2.5.6 4 2.4 4 6', ev: 'M5 21V4h12l-2.5 4L17 12H5', sch: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  an: 'M5 20v-8M12 20V5M19 20v-11', team: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2 20c0-4 3-6 7-6s7 2 7 6M16 16l2 2 4-4', set: 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  sup: 'M4 5h16v11H9l-5 4z', alert: 'M12 4l9 16H3zM12 10v4M12 17v.5', ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', out: 'M15 4h5v16h-5M10 8l-4 4 4 4M6 12h11', srch: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
  l: 'M15 5l-7 7 7 7', r: 'M9 5l7 7-7 7' };
const ico = (k: string) => '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="' + IC[k] + '"/></svg>';
const RAIL: [string, [string, string][]][] = [['Today', [['Home', 'home'], ['Tee sheet', 'cal'], ['Pro shop', 'shop']]], ['Business', [['Revenue', 'rev'], ['Memberships', 'mem'], ['Events', 'ev'], ['Schedule', 'sch'], ['Analytics', 'an']]], ['Course', [['Settings', 'set'], ['Team', 'team']]]];
const CUR_SVG = '<svg viewBox="0 0 18 24" aria-hidden="true"><path d="M1.5 1.5v17l4.6-4.2 3 6.7 3-1.3-3-6.6 6.3-.2z" fill="#fff" stroke="#141814" stroke-width="1.4" stroke-linejoin="round"/></svg><i></i>';
const DIMS = [.14, .5, .46, .46];
const SIDE = ['', 'r', 'l', 'r', 'l'];
const TRY = 6;       // the full-screen demo: a place the film goes to, not a scene (it has no dot)
const CTA = 5;       // Book a call
const DOT_NAMES = ['Introduction', 'Every booking on one sheet', 'An easy booking experience', 'Check groups in from the tee sheet', 'Know who has paid', 'Book a call'];

/** Starts the film inside `host` (the `.gr-tee` element, whose words the page already rendered). Returns the stop function. */
export function mountTeeFilm(host: HTMLElement): () => void {
  const box = host.parentElement as HTMLElement;
  const q = <T extends HTMLElement>(sel: string) => host.querySelector(sel) as T;
  const FINE = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  let S: St = { rows: clone(INIT), sel: null, open: null, find: '', drag: null };
  let C: Co | null = null;   // the full-screen checkout, when it is open

  /* ── build the app (one live DOM tee sheet: pinned, expanded and try-it are the same element) ── */
  const app = document.createElement('div');
  app.className = 'app';
  app.innerHTML =
    '<div class="rail" aria-hidden="true"><div class="course"><i>W</i><span><b>Wrenfield Golf Club</b><small>Public course</small></span></div>' +
    RAIL.map(g => '<div class="grp"><small>' + g[0] + '</small>' + g[1].map(t => '<span class="' + (t[0] === 'Tee sheet' ? 'on' : '') + '">' + ico(t[1]) + t[0] + '</span>').join('') + '</div>').join('') +
    '<div class="railFoot grp"><span>' + ico('sup') + 'Help</span><span>' + ico('alert') + 'Course alert</span><span>' + ico('ext') + 'Your booking page</span><span>' + ico('out') + 'Sign out</span></div>' +
    '<div class="look"><span class="on">Charcoal</span><span>Light</span></div><div class="pwr">Powered by <b>GreenReserve</b></div></div>' +
    '<div class="main"><div class="mName" aria-hidden="true"><i>W</i>Wrenfield Golf Club</div><div class="search" aria-hidden="true">' + ico('srch') + '<kbd>/</kbd></div>' +
    '<h2 class="title">Saturday, November 28</h2><div class="strip" id="strip"></div>' +
    '<div class="card"><div class="bar"><div class="day" aria-hidden="true"><i>' + ico('l') + '</i><span>' + ico('cal') + 'Sat, Nov 28</span><i>' + ico('r') + '</i></div>' +
    '<span class="views" aria-hidden="true"><b>Grid</b><span>List</span><span>Calendar</span></span>' +
    '<label class="find">' + ico('srch') + '<input id="find" aria-label="Find golfer" autocomplete="off"></label><span class="addTime" aria-hidden="true">+ Time</span></div>' +
    '<div class="keyRow"><span id="onTime"></span><div class="lg" id="lg"><span><i class="kOk"></i>Paid</span><span><i class="kWarn"></i>Owes</span><span><i class="kBad"></i>Declined or no-show</span><i class="lgRule"></i><span><b>In</b>checked in</span><span><b>M</b>member</span><span><b>R</b>resident</span></div></div>' +
    '<div class="bd" id="bd"></div></div></div>' +
    '<div class="spot"></div><div class="spot"></div><div class="spot"></div><div class="spot"></div>' +
    '<div class="pnl" id="pnl" role="dialog" aria-label="Tee time" hidden></div><div id="popHost"></div>' +
    '<div class="co" id="co" role="dialog" aria-modal="true" aria-label="Check in" hidden></div><div class="ov" id="ov" hidden></div><div class="toasts"><div class="toast" id="toast" role="status" hidden></div></div>';
  const dev = q('.dev'), camEl = q('.cam'), bez = q('.bez'), phWrap = q('.phWrap'), bgl = q('.bgl'), vig = q('.vig'), lbT = q('.lbT'), lbB = q('.lbB'), tbar = q('.tbar'), dotsEl = q('.dots');
  const txs = Array.from(host.querySelectorAll<HTMLElement>('.tx'));
  const bd = app.querySelector('#bd') as HTMLElement, pnl = app.querySelector('#pnl') as HTMLElement, popHost = app.querySelector('#popHost') as HTMLElement & { _ret?: HTMLElement | null };
  const ov = app.querySelector('#ov') as HTMLElement & { _c?: { t: string; gi: number } | null }, toastEl = app.querySelector('#toast') as HTMLElement & { _undo?: (() => void) | null };
  const strip = app.querySelector('#strip') as HTMLElement, findEl = app.querySelector('#find') as HTMLInputElement;
  tbar.innerHTML = '<div class="tb-id"><b>Wrenfield Golf Club</b><span>Demo: nothing here is real</span></div><div class="tb-hint" id="tbHint"></div>' +
    '<div class="tb-act"><button type="button" class="tb-reset" id="reset">Reset</button><button type="button" class="tb-exit" id="exit">Exit <kbd>Esc</kbd></button></div>';
  dev.appendChild(app);

  let W = 0, H = 0, BAR = 56, LB = 56, vw = 0, vh = 0, mob = false;
  const NS = 6;
  let idx = 0, busy = true, liveNow = false, runTok = 0, refocus = false, dead = false, visible = true, raf = 0, booted = false;
  const CANCEL = { cancelled: true };
  const cam: Cam = { fx: 0, fy: 0, s: 1, sx: 0, sy: 0, rx: 0, ry: 0, e: 0, pa: 0, o: 0, drift: 1, ml0: -999, ml1: -900, mr0: 99999, mr1: 99999 };
  let COCAM: Cam, MW = { top: 0, bot: 0, c: 0 }, MWS: { top: number; bot: number; c: number }[] = [], SCH: number[] = [], CFG: Cam[] = [], LIVE: Cam, REG: Rc[][] = [[], [], [], []], PH = { x: 0, y: 0, s: 1 };
  let phIn = 0, tw: null | { from: Cam; to: Cam; dur: number; t0: number; done?: () => void } = null, swing = 0, swDir = 1, phFade = 1, phFadeT = 1, lastMask = '';
  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, ms)); };
  const isLive = () => liveNow;
  const rowAt = (t: string) => S.rows.filter(r => r.t === t)[0];
  const movable = (t: string, g: Grp) => !g.done && !g.bad && !past(rowAt(t));
  const nextUp = () => { const r = S.rows.filter(r => !r.blocked && r.t > NOW)[0]; return r && r.t; };

  /* ── render ── */
  function render() {
    const rows = S.rows, all: { g: Grp; t: string }[] = [];
    rows.forEach(r => r.g.forEach(g => all.push({ g, t: r.t })));
    const sum = (xs: { g: Grp }[]) => xs.reduce((a, x) => a + x.g.n, 0);
    const paid = all.filter(x => x.g.done), owes = all.filter(x => !x.g.done);
    const onC = paid.filter(x => x.t <= NOW);
    const late = owes.filter(x => x.t <= NOW).length;
    const spotsN = rows.filter(r => !r.blocked).length * CAP;
    strip.innerHTML =
      '<div><small>Players</small><span><b>' + sum(all) + '</b> of ' + spotsN + '</span><small>spots booked</small></div>' +
      '<div><small>On the course</small><span><b>' + onC.length + '</b> ' + (onC.length === 1 ? 'group' : 'groups') + '</span><small>' + plural(sum(onC), 'player') + '</small></div>' +
      '<div><small>Checked in</small><span><b>' + sum(paid) + '</b> of ' + sum(all) + '</span><small>players</small></div>' +
      '<div><small>Paid</small><span><b>' + dollars(sum(paid) * RATE) + '</b></span><small>' + plural(paid.length, 'group') + '</small></div>' +
      '<div class="' + (late ? 'late' : '') + '"><small>Not paid yet</small><span><b>' + dollars(sum(owes) * RATE) + '</b></span><small>' + plural(owes.length, 'group') + (late ? ' · <em>' + late + ' past</em>' : '') + '</small></div>';
    (app.querySelector('#onTime') as HTMLElement).textContent = late ? '' : 'All on time';
    const qf = S.find.trim().toLowerCase();
    const shown = qf ? rows.filter(r => r.g.some(g => g.name.toLowerCase().indexOf(qf) >= 0)) : rows;
    const nu = nextUp(); let nowAt = -1;
    const selG = S.sel ? rowAt(S.sel.t).g[S.sel.gi] : null;
    shown.forEach((r, i) => { if (nowAt < 0 && r.t > NOW) nowAt = i; });
    let h = '';
    shown.forEach((r, i) => {
      if (i === 0 || hourOf(shown[i - 1].t) !== hourOf(r.t)) h += '<div class="rwHr">' + (hourOf(r.t) % 12 || 12) + (hourOf(r.t) >= 12 ? ' PM' : ' AM') + '</div>';
      if (i === nowAt && i > 0) h += '<div class="rwNow" aria-hidden="true">Now</div>';
      const cls = ['rw', past(r) ? 'rwPast' : '', r.t === nu ? 'rwNext' : '', S.open === r.t ? 'rwSel' : '', selG && S.sel && S.sel.t !== r.t && movable(S.sel.t, selG) && canTake(r, S.sel.t, selG.n) ? 'canMove' : ''].join(' ');
      h += '<div class="' + cls + '" data-t="' + r.t + '"><span class="rwT" role="button" tabindex="0" data-row="' + r.t + '" aria-label="' + fmt(r.t) + (r.t === nu ? ', next up' : '') + (r.blocked ? ', blocked' : ', ' + booked(r) + ' of 4 booked') + '. Open">' + fmt(r.t).replace(/ (AM|PM)$/, '') + '</span>';
      h += '<span class="rwP">' + (r.blocked ? '' : '$' + RATE) + '</span>';
      if (r.blocked) h += '<span class="seatBlocked">Blocked</span>';
      else {
        r.g.forEach((g, gi) => {
          const mv = !g.done && !g.bad && !past(r), on = S.sel && S.sel.t === r.t && S.sel.gi === gi;
          h += '<span role="button" tabindex="0" data-g="' + r.t + '|' + gi + '" ' + (mv && FINE ? 'draggable="true" title="Drag to another time"' : '') + (on ? ' aria-pressed="true"' : ' aria-pressed="false"') + ' style="grid-column:span ' + g.n + '" class="seat' + (g.done ? ' seatPaid' : g.bad ? ' seatBad' : '') + (on ? ' selG' : '') + (S.landed === g.name + '@' + r.t ? ' landed' : '') + '" aria-label="' + esc(g.name) + ', ' + plural(g.n, 'player') + ', ' + (g.done ? 'paid, checked in' : g.bad ? 'no-show' : 'owes') + '">' +
            '<span>' + esc(g.name) + '</span>' + (g.n > 1 ? '<small>+' + (g.n - 1) + '</small>' : '') + (g.done ? '<b>In</b>' : '') + '</span>';
        });
        for (let k = 0; k < openSeats(r); k++) h += '<span class="seatOpen" data-open="' + r.t + '"' + (k === 0 && !past(r) ? ' role="button" tabindex="0" aria-label="Open seat at ' + fmt(r.t) + '. Book"' : ' aria-hidden="true"') + '></span>';
      }
      h += '</div>';
    });
    if (!shown.length) h = '<p class="none">No golfer matches “' + esc(S.find) + '”.</p>';
    bd.innerHTML = h;
    S.landed = null;
    if (S.glow) { const gr = bd.querySelector('.rw[data-t="' + S.glow + '"]'); if (gr) gr.classList.add('glow'); S.glow = null; }
    renderPnl(S.open);
  }
  function renderPnl(t: string | null) {
    app.classList.toggle('hasPnl', !!t && !S.sel); app.classList.toggle('hasSel', !!t && !!S.sel); pnl.classList.toggle('compact', !!S.sel);
    if (!t) { pnl.hidden = true; pnl.innerHTML = ''; return; }
    const r = rowAt(t), free = openSeats(r), nu = nextUp();
    let h = '<div class="pnlHd"><div><b>' + fmt(t) + (t === nu ? '<em>Next up</em>' : '') + '</b><span>Sat, Nov 28</span><span class="pnlFacts">' +
      (r.blocked ? '<i class="dim">Blocked</i>' : '<span>' + booked(r) + ' of ' + CAP + ' players · ' + (free > 0 ? free + ' open' : '<span class="full">Full</span>') + '</span>') +
      '<span class="dim">18 holes · ' + money(RATE) + ' a player</span></span></div><button type="button" data-act="close" aria-label="Close">×</button></div>';
    if (!r.g.length) h += '<p class="dim none">' + (r.blocked ? 'This time is blocked. Golfers can’t book it.' : 'Nobody is booked yet.') + '</p>';
    r.g.forEach((g, gi) => {
      const on = S.sel && S.sel.t === t && S.sel.gi === gi, mv = !g.done && !g.bad && !past(r);
      h += '<div class="pnlG' + (on ? ' on' : '') + '">' + (on ? '<button type="button" class="pnlX" data-act="close" aria-label="Close">×</button>' : '') + '<div class="pnlWho"><span><b>' + esc(g.name) + '</b><span class="dim"> · ' + plural(g.n, 'player') + '</span></span><b>' + money(cardAmount(g)) + '</b></div>' +
        (g.done ? '<span class="pnlSt"><i class="dOk"></i>' + (g.src === 'online' ? 'Checked In &amp; Paid' : 'Checked In · Paid at the register') + '</span>'
          : g.bad ? '<span class="pnlSt badSt">No-show · Not paid</span>'
          : '<span class="pnlHow">' + (g.src === 'phone' ? 'Phone booking' : g.src === 'walk_in' ? 'Walk-in' : 'Booked online') + ' · no card saved</span>');
      if (mv && on) h += '<span class="pnlHow mvHint">' + (FINE ? 'To move, drag the group, or click an open seat or a time.' : 'To move, tap an open seat or a time.') + '</span>';
      if (mv) h += '<button type="button" class="ciWide" data-act="in" data-gi="' + gi + '">Check in</button><button type="button" class="linkBad" data-act="cancel" data-gi="' + gi + '">Cancel booking</button>';
      h += '</div>';
    });
    if (!r.blocked && free > 0 && !past(r)) h += '<div class="pnlSlot"><button type="button" class="ci" data-act="add">Add players</button><span class="dim">' + plural(free, 'seat') + ' open</span></div>';
    pnl.innerHTML = h; pnl.hidden = false;
    pnl.setAttribute('aria-label', fmt(t) + ' tee time');
  }

  /* ── toast, popover, confirm ── */
  let tT = 0;
  function toast(msg: string, undo?: () => void) {
    clearTimeout(tT);
    toastEl.innerHTML = '<span>' + esc(msg) + '</span>' + (undo ? '<button type="button" data-act="undo">Undo</button>' : '');
    toastEl.hidden = false; toastEl.style.animation = 'none'; void toastEl.offsetWidth; toastEl.style.animation = '';
    toastEl._undo = undo || null;
    tT = window.setTimeout(() => { toastEl.hidden = true; toastEl._undo = null; }, undo ? 8000 : 4500);
  }
  const snap = () => clone(S.rows);
  function closePop() { app.classList.remove('hasPop'); if (popHost.firstChild) { const back = popHost._ret; popHost.innerHTML = ''; if (back && document.contains(back)) back.focus({ preventScroll: true }); } }
  function openPop(t: string, anchor: HTMLElement) {
    closePop();
    const r = rowAt(t), free = openSeats(r);
    let n = Math.min(2, free);
    S.open = null; S.sel = null; render();
    const f = document.createElement('form');
    f.className = 'pop'; f.setAttribute('role', 'dialog'); f.setAttribute('aria-label', 'Book ' + fmt(t));
    f.innerHTML = '<h3>Book ' + fmt(t) + '<small>Sat, Nov 28 · 18 holes · ' + plural(free, 'seat') + ' open</small></h3><label>Name<input name="nm" maxlength="28" autocomplete="off"></label>' +
      '<div class="pl" id="plL">Players</div><div class="seg" role="group" aria-labelledby="plL">' + [1, 2, 3, 4].map(k => '<button type="button" data-n="' + k + '" aria-pressed="' + (k === n) + '"' + (k > free ? ' disabled' : '') + '>' + k + '</button>').join('') + '</div>' +
      '<div class="foot"><button type="button" class="quiet" data-act="popClose">Close</button><button type="submit" class="okb">Book</button></div>';
    popHost.appendChild(f); popHost._ret = anchor; app.classList.add('hasPop');
    if (!app.classList.contains('narrow')) {
      const ar = app.getBoundingClientRect(), sr = ((bd.querySelector('.rw[data-t="' + t + '"] [data-open]') as HTMLElement) || anchor).getBoundingClientRect(), sc = ar.width / W;
      const x = (sr.left - ar.left) / sc; let y = (sr.bottom - ar.top) / sc + 8; const hgt = f.offsetHeight;
      if (y + hgt > H - 12) y = (sr.top - ar.top) / sc - hgt - 8;
      f.style.left = clamp(x, 12, W - 300) + 'px'; f.style.top = clamp(y, 12, H - hgt - 12) + 'px';
    }
    f.addEventListener('click', e => { const b = (e.target as HTMLElement).closest('[data-n]') as HTMLButtonElement | null; if (b && !b.disabled) { n = +(b.dataset.n as string); f.querySelectorAll('[data-n]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); } });
    f.addEventListener('submit', e => {
      e.preventDefault();
      const inp = f.querySelector('input') as HTMLInputElement, nm = inp.value.trim();
      if (!nm) { inp.classList.add('err'); inp.focus(); return; }
      const before = snap(); rowAt(t).g.push({ name: nm, n, src: 'phone' });
      S.landed = nm + '@' + t; closePop(); render();
      toast(nm + ' booked ' + fmt(t) + ' · ' + plural(n, 'player') + '.', () => { S.rows = before; render(); });
    });
    if (FINE) later(() => { (f.querySelector('input') as HTMLInputElement | null)?.focus({ preventScroll: true }); }, 30); // a finger taps the name itself (a keyboard that opens by itself would cover the sheet)
  }
  function openConfirm(t: string, gi: number) {
    const g = rowAt(t).g[gi];
    ov.innerHTML = '<div class="scr" data-act="keep"></div><div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="cT" aria-describedby="cD"><h3 id="cT">Cancel ' + esc(g.name) + '’s booking?</h3>' +
      '<p id="cD">' + fmt(t) + ' · ' + plural(g.n, 'player') + ' on Sat, Nov 28. The time opens up again. Nothing was charged.</p>' +
      '<div class="foot"><button type="button" class="quiet" data-act="keep">Keep booking</button><button type="button" class="danger" data-act="doCancel">Cancel booking</button></div></div>';
    ov.hidden = false; ov._c = { t, gi };
    (ov.querySelector('[data-act="keep"].quiet') as HTMLElement).focus({ preventScroll: true });
  }
  function closeConfirm() { ov.hidden = true; ov.innerHTML = ''; ov._c = null; }

  /* ── the full-screen checkout (a copy of the dashboard's CheckoutScreen look, CHECKOUT-FS): who is here, add-ons, how they pay, then the receipt.
        Fictional prices; nothing is sent or charged. Paying marks the group paid and checked in, and the toast's Undo takes it back. ── */
  const SHOP: [string, string, number][] = [['ball', 'Ball marker', 5], ['glove', 'Glove', 16], ['tees', 'Tees, bag of 50', 4], ['cap', 'Logo cap', 28], ['polo', 'Logo polo', 55], ['hot', 'Hot dog', 5], ['sport', 'Sports drink', 3.5], ['water', 'Water', 2.5]];
  const TENDERS: [string, string, string][] = [['reader', 'Card reader', 'Tap, insert or swipe'], ['typed', 'Type a card', 'Number by hand'], ['cash', 'Cash', 'Counts the change'], ['split', 'Split', 'Each pays their own'], ['text', 'Text a pay link', 'On their phone'], ['email', 'Email a pay link', 'From their email']];
  const RECEIPTS: [string, string][] = [['text', 'Text'], ['email', 'Email'], ['both', 'Both'], ['print', 'Print'], ['none', 'No receipt']];
  const STEP_NAMES = ['Who’s here', 'Add-ons', 'Pay'];
  const ARROW = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>';
  const coEl = app.querySelector('#co') as HTMLElement;
  const underCo = ['.rail', '.main', '#pnl', '#popHost'].map(s => app.querySelector(s) as HTMLElement);
  const coGrp = () => (C ? rowAt(C.t).g[C.gi] : null);
  const coItems = () => SHOP.reduce((a, s) => a + ((C as Co).qty[s[0]] || 0) * s[2], 0);
  const coFee = (g: Grp) => (g.src === 'online' ? (C as Co).here * FEE : 0);
  const coBase = () => (C as Co).here * RATE + coItems();
  const coDue = (g: Grp) => ((C as Co).tender && (C as Co).tender !== 'cash' ? coBase() + coFee(g) : coBase());
  const coOrder = (edit: boolean) => {
    const c = C as Co;
    let h = '<p class="coCap">Order · ' + plural(c.here, 'player') + '</p><div class="coBox"><div class="coLn"><span>Green fee</span><span class="dim">' + plural(c.here, 'player') + '</span><b>' + money(c.here * RATE) + '</b></div>';
    SHOP.forEach(s => {
      const q = c.qty[s[0]] || 0; if (!q) return;
      h += '<div class="coLn"><span>' + s[1] + '</span>' + (edit
        ? '<span class="coQ"><button type="button" data-co="dec" data-v="' + s[0] + '" data-k="dec' + s[0] + '" aria-label="One fewer ' + s[1] + '">−</button><b aria-live="polite">' + q + '</b><button type="button" data-co="inc" data-v="' + s[0] + '" data-k="inc' + s[0] + '" aria-label="One more ' + s[1] + '">+</button></span>'
        : '<span class="dim">' + q + ' ×</span>') + '<b>' + money(q * s[2]) + '</b></div>';
    });
    if (edit) h += '<div class="coLn coTot"><span>Total</span><b>' + money(coBase()) + '</b></div>';
    return h + '</div>';
  };
  function renderCo() {
    const g = coGrp(), c = C;
    if (!c || !g) { closeCo(true); return; }
    const prev = document.activeElement as HTMLElement | null, key = prev && coEl.contains(prev) ? prev.dataset.k : '';
    const how = g.src === 'phone' ? 'Phone booking' : g.src === 'walk_in' ? 'Walk-in' : 'Booked online';
    let h = '<div class="coTop"><button type="button" class="coX" data-co="exit" data-k="exit" aria-label="' + (c.step === 4 ? 'Close, back to the tee sheet' : 'Back to the tee sheet') + '">' + ARROW + '</button>' +
      '<div class="coTime"><b>' + fmt(c.t) + '</b><span>Sat, Nov 28 · 18 holes</span></div><div class="coWho"><b>' + esc(g.name) + '</b> · ' + how + ' · no card saved</div>' +
      (c.step < 4 ? '<ol class="coSteps" aria-label="Steps">' + STEP_NAMES.map((n, i) => '<li' + (i + 1 === c.step ? ' aria-current="step"' : '') + '>' + (i + 1) + '. ' + n + '</li>').join('') + '</ol><p class="coStepN">Step ' + c.step + ' of 3</p>' : '') + '</div>';
    const back = (to: number) => '<button type="button" class="coBk" data-co="back" data-k="back" aria-label="Back to ' + STEP_NAMES[to - 1] + '">' + ARROW + '</button>';
    if (c.step === 1) {
      h += '<div class="coBody coStage"><h2 id="coH" tabindex="-1">How many are here?</h2><p class="coHint">' + esc(g.name) + '’s group · booked ' + g.n + '</p>' +
        '<div class="coStep" role="group" aria-label="Players here"><button type="button" data-co="less" data-k="less" aria-label="One fewer"' + (c.here <= 1 ? ' disabled' : '') + '>−</button><span aria-live="polite"><b>' + c.here + '</b> of ' + g.n + '</span><button type="button" data-co="more" data-k="more" aria-label="One more"' + (c.here >= g.n ? ' disabled' : '') + '>+</button></div></div>' +
        '<div class="coFoot"><button type="button" class="coPay" data-co="next" data-k="next">Next</button></div>';
    } else if (c.step === 2) {
      h += '<div class="coBody"><div class="coGrid"><div><h2 id="coH" tabindex="-1">Anything to add?</h2><div class="coTiles">' +
        SHOP.map(s => '<button type="button" class="coTile" data-co="add" data-v="' + s[0] + '" data-k="add' + s[0] + '">' + s[1] + '<small>' + money(s[2]) + '</small></button>').join('') +
        '</div><p class="coHint">Charged with the round.</p></div><div>' + coOrder(true) + '</div></div></div>' +
        '<div class="coFoot">' + (g.n > 1 ? back(1) : '') + '<button type="button" class="coPay" data-co="next" data-k="next">Continue to payment</button></div>';
    } else if (c.step === 3) {
      const due = coDue(g), cash = c.tender === 'cash', fee = coFee(g);
      const ups = Array.from(new Set([Math.ceil(due / 10) * 10, Math.ceil(due / 50) * 50, Math.ceil(due / 100) * 100])).filter(v => v > due).slice(0, 3);
      h += '<div class="coBody"><div class="coGrid coPayG"><div><h2 id="coH" tabindex="-1" class="coSr">Pay</h2>' + coOrder(false) + '<div class="coBkRow">' + back(2) + '</div></div><div>' +
        '<div class="coBox coDue"><span>Due now<span class="dim"> · ' + plural(c.here, 'player') + '</span></span><b>' + money(due) + '</b>' + (fee && !c.tender ? '<small class="dim">' + money(coBase() + fee) + ' with booking fee</small>' : '') + '</div>' +
        '<p class="coCap" id="coHow">How are they paying?</p><div class="coTiles two" role="group" aria-labelledby="coHow">' + TENDERS.map(t => '<button type="button" class="coTile" data-co="tender" data-v="' + t[0] + '" data-k="t' + t[0] + '" aria-pressed="' + (c.tender === t[0]) + '">' + t[1] + '<small>' + t[2] + '</small></button>').join('') + '</div>' +
        (cash ? '<div class="coBox coCash"><div class="coLn"><span id="coCl">Cash received</span><b>' + (c.cash ? money(c.cash) : '$0.00') + '</b></div><div class="coQuick" role="group" aria-labelledby="coCl"><button type="button" data-co="cash" data-v="' + due + '" data-k="cx">Exact</button>' + ups.map(v => '<button type="button" data-co="cash" data-v="' + v + '" data-k="c' + v + '">$' + v + '</button>').join('') + '</div><div class="coLn"><span class="dim">Change</span><b>' + (c.cash >= due ? (c.cash - due < .005 ? 'Exact' : money(c.cash - due)) : '—') + '</b></div></div>' : '') +
        '</div></div></div><div class="coFoot"><button type="button" class="coPay" data-co="pay" data-k="pay"' + (!c.tender || (cash && c.cash < due) ? ' disabled' : '') + '>' + (c.tender ? 'Take ' + money(due) + (cash ? ' cash' : '') : 'Take payment') + '</button></div>';
    } else {
      h += '<div class="coBody coStage"><h2 id="coH" tabindex="-1">Checked in and paid</h2><p class="coHint">' + esc(g.name) + ' · ' + plural(g.n, 'player') + ' · ' + money(g.amt || 0) + '</p><p class="coCap" id="coRc">Receipt</p>' +
        '<div class="coRc" role="group" aria-labelledby="coRc">' + RECEIPTS.map(r => '<button type="button" class="coTile ctr' + (r[0] === 'none' ? ' last' : '') + '" data-co="rcpt" data-v="' + r[0] + '" data-k="r' + r[0] + '" aria-pressed="' + (c.rcpt === r[0]) + '">' + r[1] + '</button>').join('') + '</div>' +
        '<p role="status" class="coSt' + (c.rcpt ? ' on' : '') + '">' + (c.rcpt === 'none' ? 'No receipt.' : c.rcpt === 'print' ? 'Receipt opened to print. (A demo: nothing is printed.)' : c.rcpt ? 'Receipt sent by ' + (c.rcpt === 'both' ? 'text and email' : c.rcpt) + '. (A demo: nothing is sent.)' : 'Texts only go to golfers who agreed to texts.') + '</p></div>' +
        '<div class="coFoot"><button type="button" class="coPay" data-co="done" data-k="done">Done</button></div>';
    }
    coEl.innerHTML = h; coEl.hidden = false; coEl.setAttribute('aria-label', 'Check in · ' + fmt(c.t));
    app.classList.add('hasCo'); underCo.forEach(el => setInert(el, true));
    const nb = coEl.querySelector('.coBody') as HTMLElement | null; if (nb) nb.scrollTop = c.scroll;
    if (key) { const f = coEl.querySelector('[data-k="' + key + '"]:not([disabled])') as HTMLElement | null; if (f) f.focus({ preventScroll: true }); }
  }
  const focusCoHead = () => { if (isLive()) (coEl.querySelector('#coH') as HTMLElement | null)?.focus({ preventScroll: true }); };
  function coGo(step: number) { if (!C) return; C.step = step; C.scroll = 0; renderCo(); focusCoHead(); }
  function openCheckout(t: string, gi: number) {
    closePop();
    const g = rowAt(t).g[gi];
    C = { t, gi, step: g.n > 1 ? 1 : 2, here: g.n, qty: {}, tender: '', cash: 0, rcpt: '', scroll: 0, before: snap(), paid: false };
    renderCo(); focusCoHead();
  }
  /** Leaves the checkout. `keep` leaves the tee time's card as it was (Esc or the arrow before paying). */
  function closeCo(keep?: boolean) {
    const c = C; C = null;
    coEl.hidden = true; coEl.innerHTML = ''; app.classList.remove('hasCo'); underCo.forEach(el => setInert(el, false));
    if (!c) return;
    if (!keep) { S.open = null; S.sel = null; }
    render();
    if (isLive()) { const back = (bd.querySelector('.seat[data-g="' + c.t + '|' + c.gi + '"]') || bd.querySelector('.rw[data-t="' + c.t + '"] [data-row]')) as HTMLElement | null; if (back) back.focus({ preventScroll: true }); }
  }
  function finishCo() {
    const c = C; if (!c) return;
    if (!c.paid) { closeCo(true); return; }
    const g = rowAt(c.t).g[c.gi], before = c.before, name = g.name, amt = g.amt || 0;
    closeCo(); S.glow = c.t; render();
    toast(name + ' is checked in · ' + money(amt) + ' paid.', () => { S.rows = before; render(); });
  }
  function payCo() {
    const c = C, g = coGrp(); if (!c || !g || !c.tender || c.paid) return;
    g.amt = coDue(g); g.extra = coItems(); g.n = c.here; g.done = true; c.paid = true;
    c.step = 4; c.scroll = 0; render(); renderCo(); focusCoHead();
  }
  coEl.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest('[data-co]') as HTMLElement | null, c = C, g = coGrp();
    if (!b || !c || !g || (b as HTMLButtonElement).disabled) return;
    const a = b.dataset.co as string, v = b.dataset.v as string, body = coEl.querySelector('.coBody') as HTMLElement | null;
    if (body) c.scroll = body.scrollTop;
    if (a === 'exit') { if (c.paid) finishCo(); else closeCo(true); }
    else if (a === 'done') finishCo();
    else if (a === 'less') { c.here = Math.max(1, c.here - 1); renderCo(); }
    else if (a === 'more') { c.here = Math.min(g.n, c.here + 1); renderCo(); }
    else if (a === 'add' || a === 'inc') { c.qty[v] = (c.qty[v] || 0) + 1; renderCo(); }
    else if (a === 'dec') { c.qty[v] = Math.max(0, (c.qty[v] || 0) - 1); renderCo(); }
    else if (a === 'next') coGo(c.step + 1);
    else if (a === 'back') coGo(c.step - 1);
    else if (a === 'tender') { c.tender = v; c.cash = 0; renderCo(); }
    else if (a === 'cash') { c.cash = +v; renderCo(); }
    else if (a === 'pay') payCo();
    else if (a === 'rcpt') { c.rcpt = v; renderCo(); }
  });
  // Tab stays inside the checkout (a modal dialog).
  coEl.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const bs = Array.from(coEl.querySelectorAll<HTMLElement>('button:not([disabled])'));
    if (!bs.length) return;
    const first = bs[0], last = bs[bs.length - 1], at = document.activeElement;
    if (e.shiftKey && (at === first || !coEl.contains(at) || at === coEl.querySelector('#coH'))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  });

  /* ── actions ── */
  function moveTo(from: string, gi: number, to: string) {
    const g = rowAt(from).g[gi], target = rowAt(to);
    if (!g || g.done || g.bad || !canTake(target, from, g.n)) { if (g && target && !target.blocked) toast(fmt(to) + ' has room for ' + plural(Math.max(0, openSeats(target)), 'player') + '.'); return; }
    const before = snap();
    rowAt(from).g.splice(gi, 1); target.g.push(g);
    S.sel = null; S.open = null; S.landed = g.name + '@' + to; render();
    toast('Moved ' + g.name + ' to ' + fmt(to) + '.', () => { S.rows = before; render(); });
  }
  function selectGroup(t: string, gi: number) {
    closePop();
    if (S.sel && S.sel.t === t && S.sel.gi === gi) { S.sel = null; S.open = null; } else { S.sel = { t, gi }; S.open = t; }
    render();
    if (S.sel && app.classList.contains('narrow')) {
      const rw = bd.querySelector('.rw[data-t="' + t + '"]');
      if (rw) bd.scrollTo({ top: bd.scrollTop + rw.getBoundingClientRect().top - bd.getBoundingClientRect().top - 8, behavior: 'smooth' });
    }
  }
  function openSeat(t: string, el: HTMLElement) {
    const r = rowAt(t);
    if (S.sel) {
      const g = rowAt(S.sel.t).g[S.sel.gi];
      if (g && !g.done && !g.bad) { moveTo(S.sel.t, S.sel.gi, t); return; }
    }
    if (!past(r)) openPop(t, el);
  }
  function act(a: string, gi?: number) {
    const t = S.open as string;
    if (a === 'close') { S.open = null; S.sel = null; render(); }
    else if (a === 'in') {
      openCheckout(t, gi as number);   // Check in opens the full-screen checkout; paying there marks the group paid and checked in
    }
    else if (a === 'cancel') openConfirm(t, gi as number);
    else if (a === 'add') openPop(t, pnl.querySelector('[data-act="add"]') as HTMLElement);
  }
  bd.addEventListener('click', e => {
    if (!isLive()) return;
    const el = e.target as HTMLElement;
    const g = el.closest('[data-g]') as HTMLElement | null, o = el.closest('[data-open]') as HTMLElement | null, rr = el.closest('[data-row]') as HTMLElement | null;
    // A group is selected: a tap on another time (its label, price, an open seat or the row itself) moves the group there.
    const rw = el.closest('.rw') as HTMLElement | null, sg = S.sel ? rowAt(S.sel.t).g[S.sel.gi] : null;
    if (!g && rw && S.sel && sg && movable(S.sel.t, sg)) { const to = rw.dataset.t as string; if (to !== S.sel.t) moveTo(S.sel.t, S.sel.gi, to); return; }
    if (g) { const p = (g.dataset.g as string).split('|'); selectGroup(p[0], +p[1]); }
    else if (o) openSeat(o.dataset.open as string, o);
    else if (rr) { closePop(); S.sel = null; S.open = S.open === rr.dataset.row ? null : (rr.dataset.row as string); render(); }
  });
  bd.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).matches('[role="button"]')) { e.preventDefault(); (e.target as HTMLElement).click(); }
  });
  pnl.addEventListener('click', e => { const b = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null; if (b) act(b.dataset.act as string, +(b.dataset.gi as string)); });
  ov.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null; if (!b) return;
    if (b.dataset.act === 'keep') { closeConfirm(); return; }
    const c = ov._c as { t: string; gi: number }, before = snap();
    rowAt(c.t).g.splice(c.gi, 1); closeConfirm(); S.open = null; S.sel = null; render();
    toast('Cancelled. ' + fmt(c.t) + ' is open again.', () => { S.rows = before; render(); });
  });
  ov.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const bs = Array.from(ov.querySelectorAll('button')), i = bs.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault(); bs[(i + (e.shiftKey ? bs.length - 1 : 1)) % bs.length].focus();
  });
  toastEl.addEventListener('click', e => { if ((e.target as HTMLElement).closest('[data-act="undo"]') && toastEl._undo) { const u = toastEl._undo; toastEl._undo = null; S.open = null; S.sel = null; u(); toast('Undone.'); } });
  popHost.addEventListener('click', e => { if ((e.target as HTMLElement).closest('[data-act="popClose"]')) closePop(); });
  findEl.addEventListener('input', e => { S.find = (e.target as HTMLInputElement).value; render(); });
  /* drag a group to another time (desktop) */
  bd.addEventListener('dragstart', e => {
    const el = (e.target as HTMLElement).closest?.('[data-g]') as HTMLElement | null; if (!el || !isLive() || !e.dataTransfer) return;
    const p = (el.dataset.g as string).split('|'); S.drag = { t: p[0], gi: +p[1] };
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', el.dataset.g as string);
    const g = rowAt(p[0]).g[+p[1]];
    bd.querySelectorAll<HTMLElement>('.rw').forEach(rw => { const r = rowAt(rw.dataset.t as string); if (r.t !== p[0]) rw.classList.add(canTake(r, p[0], g.n) ? 'dropOk' : 'dropNo'); });
  });
  bd.addEventListener('dragover', e => { const rw = (e.target as HTMLElement).closest('.rw'); if (S.drag && rw && rw.classList.contains('dropOk') && e.dataTransfer) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } });
  bd.addEventListener('drop', e => { const rw = (e.target as HTMLElement).closest('.rw') as HTMLElement | null; e.preventDefault(); if (S.drag && rw) { const d = S.drag; S.drag = null; moveTo(d.t, d.gi, rw.dataset.t as string); } });
  bd.addEventListener('dragend', () => { S.drag = null; bd.querySelectorAll('.rw').forEach(rw => rw.classList.remove('dropOk', 'dropNo')); });
  (tbar.querySelector('#reset') as HTMLElement).addEventListener('click', () => { closePop(); closeConfirm(); closeCo(true); S = { rows: clone(INIT), sel: null, open: null, find: '', drag: null }; findEl.value = ''; render(); bd.scrollTop = 0; toast('Demo reset.'); });

  /* ══ scenes, a camera on its own clock, and acted moments ══════════════ */

  /* ── the golfer phone: three views, driven by the acted sequence ── */
  phWrap.innerHTML = '<div class="phone"><div class="ph"></div><div class="cur"></div></div>';
  const phoneEl = phWrap.querySelector('.phone') as HTMLElement, phEl = phWrap.querySelector('.ph') as HTMLElement;
  const OPEN = INIT.filter(r => !r.blocked && r.t > NOW && openSeats(r) >= 2);
  function phView(v: string, n?: number) {
    n = n || 2;
    const top = '<div class="phTop"><h3>Wrenfield Golf Club</h3></div><div class="phBody">';
    let h: string;
    if (v === 'list') {
      let days = '<span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span>';
      for (let d = 1; d <= 30; d++) days += '<b class="' + (d === 28 ? 'on' : d < 28 ? 'off' : '') + '">' + d + '</b>';
      h = top + '<div class="tabs"><span class="on">Tee times</span><span>Course information</span></div><span class="lab">Date</span>' +
        '<div class="cal"><div class="calh"><i>‹</i><span>November 2026</span><i>›</i></div><div class="calg">' + days + '</div><p class="calnote"><b>How far ahead you can book</b><span>Everyone: 7 days</span></p></div>' +
        '<div class="mbar"><span><b>Sat 28</b> · 2 players</span><span class="chipFill">Filters</span></div><p class="count">' + OPEN.length + ' times on Saturday, November 28 · prices are per player</p>' +
        '<h4 class="gh">Morning<small>' + OPEN.length + ' times</small></h4><div class="tcs">' +
        OPEN.slice(0, 4).map(r => '<span class="tc" data-t="' + r.t + '"><span class="t">' + fmt(r.t) + '</span><span class="c">18 holes · ' + openSeats(r) + ' open</span><span class="b"><span>18 holes</span><b>$' + RATE + '</b></span></span>').join('') + '</div></div>';
    } else if (v === 'players') {
      h = top + '<p class="bk">‹ All times</p><h4 class="gh">8:15 AM<small>Saturday, November 28</small></h4><span class="lab">Players</span><div class="gseg">' +
        [1, 2, 3, 4].map(k => '<span data-n="' + k + '" class="' + (k === n ? 'on' : '') + '">' + k + '</span>').join('') + '</div>' +
        '<span class="lab">Holes</span><div class="gseg two"><span>9</span><span class="on">18</span></div><span class="lab">Walking or riding</span><div class="gseg two"><span class="on">Walking</span><span>Riding</span></div>' +
        '<p class="sumry"><b>' + plural(n, 'player') + '</b><span>$' + RATE + ' a player</span></p><span class="chipFill gConf">Confirm booking</span></div>';
    } else {
      h = top + '<h4 class="dn">You are booked.</h4><div class="dnCard"><b>8:15 AM</b>Saturday, November 28 · ' + plural(n, 'player') + ' · 18 holes</div><p class="count" style="margin-top:12px">We emailed your confirmation.</p></div>';
    }
    phEl.innerHTML = h;
  }

  /* ── cursors ── */
  const mkCur = (el: HTMLElement): Cursor => { el.innerHTML = CUR_SVG; return { el, x: 0, y: 0 }; };
  const curApp = (() => { const e = document.createElement('div'); e.className = 'cur'; app.appendChild(e); return mkCur(e); })();
  const curPh = mkCur(phWrap.querySelector('.phone > .cur') as HTMLElement);
  const curSet = (c: Cursor, x: number, y: number) => { c.x = x; c.y = y; c.el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)'; };
  const curShow = (c: Cursor, x: number, y: number) => { curSet(c, x, y); void c.el.offsetWidth; c.el.classList.add('on'); };
  const curHide = (c: Cursor) => { c.el.classList.remove('on'); };
  const curTap = (c: Cursor) => { c.el.classList.remove('tap'); void c.el.offsetWidth; c.el.classList.add('tap'); };
  const sleep = (ms: number, tok: number) => new Promise<void>((res, rej) => { later(() => { if (tok === runTok && !dead) res(); else rej(CANCEL); }, ms); });
  /* glide along a quadratic curve */
  function curMove(c: Cursor, x: number, y: number, ms: number, tok: number, onMove?: (x: number, y: number) => void) {
    return new Promise<void>((res, rej) => {
      const x0 = c.x, y0 = c.y, dx = x - x0, dy = y - y0, dist = Math.sqrt(dx * dx + dy * dy) || 1, bend = dist * .2 * (dx >= 0 ? -1 : 1);
      const cx = (x0 + x) / 2 + (-dy / dist) * bend, cy = (y0 + y) / 2 + (dx / dist) * bend, t0 = performance.now();
      const st = (now: number) => {
        if (tok !== runTok || dead) { rej(CANCEL); return; }
        const p = clamp((now - t0) / ms, 0, 1), e = EASE_C(p), u = 1 - e;
        const px = u * u * x0 + 2 * u * e * cx + e * e * x, py = u * u * y0 + 2 * u * e * cy + e * e * y;
        curSet(c, px, py); if (onMove) onMove(px, py);
        if (p < 1) requestAnimationFrame(st); else res();
      };
      st(t0);
    });
  }
  /* positions in the sheet's own coordinates (offset chain, so tilt and scale never matter) */
  function P(el: HTMLElement): Rc { let x = 0, y = 0; const w = el.offsetWidth, h = el.offsetHeight; let e: HTMLElement | null = el; while (e && e !== app) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent as HTMLElement | null; } return { x, y, w, h }; }
  function PP(el: HTMLElement): Rc { let x = 0, y = 0; const w = el.offsetWidth, h = el.offsetHeight; let e: HTMLElement | null = el; while (e && e !== phoneEl) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent as HTMLElement | null; } return { x, y, w, h }; }
  const rwEl = (t: string) => bd.querySelector('.rw[data-t="' + t + '"]') as HTMLElement;
  const union = (a: Rc, b: Rc): Rc => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
  const grow = (r: Rc, p: number): Rc => ({ x: r.x - p, y: r.y - p, w: r.w + 2 * p, h: r.h + 2 * p });

  /* ── state of the demo between scenes ── */
  function baseState() {
    closePop(); closeConfirm(); clearTimeout(tT);
    if (C) { C = null; coEl.hidden = true; coEl.innerHTML = ''; app.classList.remove('hasCo'); underCo.forEach(el => setInert(el, false)); }
    S = { rows: clone(INIT), sel: null, open: null, find: '', drag: null };
    findEl.value = ''; toastEl.hidden = true; app.classList.remove('lowPnl');
    app.querySelectorAll('.ghost').forEach(g => g.remove());
    render(); bd.scrollTop = 0; phView('list'); phFadeT = 1;
  }

  /* ── spotlights (the dim and ring, measured in layout units) ── */
  function buildRegions() {
    baseState();
    const st = strip.children as HTMLCollectionOf<HTMLElement>;
    const seats = (t: string) => { const r = rwEl(t); return union(P(r.children[2] as HTMLElement), P(r.lastElementChild as HTMLElement)); };
    REG = [[grow(P(strip), 6)], [grow(P(rwEl('08:15')), 5)], [grow(union(P(st[2]), P(st[4])), 6), grow(union(seats('07:00'), seats('07:30')), 6)],
      [grow(union(P(st[3]), P(st[4])), 6), grow(P(app.querySelector('.keyRow') as HTMLElement), 2), grow(P(rwEl('08:30').children[2] as HTMLElement), 4), grow(P(rwEl('08:30').lastElementChild as HTMLElement), 4)]];
  }
  function buildSpots() {
    app.querySelectorAll<HTMLElement>('.spot').forEach((sp, i) => {
      const holes = REG[i].map(r => '<rect x="' + r.x + '" y="' + r.y + '" width="' + r.w + '" height="' + r.h + '" rx="10" fill="#000"/>').join('');
      sp.innerHTML = '<svg width="' + W + '" height="' + H + '" aria-hidden="true"><defs><mask id="gr-tmk' + i + '"><rect width="' + W + '" height="' + H + '" fill="#fff"/>' + holes + '</mask></defs><rect width="' + W + '" height="' + H + '" fill="rgb(6 6 6 / ' + DIMS[i] + ')" mask="url(#gr-tmk' + i + ')"/></svg>' +
        REG[i].map(r => '<div class="ring" style="left:' + r.x + 'px;top:' + r.y + 'px;width:' + r.w + 'px;height:' + r.h + 'px"></div>').join('');
    });
  }

  /* ── layout: where the camera goes for each scene ── */
  function setHint() {
    // What the hint says is what the device can do: a mouse drags (and clicks), a finger taps.
    (tbar.querySelector('#tbHint') as HTMLElement).textContent = FINE
      ? 'Drag a group to another time, or click a group then a time. Click an open seat to book. Click a group to check in or cancel.'
      : 'Tap a group, then a time to move it. Tap an open seat to book. Tap a group to check in or cancel.';
  }
  const LTOP = 64;
  function layout() {
    vw = host.clientWidth; vh = host.clientHeight; mob = vw <= 760;
    host.classList.toggle('mob', mob);
    BAR = mob ? 84 : 56; LB = mob ? 52 : 56;
    host.style.setProperty('--bar', BAR + 'px'); host.style.setProperty('--lb', LB + 'px');
    W = vw; H = vh - BAR;
    app.classList.toggle('narrow', W < 600);
    app.style.width = W + 'px'; app.style.height = H + 'px'; dev.style.width = W + 'px'; dev.style.height = H + 'px';
    setHint();
    const pad = clamp(vw * .05, 32, 88), tww = clamp(vw * .27, 300, 430), gap = clamp(vw * .05, 36, 90);
    host.style.setProperty('--pad', pad + 'px'); host.style.setProperty('--tw', tww + 'px');
    buildRegions(); buildSpots();
    const mk = (o: Partial<Cam>): Cam => ({ e: 0, o: 1, drift: 1, pa: 0, rx: 0, ry: 0, fx: 0, fy: 0, s: 1, sx: 0, sy: 0, ml0: -999, ml1: -900, mr0: vw + 900, mr1: vw + 999, ...o });
    const st = strip, r815 = P(rwEl('08:15')), r730 = P(rwEl('07:30')), seat0 = P(rwEl('08:15').children[2] as HTMLElement);
    LIVE = mk({ fx: 0, fy: 0, s: 1, sx: 0, sy: BAR, e: 1, drift: 0 });
    const t0 = q('.tx0'), tb = t0.offsetTop + t0.offsetHeight;
    let c: Cam[], sCo = 1;
    if (!mob) {
      const aR = { x0: pad, x1: vw - pad - tww - gap }, aL = { x0: pad + tww + gap, x1: vw - pad };
      const top = tb + 40, bot = vh - LB + 40, s0 = Math.min(clamp((bot - top) / H, .3, .64), vw * .74 / W);
      const s1 = Math.min((aR.x1 - aR.x0) / W, (vh - LTOP - LB - 70) / H); sCo = s1;
      const sph = Math.min(.95, (vh - LTOP - LB - 44) / 720), phW = 352 * sph;
      PH = { x: aL.x0 + phW / 2, y: vh / 2, s: sph };
      const s3 = .82, s4 = .8, fx4 = 900;
      c = [
        mk({ fx: W / 2, fy: H / 2, s: s0, sx: vw / 2, sy: top + H * s0 / 2, rx: 7, ry: 0 }),
        mk({ fx: W / 2, fy: H / 2, s: s1, sx: (aR.x0 + aR.x1) / 2, sy: vh / 2, rx: 3, ry: 6 }),
        mk({ fx: seat0.x - 10, fy: r815.y + r815.h / 2, s: .62, sx: aL.x0 + phW + 34, sy: vh / 2, rx: 2, ry: -5, pa: 1 }),
        mk({ fx: W * .66, fy: (12 + r730.y + r730.h) / 2, s: s3, sx: (aR.x0 + aR.x1) / 2, sy: vh / 2, rx: 2, ry: 5 }),
        mk({ fx: fx4, fy: (P(st).y + P(rwEl('08:30')).y + P(rwEl('08:30')).h) / 2, s: s4, sx: aL.x1 - (W - fx4) * s4, sy: vh / 2, rx: 2, ry: -5, ml0: aL.x0 - 70, ml1: aL.x0 + 20 }),
      ];
    } else {
      // The sheet's window sits above the words, and is as tall as each scene's words leave it (the words never cover it).
      const winTop = LTOP + 4, rise = parseFloat(getComputedStyle(txs[1]).bottom) || 28;
      MWS = txs.map((t, n) => { const bot = (n === 0 || n >= CTA) ? Math.round(vh * .57) : Math.round(clamp(vh - t.offsetHeight - rise - 18, vh * .36, vh * .64)); return { top: winTop, bot, c: (winTop + bot) / 2 }; });
      SCH = MWS.map(m => vh - m.bot); MW = MWS[Math.min(idx, CTA)] || MWS[1];
      host.style.setProperty('--sch', (SCH[Math.min(idx, CTA)] ?? vh * .43) + 'px');
      const winH = MWS[4].bot - winTop;
      const mc = (n: number, fy: number, extra?: Partial<Cam>) => { const m = MWS[n], sy = clamp(m.c, m.bot - (H - fy), fy + m.top + 6); return mk({ fx: W / 2, fy, s: 1, sx: vw / 2, sy, ...(extra || {}) }); };
      const s0m = Math.min(.74, (vh - tb - 40 - LB) / H);
      const ps = .78; PH = { x: vw / 2, y: winTop + 290 * ps, s: ps };
      c = [
        mk({ fx: W / 2, fy: H / 2, s: s0m, sx: vw / 2, sy: tb + 34 + H * s0m / 2 }),
        mc(1, P(st).y + P(st).h / 2 + 50),
        mc(2, r815.y + r815.h / 2, { pa: 1 }),
        mc(3, H - winH / 2), mc(4, P(st).y + P(st).h / 2 + 90),
      ];
    }
    // The checkout (scene 3): the whole screen in the sheet's place, so the full-screen checkout reads at once.
    COCAM = { ...c[3], fx: W / 2, fy: H / 2, s: mob ? clamp((MWS[3].bot - LTOP - 4) / H, .3, 1) : sCo, ...(mob ? { sy: MWS[3].c } : {}) };
    // Book a call: the sheet slips away and the words stay.
    c.push({ ...c[4], o: 0, s: c[4].s * .6, pa: 0, ml0: -999, ml1: -900, mr0: vw + 900, mr1: vw + 999, sx: vw / 2 });
    CFG = c.concat([LIVE]);
    if (!tw) Object.assign(cam, CFG[idx]);
    txs.forEach((t, i) => { if (i > 0 && i < CTA) { t.classList.remove('l', 'r'); t.classList.add(SIDE[i]); } });
  }

  /* ── the camera: one tween on its own clock, plus a slow idle drift ── */
  function tweenCam(to: Cam, dur: number, done?: () => void) {
    swDir = to.sx >= cam.sx ? 1 : -1;
    tw = { from: { ...cam }, to, dur, t0: performance.now(), done };
  }
  let lastTf = '', lastPh = '';
  function frame(now?: number) {
    raf = requestAnimationFrame(frame);
    if (!visible && !liveNow) return;
    now = now || performance.now();
    if (tw) {
      const p = clamp((now - tw.t0) / tw.dur, 0, 1), e = EASE(p);
      (Object.keys(tw.to) as (keyof Cam)[]).forEach(k => { cam[k] = tw!.from[k] + (tw!.to[k] - tw!.from[k]) * e; });
      swing = Math.sin(Math.PI * p);
      if (p >= 1) { const dn = tw.done; Object.assign(cam, tw.to); tw = null; swing = 0; if (dn) dn(); }
    }
    const c = cam, dr = c.drift, sw = mob ? 0 : swing;
    const dx = Math.sin(now / 12000 * 6.2832) * (mob ? 2 : 4) * dr, dy = Math.cos(now / 9500 * 6.2832) * (mob ? 2 : 3) * dr, da = Math.sin(now / 14000 * 6.2832) * (mob ? 0 : .35) * dr;
    const s = c.s * (1 - .05 * sw), rx = c.rx * (mob ? 0 : 1) + 2.5 * sw + da, ry = c.ry * (mob ? 0 : 1) + swDir * 4 * sw + da;
    const tf = (c.drift === 0 && !tw && c.e >= 1)
      ? 'translate3d(' + c.sx + 'px,' + c.sy + 'px,0)'
      : 'translate3d(' + (c.sx + dx).toFixed(2) + 'px,' + (c.sy + dy).toFixed(2) + 'px,0) rotateX(' + rx.toFixed(3) + 'deg) rotateY(' + ry.toFixed(3) + 'deg) scale(' + s.toFixed(5) + ') translate3d(' + (-c.fx).toFixed(2) + 'px,' + (-c.fy).toFixed(2) + 'px,0)';
    if (tf !== lastTf) { dev.style.transform = tf; lastTf = tf; }
    dev.style.opacity = c.o.toFixed(3);
    dev.style.visibility = c.o < .004 ? 'hidden' : 'visible';
    const ss = (c.e >= 1 && !tw) ? 1 : s;
    dev.style.setProperty('--b', (12 / ss).toFixed(2) + 'px');
    bez.style.opacity = (1 - clamp(c.e * 2.2, 0, 1)).toFixed(3);
    app.style.borderRadius = (6 / ss * (1 - c.e)).toFixed(2) + 'px';
    app.style.setProperty('--u', (1 / ss).toFixed(3) + 'px'); app.style.setProperty('--k', (1 / ss).toFixed(3));
    /* the phone */
    phFade += (phFadeT - phFade) * .07;
    const ptg = c.pa > .985 ? 1 : 0; phIn += (ptg - phIn) * (ptg ? .06 : .3);
    const pa = phIn * phFade, ph1 = 'translate3d(' + (PH.x - 176) + 'px,' + (PH.y - 360 + (1 - phIn) * 56 + dy).toFixed(2) + 'px,0) rotateX(' + (rx * .5).toFixed(3) + 'deg) rotateY(' + (ry * .6).toFixed(3) + 'deg) scale(' + PH.s + ')';
    if (ph1 !== lastPh) { phWrap.style.transform = ph1; lastPh = ph1; }
    phWrap.style.opacity = pa.toFixed(3); phoneEl.style.setProperty('--k', (1 / PH.s).toFixed(3));
    /* mask that fades the sheet where it would run under the words */
    const mkS = (c.ml1 > -50 || c.mr0 < vw + 50) ? 'linear-gradient(to right, transparent ' + c.ml0.toFixed(0) + 'px, #000 ' + c.ml1.toFixed(0) + 'px, #000 ' + c.mr0.toFixed(0) + 'px, transparent ' + c.mr1.toFixed(0) + 'px)' : 'none';
    if (mkS !== lastMask) { camEl.style.webkitMaskImage = camEl.style.maskImage = mkS; lastMask = mkS; }
    /* depth: soft, darker background that drifts against the camera; vignette; bars */
    bgl.style.transform = 'translate3d(' + (-(c.sx - vw / 2) * .1).toFixed(1) + 'px,' + (-(c.sy - vh / 2) * .1).toFixed(1) + 'px,0) scale(' + (1.12 - c.e * .1).toFixed(3) + ')';
    bgl.style.opacity = (.5 * (1 - c.e)).toFixed(3); vig.style.opacity = (c.o * (1 - c.e)).toFixed(3);
    const e1 = c.e;
    lbT.style.height = (LTOP + (BAR - LTOP) * e1).toFixed(1) + 'px';
    lbB.style.transform = 'translate3d(0,' + (e1 * 101).toFixed(1) + '%,0)';
    let bo = clamp((e1 - .7) / .3, 0, 1); bo = bo * bo * (3 - 2 * bo);
    tbar.style.opacity = bo.toFixed(3); tbar.style.transform = 'translate3d(0,' + ((1 - bo) * -8).toFixed(1) + 'px,0)';
    dotsEl.style.opacity = (1 - clamp(e1 * 3, 0, 1)).toFixed(3);
  }

  /* ── words ── */
  const showTx = (i: number) => { const t = txs[i]; setInert(t, false); t.classList.add('in'); };
  const hideTx = (i: number) => { const t = txs[i]; if (!t) return; t.classList.remove('in'); setInert(t, true); };
  txs.forEach(t => setInert(t, true));

  /* ── scene control ── */
  function stopActing() {
    app.querySelectorAll('.spot').forEach(s => s.classList.remove('on'));
    curHide(curApp); curHide(curPh);
  }
  const setBusy = (v: boolean) => { busy = v; host.dataset.busy = v ? '1' : '0'; };
  function go(n: number) {
    if (busy || n === idx || n < 0 || n > TRY) return false;
    setBusy(true); host.classList.add('seen');
    const from = idx, tok = ++runTok, dur = (n === TRY || from === TRY || n === CTA || from === CTA) ? 1750 : 1600;
    idx = n; host.dataset.scene = String(n);
    if (n >= CTA) host.dataset.cta = '1'; else delete host.dataset.cta;
    Array.from(dotsEl.children).forEach((b, i) => b.setAttribute('aria-current', i === n ? 'true' : 'false'));
    hideTx(from); stopActing();
    if (mob && SCH[n] !== undefined && n <= CTA) { host.style.setProperty('--sch', SCH[n] + 'px'); MW = MWS[n]; }
    if (from === TRY) { refocus = true; setLive(false); }
    later(() => { if (tok === runTok) baseState(); }, dur * .3);
    tweenCam(CFG[n], dur, () => settle(n, tok));
    later(() => { if (tok === runTok) setBusy(false); }, dur + 380);
    return true;
  }
  const SEQ: (null | ((tok: number) => Promise<void>))[] = [null, seq1, seq2, seq3, seq4];
  function settle(n: number, tok: number) {
    if (tok !== runTok) return;
    if (n === TRY) { setLive(true); return; }
    showTx(n);
    if (refocus && n === 4) { refocus = false; (host.querySelector('#tryBtn') as HTMLElement | null)?.focus({ preventScroll: true }); }
    if (n >= 1 && n <= 4) {
      later(() => { if (tok === runTok) app.querySelectorAll('.spot')[n - 1].classList.add('on'); }, 350);
      (SEQ[n] as (tok: number) => Promise<void>)(tok).catch(e => { if (e !== CANCEL) console.error(e); });
    }
  }

  /* the full-screen demo: the page behind goes inert, scrolling it is stopped, and Esc or Exit comes back */
  let inerted: Element[] = [];
  const lockWheel = (e: WheelEvent) => { if (!(e.target as HTMLElement).closest('.bd, .pnl') && !(e.target as HTMLElement).closest('.coBody')) e.preventDefault(); };
  const lockKeys = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
    if ([' ', 'PageDown', 'PageUp', 'End', 'Home', 'ArrowDown', 'ArrowUp'].includes(e.key)) e.preventDefault();
  };
  // A finger: only the sheet and the panel scroll, and only inside themselves (at their top or bottom the page behind must not move).
  let ty0 = 0;
  const lockTouchStart = (e: TouchEvent) => { ty0 = e.touches[0] ? e.touches[0].clientY : 0; };
  const lockTouch = (e: TouchEvent) => {
    if (e.touches.length > 1) { if (e.cancelable) e.preventDefault(); return; }
    const sc = ((e.target as HTMLElement).closest?.('.bd, .pnl') || (e.target as HTMLElement).closest?.('.coBody')) as HTMLElement | null, dy = (e.touches[0] ? e.touches[0].clientY : ty0) - ty0;
    const atTop = !sc || sc.scrollTop <= 0, atEnd = !sc || sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1;
    if (!sc || (dy > 0 && atTop) || (dy < 0 && atEnd)) { if (e.cancelable) e.preventDefault(); }
  };
  function lockPage(v: boolean) {
    inerted.forEach(el => setInert(el, false)); inerted = [];
    window.removeEventListener('wheel', lockWheel); window.removeEventListener('keydown', lockKeys);
    document.removeEventListener('touchstart', lockTouchStart); document.removeEventListener('touchmove', lockTouch);
    if (!v) return;
    const top = host.closest('[data-home-root]');
    if (top) Array.from(top.children).forEach(el => {
      if (!el.contains(host)) { setInert(el, true); inerted.push(el); }
      else Array.from(el.children).forEach(c2 => { if (!c2.contains(host)) { setInert(c2, true); inerted.push(c2); } });
    });
    window.addEventListener('wheel', lockWheel, { passive: false }); window.addEventListener('keydown', lockKeys);
    document.addEventListener('touchstart', lockTouchStart, { passive: true }); document.addEventListener('touchmove', lockTouch, { passive: false });
  }
  function setLive(v: boolean) {
    liveNow = v; tbar.classList.toggle('live', v); setInert(app, !v); setInert(tbar, !v); host.classList.toggle('live', v);
    lockPage(v);
    baseState();
    if (v) (tbar.querySelector('#reset') as HTMLElement).focus({ preventScroll: true });
  }
  const exitDemo = () => { go(4); };
  function nudge(fy: number, ms: number) { const c2 = { ...cam }; c2.fy = fy; c2.sy = clamp(MW.c, MW.bot - (H - fy), fy + MW.top + 6); tweenCam(c2, ms); }

  /* ── acted moments: real state, real render ── */
  async function seq1(tok: number) {
    await sleep(400, tok);
    if (mob) { const rr = P(rwEl('08:15')); nudge(rr.y + rr.h / 2 + 30, 1300); await sleep(1700, tok); }
    const from = mob ? '08:30' : '09:30', to = '08:15', gi = mob ? 1 : 0;
    const el = bd.querySelector('.seat[data-g="' + from + '|' + gi + '"]') as HTMLElement, p = P(el);
    const gx = p.x + Math.min(p.w * .35, 40), gy = p.y + p.h / 2;
    curShow(curApp, clamp(gx + 260, 20, W - 40), clamp(gy + 170, 20, H - 40));
    await curMove(curApp, gx, gy, 1100, tok);
    curTap(curApp); el.classList.add('pressed'); await sleep(260, tok);
    const g = rowAt(from).g[gi];
    bd.querySelectorAll<HTMLElement>('.rw').forEach(rw => { const r = rowAt(rw.dataset.t as string); if (r.t !== from) rw.classList.add(canTake(r, from, g.n) ? 'dropOk' : 'dropNo'); });
    const gh = document.createElement('div'); gh.className = el.className.replace('pressed', '') + ' ghost'; gh.innerHTML = el.innerHTML;
    gh.style.cssText = 'left:' + p.x + 'px;top:' + p.y + 'px;width:' + p.w + 'px;height:' + p.h + 'px;'; app.appendChild(gh);
    el.classList.remove('pressed'); el.classList.add('lift');
    const tr = P(rwEl(to).children[2] as HTMLElement), tx = tr.x + Math.min(p.w * .35, 40), ty = tr.y + tr.h / 2, tgt = rwEl(to);
    await curMove(curApp, tx, ty, 1350, tok, (x, y) => {
      gh.style.transform = 'translate3d(' + (x - gx).toFixed(1) + 'px,' + (y - gy).toFixed(1) + 'px,0) rotate(-1.2deg)';
      tgt.classList.toggle('dropOver', Math.abs(y - ty) < 30);
    });
    await sleep(240, tok);
    gh.remove(); curTap(curApp);
    bd.querySelectorAll('.rw').forEach(rw => rw.classList.remove('dropOk', 'dropNo', 'dropOver'));
    S.glow = to; moveTo(from, gi, to);
    await sleep(2600, tok); curHide(curApp);
  }
  async function seq2(tok: number) {
    await sleep(1000, tok);
    const card = phEl.querySelector('.tc') as HTMLElement, p = PP(card);
    curShow(curPh, p.x + p.w + 40, p.y + p.h + 150);
    await curMove(curPh, p.x + p.w * .42, p.y + 28, 1100, tok);
    curTap(curPh); card.classList.add('pressed'); await sleep(380, tok);
    phView('players', 2); await sleep(900, tok);
    const seg = phEl.querySelector('[data-n="3"]') as HTMLElement, qd = PP(seg);
    await curMove(curPh, qd.x + qd.w / 2, qd.y + qd.h / 2, 950, tok);
    curTap(curPh); await sleep(150, tok); phView('players', 3); await sleep(750, tok);
    const cf = phEl.querySelector('.gConf') as HTMLElement, z = PP(cf);
    await curMove(curPh, z.x + z.w * .5, z.y + z.h / 2, 950, tok);
    curTap(curPh); await sleep(300, tok);
    rowAt('08:15').g.push({ name: 'Jordan Reyes', n: 3, src: 'online' });
    S.glow = '08:15'; S.landed = 'Jordan Reyes@08:15'; render();
    phView('done', 3);
    await sleep(1200, tok); curHide(curPh);
    if (mob) { await sleep(500, tok); phFadeT = 0; }
  }
  async function seq3(tok: number) {
    await sleep(400, tok);
    const sp = P(strip);
    if (!mob) { app.style.setProperty('--pt', (sp.y + sp.h + 12) + 'px'); app.classList.add('lowPnl'); }
    const el = bd.querySelector('.seat[data-g="07:30|0"]') as HTMLElement, p = P(el);
    curShow(curApp, clamp(p.x + p.w + 200, 20, W - 40), clamp(p.y + 180, 20, H - 40));
    await curMove(curApp, p.x + Math.min(p.w * .4, 50), p.y + p.h / 2, 1150, tok);
    curTap(curApp); await sleep(240, tok);
    closePop(); S.sel = { t: '07:30', gi: 0 }; S.open = '07:30'; render();
    await sleep(900, tok);
    const btn = pnl.querySelector('.ciWide') as HTMLElement, b = P(btn);
    await curMove(curApp, b.x + b.w * .5, b.y + b.h / 2, 1000, tok);
    curTap(curApp); await sleep(240, tok);
    act('in', 0);   // Check in opens the full-screen checkout; the camera pulls back to take in the whole screen
    tweenCam(COCAM, 1300); await sleep(1700, tok);
    // The checkout, step by step, as a person would tap through it.
    const hit = async (sel: string, wait: number) => {
      const t = coEl.querySelector(sel) as HTMLElement | null; if (!t) return;
      const r = P(t);
      await curMove(curApp, r.x + r.w * .5, r.y + r.h * .5, 850, tok);
      curTap(curApp); await sleep(220, tok); t.click(); await sleep(wait, tok);
    };
    await sleep(500, tok);
    await hit('[data-co="next"]', 1100);
    await hit('[data-co="add"][data-v="hot"]', 900);
    await hit('[data-co="next"]', 1100);
    await hit('[data-co="tender"][data-v="reader"]', 900);
    await hit('[data-co="pay"]', 1300);
    await hit('[data-co="rcpt"][data-v="text"]', 1100);
    await hit('[data-co="done"]', 500);
    tweenCam(CFG[3], 1300);
    await sleep(1800, tok); curHide(curApp);
    S.open = null; S.sel = null; render();
    strip.querySelectorAll('div').forEach((d, i) => { if (i >= 2) d.classList.add('glow'); });
    if (mob) { await sleep(500, tok); nudge(sp.y + sp.h / 2 + 60, 1300); }
  }
  async function seq4(tok: number) {
    await sleep(400, tok);
    const kids = strip.children as HTMLCollectionOf<HTMLElement>, lg = app.querySelector('#lg') as HTMLElement;
    const pulse = (d: HTMLElement) => { d.classList.remove('glow'); void d.offsetWidth; d.classList.add('glow'); };
    const cx = (el: HTMLElement, fx?: number) => { const p = P(el); return [p.x + p.w * (fx || .5), p.y + p.h / 2]; };
    let a = cx((lg.querySelector('.kOk') as HTMLElement).parentElement as HTMLElement, .4);
    curShow(curApp, clamp(a[0] + 200, 20, W - 40), clamp(a[1] + 150, 20, H - 40));
    await curMove(curApp, a[0], a[1], 1100, tok); await sleep(650, tok);
    a = cx((lg.querySelector('.kWarn') as HTMLElement).parentElement as HTMLElement, .4); await curMove(curApp, a[0], a[1], 800, tok); await sleep(650, tok);
    a = cx(kids[3]); await curMove(curApp, a[0], a[1], 900, tok); pulse(kids[3]); await sleep(800, tok);
    a = cx(kids[4]); await curMove(curApp, a[0], a[1], 800, tok); pulse(kids[4]); await sleep(900, tok);
    if (mob) { const rr = P(rwEl('08:30')); nudge(rr.y + rr.h / 2 + 40, 1200); await sleep(1500, tok); }
    const ken = bd.querySelector('.seat[data-g="08:30|0"]') as HTMLElement, sam = bd.querySelector('.seat[data-g="08:30|1"]') as HTMLElement;
    a = cx(ken, .3); await curMove(curApp, a[0], a[1], 1000, tok); ken.classList.add('pressed'); await sleep(900, tok); ken.classList.remove('pressed');
    a = cx(sam, .3); await curMove(curApp, a[0], a[1], 800, tok); sam.classList.add('pressed'); await sleep(2200, tok);
    curHide(curApp);
  }

  /* ── input: gestures from film-input.ts, Esc here ── */
  const stopInput = attachFilmInput(box, host, { count: NS, index: () => idx, busy: () => busy, go, locked: () => idx === TRY || liveNow });
  const onEsc = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !isLive()) return;
    if (C) { if (C.paid) finishCo(); else closeCo(true); }
    else if (!ov.hidden) closeConfirm();
    else if (popHost.firstChild) closePop();
    else if (S.open || S.sel) { S.open = null; S.sel = null; render(); }
    else exitDemo();
  };
  window.addEventListener('keydown', onEsc);
  const dotBtns = DOT_NAMES.map((nm, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('aria-label', `Scene ${i + 1} of ${NS}: ${nm}`); b.setAttribute('aria-current', i === 0 ? 'true' : 'false');
    b.addEventListener('click', () => { go(i); });
    dotsEl.appendChild(b); return b;
  });
  const onExit = () => exitDemo(), onTry = () => { go(TRY); }, onCall = () => scrollToCall();
  const exitBtn = tbar.querySelector('#exit') as HTMLElement, tryBtn = host.querySelector('#tryBtn') as HTMLElement, callBtn = host.querySelector('[data-call]') as HTMLElement | null;
  exitBtn.addEventListener('click', onExit); tryBtn.addEventListener('click', onTry); callBtn?.addEventListener('click', onCall);

  /* background depth layer (blurred rows, purely decorative) */
  let bh = '';
  for (let r = 0; r < 14; r++) for (let c = 0; c < 5; c++) bh += '<i style="left:' + (c * 20 + (r % 2) * 5) + '%;top:' + (r * 7.4) + '%;width:' + (90 + ((r * 7 + c * 13) % 5) * 44) + 'px;background:' + (((r * 3 + c) % 7 === 0) ? '#1d3326' : '#202422') + '"></i>';
  bgl.innerHTML = bh;

  /* only draw while the film is on screen (the full-screen demo always draws) */
  const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; }) : null;
  io?.observe(box);

  /* ── boot ── */
  setInert(app, true); setInert(tbar, true);
  const boot = () => {
    if (booted || dead) return; booted = true;
    layout(); host.dataset.scene = '0'; host.dataset.busy = '1';
    const to = CFG[0], from: Cam = { ...to };
    from.s = to.s * .88; from.sy = to.sy + 50; from.rx = to.rx + 12; from.o = 0; from.drift = 1;
    Object.assign(cam, from);
    const tok = ++runTok;
    tweenCam(to, 2300, () => showTx(0));
    later(() => { if (tok === runTok) setBusy(false); }, 2300 + 600);
    raf = requestAnimationFrame(frame);
  };
  if (document.fonts && document.fonts.ready) { document.fonts.ready.then(boot); later(boot, 1500); } else boot();
  let rz = 0;
  const onResize = () => {
    // The address bar sliding away or a keyboard opening changes the height only: never redo the layout for it (the film uses the small
    // screen height, and the full-screen demo follows the screen in CSS), and never reset the demo a person is using.
    if (Math.abs(host.clientWidth - vw) < 2 && (liveNow || (Math.abs(host.clientHeight - vh) < 120 && mob))) return;
    clearTimeout(rz);
    rz = window.setTimeout(() => {
      if (!booted || dead) return;
      const keep = liveNow ? S : null;
      layout(); if (!tw) Object.assign(cam, CFG[idx]);
      if (keep) { S = keep; render(); }
    }, 150);
  };
  window.addEventListener('resize', onResize);

  return () => {
    dead = true; ++runTok; cancelAnimationFrame(raf); clearTimeout(rz); clearTimeout(tT);
    timers.forEach(t => clearTimeout(t));
    stopInput(); io?.disconnect(); lockPage(false);
    window.removeEventListener('keydown', onEsc); window.removeEventListener('resize', onResize);
    exitBtn.removeEventListener('click', onExit); tryBtn.removeEventListener('click', onTry); callBtn?.removeEventListener('click', onCall);
    app.remove(); phWrap.innerHTML = ''; tbar.innerHTML = ''; bgl.innerHTML = '';
    dotBtns.forEach(b => b.remove());
    [dev, camEl, phWrap, tbar, lbT, lbB, dotsEl, bez, vig, bgl].forEach(el => el.removeAttribute('style'));
    camEl.style.webkitMaskImage = camEl.style.maskImage = '';
    txs.forEach(t => { t.classList.remove('in', 'l', 'r'); setInert(t, false); });
    txs[0]?.classList.add('in');
    delete host.dataset.scene; delete host.dataset.cta; delete host.dataset.busy;
    host.classList.remove('seen', 'mob', 'live');
  };
}

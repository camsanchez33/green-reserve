// Feature films (Cam 2026-11-29, the approved mockups): the camera for the screenshot films. A laptop or a phone, each
// holding the page's real screenshots, flies from scene to scene; the words sit beside it; a soft ring and a cursor point
// at what the sentence is about. This is the mockup's engine (films/_build/engine.js) as a module: it works inside the
// page's full-screen section (not a fixed stage) and gets its gestures from film-input.ts. Client only.
import { SHOTS, filmShots, type FeaturePage, type FilmStep, type Region } from './feature-pages';
import { attachFilmInput, scrollToCall } from './film-input';

type Cam = { fx: number; fy: number; s: number; sx: number; sy: number; rx: number; ry: number; o: number; drift: number };
type Mask = { ml0: number; ml1: number; mr0: number; mr1: number };
type Dev = { t: 'L' | 'P'; el: HTMLElement; scr: HTMLElement; g: { w: number; h: number; k: number }; cam: Cam; shot: string | null; curEl: HTMLElement; cx: number; cy: number };
type Cfg = { dev: 'L' | 'P' | null; cam?: Cam; also?: Cam; mask: Mask; sx: number };
type Step = Omit<FilmStep, 'shot'> & { shot: string | null };
type Scene = { dot: string; steps: Step[] };

const GEO = { L: { w: 1440, h: 900, k: 1440 / 2160 }, P: { w: 390, h: 844, k: 390 / 1170 } };
const NONE: Mask = { ml0: -999, ml1: -900, mr0: 99999, mr1: 99999 };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const sstep = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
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
const EASE = bezier(.65, 0, .35, 1);
const CUR_SVG = '<svg viewBox="0 0 18 24" aria-hidden="true"><path d="M1.5 1.5v17l4.6-4.2 3 6.7 3-1.3-3-6.6 6.3-.2z" fill="#fff" stroke="#141814" stroke-width="1.4" stroke-linejoin="round"/></svg><i></i>';
const setInert = (el: HTMLElement, v: boolean) => { (el as HTMLElement & { inert: boolean }).inert = v; };

/** Starts the film inside `host` (the `.gr-shots` element, whose words the page already rendered). Returns the stop function. */
export function mountFilm(host: HTMLElement, page: FeaturePage): () => void {
  const box = host.parentElement as HTMLElement;
  const q = <T extends HTMLElement>(sel: string) => host.querySelector(sel) as T;
  const camEl = q('.cam'), bgl = q('.bgl'), dotsEl = q('.dots'), txs = Array.from(host.querySelectorAll<HTMLElement>('.tx'));
  const mobQ = window.matchMedia('(max-width: 760px)');

  // The scenes' steps for this screen: a phone takes its own tighter regions and crop (`m`) and the close-ups only it makes (`only: 'phone'`).
  const sceneSteps = (sc: FeaturePage['scenes'][number], phone: boolean): Step[] =>
    sc.steps.filter(s => phone || s.only !== 'phone').map(s => (phone && s.m ? { ...s, regions: s.m.regions, cursor: s.m.cursor, clip: s.m.clip ?? s.clip } : s));
  const build = (phone: boolean): Scene[] => [
    { dot: 'Introduction', steps: [{ shot: page.intro, regions: [] }] },
    ...page.scenes.map(sc => ({ dot: sc.h, steps: sceneSteps(sc, phone) })),
    { dot: 'Book a call', steps: [{ shot: null, regions: [] }] },
  ];
  let SC: Scene[] = build(mobQ.matches);
  const NS = SC.length, CALL = NS - 1;
  const shotsUsed = filmShots(page);
  const devOf = (shot: string): 'L' | 'P' => (SHOTS[shot].device === 'phone' ? 'P' : 'L');

  let SCH: number[] = [], vw = 0, vh = 0, mob = false, LB = 56, idx = 0, stepI = 0, busy = true, runTok = 0, CFG: Cfg[][] = [], dead = false, visible = true, raf = 0;
  let M: Mask = { ...NONE }, G = { x: 0, y: 0 }, swing = 0, swDir = 1, loadedAll = false;
  let tw: null | { t0: number; dur: number; from: Record<string, Cam>; to: Record<string, Cam>; mode: Record<string, string | null>; gf: { x: number; y: number }; gt: { x: number; y: number }; mf: Mask; mt: Mask; done?: () => void } = null;
  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, ms)); };
  const CANCEL = { c: 1 };

  /* devices: one laptop and/or one phone, each holding its real screenshots */
  const devs: Record<string, Dev> = {};
  // A phone loads the smaller picture, unless a step zooms so far in that it would be soft: then it gets the full one.
  const hi = new Set<string>();
  const src = (key: string) => `/home/shots/features/film/${key}${mobQ.matches && !hi.has(key) ? '-m' : ''}.webp`;
  const imgs: Record<string, HTMLImageElement> = {};
  shotsUsed.forEach(key => {
    const t = devOf(key);
    let d = devs[t];
    if (!d) {
      const el = document.createElement('div');
      el.className = 'dev ' + t; el.style.width = GEO[t].w + 'px'; el.style.height = GEO[t].h + 'px';
      el.innerHTML = '<div class="bez"></div>' + (t === 'L' ? '<div class="base"></div>' : '') + '<div class="scr"></div>';
      camEl.appendChild(el);
      const cur = document.createElement('div'); cur.className = 'cur'; cur.innerHTML = CUR_SVG;
      const scr = el.querySelector('.scr') as HTMLElement; scr.appendChild(cur);
      d = devs[t] = { t, el, scr, g: GEO[t], cam: { fx: 0, fy: 0, s: 1, sx: 0, sy: 0, rx: 0, ry: 0, o: 0, drift: 1 }, shot: null, curEl: cur, cx: 0, cy: 0 };
    }
    const im = document.createElement('img');
    im.className = 'sh'; im.alt = SHOTS[key].alt; im.setAttribute('aria-hidden', 'true'); im.setAttribute('data-k', key); im.decoding = 'async';
    d.scr.insertBefore(im, d.curEl); imgs[key] = im;
  });
  // The first picture loads at once; the rest once the opening has settled (a phone never waits on pictures it has not reached).
  const load = (key: string) => { const im = imgs[key]; if (im && !im.getAttribute('src')) im.src = src(key); };
  const reload = () => shotsUsed.forEach(k => { const im = imgs[k], cur = im.getAttribute('src'); if (cur && cur !== src(k)) im.src = src(k); });
  const loadRest = () => { if (loadedAll) return; loadedAll = true; shotsUsed.forEach(load); };
  load(page.intro);

  /* spotlights: dim and ring, one per step that has regions, drawn in the device's own units (rebuilt when the steps change with the screen) */
  const rect = (st: Step, d: Dev) => {
    const k = d.g.k; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    st.regions.forEach(r => { x0 = Math.min(x0, r[0]); y0 = Math.min(y0, r[1]); x1 = Math.max(x1, r[2]); y1 = Math.max(y1, r[3]); });
    return { x: x0 * k, y: y0 * k, w: (x1 - x0) * k, h: (y1 - y0) * k };
  };
  function buildSpots() {
    host.querySelectorAll('.spot').forEach(e => e.remove());
    SC.forEach((sc, n) => sc.steps.forEach((st, j) => {
      if (!st.shot || !st.regions.length) return;
      const d = devs[devOf(st.shot)], k = d.g.k, W = d.g.w, H = d.g.h, id = `gr-mk${n}_${j}`;
      const rs = st.regions.map(r => ({ x: r[0] * k, y: r[1] * k, w: (r[2] - r[0]) * k, h: (r[3] - r[1]) * k }));
      const holes = rs.map(r => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="10" fill="#000"/>`).join('');
      const sp = document.createElement('div'); sp.className = 'spot'; sp.id = `gr-sp${n}_${j}`;
      sp.innerHTML = `<svg width="${W}" height="${H}" aria-hidden="true"><defs><mask id="${id}"><rect width="${W}" height="${H}" fill="#fff"/>${holes}</mask></defs><rect width="${W}" height="${H}" fill="rgb(6 6 6 / ${d.t === 'P' ? .6 : .52})" mask="url(#${id})"/></svg>` +
        rs.map(r => `<div class="ring" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px"></div>`).join('');
      d.scr.appendChild(sp);
    }));
  }

  /* layout: where the camera goes for every scene and step */
  function layout() {
    vw = host.clientWidth; vh = host.clientHeight; mob = vw <= 760;
    host.classList.toggle('mob', mob);
    SC = build(mob); buildSpots();
    if (stepI >= SC[idx].steps.length) stepI = 0;
    const LT = 64; LB = mob ? 52 : 56;
    host.style.setProperty('--lb', LB + 'px');
    const pad = clamp(vw * .045, 32, 80), tww = clamp(vw * .25, 300, 400), gap = clamp(vw * .035, 24, 60);
    host.style.setProperty('--pad', pad + 'px'); host.style.setProperty('--tw', tww + 'px');
    // On a phone the picture's window sits above the words, and is as tall as this scene's words leave it (the words never cover it).
    const winTop = LT + 4, rise = mob ? parseFloat(getComputedStyle(txs[1] || txs[0]).bottom) || 28 : 0;
    const winBots = SC.map((_, n) => (!mob || n === 0 || n === CALL) ? Math.round(vh * .57) : Math.round(clamp(vh - txs[n].offsetHeight - rise - 18, vh * .36, vh * .64)));
    SCH = winBots.map(b => vh - b);
    host.style.setProperty('--sch', (SCH[idx] ?? vh * .43) + 'px');
    const t0 = q('.tx0'), tb = t0.offsetTop + t0.offsetHeight;
    const aA = { x0: pad, x1: vw - pad - tww - gap }, aB = { x0: pad + tww + gap, x1: vw - pad };   // aA: device left, words right
    CFG = SC.map((sc, n) => sc.steps.map((st): Cfg => {
      if (n === CALL) return { dev: null, mask: { ...NONE }, sx: vw / 2 };
      const d = devs[devOf(st.shot as string)], g = d.g;
      let cam: Omit<Cam, 'o' | 'drift'> & Partial<Cam>;
      if (n === 0) {
        if (!mob) {
          const top = tb + 40, bot = vh - LB + 40, s0 = Math.min(clamp((bot - top) / g.h, .3, .64), vw * .74 / g.w);
          cam = { fx: g.w / 2, fy: g.h / 2, s: s0, sx: vw / 2, sy: top + g.h * s0 / 2, rx: 7, ry: 0 };
        } else {
          const s0m = Math.min((vw - 24) / g.w, .74, (vh - tb - 40 - LB) / g.h);
          cam = { fx: g.w / 2, fy: g.h / 2, s: s0m, sx: vw / 2, sy: (tb + 20 + vh - LB - 20) / 2, rx: 0, ry: 0 };
        }
        return { dev: d.t, cam: { ...cam, o: 1, drift: 1 } as Cam, mask: { ...NONE }, sx: vw / 2 };
      }
      const side = n % 2 === 1 ? 'r' : 'l', pd = 18, mask: Mask = { ...NONE };
      if (st.duo) {
        // Laptop and phone together: the laptop fills most of the picture's side, the phone stands in front of its outer corner.
        const gL = GEO.L, gP = GEO.P;
        const A2 = mob ? { x0: 14, x1: vw - 14, y0: winTop + 8, y1: winBots[n] - 12 } : (() => { const a = side === 'r' ? aA : aB; return { x0: a.x0, x1: a.x1, y0: LT + 24, y1: vh - LB - 24 }; })();
        const aw = A2.x1 - A2.x0, ah = A2.y1 - A2.y0, my = (A2.y0 + A2.y1) / 2;
        const sL = Math.min(aw * .8 / gL.w, ah * (mob ? .74 : .66) / gL.h), sP = Math.min(ah * (mob ? .8 : .62) / gP.h, aw * .27 / gP.w);
        const wL = gL.w * sL, wP = gP.w * sP, tot = wL + wP * .62, left = (A2.x0 + A2.x1) / 2 - tot / 2;
        const ry = mob ? 0 : (side === 'r' ? 5 : -5);
        const camL: Cam = { fx: gL.w / 2, fy: gL.h / 2, s: sL, sx: left + wL / 2, sy: my - ah * .05, rx: 2, ry, o: 1, drift: 1 };
        const camP: Cam = { fx: gP.w / 2, fy: gP.h / 2, s: sP, sx: left + tot - wP / 2, sy: my + ah * .07, rx: 2, ry, o: 1, drift: 1 };
        if (!mob) { if (side === 'r') { mask.mr0 = A2.x1 + gap * .3; mask.mr1 = A2.x1 + gap - 8; } else { mask.ml0 = A2.x0 - gap + 8; mask.ml1 = A2.x0 - gap * .3; } }
        return { dev: 'L', cam: camL, also: camP, mask, sx: (A2.x0 + A2.x1) / 2 };
      }
      let r = rect(st, d);
      r = { x: r.x - pd, y: r.y - pd, w: r.w + 2 * pd, h: r.h + 2 * pd };
      let A: { x0: number; x1: number; y0: number; y1: number };
      if (mob) A = { x0: 8, x1: vw - 8, y0: winTop, y1: winBots[n] - 4 };
      else { const a = side === 'r' ? aA : aB; A = { x0: a.x0, x1: a.x1, y0: LT + 24, y1: vh - LB - 24 }; }
      const s = clamp(Math.min((A.x1 - A.x0) / r.w, (A.y1 - A.y0) / r.h) * (mob ? .98 : .94), .25, d.t === 'P' ? 2.6 : 2.2);
      if (!mob) { if (side === 'r') { mask.mr0 = A.x1 + gap * .3; mask.mr1 = A.x1 + gap - 8; } else { mask.ml0 = A.x0 - gap + 8; mask.ml1 = A.x0 - gap * .3; } }
      const sx = (A.x0 + A.x1) / 2;
      return { dev: d.t, cam: { fx: r.x + r.w / 2, fy: r.y + r.h / 2, s, sx, sy: (A.y0 + A.y1) / 2, rx: 2, ry: side === 'r' ? 5 : -5, o: 1, drift: 1 }, mask, sx };
    }));
    txs.forEach((t, i) => { if (i > 0 && i < CALL) { t.classList.remove('l', 'r'); t.classList.add(i % 2 === 1 ? 'r' : 'l'); } });
    // Which pictures a phone must load at full size (a close-up of the small one would be soft on a 2x or 3x screen).
    hi.clear();
    if (mob) { const dpr = Math.min(window.devicePixelRatio || 1, 3); SC.forEach((sc, n) => sc.steps.forEach((st, j) => { const c = CFG[n][j]; if (st.shot && c.cam && c.cam.s * dpr > (devOf(st.shot) === 'P' ? 2 : 1) * 1.15) hi.add(st.shot); })); }
    reload();
  }

  /* the camera: one tween on its own clock, plus a slow idle drift */
  function startMove(cfg: Cfg, dur: number, done?: () => void) {
    const from: Record<string, Cam> = {}, to: Record<string, Cam> = {}, mode: Record<string, string | null> = {};
    Object.keys(devs).forEach(t => {
      const c = devs[t].cam;
      const target = cfg.dev === t ? cfg.cam : (cfg.also && t === 'P' ? cfg.also : null);
      if (target) {
        to[t] = { ...target };
        if (c.o < .05) { from[t] = { ...to[t] }; from[t].s *= .9; from[t].sy += 44; from[t].rx += 10; from[t].o = 0; mode[t] = 'in'; }
        else { from[t] = { ...c }; mode[t] = null; }
      } else {
        from[t] = { ...c }; to[t] = { ...c }; mode[t] = null;
        if (c.o > .01) { to[t].o = 0; to[t].s = c.s * (cfg.dev === null ? .6 : .94); mode[t] = 'out'; }
      }
    });
    swDir = cfg.sx >= G.x ? 1 : -1;
    tw = { t0: performance.now(), dur, from, to, mode, gf: { ...G }, gt: { x: cfg.sx, y: cfg.dev ? (cfg.cam as Cam).sy : vh / 2 }, mf: { ...M }, mt: { ...cfg.mask }, done };
  }
  function frame(now?: number) {
    raf = requestAnimationFrame(frame);
    if (!visible) return;
    now = now || performance.now();
    if (tw) {
      const p = clamp((now - tw.t0) / tw.dur, 0, 1), e = EASE(p);
      for (const t in devs) {
        const c = devs[t].cam, f = tw.from[t], to = tw.to[t];
        (Object.keys(to) as (keyof Cam)[]).forEach(k => { c[k] = f[k] + (to[k] - f[k]) * e; });
        if (tw.mode[t] === 'in') c.o = to.o * sstep(.15, .8, p); else if (tw.mode[t] === 'out') c.o = f.o * (1 - sstep(0, .6, p));
      }
      (Object.keys(tw.mt) as (keyof Mask)[]).forEach(k => { M[k] = tw!.mf[k] + (tw!.mt[k] - tw!.mf[k]) * e; });
      G.x = tw.gf.x + (tw.gt.x - tw.gf.x) * e; G.y = tw.gf.y + (tw.gt.y - tw.gf.y) * e;
      swing = Math.sin(Math.PI * p);
      if (p >= 1) { const dn = tw.done; for (const t in devs) (Object.keys(tw.to[t]) as (keyof Cam)[]).forEach(k => { devs[t].cam[k] = tw!.to[t][k]; }); tw = null; swing = 0; if (dn) dn(); }
    }
    const sw = mob ? 0 : swing;
    for (const t in devs) {
      const d = devs[t], c2 = d.cam;
      if (c2.o < .004) { d.el.style.visibility = 'hidden'; continue; }
      d.el.style.visibility = 'visible';
      const dr = c2.drift, dx = Math.sin(now / 12000 * 6.2832) * (mob ? 2 : 4) * dr, dy = Math.cos(now / 9500 * 6.2832) * (mob ? 2 : 3) * dr, da = Math.sin(now / 14000 * 6.2832) * (mob ? 0 : .35) * dr;
      const s = c2.s * (1 - .05 * sw), rx = c2.rx * (mob ? 0 : 1) + 2.5 * sw + da, ry = c2.ry * (mob ? 0 : 1) + swDir * 4 * sw + da;
      d.el.style.transform = `translate3d(${(c2.sx + dx).toFixed(2)}px,${(c2.sy + dy).toFixed(2)}px,0) rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg) scale(${s.toFixed(5)}) translate3d(${(-c2.fx).toFixed(2)}px,${(-c2.fy).toFixed(2)}px,0)`;
      d.el.style.opacity = c2.o.toFixed(3);
      d.scr.style.setProperty('--u', (1 / s).toFixed(3) + 'px'); d.scr.style.setProperty('--k', (1 / s).toFixed(3));
    }
    const mk = (M.ml1 > -50 || M.mr0 < vw + 50) ? `linear-gradient(to right, transparent ${M.ml0.toFixed(0)}px, #000 ${M.ml1.toFixed(0)}px, #000 ${M.mr0.toFixed(0)}px, transparent ${M.mr1.toFixed(0)}px)` : 'none';
    if (mk !== (frame as unknown as { lm?: string }).lm) { camEl.style.webkitMaskImage = camEl.style.maskImage = mk; (frame as unknown as { lm?: string }).lm = mk; }
    bgl.style.transform = `translate3d(${(-(G.x - vw / 2) * .1).toFixed(1)}px,${(-(G.y - vh / 2) * .1).toFixed(1)}px,0) scale(1.12)`;
  }

  /* words */
  const showTx = (i: number) => { const t = txs[i]; setInert(t, false); t.classList.add('in'); };
  const hideTx = (i: number) => { const t = txs[i]; if (!t) return; t.classList.remove('in'); setInert(t, true); };
  txs.forEach(t => setInert(t, true));

  /* the screenshot inside each device: crossfade while the camera moves */
  function showShot(cfg: Cfg, st: Scene['steps'][number], delay: number) {
    const d = cfg.dev ? devs[cfg.dev] : null; if (!d || !st.shot) return;
    const shot = st.shot; load(shot);
    // A step can show only part of its screenshot: the rest is cropped away (never merely dimmed), and the crop belongs to the picture, so a
    // picture fading out keeps its own. Changing the crop of the picture already shown fades it out, crops it unseen, and fades it in.
    const t0 = runTok, cropOf = (c: Region | undefined) => c ? `inset(${(c[1] * d.g.k).toFixed(1)}px ${(d.g.w - c[2] * d.g.k).toFixed(1)}px ${(d.g.h - c[3] * d.g.k).toFixed(1)}px ${(c[0] * d.g.k).toFixed(1)}px round 10px)` : 'none';
    const apply = () => {
      const cur = imgs[shot], cp = cropOf(st.clip), was = cur.style.clipPath || 'none';
      const show = () => {
        cur.style.clipPath = cp; cur.style.transition = '';
        Object.keys(imgs).forEach(k => { const im = imgs[k]; if (im.parentElement !== d.scr) return; const on = k === shot; im.classList.toggle('on', on); im.setAttribute('aria-hidden', on ? 'false' : 'true'); });
        d.shot = shot; d.el.classList.toggle('crop', !!st.clip);
      };
      if (d.shot === shot && was !== cp && cur.classList.contains('on')) {
        cur.style.transition = 'opacity .25s ease'; cur.classList.remove('on');
        later(() => { if (t0 === runTok && !dead) show(); }, 290);
      } else show();
    };
    if (delay && d.cam.o > .05 && d.shot !== shot) later(apply, delay); else apply();
  }
  function showDuo(cfg: Cfg, st: Scene['steps'][number], delay: number) { if (cfg.also && st.duo) showShot({ ...cfg, dev: 'P' }, { shot: st.duo, regions: [] }, delay); }
  function stopActing() {
    host.querySelectorAll('.spot').forEach(s => s.classList.remove('on'));
    Object.keys(devs).forEach(t => devs[t].curEl.classList.remove('on'));
  }
  const sleep = (ms: number, tok: number) => new Promise<void>((res, rej) => { later(() => { if (tok === runTok && !dead) res(); else rej(CANCEL); }, ms); });
  function curMove(d: Dev, x: number, y: number, ms: number, tok: number) {
    return new Promise<void>((res, rej) => {
      const x0 = d.cx, y0 = d.cy, dx = x - x0, dy = y - y0, dist = Math.sqrt(dx * dx + dy * dy) || 1, bend = dist * .2 * (dx >= 0 ? -1 : 1);
      const qx = (x0 + x) / 2 + (-dy / dist) * bend, qy = (y0 + y) / 2 + (dx / dist) * bend, t0 = performance.now();
      const st = (now: number) => {
        if (tok !== runTok || dead) { rej(CANCEL); return; }
        const p = clamp((now - t0) / ms, 0, 1), e = EASE(p), u = 1 - e;
        d.cx = u * u * x0 + 2 * u * e * qx + e * e * x; d.cy = u * u * y0 + 2 * u * e * qy + e * e * y;
        d.curEl.style.transform = `translate3d(${d.cx.toFixed(1)}px,${d.cy.toFixed(1)}px,0)`;
        if (p < 1) requestAnimationFrame(st); else res();
      };
      st(performance.now());
    });
  }
  async function runCursor(n: number, j: number, tok: number) {
    const st = SC[n].steps[j]; if (!st.cursor || !st.shot) return;
    const d = devs[devOf(st.shot)], k = d.g.k, x = st.cursor[0] * k, y = st.cursor[1] * k;
    await sleep(1000, tok);
    d.cx = x + 150 * k * 1.5; d.cy = y + 110 * k * 1.5; d.curEl.style.transform = `translate3d(${d.cx}px,${d.cy}px,0)`;
    void d.curEl.offsetWidth; d.curEl.classList.add('on');
    await curMove(d, x, y, 1100, tok);
    d.curEl.classList.remove('tap'); void d.curEl.offsetWidth; d.curEl.classList.add('tap');
    await sleep(2200, tok); d.curEl.classList.remove('on');
  }

  /* scene control */
  const setBusy = (v: boolean) => { busy = v; host.dataset.busy = v ? '1' : '0'; };
  function go(n: number) {
    if (busy || n === idx || n < 0 || n >= NS) return false;
    setBusy(true); host.classList.add('seen'); loadRest();
    const from = idx, tok = ++runTok, dur = (n === CALL || from === CALL) ? 1750 : 1600, cfg = CFG[n][0];
    idx = n; stepI = 0; host.dataset.scene = String(n); host.dataset.step = '';
    if (n === CALL) host.dataset.cta = '1'; else delete host.dataset.cta;
    Array.from(dotsEl.children).forEach((b, i) => b.setAttribute('aria-current', i === n ? 'true' : 'false'));
    hideTx(from); stopActing();
    host.style.setProperty('--sch', (SCH[n] ?? 0) + 'px');
    if (cfg.dev) showShot(cfg, SC[n].steps[0], dur * .25);
    showDuo(cfg, SC[n].steps[0], dur * .25);
    startMove(cfg, dur, () => settle(n, 0, tok));
    later(() => { if (tok === runTok) setBusy(false); }, dur + 380);
    return true;
  }
  function stepTo(n: number, j: number, tok: number) {
    if (tok !== runTok) return;
    setBusy(true); stepI = j; stopActing();
    const cfg = CFG[n][j]; showShot(cfg, SC[n].steps[j], 420); showDuo(cfg, SC[n].steps[j], 420);
    startMove(cfg, 1500, () => settle(n, j, tok));
    later(() => { if (tok === runTok) setBusy(false); }, 1500 + 380);
  }
  function settle(n: number, j: number, tok: number) {
    if (tok !== runTok) return;
    host.dataset.step = String(j);
    showTx(n);
    const sp = host.querySelector('#gr-sp' + n + '_' + j);
    if (sp) later(() => { if (tok === runTok) sp.classList.add('on'); }, 350);
    runCursor(n, j, tok).catch(e => { if (e !== CANCEL) console.error(e); });
    if (j + 1 < SC[n].steps.length) later(() => stepTo(n, j + 1, tok), 4200);
  }

  /* gestures, the dots and the Book a call button */
  const stopInput = attachFilmInput(box, host, { count: NS, index: () => idx, busy: () => busy, go });
  const dotBtns = SC.map((sc, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('aria-label', `Scene ${i + 1} of ${NS}: ${sc.dot}`); b.setAttribute('aria-current', i === 0 ? 'true' : 'false');
    b.addEventListener('click', () => { go(i); });
    dotsEl.appendChild(b); return b;
  });
  const callBtn = host.querySelector('[data-call]') as HTMLElement | null;
  const onCall = () => scrollToCall();
  callBtn?.addEventListener('click', onCall);

  /* blurred depth layer, purely decorative */
  let bh = '';
  for (let r = 0; r < 14; r++) for (let c = 0; c < 5; c++) bh += `<i style="left:${c * 20 + (r % 2) * 5}%;top:${r * 7.4}%;width:${90 + ((r * 7 + c * 13) % 5) * 44}px;background:${((r * 3 + c) % 7 === 0) ? '#1d3326' : '#202422'}"></i>`;
  bgl.innerHTML = bh;

  /* only draw while the film is on screen */
  const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; }) : null;
  io?.observe(host);

  /* boot */
  let booted = false;
  const boot = () => {
    if (booted || dead) return; booted = true;
    layout(); host.dataset.scene = '0'; host.dataset.busy = '1';
    const c0 = CFG[0][0], d = devs[c0.dev as string];
    showShot(c0, SC[0].steps[0], 0);
    Object.assign(d.cam, c0.cam);
    d.cam.s *= .88; d.cam.sy += 50; d.cam.rx += 12; d.cam.o = 0;
    G.x = vw / 2; G.y = vh / 2;
    const tok = ++runTok;
    startMove(c0, 2300, () => showTx(0));
    later(() => { if (tok === runTok) setBusy(false); }, 2900);
    later(loadRest, 1200);
    raf = requestAnimationFrame(frame);
  };
  if (document.fonts && document.fonts.ready) { document.fonts.ready.then(boot); later(boot, 1500); } else boot();
  let rz = 0;
  const onResize = () => {
    if (Math.abs(host.clientWidth - vw) < 2 && Math.abs(host.clientHeight - vh) < 120 && mob) return;
    clearTimeout(rz);
    rz = window.setTimeout(() => {
      if (!booted || dead) return;
      layout();
      if (!tw) { const cf = CFG[idx][stepI]; if (cf.dev) Object.assign(devs[cf.dev].cam, cf.cam); if (cf.also && devs.P) Object.assign(devs.P.cam, cf.also); M = { ...cf.mask }; G.x = cf.sx; host.querySelector('#gr-sp' + idx + '_' + stepI)?.classList.add('on'); const stp = SC[idx].steps[stepI]; if (cf.dev && stp.shot) showShot(cf, stp, 0); showDuo(cf, stp, 0); }
    }, 150);
  };
  window.addEventListener('resize', onResize);

  return () => {
    dead = true; ++runTok; cancelAnimationFrame(raf); clearTimeout(rz);
    timers.forEach(t => clearTimeout(t));
    stopInput(); io?.disconnect();
    window.removeEventListener('resize', onResize);
    callBtn?.removeEventListener('click', onCall);
    Object.keys(devs).forEach(t => devs[t].el.remove());
    dotBtns.forEach(b => b.remove());
    bgl.innerHTML = '';
    camEl.style.webkitMaskImage = camEl.style.maskImage = '';
    txs.forEach(t => { t.classList.remove('in', 'l', 'r'); setInert(t, false); });
    txs[0]?.classList.add('in');
    delete host.dataset.scene; delete host.dataset.cta; delete host.dataset.busy; delete host.dataset.step;
    host.classList.remove('seen', 'mob');
  };
}

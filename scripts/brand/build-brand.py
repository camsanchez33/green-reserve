#!/usr/bin/env python3
"""GreenReserve brand build (BRAND-2, Cam 2026-11-30). Re-runnable; nothing here runs in the app or the build.

    pip install fonttools uharfbuzz
    python3 scripts/brand/build-brand.py

Reads scripts/brand/YoungSerif-Regular.ttf (OFL, scripts/brand/OFL.txt) and the two golfer outlines in
scripts/brand/golfer-solid.path and golfer-bold.path. Writes outlines only (no font dependency at runtime):
  public/brand/  wordmark(.cream) golfer(.cream, -bold, -bold-cream) lockup(.cream) lockup-stacked(.cream) mark mark-cream
                 mark-1024.png mark-cream-1024.png email-wordmark-3x.png email-avatar-3x.png
  public/        apple-touch-icon.png  pwa/icon-192 icon-512 icon-maskable-512
  src/app/       icon.svg icon.png apple-icon.png favicon.ico
The wordmark is "GreenReserve" (capital G and R, Cam 2026-11-30), one colour, letter-spacing -0.01em. Colours: forest and cream only.
PNGs are drawn with sharp (node_modules) through scripts/brand/raster.mjs.
"""
import io, json, os, struct, subprocess, sys
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
BRAND = os.path.join(ROOT, 'public', 'brand')
FOREST, CREAM = '#173B2A', '#F3EEDF'
TEXT = 'GreenReserve'
TRACK = -0.01  # em

GOLFER_VB = (-10, -6, 765, 925)  # x y w h, shared by solid and bold
solid = open(os.path.join(HERE, 'golfer-solid.path')).read().strip()
bold = open(os.path.join(HERE, 'golfer-bold.path')).read().strip()

# ---- wordmark outlines -------------------------------------------------------------------------------------------
fontpath = os.path.join(HERE, 'YoungSerif-Regular.ttf')
tt = TTFont(fontpath)
UPM = tt['head'].unitsPerEm
ASC, DESC = tt['hhea'].ascent, -tt['hhea'].descent
gs = tt.getGlyphSet()
order = tt.getGlyphOrder()
blob = hb.Blob.from_file_path(fontpath)
hbfont = hb.Font(hb.Face(blob))
buf = hb.Buffer()
buf.add_str(TEXT)
buf.guess_segment_properties()
hb.shape(hbfont, buf, {'kern': True, 'liga': False})
pen_x = 0
pieces = []
bp = BoundsPen(gs)
for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
    name = order[info.codepoint]
    sp = SVGPathPen(gs, ntos=lambda v: ('%.1f' % v).rstrip('0').rstrip('.'))
    # flip y: font units are y-up, SVG is y-down; baseline at y=0
    gs[name].draw(TransformPen(sp, (1, 0, 0, -1, pen_x + pos.x_offset, -pos.y_offset)))
    gs[name].draw(TransformPen(bp, (1, 0, 0, -1, pen_x + pos.x_offset, -pos.y_offset)))
    pieces.append(sp.getCommands())
    pen_x += pos.x_advance + TRACK * UPM
x0, y0, x1, y1 = bp.bounds  # ink box, y-down, baseline 0
WM_D = ''.join(pieces)
WM_W, WM_H = x1 - x0, y1 - y0


def n(v):
    return ('%.2f' % v).rstrip('0').rstrip('.')


def svg(vb, body, label='GreenReserve'):
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="%s" role="img" aria-label="%s">%s</svg>\n'
            % (' '.join(n(v) for v in vb), label, body))


def wordmark_path(color, tx=0, ty=0, scale=1):
    return '<path fill="%s" transform="translate(%s %s) scale(%s)" d="%s"/>' % (color, n(tx), n(ty), n(scale), WM_D)


def golfer_path(d, color, tx, ty, height):
    k = height / GOLFER_VB[3]
    # map viewBox origin to (tx, ty)
    return ('<path fill="%s" fill-rule="evenodd" transform="translate(%s %s) scale(%s) translate(%s %s)" d="%s"/>'
            % (color, n(tx), n(ty), n(k), n(-GOLFER_VB[0]), n(-GOLFER_VB[1]), d)), GOLFER_VB[2] * k


# ---- geometry shared with the approved reference page (index.html "Lockups with the wordmark") --------------------
# Horizontal: golfer 1.7em tall, gap 0.35em, golfer centred on the line box (line-height 1, content area asc/desc).
# Stacked: golfer 2.45em tall centred above the wordmark, gap 0.3em.
EM = UPM
box_center = (-(ASC - DESC) / 2)  # y of the line-box centre relative to baseline (y-down)
GOLF_H = 1.7 * EM
GAP = 0.35 * EM


def lockup(color):
    gh = GOLF_H
    gcy = box_center
    g, gw = golfer_path(solid, color, 0, gcy - gh / 2, gh)
    wx = gw + GAP
    top = min(gcy - gh / 2, y0)
    bot = max(gcy + gh / 2, y1)
    body = g + wordmark_path(color, wx - x0, 0)
    return svg((0, top, wx + WM_W, bot - top), body)


def stacked(color):
    gh = 2.45 * EM
    g, gw = golfer_path(solid, color, 0, 0, gh)
    W = max(gw, WM_W)
    g, gw = golfer_path(solid, color, (W - gw) / 2, 0, gh)
    wy = gh + 0.3 * EM - y0
    body = g + wordmark_path(color, (W - WM_W) / 2 - x0, wy)
    return svg((0, 0, W, wy + y1), body)


def tile(bg, fg, size=1024, glyph=0.62, d=None):
    gh = size * glyph
    k = gh / GOLFER_VB[3]
    g, gw = golfer_path(d or bold, fg, (size - GOLFER_VB[2] * k) / 2, (size - gh) / 2, gh)
    return svg((0, 0, size, size), '<rect width="%d" height="%d" fill="%s"/>%s' % (size, size, bg, g))


def write(rel, text):
    p = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, 'w').write(text)
    return p


def golfer_only(d, color):
    return svg(GOLFER_VB, '<path fill="%s" fill-rule="evenodd" d="%s"/>' % (color, d), 'GreenReserve')


files = {}
for name, color in (('', FOREST), ('-cream', CREAM)):
    files['public/brand/wordmark%s.svg' % name] = svg((x0, y0, WM_W, WM_H), wordmark_path(color))
    files['public/brand/golfer%s.svg' % name] = golfer_only(solid, color)
    files['public/brand/lockup%s.svg' % name] = lockup(color)
    files['public/brand/lockup-stacked%s.svg' % name] = stacked(color)
files['public/brand/golfer-bold.svg'] = golfer_only(bold, FOREST)
files['public/brand/golfer-bold-cream.svg'] = golfer_only(bold, CREAM)
files['public/brand/mark.svg'] = tile(FOREST, CREAM)
files['public/brand/mark-cream.svg'] = tile(CREAM, FOREST)
# Browser tab: forest, cream in a dark browser (media query, as before). Bold path, one colour.
files['src/app/icon.svg'] = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="%s" role="img" aria-label="GreenReserve">'
    '<style>path{fill:%s}@media (prefers-color-scheme:dark){path{fill:%s}}</style>'
    '<path fill-rule="evenodd" d="%s"/></svg>\n' % (' '.join(n(v) for v in GOLFER_VB), FOREST, CREAM, bold))
for rel, text in files.items():
    write(rel, text)
    print('wrote', rel)

# ---- PNGs ---------------------------------------------------------------------------------------------------------
RASTER = os.path.join(HERE, 'raster.mjs')


def raster(svg_rel, out_rel, w, h, bg=None, pad=0, flatten=False, tmp_svg=None, palette=False):
    args = ['node', RASTER, os.path.join(ROOT, svg_rel), os.path.join(ROOT, out_rel), str(w), str(h), bg or '', str(pad)] + (['palette'] if palette else [])
    subprocess.run(args, check=True, cwd=ROOT)
    print('wrote', out_rel)


def square_png(out, size, bg, fg, d, glyph, tmpname):
    rel = 'scripts/brand/.tmp-%s.svg' % tmpname
    write(rel, tile(bg, fg, 1024, glyph, d))
    raster(rel, out, size, size)
    os.remove(os.path.join(ROOT, rel))


# email: 3x of the display size, transparent. Lockup is 32px high in the header, the wordmark alone 12-14px high in footers.
raster('public/brand/wordmark.svg', 'public/brand/email-wordmark-3x.png', 0, 96)  # 4x the 24px email header
square_png('public/brand/email-avatar-3x.png', 144, FOREST, CREAM, bold, 0.66, 'avatar')
square_png('public/brand/mark-1024.png', 1024, FOREST, CREAM, bold, 0.62, 'm1')
square_png('public/brand/mark-cream-1024.png', 1024, CREAM, FOREST, bold, 0.62, 'm2')
# Home screen: forest golfer on cream, no transparency. PWA: cream on forest; maskable keeps the mark in the safe circle.
square_png('public/apple-touch-icon.png', 180, CREAM, FOREST, bold, 0.66, 'apple')
square_png('src/app/apple-icon.png', 180, CREAM, FOREST, bold, 0.66, 'apple2')
square_png('public/pwa/icon-192.png', 192, FOREST, CREAM, bold, 0.66, 'p192')
square_png('public/pwa/icon-512.png', 512, FOREST, CREAM, bold, 0.66, 'p512')
square_png('public/pwa/icon-maskable-512.png', 512, FOREST, CREAM, bold, 0.52, 'pmask')

# Tab icons: the bold golfer alone on transparent. icon.png 32; favicon.ico holds 16, 32 and 48 as PNG entries.
def tab_png(out, size):
    # golfer fills the height; pad width to a square
    rel = 'scripts/brand/.tmp-tab.svg'
    h = GOLFER_VB[3]
    w = GOLFER_VB[2]
    side = h
    ox = (side - w) / 2
    write(rel, svg((GOLFER_VB[0] - ox, GOLFER_VB[1], side, side),
                   '<path fill="%s" fill-rule="evenodd" d="%s"/>' % (FOREST, bold)))
    raster(rel, out, size, size)
    os.remove(os.path.join(ROOT, rel))

tab_png('src/app/icon.png', 32)
ico_parts = []
for s in (16, 32, 48):
    out = 'scripts/brand/.tmp-ico-%d.png' % s
    tab_png(out, s)
    ico_parts.append((s, open(os.path.join(ROOT, out), 'rb').read()))
    os.remove(os.path.join(ROOT, out))
head = struct.pack('<HHH', 0, 1, len(ico_parts))
offset = 6 + 16 * len(ico_parts)
entries, data = b'', b''
for s, png in ico_parts:
    entries += struct.pack('<BBBBHHII', s, s, 0, 0, 1, 32, len(png), offset + len(data))
    data += png
open(os.path.join(ROOT, 'src/app/favicon.ico'), 'wb').write(head + entries + data)
print('wrote src/app/favicon.ico (16, 32, 48)')

# Open Graph card art: the cream stacked lockup as a data URI, because the ImageResponse cannot read files at request time.
import base64
b64 = base64.b64encode(open(os.path.join(BRAND, 'lockup-stacked-cream.svg'), 'rb').read()).decode()
write('src/app/opengraph-art.ts',
      '// Generated by scripts/brand/build-brand.py (BRAND-2): the cream stacked lockup, for src/app/opengraph-image.tsx. Do not edit.\n'
      'export const LOCKUP_STACKED_CREAM = \'data:image/svg+xml;base64,%s\';\n' % b64)
print('wrote src/app/opengraph-art.ts')

# ---- iPhone / iPad launch screens (PWA-SPLASH, Cam 2026-11-30) -----------------------------------------------------
# Safari shows an apple-touch-startup-image while a home-screen app opens; with none it shows a blank screen. One PNG
# per screen size, picked by a media query. Android builds its own from the manifest (name, icon, background_color).
# The cream stacked lockup centred on the app's background. Phones portrait only; iPads both ways.
# OPEN-SMOOTH (Cam 2026-12-04, "the loading screen ... should be smooth — for both admin and the course"): both apps open
# on the SAME screen: one charcoal (the dashboard's, which the admin wears too since UI-KIT-4), the same lockup, no
# "Admin" label. The in-page splash (src/components/OpenSplash.tsx) draws the same picture from the constants written
# to src/components/open-splash-art.ts below, so the native launch screen hands off to it without a visible change.
# (The label code and admin-label.path stay for a label both apps would share; neither has one today.)
import re as _re
SPLASH_BG = '#1D1E1D'
SPLASH_LOGO_FRACTION = 0.436  # the lockup's width over the screen's shorter side: the approved mockup, 170px on a 390px phone
SPLASH_APPS = {'dashboard': (SPLASH_BG, False), 'admin': (SPLASH_BG, False)}
# (CSS width, CSS height, device pixel ratio, both orientations)
SPLASH_SCREENS = [
    (440, 956, 3, False), (430, 932, 3, False), (420, 912, 3, False), (402, 874, 3, False), (393, 852, 3, False),
    (428, 926, 3, False), (390, 844, 3, False), (375, 812, 3, False), (414, 896, 3, False), (414, 896, 2, False),
    (414, 736, 3, False), (375, 667, 2, False),
    (1032, 1376, 2, True), (1024, 1366, 2, True), (834, 1210, 2, True), (834, 1194, 2, True), (834, 1112, 2, True),
    (820, 1180, 2, True), (810, 1080, 2, True), (768, 1024, 2, True), (756, 1158, 2, True), (744, 1133, 2, True),
]
_label = open(os.path.join(HERE, 'admin-label.path')).read().split('\n')
_lb = [float(v) for v in _label[0].split('ink box ')[1].split()]
LABEL_D, LABEL_W, LABEL_H = _label[1].strip(), _lb[2] - _lb[0], _lb[3] - _lb[1]


def _mix(fg, bg, a):
    f = [int(fg[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(bg[i:i + 2], 16) for i in (1, 3, 5)]
    return '#%02X%02X%02X' % tuple(round(a * x + (1 - a) * y) for x, y in zip(f, b))


_st = stacked(CREAM)
_st_vb = [float(v) for v in _re.search(r'viewBox="([^"]+)"', _st).group(1).split()]
_st_body = _re.search(r'<svg[^>]*>(.*)</svg>', _st, _re.S).group(1)


def splash_svg(w, h, bg, label):
    lw = round(min(w, h) * SPLASH_LOGO_FRACTION, 2)  # the approved mockup: 170px wide on a 390px phone
    lh = lw * _st_vb[3] / _st_vb[2]
    s = lw / 170                                 # the mockup's proportions at any size (170px lockup on a phone)
    gap, cap = 18 * s, 11 * s                    # "Admin": 15px type (cap height 11px), 18px under the lockup
    total = lh + (gap + cap if label else 0)
    x, y = (w - lw) / 2, (h - total) / 2
    body = '<rect width="%s" height="%s" fill="%s"/>' % (w, h, bg)
    body += '<svg x="%s" y="%s" width="%s" height="%s" viewBox="%s">%s</svg>' % (n(x), n(y), n(lw), n(lh), ' '.join(n(v) for v in _st_vb), _st_body)
    if label:
        k = cap / LABEL_H
        body += '<path fill="%s" transform="translate(%s %s) scale(%s) translate(%s 0)" d="%s"/>' % (
            _mix(CREAM, bg, 0.7), n((w - LABEL_W * k) / 2), n(y + lh + gap + cap), '%.6f' % k, n(-_lb[0]), LABEL_D)
    return '<svg xmlns="http://www.w3.org/2000/svg" width="%s" height="%s" viewBox="0 0 %s %s">%s</svg>\n' % (w, h, w, h, body)


os.makedirs(os.path.join(ROOT, 'public/pwa/splash'), exist_ok=True)
splash_rows = {app: [] for app in SPLASH_APPS}
for app, (bg, label) in SPLASH_APPS.items():
    for cw, ch, dpr, both in SPLASH_SCREENS:
        for orient, (w, h) in (('portrait', (cw, ch)), ('landscape', (ch, cw))):
            if orient == 'landscape' and not both:
                continue
            pw, ph = w * dpr, h * dpr
            rel = 'scripts/brand/.tmp-splash.svg'
            write(rel, splash_svg(w, h, bg, label))
            out = 'public/pwa/splash/%s-%dx%d.png' % (app, pw, ph)
            raster(rel, out, pw, ph, palette=True)
            os.remove(os.path.join(ROOT, rel))
            splash_rows[app].append((out[len('public'):], '(device-width: %dpx) and (device-height: %dpx) and (-webkit-device-pixel-ratio: %d) and (orientation: %s)' % (cw, ch, dpr, orient)))
ts = ['// Generated by scripts/brand/build-brand.py (PWA-SPLASH): the iPhone/iPad launch screens per app. Do not edit.',
      'export const PWA_SPLASH: Record<\'dashboard\' | \'admin\', { href: string; media: string }[]> = {']
for app, rows in splash_rows.items():
    ts.append('  %s: [' % app)
    ts += ['    { href: %s, media: %s },' % (json.dumps(h), json.dumps(m)) for h, m in rows]
    ts.append('  ],')
ts.append('};')
write('src/lib/pwa-splash.ts', '\n'.join(ts) + '\n')
print('wrote src/lib/pwa-splash.ts')

# The in-page splash's picture (OPEN-SMOOTH): the launch screens' background, the cream stacked lockup as inline markup
# (in the first paint, no fetch) and the maths splash_svg() places it with, so it sits at the same size and place.
_cream = open(os.path.join(BRAND, 'lockup-stacked-cream.svg')).read().strip()
_cream = _cream.replace(' role="img" aria-label="GreenReserve"', ' aria-hidden="true" focusable="false"', 1)
assert 'aria-hidden="true"' in _cream and "'" not in _cream and '\\' not in _cream
_max_lw = max(round(min(w, h) * SPLASH_LOGO_FRACTION, 2) for w, h, _d, _b in SPLASH_SCREENS)
write('src/components/open-splash-art.ts',
      '// Generated by scripts/brand/build-brand.py (OPEN-SMOOTH): what the iPhone/iPad launch screens draw, for the in-page\n'
      '// splash (src/components/OpenSplash.tsx), so the hand-off from the launch screen is invisible. Do not edit.\n'
      '/** The launch screens\' background, for both apps. */\n'
      'export const SPLASH_BG = %s;\n'
      '/** The lockup\'s width as a fraction of the screen\'s shorter side, centred on the screen. */\n'
      'export const SPLASH_LOGO_FRACTION = %s;\n'
      '/** The widest lockup any launch screen draws (CSS px): the cap for desktop windows, which have no launch screen. */\n'
      'export const SPLASH_LOGO_MAX = %s;\n'
      '/** The lockup\'s height over its width. */\n'
      'export const SPLASH_LOGO_RATIO = %s;\n'
      '/** The screens with a launch screen: [CSS width, CSS height (portrait), iPad (both orientations)]. */\n'
      'export const SPLASH_SCREENS: readonly (readonly [number, number, boolean])[] = %s;\n'
      '/** public/brand/lockup-stacked-cream.svg, decorative here (the splash itself says "Loading"). */\n'
      'export const SPLASH_LOGO_SVG = \'%s\';\n' % (json.dumps(SPLASH_BG).replace('"', "'"), SPLASH_LOGO_FRACTION, n(_max_lw), '%.6f' % (_st_vb[3] / _st_vb[2]),
                                                   json.dumps(sorted({(w, h, b) for w, h, _d, b in SPLASH_SCREENS})).replace('true', 'true').replace('false', 'false'), _cream))
print('wrote src/components/open-splash-art.ts')

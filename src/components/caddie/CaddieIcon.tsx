'use client';
// CADDIE (Cam 2026-12-07: "a cute cartoon icon"; reverses the 2026-09-30 no-cartoon rule for Caddie only): the ONE
// place Caddie's picture lives. Cam's mascot: a golf-ball character, soft white with subtle dimples, a cool teal edge
// on the left fading to lavender on the right, big glossy navy eyes, arched brows, a small smile, white cartoon gloves
// (one waving, one open) and chunky white shoes with lavender soles. Full colour (it ignores the text colour), so it reads the
// same on both looks: the ball carries its own white and lavender, and sits on the widget's white button and panel.
//
// Two crops of one drawing. `crop="face"` (the default) frames the ball's face (brows, eyes, smile, the teal and
// lavender edge) for the 24–28px sizes the widget uses, where the arms and shoes turn to mush. `crop="full"` shows the
// whole character, for 48px and up. Gradient ids come from useId, so two icons on one page never share a gradient.
import { useId } from 'react';

const DIMPLES: [number, number, number][] = [
  [30, 40, 3], [26, 54, 3.2], [30, 68, 3.2], [38, 79, 3], [50, 86, 3], [64, 87, 3], [77, 81, 3], [86, 70, 3.1], [91, 56, 3],
  [89, 42, 2.8], [83, 29, 2.6], [58, 20, 2.6], [45, 23, 2.6], [35, 29, 2.6], [40, 70, 2.6], [58, 78, 2.6], [76, 70, 2.4], [82, 58, 2.4],
];
const NAVY = '#24264a';

export default function CaddieIcon({ className = 'w-6 h-6', title, crop = 'face' }: { className?: string; title?: string; crop?: 'face' | 'full' }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = (n: string) => `caddie-${n}-${uid}`;
  const url = (n: string) => `url(#${id(n)})`;
  const face = crop === 'face';
  return (
    <svg viewBox={face ? '17 13 82 82' : '0 0 120 120'} className={className} fill="none"
      role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      {title ? <title>{title}</title> : null}
      <defs>
        <radialGradient id={id('body')} cx=".42" cy=".36" r=".72"><stop offset="0" stopColor="#ffffff" /><stop offset=".7" stopColor="#eef0fa" /><stop offset="1" stopColor="#d9dcf2" /></radialGradient>
        <linearGradient id={id('rim')} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#7fe3e6" stopOpacity={face ? 0.6 : 0.35} /><stop offset=".35" stopColor="#ffffff" stopOpacity="0" /><stop offset=".7" stopColor="#ffffff" stopOpacity="0" /><stop offset="1" stopColor="#c3a6f2" stopOpacity={face ? 0.6 : 0.35} /></linearGradient>
        {!face && <>
          <linearGradient id={id('glove')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#dcdcf2" /></linearGradient>
          <linearGradient id={id('limb')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f4f4fb" /><stop offset="1" stopColor="#d7d8ee" /></linearGradient>
          <linearGradient id={id('shoe')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#e1e1f4" /></linearGradient>
        </>}
      </defs>
      {!face && <>
        {/* shadow, legs and shoes */}
        <ellipse cx="60" cy="113" rx="28" ry="3.6" fill="#7a6fd6" opacity=".18" />
        <path d="M48 92 L47 104" stroke={url('limb')} strokeWidth="9" strokeLinecap="round" />
        <path d="M71 92 L73 104" stroke={url('limb')} strokeWidth="9" strokeLinecap="round" />
        <path d="M32 108 Q32 96 46 96 Q58 96 58 108 Z" fill={url('shoe')} /><rect x="33" y="106" width="24" height="4" rx="2" fill="#a99cf0" />
        <path d="M62 108 Q62 96 75 96 Q88 96 88 108 Z" fill={url('shoe')} /><rect x="63" y="106" width="24" height="4" rx="2" fill="#a99cf0" />
      </>}
      {/* the ball: body, the teal-to-lavender edge, a faint outline so it holds its shape on a white button */}
      <circle cx="58" cy="54" r="40" fill={url('body')} />
      <circle cx="58" cy="54" r="40" fill={url('rim')} />
      <circle cx="58" cy="54" r="39.4" stroke="#c9cce6" strokeWidth={face ? 1.6 : 1.2} />
      {/* dimples (the face crop keeps the outer ones; inner ones only blur a small face) */}
      <g fill="#eceef9" stroke="#d6d9ef" strokeWidth=".8">
        {DIMPLES.filter((_, i) => !face || i < 14).map(([cx, cy, r]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />)}
      </g>
      {/* brows, eyes with highlights, smile */}
      <path d="M40 38 Q46 33 52 36" stroke={NAVY} strokeWidth={face ? 3.6 : 3.2} strokeLinecap="round" />
      <path d="M66 33 Q72 30 78 35" stroke={NAVY} strokeWidth={face ? 3.6 : 3.2} strokeLinecap="round" />
      <ellipse cx="48" cy="51" rx="7" ry="9" fill={NAVY} /><ellipse cx="72" cy="48" rx="6.5" ry="8.6" fill={NAVY} />
      <circle cx="50.5" cy="47" r={face ? 2.9 : 2.6} fill="#fff" /><circle cx="46.5" cy="55" r="1.1" fill="#fff" />
      <circle cx="74.2" cy="44.2" r={face ? 2.7 : 2.4} fill="#fff" /><circle cx="70.6" cy="51.6" r="1" fill="#fff" />
      <path d="M53 64 Q61 71 69 62" stroke={NAVY} strokeWidth={face ? 3.4 : 3} strokeLinecap="round" />
      {!face && <>
        {/* the open glove on the left, the waving glove on the right */}
        <path d="M22 64 Q14 68 12 74" stroke={url('limb')} strokeWidth="7" strokeLinecap="round" />
        <ellipse cx="11" cy="77" rx="8" ry="6.5" fill={url('glove')} transform="rotate(-20 11 77)" />
        <ellipse cx="17" cy="72" rx="3" ry="4" fill={url('glove')} transform="rotate(30 17 72)" />
        <path d="M96 54 Q102 48 104 40" stroke={url('limb')} strokeWidth="7" strokeLinecap="round" />
        <ellipse cx="106" cy="34" rx="7.5" ry="8.5" fill={url('glove')} transform="rotate(15 106 34)" />
        <ellipse cx="99" cy="29" rx="3" ry="5.5" fill={url('glove')} transform="rotate(-25 99 29)" />
        <ellipse cx="111" cy="25" rx="2.6" ry="5" fill={url('glove')} transform="rotate(20 111 25)" />
      </>}
    </svg>
  );
}

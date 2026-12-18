// CADDIE-ALIVE (#752; Cam 2026-12-17 approved the mockup): the mascot in layers, so his eyes, brows, mouth and hands
// move on their own ("you can have like his eyes or mouth move or his hands move ... doesnt need to just be full body
// movement"). public/brand/caddie/ holds eight 256px PNGs cut from caddie-full.png that sit exactly on top of each
// other: the body with the face painted out, each brow, each eye, the mouth and each hand. Still, he looks the same as
// caddie-full.png. Every motion is a transform in CaddieFigure.module.css; under prefers-reduced-motion he stands still
// and thinking is a slow fade only.
//
// Moods: idle (breathing, a blink now and then, a small hand sway), typing (leans in once, hand rests, eyes read along
// the box as the text grows: `look` 0..1; no per-key motion, Cam: "the typing is way to jittery"), thinking (eyes up,
// one brow raised, mouth flat, fingers tapping, a gentle rock), answering (bigger smile, happy squint, a nod and a
// wave, about one second), rest (still: used while he flies between places).
import s from './CaddieFigure.module.css';

export type CaddieMood = 'idle' | 'typing' | 'thinking' | 'answering' | 'rest';

const SRC = '/brand/caddie/';

function Layer({ name, cls }: { name: string; cls: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- small fixed layers stacked exactly; next/image adds nothing here
  return <img src={`${SRC}${name}.png`} alt="" draggable={false} decoding="async" className={`${s.layer} ${cls}`} />;
}

export default function CaddieFigure({ mood = 'idle', look = 0, className = 'w-10 h-10', title }: { mood?: CaddieMood; look?: number; className?: string; title?: string }) {
  const t = Math.min(Math.max(look, 0), 1);
  const eyes = mood === 'typing' ? `translate(${(-2.2 + t * 3.4).toFixed(2)}%, 2.4%)` : mood === 'thinking' ? 'translate(1.6%, -2.6%)' : undefined;
  return (
    <span role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}
      className={`${s.fig} ${s[mood]} ${className} select-none`}>
      <span className={s.lean}>
        <span className={s.body}>
          <Layer name="base" cls="" />
          <Layer name="handL" cls={s.handL} />
          <Layer name="handR" cls={s.handR} />
          <Layer name="browL" cls={s.browL} />
          <Layer name="browR" cls={s.browR} />
          <span className={s.look} style={eyes ? { transform: eyes } : undefined}>
            <Layer name="eyeL" cls={s.eyeL} />
            <Layer name="eyeR" cls={s.eyeR} />
          </span>
          <Layer name="mouth" cls={s.mouth} />
        </span>
      </span>
    </span>
  );
}

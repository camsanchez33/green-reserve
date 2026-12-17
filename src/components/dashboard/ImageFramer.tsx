'use client';
// Move and zoom the logo or banner photo before it saves (#777, Cam 2026-12-17: "adjust ... like instagram or a
// wallpaper on the phone"). Drag to move; zoom with the slider, the mouse wheel or two fingers; arrow keys move and
// + / - zoom when the frame has focus. The frame is what gets saved (lib/image-crop renders it). The banner frame
// carries two dashed guides: the strip a computer shows (its full width, the middle 60%) and what a phone shows (the
// full height, the middle two-thirds), since the booking page draws the banner wider on a computer than on a phone.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '@/components/ui/Modal';
import { FRAME, MAX_ZOOM, clampCrop, placement, type Crop, type CropKind } from '@/lib/image-crop';

export function ImageFramer({ kind, src, start, onCancel, onSave, saving, error }: {
  kind: CropKind;
  /** An object URL (same-origin), so the saved canvas is never tainted. */
  src: string;
  start: Crop;
  onCancel: () => void;
  onSave: (img: HTMLImageElement, crop: Crop) => void;
  saving: boolean;
  error?: string;
}) {
  const { aspect } = FRAME[kind];
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [crop, setCrop] = useState<Crop>(start);
  const [frameW, setFrameW] = useState(0);
  const frame = useRef<HTMLDivElement>(null);
  // Portalled into the dashboard's look wrapper (.op-look carries the theme), as schedule/ui's dialogs are: a glass
  // popup's backdrop filter would otherwise trap this fixed dialog inside it.
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => { setHost(document.querySelector('.op-look') ?? document.body); }, []);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  useEffect(() => {
    const el = new Image();
    el.onload = () => { setImg(el); setCrop(c => clampCrop(kind, c, el.naturalWidth, el.naturalHeight)); };
    el.onerror = () => setFailed(true);
    el.src = src;
  }, [src, kind]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFrameW(el.clientWidth));
    ro.observe(el);
    setFrameW(el.clientWidth);
    return () => ro.disconnect();
  }, [host]);

  const set = useCallback((fn: (c: Crop) => Crop) => {
    if (!img) return;
    setCrop(c => clampCrop(kind, fn(c), img.naturalWidth, img.naturalHeight));
  }, [img, kind]);

  // Zoom about the frame's centre: the picture's offset grows with it, so what sits in the middle stays there.
  const zoomWith = useCallback((next: (z: number) => number) => set(c => {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, next(c.zoom)));
    const r = zoom / c.zoom;
    return { zoom, x: c.x * r, y: c.y * r };
  }), [set]);
  const zoomTo = useCallback((z: number) => zoomWith(() => z), [zoomWith]);

  // The wheel needs a non-passive listener to keep the page from scrolling under the frame.
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomWith(z => z * Math.exp(-e.deltaY * 0.0015)); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomWith, host]);

  // Escape cancels this and only this: it can open over a Settings popup, whose own Escape listener sits on the
  // document. A window capture listener runs first and stops the key there (Modal's own Escape is off, below).
  const cancelRef = useRef(onCancel); cancelRef.current = onCancel;
  const savingRef = useRef(saving); savingRef.current = saving;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (!savingRef.current) cancelRef.current();
    };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, []);

  const frameH = frameW / aspect;

  function down(e: React.PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: crop.zoom };
    }
  }
  function move(e: React.PointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !frameW) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current.dist > 0) zoomTo(pinch.current.zoom * d / pinch.current.dist);
      return;
    }
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    set(c => ({ ...c, x: c.x + dx / frameW, y: c.y + dy / frameH }));
  }
  function up(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  }
  function key(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.02;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) { e.preventDefault(); const [mx, my] = moves[e.key]; set(c => ({ ...c, x: c.x + mx, y: c.y + my })); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomWith(z => z * 1.1); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomWith(z => z / 1.1); }
  }

  const p = img && frameW ? placement(kind, crop, img.naturalWidth, img.naturalHeight, frameW, frameH) : null;
  const what = kind === 'logo' ? 'logo' : 'banner photo';

  if (!host) return null;
  return createPortal(
    <Modal title={kind === 'logo' ? 'Position your logo' : 'Position your banner photo'} onClose={onCancel} size="lg" dismissable={false}>
      <p className="text-[13.5px] text-ink-soft mb-3">
        Drag to move it. Zoom with the slider, your mouse wheel or two fingers.
        {kind === 'hero' && ' The dashed lines show what a computer and a phone show; the whole frame is saved.'}
      </p>
      <div className={kind === 'logo' ? 'mx-auto w-full max-w-[280px]' : 'w-full'}>
        <div
          ref={frame}
          role="group"
          aria-label={`Your ${what}. Use the arrow keys to move it and plus or minus to zoom.`}
          tabIndex={0}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
          className={'relative w-full overflow-hidden rounded-lg border border-line-strong touch-none select-none cursor-grab active:cursor-grabbing outline-none focus-visible:ring-2 focus-visible:ring-ink/60 ' + (kind === 'logo' ? 'op-keep-light bg-[#ffffff]' : 'bg-[var(--op-field)]')}
          style={{ aspectRatio: String(aspect) }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p && <img src={src} alt="" draggable={false} className="absolute max-w-none pointer-events-none [filter:none]"
            style={{ left: p.left, top: p.top, width: p.width, height: p.height }} />}
          {kind === 'hero' && p && <>
            <div aria-hidden="true" className="absolute inset-x-0 top-[20%] bottom-[20%] border-y border-dashed border-[rgb(255_255_255/.8)] pointer-events-none">
              <span className="absolute left-2 top-1 text-[11px] font-medium text-white [text-shadow:0_1px_2px_rgb(0_0_0/.7)]">Computer</span>
            </div>
            <div aria-hidden="true" className="absolute inset-y-0 left-[16.67%] right-[16.67%] border-x border-dashed border-[rgb(255_255_255/.8)] pointer-events-none">
              <span className="absolute right-2 bottom-1 text-[11px] font-medium text-white [text-shadow:0_1px_2px_rgb(0_0_0/.7)]">Phone</span>
            </div>
          </>}
          {!p && <span className="absolute inset-0 flex items-center justify-center text-[13px] text-ink-muted">{failed ? 'This picture couldn’t be opened. Try another.' : 'Opening…'}</span>}
        </div>
      </div>
      <div className="flex items-center gap-3 mt-4">
        <label htmlFor="framer-zoom" className="text-[13px] font-medium text-ink shrink-0">Zoom</label>
        <input id="framer-zoom" type="range" min={1} max={MAX_ZOOM} step={0.01} value={crop.zoom} disabled={!img}
          onChange={e => zoomTo(Number(e.target.value))} className="flex-1 accent-[var(--op-brand)]" />
        <button type="button" onClick={() => set(() => ({ x: 0, y: 0, zoom: 1 }))} disabled={!img}
          className="text-[13px] font-medium text-ink-soft hover:text-ink underline-offset-2 hover:underline disabled:opacity-40 shrink-0">Reset</button>
      </div>
      {error && <p role="alert" className="text-[13px] text-bad mt-3">{error}</p>}
      <div className="flex items-center justify-end gap-2 mt-5">
        <button type="button" onClick={onCancel} disabled={saving} className="text-[13px] font-medium text-ink-soft hover:text-ink hover:bg-ink/10 h-9 px-3.5 rounded-lg transition-colors disabled:opacity-40">Cancel</button>
        <button type="button" onClick={() => img && onSave(img, crop)} disabled={!img || saving}
          className="text-[13px] font-medium h-9 px-3.5 rounded-lg text-white bg-brand hover:brightness-110 transition-colors disabled:opacity-40">
          {saving ? 'Saving…' : `Save ${what}`}
        </button>
      </div>
    </Modal>,
    host,
  );
}

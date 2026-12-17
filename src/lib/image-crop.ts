// Logo and banner framing (#777, Cam 2026-12-17: "adjust like ... instagram or a wallpaper on the phone").
// A crop is where the picture sits in a fixed frame: `zoom` (1 = the smallest the frame allows) and the picture's
// centre offset from the frame's centre, as a fraction of the frame's width (x) and height (y). The banner's
// smallest zoom fills the frame (no empty edges, like a wallpaper); the logo's smallest zoom fits the whole logo
// inside (white shows around it, as the booking page's white logo box already does). Pure maths here, so the editor,
// the saved file and the stored original all agree; drawing lives in renderCrop (browser only).

export type CropKind = 'logo' | 'hero';
export type Crop = { x: number; y: number; zoom: number };

/** The frame each kind saves to: the banner a 3:1 strip (the booking page shows its middle on wide screens), the
 *  logo square. Output pixels are what the saved file holds. */
export const FRAME: Record<CropKind, { aspect: number; outW: number; outH: number }> = {
  hero: { aspect: 3, outW: 2400, outH: 800 },
  logo: { aspect: 1, outW: 800, outH: 800 },
};
export const MAX_ZOOM = 5;
export const CENTRED: Crop = { x: 0, y: 0, zoom: 1 };

/** Picture pixels → frame pixels at zoom 1: cover for the banner, contain for the logo. */
export function baseScale(kind: CropKind, imgW: number, imgH: number, frameW: number, frameH: number) {
  const sx = frameW / imgW, sy = frameH / imgH;
  return kind === 'hero' ? Math.max(sx, sy) : Math.min(sx, sy);
}

const clampN = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Keeps a crop legal: zoom within 1..MAX_ZOOM, and the picture either covering the frame on an axis (no gap shows)
 *  or, when it is smaller than the frame on that axis (a zoomed-out logo), staying wholly inside it. */
export function clampCrop(kind: CropKind, c: Crop, imgW: number, imgH: number): Crop {
  const { aspect } = FRAME[kind];
  const zoom = clampN(Number.isFinite(c.zoom) ? c.zoom : 1, 1, MAX_ZOOM);
  // Work in a frame 1 wide and 1/aspect high.
  const s = baseScale(kind, imgW, imgH, 1, 1 / aspect) * zoom;
  const maxX = Math.abs(imgW * s - 1) / 2;            // in frame widths
  const maxY = Math.abs(imgH * s - 1 / aspect) / 2 * aspect; // in frame heights
  return {
    zoom,
    x: clampN(Number.isFinite(c.x) ? c.x : 0, -maxX, maxX),
    y: clampN(Number.isFinite(c.y) ? c.y : 0, -maxY, maxY),
  };
}

/** Where the picture is drawn in a frame of frameW × frameH: its top-left and drawn size, in frame pixels. */
export function placement(kind: CropKind, c: Crop, imgW: number, imgH: number, frameW: number, frameH: number) {
  const s = baseScale(kind, imgW, imgH, frameW, frameH) * c.zoom;
  const w = imgW * s, h = imgH * s;
  return { left: frameW / 2 + c.x * frameW - w / 2, top: frameH / 2 + c.y * frameH - h / 2, width: w, height: h };
}

/** The crop written into the stored original's file name, so Adjust can start where the course left it. */
export function encodeCrop(c: Crop) {
  const f = (n: number) => (Math.round(n * 10000) / 10000).toString();
  return `x${f(c.x)}_y${f(c.y)}_z${f(c.zoom)}`;
}

export function decodeCrop(s: string | null | undefined): Crop | null {
  const m = /x(-?\d+(?:\.\d+)?)_y(-?\d+(?:\.\d+)?)_z(\d+(?:\.\d+)?)/.exec(s ?? '');
  if (!m) return null;
  const [x, y, zoom] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return [x, y, zoom].every(Number.isFinite) ? { x, y, zoom } : null;
}

/** The saved file's type: a logo keeps transparency (PNG) unless it came as a JPEG; a banner is always a JPEG. */
export function outputType(kind: CropKind, inputType: string) {
  return kind === 'logo' && inputType !== 'image/jpeg' ? 'image/png' : 'image/jpeg';
}

/** Draws the framed picture at the kind's output size. Browser only. Returns null if the browser can't draw. */
export async function renderCrop(kind: CropKind, source: CanvasImageSource & { width: number; height: number }, c: Crop, type: string): Promise<Blob | null> {
  const { outW, outH } = FRAME[kind];
  const canvas = document.createElement('canvas');
  canvas.width = outW; canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // A JPEG has no transparency: a zoomed-out logo saved as JPEG gets the white the booking page puts behind it.
  if (type === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, outW, outH); }
  ctx.imageSmoothingQuality = 'high';
  const p = placement(kind, c, source.width, source.height, outW, outH);
  ctx.drawImage(source, p.left, p.top, p.width, p.height);
  return new Promise(resolve => canvas.toBlob(resolve, type, 0.88));
}

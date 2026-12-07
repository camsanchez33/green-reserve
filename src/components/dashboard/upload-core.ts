// An image upload with progress (Cam 2026-12-07: the owner sets up their booking page alone, so an upload says how far
// it has got and, when it fails, why). The same POST and FormData the pages sent with fetch(): only the transport is
// XMLHttpRequest, because fetch() reports no upload progress. Every check stays on the server route.
// No JSX and no DOM globals at import, so scripts/upload-progress-test.ts drives it with a fake XHR.

/** `retry`: the message is this helper's own (connection, timeout, a reply it couldn't read), so the caller adds
 *  "Try again."; a server's own message is shown as it is. */
export type UploadResult = { ok: true; data: Record<string, unknown> } | { ok: false; error: string; retry: boolean };

/** The slice of XMLHttpRequest the upload uses (a test passes a fake). */
export type XhrLike = {
  open(method: string, url: string): void;
  send(body: unknown): void;
  status: number;
  responseText: string;
  timeout: number;
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null };
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
  ontimeout: (() => void) | null;
};

export const UPLOAD_TIMEOUT_MS = 120_000;
const FAILED = 'The upload didn’t go through.';

/** A server message as a sentence (the routes' errors have no full stop). */
export const sentence = (m: string) => (/[.!?]$/.test(m.trim()) ? m.trim() : m.trim() + '.');

/** What a finished request means. Success needs every `need` field to be a non-empty string (a 2xx without the
 *  image's url is a failure, never an empty url). A 428 is the agreement gate: its own message. */
export function readUploadReply(status: number, text: string, need: readonly string[]): UploadResult {
  let data: Record<string, unknown> | null = null;
  try { const j = JSON.parse(text || ''); if (j && typeof j === 'object' && !Array.isArray(j)) data = j; } catch { /* not JSON */ }
  if (status >= 200 && status < 300) {
    if (data && need.every(k => typeof data![k] === 'string' && (data![k] as string).trim() !== '')) return { ok: true, data };
    return { ok: false, error: FAILED, retry: true };
  }
  if (status === 428 && data && typeof data.message === 'string' && data.message.trim()) return { ok: false, error: sentence(data.message), retry: false };
  if (data && typeof data.error === 'string' && data.error.trim()) return { ok: false, error: sentence(data.error), retry: false };
  return { ok: false, error: FAILED, retry: true };
}

/** POST `body` to `url`, calling `onProgress` with 0–100 as it goes. Never throws; settles exactly once. */
export function uploadWithProgress(url: string, body: unknown, onProgress: (pct: number) => void,
  opts: { need?: readonly string[]; xhr?: () => XhrLike } = {}): Promise<UploadResult> {
  const need = opts.need ?? ['url'];
  return new Promise(resolve => {
    let done = false;
    const end = (r: UploadResult) => { if (!done) { done = true; resolve(r); } };
    const xhr = opts.xhr ? opts.xhr() : (new XMLHttpRequest() as unknown as XhrLike);
    xhr.open('POST', url);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.upload.onprogress = e => { if (e.lengthComputable && e.total > 0) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100))); };
    xhr.onload = () => { const r = readUploadReply(xhr.status, xhr.responseText, need); if (r.ok) onProgress(100); end(r); };
    xhr.onerror = () => end({ ok: false, error: `${FAILED} Check your connection.`, retry: true });
    xhr.onabort = () => end({ ok: false, error: `${FAILED} It was stopped.`, retry: true });
    xhr.ontimeout = () => end({ ok: false, error: `${FAILED} It took too long.`, retry: true });
    try { xhr.send(body); } catch { end({ ok: false, error: FAILED, retry: true }); }
  });
}

/** The line to show for a failed upload: a fallback gets "Try again.", a server's own message stands alone. */
export const uploadErrorText = (r: { error: string; retry: boolean }) => (r.retry ? `${r.error} Try again.` : r.error);

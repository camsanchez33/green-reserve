// Logo and photos (Cam 2026-12-07): uploads show progress and a clear error. Drives upload-core's
// uploadWithProgress with a fake XHR, and pins the callers and the setup page's preview.
// Pure. Run: npx tsx scripts/upload-progress-test.ts
import { readFileSync } from 'fs';
import { uploadWithProgress, readUploadReply, uploadErrorText, UPLOAD_TIMEOUT_MS, type XhrLike } from '../src/components/dashboard/upload-core';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');

type Fake = XhrLike & { sent: unknown; method: string; url: string };
function fake(run: (x: Fake) => void): () => XhrLike {
  return () => {
    const x: Fake = {
      sent: null, method: '', url: '', status: 0, responseText: '', timeout: 0,
      upload: { onprogress: null }, onload: null, onerror: null, onabort: null, ontimeout: null,
      open(m, u) { x.method = m; x.url = u; },
      send(b) { x.sent = b; queueMicrotask(() => run(x)); },
    };
    return x;
  };
}
const reply = (status: number, text: string) => (x: Fake) => { x.status = status; x.responseText = text; x.onload?.(); };

async function main() {
  // 2xx JSON with a url: success, progress ends at 100, POST to the url given, timeout set.
  let seen: Fake | null = null;
  const pcts: number[] = [];
  const r1 = await uploadWithProgress('/api/operator/upload', 'BODY', p => pcts.push(p), { xhr: fake(x => {
    seen = x;
    x.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 });
    x.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
    reply(200, JSON.stringify({ url: 'https://blob/x.png' }))(x);
  }) });
  ok('2xx with a url: ok, with the data', r1.ok && r1.data.url === 'https://blob/x.png', r1);
  ok('progress runs 50, 99 (capped while sending), then 100 on success', pcts.join() === '50,99,100', pcts);
  ok('it POSTs the body to the given url', (seen as Fake | null)?.method === 'POST' && (seen as Fake | null)?.url === '/api/operator/upload' && (seen as Fake | null)?.sent === 'BODY');
  ok('a timeout is set', (seen as Fake | null)?.timeout === UPLOAD_TIMEOUT_MS);

  // 2xx without what the caller needs: a failure, never an empty url.
  const r2 = await uploadWithProgress('/u', null, () => {}, { xhr: fake(reply(200, JSON.stringify({ url: '' }))) });
  ok('2xx with an empty url: failure the caller retries', !r2.ok && r2.retry, r2);
  const r2b = await uploadWithProgress('/p', null, () => {}, { need: ['id', 'url'], xhr: fake(reply(200, JSON.stringify({ url: 'https://blob/y' }))) });
  ok('photos: 2xx without an id: failure', !r2b.ok, r2b);
  const r2c = await uploadWithProgress('/p', null, () => {}, { need: ['id', 'url'], xhr: fake(reply(201, JSON.stringify({ id: 'p1', url: 'https://blob/y' }))) });
  ok('photos: 2xx with id and url: ok', r2c.ok);

  // 4xx {error}: the server's own message, as a sentence, with no "Try again."
  const r3 = await uploadWithProgress('/u', null, () => {}, { xhr: fake(reply(400, JSON.stringify({ error: 'Image must be under 8MB' }))) });
  ok('4xx {error}: its message, full stop added, not retried', !r3.ok && r3.error === 'Image must be under 8MB.' && !r3.retry, r3);
  ok('…shown without "Try again."', !r3.ok && uploadErrorText(r3) === 'Image must be under 8MB.');
  // 428 (agreement gate): data.message.
  const r4 = readUploadReply(428, JSON.stringify({ error: 'agreement_required', message: 'Sign the updated Operator Agreement to keep editing your course.' }), ['url']);
  ok('428 shows data.message', !r4.ok && r4.error === 'Sign the updated Operator Agreement to keep editing your course.' && !r4.retry, r4);

  // Non-JSON, network error, abort, timeout: the helper's own words, with "Try again."
  const r5 = await uploadWithProgress('/u', null, () => {}, { xhr: fake(reply(502, '<html>Bad gateway</html>')) });
  ok('non-JSON reply: a fallback, retried', !r5.ok && r5.retry && uploadErrorText(r5).endsWith('Try again.'), r5);
  const r5b = await uploadWithProgress('/u', null, () => {}, { xhr: fake(reply(200, 'not json')) });
  ok('non-JSON 2xx: failure, not success', !r5b.ok && r5b.retry);
  const r6 = await uploadWithProgress('/u', null, () => {}, { xhr: fake(x => x.onerror?.()) });
  ok('network error: says check the connection', !r6.ok && r6.retry && /connection/.test(r6.error), r6);
  const r7 = await uploadWithProgress('/u', null, () => {}, { xhr: fake(x => x.onabort?.()) });
  ok('abort: settles as a failure', !r7.ok && r7.retry, r7);
  const r8 = await uploadWithProgress('/u', null, () => {}, { xhr: fake(x => x.ontimeout?.()) });
  ok('timeout: settles as a failure', !r8.ok && r8.retry && /too long/.test(r8.error), r8);
  const r9 = await uploadWithProgress('/u', null, () => {}, { xhr: fake(x => { x.onerror?.(); reply(200, JSON.stringify({ url: 'https://b' }))(x); }) });
  ok('settles once: a later load cannot flip an error to success', !r9.ok);

  // Callers.
  const img = read('src/components/dashboard/ImageUpload.tsx');
  const area = read('src/components/dashboard/settings/CourseArea.tsx');
  ok('the logo and banner upload POST to /api/operator/upload', img.includes("uploadWithProgress('/api/operator/upload'"));
  ok('gallery photos POST to /api/operator/photos, needing id and url', area.includes("uploadWithProgress('/api/operator/photos', fd, setPct, { need: ['id', 'url'] })"));
  ok('no caller sends an empty url on', !img.includes("onUploaded(String(") && !img.includes("?? ''"));
  ok('the logo and banner hints keep Max 8MB', (area.match(/Max 8MB\. Saves on upload\./g) || []).length === 2);

  // The setup page and its preview.
  const setup = read('src/components/dashboard/setup/LookPage.tsx');
  ok('setup rows keep their data-setup keys', ['logo', 'hero', 'gallery', 'description'].every(k => setup.includes(`setupKey="${k}"`)) && read('src/components/dashboard/setup/SetupRows.tsx').includes('data-setup={setupKey}'));
  const pv = read('src/components/dashboard/settings/BookingPagePreview.tsx');
  ok('the preview has no dangerouslySetInnerHTML', !pv.includes('dangerouslySetInnerHTML'));
  ok('the preview is inert', pv.includes("setAttribute('inert', '')"));
  ok('the preview stays light', pv.includes('op-keep-light'));
  ok('the preview draws the real CourseHeader, without prefetch', pv.includes("from '@/components/golfer/CourseFrame'") && pv.includes('prefetch={false}'));
  ok('no free colour picker in Settings (ONE-COLOUR)', !area.includes('Pick a colour') && !area.includes("detailsOnly={part === 'colour'}"));

  console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  process.exit(failed ? 1 : 0);
}
main();

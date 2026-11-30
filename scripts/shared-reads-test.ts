// SHELL-SPEED (Cam 2026-11-30): src/components/dashboard/shared-reads.ts — one request for the same read while it is
// in flight and for KEEP_MS after; a failure is not kept; clearSharedReads() forgets everything; { fresh: true } never
// gets an answer from before (kept or in flight) and becomes the answer later mount reads share.
// Pure (fetch and the clock are stubbed). Run: npx tsx scripts/shared-reads-test.ts
import { sharedRead, clearSharedReads, KEEP_MS } from '../src/components/dashboard/shared-reads';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

// A fetch whose answers the test hands out by hand.
type Pending = { url: string; resolve: (r: { ok: boolean; status: number; body: unknown }) => void; reject: () => void };
const sent: Pending[] = [];
(globalThis as { fetch: unknown }).fetch = (url: string) => new Promise((res, rej) => {
  sent.push({ url, reject: () => rej(new Error('offline')), resolve: ({ ok, status, body }) => res({ ok, status, json: async () => body }) });
});
let now = 1_000_000;
Date.now = () => now;
const flush = () => new Promise(r => setTimeout(r, 0));
const last = () => sent[sent.length - 1];

(async () => {
  // 1. In flight: shared.
  const a = sharedRead('/api/x'); const b = sharedRead('/api/x');
  ok('two reads while in flight send one request', sent.length === 1, sent.length);
  last().resolve({ ok: true, status: 200, body: { v: 1 } });
  const [ra, rb] = await Promise.all([a, b]);
  ok('both get the one answer', (ra.data as { v: number }).v === 1 && (rb.data as { v: number }).v === 1);

  // 2. Kept for KEEP_MS, then gone.
  now += KEEP_MS - 1;
  const c = await sharedRead('/api/x');
  ok('a read just after it landed shares it', sent.length === 1 && (c.data as { v: number }).v === 1, sent.length);
  now += 2;
  const d = sharedRead('/api/x');
  ok('after KEEP_MS a new request goes out', sent.length === 2, sent.length);
  last().resolve({ ok: true, status: 200, body: { v: 2 } }); await d;

  // 3. A failure is not kept (an HTTP error and a dropped connection).
  clearSharedReads();
  const e = sharedRead('/api/y'); last().resolve({ ok: false, status: 500, body: {} });
  const re = await e;
  ok('a failed read answers ok:false', re.ok === false && re.status === 500 && re.data === null);
  sharedRead('/api/y');
  ok('the next read after a failure asks again', sent.filter(s => s.url === '/api/y').length === 2);
  last().reject(); const rf = await sharedRead('/api/y');
  ok('a dropped connection answers ok:false, status 0 (never throws)', rf.ok === false && rf.status === 0);
  sharedRead('/api/y'); last().resolve({ ok: true, status: 200, body: {} }); await flush();

  // 4. clear() forgets kept answers.
  const g = sharedRead('/api/z'); last().resolve({ ok: true, status: 200, body: { v: 'old' } }); await g;
  clearSharedReads();
  sharedRead('/api/z');
  ok('after clear() the same URL asks again', sent.filter(s => s.url === '/api/z').length === 2);
  last().resolve({ ok: true, status: 200, body: { v: 'new' } }); await flush();

  // 5. fresh skips a kept answer...
  clearSharedReads();
  const h = sharedRead('/api/c'); last().resolve({ ok: true, status: 200, body: { connected: false } }); await h;
  const fresh1 = sharedRead<{ connected: boolean }>('/api/c', { fresh: true });
  ok('fresh sends a request even with an answer kept', sent.filter(s => s.url === '/api/c').length === 2);
  last().resolve({ ok: true, status: 200, body: { connected: true } });
  ok('fresh gets the new answer', (await fresh1).data?.connected === true);
  const after = await sharedRead<{ connected: boolean }>('/api/c');
  ok('a mount read right after shares the fresh answer, not the old one', after.data?.connected === true && sent.filter(s => s.url === '/api/c').length === 2);

  // ...and an in-flight one; the older answer landing later doesn't take the slot back.
  clearSharedReads();
  const old = sharedRead<{ n: number }>('/api/d'); const oldReq = last();
  const fr = sharedRead<{ n: number }>('/api/d', { fresh: true }); const frReq = last();
  ok('fresh does not join a read already in flight', sent.filter(s => s.url === '/api/d').length === 2);
  frReq.resolve({ ok: true, status: 200, body: { n: 2 } }); await fr;
  oldReq.resolve({ ok: true, status: 200, body: { n: 1 } }); await old;
  const share = await sharedRead<{ n: number }>('/api/d');
  ok('later readers share the fresh answer, not the older one that landed after it', share.data?.n === 2, share.data);
  ok('the older reader still gets its own answer', (await old).data?.n === 1);

  if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
  console.log('\nALL PASS');
})();

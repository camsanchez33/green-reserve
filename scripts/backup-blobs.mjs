// Daily copy of the files GreenReserve keeps in Vercel Blob (signed agreement PDFs,
// company and course documents, course photos). The database backup never held these:
// a row points at a file, and the file lived only in Blob. Run by
// .github/workflows/db-backup.yml; it only lists and reads, it never writes or deletes.
//
//   node scripts/backup-blobs.mjs <out-dir>
//
// Reads BLOB_READ_WRITE_TOKEN (public store) and BLOB_PRIVATE_READ_WRITE_TOKEN (private
// store) from the environment. Writes <out-dir>/<store>/<pathname> and
// <out-dir>/manifest.json (every file with its size and sha256, plus anything missed).
//
// Exit codes, read by the workflow:
//   0  every file in every store was copied
//   1  something was missed (one store's token set but not the other's, a store that
//      would not list, a file that would not download, or many files "deleted" during
//      the run); whatever was copied is on disk and should still be kept
//   3  no store token is set at all, so nothing was copied (a warning, not a failure)
//
// The log is public (the repo is public): it never prints file names or counts, only
// whether each store was copied in full. The encrypted manifest holds the detail.
import { list, get } from '@vercel/blob';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

const outDir = resolve(process.argv[2] || 'blob-backup');
const STORES = [
  { name: 'public', env: 'BLOB_READ_WRITE_TOKEN', access: 'public' },
  { name: 'private', env: 'BLOB_PRIVATE_READ_WRITE_TOKEN', access: 'private' },
];
const TRIES = 3;
// A few files replaced mid-run is normal; a store where most files 404 is a broken backup.
const GONE_CAP = (listed) => Math.max(5, Math.ceil(listed * 0.02));

class Gone extends Error {}

async function readAll(stream) {
  const chunks = [];
  for await (const c of stream) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

async function downloadOnce(blob, store, token) {
  if (store.access === 'private') {
    const r = await get(blob.url, { access: 'private', token });
    if (!r) throw new Gone('not found');
    if (r.statusCode === 404) throw new Gone('not found');
    if (r.statusCode !== 200 || !r.stream) throw new Error(`status ${r.statusCode}`);
    return readAll(r.stream);
  }
  const res = await fetch(blob.url, { cache: 'no-store' });
  if (res.status === 404) throw new Gone('not found');
  if (!res.ok) throw new Error(`status ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function download(blob, store, token) {
  let last;
  for (let i = 1; i <= TRIES; i++) {
    try {
      const body = await downloadOnce(blob, store, token);
      if (typeof blob.size === 'number' && body.length !== blob.size) {
        throw new Error(`size ${body.length}, store says ${blob.size}`);
      }
      return body;
    } catch (e) {
      if (e instanceof Gone) throw e;
      last = e;
      if (i < TRIES) await new Promise(r => setTimeout(r, 2000 * i));
    }
  }
  throw last;
}

// A pathname comes from the store, not from us: keep every write inside the store's folder.
function safeTarget(base, pathname) {
  const target = resolve(base, pathname);
  if (!target.startsWith(base + sep)) throw new Error('pathname escapes the backup folder');
  return target;
}

const msg = e => (e instanceof Error ? e.message : String(e));
const manifest = { takenAt: new Date().toISOString(), stores: {} };
const missed = [];
let present = 0;

for (const store of STORES) {
  const token = process.env[store.env];
  if (!token) {
    console.log(`::warning::${store.env} is not set, so the ${store.name} file store was not backed up.`);
    manifest.stores[store.name] = { skipped: `${store.env} not set` };
    missed.push(`${store.name}: whole store (no token)`);
    continue;
  }
  present++;
  const base = join(outDir, store.name);
  const files = [];
  const goneSinceListing = [];
  const failed = [];
  let cursor;
  let listed = 0;
  let listError = null;
  do {
    let page;
    try {
      page = await list({ token, limit: 1000, cursor });
    } catch (e) {
      // One store failing to list must not stop the other (the private one holds the agreements).
      listError = msg(e);
      // The client's message carries no token or path ("Access denied, please provide a valid token").
      console.log(`::error::The ${store.name} file store would not list: ${listError}`);
      break;
    }
    listed += page.blobs.length;
    for (const blob of page.blobs) {
      try {
        const body = await download(blob, store, token);
        const target = safeTarget(base, blob.pathname);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, body);
        files.push({
          pathname: blob.pathname,
          size: body.length,
          uploadedAt: blob.uploadedAt,
          sha256: createHash('sha256').update(body).digest('hex'),
        });
      } catch (e) {
        // Deleted between the listing and the download (a photo replaced mid-run): not a loss.
        if (e instanceof Gone) { goneSinceListing.push(blob.pathname); continue; }
        // The pathname is a storage path, not a secret; the token never appears here.
        failed.push({ pathname: blob.pathname, error: msg(e) });
        missed.push(`${store.name}: a file would not download`);
      }
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  if (listError) missed.push(`${store.name}: listing failed`);
  if (goneSinceListing.length > GONE_CAP(listed)) {
    missed.push(`${store.name}: too many files vanished during the run`);
  }
  // A store that listed files but yielded none is a broken backup, however small it is.
  if (listed > 0 && files.length === 0) missed.push(`${store.name}: listed files but copied none`);
  if (!listError && listed === 0) console.log(`::warning::The ${store.name} file store listed no files.`);
  const bytes = files.reduce((n, f) => n + f.size, 0);
  manifest.stores[store.name] = { files: files.length, bytes, list: files, goneSinceListing, failed, listError };
  const ok = !listError && failed.length === 0 && goneSinceListing.length <= GONE_CAP(listed) &&
    !(listed > 0 && files.length === 0);
  console.log(`${store.name}: ${ok ? 'copied in full' : 'INCOMPLETE'}`);
}

await mkdir(outDir, { recursive: true });
await writeFile(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

if (present === 0) {
  console.log('::warning::No file store token is set; the files were not backed up.');
  process.exit(3);
}
if (missed.length) {
  // Kinds of problem only, deduplicated: no paths (a public-store path is a working URL).
  console.log('::error::The files backup is incomplete; the encrypted manifest lists what was missed.');
  for (const m of [...new Set(missed)]) console.log(`  ${m}`);
  process.exit(1);
}

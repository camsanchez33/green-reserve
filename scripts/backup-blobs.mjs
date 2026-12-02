// Nightly copy of the files GreenReserve keeps in Vercel Blob (signed agreement PDFs,
// company and course documents, course photos). The database backup never held these:
// a row points at a file, and the file lived only in Blob. Run by
// .github/workflows/db-backup.yml; it only lists and reads, it never writes or deletes.
//
//   node scripts/backup-blobs.mjs <out-dir>
//
// Reads BLOB_READ_WRITE_TOKEN (public store) and BLOB_PRIVATE_READ_WRITE_TOKEN (private
// store) from the environment. A store whose token is missing is skipped with a warning;
// any file that fails to download fails the run, so a partial copy is never mistaken
// for a whole one. Writes <out-dir>/<store>/<pathname> and <out-dir>/manifest.json.
import { list, get } from '@vercel/blob';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

const outDir = resolve(process.argv[2] || 'blob-backup');
const STORES = [
  { name: 'public', env: 'BLOB_READ_WRITE_TOKEN', access: 'public' },
  { name: 'private', env: 'BLOB_PRIVATE_READ_WRITE_TOKEN', access: 'private' },
];

async function readAll(stream) {
  const chunks = [];
  for await (const c of stream) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

async function download(blob, store, token) {
  if (store.access === 'private') {
    const r = await get(blob.url, { access: 'private', token });
    if (!r || r.statusCode !== 200 || !r.stream) throw new Error(`status ${r?.statusCode ?? 'none'}`);
    return readAll(r.stream);
  }
  const res = await fetch(blob.url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`status ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// A pathname comes from the store, not from us: keep every write inside the store's folder.
function safeTarget(base, pathname) {
  const target = resolve(base, pathname);
  if (!target.startsWith(base + sep)) throw new Error('pathname escapes the backup folder');
  return target;
}

const manifest = { takenAt: new Date().toISOString(), stores: {} };
const failures = [];
let present = 0;

for (const store of STORES) {
  const token = process.env[store.env];
  if (!token) {
    console.log(`::warning::${store.env} is not set, so the ${store.name} file store was not backed up.`);
    manifest.stores[store.name] = { skipped: `${store.env} not set` };
    continue;
  }
  present++;
  const base = join(outDir, store.name);
  const files = [];
  let cursor;
  do {
    const page = await list({ token, limit: 1000, cursor });
    for (const blob of page.blobs) {
      try {
        const body = await download(blob, store, token);
        if (typeof blob.size === 'number' && body.length !== blob.size) {
          throw new Error(`size ${body.length}, store says ${blob.size}`);
        }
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
        // The pathname is a storage path, not a secret; the token never appears here.
        failures.push(`${store.name}: ${blob.pathname}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  const bytes = files.reduce((n, f) => n + f.size, 0);
  manifest.stores[store.name] = { files: files.length, bytes, list: files };
  console.log(`${store.name}: ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB`);
}

await mkdir(outDir, { recursive: true });
await writeFile(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

if (failures.length) {
  console.log(`::error::${failures.length} file(s) could not be copied:`);
  for (const f of failures) console.log(`  ${f}`);
  process.exit(1);
}
if (present === 0) console.log('::warning::No file store token is set; nothing was backed up.');

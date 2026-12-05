// Release helpers for .github/workflows/desktop.yml (docs/DESKTOP.md). No dependencies; Node 20+.
//
//   node scripts/release.mjs collect  --app dashboard|admin --version 1.2.3 --out <dir>
//     Copies one build's installers and signed update bundles out of src-tauri/target, renamed without spaces
//     (GitHub turns a space in an asset name into a dot, which would break the update URLs):
//       Windows: GreenReserve_1.2.3_x64-setup.exe (+ .sig)
//       macOS:   GreenReserve_1.2.3_universal.dmg, GreenReserve_1.2.3_universal.app.tar.gz (+ .sig)
//     ("GreenReserve-Admin_..." for the admin app).
//
//   node scripts/release.mjs manifest --app dashboard|admin --version 1.2.3 --tag desktop-v1.2.3 --dir <dir>
//                                     [--repo owner/name] [--platforms windows|all (default all)]
//     Writes <dir>/latest-<app>.json, the update manifest the installed app reads from
//     https://github.com/<repo>/releases/latest/download/latest-<app>.json (src-tauri/tauri.<app>.conf.json).
//     The manifest itself is plain JSON, not signed. Each platform's "signature" is the content of the .sig file
//     written with that app's updater key (TAURI_SIGNING_PRIVATE_KEY_<APP>) over the update bundle; the app checks
//     the downloaded bundle against the public key in its own tauri.<app>.conf.json before installing anything.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APPS = {
  dashboard: { productName: 'GreenReserve', asset: 'GreenReserve' },
  admin: { productName: 'GreenReserve Admin', asset: 'GreenReserve-Admin' },
};
export const DEFAULT_REPO = 'camsanchez33/green-reserve';

const VERSION_RE = /^\d+\.\d+\.\d+$/;

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { out[a.slice(2)] = argv[i + 1]; i++; } else out._.push(a);
  }
  return out;
}

function appFor(name) {
  const app = APPS[name];
  if (!app) throw new Error(`--app must be one of ${Object.keys(APPS).join(', ')}`);
  return app;
}

function checkVersion(v) {
  if (!VERSION_RE.test(v ?? '')) throw new Error(`--version must look like 1.2.3 (got ${v})`);
  return v;
}

/** Every file under dir (recursively). */
function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** The renamed asset for one bundle file, or null if the file is not one we publish. */
export function assetName(appName, version, file) {
  const app = appFor(appName);
  const n = basename(file);
  const p = app.productName;
  const parent = basename(dirname(file));
  if (parent === 'nsis' && n === `${p}_${version}_x64-setup.exe`) return `${app.asset}_${version}_x64-setup.exe`;
  if (parent === 'nsis' && n === `${p}_${version}_x64-setup.exe.sig`) return `${app.asset}_${version}_x64-setup.exe.sig`;
  if (parent === 'dmg' && n === `${p}_${version}_universal.dmg`) return `${app.asset}_${version}_universal.dmg`;
  if (parent === 'macos' && n === `${p}.app.tar.gz`) return `${app.asset}_${version}_universal.app.tar.gz`;
  if (parent === 'macos' && n === `${p}.app.tar.gz.sig`) return `${app.asset}_${version}_universal.app.tar.gz.sig`;
  return null;
}

export function collect({ app, version, out, target }) {
  checkVersion(version);
  mkdirSync(out, { recursive: true });
  const copied = [];
  for (const f of walk(target).filter(f => f.split(/[\\/]/).includes('bundle'))) {
    const name = assetName(app, version, f);
    if (!name) continue;
    copyFileSync(f, join(out, name));
    copied.push(name);
  }
  if (!copied.length) throw new Error(`no ${app} ${version} bundles found under ${target}`);
  const installers = copied.filter(n => n.endsWith('.exe') || n.endsWith('.dmg'));
  const updates = copied.filter(n => n.endsWith('.exe') || n.endsWith('.app.tar.gz'));
  for (const u of updates) {
    if (!copied.includes(`${u}.sig`)) throw new Error(`${u} has no .sig: is TAURI_SIGNING_PRIVATE_KEY set?`);
  }
  if (!installers.length) throw new Error(`no ${app} installer found under ${target}`);
  return copied.sort();
}

/** Which platforms a release carries: "windows" (Windows first, Build 2026-12-05: Mac is held until it has been
 *  checked on a real Mac) or "all". */
export const PLATFORM_SETS = ['windows', 'all'];

export function manifest({ app, version, tag, files, readSig, repo = DEFAULT_REPO, notes, pubDate = new Date().toISOString(), platforms: set = 'all' }) {
  if (!PLATFORM_SETS.includes(set)) throw new Error(`--platforms must be one of ${PLATFORM_SETS.join(', ')}`);
  const a = appFor(app);
  checkVersion(version);
  if (!tag) throw new Error('--tag is required');
  const base = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/`;
  const entry = name => ({ signature: readSig(`${name}.sig`).trim(), url: base + encodeURIComponent(name) });
  const platforms = {};
  const exe = `${a.asset}_${version}_x64-setup.exe`;
  const mac = `${a.asset}_${version}_universal.app.tar.gz`;
  if (files.includes(exe)) {
    platforms['windows-x86_64'] = entry(exe);
    platforms['windows-x86_64-nsis'] = platforms['windows-x86_64'];
  }
  if (files.includes(mac)) {
    // One universal bundle serves both Apple silicon and Intel Macs.
    platforms['darwin-aarch64'] = entry(mac);
    platforms['darwin-x86_64'] = platforms['darwin-aarch64'];
    platforms['darwin-aarch64-app'] = platforms['darwin-aarch64'];
    platforms['darwin-x86_64-app'] = platforms['darwin-aarch64'];
  }
  // Never an empty manifest: Windows is always required, and with "all" the Mac bundle too (a build that went
  // missing must fail the release, not leave Macs without updates). A Windows-only release lists only the
  // Windows keys; an installed Mac app then sees no update for that version.
  const have = files.join(', ') || 'none';
  if (!platforms['windows-x86_64']) throw new Error(`the ${app} manifest needs the Windows update bundle (have: ${have})`);
  if (set === 'all' && !platforms['darwin-aarch64']) throw new Error(`the ${app} manifest needs the Mac update bundle too for --platforms all (have: ${have})`);
  if (set === 'windows') {
    for (const k of Object.keys(platforms)) if (k.startsWith('darwin-')) delete platforms[k];
  }
  return { version, notes: notes ?? `${a.productName} ${version}`, pub_date: pubDate, platforms };
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  const here = dirname(fileURLToPath(import.meta.url));
  if (cmd === 'collect') {
    const copied = collect({ app: args.app, version: args.version, out: args.out, target: args.target ?? join(here, '..', 'src-tauri', 'target') });
    console.log(copied.join('\n'));
  } else if (cmd === 'manifest') {
    const files = readdirSync(args.dir);
    const m = manifest({ app: args.app, version: args.version, tag: args.tag, files, repo: args.repo, platforms: args.platforms ?? 'all', readSig: n => readFileSync(join(args.dir, n), 'utf8') });
    const out = join(args.dir, `latest-${args.app}.json`);
    writeFileSync(out, JSON.stringify(m, null, 2) + '\n');
    console.log(`wrote ${out} (${Object.keys(m.platforms).join(', ')})`);
  } else {
    console.error('usage: node scripts/release.mjs collect|manifest --app dashboard|admin --version X.Y.Z ...');
    process.exit(2);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(); } catch (e) { console.error(e instanceof Error ? e.message : e); process.exit(1); }
}

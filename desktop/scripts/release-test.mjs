// Checks scripts/release.mjs and the two app configs. Run: node scripts/release-test.mjs (from desktop/).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetName, collect, manifest } from './release.mjs';

const here = dirname(fileURLToPath(import.meta.url));
let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`ok - ${name}`); };

t('asset names have no spaces and keep the version', () => {
  assert.equal(assetName('admin', '1.2.3', 'x/bundle/nsis/GreenReserve Admin_1.2.3_x64-setup.exe'), 'GreenReserve-Admin_1.2.3_x64-setup.exe');
  assert.equal(assetName('dashboard', '1.2.3', 'x/bundle/macos/GreenReserve.app.tar.gz.sig'), 'GreenReserve_1.2.3_universal.app.tar.gz.sig');
  assert.equal(assetName('admin', '1.2.3', 'x/bundle/dmg/GreenReserve Admin_1.2.3_universal.dmg'), 'GreenReserve-Admin_1.2.3_universal.dmg');
  // The other app's files and other versions are never picked up.
  assert.equal(assetName('dashboard', '1.2.3', 'x/bundle/nsis/GreenReserve Admin_1.2.3_x64-setup.exe'), null);
  assert.equal(assetName('dashboard', '1.2.3', 'x/bundle/nsis/GreenReserve_1.2.2_x64-setup.exe'), null);
  assert.throws(() => assetName('golfer', '1.2.3', 'x'));
});

t('collect copies one app and refuses unsigned update bundles', () => {
  const root = mkdtempSync(join(tmpdir(), 'gr-desktop-'));
  try {
    const nsis = join(root, 'target', 'release', 'bundle', 'nsis');
    mkdirSync(nsis, { recursive: true });
    writeFileSync(join(nsis, 'GreenReserve_1.0.0_x64-setup.exe'), 'exe');
    writeFileSync(join(nsis, 'GreenReserve Admin_1.0.0_x64-setup.exe'), 'exe');
    assert.throws(() => collect({ app: 'dashboard', version: '1.0.0', out: join(root, 'out'), target: join(root, 'target') }), /no \.sig/);
    writeFileSync(join(nsis, 'GreenReserve_1.0.0_x64-setup.exe.sig'), 'sig');
    assert.deepEqual(collect({ app: 'dashboard', version: '1.0.0', out: join(root, 'out'), target: join(root, 'target') }),
      ['GreenReserve_1.0.0_x64-setup.exe', 'GreenReserve_1.0.0_x64-setup.exe.sig']);
    assert.throws(() => collect({ app: 'admin', version: '1.0.0', out: join(root, 'out2'), target: join(root, 'nothing') }), /no admin/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

t('manifest points every platform at the tagged release', () => {
  const files = ['GreenReserve-Admin_1.0.0_x64-setup.exe', 'GreenReserve-Admin_1.0.0_x64-setup.exe.sig',
    'GreenReserve-Admin_1.0.0_universal.app.tar.gz', 'GreenReserve-Admin_1.0.0_universal.app.tar.gz.sig', 'GreenReserve-Admin_1.0.0_universal.dmg'];
  const m = manifest({ app: 'admin', version: '1.0.0', tag: 'desktop-v1.0.0', files, readSig: n => `SIG(${n})\n`, pubDate: '2026-12-05T00:00:00.000Z' });
  assert.equal(m.version, '1.0.0');
  assert.equal(m.platforms['windows-x86_64'].url, 'https://github.com/camsanchez33/green-reserve/releases/download/desktop-v1.0.0/GreenReserve-Admin_1.0.0_x64-setup.exe');
  assert.equal(m.platforms['windows-x86_64'].signature, 'SIG(GreenReserve-Admin_1.0.0_x64-setup.exe.sig)');
  assert.equal(m.platforms['darwin-x86_64'].url, m.platforms['darwin-aarch64'].url);
  assert.match(m.platforms['darwin-aarch64'].url, /GreenReserve-Admin_1\.0\.0_universal\.app\.tar\.gz$/);
  // --platforms all (the default): the Mac bundle may not go missing.
  assert.throws(() => manifest({ app: 'admin', version: '1.0.0', tag: 'desktop-v1.0.0', files: files.slice(0, 2), readSig: () => 'x' }), /Mac update bundle too/);
  assert.throws(() => manifest({ app: 'admin', version: '1.0.0', tag: 'desktop-v1.0.0', files, platforms: 'linux', readSig: () => 'x' }), /--platforms/);
  assert.throws(() => manifest({ app: 'admin', version: 'v1.0', tag: 'desktop-v1.0', files, readSig: () => 'x' }), /1\.2\.3/);
});

t('a Windows-only release lists only the Windows keys, and never nothing', () => {
  const win = ['GreenReserve_1.1.0_x64-setup.exe', 'GreenReserve_1.1.0_x64-setup.exe.sig'];
  const m = manifest({ app: 'dashboard', version: '1.1.0', tag: 'desktop-v1.1.0', files: win, platforms: 'windows', readSig: n => `SIG(${n})` });
  assert.deepEqual(Object.keys(m.platforms).sort(), ['windows-x86_64', 'windows-x86_64-nsis']);
  assert.equal(m.platforms['windows-x86_64'].url, 'https://github.com/camsanchez33/green-reserve/releases/download/desktop-v1.1.0/GreenReserve_1.1.0_x64-setup.exe');
  // Mac bundles present by accident are left out of a Windows-only manifest.
  const both = [...win, 'GreenReserve_1.1.0_universal.app.tar.gz', 'GreenReserve_1.1.0_universal.app.tar.gz.sig'];
  assert.ok(!Object.keys(manifest({ app: 'dashboard', version: '1.1.0', tag: 't', files: both, platforms: 'windows', readSig: () => 'x' }).platforms).some(k => k.startsWith('darwin')));
  // Empty, or Mac without Windows: refused.
  assert.throws(() => manifest({ app: 'dashboard', version: '1.1.0', tag: 't', files: [], platforms: 'windows', readSig: () => 'x' }), /Windows update bundle/);
  assert.throws(() => manifest({ app: 'dashboard', version: '1.1.0', tag: 't', files: both.slice(2), platforms: 'all', readSig: () => 'x' }), /Windows update bundle/);
});

t('the two configs are two apps with their own update feeds', () => {
  const read = f => JSON.parse(readFileSync(join(here, '..', 'src-tauri', f), 'utf8'));
  const base = read('tauri.conf.json');
  const dash = read('tauri.dashboard.conf.json');
  const admin = read('tauri.admin.conf.json');
  assert.equal(dash.identifier, 'app.greenreserve.dashboard');
  assert.equal(dash.productName, 'GreenReserve');
  assert.equal(admin.identifier, 'app.greenreserve.admin');
  assert.equal(admin.productName, 'GreenReserve Admin');
  assert.deepEqual(dash.plugins.updater.endpoints, ['https://github.com/camsanchez33/green-reserve/releases/latest/download/latest-dashboard.json']);
  assert.deepEqual(admin.plugins.updater.endpoints, ['https://github.com/camsanchez33/green-reserve/releases/latest/download/latest-admin.json']);
  // One updater key pair per app: a leaked admin key can't sign a dashboard update, or the other way round.
  assert.equal(base.plugins.updater.pubkey, undefined, 'no shared updater key in the base config');
  assert.ok(dash.plugins.updater.pubkey.length > 100 && admin.plugins.updater.pubkey.length > 100, 'each app has its public key');
  assert.notEqual(dash.plugins.updater.pubkey, admin.plugins.updater.pubkey, 'the two apps have different updater keys');
  assert.ok(!JSON.stringify([base, dash, admin]).includes('PRIVATE'), 'no private key in a config');
  assert.equal(base.bundle.createUpdaterArtifacts, true);
  assert.deepEqual(base.app.windows, [], 'the window is built in src-tauri/src/lib.rs, with its navigation rules');
  assert.deepEqual(base.app.security.capabilities, [], 'no page gets the app\'s IPC');
});

t('the window leaves drag and drop to the page', () => {
  // Without this Tauri's file-drop handler swallows HTML5 drag and drop on Windows (the tee sheet's group
  // move, the upload boxes). Checked in the source because the builder can't run without a display.
  const lib = readFileSync(join(here, '..', 'src-tauri', 'src', 'lib.rs'), 'utf8');
  const builder = lib.slice(lib.indexOf('WebviewWindowBuilder::new('), lib.indexOf('builder.build()'));
  assert.ok(builder.includes('.disable_drag_drop_handler()'), 'build_window calls disable_drag_drop_handler()');
});

t('the release version is checked as a whole string and written as JSON', () => {
  // grep matched per line, so a multi-line dispatch input could add its own outputs and build config (review).
  const wf = readFileSync(join(here, '..', '..', '.github', 'workflows', 'desktop.yml'), 'utf8');
  assert.ok(wf.includes('if ! [[ "$v" =~ ^[0-9]+\\.[0-9]+\\.[0-9]+$ ]]; then'), 'prepare checks the whole version');
  assert.ok(wf.includes('if ! [[ "$VERSION" =~ ^[0-9]+\\.[0-9]+\\.[0-9]+$ ]]; then'), 'the build job re-checks it');
  assert.ok(!/grep -Eq '\^\[0-9\]/.test(wf), 'no per-line grep check is left');
  assert.ok(/JSON\.stringify\(\{ version: process\.argv\[2\] \}\)/.test(wf), 'the config is written by JSON.stringify');
  assert.ok(!/printf '\{"version":"%s"\}/.test(wf), 'not by printf');
});

console.log(`${n} passed`);

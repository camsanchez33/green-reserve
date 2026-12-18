// #802: pair and install a device in one flow on the device itself. Pure: which install each browser gets
// (lib/device-setup), when the Windows download is offered (lib/desktop-download), Go live's "Your own phone has the
// app" and the admin's device lines (lib/setup-devices), and the flow's own rules read from its source (the PIN is
// shown once and never kept; once paired the screen only goes to the PIN pad). The routes: device-setup-db-test.ts.
// Run: npx tsx scripts/device-setup-test.ts
import { readFileSync } from 'fs';
import { installPath, isWindows, DEVICE_WORDS as W } from '../src/lib/device-setup';
import { windowsInstallerFrom, windowsInstallerUrl, forgetDesktopDownload } from '../src/lib/desktop-download';
import { ownerAppInstalled, deviceLines } from '../src/lib/setup-devices';
import { safariKind } from '../src/components/pwa/install-store';

let failed = 0;
const check = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');

const UA = {
  chromeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
};
const path = (ua: string, o: { standalone?: boolean; canPrompt?: boolean; touch?: number } = {}) => installPath({ standalone: !!o.standalone, canPrompt: !!o.canPrompt, safari: safariKind(ua, o.touch ?? 0) });

// ── Which install ──
check('already the installed app: no install screen', path(UA.iphone, { standalone: true }) === 'app' && path(UA.chromeWin, { standalone: true, canPrompt: true }) === 'app');
check('Chrome or Edge that offered its install: the browser\'s own dialog', path(UA.chromeWin, { canPrompt: true }) === 'prompt');
check('iPhone and iPad Safari (the iPad says Macintosh, with touch): Add to Home Screen', path(UA.iphone) === 'ios' && path(UA.ipad, { touch: 5 }) === 'ios');
check('Mac Safari: Add to Dock', path(UA.macSafari) === 'mac-safari');
check('a browser that can\'t install: says so', path(UA.firefox) === 'other');
check('Windows is told from the browser', isWindows(UA.chromeWin) && isWindows(UA.firefox) && !isWindows(UA.macSafari) && !isWindows(UA.iphone));
check('the Safari steps say to finish inside the installed app (it keeps its own sign-in)', W.iosSteps.join(' ').includes('Add to Home Screen') && W.macSteps.join(' ').includes('Add to Dock') && W.finishInApp('Snack bar 1').includes('pick Snack bar 1 again') && W.finishInApp(null).includes('own sign-in'));
check('the Windows app says to finish inside it too', W.windowsAfter('Snack bar 1').includes('Start menu') && W.windowsAfter('Snack bar 1').includes('own sign-in'));
check('the PIN words: shown once, shared by the counter', W.pinNote === 'Everyone at this counter uses it. It won’t be shown again.' && W.usePin('Snack bar 1') === 'Use Snack bar 1’s PIN.' && W.newPinLink === 'Show a new PIN' && W.openPad === 'Open the PIN pad' && W.inBrowser === 'Use it in the browser for now');

// ── The Windows download ──
const tag = 'desktop-v0.2.0';
const asset = (name: string, t = tag) => ({ name, browser_download_url: `https://github.com/camsanchez33/green-reserve/releases/download/${t}/${name}` });
const rel = (o: Record<string, unknown> = {}) => ({ draft: false, prerelease: false, tag_name: tag, assets: [asset('GreenReserve-Admin_0.2.0_x64-setup.exe'), asset('GreenReserve_0.2.0_x64-setup.exe'), asset('latest-dashboard.json')], ...o });
check('a published desktop release: the dashboard installer\'s own address (never the admin app\'s)', windowsInstallerFrom(rel()) === `https://github.com/camsanchez33/green-reserve/releases/download/${tag}/GreenReserve_0.2.0_x64-setup.exe`);
check('a draft or a pre-release: nothing', windowsInstallerFrom(rel({ draft: true })) === null && windowsInstallerFrom(rel({ prerelease: true })) === null && windowsInstallerFrom(rel({ draft: undefined })) === null);
check('a release that is not a desktop one, or has no installer: nothing', windowsInstallerFrom(rel({ tag_name: 'v1.0.0' })) === null && windowsInstallerFrom(rel({ assets: [asset('GreenReserve-Admin_0.2.0_x64-setup.exe')] })) === null && windowsInstallerFrom(null) === null);
check('an asset address anywhere but this repo\'s release: nothing', windowsInstallerFrom(rel({ assets: [{ name: 'GreenReserve_0.2.0_x64-setup.exe', browser_download_url: 'https://evil.example/GreenReserve_0.2.0_x64-setup.exe' }] })) === null);
check('an -all release counts', windowsInstallerFrom(rel({ tag_name: 'desktop-v0.2.0-all', assets: [asset('GreenReserve_0.2.0_x64-setup.exe', 'desktop-v0.2.0-all')] })) !== null);

(async () => {
  delete process.env.DESKTOP_DOWNLOAD_ON;
  forgetDesktopDownload();
  const realFetch = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = (async () => { asked++; return new Response(JSON.stringify(rel()), { status: 200 }); }) as typeof fetch;
  check('switched off (the default): no download offered and GitHub is never asked', (await windowsInstallerUrl()) === null && asked === 0);
  process.env.DESKTOP_DOWNLOAD_ON = '1';
  const first = await windowsInstallerUrl(1_000);
  const again = await windowsInstallerUrl(1_000 + 30 * 60 * 1000);
  check('switched on: the installer, asked once and kept for the hour', !!first && first === again && asked === 1);
  await windowsInstallerUrl(1_000 + 61 * 60 * 1000);
  check('…asked again after the hour', asked === 2);
  forgetDesktopDownload();
  globalThis.fetch = (async () => { throw new Error('down'); }) as typeof fetch;
  check('GitHub unreachable: no download (the browser install stays)', (await windowsInstallerUrl(5_000)) === null);
  globalThis.fetch = realFetch;
  delete process.env.DESKTOP_DOWNLOAD_ON;
  forgetDesktopDownload();

  // ── "Your own phone has the app", the admin's lines ──
  check('"Your own phone has the app": an owner\'s device that ran as the app, nobody else\'s', ownerAppInstalled({ operatorId: 'o1', operatorDevices: [{ operatorId: 'o1' }] }) && !ownerAppInstalled({ operatorId: 'o1', operatorDevices: [{ operatorId: null }, { operatorId: 'o2' }] }) && !ownerAppInstalled({ operatorId: null, operatorDevices: [{ operatorId: null }] }));
  const now = new Date('2026-12-18T12:00:00Z');
  const live = { createdAt: new Date('2026-12-17T12:00:00Z'), lastUsedAt: new Date('2026-12-18T11:00:00Z'), expiresAt: new Date('2027-03-01T00:00:00Z'), revokedAt: null };
  const lines = deviceLines({ counterDevices: [{ ...live, name: 'Snack iPad', counter: { name: 'Snack bar 1' }, installedAt: now }, { ...live, name: '', counter: { name: 'Pro shop' }, installedAt: null }, { ...live, name: 'Old', counter: { name: 'Pro shop' }, installedAt: null, lastUsedAt: new Date('2026-11-01T00:00:00Z') }], ownDevices: [{ name: '', browser: 'Safari on iPhone', installedAt: now }] }, now);
  check('admin\'s device lines: working counter devices and the owner\'s own, Installed or in the browser', JSON.stringify(lines) === JSON.stringify(['Snack iPad · Snack bar 1 counter · app installed', 'Pro shop · Pro shop counter · in the browser', 'Safari on iPhone · owner’s own · app installed']), lines);

  // ── The flow, from its source ──
  const flow = read('src/components/dashboard/setup/DeviceSetupFlow.tsx');
  const page = read('src/components/dashboard/setup/DevicesPage.tsx');
  const pair = read('src/app/api/counter/pair/route.ts');
  check('the PIN is never logged or kept: no console, storage or cookie write in the flow', !/console\.|localStorage|sessionStorage|document\.cookie/.test(flow));
  check('once paired the screen can\'t be closed back to the dashboard (no Close, no Escape), only the PIN pad', flow.includes("const locked = busy || stage.at === 'paired';") && flow.includes('{!locked && (') && flow.includes("window.location.assign('/dashboard/counter')"));
  check('…and nothing behind it is read again after pairing (every read would be a 401)', flow.includes("onPaired={answer => setStage({ at: 'paired', counter: stage.counter, answer })}") && page.includes('paused.current = !!open'));
  check('the browser\'s own install moves the flow on (appinstalled), and the browser is always an option', flow.includes("window.addEventListener('appinstalled', ok)") && flow.includes('{W.inBrowser}'));
  check('the Windows download is a slot shown only when the server offers one, on Windows', flow.includes('const showDownload = !!download && windows && path !== \'app\';'));
  check('the pair call asks for the PIN only from this flow, and records the install', flow.includes("installed, pin: fresh ? 'new' : 'shared' })") && pair.includes("body?.pin === 'shared' || body?.pin === 'new'"));
  check('the owner\'s list reads again by itself while open and in view', page.includes("document.visibilityState === 'visible'") && /const EVERY_MS = \d{4};/.test(page));
  check('look: Garamond headings only, no large radii, heavy weights or wide tracking', flow.includes('font-serif') && !/rounded-(xl|2xl|3xl)|font-black|tracking-widest|gradient/.test(flow + page));
  check('no typed device list is left on the page or the route', !/device_add|device_installed|Done on this device|Add device/.test(page + read('src/app/api/operator/setup/route.ts').replace(/^\/\/.*$/gm, '')));

  console.log(failed ? `device-setup: ${failed} FAILED` : 'device-setup: all passed');
  process.exit(failed ? 1 : 0);
})();

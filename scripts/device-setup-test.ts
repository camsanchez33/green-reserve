// #802: pair and install a device in one flow on the device itself. Pure: which install each browser gets
// (lib/device-setup), when the Windows download is offered (lib/desktop-download), Go live's "Your own phone has the
// app" and the admin's device lines (lib/setup-devices), and the flow's own rules read from its source (the PIN is
// shown once and never kept; once paired the screen only goes to the PIN pad). The routes: device-setup-db-test.ts.
// Run: npx tsx scripts/device-setup-test.ts
import { readFileSync } from 'fs';
import { installPath, isWindows, DEVICE_WORDS as W, flowHost, inertAround, type InertNode } from '../src/lib/device-setup';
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
check('opened from Team, Counters: finishing in the app names that place, not setup', W.finishInApp('Snack bar 1', 'team').includes('open Team, Counters in the app') && W.finishInApp('Snack bar 1', 'team').includes('Make this a counter tablet on Snack bar 1') && !W.finishInApp('Snack bar 1', 'team').includes('Set up your devices') && W.windowsAfter('Snack bar 1', 'team').includes('Team, Counters') && W.windowsAfter('Snack bar 1').includes('Set up your devices'));
check('Install app is named where it is: the left rail, or under More on a phone', W.promptDeclined(false).includes('foot of the left rail') && W.promptDeclined(true).includes('under More') && !W.promptDeclined(true).includes('left rail') && W.promptLater(true).includes('under More') && W.promptLater(false).includes('left rail'));
check('the Windows card is not titled like its button', (W.windowsCard as string) !== W.windowsTitle);
check('the Windows app says to finish inside it too', W.windowsAfter('Snack bar 1').includes('Start menu') && W.windowsAfter('Snack bar 1').includes('own sign-in'));
check('the PIN words: shown once, shared by the counter', W.pinNote === 'Everyone at this counter uses it. It won’t be shown again.' && W.usePin('Snack bar 1') === 'Use Snack bar 1’s PIN' && W.newPinLink === 'Show a new PIN' && W.openPad === 'Open the PIN pad' && W.inBrowser === 'Use it in the browser for now');

// ── Where the full screen sits, and what it makes inert (stand-in nodes for the page) ──
{
  type N = InertNode & { name: string; attrs: Set<string>; kids: N[] };
  const node = (name: string, kids: N[] = [], inert = false): N => {
    const n: N = {
      name, attrs: new Set(inert ? ['inert'] : []), kids, parentElement: null, children: kids,
      hasAttribute: a => n.attrs.has(a), setAttribute: a => { n.attrs.add(a); }, removeAttribute: a => { n.attrs.delete(a); },
    };
    kids.forEach(k => { k.parentElement = n; });
    return n;
  };
  // body > [splash, staffLook > [opLook > [shell, flow]], pwa], toastAlreadyInert
  const shell = node('shell'), flowEl = node('flow'), opLook = node('opLook', [shell, flowEl]);
  const splash = node('splash'), pwa = node('pwa'), staffLook = node('staffLook', [splash, opLook, pwa]);
  const nextRoot = node('nextPortal'), already = node('alreadyInert', [], true);
  const body = node('body', [staffLook, nextRoot, already]);
  const doc = (withLook: boolean) => ({ querySelector: (sel: string) => (withLook && sel === '.op-look' ? opLook : null), body });
  check('the flow sits inside the look wrapper (.op-look, the charcoal tokens), never straight on the body when there is one', flowHost(doc(true)) === opLook);
  check('…and on the body only on a page with no look wrapper', flowHost(doc(false)) === body);
  const undo = inertAround(flowEl, body);
  const inert = (n: N) => n.attrs.has('inert');
  check('open: the look wrapper\'s other children are inert (the setup frame and its Back)', inert(shell) && !inert(flowEl) && !inert(opLook));
  check('open: the body\'s other children are inert too, and everything in between (Tab never escapes)', inert(nextRoot) && inert(splash) && inert(pwa) && !inert(staffLook));
  undo();
  check('closed: all of it is given back, and what was inert before stays inert', !inert(shell) && !inert(nextRoot) && !inert(splash) && !inert(pwa) && inert(already));
}

// ── The Windows download ──
const tag = 'desktop-v0.2.0';
const asset = (name: string, t = tag) => ({ name, browser_download_url: `https://github.com/camsanchez33/green-reserve/releases/download/${t}/${name}` });
const rel = (o: Record<string, unknown> = {}) => ({ draft: false, prerelease: false, tag_name: tag, assets: [asset('GreenReserve-Admin_0.2.0_x64-setup.exe'), asset('GreenReserve_0.2.0_x64-setup.exe'), asset('latest-dashboard.json')], ...o });
check('a published desktop release: the dashboard installer\'s own address (never the admin app\'s)', windowsInstallerFrom(rel(), tag) === `https://github.com/camsanchez33/green-reserve/releases/download/${tag}/GreenReserve_0.2.0_x64-setup.exe`);
check('a draft or a pre-release: nothing', windowsInstallerFrom(rel({ draft: true }), tag) === null && windowsInstallerFrom(rel({ prerelease: true }), tag) === null && windowsInstallerFrom(rel({ draft: undefined }), tag) === null);
check('a release that is not a desktop one, or has no installer: nothing', windowsInstallerFrom(rel({ tag_name: 'v1.0.0' }), 'v1.0.0') === null && windowsInstallerFrom(rel({ assets: [asset('GreenReserve-Admin_0.2.0_x64-setup.exe')] }), tag) === null && windowsInstallerFrom(null, tag) === null);
check('an asset address anywhere but this repo\'s release: nothing', windowsInstallerFrom(rel({ assets: [{ name: 'GreenReserve_0.2.0_x64-setup.exe', browser_download_url: 'https://evil.example/GreenReserve_0.2.0_x64-setup.exe' }] }), tag) === null);
check('an -all release counts when it is the pinned one', windowsInstallerFrom(rel({ tag_name: 'desktop-v0.2.0-all', assets: [asset('GreenReserve_0.2.0_x64-setup.exe', 'desktop-v0.2.0-all')] }), 'desktop-v0.2.0-all') !== null);
check('pinned: a newer published release nobody checked is never offered, nor an empty pin', windowsInstallerFrom(rel({ tag_name: 'desktop-v0.3.0', assets: [asset('GreenReserve_0.3.0_x64-setup.exe', 'desktop-v0.3.0')] }), tag) === null && windowsInstallerFrom(rel(), '') === null);

(async () => {
  delete process.env.DESKTOP_DOWNLOAD_ON;
  delete process.env.DESKTOP_DOWNLOAD_TAG;
  forgetDesktopDownload();
  const realFetch = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = (async () => { asked++; return new Response(JSON.stringify(rel()), { status: 200 }); }) as typeof fetch;
  check('switched off (the default): no download offered and GitHub is never asked', (await windowsInstallerUrl()) === null && asked === 0);
  process.env.DESKTOP_DOWNLOAD_ON = '1';
  check('switched on with no tag pinned: still nothing, GitHub never asked', (await windowsInstallerUrl()) === null && asked === 0);
  process.env.DESKTOP_DOWNLOAD_TAG = tag;
  const first = await windowsInstallerUrl(1_000);
  const again = await windowsInstallerUrl(1_000 + 30 * 60 * 1000);
  check('switched on: the installer, asked once and kept for the hour', !!first && first === again && asked === 1);
  await windowsInstallerUrl(1_000 + 61 * 60 * 1000);
  check('…asked again after the hour', asked === 2);
  process.env.DESKTOP_DOWNLOAD_TAG = 'desktop-v0.1.0';
  check('…a different pinned tag: the kept answer is not reused, and the latest release is not it, so nothing', (await windowsInstallerUrl(1_000 + 62 * 60 * 1000)) === null && asked === 3);
  process.env.DESKTOP_DOWNLOAD_TAG = tag;
  forgetDesktopDownload();
  globalThis.fetch = (async () => { throw new Error('down'); }) as typeof fetch;
  check('GitHub unreachable: no download (the browser install stays)', (await windowsInstallerUrl(5_000)) === null);
  globalThis.fetch = realFetch;
  delete process.env.DESKTOP_DOWNLOAD_ON;
  delete process.env.DESKTOP_DOWNLOAD_TAG;
  forgetDesktopDownload();
  const dl = read('src/app/download/windows/route.ts');
  check('the page links GreenReserve\'s own /download/windows, which redirects to the pinned installer or 404s', dl.includes('NextResponse.redirect(url') && dl.includes('status: 404') && read('src/app/api/operator/devices/setup/route.ts').includes('windowsDownload ? WINDOWS_DOWNLOAD_PATH : null'));

  // ── "Your own phone has the app", the admin's lines ──
  check('"Your own phone has the app": an owner\'s PHONE that ran as the app, nobody else\'s', ownerAppInstalled({ operatorId: 'o1', operatorDevices: [{ operatorId: 'o1', browser: 'Safari on iPhone' }] }) && ownerAppInstalled({ operatorId: 'o1', operatorDevices: [{ operatorId: 'o1', browser: 'iPhone' }] }) && ownerAppInstalled({ operatorId: 'o1', operatorDevices: [{ operatorId: 'o1', browser: 'Chrome on Android' }] })
    && !ownerAppInstalled({ operatorId: 'o1', operatorDevices: [{ operatorId: null, browser: 'Safari on iPhone' }, { operatorId: 'o2', browser: 'Safari on iPhone' }] }) && !ownerAppInstalled({ operatorId: null, operatorDevices: [{ operatorId: null, browser: 'iPhone' }] }));
  check('…a computer or an iPad that ran as the app is not a phone', !['Chrome on Windows', 'Safari on Mac', 'Safari on iPad', 'Chrome on Chromebook', 'Edge on Windows', ''].some(b => ownerAppInstalled({ operatorId: 'o1', operatorDevices: [{ operatorId: 'o1', browser: b }] })));
  const now = new Date('2026-12-18T12:00:00Z');
  const live = { createdAt: new Date('2026-12-17T12:00:00Z'), lastUsedAt: new Date('2026-12-18T11:00:00Z'), expiresAt: new Date('2027-03-01T00:00:00Z'), revokedAt: null };
  const lines = deviceLines({ counterDevices: [{ ...live, name: 'Snack iPad', counter: { name: 'Snack bar 1' }, installedAt: now }, { ...live, name: '', counter: { name: 'Pro shop' }, installedAt: null }, { ...live, name: 'Old', counter: { name: 'Pro shop' }, installedAt: null, lastUsedAt: new Date('2026-11-01T00:00:00Z') }], ownDevices: [{ name: '', browser: 'Safari on iPhone', installedAt: now }] }, now);
  check('admin\'s device lines: working counter devices and the owner\'s own, Installed or in the browser', JSON.stringify(lines) === JSON.stringify(['Snack iPad · Snack bar 1 counter · app installed', 'Pro shop · Pro shop counter · in the browser', 'Safari on iPhone · owner’s own · app installed']), lines);

  // ── The flow, from its source ──
  const flow = read('src/components/dashboard/setup/DeviceSetupFlow.tsx');
  const page = read('src/components/dashboard/setup/DevicesPage.tsx');
  const pair = read('src/app/api/counter/pair/route.ts');
  check('the PIN is never logged or kept: no console, storage or cookie write in the flow', !/console\.|localStorage|sessionStorage|document\.cookie/.test(flow));
  check('once paired the screen can\'t be closed back to the dashboard (no Close, no Escape), only the PIN pad', flow.includes("const locked = busy || stage.at === 'paired';") && flow.includes("{!locked && stage.at !== 'own-done' && (") && flow.includes("window.location.assign('/dashboard/counter')"));
  check('…and nothing behind it is read again after pairing (every read would be a 401)', flow.includes("onPaired={(answer, asked) => setStage({ at: 'paired', counter: stage.counter, answer, asked })}") && page.includes('paused.current = !!open'));
  const idle = read('src/components/dashboard/TabletIdle.tsx');
  const side = read('src/components/OperatorSidebar.tsx');
  check('…and nothing else takes the browser to the PIN pad meanwhile: held from the pair request, let go only if refused', flow.includes('holdPad(true);') && flow.includes('if (!r.ok) { holdPad(false);') && idle.includes('if (gone || padHeld()) return;') && idle.includes("!gone && !padHeld() && Date.now() - last >= idleMs") && idle.includes("document.visibilityState === 'hidden' || padHeld()") && /export function leaveForPad[^}]*if \(padHeld\(\)\) return;/.test(side) && /export async function lockCounter[^}]*if \(padHeld\(\)\) return;/.test(side));
  check('a full-screen surface: the shared scroll lock, focus in and back out', flow.includes('useScrollLock(box, !!host, false);') && flow.includes('before?.focus?.(); };') && flow.includes('role="dialog" aria-modal="true" aria-labelledby={headId}'));
  check('…opaque, not the floating glass dialog (h-full, like the till)', flow.includes('className="h-full fixed inset-0 z-50 bg-page'));
  check('…and the page behind is inert while it is open (Tab and Enter never leave it; the once-only PIN is never lost)', flow.includes('createPortal(') && flow.includes('setHost(flowHost<HTMLElement>(document))') && flow.includes('const undo = inertAround(box.current, document.body);') && flow.includes('return () => { undo(); before?.focus?.(); };') && !flow.includes('setHost(document.body)'));
  check('each step starts at its heading unless one of its own controls has the focus (never the bare screen)', flow.includes('if (at && at !== b && b.contains(at)) return;') && flow.includes("((b.querySelector('h1') as HTMLElement | null) ?? b).focus();"));
  check('the first read of the device list makes the counters from setup\'s answers, and the frame reads again', page.includes("'/api/operator/devices/setup' + (read.current ? '' : '?first=1')") && page.includes('if ((r.data.madeFromSetup ?? 0) > 0)') && read('src/app/api/operator/devices/setup/route.ts').includes("searchParams.get('first') === '1' ? await countersFromSetupOnce(session.courseId) : 0"));
  check('the PIN is read out digit by digit once, and "Open the PIN pad" takes the focus', flow.includes('<span aria-hidden="true">{answer.pin}</span><span className="sr-only">') && flow.includes('pad.current?.focus()'));
  check('a PIN that didn\'t come through still says the counter is set up, above the alert', /head\(W\.pairedNoShared\(name\)\)\}\s*<p role="alert"/.test(flow));
  check('the Windows download opens in a new tab, so a 404 never replaces the flow', flow.includes('target="_blank" rel="noopener"'));
  check('44px targets on the flow\'s text buttons and choices', flow.includes("const TAP = LINK + ' min-h-[44px] px-1';") && !/className=\{LINK\}/.test(flow) && (flow.match(/min-h-\[44px\] text-\[14px\]/g) || []).length === 2);
  check('until the list is read the pick card holds the counters\' place (Loading, or the error and Try again)', page.includes('Loading your counters…') && /\{!list && \(error \? \(/.test(page));
  check('opened from Team, Counters, the flow says so', read('src/components/dashboard/team/CountersCard.tsx').includes('from="team" onClose='));
  check('a counter with no shared PIN: "Give it a shared PIN" preselected, or none (staff use their own); only the first asks for one', flow.includes('const [shared, setShared] = useState(true);') && flow.includes("counter.hasPin ? (fresh ? 'new' : 'shared') : shared ? 'shared' : null") && flow.includes('...(pin ? { pin } : {})') && W.noShared === 'No shared PIN, staff use their own' && W.giveShared === 'Give it a shared PIN');
  check('Chrome\'s screen stays Chrome\'s after its dialog was shown (never "open it in Chrome"), with what happened', flow.includes("canPrompt: state === 'prompt' || prompted") && flow.includes('W.promptDeclined') && W.promptDeclined(false).startsWith('Not installed.'));
  check('inside the Windows desktop app the site counts as installed (the app marks its pages)', read('src/components/pwa/install-store.ts').includes('__GR_DESKTOP__ === true') && read('desktop/src-tauri/src/lib.rs').includes("Object.defineProperty(window,'__GR_DESKTOP__'"));
  check('the browser\'s own install moves the flow on (appinstalled), and the browser is always an option', flow.includes("window.addEventListener('appinstalled', ok)") && flow.includes('{W.inBrowser}'));
  check('the Windows download is a slot shown only when the server offers one, on Windows', flow.includes('const showDownload = !!download && windows && path !== \'app\';'));
  check('the pair call asks for the PIN only from this flow, and records the install', flow.includes("installed, ...(pin ? { pin } : {}) })") && pair.includes("body?.pin === 'shared' || body?.pin === 'new'"));
  check('the owner\'s list reads again by itself while open and in view', page.includes("document.visibilityState === 'visible'") && /const EVERY_MS = \d{4};/.test(page));
  check('look: Garamond headings only, no large radii, heavy weights or wide tracking', flow.includes('font-serif') && !/rounded-(xl|2xl|3xl)|font-black|tracking-widest|gradient/.test(flow + page));
  check('no typed device list is left on the page or the route', !/device_add|device_installed|Done on this device|Add device/.test(page + read('src/app/api/operator/setup/route.ts').replace(/^\/\/.*$/gm, '')));

  console.log(failed ? `device-setup: ${failed} FAILED` : 'device-setup: all passed');
  process.exit(failed ? 1 : 0);
})();

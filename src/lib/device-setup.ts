// #802 (Beast 2026-12-18): "the install should be explained before they go into the live site and it should be a real
// download that actually takes place". Setting up a device happens on the device itself, in one flow
// (components/dashboard/setup/DeviceSetupFlow): What is this device? → install, explained → pair and its PIN.
// Pure and client-safe: which install this browser gets, and the flow's words (DENSE: the words live here).
//
// Which install (installPath):
//   app        already running as the installed app (the browser's, or the Windows desktop app, which marks its pages
//              window.__GR_DESKTOP__, docs/DESKTOP.md): no install screen, straight on.
//   prompt     Chrome or Edge (Windows, Android, ChromeOS) offered its install: the button replays the browser's own
//              dialog (components/pwa/install-store), and the browser's appinstalled moves the flow on. The installed
//              app shares the browser's sign-in, so pairing can go on here.
//   ios        iPhone or iPad Safari: Share, then Add to Home Screen. A Home Screen app keeps its OWN cookies, so the
//              device is set up inside the app (open it, sign in, pick the counter again), never before.
//   mac-safari Mac Safari: File, then Add to Dock; the Dock app keeps its own cookies too, so the same.
//   other      a browser that can't install (Firefox), or Chrome before it offers it: say so; the browser works.
// On a Windows computer the signed desktop app is offered as a download when the server says one is published
// (lib/desktop-download; hidden until then). It keeps its own cookies too, so the computer finishes inside it.
// Every path keeps "Use it in the browser for now", which pairs without installing.

export type InstallPath = 'app' | 'prompt' | 'ios' | 'mac-safari' | 'other';

export const isWindows = (ua: string) => /Windows NT/.test(ua);

/** `safari`: components/pwa/install-store safariKind for this browser. */
export function installPath(b: { standalone: boolean; canPrompt: boolean; safari: 'ios' | 'mac-safari' | null }): InstallPath {
  if (b.standalone) return 'app';
  if (b.canPrompt) return 'prompt';
  return b.safari ?? 'other';
}

const PLACE = { setup: 'Set up your devices', team: 'Team, Counters' } as const;

/** The flow's words. `c` is the counter's name. */
export const DEVICE_WORDS = {
  pickTitle: 'What is this device?',
  pickNote: 'Do this on the device itself. Pick the counter it sits at, or say it is your own.',
  own: 'My own computer or phone',
  ownNote: 'Stays signed in as you.',
  counterNote: (hasPin: boolean) => (hasPin ? 'A counter tablet. Has its PIN.' : 'A counter tablet. No shared PIN yet.'),
  installTitle: 'Install GreenReserve',
  installNote: 'It opens in its own window, like any app, and stays signed in.',
  installButton: 'Install app',
  promptNote: 'Your browser asks to install it. Press Install.',
  promptWaiting: 'Installing. One moment.',
  // `phone`: a phone-width screen, where Install app sits under More instead of at the foot of the left rail.
  promptDeclined: (phone: boolean) => `Not installed. You can install it later from Install app, ${phone ? 'under More' : 'at the foot of the left rail'}, or use it in the browser for now.`,
  promptLater: (phone: boolean) => `Your browser will offer the install again later, from Install app ${phone ? 'under More' : 'at the foot of the left rail'}.`,
  iosSteps: ['Tap Share, at the foot of Safari (on an iPad, at the top).', 'Tap Add to Home Screen, then Add.', 'Open GreenReserve from your Home Screen and sign in there.'],
  macSteps: ['In the menu bar choose File, then Add to Dock.', 'Press Add.', 'Open GreenReserve from your Dock and sign in there.'],
  // `from`: where the flow was opened (setup's Set up your devices, or Team, Counters), so the words name that place.
  finishInApp: (c: string | null, from: 'setup' | 'team' = 'setup') => (c ? `Then open ${PLACE[from]} in the app and ${from === 'team' ? `press Make this a counter tablet on ${c}` : `pick ${c}`} again. The app keeps its own sign-in, so this device is set up there.` : `Then open ${PLACE[from]} in the app. The app keeps its own sign-in, so it is recorded there.`),
  other: 'This browser isn’t offering to install GreenReserve. To install it, open greenreserve.app/dashboard in Chrome or Edge. Already installed? Carry on here: the app shows as Installed the first time it opens.',
  windowsTitle: 'Download for Windows',
  windowsCard: 'The Windows app',
  windowsNote: 'The GreenReserve app for Windows. It goes into your Downloads.',
  windowsAfter: (c: string | null, from: 'setup' | 'team' = 'setup') => `Open the installer from your Downloads, then open GreenReserve from the Start menu and sign in there. ${c ? `Open ${PLACE[from]} in the app and ${from === 'team' ? `press Make this a counter tablet on ${c}` : `pick ${c}`} again.` : `Open ${PLACE[from]} in the app.`} The app keeps its own sign-in, so this computer is set up there.`,
  orBrowser: 'Or install it from this browser',
  inBrowser: 'Use it in the browser for now',
  pairTitle: (c: string) => `Make this device ${c}`,
  // #793 (Beast 2026-12-18): he paired his own computer by mistake and was locked out; say which device this is.
  pairNote: (c: string) => `The device you are using right now becomes ${c}. Do this on that counter’s tablet or computer itself, not your own device. You’ll be signed out here, and it opens to the PIN pad. It works for 90 days, or until it goes 14 days unused.`,
  nameLabel: 'Device name',
  keepPin: (c: string) => `${c} already has a PIN. Everyone at it uses that one.`,
  newPinLink: 'Show a new PIN',
  newPinChosen: 'A new PIN shows next. The old one stops working.',
  keepPinLink: 'Keep the PIN it has',
  sharedQuestion: (c: string) => `${c} has no shared PIN yet.`,
  giveShared: 'Give it a shared PIN',
  giveSharedNote: (c: string) => `Everyone at ${c} uses one PIN. It shows next, once.`,
  noShared: 'No shared PIN, staff use their own',
  noSharedNote: 'Each person opens it with their own PIN, given on Team, Counters.',
  pairedNoShared: (c: string) => `${c} is set up`,
  pinNotMade: 'Paired, but the PIN didn’t come through. Give this counter a PIN from Team, Counters on your own device.',
  pairButton: 'Pair this device',
  pinTitle: (c: string) => `${c}’s PIN`,
  pinNote: 'Everyone at this counter uses it. It won’t be shown again.',
  usePin: (c: string) => `Use ${c}’s PIN`,
  usePinNote: 'The same PIN as before. Everyone at this counter uses it.',
  openPad: 'Open the PIN pad',
  ownDone: 'This device is set up',
  ownDoneApp: 'It runs as the app. It shows on your list as Installed.',
  ownDoneBrowser: 'It shows on your list as In browser. Install it any time from this step.',
  close: 'Close',
} as const;

// ── The full screen's place on the page (pure, so the test can drive it with stand-in nodes) ──

/** Where the flow is portalled: inside the dashboard's look wrapper (`.op-look`, which carries data-theme="dark"; outside
 *  it the screen would draw in the retired light palette), as CheckoutScreen and schedule's dialogs are; the body only
 *  when a page has no look wrapper. */
export function flowHost<E>(doc: { querySelector(selector: string): E | null; body: E }): E {
  return doc.querySelector('.op-look') ?? doc.body;
}

/** The parts of an element `inertAround` uses. */
export type InertNode = {
  parentElement: InertNode | null;
  children: ArrayLike<InertNode>;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
};

/** Makes everything on the page except `keep` inert: its siblings, its parent's siblings, and so on up to and including
 *  the body's other children, so Tab, a click or Enter can never leave it. Leaves alone anything already inert, and
 *  returns the undo, which takes off only what it put on. */
export function inertAround(keep: InertNode, body: InertNode): () => void {
  const made: InertNode[] = [];
  for (let el: InertNode = keep; el !== body && el.parentElement; el = el.parentElement) {
    for (const sib of Array.from(el.parentElement.children)) {
      if (sib === el || sib.hasAttribute('inert')) continue;
      sib.setAttribute('inert', '');
      made.push(sib);
    }
  }
  return () => { made.forEach(n => n.removeAttribute('inert')); };
}

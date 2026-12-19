# Desktop apps (Windows and Mac)

Cam 2026-12-04: "I don't want just a website wrapped... it should actually go into Downloads." Two real installable
apps, built with Tauri 2 from one codebase in `desktop/`:

| App | Bundle identifier | Opens | Windows installer | Mac |
|-----|-------------------|-------|-------------------|-----|
| GreenReserve | `app.greenreserve.dashboard` | https://greenreserve.app/dashboard | `GreenReserve_<v>_x64-setup.exe` | `GreenReserve_<v>_universal.dmg` |
| GreenReserve Admin | `app.greenreserve.admin` | https://greenreserve.app/admin | `GreenReserve-Admin_<v>_x64-setup.exe` | `GreenReserve-Admin_<v>_universal.dmg` |

The window shows the live site, so every website change reaches the apps at once; only the app itself (window
rules, icon, updater) needs a release. `desktop/` has its own `package.json`; the website's `npm ci`, `tsc`, ESLint
and the Vercel build ignore it (`tsconfig.json` and `eslint.config.mjs` exclude it, `.vercelignore` lists it).
Installing stays a step in onboarding's Devices step; there is no download page. DEVICE-SETUP-802 (Beast 2026-12-18):
that step's install screen offers the dashboard app as "Download for Windows" on a Windows computer, through
GreenReserve's own `/download/windows` (it redirects to the release asset), only when all of these hold (server env,
both off by default; `src/lib/desktop-download.ts`):

| Env | Value |
|-----|-------|
| `DESKTOP_DOWNLOAD_ON` | `1` |
| `DESKTOP_DOWNLOAD_TAG` | the release whose installer you checked is signed, e.g. `desktop-v0.2.0` |

and the repo's latest **published** release has exactly that tag and `GreenReserve_<v>_x64-setup.exe`. Publishing a
newer release hides the download until `DESKTOP_DOWNLOAD_TAG` is moved to it. The app keeps its own cookies, so a
computer that installs it is set up (paired, or recorded as the owner's own) inside the app: the screen says so.
From the next desktop release the dashboard app marks the site's pages `window.__GR_DESKTOP__` (`init_script` in
`src-tauri/src/lib.rs`), so the site counts it as the installed app: setup skips the install screen and the device reads
Installed. Apps from `desktop-v0.1.0` don't set it, so a device set up inside one reads "In browser" until updated.

**Windows first** (Build 2026-12-05). Releases build the Windows installers only; the Mac app is held until it has
been checked on a real Mac (the list under "Not yet checked on a real device" below). The Mac build stays wired:
a release that includes it is cut with a tag ending in `-all` or with platforms "all" (see "Cutting a release").
A Windows-only release's update manifests list only the Windows platforms, so nothing changes for a Mac.

## How each app behaves

- **Launch.** The window opens charcoal #1D1E1D with the cream stacked lockup (the app's own bundled page,
  `desktop/web/`), then hands over to the site's opening splash (OPEN-SMOOTH), so it is one picture. The lockup is
  copied from `public/brand/lockup-stacked-cream.svg` at build time; the icon is `public/brand/mark-1024.png`
  (BRAND-2: the cream golfer on forest), regenerated with `npm run icons` in `desktop/`. Both apps share the icon;
  the name tells them apart.
- **Offline.** If the site can't be reached at launch: "You're offline. GreenReserve will reconnect." with a Retry
  button. It also retries by itself every 10 seconds and the moment the computer is back online. A page that fails
  later, once the site is open, gets the site's own offline page (`public/gr-offline.html`, from the service worker).
- **What stays in the window** (`desktop/src-tauri/src/rules.rs`, unit-tested):
  - Dashboard app: `/dashboard*`, `/setup` (the setup link), and the golfer pages the dashboard links to with the
    booking flow after them (`/courses`, `/book`, `/b`, `/g`, `/manage`, `/pay`, `/receipt`, `/checkin`, `/events`,
    `/membership`, `/statement`, `/preview`).
  - Admin app: `/admin*` and `/cam*` (which redirects to `/admin/cam`).
  - Both: `/api/*` (sign-out, redirects, the Stripe callback).
  - Dashboard only: `connect.stripe.com` (https, no port) for Connect onboarding (see below). No other Stripe page.
  - A link to one of the app's own pages with `target="_blank"` (the dashboard's "Your booking page") opens a second
    app window with the same sign-in. So does `window.open('')` that the page fills in a moment later (onboarding's
    "See it on your page", the receipt print, the admin's call cards), but only when the page asking is one of this
    app's own greenreserve.app pages: the page gets a real window back, and that window follows the same rules from
    its first real page on (if that page belongs in the browser, it goes there and the blank window closes). A page
    window in which no allowed page of this app has started loading within 5 seconds is closed, whatever its address
    reads (this also covers a blank tab and one the site tries to close itself).
- **Where the rules are applied.** On Windows the webview reports only the window's own page, so every page is
  checked before it loads. On a Mac the same hook also reports every frame inside a page and can't say which is
  which; the card fields (js.stripe.com), Stripe's helper frame and the card issuer's 3-D Secure page (any bank's
  address, inside Stripe's frame) must load, so there web addresses pass the hook and the window's own page is checked
  as it starts loading: a page that belongs in the browser goes there and the window goes back to the page it was
  on. By the time the window reports that page it may already have loaded and run script, so going back is not
  trusted on its own: only an allowed page finishing ends it, and if the outside page loads again meanwhile, or no
  allowed page has finished 3 seconds later (whatever the window's address reads, or if it can't be read), the
  window is closed and the main window reopens at the launch page; if a window can't be closed or the main one
  can't be reopened, the app quits. `blob:` pages count only from the site's own origin, `about:` only as
  `about:blank`, and neither is ever a page a window returns to. Browser hand-offs are limited per window (one per
  1.5 seconds, the same address once per 3 seconds), so a page can't open a stream of browser tabs. The logic is
  `desktop/src-tauri/src/guard.rs`, unit-tested sequence by sequence. (Linux, used only for local checks, behaves
  like the Mac.)
- **What opens in the browser:** everything else: the homepage and marketing pages, `/privacy`, `/terms`,
  `/operator-agreement`, the other app's pages (a dashboard link from the admin opens in the browser), every external
  site, `mailto:` (the mail app) and `tel:`/`sms:`. `file:`, `javascript:` and other schemes are dropped.
- **Stripe Connect onboarding stays in the app.** Get paid / Connect Stripe sends the window itself to
  connect.stripe.com (`window.location.href`), and Stripe returns to
  `/api/operator/stripe/callback?accountId=...&from=...`, which needs the dashboard's sign-in cookie
  (`resolveDashboardSession()`); in the system browser that cookie isn't there and the owner would land on
  `/dashboard/login` with the account never marked active. So `connect.stripe.com` is allowed as the dashboard
  window's page, the callback sets `stripeAccountActive` and redirects to Money, onboarding or the setup frame
  (`src/lib/stripe-return.ts`), all inside the app. If Stripe ever moves a step of onboarding to another address, that
  step opens in the browser and the return lands on the sign-in page there: widen `is_connect_onboarding` in
  `rules.rs` to the new host (exact host, https, no port). Card fields and 3-D Secure are frames, not the window's
  page, and are not affected by this list.
- **The Stripe Express dashboard opens in the browser.** Money's "Stripe" button calls
  `/api/operator/stripe/dashboard-link` and opens the one-time login link with `window.open`; the app sends new
  windows off-site to the browser, and that link works in any browser. The admin's "Open in Stripe" links do the
  same.
- **Sign-in survives restarts.** Each app keeps its own cookies and storage (Windows: WebView2 data under
  `%LOCALAPPDATA%\app.greenreserve.<app>`; Mac: the app's own WebKit store), so the dashboard's 7-day sliding
  session and the admin's sessions persist like a browser's, and the two apps never share a sign-in with each other
  or with the browser.
- **Window.** 1280x820 at first, at least 960x640; size, position and maximised state are remembered. One copy per
  app: opening it again brings the open window forward (the main one, or any open window if it was closed). No
  developer tools in a release build. File exports go to Downloads (`report (1).csv` rather than overwriting). Drag
  and drop belongs to the page (Tauri's own file-drop handler is off), so the tee sheet's group move and the upload
  boxes work as in a browser.
- **Not yet checked on a real device** (check on the first Windows build, and on a real Mac before any Mac
  release, before installers go to courses):
  - Windows drag and drop: moving a group on the tee sheet, and dropping files onto the upload boxes.
  - The three blank-window callers on Windows: onboarding's "See it on your page", the receipt print and the
    admin's call cards.
  - The full Stripe Connect onboarding round trip from the dashboard app: Get paid, every Stripe step, back to Money
    / onboarding / setup with the account active. Only connect.stripe.com may be the window's page; any other
    top-level hop Stripe makes opens in the browser, and the return then lands outside the app (widen
    `is_connect_onboarding` in `rules.rs` if it does).
  - Printing on a Mac: pages that print (`window.print()`, the receipt print) are untested in WKWebView.
  - The blank-window path on Windows and Mac: onboarding's "See it on your page", the receipt print and the admin's
    call cards open `window.open('')` and fill it in; check each opens its page in an app window (or the browser,
    for an outside page) and that no empty window is left.
  - The Mac bounce: a link to a page outside the app opens in the browser and the window stays where it was.
  - 3-D Secure on a Mac with a card whose issuer runs its own challenge page (not Stripe's test page): the
    challenge must show inside the card form and the payment complete.

### The owner (admin app)

The admin app opens `/admin`, which sends an approved owner device to `/admin/cam` and everyone else to
`/admin/login` (OWNER-DOOR-IN-APP). On a fresh install nothing is approved yet, and the employee door never links to
the owner's, so the admin app has a hidden shortcut: **Ctrl+Shift+O** on Windows, **Cmd+Shift+O** on a Mac, opens
`/admin/cam?source=app`. Nothing on screen shows it.

For Cam to accept knowingly: the shortcut works on every admin page in the app, the employee sign-in screen
included, so an employee who presses Ctrl+Shift+O reaches the owner's sign-in page. It shows nothing about the
owner and still needs the owner's password, an approved device and the second factor, but it is a way to the
owner's door from the employee app that the website itself never offers (OWNER-DOOR-IN-APP). If that is not
acceptable, the alternative is a separate owner-only build or opening `/admin/cam` from a link Cam keeps himself.

New-device approval, the first time (the app's cookies are separate from the browser's, so the app is a new device):

1. In the admin app press Ctrl+Shift+O, enter the password. The site emails an "approve a new device" link.
2. The email link (`/admin/cam/approve?token=...`) opens in the system browser, not the app. That is fine: approving
   needs no sign-in and approves the app's device (the request it came from), not the browser.
   Press "Approve this device"; the page says "Go back to the device you were signing in on and sign in again."
3. Back in the app, sign in again at the owner's door (Ctrl+Shift+O if it isn't showing). Password, then the second
   factor. From then on `/admin` sends the app straight to the owner's door, so the shortcut isn't needed again
   unless the device is removed ("Remove this device") or the app's data is cleared.

The app (WebView2 on Windows) has its own cookie store, so a fresh install holds no approved owner device and
`/admin` shows the employee sign-in, which refuses the owner as an unknown account and locks after 5 tries: use
Ctrl+Shift+O once and approve the device; from then on the site itself redirects the app from `/admin` and
`/admin/login` to `/admin/cam` before the employee form renders (OWNER-DEVICE-REDIRECT).

Employees use `/admin/login` in the same app as before. Password-reset emails also open in the browser: set the
password there, then sign in in the app.

## Updates

The apps check for an update at launch and every 6 hours. The feed is a manifest (plain JSON, not itself signed) on
the latest published GitHub Release of camsanchez33/green-reserve; what is signed is each update bundle it points to:

- dashboard: `https://github.com/camsanchez33/green-reserve/releases/latest/download/latest-dashboard.json`
- admin: `https://github.com/camsanchez33/green-reserve/releases/latest/download/latest-admin.json`

When one is found it downloads in the background, checks the bundle's signature against that app's own public key
(`desktop/src-tauri/tauri.dashboard.conf.json` or `tauri.admin.conf.json`; each app has its own updater key pair,
so an update signed with any other key, the other app's included, is refused), then asks "A new version of
GreenReserve (x.y.z) is ready. Restart now to use it?" Restart now installs and reopens (on Windows the installer
runs in passive mode, no admin rights: the apps install per user); Later asks again at the next launch or check.

Two rules follow from "latest":

- Only a **published** release counts; drafts are invisible to the apps.
- The repo's "Latest" release must always be a desktop release. If anything else is ever released from this repo,
  untick "Set as the latest release" on it.

## Cutting a release

1. Pick the next version, `1.2.3` (higher than the last one, or the apps won't take it).
2. Windows only (the default while Mac is held): push a tag
   `git tag desktop-v1.2.3 origin/main && git push origin desktop-v1.2.3`, or in GitHub: Actions, Desktop apps, Run
   workflow, version `1.2.3`, platforms `windows`. Windows and Mac: tag `desktop-v1.2.3-all` (the version is still
   1.2.3), or platforms `all`.
3. The build jobs wait for Cam's approval (the `desktop-release` environment: the run shows "Review
   deployments"; tick them and Approve). `.github/workflows/desktop.yml` then builds both apps on `windows-2025`
   (and, with "all", on `macos-15`, universal for Apple silicon and Intel), writes `latest-dashboard.json` and
   `latest-admin.json` (Windows keys only for a Windows-only release; with "all" a missing Mac build fails the run),
   and attaches everything to a **draft** release at the tag that started it (`desktop-v1.2.3`, or
   `desktop-v1.2.3-all`). The run's summary says what it built and whether each build was signed.
   Re-running it refreshes the draft; once a release is published the workflow refuses to touch it (bump the version).
4. Download and try the installers from the draft.
5. Publish the draft (Releases, the draft, Edit, Publish release). Installed apps pick it up within 6 hours or at
   their next launch.

Locally (any OS with Tauri's prerequisites): `cd desktop && npm ci`, then `npm run dev:dashboard` or
`npm run dev:admin`; `npm test` runs the release-script checks and the Rust unit tests (the navigation rules).

## Secrets Cam must add

First, once: GitHub, camsanchez33/green-reserve, Settings, Environments, New environment, name `desktop-release`.
Under Deployment protection rules tick **Required reviewers** and add yourself (and nobody else; leave **Prevent
self-review** unticked, since you are the only reviewer), and under Deployment branches and tags choose **Selected branches and
tags** and add the tag rule `desktop-v*` and the branch `main`. Then add every secret below to that environment
(Environment secrets, Add environment secret), not as a repository secret: only the build jobs that wait for your
approval can read them, and each secret is handed only to the step that uses it.

Required (the workflow stops without it):

| Secret | Value |
|--------|-------|
| `TAURI_SIGNING_PRIVATE_KEY_DASHBOARD` | The whole content of `greenreserve-dashboard-updater.key` (one line of text). |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD_DASHBOARD` | The content of `greenreserve-dashboard-updater.key.password`. |
| `TAURI_SIGNING_PRIVATE_KEY_ADMIN` | The whole content of `greenreserve-admin-updater.key`. |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD_ADMIN` | The content of `greenreserve-admin-updater.key.password`. |

Keep a copy of all four somewhere safe (a password manager). If an app's private key is lost, that app can never be
updated again and everyone has to reinstall it; if one leaks, someone could sign an update for that app, so generate
a new pair (`npx tauri signer generate` in `desktop/`), put the new public key in that app's
`tauri.<app>.conf.json` and ship it before the old key is retired. Never commit any of them.

Optional, Windows code signing (one of the two):

| Option | Secrets |
|--------|---------|
| Azure Artifact Signing, formerly Trusted Signing (recommended; about $10 a month, needs the business identity verified by Microsoft; signed with `artifact-signing-cli` 0.12.0) | `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID` (an app registration with the "Artifact Signing Certificate Profile Signer" role on the account), `AZURE_SIGNING_ENDPOINT` (e.g. `https://eus.codesigning.azure.net`), `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE` |
| A code-signing certificate (.pfx file from a CA) | `WINDOWS_CERTIFICATE` (the .pfx, base64: `certutil -encode cert.pfx cert.txt` on Windows, keep only the lines between the BEGIN/END lines), `WINDOWS_CERTIFICATE_PASSWORD` |

Optional, Mac signing and notarization (Apple Developer Program, $99 a year):

| Secret | Value |
|--------|-------|
| `APPLE_CERTIFICATE` | A "Developer ID Application" certificate exported from Keychain Access as .p12, base64 (`base64 -i cert.p12`). |
| `APPLE_CERTIFICATE_PASSWORD` | The password set when exporting the .p12. |
| `APPLE_ID` | The Apple ID email of the developer account. |
| `APPLE_PASSWORD` | An app-specific password for that Apple ID (appleid.apple.com, Sign-In and Security, App-Specific Passwords), not the account password. |
| `APPLE_TEAM_ID` | The 10-character Team ID (developer.apple.com, Membership). |

With the certificate but without the last three, the Mac app is signed but not notarized, and macOS still warns.

## What an unsigned build looks like

**Windows** (no Azure or .pfx secrets). The download works, but on first run SmartScreen shows a blue box,
"Windows protected your PC ... Microsoft Defender SmartScreen prevented an unrecognized app from starting".
Click **More info**, then **Run anyway**. The installer then runs normally (no admin prompt; it installs for the
current user and adds a Start menu entry). Edge may also flag the download as "not commonly downloaded": **...**,
then **Keep**, then **Keep anyway**. Updates install without the warning once the app is installed. A signed build
from Azure Artifact Signing removes the "unknown publisher" warning, and SmartScreen stops warning as the signature
builds reputation.

**Mac** (no Apple secrets). The app is ad-hoc signed, which is enough to run on Apple silicon but not to pass
Gatekeeper: opening it the first time says it "cannot be opened because Apple cannot check it for malicious
software" (or "Not Opened"). Click **Done**, open System Settings, Privacy & Security, scroll to the message about
GreenReserve and click **Open Anyway**, then confirm with the password. After that it opens normally. Don't
distribute Mac builds to courses until they are signed and notarized.

## Files

- `desktop/src-tauri/src/lib.rs`: the window, launch, downloads, single instance, window memory, updater.
- `desktop/src-tauri/src/rules.rs`: which addresses stay in each app (tests in the same file).
- `desktop/src-tauri/src/guard.rs`: what a window does when a page it must not show loads (hand-off, bounce,
  close), and when blank windows close (tests in the same file).
- `desktop/src-tauri/tauri.conf.json`: shared config (bundle, launch-page CSP; the page gets no app IPC).
  `tauri.dashboard.conf.json` and `tauri.admin.conf.json`: name, identifier, update feed and updater public key per
  app, merged over it with `--config`.
- `desktop/web/`: the bundled launch and offline page.
- `desktop/scripts/release.mjs`: renames the build outputs (no spaces) and writes the update manifests;
  `release-test.mjs` checks it and the configs.
- `.github/workflows/desktop-test.yml`: on every pull request or push that touches `desktop/`, the Rust unit tests
  (`cargo test --locked`), clippy, formatting and `release-test.mjs`. The release build runs the same tests first.
- `.github/workflows/desktop.yml`: the release build. Every action is pinned to a commit, the runner images to
  `windows-2025` / `macos-15` / `ubuntu-24.04`, Node, Rust, artifact-signing-cli, the Tauri CLI
  (`desktop/package-lock.json`) and Rust crates (`Cargo.lock`, built with `--locked`) to exact versions. The jobs
  that hold signing secrets run in the `desktop-release` environment, restore no caches and have time limits; only
  the release job can write to the repo, and only to draft the release.

**Re-running a release.** Delete the draft release (and its tag) before re-running the same version: a draft first built with `all` and re-run as `windows` would keep the old Mac files. To add Mac after a Windows-only release, bump the version (an app already on 1.2.3 never takes a second 1.2.3).

// #802, Beast 2026-12-18 (decision card): computers get the Windows desktop app (docs/DESKTOP.md) as a real download,
// offered on setup's install screen on a Windows computer. Its installer is not signed yet (SmartScreen warns until
// Azure Artifact Signing is set up), so the option stays HIDDEN until all three are true:
//   1. DESKTOP_DOWNLOAD_ON=1 is set in Vercel. Turn it on only once releases are signed (the Desktop apps run's summary
//      says whether each build was signed); it is the one switch, off by default.
//   2. DESKTOP_DOWNLOAD_TAG (server only) names the release Cam checked was signed, e.g. desktop-v0.2.0.
//   3. The repo's latest PUBLISHED release (GitHub's /releases/latest never returns a draft or a pre-release) IS that
//      tag and carries the dashboard installer GreenReserve_<version>_x64-setup.exe at this repo's own download address.
//      A newer release published later hides the download until the tag is moved to it (security review of #802: a
//      release nobody checked is never offered).
// The page never shows a github.com address: it links GreenReserve's own /download/windows (WINDOWS_DOWNLOAD_PATH,
// src/app/download/windows/route.ts), which redirects to the pinned installer, or answers 404 when none is offered.
// Unauthenticated (GITHUB_STATUS_TOKEN is read-only for Actions, not releases; a private repo's installer could not be
// downloaded by a course anyway).
// The answer is kept for an hour per server instance (a failed look is kept for 5 minutes), so a page load never waits
// on GitHub more than once an hour; any failure means no download offered, and the browser's own install stays.
// The desktop app keeps its own cookies (docs/DESKTOP.md), so a computer that installs it finishes pairing inside it.

const REPO = 'camsanchez33/green-reserve';
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const ASSET = /^GreenReserve_\d+\.\d+\.\d+_x64-setup\.exe$/;
const OK_FOR_MS = 60 * 60 * 1000;
const FAILED_FOR_MS = 5 * 60 * 1000;

export const desktopDownloadOn = () => process.env.DESKTOP_DOWNLOAD_ON === '1';
/** The release Cam pinned (server only). */
export const desktopDownloadTag = () => (process.env.DESKTOP_DOWNLOAD_TAG ?? '').trim();
/** GreenReserve's own address for the Windows app: what the page links to. */
export const WINDOWS_DOWNLOAD_PATH = '/download/windows';

type Release = { draft?: unknown; prerelease?: unknown; tag_name?: unknown; assets?: unknown };

/** The Windows dashboard installer's download address in a GitHub release, or null: only a published release whose
 *  tag is exactly the pinned one. Pure, for the test. */
export function windowsInstallerFrom(r: Release | null | undefined, pinned: string): string | null {
  if (!r || typeof r !== 'object' || r.draft !== false || r.prerelease !== false) return null;
  if (typeof r.tag_name !== 'string' || !/^desktop-v\d+\.\d+\.\d+(-all)?$/.test(r.tag_name) || r.tag_name !== pinned) return null;
  if (!Array.isArray(r.assets)) return null;
  const prefix = `https://github.com/${REPO}/releases/download/${r.tag_name}/`;
  for (const a of r.assets as { name?: unknown; browser_download_url?: unknown }[]) {
    if (typeof a?.name !== 'string' || !ASSET.test(a.name)) continue;
    if (typeof a.browser_download_url === 'string' && a.browser_download_url === prefix + a.name) return a.browser_download_url;
  }
  return null;
}

let kept: { url: string | null; until: number; tag: string } | null = null;

/** The Windows installer to offer, or null (switched off, no tag pinned, the latest published release is not the
 *  pinned one or has no installer, or GitHub not reachable). Server only: the page gets WINDOWS_DOWNLOAD_PATH. */
export async function windowsInstallerUrl(now = Date.now()): Promise<string | null> {
  const pinned = desktopDownloadTag();
  if (!desktopDownloadOn() || !pinned) return null;
  if (kept && kept.until > now && kept.tag === pinned) return kept.url;
  let url: string | null = null;
  try {
    const r = await fetch(LATEST, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal: AbortSignal.timeout(3000) });
    url = r.ok ? windowsInstallerFrom(await r.json(), pinned) : null;
  } catch (e) {
    console.error(JSON.stringify({ ev: 'desktop_download.lookup_fail', error: e instanceof Error ? e.message : String(e) }));
  }
  kept = { url, until: now + (url ? OK_FOR_MS : FAILED_FOR_MS), tag: pinned };
  return url;
}

/** Tests only. */
export function forgetDesktopDownload(): void { kept = null; }
